package com.boardly.player

import android.content.Context
import android.net.ConnectivityManager
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.URL
import java.util.concurrent.ExecutorCompletionService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * Finds the computer running Boardly on this TV's Wi-Fi, so nobody has to type its address:
 * asks every address in the TV's /24 for http://<ip>:3000/api/device/hello and takes the first that answers
 * {"app":"boardly"}. A full sweep takes a few seconds.
 */
object Discovery {
    const val PORT = 3000

    /** The TV's own IPv4 address, e.g. 192.168.1.40, or null without a network. */
    fun ownAddress(context: Context): Inet4Address? {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val props = cm.getLinkProperties(cm.activeNetwork) ?: return null
        return props.linkAddresses.map { it.address }.filterIsInstance<Inet4Address>().firstOrNull { !it.isLoopbackAddress }
    }

    /** "http://192.168.1.23:3000/player", or null if nothing answered. Blocking: call off the main thread. */
    fun find(context: Context, preferHost: String? = null): String? {
        val me = ownAddress(context) ?: return null
        val b = me.address.map { it.toInt() and 0xff }
        val prefix = "${b[0]}.${b[1]}.${b[2]}."
        // the last known address first (it may just have been off for a moment), then the rest of the network
        val hosts = buildList {
            if (preferHost != null && preferHost.startsWith(prefix)) add(preferHost)
            for (i in 1..254) { val h = "$prefix$i"; if (h != me.hostAddress && h != preferHost) add(h) }
        }
        val pool = Executors.newFixedThreadPool(48)
        try {
            val done = ExecutorCompletionService<String?>(pool)
            hosts.forEach { h -> done.submit { if (isBoardly(h)) h else null } }
            var left = hosts.size
            while (left-- > 0) {
                val next = done.poll(6, TimeUnit.SECONDS) ?: break // nothing more is going to answer
                next.get()?.let { return "http://$it:$PORT/player" }
            }
            return null
        } finally {
            pool.shutdownNow()
        }
    }

    private fun isBoardly(host: String): Boolean = try {
        val c = URL("http://$host:$PORT/api/device/hello").openConnection() as HttpURLConnection
        c.connectTimeout = 700
        c.readTimeout = 1500
        c.useCaches = false
        try {
            c.responseCode == 200 && c.inputStream.bufferedReader().use { it.readText().take(200) }.contains("\"app\":\"boardly\"")
        } finally {
            c.disconnect()
        }
    } catch (e: Exception) {
        false
    }
}
