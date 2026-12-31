package com.boardly.setup

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/**
 * Boardly Phone Setup — onboard Android TV / Fire TV screens using only an Android phone.
 *
 * Supports 1-tap deep-linking from the Boardly web dashboard:
 *   boardlysetup://link?server=https://your-boardly&code=ABC123
 */
class MainActivity : Activity() {
    private lateinit var worker: HelperWorker
    private lateinit var statusView: TextView
    private lateinit var serverInput: EditText
    private lateinit var codeInput: EditText
    private lateinit var linkBtn: Button
    private lateinit var unlinkBtn: Button
    private lateinit var logView: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        worker = HelperWorker(this) { msg -> SetupService.appendLog(msg) }
        buildUi()
        SetupService.listener = { runOnUiThread { render() } }
        handleDeepLink(intent)
        if (worker.isLinked()) startForegroundService(Intent(this, SetupService::class.java))
        render()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleDeepLink(intent)
    }

    override fun onDestroy() {
        SetupService.listener = null
        super.onDestroy()
    }

    private fun handleDeepLink(intent: Intent?) {
        val uri = intent?.data ?: return
        if (uri.scheme != "boardlysetup" || uri.host != "link") return
        val srv = uri.getQueryParameter("server")
        val code = uri.getQueryParameter("code")
        if (!srv.isNullOrBlank()) serverInput.setText(srv)
        if (!code.isNullOrBlank()) {
            codeInput.setText(code)
            doLink(srv ?: serverInput.text.toString(), code)
        }
    }

    private fun doLink(srv: String, code: String) {
        linkBtn.isEnabled = false
        linkBtn.text = "Linking…"
        Thread {
            try {
                worker.link(srv, code)
                startForegroundService(Intent(this, SetupService::class.java))
                runOnUiThread {
                    codeInput.setText("")
                    render()
                }
            } catch (e: Exception) {
                SetupService.appendLog("Link failed: ${e.message}")
                runOnUiThread { render() }
            }
        }.start()
    }

    private fun render() {
        val linked = worker.isLinked()
        val ip = TvScanner.localWifiIp()
        statusView.text = if (linked) {
            "Connected to ${worker.orgName.ifBlank { "Boardly" }}\nWi-Fi: ${ip ?: "Not on Wi-Fi"}\nSwitch back to Boardly in Chrome to scan & install TVs."
        } else {
            "Not linked yet.\nTap “Open Phone Setup” in Boardly → Connect a TV → With your phone, or type the 6-character code below."
        }
        statusView.setBackgroundColor(if (linked) Color.parseColor("#E8F5E9") else Color.parseColor("#F1F5F9"))
        linkBtn.isEnabled = true
        linkBtn.text = if (linked) "Re-link with new code" else "Link Phone to Boardly"
        unlinkBtn.visibility = if (linked) android.view.View.VISIBLE else android.view.View.GONE
        logView.text = if (SetupService.logs.isEmpty()) "Waiting for activity…" else SetupService.logs.joinToString("\n")
    }

    private fun buildUi() {
        val pad = (20 * resources.displayMetrics.density).toInt()
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, pad * 2, pad, pad)
            setBackgroundColor(Color.WHITE)
        }

        val title = TextView(this).apply {
            text = "Boardly Phone Setup"
            textSize = 24f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.parseColor("#0F172A"))
        }
        root.addView(title)

        statusView = TextView(this).apply {
            textSize = 14f
            setPadding(pad / 2, pad / 2, pad / 2, pad / 2)
            setTextColor(Color.parseColor("#1E293B"))
        }
        root.addView(statusView, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
            topMargin = pad / 2
            bottomMargin = pad / 2
        })

        serverInput = EditText(this).apply {
            hint = "Boardly server URL (https://...)"
            setText(worker.server)
            inputType = InputType.TYPE_TEXT_VARIATION_URI
        }
        root.addView(serverInput)

        codeInput = EditText(this).apply {
            hint = "6-character link code (e.g. K7Q 4MD)"
            inputType = InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS
            gravity = Gravity.CENTER_HORIZONTAL
            textSize = 20f
        }
        root.addView(codeInput)

        linkBtn = Button(this).apply {
            setOnClickListener { doLink(serverInput.text.toString(), codeInput.text.toString()) }
        }
        root.addView(linkBtn)

        unlinkBtn = Button(this).apply {
            text = "Stop & Unlink"
            setOnClickListener {
                worker.unlink()
                startService(Intent(this@MainActivity, SetupService::class.java).setAction(SetupService.ACTION_STOP))
                render()
            }
        }
        root.addView(unlinkBtn)

        val logHeader = TextView(this).apply {
            text = "Live setup log"
            textSize = 13f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.parseColor("#64748B"))
        }
        root.addView(logHeader, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
            topMargin = pad
        })

        logView = TextView(this).apply {
            textSize = 12f
            typeface = Typeface.MONOSPACE
            setTextColor(Color.parseColor("#334155"))
            setPadding(pad / 2, pad / 2, pad / 2, pad / 2)
            setBackgroundColor(Color.parseColor("#F8FAFC"))
        }
        val scroll = ScrollView(this).apply { addView(logView) }
        root.addView(scroll, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))

        setContentView(root)
    }
}
