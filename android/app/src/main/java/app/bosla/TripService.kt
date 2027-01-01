package app.bosla

import android.Manifest
import android.annotation.SuppressLint
import android.app.*
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.*
import org.json.JSONObject

/** Runs only while a track is drawn, there is a target, an anchor is down or a time to head home is set: follows the GPS with the screen off, and rings. */
class TripService : Service(), LocationListener {
    private val store by lazy { Store(this) }
    private var rec: String? = null; private var last: DoubleArray? = null; private var metres = 0.0
    private var goalKey = ""; private var near = Core.Near(true); private var shownAt = 0L; private var on = false; private var back = false
    private var anchorKey = ""; private var guard = Core.Anchor(); private val told = HashSet<String>(); private var homeKey = ""; private var homeTold = 0; private var every = 0L; private var fixAt = 0L; private var lost = false
    private val hand = Handler(Looper.getMainLooper()); private var lock: PowerManager.WakeLock? = null
    private val notes by lazy { getSystemService(NOTIFICATION_SERVICE) as NotificationManager }

    override fun onBind(i: Intent?): IBinder? = null

    override fun onStartCommand(i: Intent?, flags: Int, id: Int): Int {
        if (i?.action == HUSH) { hush(); MainActivity.tell(); return START_STICKY }
        if (i?.action == STOP) { store.stopped = true; hush(); store.state = store.state.apply { for (k in listOf("goal", "rec", "anchor", "home", "route")) put(k, JSONObject.NULL) }; BoslaWidget.refresh(this); end(); MainActivity.tell(); return START_NOT_STICKY }
        live = this; channels(this); read()
        try { if (Build.VERSION.SDK_INT >= 29) startForeground(1, note(), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION) else startForeground(1, note()) }
        catch (e: Exception) { end(); return START_NOT_STICKY }   // restarted by Android while in the background, where it may not follow the GPS
        if (!busy(store.state)) { end(); return START_NOT_STICKY }
        follow(); return START_STICKY
    }

    private fun read() {
        val s = store.state; val r = s.optString("rec").takeIf { it.isNotEmpty() && it != "null" }; val g = s.optJSONObject("goal")
        if (r != rec) { rec = r; last = r?.let(store::last); metres = 0.0 }
        back = g?.optBoolean("back") == true; val k = g?.let { "${it.optDouble("lat")},${it.optDouble("lng")},${s.optInt("radius")}" } ?: ""
        if (k != goalKey) { goalKey = k; near = Core.Near(!back) }   // the way back may begin beside its own end
        val a = s.optJSONObject("anchor"); val ak = a?.let { "${it.optDouble("lat")},${it.optDouble("lng")},${it.optLong("t")}" } ?: ""
        if (ak != anchorKey) { if (ringing) hush(); anchorKey = ak; guard = Core.Anchor(); fixAt = System.currentTimeMillis(); lost = false; notes.cancel(4); hand.removeCallbacks(watch); if (ak.isNotEmpty()) hand.postDelayed(watch, 60000) }
        if (ak.isNotEmpty() && lock == null) lock = (getSystemService(POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "bosla:anchor").apply { @SuppressLint("WakelockTimeout") acquire() } else if (ak.isEmpty()) free()
        val hk = s.optJSONObject("home")?.toString() ?: ""; if (hk != homeKey) { homeKey = hk; homeTold = 0 }
    }

    /** A guard that cannot see is worse than none: says so after three minutes without a place. */
    private val watch: Runnable = object : Runnable {
        override fun run() {
            if (anchorKey.isEmpty()) return
            if (!lost && System.currentTimeMillis() - fixAt > 180000) { lost = true; ring(4, "near", "المخطاف بدون حراسة", "ضاعت إشارة الـ GPS من 3 دقايق") }
            hand.postDelayed(this, 60000)
        }
    }
    private fun free() { lock?.let { if (it.isHeld) it.release() }; lock = null }
    fun hush() { ringing = false; guard.hush(System.currentTimeMillis()); notes.cancel(3) }

    private fun alarm(d: Double) {
        if (ringing) return; ringing = true; val hush = PendingIntent.getService(this, 3, Intent(this, TripService::class.java).setAction(HUSH), PendingIntent.FLAG_IMMUTABLE)
        val n = Notification.Builder(this, "anchor").setSmallIcon(R.drawable.needle).setContentTitle("المخطاف انسحب").setContentText("بعدت ${d.toInt()} متر عن مكانه").setCategory(Notification.CATEGORY_ALARM).setVisibility(Notification.VISIBILITY_PUBLIC)
            .setContentIntent(BoslaWidget.open(this, "goal")).setDeleteIntent(hush).addAction(Notification.Action.Builder(null, "سكّت", hush).build()).build()
        n.flags = n.flags or Notification.FLAG_INSISTENT; notes.notify(3, n); MainActivity.tell()   // goes on until it is answered
    }

    @SuppressLint("MissingPermission")
    private fun follow() {
        val s = store.state; val e = if (!s.isNull("goal") || rec != null) 1000L else if (anchorKey.isNotEmpty()) 3000L else 15000L; if (on && e == every) return
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) return
        val m = getSystemService(LOCATION_SERVICE) as LocationManager
        try { m.requestLocationUpdates(LocationManager.GPS_PROVIDER, e, 0f, this, Looper.getMainLooper()); on = true; every = e } catch (x: Exception) { end() }
    }

