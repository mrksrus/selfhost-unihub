package io.github.mrksrus.unihub

import android.Manifest
import android.accounts.Account
import android.accounts.AccountAuthenticatorResponse
import android.accounts.AccountManager
import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.app.NotificationManager
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.drawable.ColorDrawable
import android.net.Uri
import android.net.http.SslError
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import android.view.KeyEvent
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.TextView
import android.widget.Toast
import org.json.JSONObject

/**
 * The app is a thin shell: it opens the user's UniHub server in a WebView, so
 * every screen comes from the server and always matches its version. Native
 * code only covers what a browser tab cannot do (see WebBridge).
 */
class MainActivity : Activity() {
    private var origin: String? = null
    private var root: FrameLayout? = null
    private var webView: WebView? = null
    private var errorView: View? = null
    private val certificateCheck = Handler(Looper.getMainLooper())
    private var bridge: WebBridge? = null
    // The page's file input while Android's picker is open, bound to the session.
    private val filePick = PickedFiles.Pick<Array<Uri>>(FileActions.session)
    private var pendingPermission: PermissionRequest? = null
    // A call placed before the microphone was allowed: server, person or group chat, name.
    private data class Placing(val server: String, val peer: String, val name: String, val group: Boolean)
    private var pendingCall: Placing? = null
    // Each connect check and screen change gets a new number; an older check's
    // answer is ignored.
    private var screenGeneration = 0
    private var contactsChecking = false
    // An offer that came in while a check was running is looked at again.
    private var contactsOfferPending = false
    private var contactsCheckedAt = 0L
    private val contactsRecheck = Handler(Looper.getMainLooper())
    private var contactsServer: String? = null
    // Set when Android's settings opened the app to add the account.
    private var contactsResponse: AccountAuthenticatorResponse? = null
    // The page's "turn on" while Android asks for the notification permission,
    // and the page's answer that waits for Android's background question.
    private var notificationsAnswer: ((JSONObject) -> Unit)? = null
    private var notificationsServer: String? = null
    private var backgroundAnswer: (() -> Unit)? = null
    // One question at a time: contacts or notifications.
    private var questionOpen = false
    private var notificationsChecking = false
    private var notificationsCheckedAt = 0L
    // The server a connect link asks about, until the question is answered.
    private var connectQuestion: AlertDialog? = null
    private var connectAsked: String? = null
    // The address being checked: an activity Android makes anew checks it again.
    private var connectChecking: String? = null
    // The app lock (AppLock): the phone's own unlock, and the opaque cover over
    // the page while it is locked (LOCK, lifted by the page or an unlock) or
    // while the app is paused with the lock on (PAUSE, for the recent-apps
    // picture; lifted when the app is shown again and nothing is due).
    private val unlock = BiometricAuth(this)
    private var cover: View? = null
    private var coverReason = COVER_PAUSE
    private val coverButton = Handler(Looper.getMainLooper())
    // An email link's composer (Mailto) until the page shows it: it waits
    // through connecting and signing in; the lock keeps it behind the cover.
    private var compose: String? = null
    private var composeAfterSignIn = false
    // The page at `compose` has loaded; what the page before it still reports does not count as having moved on.
    private var composeLoaded = false
    // What another app shared (Share), read by the page at Share.PATH; it waits like an email link's composer.
    private var shared: Share? = null
    // The last share, which a next one joins until the page has asked for it and SHARE_JOIN_MS passed: loading
    // the page again would lose what it had just begun with it.
    private var joinable: Share? = null
    private var sharedTakenAt: Long? = null
    private val shareReader by lazy { Share.Reader(this) }
    // Chat is never captured: no screenshots and no recent-apps picture while the page is under /chat.
    private var inChat = false
    // Each system Back gets a number; the page's answer to an earlier one is ignored.
    private var backAsked = 0
    private val backWait = Handler(Looper.getMainLooper())

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        drawEdgeToEdge()
        FileActions.pruneLater(this)
        val saved = ServerAddress.saved(this)
        AppLock.attach(this, saved)
        applyLockWindow()
        if (savedInstanceState == null) intent?.getStringExtra(EXTRA_TAG)?.let { AppNotifications.remove(this, it) }
        if (saved != null) PageTheme.saved(this)?.let { (dark, background) -> applyTheme(dark, background) }
        shared = if (savedInstanceState == null) Share.from(intent, FileActions.authority(this)) else Share.restore(savedInstanceState)
        joinable = shared
        compose = if (savedInstanceState != null) savedInstanceState.getString(STATE_COMPOSE) else if (shared != null) Share.PATH else mailtoPath(intent)
        val opened = notificationPath(intent, saved)?.takeIf { savedInstanceState == null }
        if (saved != null) showWeb(saved, savedInstanceState, opened) else showConnect()
        val checking = savedInstanceState?.getString(STATE_CONNECT_CHECKING)?.takeIf { it != saved }
        if (checking != null) showConnect(prefill = checking, current = saved, check = true)
        else ConnectLink.toAsk(connectRequest(intent), savedInstanceState != null, savedInstanceState?.getString(STATE_CONNECT_ASKED), saved)
            ?.let(::askConnect)
        if (savedInstanceState == null && intent?.action == ACTION_SHOW_CONTACTS) contactsFromSettings(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        intent.getStringExtra(EXTRA_TAG)?.let { AppNotifications.remove(this, it) }
        connectRequest(intent)?.takeIf { it != origin }?.let(::askConnect)
        if (intent.action == ACTION_SHOW_CONTACTS) contactsFromSettings(intent)
        val server = origin
        // A tapped notification of a locked app opens behind the cover; the page asks first.
        lockCheck()
        notificationPath(intent, server)?.let { path -> if (server != null) openInPage(server, path) }
        val share = Share.from(intent, FileActions.authority(this))?.let { next ->
            val waiting = joinable?.takeIf { sharedTakenAt.let { taken -> taken == null || SystemClock.elapsedRealtime() - taken < SHARE_JOIN_MS } }
            waiting?.plus(next) ?: next
        }
        (if (share != null) Share.PATH else mailtoPath(intent))?.let { path ->
            shareReader.release()
            shared = share
            joinable = share
            sharedTakenAt = null
            compose = path
            composeAfterSignIn = false
            composeLoaded = false
            if (server != null) webView?.loadUrl(server + path)
        }
    }

    /**
     * A tapped notification's or widget's page. A signed-in page that is ready goes there through its
     * router (src/lib/platform.ts, onAppOpen), so a running call and unsaved text stay; otherwise it loads.
     */
    private fun openInPage(server: String, path: String) {
        val web = webView ?: return
        if (errorView != null || web.progress < 100 || !ServerAddress.sameOrigin(server, web.url)) return web.loadUrl(server + path)
        web.evaluateJavascript("(function(){var open=window.UniHubOpen;return typeof open==='function'&&open(${JSONObject.quote(path)})===true})()") { answer ->
            if (answer != "true" && web === webView) web.loadUrl(server + path)
        }
    }

