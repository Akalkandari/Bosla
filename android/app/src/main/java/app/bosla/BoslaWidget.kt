package app.bosla

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.*
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import kotlin.math.cos
import kotlin.math.roundToInt
import kotlin.math.sin

/** Target, distance and direction from the last known position, sunset and tide, and a button that saves this place. */
class BoslaWidget : AppWidgetProvider() {
    override fun onUpdate(c: Context, m: AppWidgetManager, ids: IntArray) = ids.forEach { m.updateAppWidget(it, views(c, height(m, it))) }
    override fun onAppWidgetOptionsChanged(c: Context, m: AppWidgetManager, id: Int, o: Bundle) = m.updateAppWidget(id, views(c, height(m, id)))

    companion object {
        private fun height(m: AppWidgetManager, id: Int) = m.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 110).let { if (it == 0) 110 else it }

        fun refresh(c: Context) {
            val m = AppWidgetManager.getInstance(c) ?: return
            m.getAppWidgetIds(ComponentName(c, BoslaWidget::class.java)).forEach { m.updateAppWidget(it, views(c, height(m, it))) }
            m.getAppWidgetIds(ComponentName(c, SaveWidget::class.java)).forEach { m.updateAppWidget(it, save(c)) }
            m.getAppWidgetIds(ComponentName(c, SkyWidget::class.java)).forEach { m.updateAppWidget(it, sky(c)) }
        }

        private fun colors(state: JSONObject): (String, String) -> Int { val col = state.optJSONObject("col"); return { k, d -> runCatching { Color.parseColor(Core.hex(col?.optString(k, d) ?: d)) }.getOrElse { Color.parseColor(d) } } }

        fun save(c: Context): RemoteViews { val color = colors(Store(c).state); return RemoteViews(c.packageName, R.layout.w_save).apply {
            setInt(R.id.saveBg, "setColorFilter", color("go", "#FF9A2E")); setInt(R.id.saveIcon, "setColorFilter", color("goink", "#1C0F00")); setOnClickPendingIntent(android.R.id.background, open(c, "save")) } }

        fun sky(c: Context, now: Long = System.currentTimeMillis()): RemoteViews {
            val state = Store(c).state; val color = colors(state); val f = Core.face(JSONObject(state.toString()).put("goal", JSONObject.NULL), null, now); val e = Core.day(state, now)?.optDouble("elong", -1.0) ?: -1.0
            return RemoteViews(c.packageName, R.layout.w_sky).apply {
                setInt(R.id.card, "setColorFilter", color("bg", "#0E110B")); setTextViewText(R.id.big, if (f.sky.isEmpty()) "افتح التطبيق" else f.big); setTextColor(R.id.big, color("go", "#FF9A2E"))
                setTextViewText(R.id.where, if (e < 0) "بالـ GPS مرة" else "${((1 - cos(Math.toRadians(e))) * 50).roundToInt()}% · ${f.sky}"); setTextColor(R.id.where, color("ink", "#E6ECD9"))
                if (e >= 0) setImageViewBitmap(R.id.moon, moon(e, color("ink", "#E6ECD9"))); setViewVisibility(R.id.moon, if (e < 0) View.GONE else View.VISIBLE); setOnClickPendingIntent(android.R.id.background, open(c, "sky"))
            }
        }
        /** The moon as it stands over Kuwait: growing, the right side is lit. */
        private fun moon(e: Double, ink: Int): Bitmap {
            val b = Bitmap.createBitmap(96, 96, Bitmap.Config.ARGB_8888); val k = Canvas(b); val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = ink; alpha = 50 }; k.drawCircle(48f, 48f, 44f, p); p.alpha = 255
            val w = (44 * cos(Math.toRadians(e))).toFloat(); val right = e < 180; val path = Path(); val n = 40   // the lit edge, then back along the shadow's edge
            for (i in 0..n) { val a = Math.PI * i / n; val x = (44 * sin(a)).toFloat() * if (right) 1 else -1; val y = (-44 * cos(a)).toFloat(); if (i == 0) path.moveTo(48 + x, 48 + y) else path.lineTo(48 + x, 48 + y) }
            for (i in n downTo 0) { val a = Math.PI * i / n; path.lineTo(48 + (w * sin(a)).toFloat() * if (right) 1 else -1, 48 - (44 * cos(a)).toFloat()) }
            path.close(); k.drawPath(path, p); return b
        }

        fun views(c: Context, heightDp: Int): RemoteViews {
            val s = Store(c); val state = s.state; val f = Core.face(state, s.pos, System.currentTimeMillis()); val color = colors(state)
            val ink = color("ink", "#E6ECD9"); val dim = color("dim", "#A3AE90"); val go = color("go", "#FF9A2E")
            return RemoteViews(c.packageName, R.layout.widget).apply {
                setInt(R.id.card, "setColorFilter", color("bg", "#0E110B")); setInt(R.id.saveBg, "setColorFilter", go); setInt(R.id.saveIcon, "setColorFilter", color("goink", "#1C0F00"))
                for ((id, text, tint) in listOf(Triple(R.id.title, f.title, ink), Triple(R.id.big, f.big, go), Triple(R.id.where, f.where, ink), Triple(R.id.sky, f.sky, dim))) { setTextViewText(id, text); setTextColor(id, tint) }
                setViewVisibility(R.id.sky, if (f.sky.isEmpty() || heightDp < 124) View.GONE else View.VISIBLE)
                setViewVisibility(R.id.title, if (heightDp < 76) View.GONE else View.VISIBLE)   // on one row the distance alone
                setViewVisibility(R.id.where, if (heightDp < 92) View.GONE else View.VISIBLE)
                setOnClickPendingIntent(android.R.id.background, open(c, "goal")); setOnClickPendingIntent(R.id.save, open(c, "save"))
            }
        }

        fun open(c: Context, what: String): PendingIntent = PendingIntent.getActivity(c, what.hashCode(),
            Intent(c, MainActivity::class.java).setAction("app.bosla.$what").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
}

/** Only the button that saves this place. */
class SaveWidget : AppWidgetProvider() { override fun onUpdate(c: Context, m: AppWidgetManager, ids: IntArray) = ids.forEach { m.updateAppWidget(it, BoslaWidget.save(c)) } }

/** Only the next sunrise or sunset, and the moon. */
class SkyWidget : AppWidgetProvider() { override fun onUpdate(c: Context, m: AppWidgetManager, ids: IntArray) = ids.forEach { m.updateAppWidget(it, BoslaWidget.sky(c)) } }
