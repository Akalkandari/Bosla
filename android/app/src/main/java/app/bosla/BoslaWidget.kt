package app.bosla

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews

/** Target, distance and direction from the last known position, sunset and tide, and a button that saves this place. */
class BoslaWidget : AppWidgetProvider() {
    override fun onUpdate(c: Context, m: AppWidgetManager, ids: IntArray) = ids.forEach { m.updateAppWidget(it, views(c, height(m, it))) }
    override fun onAppWidgetOptionsChanged(c: Context, m: AppWidgetManager, id: Int, o: Bundle) = m.updateAppWidget(id, views(c, height(m, id)))

    companion object {
        private fun height(m: AppWidgetManager, id: Int) = m.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 110).let { if (it == 0) 110 else it }

        fun refresh(c: Context) {
            val m = AppWidgetManager.getInstance(c) ?: return
            m.getAppWidgetIds(ComponentName(c, BoslaWidget::class.java)).forEach { m.updateAppWidget(it, views(c, height(m, it))) }
        }

        fun views(c: Context, heightDp: Int): RemoteViews {
            val s = Store(c); val state = s.state; val f = Core.face(state, s.pos, System.currentTimeMillis()); val col = state.optJSONObject("col")
            fun color(k: String, d: String) = runCatching { Color.parseColor(Core.hex(col?.optString(k, d) ?: d)) }.getOrElse { Color.parseColor(d) }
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