    override fun onLocationChanged(l: Location) {
        read(); val acc = if (l.hasAccuracy()) l.accuracy.toDouble() else 999.0; val now = System.currentTimeMillis()
        if (acc <= 200) store.pos = JSONObject().put("lat", l.latitude).put("lng", l.longitude).put("t", now)
        rec?.let { if (Core.keep(last, l.latitude, l.longitude, acc)) { last?.let { p -> metres += Core.between(p[0], p[1], l.latitude, l.longitude).first }; store.add(it, l.latitude, l.longitude, l.time); last = doubleArrayOf(l.latitude, l.longitude) } }
        val s = store.state; s.optJSONObject("goal")?.let { g ->
            val d = Core.between(l.latitude, l.longitude, g.getDouble("lat"), g.getDouble("lng")).first
            if (near.hit(d, s.optDouble("radius", 100.0), acc) && !MainActivity.visible) { val n = store.next(); val name = g.getString("name"); if (n != null) ring(2, ch(s), "وصلت $name", "الجاي $n") else ring(2, ch(s), "قربت من $name", "باقي ${Core.dist(d, s.optBoolean("sea"))}") }
        }
        if (acc <= 200) { fixAt = now; if (lost) { lost = false; notes.cancel(4) } }
        s.optJSONObject("anchor")?.let { a -> val d = Core.between(l.latitude, l.longitude, a.getDouble("lat"), a.getDouble("lng")).first; far = d.toInt(); if (guard.hit(d, a.optDouble("r", 40.0), acc, now)) alarm(d) }
        val near = s.optDouble("riskR", 200.0); val risks = s.optJSONArray("risks")
        for (i in 0 until (risks?.length() ?: 0)) {
            val w = risks!!.getJSONObject(i); val k = "${w.optDouble("lat")},${w.optDouble("lng")}"; val d = Core.between(l.latitude, l.longitude, w.getDouble("lat"), w.getDouble("lng")).first
            if (d > near * 1.5) told.remove(k) else if (d <= near && acc < maxOf(60.0, near) && told.add(k) && !MainActivity.visible) ring(100 + i, ch(s), "انتبه، خطر قريب: ${w.optString("name")}", "باقي ${Core.dist(d, s.optBoolean("sea"))}")
        }
        if (!s.isNull("home")) {
            val h = Core.home(s, store.pos, now)
            if (h == null) { store.state = store.state.apply { put("home", JSONObject.NULL) }; if (!busy(store.state)) return end() }
            else if (h.d > 300) {
                val k = if (now > h.by) 2 else if (now > h.by - 900000) 1 else 0
                if (k > homeTold) { homeTold = k; if (!MainActivity.visible) ring(5, ch(s), if (k == 2) "تحرّك الحين على ${h.name}" else "باقي ربع ساعة وتتحرك على ${h.name}", "الغروب ${Core.clock(h.set)}، وباقي ${Core.dist(h.d, s.optBoolean("sea"))}") }
                else if (k == 0 && h.by - now > 1800000) homeTold = 0
            }
        }
        if (now - shownAt > 10000) { shownAt = now; notes.notify(1, note()); BoslaWidget.refresh(this) }
    }
    override fun onProviderDisabled(p: String) {}
    override fun onProviderEnabled(p: String) {}
    @Deprecated("old phones call it") override fun onStatusChanged(p: String?, s: Int, e: Bundle?) {}

