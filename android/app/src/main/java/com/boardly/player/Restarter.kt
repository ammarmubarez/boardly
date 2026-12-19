package com.boardly.player

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Process

/**
 * 0.9, a restart that really restarts: the whole app, not only its screen. This screen runs in its own small process
 * (":restart" in the manifest). The player asks for it and then ends its own process, which hands back everything
 * Android gave it, video decoders included; this screen waits for that, opens the player again as if it had just
 * been opened, and goes away. Nothing shows on the TV but a moment of black.
 */
class Restarter : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val pid = intent.getIntExtra(EXTRA_PID, -1)
        val reason = intent.getStringExtra(EXTRA_REASON) ?: "restarted"
        // the player has already ended itself; make sure, in case it was slow
        if (pid > 0 && pid != Process.myPid()) try { Process.killProcess(pid) } catch (_: Exception) { }
        window.decorView.postDelayed({
            startActivity(Intent(this, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
                .putExtra(MainActivity.EXTRA_FROM, "restart")
                .putExtra(EXTRA_REASON, reason))
            finish()
            overridePendingTransition(0, 0)
            Process.killProcess(Process.myPid())
        }, 400)
    }

    companion object {
        const val EXTRA_PID = "boardly_pid"
        const val EXTRA_REASON = "boardly_reason"

        /** End the app and open it again. Call on the main thread. */
        fun restart(activity: Activity, reason: String) {
            Diag.add(activity, "app_restart", reason)
            activity.startActivity(Intent(activity, Restarter::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                .putExtra(EXTRA_PID, Process.myPid())
                .putExtra(EXTRA_REASON, reason))
            activity.overridePendingTransition(0, 0)
            activity.finish()
            Process.killProcess(Process.myPid())
        }

        private const val PREFS = "boardly_restart"

        /** The TV restarting itself (it ran out of video decoders): at most once in 10 minutes, so it can't loop. */
        fun mayRestartItself(ctx: Context): Boolean {
            val p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val now = System.currentTimeMillis()
            if (now - p.getLong("self_at", 0) < 10 * 60_000L) return false
            p.edit().putLong("self_at", now).commit()
            return true
        }
    }
}