    /** The composer for an email link (SENDTO or VIEW `mailto:`), with what the app that sent it put in the extras. */
    private fun mailtoPath(intent: Intent?): String? {
        if (intent?.action != Intent.ACTION_SENDTO && intent?.action != Intent.ACTION_VIEW) return null
        val link = Mailto.parse(intent.dataString ?: return null) ?: return null
        fun list(name: String) = intent.getStringArrayExtra(name)?.toList().orEmpty()
        return Mailto.path(link.copy(
            to = link.to + list(Intent.EXTRA_EMAIL), cc = link.cc + list(Intent.EXTRA_CC), bcc = link.bcc + list(Intent.EXTRA_BCC),
            subject = link.subject.ifEmpty { intent.getCharSequenceExtra(Intent.EXTRA_SUBJECT)?.toString().orEmpty() },
            body = link.body.ifEmpty { intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString().orEmpty() },
        ))
    }

    /** The page a tapped notification leads to, if it came from this server. */
    private fun notificationPath(intent: Intent?, server: String?): String? {
        if (intent?.action != ACTION_OPEN_NOTIFICATION || server == null) return null
        if (intent.getStringExtra(EXTRA_ORIGIN) != server) return null
        return intent.getStringExtra(EXTRA_PATH)?.takeIf { it.startsWith("/") && !it.startsWith("//") }
    }

    /** The server from an "Open in app" link: unihub://connect?server=https://… (HTTPS only: a development host is typed). */
    private fun connectRequest(intent: Intent?): String? {
        val data = intent?.data ?: return null
        if (data.scheme != "unihub" || data.host != "connect") return null
        return ServerAddress.parse(data.getQueryParameter("server"))?.takeIf { it.startsWith("https://") }
    }

    // A link can come from any website. The first server is confirmed in a
    // question; a switch from a server in use only fills in the connect
    // screen, which shows both and checks the new one like a typed address.
    private fun askConnect(requested: String) {
        val current = ServerAddress.saved(this)
        when (current) {
            null -> confirmConnect(requested)
            requested -> return
            else -> showConnect(prefill = requested, current = current)
        }
    }

    // Cancel keeps whatever is open behind the dialog. A later link replaces
    // an open question.
    private fun confirmConnect(requested: String) {
        connectQuestion?.dismiss()
        connectAsked = requested
        val question = AlertDialog.Builder(this)
            .setTitle(getString(R.string.connect_confirm_title, ServerAddress.host(requested)))
            .setMessage(R.string.connect_confirm_body)
            // Checked and shown like a typed address; nothing is saved before.
            .setPositiveButton(R.string.connect_confirm_ok) { _, _ -> showConnect(prefill = requested, check = true) }
            .setNegativeButton(R.string.cancel, null)
            .create()
        question.setOnDismissListener {
            if (connectQuestion === question) {
                connectQuestion = null
                connectAsked = null
            }
        }
        connectQuestion = question
        question.show()
    }

    // ── First run: which server ────────────────────────────────────────

    /** The connect screen; with `current`, a link's address to switch to, and the server in use stays saved until then. `check` connects at once. */
    private fun showConnect(prefill: String? = null, current: String? = null, check: Boolean = false) {
        destroyWeb()
        AppLock.attach(this, null)
        inChat = false
        applyLockWindow()
        applyTheme(PageTheme.deviceIsDark(this), getColor(R.color.background))
        setContentView(R.layout.activity_connect)
        applyInsets(findViewById(R.id.connect_root))
        val input = findViewById<EditText>(R.id.server_input)
        val error = findViewById<TextView>(R.id.server_error)
        val button = findViewById<Button>(R.id.connect_button)
        prefill?.let { input.setText(it.removePrefix("https://")) }
        if (current != null) {
            // Kept for a recreation of the activity, like the question.
            connectAsked = prefill
            findViewById<TextView>(R.id.server_current).apply {
                text = getString(R.string.connect_link_current, ServerAddress.host(current))
                visibility = View.VISIBLE
            }
            findViewById<Button>(R.id.connect_stay).apply {
                text = getString(R.string.connect_stay, ServerAddress.host(current))
                visibility = View.VISIBLE
                setOnClickListener { showWeb(current, null) }
            }
        }

        fun submit() {
            if (!button.isEnabled) return
            val candidate = ServerAddress.parse(input.text.toString())
            if (candidate == null) {
                error.setText(R.string.connect_invalid)
                error.visibility = View.VISIBLE
                return
            }
            error.visibility = View.GONE
            button.isEnabled = false
            button.setText(R.string.connect_checking)
            val attempt = ++screenGeneration
            connectChecking = candidate
            Thread {
                val result = ServerAddress.check(candidate)
                runOnUiThread {
                    if (isFinishing || isDestroyed || attempt != screenGeneration) return@runOnUiThread
                    connectChecking = null
                    button.isEnabled = true
                    button.setText(R.string.connect_button)
                    when (result) {
                        ServerAddress.Check.Ok -> {
                            useServer(candidate)
                            showWeb(candidate, null)
                        }
                        ServerAddress.Check.NotUniHub -> {
                            error.setText(R.string.connect_not_unihub)
                            error.visibility = View.VISIBLE
                        }
                        ServerAddress.Check.Unreachable -> {
                            error.setText(R.string.connect_unreachable)
                            error.visibility = View.VISIBLE
                        }
                        ServerAddress.Check.Certificate -> {
                            error.setText(R.string.connect_certificate)
                            error.visibility = View.VISIBLE
                        }
                        ServerAddress.Check.Incompatible -> {
                            error.setText(R.string.connect_incompatible)
                            error.visibility = View.VISIBLE
                        }
                        ServerAddress.Check.AppTooOld -> {
                            error.text = getString(R.string.connect_app_too_old, "$candidate/downloads/unihub.apk")
                            error.visibility = View.VISIBLE
                        }
                    }
                }
            }.start()
        }

        button.setOnClickListener { submit() }
        input.setOnEditorActionListener { _, actionId, event ->
            val enter = event?.keyCode == KeyEvent.KEYCODE_ENTER && event.action == KeyEvent.ACTION_DOWN
            if (actionId == EditorInfo.IME_ACTION_GO || enter) { submit(); true } else false
        }
        if (check) submit()
    }

    // Contacts on the phone belong to one server; another server's are removed.
    // Notifications stay set up per server and come back with it.
    private fun useServer(server: String) {
        // Also from a connect link, where the next server's sign-in may still
        // be valid: no sign-in page would end the file session then.
        if (ServerAddress.saved(this) != server) {
            NotificationService.stop(this)
            endFileSession()
        }
        ServerAddress.save(this, server)
        if (ContactsSync.account(this)?.let { ContactsSync.origin(this, it) } != server) ContactsSync.turnOff(this)
        NotificationService.startIfWanted(this)
    }

    private fun changeServer() {
        val current = origin
        ServerAddress.clear(this)
        endFileSession()
        NotificationService.stop(this)
        showConnect(prefill = current)
    }

