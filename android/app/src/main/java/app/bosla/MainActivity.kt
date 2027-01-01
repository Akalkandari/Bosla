package app.bosla

import android.Manifest.permission.*
import android.annotation.SuppressLint
import android.app.Activity
import android.content.*
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.graphics.Color
import android.hardware.*
import android.net.Uri
import android.os.*
import android.provider.MediaStore
import android.speech.tts.TextToSpeech
import android.view.*
import android.webkit.*
import android.widget.FrameLayout
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.util.Locale

/** The screens: the web app from the APK's own files, on a private https address so that GPS and storage work. */
class MainActivity : Activity(), SensorEventListener {
    private lateinit var web: WebView; private lateinit var box: FrameLayout
    private val store by lazy { Store(this) }
    @Volatile private var action: String? = null
    private var geo: Pair<String, GeolocationPermissions.Callback>? = null; private var pick: ValueCallback<Array<Uri>>? = null; private var saving: String? = null; private var shotAt: Uri? = null
    private var voice: TextToSpeech? = null; private var voiceOk = false; private var words: String? = null
    private var wantSensors = false; private val m = FloatArray(9); private var free: Double? = null; private var poor = false; private var sent = -999.0; private var sentAt = 0L

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(b: Bundle?) {
        super.onCreate(b); me = this; WebView.setWebContentsDebuggingEnabled(applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE != 0)   // test builds only
        if (b == null) take(intent)
        box = FrameLayout(this).apply { setBackgroundColor(getColor(R.color.ground)) }; web = WebView(this); box.addView(web); setContentView(box)
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false)
            box.setOnApplyWindowInsetsListener { v, i -> val s = i.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime()); v.setPadding(s.left, s.top, s.right, s.bottom); WindowInsets.CONSUMED }
        }
        web.setBackgroundColor(Color.TRANSPARENT); web.overScrollMode = View.OVER_SCROLL_NEVER
        web.settings.apply { javaScriptEnabled = true; domStorageEnabled = true; setGeolocationEnabled(true); mediaPlaybackRequiresUserGesture = false; allowFileAccess = false; allowContentAccess = false; textZoom = 100 }
        web.addJavascriptInterface(Native(), "BoslaNative")
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? {
                if (r.url.host != HOST) return null
                val path = r.url.path.orEmpty().trimStart('/').ifEmpty { "index.html" }
                return try { WebResourceResponse(TYPES[path.substringAfterLast('.')] ?: "application/octet-stream", if (path.substringAfterLast('.') in TEXT) "utf-8" else null, assets.open("www/$path")) }
                catch (e: Exception) { WebResourceResponse("text/plain", "utf-8", 404, "Not found", emptyMap(), ByteArrayInputStream(ByteArray(0))) }
            }
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                if (r.url.host == HOST) return false
                if (r.url.scheme in setOf("https", "sms", "tel")) runCatching { startActivity(Intent(if (r.url.scheme == "https") Intent.ACTION_VIEW else if (r.url.scheme == "tel") Intent.ACTION_DIAL else Intent.ACTION_SENDTO, r.url)) }   // WhatsApp, a message, a call and the map credits open outside
                return true
            }
            override fun onRenderProcessGone(v: WebView, d: RenderProcessGoneDetail): Boolean { recreate(); return true }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onGeolocationPermissionsShowPrompt(origin: String, cb: GeolocationPermissions.Callback) {
                if (checkSelfPermission(ACCESS_FINE_LOCATION) == PERMISSION_GRANTED) return cb.invoke(origin, true, false)
                geo = origin to cb; requestPermissions(arrayOf(ACCESS_FINE_LOCATION, ACCESS_COARSE_LOCATION), 1)
            }
            override fun onShowFileChooser(v: WebView, cb: ValueCallback<Array<Uri>>, p: FileChooserParams): Boolean {
                pick?.onReceiveValue(null); pick = cb; val photo = p.acceptTypes.any { it.startsWith("image/") }
                if (photo) {   // the gallery, and the camera beside it
                    val ask = Intent.createChooser(Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*"), null)
                    if (Build.VERSION.SDK_INT >= 29) shotAt = runCatching { contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, ContentValues().apply { put(MediaStore.Images.Media.DISPLAY_NAME, "bosla-${System.currentTimeMillis()}.jpg"); put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg") }) }.getOrNull()
                    shotAt?.let { u -> ask.putExtra(Intent.EXTRA_INITIAL_INTENTS, arrayOf(Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, u).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION))) }
                    return try { startActivityForResult(ask, 5); true } catch (e: ActivityNotFoundException) { pick = null; false }
                }
                return try { startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), 2); true } catch (e: ActivityNotFoundException) { pick = null; false }
            }
        }
        web.loadUrl("https://$HOST/")
    }

    private fun take(i: Intent?) { action = i?.action?.removePrefix("app.bosla.")?.takeIf { it in setOf("save", "radar", "places", "goal", "sos", "sky") } ?: action }
    override fun onNewIntent(i: Intent) { super.onNewIntent(i); setIntent(i); take(i); js("window.boslaDo&&boslaDo()") }
    fun js(s: String) = runOnUiThread { if (!isDestroyed) web.evaluateJavascript(s, null) }

    override fun onResume() { super.onResume(); visible = true; web.onResume(); listen() }
    override fun onPause() { visible = false; (getSystemService(SENSOR_SERVICE) as SensorManager).unregisterListener(this); super.onPause() }
    override fun onStop() { web.onPause(); super.onStop() }   // after the page has heard it is hidden
    override fun onDestroy() { if (me === this) me = null; voice?.shutdown(); box.removeAllViews(); web.destroy(); super.onDestroy() }
    @Deprecated("the simple way, still right for one screen") override fun onBackPressed() { web.evaluateJavascript("!!(window.boslaBack&&boslaBack())") { if (it != "true") moveTaskToBack(true) } }

    override fun onRequestPermissionsResult(code: Int, p: Array<out String>, r: IntArray) {
        if (code == 1) { val ok = checkSelfPermission(ACCESS_COARSE_LOCATION) == PERMISSION_GRANTED || checkSelfPermission(ACCESS_FINE_LOCATION) == PERMISSION_GRANTED; geo?.let { it.second.invoke(it.first, ok, false) }; geo = null; if (ok) trip() }
    }
    @Deprecated("needs no library") override fun onActivityResult(code: Int, res: Int, d: Intent?) {
        val u = d?.data?.takeIf { res == RESULT_OK }
        if (code == 2) { pick?.onReceiveValue(u?.let { arrayOf(it) }); pick = null }
        if (code == 5) {   // a picture chosen, or one just taken; an empty one that the camera never filled goes away
            val s = shotAt; shotAt = null; val full = s != null && res == RESULT_OK && u == null && runCatching { contentResolver.openInputStream(s)!!.use { it.read() >= 0 } }.getOrDefault(false)
            if (s != null && !full) runCatching { contentResolver.delete(s, null, null) }
            pick?.onReceiveValue((u ?: s.takeIf { full })?.let { arrayOf(it) }); pick = null
        }
        if (code == 3) { val t = saving; saving = null; if (u != null && t != null) { val ok = runCatching { contentResolver.openOutputStream(u, "wt")!!.use { it.write(t.toByteArray()) } }.isSuccess; js("window.boslaSaved&&boslaSaved($ok)") } }
    }

    /* the compass: Android's own mix of magnet, gyro and gravity, and the same without the magnet to catch metal nearby */
    private fun listen() {
        if (!wantSensors || !visible) return; val s = getSystemService(SENSOR_SERVICE) as SensorManager; s.unregisterListener(this)
        for (t in intArrayOf(Sensor.TYPE_ROTATION_VECTOR, Sensor.TYPE_GAME_ROTATION_VECTOR)) s.getDefaultSensor(t)?.let { s.registerListener(this, it, 40000) }
        s.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD)?.let { s.registerListener(this, it, SensorManager.SENSOR_DELAY_NORMAL) }
    }
    @Suppress("DEPRECATION") private fun turn() = when (windowManager.defaultDisplay.rotation) { Surface.ROTATION_90 -> 90; Surface.ROTATION_180 -> 180; Surface.ROTATION_270 -> 270; else -> 0 }
    override fun onSensorChanged(e: SensorEvent) {
        if (e.sensor.type == Sensor.TYPE_MAGNETIC_FIELD) return
        SensorManager.getRotationMatrixFromVector(m, if (e.values.size > 4) e.values.copyOf(4) else e.values); val h = Core.pointing(m, turn())
        if (e.sensor.type == Sensor.TYPE_GAME_ROTATION_VECTOR) { free = h; return }
        val now = SystemClock.elapsedRealtime(); if (Math.abs(h - sent) < .15 && now - sentAt < 900) return; sent = h; sentAt = now
        web.evaluateJavascript(String.format(Locale.US, "window.boslaTurn&&boslaTurn(%.2f,%s,%b)", h, free?.let { String.format(Locale.US, "%.2f", it) } ?: "null", poor), null)
    }
    override fun onAccuracyChanged(s: Sensor, a: Int) { if (s.type == Sensor.TYPE_MAGNETIC_FIELD) poor = a == SensorManager.SENSOR_STATUS_UNRELIABLE || a == SensorManager.SENSOR_STATUS_ACCURACY_LOW }

    /** Starts, updates or ends the service to match what the screens last said. */
    private fun trip() {
        val s = store.state; val busy = TripService.busy(s)
        if (!busy) { stopService(Intent(this, TripService::class.java)); return }
        if (!visible || checkSelfPermission(ACCESS_FINE_LOCATION) != PERMISSION_GRANTED) return
        if (Build.VERSION.SDK_INT >= 33 && !asked && checkSelfPermission(POST_NOTIFICATIONS) != PERMISSION_GRANTED) { asked = true; requestPermissions(arrayOf(POST_NOTIFICATIONS), 4) }
        runCatching { startForegroundService(Intent(this, TripService::class.java)) }
    }
    private fun speak(t: String) {
        val v = voice; if (v != null) { if (voiceOk) v.speak(t, TextToSpeech.QUEUE_FLUSH, null, "b") else words = t; return }
        words = t; voice = TextToSpeech(this) { st -> runOnUiThread {
            val lang = listOf(Locale("ar", "KW"), Locale("ar", "SA"), Locale("ar")).firstOrNull { st == TextToSpeech.SUCCESS && (voice?.isLanguageAvailable(it) ?: -2) >= 0 }
            if (lang == null) js("window.boslaMute&&boslaMute()") else { voice?.language = lang; voiceOk = true; words?.let { voice?.speak(it, TextToSpeech.QUEUE_FLUSH, null, "b") } }
        } }
    }
    private var asked = false; private var key = ""

    inner class Native {
        @JavascriptInterface fun sync(text: String) {
            val s = JSONObject(text); store.take(s)
            s.optJSONObject("at")?.let { p -> if (p.optLong("t") > (store.pos?.optLong("t") ?: 0L)) store.pos = p }   // the service may know a newer place
            runOnUiThread {
                val bg = runCatching { Color.parseColor(Core.hex(s.getJSONObject("col").getString("bg"))) }.getOrDefault(Color.BLACK); box.setBackgroundColor(bg); paintBars(bg, s.optBoolean("light"))
                val k = listOf("goal", "rec", "radius", "anchor", "home").joinToString("|") { s.opt(it).toString() }; if (k != key) { key = k; trip() }
                BoslaWidget.refresh(this@MainActivity)
            }
        }
        @JavascriptInterface fun sensors() = runOnUiThread { if (!wantSensors) { wantSensors = true; listen() } }
        @JavascriptInterface fun keepOn(on: Boolean) = runOnUiThread { if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
        @JavascriptInterface fun points(id: String, from: Int) = store.points(id, from)
        @JavascriptInterface fun drop(id: String) { store.drop(id) }
        @JavascriptInterface fun action(): String? = action.also { action = null }
        @JavascriptInterface fun stopped(): Boolean = store.stopped.also { if (it) store.stopped = false }
        @JavascriptInterface fun copy(t: String) = clip().setPrimaryClip(ClipData.newPlainText("bosla", t))
        @JavascriptInterface fun paste(): String = clip().primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(this@MainActivity)?.toString().orEmpty()
        @JavascriptInterface fun share(t: String) = startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, t), null))
        @JavascriptInterface fun save(name: String, text: String) = runOnUiThread { saving = text; runCatching { startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(if (name.endsWith(".json")) "application/json" else "application/octet-stream").putExtra(Intent.EXTRA_TITLE, name), 3) } }
        @JavascriptInterface fun hush() = runOnUiThread { TripService.live?.hush() }
        @JavascriptInterface fun ringing() = if (TripService.ringing) TripService.far else 0
        @JavascriptInterface fun routeAt() = store.state.optJSONObject("route")?.optInt("i") ?: -1
        @JavascriptInterface fun say(t: String) = runOnUiThread { speak(t) }
        private fun clip() = getSystemService(CLIPBOARD_SERVICE) as ClipboardManager
    }
    @Suppress("DEPRECATION") private fun paintBars(bg: Int, light: Boolean) {
        window.statusBarColor = bg; window.navigationBarColor = bg
        if (Build.VERSION.SDK_INT >= 30) { val l = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS; window.insetsController?.setSystemBarsAppearance(if (light) l else 0, l) }
        else window.decorView.systemUiVisibility = if (light) View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR else 0
    }

    companion object {
        const val HOST = "bosla.app.internal"
        @Volatile var visible = false; private var me: MainActivity? = null
        fun tell() { me?.js("window.boslaDo&&boslaDo()") }
        private val TEXT = setOf("html", "js", "css", "webmanifest", "txt")
        private val TYPES = mapOf("html" to "text/html", "js" to "text/javascript", "css" to "text/css", "png" to "image/png", "ttf" to "font/ttf", "webmanifest" to "application/manifest+json", "txt" to "text/plain")
    }
}
