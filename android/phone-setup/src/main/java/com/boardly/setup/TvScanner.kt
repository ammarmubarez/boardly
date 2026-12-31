package com.boardly.setup

import org.json.JSONArray
import org.json.JSONObject
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.Socket
import java.util.Collections
import java.util.concurrent.Callable
import java.util.concurrent.Executors

/**
 * Discovers Android TV / Google TV / Fire TV boxes with ADB enabled (TCP 5555) on the phone's Wi-Fi subnet.
 */
object TvScanner {
    private const val PKG = "com.boardly.player"
    private val MAC_RE = Regex("^([0-9a-f]{2}:){5}[0-9a-f]{2}$", RegexOption.IGNORE_CASE)

    fun localWifiIp(): String? {
        return try {
            val ifaces = Collections.list(NetworkInterface.getNetworkInterfaces())
            for (ni in ifaces) {
                if (!ni.isUp || ni.isLoopback || ni.isVirtual) continue
                val name = ni.name.lowercase()
                if (name.startsWith("rmnet") || name.startsWith("ccmni") || name.startsWith("tun") || name.startsWith("ppp")) continue
                for (addr in Collections.list(ni.inetAddresses)) {
                    if (addr is Inet4Address && !addr.isLoopbackAddress) {
                        val ip = addr.hostAddress ?: continue
                        val o = ip.split(".").mapNotNull { it.toIntOrNull() }
                        if (o.size == 4 && (o[0] == 10 || (o[0] == 172 && o[1] in 16..31) || (o[0] == 192 && o[1] == 168))) {
                            return ip
                        }
                    }
                }
            }
            null
        } catch (_: Exception) {
            null
        }
    }

    fun scan(keys: AdbKeys, onProgress: (String) -> Unit): JSONArray {
        val myIp = localWifiIp() ?: throw IllegalStateException("Phone is not connected to a store Wi-Fi network.")
        val prefix = myIp.substringBeforeLast(".")
        onProgress("Looking for TVs on $prefix.x")

        val pool = Executors.newFixedThreadPool(48)
        val openHosts = try {
            val tasks = (1..254).mapNotNull { i ->
                val host = "$prefix.$i"
                if (host == myIp) null
                else Callable { if (portOpen(host, 5555, 450)) host else null }
            }
            pool.invokeAll(tasks).mapNotNull { try { it.get() } catch (_: Exception) { null } }
        } finally {
            pool.shutdownNow()
        }

        val tvs = JSONArray()
        for (host in openHosts) {
            val tv = JSONObject()
            tv.put("address", "$host:5555")
            tv.put("hasApp", false)
            tv.put("model", JSONObject.NULL)
            tv.put("maker", JSONObject.NULL)
            tv.put("name", JSONObject.NULL)

            AdbClient(host, 5555, keys).use { adb ->
                val state = adb.connect(5_000)
                tv.put("state", when (state) {
                    AdbClient.ConnectState.READY -> "ready"
                    AdbClient.ConnectState.ALLOW -> "allow"
                    AdbClient.ConnectState.OFF -> "off"
                })
                if (state == AdbClient.ConnectState.READY) {
                    val model = firstLine(adb.shell("getprop ro.product.model"))
                    val maker = firstLine(adb.shell("getprop ro.product.manufacturer"))
                    val devName = firstLine(adb.shell("settings get global device_name"))
                    val pkgs = adb.shell("pm list packages $PKG")
                    if (model.isNotEmpty()) tv.put("model", model)
                    if (maker.isNotEmpty()) tv.put("maker", maker)
                    if (devName.isNotEmpty() && devName != "null") tv.put("name", devName)
                    tv.put("hasApp", pkgs.contains(PKG))

                    val hw = readHardware(adb)
                    if (hw.first != null) tv.put("serial", hw.first)
                    if (hw.second != null) tv.put("mac", hw.second)
                }
            }
            tvs.put(tv)
        }
        return tvs
    }

    fun readHardware(adb: AdbClient): Pair<String?, String?> {
        var sn = firstLine(adb.shell("getprop ro.serialno"))
        if (sn.isEmpty() || sn == "unknown") sn = firstLine(adb.shell("getprop ro.boot.serialno"))
        var mac: String? = null
        for (dev in listOf("eth0", "wlan0")) {
            val up = firstLine(adb.shell("cat /sys/class/net/$dev/operstate"))
            if (up != "up") continue
            val m = firstLine(adb.shell("cat /sys/class/net/$dev/address"))
            if (MAC_RE.matches(m)) { mac = m; break }
        }
        if (mac == null) {
            val m = firstLine(adb.shell("cat /sys/class/net/wlan0/address"))
            if (MAC_RE.matches(m)) mac = m
        }
        return Pair(sn.ifEmpty { null }, mac)
    }

    private fun firstLine(s: String): String = s.lineSequence().firstOrNull()?.trim() ?: ""

    private fun portOpen(host: String, port: Int, timeoutMs: Int): Boolean {
        return try {
            Socket().use { s ->
                s.connect(InetSocketAddress(host, port), timeoutMs)
                true
            }
        } catch (_: Exception) {
            false
        }
    }
}
