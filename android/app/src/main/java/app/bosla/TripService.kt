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
import android.os.*
import org.json.JSONObject

/** Runs only while a track is being drawn or there is a target: follows the GPS with the screen off, writes the track, rings near the target. */
class TripService : Service(), LocationListener {
    private val store by lazy { Store(this) }
    private var rec: String? = null; private var last: DoubleArray? = null; private var metres = 0.0
    private var goalKey = ""; private var near = Core.Near(true); private var shownAt = 0L; private var on = false; private var back = false

    override fun onBind(i: Intent?): IBinder? = null

    override fun onStartCommand(i: Intent?, flags: Int, id: Int): Int {
        if (i?.action == STOP) { store.stopped = true; store.state = store.state.apply { put("goal", JSONObject.NULL); put("rec", JSONObject.NULL) }; BoslaWidget.refresh(this); end(); MainActivity.tell(); return START_NOT_STICKY }
        channels(this); read()
        try { if (Build.VERSION.SDK_INT >= 29) startForeground(1, note(), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION) else startForeground(1, note()) }
        catch (e: Exception) { end(); return START_NOT_STICKY }   // restarted by Android while in the background, where it may not follow the GPS
        if (rec == null && goalKey.isEmpty()) { end(); return START_NOT_STICKY }
        follow(); return START_STICKY
    }

    private fun read() {
        val s = store.state; val r = s.optString("rec").takeIf { it.isNotEmpty() && it != "null" }; val g = s.optJSONObject("goal")
        if (r != rec) { rec = r; last = r?.let(store::last); metres = 0.0 }
        back = g?.optBoolean("back") == true; val k = g?.let { "${it.optDouble("lat")},${it.optDouble("lng")},${s.optInt("radius")}" } ?: ""
        if (k != goalKey) { goalKey = k; near = Core.Near(!back) }   // the way back may begin beside its own end
    }

    @SuppressLint("MissingPermission")
    private fun follow() {
        if (on || checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) return
        val m = getSystemService(LOCATION_SERVICE) as LocationManager
        try { m.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000, 0f, this, Looper.getMainLooper()); on = true } catch (e: Exception) { end() }
    }

    override fun onLocationChanged(l: Location) {
        read(); val acc = if (l.hasAccuracy()) l.accuracy.toDouble() else 999.0; val now = System.currentTimeMillis()
        if (acc <= 200) store.pos = JSONObject().put("lat", l.latitude).put("lng", l.longitude).put("t", now)
        rec?.let { if (Core.keep(last, l.latitude, l.longitude, acc)) { last?.let { p -> metres += Core.between(p[0], p[1], l.latitude, l.longitude).first }; store.add(it, l.latitude, l.longitude, l.time); last = doubleArrayOf(l.latitude, l.longitude) } }
        val s = store.state; s.optJSONObject("goal")?.let { g ->
            val d = Core.between(l.latitude, l.longitude, g.getDouble("lat"), g.getDouble("lng")).first
            if (near.hit(d, s.optDouble("radius", 100.0), acc) && !MainActivity.visible) ring(g.getString("name"), Core.dist(d, s.optBoolean("sea")), s.optBoolean("sound", true))
        }
        if (now - shownAt > 10000) { shownAt = now; (getSystemService(NOTIFICATION_SERVICE) as NotificationManager).notify(1, note()); BoslaWidget.refresh(this) }
    }
    override fun onProviderDisabled(p: String) {}
    override fun onProviderEnabled(p: String) {}
    @Deprecated("old phones call it") override fun onStatusChanged(p: String?, s: Int, e: Bundle?) {}

    private fun note(): Notification {
        val s = store.state; val f = Core.face(s, store.pos, System.currentTimeMillis()); val goal = s.optJSONObject("goal") != null
        val t = if (goal) "${f.title}: ${f.big}" else "نسجل دربك"
        val b = listOfNotNull(if (goal) f.where.substringBefore(" · ") else null, if (rec != null) (if (goal) "نسجل دربك" else "يكمل والشاشة مقفلة") else null).joinToString(" · ")
        val stop = PendingIntent.getService(this, 1, Intent(this, TripService::class.java).setAction(STOP), PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(this, "trip").setSmallIcon(R.drawable.needle).setContentTitle(t).setContentText(b).setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false)
            .setVisibility(Notification.VISIBILITY_PRIVATE).setContentIntent(BoslaWidget.open(this, "goal")).addAction(Notification.Action.Builder(null, if (rec != null) "وقّف واحفظ" else "إنهاء", stop).build()).build()
    }

    private fun ring(name: String, left: String, sound: Boolean) = (getSystemService(NOTIFICATION_SERVICE) as NotificationManager).notify(2,
        Notification.Builder(this, if (sound) "near" else "nearquiet").setSmallIcon(R.drawable.needle).setContentTitle("قربت من $name").setContentText("باقي $left").setCategory(Notification.CATEGORY_ALARM)
            .setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true).setContentIntent(BoslaWidget.open(this, "goal")).build())

    private fun end() { if (on) (getSystemService(LOCATION_SERVICE) as LocationManager).removeUpdates(this); on = false; stopForeground(STOP_FOREGROUND_REMOVE); stopSelf() }
    override fun onDestroy() { if (on) (getSystemService(LOCATION_SERVICE) as LocationManager).removeUpdates(this); on = false; super.onDestroy() }

    companion object {
        const val STOP = "app.bosla.stop"
        fun channels(c: Context) {
            val m = c.getSystemService(NOTIFICATION_SERVICE) as NotificationManager; val buzz = longArrayOf(0, 400, 150, 400, 150, 600)
            m.createNotificationChannel(NotificationChannel("trip", "التسجيل والتوجيه", NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
            m.createNotificationChannel(NotificationChannel("near", "تنبيه الوصول", NotificationManager.IMPORTANCE_HIGH).apply { vibrationPattern = buzz })
            m.createNotificationChannel(NotificationChannel("nearquiet", "تنبيه الوصول بدون صوت", NotificationManager.IMPORTANCE_HIGH).apply { vibrationPattern = buzz; setSound(null, null) })
        }
    }
}
