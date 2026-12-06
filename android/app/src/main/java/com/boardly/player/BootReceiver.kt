package com.boardly.player

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Relaunch the player after a power cut so the menu comes back without anyone touching the TV. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val updated = intent.action == Intent.ACTION_MY_PACKAGE_REPLACED
        if (updated) Diag.add(context, "updated", "to Boardly ${BuildConfig.VERSION_NAME}")
        val launch = Intent(context, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            .putExtra(MainActivity.EXTRA_FROM, if (updated) "updated" else "boot")
        context.startActivity(launch)
    }
}
