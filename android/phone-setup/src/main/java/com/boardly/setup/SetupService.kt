package com.boardly.setup

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.os.IBinder
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.CopyOnWriteArrayList

/**
 * Foreground service that keeps the phone's Boardly Helper bridge alive while the user switches back
 * to Chrome / Boardly PWA on the same phone to tap "Install and connect".
 */
class SetupService : Service() {
    private var worker: HelperWorker? = null
    private var thread: Thread? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        ensureChannel()
        startForeground(NOTIF_ID, buildNotification("Ready to set up TVs on Wi-Fi"))

        if (intent?.action == ACTION_STOP) {
            worker?.stop()
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }

        if (worker == null) {
            val w = HelperWorker(this) { msg -> appendLog(msg) }
            worker = w
            thread = Thread({ w.startPollingLoop() }, "BoardlyPhoneSetup").apply {
                isDaemon = true
                start()
            }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        worker?.stop()
        worker = null
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun ensureChannel() {
        val mgr = getSystemService(NotificationManager::class.java)
        if (mgr.getNotificationChannel(CHANNEL_ID) == null) {
            mgr.createNotificationChannel(
                NotificationChannel(CHANNEL_ID, "Boardly Phone Setup", NotificationManager.IMPORTANCE_LOW),
            )
        }
    }

    private fun buildNotification(text: String): Notification {
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        return Notification.Builder(this, CHANNEL_ID)
            .setContentTitle("Boardly Phone Setup")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.stat_sys_download_done)
            .setContentIntent(open)
            .setOngoing(true)
            .build()
    }

    companion object {
        const val CHANNEL_ID = "boardly_phone_setup"
        const val NOTIF_ID = 4468
        const val ACTION_STOP = "com.boardly.setup.STOP"

        val logs = CopyOnWriteArrayList<String>()
        @Volatile var listener: (() -> Unit)? = null

        fun appendLog(msg: String) {
            val stamp = SimpleDateFormat("HH:mm:ss", Locale.US).format(Date())
            logs.add("[$stamp] $msg")
            while (logs.size > 60) logs.removeAt(0)
            listener?.invoke()
        }
    }
}