    // Copies for other apps and picked files go, and a picker still open hands the page nothing.
    private fun endFileSession() {
        FileActions.endSession(this)
        filePick.cancel()
    }

    // ── The server's pages ─────────────────────────────────────────────

    @SuppressLint("SetJavaScriptEnabled")
    private fun showWeb(server: String, savedInstanceState: Bundle?, path: String? = null) {
        destroyWeb()
        connectAsked = null
        origin = server
        val frame = FrameLayout(this)
        val web = WebView(this)
        frame.addView(web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(frame)
        applyInsets(frame)
        root = frame
        webView = web
        AppLock.attach(this, server)
        applyLockWindow()
        // A cold start (a new process) or another server with the lock on: the page loads behind the cover.
        if (AppLock.locked) showCover(COVER_LOCK)

        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            setSupportMultipleWindows(false)
            // Pinch zoom as in a browser, without the on-screen zoom buttons.
            builtInZoomControls = true
            displayZoomControls = false
            // The page reads this to know it runs in the app, and which messages
            // the bridge (WebBridge) understands (src/lib/platform.ts).
            // UniHubCalls: this app takes calls (Calls.supported), so the page leaves them to it.
            userAgentString = "$userAgentString UniHubAndroid/${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE}) UniHubBridge/$BRIDGE_LEVEL" +
                if (Calls.supported(this@MainActivity)) " UniHubCalls" else ""
        }
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        CookieManager.getInstance().setAcceptCookie(true)

        PageTheme.saved(this)?.let { (_, background) -> web.setBackgroundColor(background) }
        val pageBridge = WebBridge(this, server, onChangeServer = ::changeServer, onTheme = { dark, background ->
            if (PageTheme.splashChanges(this, dark)) startInPageTheme(dark)
            PageTheme.save(this, dark, background)
            applyTheme(dark, background)
        }, onNotifications = { action, answer -> notifications(server, action, answer) },
            onAppLock = { data, answer -> appLock(server, data, answer) },
            onCall = { data, answer -> call(server, data, answer) },
            onShared = { data, answer ->
                if (data.optString("action") == "done") {
                    // Sent or closed: the next share starts afresh. One that still waits for the page stays.
                    if (shared == null) joinable = null
                    answer(JSONObject().put("ok", true))
                } else {
                    if (shared != null) sharedTakenAt = SystemClock.elapsedRealtime()
                    shareReader.answer(shared, data, answer)
                }
            })
        pageBridge.attach(web)
        bridge = pageBridge

        web.webViewClient = object : WebViewClient() {
            // Debug builds log when page content first becomes visible, so the
            // e2e test can prove the lock cover was up before it (LOCK_LOG).
            override fun onPageCommitVisible(view: WebView, url: String) {
                if (BuildConfig.DEBUG) Log.i(LOCK_LOG, "page visible")
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (!request.isForMainFrame) return false
                val url = request.url.toString()
                if (ServerAddress.sameOrigin(server, url)) return false
                WebBridge.openExternal(this@MainActivity, url)
                return true
            }

            override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                backAsked++
                ContactsSync.pageShown(this@MainActivity, url)
                hideError()
                pageBridge.cancelFiles()
                filePick.cancel()
                if (compose?.let { atCompose(it, url) } == true) composeLoaded = true
            }

            // Also after signing in, which changes the page without loading one.
            override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
                // The page went on behind the certificate's error screen: the server answers it again.
                if (errorView?.tag != null) hideError()
                ContactsSync.pageShown(this@MainActivity, url)
                val chat = ServerAddress.sameOrigin(server, url) && Uri.parse(url).path?.lowercase().let { it == "/chat" || it?.startsWith("/chat/") == true }
                if (chat != inChat) {
                    inChat = chat
                    applyLockWindow()
                }
                // Signed out (here, elsewhere or expired): the files handed to other apps go.
                // The sign-in page shows nothing of the account, so no cover is needed.
                if (isSignInPage(url)) {
                    endFileSession()
                    hideCover()
                    signOutPending(view, server)
                }
                // The page reads the link (or the share) and moves on; a sign-in page in between brings it back after.
                compose?.let { path ->
                    when {
                        isSignInPage(url) -> composeAfterSignIn = true
                        // The page itself brings the composer (or the share) back after signing in.
                        atCompose(path, url) -> {
                            if (composeAfterSignIn) composeLoaded = true
                            composeAfterSignIn = false
                        }
                        composeAfterSignIn -> {
                            composeAfterSignIn = false
                            view.loadUrl(server + path)
                        }
                        composeLoaded -> {
                            compose = null
                            // Offered once: what was shared goes once the page has left it.
                            if (shared != null) {
                                shared = null
                                shareReader.release()
                                // The composer has it, but no draft of it yet.
                                if (atCompose("", url)) sharedTakenAt = SystemClock.elapsedRealtime() else joinable = null
                            }
                        }
                    }
                }
                if (isSignInPage(url) && shared == null) joinable = null
                offerContacts(server)
                offerNotifications(server)
                resumeNotifications()
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) showError(server)
            }

            override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
                handler.cancel()
                if (!ServerAddress.sameOrigin(server, error.url)) return
                val words = CertificateProblem.words(error)
                certificateCheck.removeCallbacksAndMessages(null)
                certificateCheck.postDelayed({ certificateRefused(view, server, words) }, CERTIFICATE_CHECK_MS)
            }

            // Unhandled, a renderer that crashed or was reclaimed (a large
            // mail, low memory while in the background) ends the app's process
            // and the notification service with it. The dead WebView is
            // replaced and the page starts again from the server.
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                if (view === webView) showWeb(server, null)
                return true
            }
        }

        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                filePick.cancel()
                return try {
                    AppLock.handOff()
                    startActivityForResult(params.createIntent(), REQUEST_FILE)
                    filePick.open(callback::onReceiveValue)
                    true
                } catch (_: Exception) {
                    false
                }
            }

            override fun onPermissionRequest(request: PermissionRequest) {
                val wantsAudio = PermissionRequest.RESOURCE_AUDIO_CAPTURE in request.resources
                if (!wantsAudio || !ServerAddress.sameOrigin(server, request.origin.toString())) {
                    request.deny()
                    return
                }
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                } else {
                    pendingPermission?.deny()
                    pendingPermission = request
                    AppLock.handOff()
                    requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), REQUEST_MICROPHONE)
                }
            }
        }

        web.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            pageBridge.download(url, URLUtil.guessFileName(url, contentDisposition, mimeType), userAgent)
        }

        // A composer still waiting goes before the page restored with the activity, which would drop it.
        if (compose != null || savedInstanceState?.let { web.restoreState(it) } == null) web.loadUrl(server + (path ?: compose ?: ""))
    }

    // A sign-out the server has not heard of yet (src/lib/sign-out.ts): the app's own parts stop with it all the same.
    private fun signOutPending(web: WebView, server: String) = web.evaluateJavascript("localStorage.getItem('unihub:sign-out-pending')!==null") { pending ->
        if (pending != "true" || web !== webView) return@evaluateJavascript
        AppSession.signedOut(this, server)
        NotificationService.stop(this)
        AppNotifications.clearShown(this)
        // The next sign-in brings the connection back at once.
        notificationsResumedAt = 0L
        ContactsSync.requestSync(this)
        Widgets.refreshSoon(this)
    }

    private fun destroyWeb() {
        screenGeneration++
        connectChecking = null
        contactsRecheck.removeCallbacksAndMessages(null)
        certificateCheck.removeCallbacksAndMessages(null)
        contactsOfferPending = false
        filePick.cancel()
        webView?.let {
            (it.parent as? ViewGroup)?.removeView(it)
            it.destroy()
            ContactsSync.pageShown(this, null)
        }
        webView = null
        hideCover(offer = false)
        bridge?.close()
        bridge = null
        errorView = null
        root = null
        origin = null
    }

    /**
     * The page comes from the service worker while its requests fail, and cannot know why. One that
     * shows a signed-in person their copy on this phone stays; any other gives way to the error screen.
     */
    private fun certificateRefused(web: WebView, server: String, words: Int) {
        // Still starting: it may yet open the copy.
        if (web.progress < 100) {
            certificateCheck.postDelayed({ certificateRefused(web, server, words) }, CERTIFICATE_CHECK_MS)
            return
        }
        web.evaluateJavascript("typeof window.UniHubOpen==='function'") { signedIn ->
            if (web !== webView) return@evaluateJavascript
            if (signedIn == "true") {
                // Signed in only after the screen came: a slow start, or the server answers again.
                if (errorView?.tag != null) hideError()
                return@evaluateJavascript
            }
            showError(server, words)
            certificateCheck.removeCallbacksAndMessages(null)
            certificateCheck.postDelayed({ certificateRefused(web, server, words) }, CERTIFICATE_CHECK_MS)
        }
    }

    /** `certificate`: what is wrong with the server's certificate (CertificateProblem). */
    private fun showError(server: String, certificate: Int? = null) {
        val frame = root ?: return
        if (errorView != null) return
        val view = layoutInflater.inflate(R.layout.view_error, frame, false)
        view.findViewById<TextView>(R.id.error_title).text = getString(if (certificate != null) R.string.certificate_title else R.string.error_title, ServerAddress.host(server))
        certificate?.let { view.findViewById<TextView>(R.id.error_body).setText(it) }
        view.tag = certificate
        view.findViewById<Button>(R.id.error_retry).setOnClickListener {
            // A first load refused for its certificate left no page to reload.
            webView?.let { if (ServerAddress.sameOrigin(server, it.url)) it.reload() else it.loadUrl(server + (compose ?: "")) }
        }
        view.findViewById<Button>(R.id.error_change).setOnClickListener { changeServer() }
        frame.addView(view)
        // The page goes on behind it: nothing there is read out or tapped.
        webView?.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        errorView = view
    }

    private fun hideError() {
        certificateCheck.removeCallbacksAndMessages(null)
        errorView?.let { root?.removeView(it) }
        webView?.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_AUTO
        errorView = null
    }

    // ── Contacts on the phone (ContactsSync) ───────────────────────────

    // Once per server, when the person is signed in and has contacts or shared books. Checks
    // at most every few seconds; one skipped for that runs later, so signing
    // in right after a check still brings the question.
    private fun offerContacts(server: String) {
        if (questionOpen || cover != null || ContactsSync.account(this) != null || ContactsSync.offered(this, server)) return
        if (contactsChecking) {
            contactsOfferPending = true
            return
        }
        val now = SystemClock.elapsedRealtime()
        val wait = if (contactsCheckedAt == 0L) 0L else contactsCheckedAt + CONTACTS_CHECK_INTERVAL_MS - now
        if (wait > 0) {
            contactsRecheck.removeCallbacksAndMessages(null)
            contactsRecheck.postDelayed({ if (origin == server) offerContacts(server) }, wait)
            return
        }
        contactsCheckedAt = now
        checkContacts(server) { offer ->
            if (offer == ContactsSync.Offer.Ready && ContactsSync.account(this) == null && !ContactsSync.offered(this, server)) {
                askContacts(server)
            }
        }
    }

    // "Add account" in Android's settings.
    private fun contactsFromSettings(intent: Intent) {
        finishContacts(null)
        contactsResponse = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent.getParcelableExtra(AccountManager.KEY_ACCOUNT_AUTHENTICATOR_RESPONSE, AccountAuthenticatorResponse::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent.getParcelableExtra(AccountManager.KEY_ACCOUNT_AUTHENTICATOR_RESPONSE)
        }
        val server = ServerAddress.saved(this)
        val existing = ContactsSync.account(this)
        when {
            server == null -> {
                toast(R.string.contacts_connect_first)
                finishContacts(null)
            }
            existing != null && ContactsSync.origin(this, existing) == server -> {
                toast(R.string.contacts_already_on)
                finishContacts(existing)
            }
            else -> checkContacts(server) { offer ->
                when (offer) {
                    ContactsSync.Offer.SignedOut -> { toast(R.string.contacts_sign_in_first); finishContacts(null) }
                    ContactsSync.Offer.Unavailable -> { toast(R.string.contacts_unavailable); finishContacts(null) }
                    else -> askContacts(server)
                }
            }
        }
    }

    private fun checkContacts(server: String, then: (ContactsSync.Offer) -> Unit) {
        contactsChecking = true
        val generation = screenGeneration
        Thread {
            val offer = ContactsSync.check(this, server)
            runOnUiThread {
                contactsChecking = false
                if (isFinishing || isDestroyed) {
                    finishContacts(null)
                    return@runOnUiThread
                }
                if (generation != screenGeneration || ServerAddress.saved(this) != server) finishContacts(null) else then(offer)
                // Also after a check for a server the app has left.
                if (contactsOfferPending) {
                    contactsOfferPending = false
                    origin?.let(::offerContacts)
                }
            }
        }.start()
    }

    private fun askContacts(server: String) {
        ContactsSync.markOffered(this, server)
        questionOpen = true
        AlertDialog.Builder(this)
            .setTitle(R.string.contacts_title)
            .setMessage(R.string.contacts_body)
            .setPositiveButton(R.string.contacts_ok) { _, _ ->
                if (ContactsSync.hasPermission(this)) {
                    showContacts(server)
                } else {
                    contactsServer = server
                    AppLock.handOff()
                    requestPermissions(ContactsSync.PERMISSIONS, REQUEST_CONTACTS)
                }
            }
            .setNegativeButton(R.string.contacts_not_now) { _, _ -> finishContacts(null) }
            .setOnCancelListener { finishContacts(null) }
            .setOnDismissListener { questionClosed() }
            .show()
    }

    private fun showContacts(server: String) {
        if (ServerAddress.saved(this) != server) {
            finishContacts(null)
            return
        }
        val account = ContactsSync.turnOn(this, server)
        toast(R.string.contacts_on)
        finishContacts(account)
    }

    private fun finishContacts(account: Account?) {
        val response = contactsResponse ?: return
        contactsResponse = null
        if (account != null) {
            response.onResult(Bundle().apply {
                putString(AccountManager.KEY_ACCOUNT_NAME, account.name)
                putString(AccountManager.KEY_ACCOUNT_TYPE, account.type)
            })
        } else {
            response.onError(AccountManager.ERROR_CODE_CANCELED, getString(R.string.account_not_added))
        }
    }

    // ── Notifications (AppNotifications, NotificationService) ──────────

    // Signing in again, or a connection Android ended, brings the connection
    // back; at most once a minute from page changes.
    private var notificationsResumedAt = 0L
    private fun resumeNotifications() {
        val now = SystemClock.elapsedRealtime()
        if (notificationsResumedAt != 0L && now - notificationsResumedAt < 60_000) return
        if (NotificationService.startIfWanted(this)) notificationsResumedAt = now
    }

    private fun questionClosed() {
        questionOpen = false
        origin?.let { offerContacts(it); offerNotifications(it) }
    }

    // Asked once per server after signing in, when the server can send them,
    // like the contacts question. Settings → Notifications turns them on and
    // off at any time; this also works where the page cannot reach the app
    // (an old WebView without its message bridge).
    private fun offerNotifications(server: String) {
        if (questionOpen || cover != null || notificationsChecking || AppNotifications.offered(this, server)) return
        if (AppSession.cookie(this, server)?.contains("auth-token=") != true) return
        val now = SystemClock.elapsedRealtime()
        if (notificationsCheckedAt != 0L && now - notificationsCheckedAt < CONTACTS_CHECK_INTERVAL_MS) return
        notificationsCheckedAt = now
        notificationsChecking = true
        val generation = screenGeneration
        Thread {
            val ready = AppNotifications.canOffer(this, server)
            runOnUiThread {
                notificationsChecking = false
                if (isFinishing || isDestroyed || generation != screenGeneration || ServerAddress.saved(this) != server) return@runOnUiThread
                if (ready && !questionOpen && cover == null && !AppNotifications.offered(this, server)) askNotifications(server)
            }
        }.start()
    }

    private fun askNotifications(server: String) {
        AppNotifications.markOffered(this, server)
        questionOpen = true
        AlertDialog.Builder(this)
            .setTitle(R.string.notifications_title)
            .setMessage(getString(R.string.notifications_body, ServerAddress.host(server)))
            .setPositiveButton(R.string.notifications_ok) { _, _ ->
                startNotifications(server) { result ->
                    runOnUiThread {
                        if (result.optBoolean("ok")) toast(R.string.notifications_on)
                        else Toast.makeText(this, result.optString("error"), Toast.LENGTH_LONG).show()
                    }
                }
            }
            .setNegativeButton(R.string.contacts_not_now, null)
            .setOnDismissListener { questionClosed() }
            .show()
    }

    private fun answer(state: JSONObject? = null, error: String? = null) = JSONObject().apply {
        put("ok", error == null)
        state?.let { put("state", it) }
        error?.let { put("error", it) }
    }

    /** Settings → Notifications in the page: status, enable, disable, background. */
    private fun notifications(server: String, action: String, reply: (JSONObject) -> Unit) {
        fun later(task: () -> JSONObject) = Thread {
            val result = try { task() } catch (error: AppNotifications.Problem) { answer(error = error.message) }
            reply(result)
        }.start()
        when (action) {
            "status" -> later { answer(AppNotifications.currentState(this, server)) }
            "disable" -> later {
                AppNotifications.turnOff(this, server)
                answer(AppNotifications.currentState(this, server))
            }
            "background" -> askBackground { later { answer(AppNotifications.currentState(this, server)) } }
            "enable" -> startNotifications(server, reply)
            else -> reply(answer(error = getString(R.string.notifications_unknown)))
        }
    }

    // Android's permission first (Android 13+), then registering.
    private fun startNotifications(server: String, reply: (JSONObject) -> Unit) {
        if (AppNotifications.needsPermission(this)) {
            notificationsAnswer?.invoke(answer(error = getString(R.string.notifications_superseded)))
            notificationsAnswer = reply
            notificationsServer = server
            AppNotifications.markAsked(this)
            AppLock.handOff()
            // The microphone too: a call that rings over the lock screen cannot ask for it.
            val microphone = Manifest.permission.RECORD_AUDIO.takeIf { Calls.supported(this) && checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }
            requestPermissions(listOfNotNull(Manifest.permission.POST_NOTIFICATIONS, microphone).toTypedArray(), REQUEST_NOTIFICATIONS)
        } else {
            enableNotifications(server, reply)
        }
    }

    private fun enableNotifications(server: String, reply: (JSONObject) -> Unit) {
        if (!getSystemService(android.app.NotificationManager::class.java).areNotificationsEnabled()) {
            openNotificationSettings()
            reply(answer(error = getString(R.string.notifications_blocked)))
            return
        }
        Thread {
            try {
                AppNotifications.turnOn(this, server)
            } catch (error: AppNotifications.Problem) {
                reply(answer(error = error.message))
                return@Thread
            }
            // The page hears back once Android's background question is answered.
            runOnUiThread {
                askBackground {
                    Thread { reply(answer(AppNotifications.currentState(this, server))) }.start()
                }
            }
        }.start()
    }

    // Android's question whether UniHub may run in the background, which keeps
    // its connection open while the phone sleeps. `then` runs once it is
    // answered (or at once, when there is nothing to ask).
    @SuppressLint("BatteryLife")
    private fun askBackground(then: () -> Unit) {
        if (isFinishing || AppNotifications.backgroundAllowed(this)) {
            then()
            return
        }
        backgroundAnswer?.invoke()
        backgroundAnswer = then
        AppLock.handOff()
        try {
            @Suppress("DEPRECATION")
            startActivityForResult(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName")), REQUEST_BACKGROUND)
        } catch (_: Exception) {
            try { startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) } catch (_: Exception) { }
            backgroundAnswer = null
            then()
        }
    }

    private fun openNotificationSettings() {
        AppLock.handOff()
        try {
            startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName))
        } catch (_: Exception) { }
    }

    private fun toast(text: Int) = Toast.makeText(this, text, Toast.LENGTH_LONG).show()

    // UniHub has its own light/dark setting, so the bars follow the page (its
    // ThemeProvider reports it) rather than the phone. Until the first page has
    // loaded, the last theme it reported is used.
    // B-21: Android draws the splash screen before the app runs, in the
    // phone's light or dark theme, so UniHub set to the other one started with
    // a flash of the wrong colour. From Android 13 the app chooses the splash
    // theme of its next starts.
    private fun startInPageTheme(dark: Boolean) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        try {
            splashScreen.setSplashScreenTheme(if (dark) R.style.Theme_UniHub_StartDark else R.style.Theme_UniHub_StartLight)
        } catch (_: Exception) { }
    }

    private fun applyTheme(dark: Boolean, background: Int) {
        window.setBackgroundDrawable(ColorDrawable(background))
        webView?.setBackgroundColor(background)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            // This runs before setContentView. window.insetsController throws
            // until the window has its views; reading decorView creates them.
            window.decorView.windowInsetsController?.setSystemBarsAppearance(if (dark) 0 else light, light)
        } else {
            applyLegacyBarIcons(dark)
        }
    }

    // Android 10 and 11 (11 ignores the controller while the theme sets the flags).
    @Suppress("DEPRECATION")
    private fun applyLegacyBarIcons(dark: Boolean) {
        val light = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
        val decor = window.decorView
        decor.systemUiVisibility = if (dark) decor.systemUiVisibility and light.inv() else decor.systemUiVisibility or light
    }

    // The app is drawn behind the status and navigation bars on every Android
    // version (Android 15 requires it of an app targeting it), and pads its
    // content by the bars, the display cutout and the keyboard itself. The
    // WebView is therefore exactly the visible area above the keyboard, as in
    // a browser that resizes for it: the page's own keyboard handling
    // (visualViewport) then finds nothing covered and adds nothing. The insets
    // are consumed here, so the WebView does not pad a second time.
    @Suppress("DEPRECATION")
    private fun drawEdgeToEdge() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false)
        } else {
            // Android 10: with adjustResize, the system window insets include the keyboard.
            window.decorView.systemUiVisibility = window.decorView.systemUiVisibility or
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
        }
    }

    @Suppress("DEPRECATION")
    private fun applyInsets(view: View) {
        view.setOnApplyWindowInsetsListener { target, insets ->
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val area = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
                target.setPadding(area.left, area.top, area.right, area.bottom)
                WindowInsets.CONSUMED
            } else {
                val cutout = insets.displayCutout
                target.setPadding(
                    maxOf(insets.systemWindowInsetLeft, cutout?.safeInsetLeft ?: 0),
                    maxOf(insets.systemWindowInsetTop, cutout?.safeInsetTop ?: 0),
                    maxOf(insets.systemWindowInsetRight, cutout?.safeInsetRight ?: 0),
                    maxOf(insets.systemWindowInsetBottom, cutout?.safeInsetBottom ?: 0),
                )
                insets.consumeSystemWindowInsets().consumeDisplayCutout()
            }
        }
        view.requestApplyInsets()
    }

    // Whether the page shows [path]: the share page, or for an email link the composer.
    private fun atCompose(path: String, url: String?): Boolean {
        val shown = url?.let(Uri::parse) ?: return false
        return if (path == Share.PATH) shown.path == Share.PATH else shown.getQueryParameter("action") == "compose"
    }

    private fun isSignInPage(url: String?) =
        url != null && Uri.parse(url).path.let { it == "/auth" || it?.startsWith("/auth/") == true }

    // ── The app lock (AppLock, BiometricAuth) ──────────────────────────

    // Whether the time away made the lock due; the page then shows its lock
    // screen behind the cover and hears that the app locked.
    private fun lockCheck() {
        if (!AppLock.returned() || origin == null) return
        showCover(COVER_LOCK)
        bridge?.appLockEvent("locked")
    }

    private fun applyLockWindow() {
        if (AppLock.blockScreenshots || inChat) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) setRecentsScreenshotEnabled(!AppLock.on)
    }

    // The page's background and the UniHub mark, like the page's lock screen,
    // so handing over to it does not flicker. Its Unlock button appears only
    // when the page has not taken over after a moment (it failed to load).
    private fun showCover(reason: Int) {
        val frame = root ?: return
        if (cover != null) {
            if (reason == COVER_LOCK) coverReason = COVER_LOCK
            return
        }
        coverReason = reason
        if (BuildConfig.DEBUG) Log.i(LOCK_LOG, "cover up")
        val background = PageTheme.saved(this)?.second ?: getColor(R.color.background)
        val view = FrameLayout(this).apply {
            setBackgroundColor(background)
            isClickable = true
            isFocusable = true
            contentDescription = getString(R.string.app_lock_cover)
        }
        val size = (resources.displayMetrics.density * 144).toInt()
        view.addView(ImageView(this).apply {
            setImageResource(R.mipmap.ic_launcher_foreground)
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        }, FrameLayout.LayoutParams(size, size, Gravity.CENTER))
        val button = Button(this).apply {
            setText(R.string.app_lock_unlock)
            visibility = View.INVISIBLE
            setOnClickListener { unlockFromCover() }
        }
        val margin = (resources.displayMetrics.density * 48).toInt()
        view.addView(button, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT,
            Gravity.CENTER_HORIZONTAL or Gravity.BOTTOM).apply { bottomMargin = margin })
        frame.addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        cover = view
        coverButton.removeCallbacksAndMessages(null)
        coverButton.postDelayed({ if (cover === view) button.visibility = View.VISIBLE }, COVER_BUTTON_DELAY_MS)
    }

    private fun hideCover(offer: Boolean = true) {
        val view = cover ?: return
        cover = null
        if (BuildConfig.DEBUG) Log.i(LOCK_LOG, "cover down")
        coverButton.removeCallbacksAndMessages(null)
        (view.parent as? ViewGroup)?.removeView(view)
        // The questions that waited for the cover.
        if (offer && !questionOpen) origin?.let { offerContacts(it); offerNotifications(it) }
    }

    private fun unlockFromCover() {
        authenticate(null) { result ->
            when {
                result == "ok" -> bridge?.appLockEvent("unlocked")
                // No screen lock on the phone and no page to ask for its PIN:
                // the error screen behind the cover shows nothing of the account.
                result == "pin" && errorView != null -> hideCover()
                result == "pin" -> toast(R.string.app_lock_pin_in_page)
            }
        }
    }

    private fun authenticate(reason: String?, done: (String) -> Unit) {
        // Android 10's credential screen stops the activity; it is no time away.
        AppLock.handOff()
        unlock.authenticate(getString(R.string.app_lock_prompt_title), reason) { result ->
            AppLock.handOffEnded()
            if (result == "ok") {
                AppLock.unlocked()
                hideCover()
            }
            done(result)
        }
    }

    /** The page's `appLock` message (WebBridge): method, authenticate, configure, state, release, lock. */
    private fun appLock(server: String, data: JSONObject, reply: (JSONObject) -> Unit) {
        val ok = { JSONObject().put("ok", true) }
        runOnUiThread {
            if (isFinishing || isDestroyed || origin != server) {
                reply(answer(error = getString(R.string.app_lock_gone)))
                return@runOnUiThread
            }
            when (data.optString("action")) {
                "method" -> reply(unlock.method().put("ok", true))
                "authenticate" -> authenticate(data.optString("reason").trim().take(200).ifEmpty { null }) { result ->
                    reply(ok().put("result", result))
                }
                "configure" -> {
                    if (!AppLock.configure(this, server, data)) {
                        reply(answer(error = getString(R.string.app_lock_invalid)))
                        return@runOnUiThread
                    }
                    applyLockWindow()
                    if (!AppLock.on) hideCover()
                    reply(ok().put("capabilities", BiometricAuth.capabilities().put("calls", Calls.ringsWhileClosed(this))))
                }
                "state" -> reply(AppLock.state(ok()).put("covered", cover != null))
                // The page shows nothing locked: its own lock screen, or what it unlocked (`unlocked`, also with its own PIN).
                "release" -> {
                    if (data.optBoolean("unlocked", false)) AppLock.unlocked()
                    hideCover()
                    reply(ok())
                }
                "lock" -> {
                    AppLock.lockNow()
                    reply(ok())
                }
                else -> reply(answer(error = getString(R.string.app_lock_invalid)))
            }
        }
    }

    // ── Calls (Calls, CallService) ─────────────────────────────────────

    private fun call(server: String, data: JSONObject, reply: (JSONObject) -> Unit) = runOnUiThread {
        if (isFinishing || isDestroyed || origin != server || !Calls.supported(this)) return@runOnUiThread
        if (data.optString("type") == "callSetup") return@runOnUiThread callSetup(server, data.optString("fix"), reply)
        when (data.optString("action")) {
            // A call the open page heard of first; the module ignores one it knows.
            "ring", "end" -> CallMessage.fromPage(data)?.let { Calls.receive(this, server, it) }
            "place" -> {
                val group = data.has("conversationId")
                val peer = data.optString(if (group) "conversationId" else "userId").takeIf { CallMessage.ID.matches(it) } ?: return@runOnUiThread
                val name = data.optString("name").take(120).ifEmpty { getString(R.string.call_ongoing) }
                // Android cannot ask for the microphone over the lock screen, so it asks here, before the call.
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    CallService.place(this, server, peer, name, group)
                } else {
                    pendingCall = Placing(server, peer, name, group)
                    AppLock.handOff()
                    requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), REQUEST_CALL_MICROPHONE)
                }
            }
        }
    }

    /** "Calls on this phone" (Settings › Chat): what is allowed, or opens Android's question or setting for one. */
    private fun callSetup(server: String, fix: String, reply: (JSONObject) -> Unit) {
        val manager = getSystemService(NotificationManager::class.java)
        when (fix) {
            "" -> reply(JSONObject().put("ok", true).put("checks", JSONObject()
                .put("microphone", checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED)
                .put("full_screen", Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE || manager.canUseFullScreenIntent())
                .put("notifications", manager.areNotificationsEnabled() && AppNotifications.wantedOn(this, server))
                .put("background", AppNotifications.backgroundAllowed(this))))
            "microphone" -> {
                AppLock.handOff()
                requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), REQUEST_CALL_MICROPHONE)
            }
            "full_screen" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                AppLock.handOff()
                try { startActivity(Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:$packageName"))) } catch (_: Exception) { }
            }
            // Android's question, then the same turning on as Settings › Notifications.
            "notifications" -> if (manager.areNotificationsEnabled() || AppNotifications.needsPermission(this)) enableNotifications(server) { } else openNotificationSettings()
            "background" -> askBackground { }
        }
    }

    // ── Results, back, lifecycle ───────────────────────────────────────

    @Deprecated("Activity result API needs AndroidX; the framework call is enough here.")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (unlock.onActivityResult(requestCode, resultCode)) return
        if (requestCode == REQUEST_FILE) {
            // Nothing is copied for a pick whose session ended while the picker was open.
            val pick = filePick.finish() ?: return
            val clip = data?.clipData
            val picked = PickedFiles.collect(resultCode == RESULT_OK, data?.data,
                if (clip == null) emptyList() else List(clip.itemCount) { clip.getItemAt(it).uri })
            if (picked == null) {
                filePick.complete(pick, null)
                return
            }
            // WebView 133 (Android 16) reads a picker's document URI as an
            // empty file; it reads the app's own copy correctly everywhere.
            // The copy stops when the session ends or the page stops waiting
            // (reloaded, gone); copies finished after that (checked here, on
            // the thread that cancels picks) are deleted and nothing is shown.
            val session = FileActions.session
            FileActions.copyPicked(this, picked, { session.isCurrent(pick.session) && pick.wanted }) { outcome ->
                runOnUiThread {
                    val files = outcome?.copies?.map { it.uri }?.ifEmpty { null }?.toTypedArray()
                    if (outcome == null || isFinishing || isDestroyed || !filePick.complete(pick, files)) {
                        outcome?.let { FileActions.discard(it.copies) }
                        filePick.complete(pick, null)
                        return@runOnUiThread
                    }
                    if (outcome.refused.isNotEmpty()) showRefusedFiles(outcome.refused)
                }
            }
            return
        }
        if (requestCode == REQUEST_BACKGROUND) {
            backgroundAnswer?.invoke()
            backgroundAnswer = null
            return
        }
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
    }

    // The page gets only the files that were copied; the others are named here.
    private fun showRefusedFiles(refused: List<Pair<String, PickedFiles.Refusal>>) {
        val lines = refused.joinToString("\n") { (name, reason) ->
            getString(R.string.files_not_added_line, SharedFiles.safeFileName(name), getString(when (reason) {
                PickedFiles.Refusal.TOO_LARGE -> R.string.files_not_added_too_large
                PickedFiles.Refusal.NO_SPACE -> R.string.files_not_added_no_space
                PickedFiles.Refusal.UNREADABLE -> R.string.files_not_added_unreadable
            }))
        }
        AlertDialog.Builder(this)
            .setTitle(resources.getQuantityString(R.plurals.files_not_added_title, refused.size, refused.size))
            .setMessage(lines)
            .setPositiveButton(android.R.string.ok, null)
            .show()
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        if (requestCode == REQUEST_NOTIFICATIONS) {
            val reply = notificationsAnswer ?: return
            val server = notificationsServer
            notificationsAnswer = null
            notificationsServer = null
            when {
                server == null || server != origin -> reply(answer(error = getString(R.string.notifications_superseded)))
                grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED -> enableNotifications(server, reply)
                else -> {
                    // Android no longer asks: only its settings can allow them now.
                    if (!shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) openNotificationSettings()
                    reply(answer(error = getString(R.string.notifications_blocked)))
                }
            }
            return
        }
        if (requestCode == REQUEST_CONTACTS) {
            val server = contactsServer ?: return
            contactsServer = null
            if (grantResults.isNotEmpty() && grantResults.all { it == PackageManager.PERMISSION_GRANTED }) {
                showContacts(server)
            } else {
                toast(R.string.contacts_denied)
                finishContacts(null)
            }
            return
        }
        if (requestCode == REQUEST_CALL_MICROPHONE) {
            val call = pendingCall
            pendingCall = null
            if (grantResults.firstOrNull() != PackageManager.PERMISSION_GRANTED) {
                if (call != null) toast(R.string.call_microphone_needed)
            } else if (call != null && call.server == origin) {
                CallService.place(this, call.server, call.peer, call.name, call.group)
            }
            return
        }
        if (requestCode != REQUEST_MICROPHONE) return
        val request = pendingPermission ?: return
        pendingPermission = null
        if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) {
            request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
        } else {
            request.deny()
        }
    }

    // The app targets Android 15 without opting in to predictive back, so the
    // classic callback still runs on every supported version.
    // Back asks the page first, which closes its top dialog or open detail
    // and answers true (systemBack in src/lib/platform.ts). Otherwise, also
    // for a server without it or no answer in time, the previous page of this
    // server in the WebView's history; leaving the app only when there is none.
    @Deprecated("See the comment above.")
    override fun onBackPressed() {
        val web = webView
        val server = origin
        if (web == null || server == null || errorView != null || cover != null || !ServerAddress.sameOrigin(server, web.url)) return leave()
        val asked = ++backAsked
        val noAnswer = Runnable { if (asked == backAsked) { backAsked++; historyBack(web, server) } }
        backWait.postDelayed(noAnswer, BACK_ANSWER_MS)
        web.evaluateJavascript(BACK_SCRIPT) { answer ->
            // A later press, another page or server, or the wait ran out: this answer decides nothing.
            if (asked != backAsked || web !== webView) return@evaluateJavascript
            backAsked++
            backWait.removeCallbacks(noAnswer)
            if (answer != "true") historyBack(web, server)
        }
    }

    // A sign-in page is no place to go back to: what came before it was another session.
    private fun historyBack(web: WebView, server: String) {
        val history = web.copyBackForwardList()
        val previous = history.getItemAtIndex(history.currentIndex - 1)?.url
        if (previous != null && ServerAddress.sameOrigin(server, previous) && !isSignInPage(previous)) web.goBack() else leave()
    }

    private fun leave() {
        @Suppress("DEPRECATION")
        super.onBackPressed()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView?.saveState(outState)
        connectAsked?.let { outState.putString(STATE_CONNECT_ASKED, it) }
        connectChecking?.let { outState.putString(STATE_CONNECT_CHECKING, it) }
        compose?.let { outState.putString(STATE_COMPOSE, it) }
        shared?.save(outState)
    }

    // Leaving the app is when contacts were most likely edited, or the
    // person signed out: the phone's copy follows.
    override fun onStart() {
        super.onStart()
        lockCheck()
    }

    override fun onResume() {
        super.onResume()
        lockCheck()
        if (cover != null && coverReason == COVER_PAUSE) hideCover()
        AppUpdate.inFront = true
        AppUpdate.offerReady(this)
        webView?.onResume()
        // The page asks again what Android allows (src/lib/app-events.ts); the person may have changed it in Android's settings.
        webView?.evaluateJavascript("dispatchEvent(new Event('unihub:app-resumed'))", null)
        webView?.let { web -> if (isSignInPage(web.url)) origin?.let { signOutPending(web, it) } }
        // Copies for other apps expire after six hours even while the app stays open.
        FileActions.pruneLater(this)
        ContactsSync.renewSession(this)
        if (origin != null) NotificationService.startIfWanted(this)
        Widgets.refreshSoon(this)
    }

    override fun onPause() {
        super.onPause()
        // The recent-apps picture is taken about now. From Android 13 the
        // window also asks for none (applyLockWindow); before that the cover
        // is the best the app can do.
        if (AppLock.on && origin != null && cover == null) showCover(COVER_PAUSE)
        AppUpdate.inFront = false
        // Pauses the page's media, animations and plugins while it is not shown;
        // notifications come from NotificationService, not from the page.
        webView?.onPause()
        CookieManager.getInstance().flush()
        ContactsSync.requestSync(this)
        // Signed out or another person signed in: the widgets follow before the home screen shows.
        Widgets.refreshSoon(this)
    }

    override fun onStop() {
        super.onStop()
        AppLock.stopped(isChangingConfigurations)
    }

    override fun onDestroy() {
        unlock.close()
        shareReader.close()
        coverButton.removeCallbacksAndMessages(null)
        backWait.removeCallbacksAndMessages(null)
        // Its window goes with the activity; a recreated one asks again (onSaveInstanceState).
        connectQuestion?.dismiss()
        destroyWeb()
        finishContacts(null)
        notificationsAnswer?.invoke(answer(error = getString(R.string.notifications_superseded)))
        notificationsAnswer = null
        backgroundAnswer?.invoke()
        backgroundAnswer = null
        super.onDestroy()
    }

    companion object {
        const val ACTION_SHOW_CONTACTS = "io.github.mrksrus.unihub.SHOW_CONTACTS"
        const val ACTION_OPEN_NOTIFICATION = "io.github.mrksrus.unihub.OPEN_NOTIFICATION"
        const val EXTRA_ORIGIN = "origin"
        const val EXTRA_PATH = "path"
        /** The tapped notification's tag (AppNotifications.remove). */
        const val EXTRA_TAG = "tag"
        private const val REQUEST_FILE = 1
        private const val REQUEST_MICROPHONE = 2
        private const val REQUEST_CONTACTS = 3
        private const val REQUEST_NOTIFICATIONS = 4
        private const val REQUEST_BACKGROUND = 5
        private const val REQUEST_CALL_MICROPHONE = 6
        private const val CONTACTS_CHECK_INTERVAL_MS = 15_000L
        private const val SHARE_JOIN_MS = 10_000L
        private const val STATE_CONNECT_ASKED = "connectAsked"
        private const val STATE_CONNECT_CHECKING = "connectChecking"
        private const val STATE_COMPOSE = "compose"
        // What the page may ask of WebBridge, announced in the user agent:
        // 1 up to 0.24 (files from the page, downloads, theme, notifications),
        // 2 from 0.25 (fileAction: open with, save, share with a download ticket),
        // 3 from 0.29 (appLock: the app lock with the phone's own unlock),
        // 4: saveFileStart's target, Open with and Share of a file the page made,
        // 5: calls (call, callSetup; the call screen's own messages in CallActivity),
        // 6: a group chat's call placed (call place and the screen's start with conversationId),
        // 7: what other apps shared (shared: list, read).
        const val BRIDGE_LEVEL = 7
        private const val COVER_LOCK = 1
        /** Debug builds only: the cover going up and down and the page's first visible content, in order (tools/e2e/android/app-lock-bridge.test.mjs). */
        private const val LOCK_LOG = "UniHubLock"
        private const val COVER_PAUSE = 2
        // The cover's own Unlock button, for a page that does not take over (it failed to load).
        private const val COVER_BUTTON_DELAY_MS = 3_000L
        private const val BACK_ANSWER_MS = 1_000L
        private const val CERTIFICATE_CHECK_MS = 1_000L
        private const val BACK_SCRIPT = "(function(){var back=window.UniHubBack;return typeof back==='function'?back()===true:null})()"
    }
}
