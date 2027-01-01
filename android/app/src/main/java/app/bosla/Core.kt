package app.bosla

import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.*

/** Everything that can be worked out without a phone in hand. The web app's geo.js holds the rest. */
object Core {
    private const val R = PI / 180
    const val NM = 1852.0
    private val WINDS = arrayOf("شمال", "شمال شرق", "شرق", "جنوب شرق", "جنوب", "جنوب غرب", "غرب", "شمال غرب")

    fun norm(d: Double) = ((d % 360) + 360) % 360
    fun wind(d: Double) = WINDS[(norm(d) / 45).roundToInt() % 8]

    /** Metres and the first true bearing. A sphere: within 0.3 %, enough for a widget and an alert. */
    fun between(aLat: Double, aLng: Double, bLat: Double, bLng: Double): Pair<Double, Double> {
        val p = aLat * R; val q = bLat * R; val l = (bLng - aLng) * R
        val h = sin((q - p) / 2).pow(2) + cos(p) * cos(q) * sin(l / 2).pow(2)
        return 2 * 6371008.8 * asin(min(1.0, sqrt(h))) to norm(atan2(sin(l) * cos(q), cos(p) * sin(q) - sin(p) * cos(q) * cos(l)) / R)
    }

    fun dist(m: Double, sea: Boolean): String {
        fun f(v: Double, n: Int) = String.format(Locale.US, "%.${n}f", v)
        val n = m / NM
        return if (sea) { if (n < .1) "${m.roundToInt()} متر" else f(n, if (n < 10) 2 else if (n < 100) 1 else 0) + " ميل بحري" }
        else if (m < 1000) "${m.roundToInt()} متر" else f(m / 1000, if (m < 1e4) 2 else if (m < 1e5) 1 else 0) + " كم"
    }

    /** Where the phone points, from Android's rotation matrix: the same rule as geo.js pointing(). turn: the screen's rotation in degrees. */
    fun pointing(m: FloatArray, turn: Int): Double {
        val t = turn * R; val s = sin(t); val c = cos(t)
        val top = DoubleArray(3) { m[it * 3 + 1] * c + m[it * 3] * s }
        val k = ((top[2] - .6) / .25).coerceIn(0.0, 1.0); val w = k * k * (3 - 2 * k)
        val a = hypot(top[0], top[1]).let { if (it == 0.0) 1.0 else it }; val b = hypot(m[2].toDouble(), m[5].toDouble()).let { if (it == 0.0) 1.0 else it }
        return norm(atan2(top[0] / a * (1 - w) - m[2] / b * w, top[1] / a * (1 - w) - m[5] / b * w) / R)
    }

    /** The same thinning as the web app: no poor fixes, and no standing still drawn as a scribble. */
    fun keep(last: DoubleArray?, lat: Double, lng: Double, acc: Double) =
        acc <= 50 && (last == null || between(last[0], last[1], lat, lng).first >= max(5.0, min(acc / 2, 15.0)))

    /** Rings once on coming near; ready again after moving well away. */
    class Near(private var armed: Boolean) {
        fun hit(d: Double, radius: Double, acc: Double): Boolean {
            if (armed && d <= radius && acc < max(60.0, radius)) { armed = false; return true }
            if (d > radius * 1.5) armed = true
            return false
        }
    }

    /** When to set off to be there in daylight: a fifth more than the straight line. The same as trip.js. */
    fun leaveBy(sunset: Long, metres: Double, speed: Double, spare: Long) = sunset - (metres * 1.2 / speed * 1000).toLong() - spare

    /** Three good fixes in a row outside the circle; quiet for five minutes after the person has answered. The same as trip.js. */
    class Anchor {
        private var n = 0; private var quiet = 0L
        fun hit(d: Double, r: Double, acc: Double, now: Long): Boolean { if (acc >= max(30.0, r)) return false; n = if (d > r) n + 1 else 0; return n >= 3 && now >= quiet }
        fun hush(now: Long) { quiet = now + 300000; n = 0 }
    }

