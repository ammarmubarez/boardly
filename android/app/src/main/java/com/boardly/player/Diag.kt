package com.boardly.player

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.os.Environment
import android.os.PowerManager
import android.os.StatFs
import android.os.SystemClock
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import kotlin.random.Random

/**
 * 0.8: this TV's own diagnostic log, kept in a file so it outlives restarts, power cuts and outages. The player page
 * sends it to Boardly when it can (window.BoardlyNative.diagnostics) and the sent part is dropped
 * ([dropUpTo]). Events: the box starting (and whether it shut down cleanly first: no means a power cut or the plug),
 * shutting down, network lost / back, standby, Boardly leaving the screen, the page crashing, low memory, and how
 * Android last closed the app (crash, out of memory, force stop, …).
 */
object Diag {
    private const val FILE = "diag.json"
    private const val KEEP = 300
    private const val PREFS = "boardly_diag"
    private val lock = Any()

    fun add(ctx: Context, kind: String, message: String = "", at: Long = System.currentTimeMillis()) {
        synchronized(lock) {
            val all = read(ctx)
            all.put(JSONObject()
                .put("id", "a-${at.toString(36)}-${Random.nextInt(0, Int.MAX_VALUE).toString(36)}")
                .put("t", at).put("k", kind).put("m", message.take(300)))
            write(ctx, if (all.length() > KEEP) JSONArray().apply { for (i in all.length() - KEEP until all.length()) put(all.get(i)) } else all)
        }
    }

    /** The log and the TV's readings, for the page to send. */
    fun report(ctx: Context): String = synchronized(lock) {
        JSONObject().put("events", read(ctx)).put("vitals", vitals(ctx)).toString()
    }

    /** Boardly has the events up to this time: drop them. */
    fun dropUpTo(ctx: Context, upTo: Long) = synchronized(lock) {
        val all = read(ctx)
        val keep = JSONArray()
        for (i in 0 until all.length()) all.optJSONObject(i)?.let { if (it.optLong("t") > upTo) keep.put(it) }
        write(ctx, keep)
    }

    private fun file(ctx: Context) = File(ctx.filesDir, FILE)
    private fun read(ctx: Context): JSONArray = try { JSONArray(file(ctx).readText()) } catch (_: Exception) { JSONArray() }
    private fun write(ctx: Context, a: JSONArray) {
        try {
            val tmp = File(ctx.filesDir, "$FILE.tmp")
            tmp.writeText(a.toString())
            tmp.renameTo(file(ctx))
        } catch (_: Exception) { }
    }

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** Every minute while the app runs: the last sign of life, to tell how long the box was off after a power cut. */
    fun alive(ctx: Context) = prefs(ctx).edit().putLong("alive_at", System.currentTimeMillis()).apply()

    fun shuttingDown(ctx: Context, reboot: Boolean) {
        prefs(ctx).edit().putLong("shutdown_at", System.currentTimeMillis()).commit()
        add(ctx, "box_shutdown", if (reboot) "the box is restarting" else "the box is turning off")
    }

    /**
     * When the app starts: a new boot of the box since last time (and whether it was shut down cleanly), and how Android
     * last closed the app, each logged once.
     */
    fun appStarted(ctx: Context, how: String) {
        val p = prefs(ctx)
        val now = System.currentTimeMillis()
        val bootAt = now - SystemClock.elapsedRealtime()
        val lastBoot = p.getLong("boot_at", 0)
        if (lastBoot == 0L || Math.abs(bootAt - lastBoot) > 120_000) {
            val alive = p.getLong("alive_at", 0)
            val clean = p.getLong("shutdown_at", 0) > lastBoot && lastBoot != 0L
            val offFor = if (alive in 1 until bootAt) " (it was off about ${minutes(bootAt - alive)})" else ""
            if (lastBoot != 0L) add(ctx, "box_boot",
                (if (clean) "after a normal shutdown or restart" else "without shutting down first: a power cut, or it was unplugged") + offFor, bootAt)
            p.edit().putLong("boot_at", bootAt).apply()
        }
        lastExit(ctx)?.let { (at, text) ->
            if (at > p.getLong("exit_seen", 0)) {
                p.edit().putLong("exit_seen", at).apply()
                add(ctx, "prev_exit", text, at)
            }
        }
        add(ctx, "app_start", how)
        alive(ctx)
    }

