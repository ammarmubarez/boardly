package com.boardly.setup

import android.content.Context
import android.os.Build
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL

/**
 * Speaks the exact Boardly Helper protocol (/api/helper/link, /api/helper/poll, /api/helper/jobs/:id)
 * directly from an Android phone — replacing both the Windows PC helper and the TV Downloader app.
 */
class HelperWorker(private val context: Context, private val onLog: (String) -> Unit) {
    private val prefs = context.getSharedPreferences("boardly_phone_setup", Context.MODE_PRIVATE)
    private val keys = AdbKeys(context)

    @Volatile var running = false
        private set

    var server: String
        get() = prefs.getString("server", BuildConfig.DEFAULT_SERVER) ?: BuildConfig.DEFAULT_SERVER
        set(v) { prefs.edit().putString("server", v.trim().trimEnd('/')).apply() }

    var token: String?
        get() = prefs.getString("token", null)
        set(v) { prefs.edit().putString("token", v).apply() }

    var orgName: String
        get() = prefs.getString("orgName", "") ?: ""
        set(v) { prefs.edit().putString("orgName", v).apply() }

    fun isLinked(): Boolean = !token.isNullOrBlank()

    fun unlink() {
        prefs.edit().remove("token").remove("orgName").apply()
        onLog("Unlinked from Boardly.")
    }

    private fun phoneInfo(): JSONObject {
        val label = "${Build.MANUFACTURER} ${Build.MODEL}".trim().take(60)
        return JSONObject().apply {
            put("computer", "$label (Phone)")
            put("address", TvScanner.localWifiIp() ?: JSONObject.NULL)
            put("version", "phone-${BuildConfig.VERSION_NAME}")
            put("os", "Android ${Build.VERSION.RELEASE}")
        }
    }

    fun link(serverUrl: String, code: String): String {
        val cleanServer = serverUrl.trim().trimEnd('/')
        val cleanCode = code.uppercase().replace(Regex("[^A-Z0-9]"), "")
        if (!cleanServer.startsWith("http://") && !cleanServer.startsWith("https://")) {
            throw IllegalArgumentException("Server URL must start with https:// or http://")
        }
        if (cleanCode.length != 6) throw IllegalArgumentException("Enter the 6-character link code from Boardly.")

        onLog("Linking phone to $cleanServer…")
        val resp = api("POST", "$cleanServer/api/helper/link", JSONObject().apply {
            put("code", cleanCode)
            put("info", phoneInfo())
        }, null)
        server = cleanServer
        token = resp.getString("token")
        orgName = resp.optString("orgName", "Boardly")
        onLog("Linked to $orgName! Ready to set up TVs on Wi-Fi.")
        return orgName
    }

    fun startPollingLoop() {
        running = true
        while (running) {
            val tok = token
            if (tok.isNullOrBlank()) {
                Thread.sleep(1_500)
                continue
            }
            try {
                val poll = api("POST", "$server/api/helper/poll", JSONObject().put("info", phoneInfo()), tok)
                val job = poll.optJSONObject("job")
                if (job != null) handleJob(job, tok)
            } catch (e: HttpException) {
                if (e.code == 401) {
                    onLog("Helper was removed from Boardly. Link again.")
                    unlink()
                } else {
                    onLog("Poll error (${e.code}): ${e.message}")
                }
                Thread.sleep(4_000)
            } catch (e: Exception) {
                onLog("Waiting for connection: ${e.message}")
                Thread.sleep(3_000)
            }
            Thread.sleep(2_000)
        }
    }

    fun stop() {
        running = false
    }

    private fun handleJob(job: JSONObject, tok: String) {
        val jobId = job.getString("id")
        val kind = job.getString("kind")
        val reportStep: (String) -> Unit = { step ->
            onLog(step)
            try { api("POST", "$server/api/helper/jobs/$jobId", JSONObject().put("step", step), tok) } catch (_: Exception) {}
        }

        try {
            when (kind) {
                "scan" -> {
                    val tvs = TvScanner.scan(keys, reportStep)
                    onLog("Found ${tvs.length()} TV(s) on Wi-Fi.")
                    api("POST", "$server/api/helper/jobs/$jobId", JSONObject().put("done", JSONObject().put("tvs", tvs)), tok)
                }
                "install" -> {
                    val address = job.getString("address")
                    val deviceToken = job.getString("token")
                    runInstall(jobId, address, deviceToken, tok, reportStep)
                }
                else -> {
                    api("POST", "$server/api/helper/jobs/$jobId", JSONObject().put("error", "Unknown job: $kind"), tok)
                }
            }
        } catch (e: Exception) {
            val msg = e.message ?: "Job failed"
            onLog("Error: $msg")
            try { api("POST", "$server/api/helper/jobs/$jobId", JSONObject().put("error", msg.take(450)), tok) } catch (_: Exception) {}
        }
    }

