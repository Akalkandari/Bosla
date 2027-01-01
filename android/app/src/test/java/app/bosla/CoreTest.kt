package app.bosla

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.hardware.SensorManager
import android.view.View
import android.widget.FrameLayout
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.util.TimeZone
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin

@RunWith(RobolectricTestRunner::class) @Config(sdk = [34], qualifiers = "ar-w411dp-h800dp-xhdpi") @GraphicsMode(GraphicsMode.Mode.NATIVE)
class CoreTest {
    private val c: Context get() = RuntimeEnvironment.getApplication()

    @Test fun distanceAndWords() {
        val (d, b) = Core.between(29.3759, 47.9774, 29.318333, 48.338333)
        assertEquals(35560.0, d, 150.0); assertEquals(100.3, b, .3); assertEquals("35.6 كم", Core.dist(35560.0, false)); assertEquals("19.2 ميل بحري", Core.dist(35560.0, true)); assertEquals("85 متر", Core.dist(85.0, true))
        assertEquals("شمال", Core.wind(359.0)); assertEquals("جنوب شرق", Core.wind(134.0))
    }

    @Test fun pointsWhereThePhonePoints() {   // the matrix of a phone facing east, raised by p
        for (p in listOf(0.0, 30.0, 60.0, 80.0, 89.9, 110.0)) {
            val r = Math.toRadians(p); val x = doubleArrayOf(0.0, -1.0, 0.0); val y = doubleArrayOf(cos(r), 0.0, sin(r)); val z = doubleArrayOf(-sin(r), 0.0, cos(r))
            val m = FloatArray(9) { doubleArrayOf(x[it / 3], y[it / 3], z[it / 3])[it % 3].toFloat() }
            assertEquals("raised $p", 90.0, Core.pointing(m, 0), .1)
        }
        assertEquals(90.0, Core.pointing(floatArrayOf(1f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 1f), 90), .01)
        val m = FloatArray(9); SensorManager.getRotationMatrixFromVector(m, floatArrayOf(0f, 0f, 0f, 1f)); assertEquals(0.0, Core.pointing(m, 0), .01)
    }

    @Test fun trackAndAlert() {
        assertTrue(Core.keep(null, 29.0, 48.0, 10.0)); assertFalse(Core.keep(null, 29.0, 48.0, 80.0)); val p = doubleArrayOf(29.0, 48.0)
        assertFalse(Core.keep(p, 29.00002, 48.0, 5.0)); assertTrue(Core.keep(p, 29.0001, 48.0, 5.0))
        val n = Core.Near(true); assertFalse(n.hit(300.0, 100.0, 5.0)); assertTrue(n.hit(90.0, 100.0, 5.0)); assertFalse(n.hit(80.0, 100.0, 5.0)); assertFalse(n.hit(200.0, 100.0, 5.0)); assertTrue(n.hit(99.0, 100.0, 5.0))
        val b = Core.Near(false); assertFalse(b.hit(20.0, 100.0, 5.0)); assertFalse(b.hit(400.0, 100.0, 5.0)); assertTrue(b.hit(50.0, 100.0, 5.0))
        val s = Store(c); s.add("k1", 29.1, 48.1, 5); s.add("k1", 29.2, 48.2, 6); File(c.filesDir, "trip-k1.txt").appendText("[29.3,4")
        assertEquals("[[29.1,48.1,5],[29.2,48.2,6]]", JSONArray(s.points("k1", 0)).toString()); assertEquals(1, JSONArray(s.points("k1", 1)).length()); assertEquals(29.2, s.last("k1")!![0], 0.0); s.drop("k1"); assertEquals("[]", s.points("k1", 0))
    }

    private val day = 1798750800000L   // 1 Jan 2027, midnight in Kuwait
    private fun state(goal: Boolean, sport: Boolean = false) = JSONObject().put("sea", true).put("radius", 100).put("turn", 0)
        .put("days", JSONArray().put(d(0, false)).put(d(1, true))).put("goal", if (goal) JSONObject().put("name", "محدق القوع").put("lat", 29.318333).put("lng", 48.338333) else JSONObject.NULL)
        .put("col", if (sport) JSONObject("""{"bg":"#eceeea","ink":"#10130f","dim":"#555d53","go":"#e03a00","goink":"#fff"}""") else JSONObject("""{"bg":"#0e110b","ink":"#e6ecd9","dim":"#a3ae90","go":"#ff9a2e","goink":"#1c0f00"}"""))
    private fun d(i: Int, spring: Boolean) = (day + i * 86400000L).let { JSONObject().put("d", it).put("rise", it + 24120000).put("set", it + 61200000).put("spring", spring) }

