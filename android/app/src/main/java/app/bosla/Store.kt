package app.bosla

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** The little that the service and the widget share with the screens. */
class Store(private val c: Context) {
    private val p = c.getSharedPreferences("bosla", Context.MODE_PRIVATE)
    private fun json(k: String) = p.getString(k, null)?.let { runCatching { JSONObject(it) }.getOrNull() }
    var state: JSONObject
        get() = json("state") ?: JSONObject()
        set(v) = p.edit().putString("state", v.toString()).apply()
    var pos: JSONObject?
        get() = json("pos")
        set(v) = p.edit().putString("pos", v.toString()).apply()
    /** What the page says, except that a trip which went on in the dark keeps its later stop. */
    fun take(s: JSONObject) {
        val r = s.optJSONObject("route"); val old = state.optJSONObject("route")
        if (r != null && old != null && r.optLong("t") == old.optLong("t") && old.optInt("i") > r.optInt("i")) { r.put("i", old.optInt("i")); s.put("goal", stop(r)) }
        state = s
    }
    private fun stop(r: JSONObject) = r.getJSONArray("stops").getJSONObject(r.getInt("i"))
    /** On to the next stop of the trip. Its name, or null when this was the last. */
    fun next(): String? {
        val s = state; val r = s.optJSONObject("route") ?: return null; if (r.optInt("i") + 1 >= r.getJSONArray("stops").length()) return null
        r.put("i", r.optInt("i") + 1); s.put("goal", stop(r)); state = s; return stop(r).optString("name")
    }
    var stopped: Boolean
        get() = p.getBoolean("stopped", false)
        set(v) = p.edit().putBoolean("stopped", v).apply()

    private fun file(id: String) = File(c.filesDir, "trip-" + id.filter { it.isLetterOrDigit() } + ".txt")
    fun add(id: String, lat: Double, lng: Double, t: Long) = synchronized(LOCK) { file(id).appendText("[%.6f,%.6f,%d]\n".format(java.util.Locale.US, lat, lng, t)) }
    fun last(id: String): DoubleArray? = synchronized(LOCK) { rows(id).lastOrNull()?.let { doubleArrayOf(it.getDouble(0), it.getDouble(1)) } }
    fun points(id: String, from: Int): String = synchronized(LOCK) { rows(id).drop(from).joinToString(",", "[", "]") }
    fun drop(id: String) = synchronized(LOCK) { file(id).delete() }
    private fun rows(id: String): List<JSONArray> = file(id).takeIf { it.exists() }?.readLines()?.mapNotNull { runCatching { JSONArray(it) }.getOrNull() } ?: emptyList()   // a line cut by a dead battery is skipped
    private companion object { val LOCK = Any() }
}
