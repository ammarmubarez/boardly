package com.boardly.player

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient

/**
 * Kiosk shell for the Boardly web player.
 *
 * All menu logic lives on the server (/player). This app only has to:
 *  - run full-screen and never let the screen sleep
 *  - keep the WebView alive and recover from network drops / renderer crashes
 *  - let the D-pad drive the on-screen code keypad (WebView focus handling does this natively)
 *
 * Pairing, the device token and the cached menu all live in the page's localStorage, which
 * persists across app restarts and reboots.
 */
class MainActivity : Activity() {

    private var web: WebView? = null
    private val handler = Handler(Looper.getMainLooper())
    private val retry = Runnable { web?.reload() }

    // Long-running WebViews slowly accumulate memory; a reload every 6h keeps a screen healthy for months.
    private val periodicReload = object : Runnable {
        override fun run() {
            web?.reload()
            handler.postDelayed(this, SIX_HOURS_MS)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        setContentView(createWebView())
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
                override fun onPageFinished(view: WebView, url: String) {
                    // Back online: go back to normal caching.
                    view.settings.cacheMode = WebSettings.LOAD_DEFAULT
                    handler.removeCallbacks(retry)
                }

                override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                    if (!request.isForMainFrame) return
                    // No network at boot / wifi dropped: show whatever the HTTP cache has and try again soon.
                    view.settings.cacheMode = WebSettings.LOAD_CACHE_ELSE_NETWORK
                    handler.removeCallbacks(retry)
                    handler.postDelayed(retry, RETRY_MS)
                }

                override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                    // WebView renderer was killed (low memory). Rebuild the view instead of crashing the app.
                    handler.post { recreateWebView() }
                    return true
                }
            }
            loadUrl(BuildConfig.PLAYER_URL)
        }
        web = view
        return view
    }

    private fun recreateWebView() {
        web?.destroy()
        setContentView(createWebView())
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

    // Kiosk: the Back button must not exit a menu board. (Home still works, so staff can leave the app.)
    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        // intentionally ignored
    }

    companion object {
        private const val RETRY_MS = 10_000L
        private const val SIX_HOURS_MS = 6 * 60 * 60 * 1000L
    }
}