    @Test fun widgetWords() {
        TimeZone.setDefault(TimeZone.getTimeZone("Asia/Kuwait")); val pos = JSONObject().put("lat", 29.3759).put("lng", 47.9774).put("t", day + 43000000)
        val f = Core.face(state(true), pos, day + 43300000); assertEquals("محدق القوع", f.title); assertEquals("19.2 ميل بحري", f.big); assertEquals("شرق \u2066100°\u2069 · قبل 5 دقايق", f.where); assertEquals("الغروب 5:00 م · فساد", f.sky)
        assertEquals("الشروق 6:42 ص · فساد", Core.face(state(true), pos, day + 1000).sky); assertEquals("الشروق 6:42 ص · فساد", Core.face(state(true), pos, day + 70000000).sky)
        assertEquals("قبل 12 دقيقة", Core.ago(720000)); assertEquals("قبل ساعتين", Core.ago(7300000)); assertEquals("قبل 3 أيام", Core.ago(3 * 86400000L)); assertEquals("", Core.face(state(true), pos, day + 40 * 86400000L).sky)
        assertEquals("الغروب 5:00 م", Core.face(state(false), null, day + 43300000).big); assertEquals("ما فيه هدف", Core.face(JSONObject(), null, 0).big); assertEquals("ننتظر موقعك", Core.face(state(true), null, day).big)
    }

    @Test fun anchorHomeAndTrip() {
        val a = Core.Anchor(); repeat(5) { assertFalse(a.hit(30.0, 40.0, 5.0, 1000)) }; assertFalse(a.hit(60.0, 40.0, 5.0, 2000)); assertFalse(a.hit(900.0, 40.0, 80.0, 2500)); assertFalse(a.hit(61.0, 40.0, 5.0, 3000)); assertTrue(a.hit(62.0, 40.0, 5.0, 4000))
        a.hush(5000); repeat(4) { assertFalse(a.hit(90.0, 40.0, 5.0, 9000)) }; assertTrue(a.hit(90.0, 40.0, 5.0, 305000))
        val s = state(false).put("home", JSONObject().put("name", "بيت").put("lat", 29.3759).put("lng", 47.9774).put("v", 10).put("spare", 30).put("day", day)); val set = day + 61200000
        val h = Core.home(s, JSONObject().put("lat", 29.3759).put("lng", 47.9774), day)!!; assertEquals(set - 1800000, h.by); assertNull(Core.home(s, null, set + 10800001)); assertEquals(set - 3600000 - 1800000, Core.leaveBy(set, 30000.0, 10.0, 1800000))
        val st = Store(c); fun r(i: Int, t: Int) = state(false).put("route", JSONObject().put("t", t).put("i", i).put("stops", JSONArray("""[{"name":"a","lat":29,"lng":48},{"name":"b","lat":29.1,"lng":48}]""")))
        st.take(r(0, 7)); assertEquals("b", st.next()); assertNull(st.next()); assertEquals("b", st.state.getJSONObject("goal").getString("name"))
        st.take(r(0, 7)); assertEquals(1, st.state.getJSONObject("route").getInt("i")); assertEquals("b", st.state.getJSONObject("goal").getString("name")); st.take(r(0, 8)); assertEquals(0, st.state.getJSONObject("route").getInt("i"))
        assertTrue(TripService.busy(s)); assertFalse(TripService.busy(state(false)))
    }

    @Test fun widgetDraws() {
        val out = File("build/shots").apply { mkdirs() }; val now = System.currentTimeMillis(); val dn = now - (now + 10800000) % 86400000
        fun shot(name: String, s: JSONObject, w: Int, h: Int, elong: Double = 60.0, make: (Int) -> android.widget.RemoteViews = { BoslaWidget.views(c, it) }) {
            s.put("days", JSONArray().apply { for (i in 0..1) put(JSONObject().put("d", dn + i * 86400000L).put("rise", dn + i * 86400000L + 24120000).put("set", dn + i * 86400000L + 61200000).put("spring", true).put("elong", elong)) })
            Store(c).state = s; Store(c).pos = JSONObject().put("lat", 29.3759).put("lng", 47.9774).put("t", now - 300000)
            val v = make(h).apply(c, FrameLayout(c)); val k = c.resources.displayMetrics.density
            v.measure(View.MeasureSpec.makeMeasureSpec((w * k).toInt(), View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec((h * k).toInt(), View.MeasureSpec.EXACTLY)); v.layout(0, 0, v.measuredWidth, v.measuredHeight)
            for (id in listOf(R.id.title, R.id.big, R.id.where, R.id.sky)) v.findViewById<TextView>(id)?.let { if (it.visibility == View.VISIBLE) { assertTrue("$name cut", it.layout.getEllipsisCount(0) == 0); assertTrue("$name high", it.top >= 0 && it.bottom <= (it.parent as View).height && (it.parent as View).let { p -> p.top >= 4 && p.bottom <= v.height - 4 }) } }
            val b = Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888); Canvas(b).apply { drawColor(Color.GRAY); v.draw(this) }; File(out, "$name.png").outputStream().use { b.compress(Bitmap.CompressFormat.PNG, 100, it) }
        }
        shot("goal", state(true), 330, 130); shot("sun", state(true, true), 260, 110); shot("none", state(false), 330, 130); shot("thin", state(true), 260, 56)
        shot("save", state(true), 60, 60) { BoslaWidget.save(c) }; shot("sky", state(true), 150, 62) { BoslaWidget.sky(c) }; shot("sky2", state(true, true), 130, 56, 250.0) { BoslaWidget.sky(c) }
    }
}
