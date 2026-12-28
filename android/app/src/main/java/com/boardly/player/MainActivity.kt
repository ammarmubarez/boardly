package com.boardly.player

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.BroadcastReceiver
import android.content.ComponentCallbacks2
import android.content.Context
import android.content.IntentFilter
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.content.Intent
import android.graphics.Color
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.util.Base64
import android.view.PixelCopy
import android.speech.RecognizerIntent
import android.text.InputType
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.TextView
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.util.Calendar

/**
 * Kiosk shell for the Boardly web player.
 *
 * All menu logic lives on the server (/player). This app only has to:
 *  - find the server: built in (the online Boardly), set over adb ([handleIntent]), or found on the Wi-Fi ([Discovery]), and find it
 *    again if the computer running Boardly gets a new address
 *  - run full-screen and never let the screen sleep
 *  - keep the WebView alive and recover from network drops / renderer crashes
 *  - let the D-pad drive the on-screen code keypad (WebView focus handling does this natively)
 *
 * Pairing, the device token and the cached menu are kept by the page through [Store] (the app's own storage),
 * so they survive app restarts, reboots and the server's address changing.
 *
 * Back, Menu or OK on the remote opens the player's Home screen (store, choose the menu, settings, about, privacy,
 * update the app); the page drives it, this app supplies the device details, settings and the updater ([Store]).
 *
 * Typing the server address by hand: Home → Settings → Boardly server; on the pairing screen press Back three times
 * quickly; or over adb:
 *   adb shell am start -n com.boardly.player/.MainActivity --es url 192.168.1.23
 */
class MainActivity : Activity() {

    private var web: WebView? = null
    private var notice: TextView? = null
    private var status: TextView? = null
    private var failed = false
    private var failures = 0
    @Volatile private var searching = false
    private var dialogOpen = false
    private val backPresses = ArrayDeque<Long>()
    private val handler = Handler(Looper.getMainLooper())
    private val retry = Runnable { web?.reload() }

    // Long-running WebViews slowly accumulate memory; a fresh page once a night keeps a screen healthy for months.
    // (Before 0.9.1: every 6 hours, also while the store was open, and the screen went black for a moment each time.)
    private val periodicReload = object : Runnable {
        override fun run() {
            refreshPage("the nightly refresh")
            handler.postDelayed(this, untilNight())
        }
    }

    /** From now to the next 4 AM on the box's clock, in ms. */
    private fun untilNight(): Long {
        val now = Calendar.getInstance()
        val next = (now.clone() as Calendar).apply {
            set(Calendar.HOUR_OF_DAY, 4); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
            if (timeInMillis <= now.timeInMillis + 60_000) add(Calendar.DAY_OF_YEAR, 1)
        }
        return next.timeInMillis - now.timeInMillis
    }

    // 0.9.1: the picture of the menu shown while the page loads again behind it
    private var cover: ImageView? = null
    private val uncover = Runnable {
        cover?.let { it.setImageDrawable(null); it.visibility = View.GONE }
        covering = false
    }
    private var covering = false
    /** the page under the picture is the new one, so its "painted" counts (the old one may still have one to say) */
    private var freshPage = false

    /**
     * Load the page again without the screen going black: a picture of the screen goes on top first, and comes off
     * once the new page says its menu is drawn ([Store.painted]), or after COVER_MS whatever happens. Where Android
     * won't give a picture the page just reloads.
     */
    private fun refreshPage(why: String?) {
        if (covering) return
        covering = true
        freshPage = false
        if (why != null) getSharedPreferences(Store.PREFS, Context.MODE_PRIVATE).edit().putString("boardly.reloadReason", why).apply()
        val plain = { covering = false; web?.reload(); Unit }
        val w = window.decorView.width
        val h = window.decorView.height
        val view = cover
        if (w <= 0 || h <= 0 || view == null) return plain()
        try {
            val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
            PixelCopy.request(window, bmp, { result ->
                if (result != PixelCopy.SUCCESS || view !== cover) { bmp.recycle(); plain(); return@request }
                view.setImageBitmap(bmp)
                view.visibility = View.VISIBLE
                handler.removeCallbacks(uncover)
                handler.postDelayed(uncover, COVER_MS)
                // the picture is on the screen before the page under it goes
                handler.postDelayed({ freshPage = false; web?.reload() }, 150)
            }, handler)
        } catch (e: Throwable) { plain() }
    }