    private fun note(): Notification {
        val s = store.state; val f = Core.face(s, store.pos, System.currentTimeMillis()); val goal = s.optJSONObject("goal") != null
        val p = store.pos; val now = System.currentTimeMillis(); val a = s.optJSONObject("anchor")?.let { a -> "المخطاف: " + (p?.let { "${Core.between(it.getDouble("lat"), it.getDouble("lng"), a.getDouble("lat"), a.getDouble("lng")).first.toInt()} متر من " } ?: "") + a.optInt("r", 40) }
        val h = Core.home(s, p, now)?.let { if (now > it.by) "تحرّك الحين على ${it.name}" else "تحرّك قبل ${Core.clock(it.by)}" }
        val all = listOfNotNull(a, if (goal) "${f.title}: ${f.big}" else null, h, if (rec != null) "نسجل دربك" else null); val t = all.firstOrNull() ?: "بوصلة"
        val b = (all.drop(1) + listOfNotNull(if (goal) f.where.substringBefore(" · ") else null)).joinToString(" · ").ifEmpty { "يكمل والشاشة مقفلة" }
        val stop = PendingIntent.getService(this, 1, Intent(this, TripService::class.java).setAction(STOP), PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(this, "trip").setSmallIcon(R.drawable.needle).setContentTitle(t).setContentText(b).setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false)
            .setVisibility(Notification.VISIBILITY_PRIVATE).setContentIntent(BoslaWidget.open(this, "goal")).addAction(Notification.Action.Builder(null, if (rec != null) "وقّف واحفظ" else "إنهاء", stop).build()).build()
    }

    private fun ch(s: JSONObject) = if (s.optBoolean("sound", true)) "near" else "nearquiet"
    private fun ring(id: Int, channel: String, title: String, text: String) = notes.notify(id,
        Notification.Builder(this, channel).setSmallIcon(R.drawable.needle).setContentTitle(title).setContentText(text).setCategory(Notification.CATEGORY_ALARM)
            .setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true).setContentIntent(BoslaWidget.open(this, "goal")).build())

    private fun end() { if (on) (getSystemService(LOCATION_SERVICE) as LocationManager).removeUpdates(this); on = false; free(); stopForeground(STOP_FOREGROUND_REMOVE); stopSelf() }
    override fun onDestroy() { if (on) (getSystemService(LOCATION_SERVICE) as LocationManager).removeUpdates(this); on = false; free(); hand.removeCallbacksAndMessages(null); if (ringing) hush(); notes.cancel(4); if (live === this) live = null; super.onDestroy() }

    companion object {
        const val STOP = "app.bosla.stop"; private const val HUSH = "app.bosla.hush"
        @Volatile var ringing = false; @Volatile var far = 0; @Volatile var live: TripService? = null
        fun busy(s: JSONObject) = listOf("goal", "rec", "anchor", "home").any { !s.isNull(it) }
        fun channels(c: Context) {
            val m = c.getSystemService(NOTIFICATION_SERVICE) as NotificationManager; val buzz = longArrayOf(0, 400, 150, 400, 150, 600)
            m.createNotificationChannel(NotificationChannel("trip", "التسجيل والتوجيه", NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
            m.createNotificationChannel(NotificationChannel("near", "تنبيه الوصول والخطر والرجعة", NotificationManager.IMPORTANCE_HIGH).apply { vibrationPattern = buzz })
            m.createNotificationChannel(NotificationChannel("anchor", "منبه المخطاف", NotificationManager.IMPORTANCE_HIGH).apply {
                vibrationPattern = longArrayOf(0, 800, 200, 800, 200, 800); setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM), AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build()) })
            m.createNotificationChannel(NotificationChannel("nearquiet", "التنبيهات بدون صوت", NotificationManager.IMPORTANCE_HIGH).apply { vibrationPattern = buzz; setSound(null, null) })
        }
    }
}
