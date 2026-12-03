package com.boardly.player

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Bitmap
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.text.InputType
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.TextView

/**
 * Kiosk shell for the Boardly web player.
 *
 * All menu logic lives on the server (/player). This app only has to:
 *  - know which server to show (asked on first launch, or set over adb; see [handleIntent])
 *  - run full-screen and never let the screen sleep
 *  - keep the WebView alive and recover from network drops / renderer crashes
 *  - let the D-pad drive the on-screen code keypad (WebView focus handling does this natively)
 *
 * Pairing, the device token and the cached menu all live in the page's localStorage, which
 * persists across app restarts and reboots.
 *
 * Changing the server later: press Back three times quickly, or over adb:
 *   adb shell am start -n com.boardly.player/.MainActivity --es url 192.168.1.23
 */
class MainActivity : Activity() {

    private var web: WebView? = null
    private var notice: TextView? = null
    private var failed = false
    private var dialogOpen = false
    private val backPresses = ArrayDeque<Long>()
    private val handler = Handler(Looper.getMainLooper())
    private val retry = Runnable { web?.reload() }

    // Long-running WebViews slowly accumulate memory; a reload every 6h keeps a screen healthy for months.
    private val periodicReload = object : Runnable {
        override fun run() {
            web?.reload()
            handler.postDelayed(this, SIX_HOURS_MS)
        }
    }

    private val prefs by lazy { getSharedPreferences("boardly", Context.MODE_PRIVATE) }

    /** The player page to show: saved on the TV, else the address built into the app (if one was). */
    private fun playerUrl(): String? =
        prefs.getString(KEY_URL, null) ?: BuildConfig.PLAYER_URL.takeUnless { it.contains("CHANGE-ME") }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        handleIntent(intent)
        setContentView(createLayout())
        val url = playerUrl()
        if (url == null) askForServer() else web?.loadUrl(url)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (handleIntent(intent)) playerUrl()?.let { web?.loadUrl(it) }
    }

    /** `--es url <address>` (from adb) sets the server. Returns true when it changed. */
    private fun handleIntent(intent: Intent?): Boolean {
        val raw = intent?.getStringExtra("url") ?: return false
        val url = normalize(raw) ?: return false
        prefs.edit().putString(KEY_URL, url).apply()
        return true
    }

    private fun createLayout(): View {
        val frame = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        frame.addView(createWebView())
        notice = TextView(this).apply {
            setTextColor(Color.WHITE)
            setBackgroundColor(Color.argb(220, 0, 0, 0))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
            setPadding(48, 32, 48, 32)
            gravity = Gravity.CENTER
            visibility = View.GONE
        }
        frame.addView(notice, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM))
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
            webViewClient = object : WebViewClient() {
                override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
                    failed = false
                }

                override fun onPageFinished(view: WebView, url: String) {
                    if (failed) return
                    // Back online: go back to normal caching.
                    view.settings.cacheMode = WebSettings.LOAD_DEFAULT
                    handler.removeCallbacks(retry)
                    notice?.visibility = View.GONE
                }

                override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                    if (!request.isForMainFrame) return
                    failed = true
                    // No network at boot / wifi dropped / server off: show what the cache has and try again soon.
                    view.settings.cacheMode = WebSettings.LOAD_CACHE_ELSE_NETWORK
                    notice?.text = "Can't reach ${playerUrl()} (${error.description}). Trying again every 10 seconds.\n" +
                        "Check the server is running and on the same network. Press Back 3 times to change the address."
                    notice?.visibility = View.VISIBLE
                    handler.removeCallbacks(retry)
                    handler.postDelayed(retry, RETRY_MS)
                }

                override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                    // WebView renderer was killed (low memory). Rebuild the view instead of crashing the app.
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
            .setOnDismissListener { dialogOpen = false }
            .create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val url = normalize(input.text.toString())
                if (url == null) { input.error = "That doesn't look like an address"; return@setOnClickListener }
                prefs.edit().putString(KEY_URL, url).apply()
                dialog.dismiss()
                web?.loadUrl(url)
            }
            input.requestFocus()
        }
        dialog.show()
    }

    override fun onResume() {
        super.onResume()
        handler.postDelayed(periodicReload, SIX_HOURS_MS)
        web?.onResume()
    }

    override fun onPause() {
        handler.removeCallbacks(periodicReload)
        web?.onPause()
        super.onPause()
    }

    override fun onDestroy() {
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

    // Kiosk: Back must not exit a menu board (Home still works, so staff can leave the app).
    // Three presses within 2 seconds open the server address instead.
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.keyCode == KeyEvent.KEYCODE_BACK) {
            if (event.action == KeyEvent.ACTION_UP) {
                val now = SystemClock.uptimeMillis()
                backPresses.addLast(now)
                while (backPresses.isNotEmpty() && now - backPresses.first() > 2_000) backPresses.removeFirst()
                if (backPresses.size >= 3) { backPresses.clear(); askForServer() }
            }
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    companion object {
        private const val KEY_URL = "player_url"
        private const val RETRY_MS = 10_000L
        private const val SIX_HOURS_MS = 6 * 60 * 60 * 1000L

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