    private val prefs by lazy { getSharedPreferences("boardly", Context.MODE_PRIVATE) }

    // 0.8: the diagnostic log ([Diag]) — a sign of life every minute and the Wi-Fi signal every 5
    private var beats = 0
    private val heartbeat = object : Runnable {
        override fun run() {
            Diag.alive(this@MainActivity)
            if (beats++ % 5 == 0) Thread { Diag.checkSignal(applicationContext) }.start()
            handler.postDelayed(this, 60_000)
        }
    }
    private var stopped = false
    private var lowMemoryAt = 0L
    private var lostNetworkAt = 0L
    private val network = object : ConnectivityManager.NetworkCallback() {
        override fun onLost(n: Network) {
            lostNetworkAt = System.currentTimeMillis()
            Diag.add(applicationContext, "network_lost", "the box lost its Wi-Fi or network connection")
        }
        override fun onAvailable(n: Network) {
            if (lostNetworkAt == 0L) return
            val off = System.currentTimeMillis() - lostNetworkAt
            lostNetworkAt = 0L
            Diag.add(applicationContext, "network_back", "after ${Diag.minutes(off)}")
        }
    }
    private val screen = object : BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) {
            if (i.action == Intent.ACTION_SCREEN_OFF) Diag.add(applicationContext, "screen_off", "the box went to standby (the TV turned off with its remote, or the box's sleep timer)")
            else if (i.action == Intent.ACTION_SCREEN_ON) Diag.add(applicationContext, "screen_on", "")
        }
    }

    private fun startDiagnostics(first: Boolean) {
        if (first) {
            val how = when (intent?.getStringExtra(EXTRA_FROM)) {
                "boot" -> "after the box started"
                "updated" -> "after an app update"
                "restart" -> "restarted: " + (intent?.getStringExtra(Restarter.EXTRA_REASON) ?: "asked to")
                else -> "opened"
            }
            Thread { Diag.appStarted(applicationContext, how) }.start()
        }
        try { getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(network) } catch (_: Exception) { }
        try { registerReceiver(screen, IntentFilter().apply { addAction(Intent.ACTION_SCREEN_OFF); addAction(Intent.ACTION_SCREEN_ON) }) } catch (_: Exception) { }
        handler.post(heartbeat)
    }

    private fun stopDiagnostics() {
        try { getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(network) } catch (_: Exception) { }
        try { unregisterReceiver(screen) } catch (_: Exception) { }
    }

    override fun onStop() {
        super.onStop()
        if (!isFinishing && !isChangingConfigurations) {
            stopped = true
            Diag.add(applicationContext, "app_background", "Boardly isn't on the screen (Home button, another app, the screensaver or standby)")
        }
    }

    override fun onStart() {
        super.onStart()
        if (stopped) { stopped = false; Diag.add(applicationContext, "app_foreground", "") }
    }

    @Suppress("DEPRECATION")
    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        val bad = level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW || level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL || level == ComponentCallbacks2.TRIM_MEMORY_COMPLETE
        if (!bad || System.currentTimeMillis() - lowMemoryAt < 30 * 60_000) return
        lowMemoryAt = System.currentTimeMillis()
        Diag.add(applicationContext, "low_memory", when (level) {
            ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL -> "the box is almost out of memory"
            ComponentCallbacks2.TRIM_MEMORY_COMPLETE -> "the box is out of memory; Android may close Boardly"
            else -> "the box is running low on memory"
        })
    }

    /** The player page to show: saved on the TV, else the address built into the app (if one was). */
    private fun playerUrl(): String? =
        prefs.getString(KEY_URL, null) ?: BuildConfig.PLAYER_URL.takeUnless { it.contains("CHANGE-ME") }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        handleIntent(intent)
        setContentView(createLayout())
        val url = playerUrl()
        if (url == null) searchForServer() else web?.loadUrl(url)
        handler.postDelayed({ askForAutoStart() }, 2_000)
        startDiagnostics(savedInstanceState == null)
    }

    /** Android 10+ (Google TV / onn) only lets the app reopen itself after a power cut with "Display over other apps". */
    private fun needsAutoStartPermission() =
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && !Settings.canDrawOverlays(this)

    /** Installed without a computer (e.g. with Downloader): ask once for the power-cut permission. */
    private fun askForAutoStart() {
        if (!needsAutoStartPermission() || prefs.getBoolean(KEY_AUTOSTART_ASKED, false) || dialogOpen || isFinishing) return
        dialogOpen = true
        AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
            .setTitle("Come back after a power cut")
            .setMessage("So the menu comes back by itself after the power goes out, Boardly needs \"Display over other apps\".\n\n" +
                "On the next screen, turn it on for Boardly, then press Back.")
            .setPositiveButton("Open setting") { _, _ -> openAutoStartSetting() }
            .setNegativeButton("Not now") { _, _ -> prefs.edit().putBoolean(KEY_AUTOSTART_ASKED, true).apply() }
            .setOnDismissListener { dialogOpen = false }
            .show()
    }

    /** The TV's "Display over other apps" page for Boardly; some TVs only have the general list or the app's page. */
    private fun openAutoStartSetting() {
        val app = Uri.parse("package:$packageName")
        val pages = listOf(
            Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, app),
            Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION),
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app),
        )
        for (page in pages) {
            try { startActivity(page); return } catch (_: Exception) { }
        }
        showStatus("Open Settings → Apps → Special app access → Display over other apps, and turn it on for Boardly.")
        handler.postDelayed({ showStatus(null) }, 15_000)
    }

    /** Look for Boardly on this Wi-Fi; keep looking until it turns up. */
    private fun searchForServer(previous: String? = null) {
        if (searching) return
        searching = true
        if (previous == null) showStatus("Looking for Boardly on this Wi-Fi…")
        val oldHost = previous?.let { Uri.parse(it).host }
        Thread {
            var attempt = 0
            var found: String? = null
            // stops once an address is set another way (typed in, or sent over adb)
            while (found == null && !isFinishing && !isDestroyed && (previous != null || prefs.getString(KEY_URL, null) == null)) {
                found = Discovery.find(this, oldHost)
                if (found == null) {
                    attempt++
                    if (previous == null && attempt == 1) handler.post {
                        showStatus("Looking for Boardly on this Wi-Fi…\n\nMake sure Boardly is running on the computer and this TV is on the same Wi-Fi.\n" +
                            "Press Back 3 times to type the address instead.")
                    }
                    // a known server that is just switched off: stop and let the normal retries carry on
                    if (previous != null) break
                    SystemClock.sleep(5_000)
                }
            }
            val url = found
            handler.post {
                searching = false
                if (url == null || url == previous) return@post
                prefs.edit().putString(KEY_URL, url).apply()
                showStatus(null)
                failures = 0
                web?.loadUrl(url)
            }
        }.start()
    }

    private fun showStatus(text: String?) {
        status?.text = text ?: ""
        status?.visibility = if (text == null) View.GONE else View.VISIBLE
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (handleIntent(intent)) playerUrl()?.let { web?.loadUrl(it) }
    }

    /**
     * From adb (Boardly Helper, or by hand):
     *  `--es url <address>` sets the server;
     *  `--es token <device token>` connects this TV: the screen chosen in the dashboard already holds the token's hash,
     *  so the player starts connected instead of showing a code. Any earlier connection is dropped.
     * Returns true when something changed.
     */
    private fun handleIntent(intent: Intent?): Boolean {
        var changed = false
        intent?.getStringExtra("url")?.let(::normalize)?.let { prefs.edit().putString(KEY_URL, it).apply(); changed = true }
        intent?.getStringExtra("token")?.takeIf { Regex("^[\\w-]{32,128}$").matches(it) }?.let { token ->
            getSharedPreferences(Store.PREFS, Context.MODE_PRIVATE).edit()
                .remove("boardly.token").remove("boardly.config")
                .putString("boardly.pendingToken", token)
                .apply()
            changed = true
        }
        return changed
    }

    private fun createLayout(): View {
        val frame = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        frame.addView(createWebView())
        cover = ImageView(this).apply { scaleType = ImageView.ScaleType.FIT_XY; visibility = View.GONE }
        covering = false
        frame.addView(cover, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        notice = TextView(this).apply {
            setTextColor(Color.WHITE)
            setBackgroundColor(Color.argb(220, 0, 0, 0))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
            setPadding(48, 32, 48, 32)
            gravity = Gravity.CENTER
            visibility = View.GONE
        }
        frame.addView(notice, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM))
        status = TextView(this).apply {
            setTextColor(Color.WHITE)
            setBackgroundColor(Color.rgb(14, 14, 15))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f)
            setPadding(96, 48, 96, 48)
            gravity = Gravity.CENTER
            visibility = View.GONE
        }
        frame.addView(status, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        return frame
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView(): WebView {
        val view = WebView(this).apply {
            layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            setBackgroundColor(Color.BLACK)
            isFocusable = true
            isFocusableInTouchMode = true
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true // localStorage: device token + cached menu
                mediaPlaybackRequiresUserGesture = false // autoplay menu videos
                cacheMode = WebSettings.LOAD_DEFAULT
                useWideViewPort = true
                loadWithOverviewMode = true
                setSupportZoom(false)
            }
            // the page keeps its device token here instead of only in localStorage, which belongs to one address
            addJavascriptInterface(Store(context, object : Store.Host {
                override fun moveTo(url: String) { handler.post { this@MainActivity.moveTo(url) } }
                override fun changeServer() { handler.post { askForServer() } }
                override fun powerCutSetting() { handler.post { openAutoStartSetting() } }
                override fun needsPowerCut() = needsAutoStartPermission()
                override fun installUpdate(url: String) { handler.post { updater.start(url) } }
                override fun installUpdateQuietly(url: String) { handler.post { updater.start(url, quiet = true) } }
                override fun listen() { handler.post { listenForSpeech() } }
                override fun canListen() = speechAvailable()
                override fun restartApp() { handler.post { restartPlayer("Restart the TV, from the dashboard") } }
                override fun restartFor(reason: String): Boolean {
                    if (!Restarter.mayRestartItself(context)) return false
                    handler.post { restartPlayer(reason) }
                    return true
                }
                override fun captureScreen() { handler.post { capture() } }
                override fun refresh() { handler.post { refreshPage(null) } }
                override fun painted() { handler.post { if (covering && freshPage) { handler.removeCallbacks(uncover); handler.postDelayed(uncover, 300) } } }
            }), "BoardlyNative")
            webViewClient = object : WebViewClient() {
                override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
                    failed = false
                    freshPage = true
                }

                override fun onPageFinished(view: WebView, url: String) {
                    if (failed) return
                    // Back online: go back to normal caching.
                    view.settings.cacheMode = WebSettings.LOAD_DEFAULT
                    handler.removeCallbacks(retry)
                    notice?.visibility = View.GONE
                    failures = 0
                }

                override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                    if (!request.isForMainFrame) return
                    if (failures == 0) Diag.add(applicationContext, "page_error", "${error.description} (${request.url.host})")
                    failed = true
                    // No network at boot / wifi dropped / server off: show what the cache has and try again soon.
                    view.settings.cacheMode = WebSettings.LOAD_CACHE_ELSE_NETWORK
                    notice?.text = "Can't reach ${playerUrl()} (${error.description}). Trying again every 10 seconds.\n" +
                        "Check the server is running and on the same network. Press Back 3 times to change the address."
                    notice?.visibility = View.VISIBLE
                    handler.removeCallbacks(retry)
                    handler.postDelayed(retry, RETRY_MS)
                    // ~30s without the server: the computer may have a new address on the Wi-Fi; look for it
                    val current = playerUrl()
                    if (++failures >= 3 && current != null && Uri.parse(current).port == Discovery.PORT) searchForServer(current)
                }

                override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                    // WebView renderer was killed (low memory). Rebuild the view instead of crashing the app.
                    Diag.add(applicationContext, "renderer_gone", if (detail.didCrash()) "it crashed; the app rebuilt it" else "Android ended it to free memory; the app rebuilt it")
                    handler.post { recreateWebView() }
                    return true
                }
            }
        }
        web = view
        return view
    }

    private fun recreateWebView() {
        web?.destroy()
        setContentView(createLayout())
        playerUrl()?.let { web?.loadUrl(it) }
    }

    /** Ask for the Boardly server with the remote: "192.168.1.23" is enough on a local network. */
    private fun askForServer() {
        if (dialogOpen) return
        dialogOpen = true
        val input = EditText(this).apply {
            setSingleLine()
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            imeOptions = EditorInfo.IME_ACTION_DONE
            hint = "192.168.1.23  or  https://menus.example.com"
            setText(prefs.getString(KEY_URL, null) ?: "")
            setSelection(text.length)
        }
        val box = FrameLayout(this).apply { setPadding(56, 16, 56, 0); addView(input) }
        val dialog = AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
            .setTitle("Boardly server")
            .setMessage("Type the address of the computer or website running Boardly. On your own network the computer's IP address is enough (port 3000 is added).")
            .setView(box)
            .setPositiveButton("Connect", null)
            .apply { if (needsAutoStartPermission()) setNeutralButton("Power-cut setting") { _, _ -> openAutoStartSetting() } }
            .setOnDismissListener { dialogOpen = false }
            .create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val url = normalize(input.text.toString())
                if (url == null) { input.error = "That doesn't look like an address"; return@setOnClickListener }
                prefs.edit().putString(KEY_URL, url).apply()
                dialog.dismiss()
                showStatus(null)
                web?.loadUrl(url)
            }
            input.requestFocus()
        }
        dialog.show()
    }

    override fun onResume() {
        super.onResume()
        Updater.InstallResult.listener = { state, message -> updateStatus(state, message, null) }
        handler.removeCallbacks(periodicReload)
        handler.postDelayed(periodicReload, untilNight())
        web?.onResume()
    }

    override fun onPause() {
        handler.removeCallbacks(periodicReload)
        web?.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        stopDiagnostics()
        Updater.InstallResult.listener = null
        handler.removeCallbacksAndMessages(null)
        web?.destroy()
        web = null
        super.onDestroy()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) hideSystemUi()
    }

    @Suppress("DEPRECATION")
    private fun hideSystemUi() {
        window.decorView.systemUiVisibility = (View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                or View.SYSTEM_UI_FLAG_FULLSCREEN
                or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY)
    }

    // Kiosk: Back must not exit a menu board (Android's Home button still works, so staff can leave the app).
    // Back and Menu open the player's Home screen. A page without one (pairing screen, older page, no server yet):
    // three Back presses within 2 seconds open the server address instead.
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.keyCode == KeyEvent.KEYCODE_BACK || event.keyCode == KeyEvent.KEYCODE_MENU) {
            if (event.action == KeyEvent.ACTION_UP) {
                val fn = if (event.keyCode == KeyEvent.KEYCODE_BACK) "boardlyBack" else "boardlyHome"
                val w = web
                if (w == null || failed) countBack() else w.evaluateJavascript(
                    "(function(){try{return window.$fn?String(window.$fn()):'none'}catch(e){return 'none'}})()"
                ) { result -> if (result == null || result.contains("none")) countBack() else backPresses.clear() }
            }
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    private fun countBack() {
        val now = SystemClock.uptimeMillis()
        backPresses.addLast(now)
        while (backPresses.isNotEmpty() && now - backPresses.first() > 2_000) backPresses.removeFirst()
        if (backPresses.size >= 3) { backPresses.clear(); askForServer() }
    }

    /**
     * "Speak" in the Editor's AI assistant: Android's own speech recogniser (Google TV has one; it listens through the
     * remote's microphone). The words go back to the page as window.boardlySpeech({ text } | { error }).
     */
    private fun speechAvailable() =
        packageManager.queryIntentActivities(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH), 0).isNotEmpty()

    @Suppress("DEPRECATION")
    private fun listenForSpeech() {
        val ask = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_PROMPT, "What should change on the menu?")
            .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
        try {
            startActivityForResult(ask, REQ_SPEECH)
        } catch (_: Exception) {
            speech(null, "Voice isn't available on this TV. Type instead: the on-screen keyboard's mic may work.")
        }
    }

    @Deprecated("Activity result API; this app has no AndroidX")
    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == REQ_SPEECH) {
            val words = data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()
            if (resultCode == RESULT_OK && !words.isNullOrBlank()) speech(words, null)
            else speech(null, "Didn't catch that. Choose Speak to try again.")
            return
        }
        super.onActivityResult(requestCode, resultCode, data)
    }

    private fun speech(text: String?, error: String?) {
        val json = JSONObject().apply { if (text != null) put("text", text); if (error != null) put("error", error) }.toString()
        handler.post { web?.evaluateJavascript("window.boardlySpeech && window.boardlySpeech($json)", null) }
    }

    /** "Update the app" on the Home screen; progress goes back to the page. */
    private val updater by lazy { Updater(this) { state, message, pct -> updateStatus(state, message, pct) } }

    private fun updateStatus(state: String, message: String, pct: Int?) {
        val json = JSONObject().put("state", state).put("message", message).apply { if (pct != null) put("pct", pct) }.toString()
        val fn = if (updater.quiet) "boardlyQuietUpdate" else "boardlyUpdateStatus"
        handler.post { web?.evaluateJavascript("window.$fn && window.$fn($json)", null) }
    }

    /**
     * "Restart the TV" on the dashboard (0.7), and from 0.9 the TV itself when it runs out of video decoders: the
     * whole app ends and opens again ([Restarter]), which gives back everything Android lent it, video decoders
     * included. 0.7 and 0.8 only made a fresh WebView, which left decoders the old one still held. Saved files stay.
     */
    private fun restartPlayer(reason: String) {
        try { android.webkit.CookieManager.getInstance().flush() } catch (_: Exception) { }
        try { Restarter.restart(this, reason) } catch (e: Exception) {
            Diag.add(this, "app_restart", "couldn't restart the app (${e.javaClass.simpleName}); fresh screen instead")
            recreateWebView()
        }
    }

    /**
     * 0.7, "See the screen" on the dashboard: a small JPEG of what this window shows (at most 960 pixels wide),
     * handed to the page as window.boardlySnapshot("data:image/jpeg;base64,…"), or null if Android wouldn't copy it.
     * A playing video may come out black; the rest of the menu is in the picture.
     */
    private fun capture() {
        val w = window.decorView.width
        val h = window.decorView.height
        if (w <= 0 || h <= 0) return snapshot(null)
        val bmp = try { Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888) } catch (e: Throwable) { return snapshot(null) }
        try {
            PixelCopy.request(window, bmp, { result ->
                if (result != PixelCopy.SUCCESS) { bmp.recycle(); snapshot(null); return@request }
                Thread {
                    val data = try {
                        val tw = minOf(SNAPSHOT_WIDTH, w)
                        val th = (h.toLong() * tw / w).toInt().coerceAtLeast(1)
                        val small = if (tw == w) bmp else Bitmap.createScaledBitmap(bmp, tw, th, true)
                        val out = ByteArrayOutputStream()
                        small.compress(Bitmap.CompressFormat.JPEG, 70, out)
                        if (small !== bmp) small.recycle()
                        "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
                    } catch (e: Throwable) { null } finally { bmp.recycle() }
                    snapshot(data)
                }.start()
            }, handler)
        } catch (e: Throwable) { bmp.recycle(); snapshot(null) }
    }

    private fun snapshot(data: String?) {
        val arg = if (data == null) "null" else JSONObject.quote(data)
        handler.post { web?.evaluateJavascript("window.boardlySnapshot && window.boardlySnapshot($arg)", null) }
    }

    /** The Boardly this TV used has moved (e.g. from a laptop to the online Boardly): remember and load the new one. */
    private fun moveTo(raw: String) {
        val url = normalize(raw) ?: return
        if (url == playerUrl()) return
        prefs.edit().putString(KEY_URL, url).apply()
        failures = 0
        showStatus(null)
        web?.loadUrl(url)
    }

    /**
     * The player page's link to this app (window.BoardlyNative): key-value storage (device token, cached menu) that
     * outlives the server's address changing, moving to another server, and from 0.4 the Home screen's device details,
     * settings and updater.
     */
    class Store(private val context: Context, private val host: Host) {
        interface Host {
            fun moveTo(url: String)
            fun changeServer()
            fun powerCutSetting()
            fun needsPowerCut(): Boolean
            fun installUpdate(url: String)
            fun installUpdateQuietly(url: String)
            fun listen()
            fun canListen(): Boolean
            fun restartApp()
            fun restartFor(reason: String): Boolean
            fun captureScreen()
            fun refresh()
            fun painted()
        }
        private val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        @JavascriptInterface fun get(key: String): String? = p.getString(key, null)
        @JavascriptInterface fun set(key: String, value: String) { p.edit().putString(key, value).commit() }
        @JavascriptInterface fun remove(key: String) { p.edit().remove(key).commit() }
        @JavascriptInterface fun setServer(url: String) = host.moveTo(url)
        @JavascriptInterface fun appInfo(): String = JSONObject()
            .put("versionCode", BuildConfig.VERSION_CODE)
            .put("versionName", BuildConfig.VERSION_NAME)
            .put("model", Build.MODEL)
            .put("manufacturer", Build.MANUFACTURER)
            .put("android", Build.VERSION.RELEASE)
            .put("needsPowerCut", host.needsPowerCut())
            .put("quietUpdates", Updater.canUpdateQuietly(context))
            .toString()
        @JavascriptInterface fun changeServer() = host.changeServer()
        @JavascriptInterface fun powerCutSetting() = host.powerCutSetting()
        @JavascriptInterface fun installUpdate(url: String) = host.installUpdate(url)
        // 0.6: the overnight update, during the store's quiet hours (nothing on screen, never waits for an OK)
        @JavascriptInterface fun installUpdateQuietly(url: String) = host.installUpdateQuietly(url)
        // 0.5: speech for the Editor's AI assistant
        @JavascriptInterface fun listen() = host.listen()
        @JavascriptInterface fun canListen(): Boolean = host.canListen()
        // 0.7: "Restart the TV" and "See the screen" on the dashboard
        @JavascriptInterface fun restartApp() = host.restartApp()
        // 0.9: the TV restarts itself, e.g. when it ran out of video decoders; false if it did so in the last 10 minutes
        @JavascriptInterface fun restartFor(reason: String): Boolean = host.restartFor(reason.take(200))
        @JavascriptInterface fun captureScreen() = host.captureScreen()
        // 0.9.1: load the page again behind a picture of the menu; the page says when its menu is drawn
        @JavascriptInterface fun refresh() = host.refresh()
        @JavascriptInterface fun painted() = host.painted()
        // 0.8: the diagnostic log (power, Wi-Fi, standby, crashes) and the TV's readings, for Boardly
        @JavascriptInterface fun diagnostics(): String = Diag.report(context)
        @JavascriptInterface fun diagnosticsSent(upTo: String) { upTo.toLongOrNull()?.let { Diag.dropUpTo(context, it) } }

        companion object { const val PREFS = "boardly_page" }
    }

    companion object {
        private const val REQ_SPEECH = 41
        private const val KEY_URL = "player_url"
        private const val KEY_AUTOSTART_ASKED = "autostart_asked"
        private const val RETRY_MS = 10_000L
        /** the longest a picture of the menu stays up while the page loads again */
        private const val COVER_MS = 20_000L
        private const val SNAPSHOT_WIDTH = 960
        /** how the app was opened, from [BootReceiver]: "boot" or "updated" */
        const val EXTRA_FROM = "boardly_from"

        /** "192.168.1.23" -> "http://192.168.1.23:3000/player"; "menus.example.com" -> "https://menus.example.com/player". */
        fun normalize(raw: String): String? {
            var s = raw.trim().trimEnd('/')
            if (s.isEmpty() || s.contains(' ')) return null
            val local = Regex("""^(\d{1,3}(\.\d{1,3}){3}|localhost|[\w-]+\.local)(:\d+)?(/.*)?$""")
            if (!s.contains("://")) s = (if (local.matches(s)) "http://" else "https://") + s
            val u = Uri.parse(s)
            val host = u.host ?: return null
            if (u.scheme != "http" && u.scheme != "https") return null
            val port = if (u.port == -1 && u.scheme == "http" && local.matches(host)) ":3000" else if (u.port == -1) "" else ":${u.port}"
            val path = u.path?.takeUnless { it.isEmpty() || it == "/" } ?: "/player"
            return "${u.scheme}://$host$port$path"
        }
    }
}
