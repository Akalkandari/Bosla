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
