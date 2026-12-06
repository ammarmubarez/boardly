package com.boardly.player

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * 0.8: the box is turning off or restarting normally. Written down, so that when it starts again Boardly can tell a
 * normal shutdown from a power cut ([Diag.appStarted]).
 */
class ShutdownReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        Diag.shuttingDown(context, intent.action == Intent.ACTION_REBOOT)
    }
}