    /** How Android last ended the app (Android 11+). */
    private fun lastExit(ctx: Context): Pair<Long, String>? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return null
        return try {
            val am = ctx.getSystemService(ActivityManager::class.java)
            val info = am.getHistoricalProcessExitReasons(ctx.packageName, 0, 1).firstOrNull() ?: return null
            info.timestamp to describe(info)
        } catch (_: Exception) { null }
    }

    private fun describe(i: ApplicationExitInfo): String {
        val why = when (i.reason) {
            ApplicationExitInfo.REASON_CRASH -> "the app crashed"
            ApplicationExitInfo.REASON_CRASH_NATIVE -> "the app crashed (native)"
            ApplicationExitInfo.REASON_ANR -> "the app froze and Android closed it"
            ApplicationExitInfo.REASON_LOW_MEMORY -> "Android closed it to free memory"
            ApplicationExitInfo.REASON_USER_REQUESTED -> "someone force-stopped it, or it was updated"
            ApplicationExitInfo.REASON_USER_STOPPED -> "someone stopped it"
            ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE -> "Android closed it for using too much"
            ApplicationExitInfo.REASON_SIGNALED -> "Android ended it (signal ${i.status})"
            ApplicationExitInfo.REASON_EXIT_SELF -> "it closed itself"
            ApplicationExitInfo.REASON_DEPENDENCY_DIED -> "a part it depends on stopped (e.g. the WebView updated)"
            ApplicationExitInfo.REASON_PERMISSION_CHANGE -> "a permission changed"
            ApplicationExitInfo.REASON_INITIALIZATION_FAILURE -> "it failed to start"
            else -> if (Build.VERSION.SDK_INT >= 33 && i.reason == ApplicationExitInfo.REASON_PACKAGE_UPDATED) "it was updated" else "other (${i.reason})"
        }
        val desc = i.description?.takeIf { it.isNotBlank() }?.let { ": ${it.take(120)}" } ?: ""
        return "$why$desc, using ${i.pss / 1024} MB"
    }

    fun minutes(ms: Long): String {
        val m = ms / 60_000
        return if (m < 60) "$m min" else if (m < 1440) "${m / 60} h ${m % 60} min" else "${m / 1440} d ${(m % 1440) / 60} h"
    }

    /** The TV's readings now: network and Wi-Fi signal, memory, storage, how long the box has been up, standby. */
    fun vitals(ctx: Context): JSONObject {
        val v = JSONObject()
        try {
            val am = ctx.getSystemService(ActivityManager::class.java)
            val mi = ActivityManager.MemoryInfo().also { am.getMemoryInfo(it) }
            v.put("ramFreeMb", mi.availMem / 1048576).put("ramTotalMb", mi.totalMem / 1048576).put("lowRam", mi.lowMemory)
        } catch (_: Exception) { }
        try {
            val st = StatFs(Environment.getDataDirectory().path)
            v.put("storageFreeMb", st.availableBytes / 1048576)
        } catch (_: Exception) { }
        try {
            val cm = ctx.getSystemService(ConnectivityManager::class.java)
            val caps = cm.getNetworkCapabilities(cm.activeNetwork)
            v.put("net", when {
                caps == null -> "none"
                caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "ethernet"
                caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
                else -> "other"
            })
            if (caps != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && caps.signalStrength != NetworkCapabilities.SIGNAL_STRENGTH_UNSPECIFIED) {
                v.put("wifiDbm", caps.signalStrength)
            }
            if (caps != null) v.put("downMbps", caps.linkDownstreamBandwidthKbps / 1000)
            // the TV's address on the store's network: Boardly Helper finds the same TV there and reads its serial and MAC
            cm.getLinkProperties(cm.activeNetwork)?.linkAddresses
                ?.firstOrNull { it.address is java.net.Inet4Address && !it.address.isLoopbackAddress }
                ?.let { v.put("ip", it.address.hostAddress) }
        } catch (_: Exception) { }
        try { v.put("screenOn", ctx.getSystemService(PowerManager::class.java).isInteractive) } catch (_: Exception) { }
        v.put("uptimeMin", SystemClock.elapsedRealtime() / 60_000)
        v.put("app", BuildConfig.VERSION_NAME).put("android", Build.VERSION.RELEASE).put("model", Build.MODEL)
        try { WebView.getCurrentWebViewPackage()?.versionName?.let { v.put("webview", it) } } catch (_: Exception) { }
        lastExit(ctx)?.let { v.put("lastExit", it.second) }
        return v
    }

    /** "wifi -78 dBm" every 5 minutes: worth a line when it's weak (at most once an hour). */
    fun checkSignal(ctx: Context) {
        val dbm = try { vitals(ctx).optInt("wifiDbm", 0) } catch (_: Exception) { 0 }
        if (dbm == 0 || dbm > WEAK_DBM) return
        val p = prefs(ctx)
        if (System.currentTimeMillis() - p.getLong("weak_at", 0) < 3_600_000) return
        p.edit().putLong("weak_at", System.currentTimeMillis()).apply()
        add(ctx, "wifi_weak", "signal $dbm dBm (below $WEAK_DBM is unreliable: move the router or the box, or use a cable)")
    }

    private const val WEAK_DBM = -75
}