    /** The day's entry from the month that tell() sent. */
    fun day(state: JSONObject, at: Long): JSONObject? { val a = state.optJSONArray("days") ?: return null; return (0 until a.length()).map(a::getJSONObject).lastOrNull { it.getLong("d") <= at && at < it.getLong("d") + 90000000L } }

    data class Home(val name: String, val by: Long, val set: Long, val d: Double)
    fun home(state: JSONObject, pos: JSONObject?, now: Long): Home? {   // for the day it was set, until three hours after sunset
        val h = state.optJSONObject("home") ?: return null; val set = day(state, h.optLong("day"))?.optLong("set") ?: 0L; if (set == 0L || now > set + 10800000L) return null
        val d = pos?.let { between(it.getDouble("lat"), it.getDouble("lng"), h.getDouble("lat"), h.getDouble("lng")).first } ?: 0.0
        return Home(h.optString("name"), leaveBy(set, d, h.optDouble("v", 10.0), h.optLong("spare") * 60000), set, d)
    }

    /** "#fff" too: CSS allows it, Android's own parser does not. */
    fun hex(s: String) = if (s.length == 4 && s[0] == '#') "#" + s.drop(1).map { "$it$it" }.joinToString("") else s

    data class Face(val title: String, val big: String, val where: String, val sky: String)

    fun ago(ms: Long): String { val m = ms / 60000; return when { m < 2 -> "الآن"; m < 60 -> "قبل " + count(m, "دقيقة", "دقيقتين", "دقايق"); m < 1440 -> "قبل " + count(m / 60, "ساعة", "ساعتين", "ساعات"); else -> "قبل " + count(m / 1440, "يوم", "يومين", "أيام") } }
    private fun count(n: Long, one: String, two: String, few: String) = when (n) { 1L -> one; 2L -> two; in 3..10 -> "$n $few"; else -> "$n $one" }
    fun clock(t: Long): String = SimpleDateFormat("h:mm", Locale.US).format(Date(t)) + if (SimpleDateFormat("H", Locale.US).format(Date(t)).toInt() < 12) " ص" else " م"

    /** What the widget says. state is what app.js tell() sent; pos is the last position: lat, lng, t. */
    fun face(state: JSONObject, pos: JSONObject?, now: Long): Face {
        val goal = state.optJSONObject("goal"); val days = state.optJSONArray("days") ?: JSONArray()
        var sky = ""; var next = 0L
        for (i in 0 until days.length()) {
            val d = days.getJSONObject(i); val from = d.getLong("d"); val set = d.getLong("set"); val rise = d.getLong("rise")
            if (now >= from && now < from + 90000000L) sky = if (d.getBoolean("spring")) "حمل" else "فساد"
            if (next == 0L) next = if (rise > now) rise else if (set > now) set else 0L
            if (next != 0L && i >= 0 && sky.isNotEmpty() && now < from + 86400000L) { sky = (if (next == rise) "الشروق " else "الغروب ") + clock(next) + " · " + sky; break }
            if (next != 0L && sky.isNotEmpty()) { sky = "الشروق " + clock(next) + " · " + sky; break }
        }
        if (next == 0L) sky = ""
        if (goal == null) return Face("بوصلة", if (sky.isEmpty()) "ما فيه هدف" else sky.substringBefore(" · "), if (sky.isEmpty()) "افتح التطبيق واختر هدف" else "ما فيه هدف", sky.substringAfter(" · ", ""))
        if (pos == null) return Face(goal.getString("name"), "ننتظر موقعك", "افتح التطبيق مرة", sky)
        val (d, b) = between(pos.getDouble("lat"), pos.getDouble("lng"), goal.getDouble("lat"), goal.getDouble("lng"))
        val deg = String.format(Locale.US, "%03d", norm(b - state.optDouble("turn", 0.0)).roundToInt() % 360)
        return Face(goal.getString("name"), dist(d, state.optBoolean("sea")), "${wind(b)} \u2066$deg°\u2069 · ${ago(now - pos.getLong("t"))}", sky)
    }
}