    private fun runInstall(jobId: String, address: String, deviceToken: String, helperToken: String, report: (String) -> Unit) {
        val parts = address.split(":")
        val host = parts[0]
        val port = parts.getOrNull(1)?.toIntOrNull() ?: 5555
        if (!Regex("^[A-Za-z0-9_-]{16,128}$").matches(deviceToken)) throw IllegalArgumentException("Invalid device token.")

        report("Connecting to TV at $host")
        AdbClient(host, port, keys).use { adb ->
            when (adb.connect(10_000)) {
                AdbClient.ConnectState.ALLOW -> throw IllegalStateException(
                    "The TV is asking “Allow USB debugging?”. Tick “Always allow” on the TV, choose OK, then tap Install again.",
                )
                AdbClient.ConnectState.OFF -> throw IllegalStateException(
                    "Couldn't reach $host. Check the TV is on the same Wi-Fi and USB debugging is enabled.",
                )
                AdbClient.ConnectState.READY -> Unit
            }

            val model = adb.shell("getprop ro.product.model").lineSequence().firstOrNull()?.trim() ?: ""
            val (serial, mac) = TvScanner.readHardware(adb)

            report("Downloading Boardly TV app to phone")
            val apk = downloadTvApk()

            report("Sending Boardly TV app to TV over Wi-Fi")
            val remoteApk = "/data/local/tmp/boardly-player.apk"
            adb.pushFile(apk, remoteApk)

            report("Installing Boardly TV app on TV")
            var instOut = adb.shell("pm install -r $remoteApk", 120_000)
            if (!instOut.contains("Success") && Regex("UPDATE_INCOMPATIBLE|signatures do not match", RegexOption.IGNORE_CASE).containsMatchIn(instOut)) {
                report("Replacing older Boardly app with a fresh install")
                adb.shell("pm uninstall $PKG", 30_000)
                instOut = adb.shell("pm install -r $remoteApk", 120_000)
            }
            adb.shell("rm -f $remoteApk", 10_000)
            if (!instOut.contains("Success")) {
                throw IllegalStateException("TV refused to install the app: ${instOut.trim().take(160)}")
            }

            report("Enabling auto-boot after power cuts")
            adb.shell("appops set $PKG SYSTEM_ALERT_WINDOW allow", 15_000)
            adb.shell("settings put global stay_on_while_plugged_in 7", 15_000)

            report("Connecting TV to your store")
            val readyResp = api("POST", "$server/api/helper/jobs/$jobId", JSONObject().apply {
                put("ready", true)
                if (model.isNotEmpty()) put("model", model)
                if (serial != null) put("serial", serial)
                if (mac != null) put("mac", mac)
            }, helperToken)

            val playerUrl = "$server/player"
            report("Opening Boardly on the TV")
            adb.shell("am force-stop $PKG", 10_000)
            adb.shell("am start -n $PKG/.MainActivity --es url '$playerUrl' --es token '$deviceToken'", 15_000)

            api("POST", "$server/api/helper/jobs/$jobId", JSONObject().put("done", JSONObject().apply {
                put("screenId", readyResp.optString("screenId"))
                put("screenName", readyResp.optString("screenName"))
            }), helperToken)
            onLog("Installed and connected ${readyResp.optString("screenName", "TV")}!")
        }
    }

    private fun downloadTvApk(): File {
        val file = File(context.cacheDir, "boardly-tv.apk")
        val conn = (URL("$server/tv").openConnection() as HttpURLConnection).apply {
            connectTimeout = 15_000
            readTimeout = 90_000
        }
        try {
            if (conn.responseCode !in 200..299) {
                throw IllegalStateException("Couldn't download TV app from $server/tv (${conn.responseCode})")
            }
            conn.inputStream.use { inp ->
                FileOutputStream(file).use { out -> inp.copyTo(out) }
            }
            return file
        } finally {
            conn.disconnect()
        }
    }

    private class HttpException(val code: Int, message: String) : Exception(message)

    private fun api(method: String, urlStr: String, body: JSONObject?, bearer: String?): JSONObject {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 15_000
            readTimeout = 30_000
            if (bearer != null) setRequestProperty("Authorization", "Bearer $bearer")
            if (body != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
        }
        try {
            if (body != null) {
                conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader()?.readText() ?: ""
            val parsed = try { JSONObject(text) } catch (_: Exception) { JSONObject() }
            if (code !in 200..299) {
                throw HttpException(code, parsed.optString("error", "Server returned $code"))
            }
            return parsed
        } finally {
            conn.disconnect()
        }
    }

    companion object {
        private const val PKG = "com.boardly.player"
    }
}
