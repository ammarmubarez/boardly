package com.boardly.player

import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * "Update the app" on the TV's Home screen: downloads the newest Boardly TV app from the Boardly server (/tv), checks
 * it really is Boardly and newer, and hands it to Android's installer. Android shows one "Install" screen to confirm
 * (OK on the remote); on Android 12+ later updates may go through without it. The app restarts by itself afterwards
 * (BootReceiver listens for MY_PACKAGE_REPLACED), still paired and on its menu.
 *
 * Progress goes to the page as { state, message, pct }: downloading, confirm, installing, permission, error.
 *
 * 0.6: the overnight update ([quiet]): Boardly tells the TV during the store's quiet hours. Nothing appears on the
 * screen; if Android wants someone to press OK after all, the install is called off ("needs-ok") rather than leaving
 * an Install screen over the menu until the morning. Android lets it through without an OK on Android 12+ when the
 * app updates itself, declares UPDATE_PACKAGES_WITHOUT_USER_ACTION and may install apps ([canUpdateQuietly]).
 */
class Updater(private val activity: Activity, private val report: (state: String, message: String, pct: Int?) -> Unit) {

    /** whether the update under way is the overnight one (its progress goes to window.boardlyQuietUpdate) */
    val quiet get() = InstallResult.quiet

    fun start(url: String, quiet: Boolean = false) {
        InstallResult.quiet = quiet
        if (!url.startsWith("https://") && !url.startsWith("http://")) return report("error", "That isn't a download address.", null)
        // Android only lets an app install updates once the TV allows it ("Install unknown apps" for Boardly)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !activity.packageManager.canRequestPackageInstalls()) {
            if (quiet) return report("permission", "Installing isn't allowed for Boardly on this TV yet.", null)
            report("permission", "First allow Boardly to install its updates: turn on “Allow from this source”, then press Back and choose Update again.", null)
            try {
                activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}")))
            } catch (_: Exception) {
                report("error", "Open Settings → Apps → Special app access → Install unknown apps, and turn it on for Boardly.", null)
            }
            return
        }
        Thread {
            try {
                val apk = download(url)
                check(apk)
                install(apk)
            } catch (e: Exception) {
                report("error", e.message ?: "The update didn't work. Try again.", null)
            }
        }.start()
    }

    private fun download(url: String): File {
        val file = File(activity.cacheDir, "boardly-update.apk")
        var conn = URL(url).openConnection() as HttpURLConnection
        var hops = 0
        while (conn.responseCode in 300..399 && hops++ < 5) {
            val next = URL(conn.url, conn.getHeaderField("Location"))
            conn.disconnect()
            conn = next.openConnection() as HttpURLConnection
        }
        if (conn.responseCode != 200) throw Exception("Couldn't download the update (${conn.responseCode}). Try again later.")
        val total = conn.contentLengthLong
        var done = 0L
        var lastPct = -1
        conn.inputStream.use { input ->
            file.outputStream().use { out ->
                val buf = ByteArray(64 * 1024)
                while (true) {
                    val n = input.read(buf)
                    if (n < 0) break
                    out.write(buf, 0, n)
                    done += n
                    val pct = if (total > 0) (done * 100 / total).toInt() else -1
                    if (pct != lastPct && pct % 5 == 0) { lastPct = pct; report("downloading", "Downloading…", pct.coerceAtLeast(0)) }
                }
            }
        }
        conn.disconnect()
        return file
    }

    /** Only Boardly, and only a newer version, ever gets installed. */
    @Suppress("DEPRECATION")
    private fun check(apk: File) {
        val info = activity.packageManager.getPackageArchiveInfo(apk.path, 0) ?: throw Exception("The download isn't a valid app. Try again.")
        if (info.packageName != activity.packageName) throw Exception("The download isn't the Boardly TV app.")
        val newCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode else info.versionCode.toLong()
        if (newCode <= BuildConfig.VERSION_CODE) throw Exception("This TV already has the newest Boardly app.")
    }

    private fun install(apk: File) {
        report("installing", "Installing…", null)
        val installer = activity.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(activity.packageName)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
        val id = installer.createSession(params)
        installer.openSession(id).use { session ->
            session.openWrite("boardly.apk", 0, apk.length()).use { out ->
                apk.inputStream().use { it.copyTo(out) }
                session.fsync(out)
            }
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0)
            val done = PendingIntent.getBroadcast(activity, id, Intent(activity, InstallResult::class.java), flags)
            session.commit(done.intentSender)
        }
    }

    /** Android's answer: ask the person to confirm, or say why it failed. Success restarts the app (BootReceiver). */
    class InstallResult : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
                PackageInstaller.STATUS_PENDING_USER_ACTION -> if (quiet) {
                    // nobody is there to press OK: call it off instead of leaving the Install screen on the menu board
                    val id = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1)
                    if (id >= 0) try { context.packageManager.packageInstaller.abandonSession(id) } catch (_: Exception) {}
                    listener?.invoke("needs-ok", "Android asked for an OK to install")
                } else {
                    @Suppress("DEPRECATION")
                    val confirm = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
                    listener?.invoke("confirm", "Choose Install on the next screen (OK on the remote).")
                    context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                }
                PackageInstaller.STATUS_SUCCESS -> listener?.invoke("installing", "Updated. Restarting…")
                PackageInstaller.STATUS_FAILURE_ABORTED -> listener?.invoke("error", "The update was cancelled. Choose Update to try again.")
                else -> listener?.invoke("error", "The update didn't install: ${intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "unknown reason"}.")
            }
        }

        companion object {
            /** set by MainActivity while it runs, to pass the result on to the page */
            @Volatile var listener: ((String, String) -> Unit)? = null
            /** the update under way is the overnight one: never ask anyone to confirm */
            @Volatile var quiet = false
        }
    }

    companion object {
        /** Android installs this app's own updates without anyone pressing OK (Android 12+, installing allowed for Boardly). */
        fun canUpdateQuietly(context: Context): Boolean =
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && context.packageManager.canRequestPackageInstalls()
    }
}
