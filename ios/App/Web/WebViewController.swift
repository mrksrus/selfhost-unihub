import SwiftUI
import UIKit
import WebKit

/// The server's pages. Other sites open outside the app; the bridge, the lock and the secure layer exist only in app mode.
final class WebViewController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    let server: String
    private let appMode: Bool
    private let scope: SessionScope
    var onChangeServer: () -> Void = {}
    /// Answers the page's `contacts` messages; nil outside app mode.
    var contacts: ContactsSync?
    /// Every address the page shows, also those it reaches without loading (signing out, signing in).
    var onPageShown: (URL?) -> Void = { _ in }
    /// The page shows its sign-in page after a sign-out the server has not heard of yet.
    var onSignOutPending: () -> Void = {}
    /// The origin of the page that committed last in the main frame.
    private(set) var committedOrigin: String?
    private var webView: WKWebView!
    private var urlObservation: NSKeyValueObservation?
    private var errorHost: UIViewController?
    private var errorView: UIView? { errorHost?.view }
    private var statusBarStyle: UIStatusBarStyle = .default
    // UniHub's default is dark; in app mode the page says what it really is.
    private var dark = true
    private var pageColor = UIColor.black
    // Each back swipe gets a number; the page's answer to an earlier one decides nothing.
    private var backAsked = 0
    private(set) lazy var files = Files(server: server, scope: scope, controller: self)
    private let lock = AppLock.shared
    private let secureHost = SecureHost()
    private var cover: LockCover?
    private var coverWindow: UIWindow?
    private var coverReasons: Set<CoverReason> = []
    private var inChat = false

    private enum CoverReason {
        /// The lock is due: until the page shows its lock screen, or an unlock.
        case lock
        /// The app is not active: the app switcher's picture.
        case pause
        /// The screen is recorded or mirrored while screenshots are forbidden.
        case capture
    }

    private static let backScript = "(function(){var back=window.UniHubBack;return typeof back==='function'?back()===true:null})()"

    init(server: String, appMode: Bool, scope: SessionScope) {
        self.server = server
        self.appMode = appMode
        self.scope = scope
        super.init(nibName: nil, bundle: nil)
        // A page without the bridge never says its theme: there the status bar follows the iPhone's.
        if appMode { statusBarStyle = .lightContent }
    }

    required init?(coder: NSCoder) { nil }

    override var preferredStatusBarStyle: UIStatusBarStyle { statusBarStyle }

    override func loadView() {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default()
        // Calls run in the page: inline video, and a ring that plays without a tap.
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        // The default name keeps pages' mobile detection; never an Android token.
        configuration.applicationNameForUserAgent = "Mobile/15E148 " + Bridge.userAgent
        #if DEVICE_CHECK
        if server == DeviceCheck.origin { configuration.setURLSchemeHandler(DeviceCheck.Pages(), forURLScheme: DeviceCheck.scheme) }
        #endif
        if appMode {
            let handler = BridgeHandler(scope: scope)
            handler.controller = self
            configuration.userContentController.addScriptMessageHandler(handler, contentWorld: .page, name: Bridge.handlerName)
            configuration.userContentController.addUserScript(WKUserScript(source: Bridge.script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        let web = WKWebView(frame: .zero, configuration: configuration)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsLinkPreview = false
        // The launch screen's colour until the page has drawn itself, not a white flash.
        web.isOpaque = false
        web.backgroundColor = pageColor
        web.underPageBackgroundColor = pageColor
        #if DEBUG
        web.isInspectable = true
        #endif
        let edge = UIScreenEdgePanGestureRecognizer(target: self, action: #selector(edgeSwipe(_:)))
        edge.edges = .left
        web.addGestureRecognizer(edge)
        urlObservation = web.observe(\.url, options: [.new]) { [weak self] web, _ in
            MainActor.assumeIsolated { self?.pageShown(web.url) }
        }
        webView = web
        let container = UIView()
        container.backgroundColor = pageColor
        var host = container
        if appMode {
            secureHost.frame = container.bounds
            secureHost.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            container.addSubview(secureHost)
            host = secureHost.content
        }
        web.frame = host.bounds
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        host.addSubview(web)
        view = container
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        if appMode {
            lock.attach(server)
            // A cold start or another server with the lock on: the page loads behind the cover.
            if lock.clock.locked { addCover(.lock) }
            applySecure()
            _ = registerForTraitChanges([UITraitSceneCaptureState.self]) { (controller: WebViewController, _: UITraitCollection) in
                controller.applySecure()
            }
        } else {
            AppLock.forget(server)
        }
        load(nil)
    }

    /// Opens an address of the server, such as a tapped notification's; behind the cover while the lock is due.
    /// A signed-in page that is ready goes there through its router, so a running call and unsaved text stay;
    /// a cold start, a page still loading or one that does not answer true loads the address.
    func open(_ url: URL) {
        guard ServerAddress.sameOrigin(server, url) else { return }
        guard appMode, errorView == nil, !webView.isLoading, committedOrigin == server, ServerAddress.sameOrigin(server, webView.url) else {
            hideError()
            load(url)
            return
        }
        webView.callAsyncJavaScript(Bridge.openScript, arguments: ["path": Bridge.pagePath(url)], in: nil, in: .page) { [weak self] result in
            if case .success(let answer) = result, answer as? Bool == true { return }
            self?.load(url)
        }
    }

    private func load(_ url: URL?) {
        guard let start = url ?? URL(string: server + "/") else { return }
        webView.load(URLRequest(url: start))
    }

    /// The web view is going away: the page gets no more answers.
    func close() {
        files.close()
        // A file still loading keeps this controller alive: its cover must not stay over the next screen.
        removeCover(.lock, .pause, .capture)
        urlObservation?.invalidate()
        webView.stopLoading()
        webView.configuration.userContentController.removeAllScriptMessageHandlers()
    }

    func applyTheme(dark: Bool, background: UIColor) {
        webView.backgroundColor = background
        webView.underPageBackgroundColor = background
        view.backgroundColor = background
        self.dark = dark
        pageColor = background
        statusBarStyle = dark ? .lightContent : .darkContent
        setNeedsStatusBarAppearanceUpdate()
    }

    private func pageShown(_ url: URL?) {
        if appMode {
            let path = url?.path.lowercased() ?? ""
            let chat = ServerAddress.sameOrigin(server, url) && (path == "/chat" || path.hasPrefix("/chat/"))
            if chat != inChat {
                inChat = chat
                applySecure()
            }
            // The sign-in page shows nothing of the account.
            if ServerAddress.isSignInPage(url) {
                removeCover(.lock, .pause)
                webView.evaluateJavaScript("localStorage.getItem('unihub:sign-out-pending') !== null") { [weak self] pending, _ in
                    if pending as? Bool == true { self?.onSignOutPending() }
                }
            }
        }
        onPageShown(url)
    }

    private func own(_ frame: WKFrameInfo) -> Bool {
        let origin = frame.securityOrigin
        return frame.isMainFrame && ServerAddress.origin(scheme: origin.protocol, host: origin.host, port: origin.port) == server
    }

    // MARK: Navigation

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = action.request.url else { return .cancel }
        if action.shouldPerformDownload { return .download }
        // Frames (a displayed email, an embedded map) stay; the main frame never leaves the server.
        if action.targetFrame?.isMainFrame == false { return .allow }
        // A provider sign-in must start and end in one browser: its flow cookie is set on this first request.
        if ServerAddress.sameOrigin(server, url) && ServerAddress.isProviderSignInStart(url) {
            External.open(url)
            return .cancel
        }
        if ServerAddress.sameOrigin(server, url) { return .allow }
        if url.scheme == "about" { return .allow }
        External.open(url)
        return .cancel
    }

    // An attachment the server sends, or a type the web view cannot show, is a download to the file sheet.
    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse) async -> WKNavigationResponsePolicy {
        let http = response.response as? HTTPURLResponse
        // A proxy's own page while the server restarts has no colours and no way back: the error screen has "Try again".
        if response.isForMainFrame, let http, [502, 503, 504].contains(http.statusCode) {
            showError(retry: http.url)
            return .cancel
        }
        let disposition = http?.value(forHTTPHeaderField: "Content-Disposition") ?? ""
        return disposition.lowercased().hasPrefix("attachment") || !response.canShowMIMEType ? .download : .allow
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = files
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = files
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        committedOrigin = ServerAddress.origin(of: webView.url)
        hideError()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        failed(error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        failed(error)
    }

    private func failed(_ error: Error) {
        let error = error as NSError
        // A cancelled load or one the app stopped itself (a link opened outside) is no failure.
        if error.domain == NSURLErrorDomain && error.code == NSURLErrorCancelled { return }
        if error.domain == "WebKitErrorDomain" && error.code == 102 { return }
        showError(retry: error.userInfo[NSURLErrorFailingURLErrorKey] as? URL)
    }

    // A page process the system ended would leave a white page.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }

    // MARK: Panels, new windows, permissions

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction,
                 windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url {
            if ServerAddress.sameOrigin(server, url) { webView.load(action.request) } else { External.open(url) }
        }
        return nil
    }

    // The server's own page only: microphone and camera for its calls and recordings.
    func webView(_ webView: WKWebView, decideMediaCapturePermissionsFor origin: WKSecurityOrigin, initiatedBy frame: WKFrameInfo,
                 type: WKMediaCaptureType) async -> WKPermissionDecision {
        own(frame) && ServerAddress.origin(scheme: origin.protocol, host: origin.host, port: origin.port) == server ? .grant : .deny
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo) async {
        guard own(frame) else { return }
        await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
            let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: String(localized: "OK"), style: .default) { _ in done.resume() })
            if !show(alert) { done.resume() }
        }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo) async -> Bool {
        guard own(frame) else { return false }
        return await withCheckedContinuation { (done: CheckedContinuation<Bool, Never>) in
            let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: String(localized: "Cancel"), style: .cancel) { _ in done.resume(returning: false) })
            alert.addAction(UIAlertAction(title: String(localized: "OK"), style: .default) { _ in done.resume(returning: true) })
            if !show(alert) { done.resume(returning: false) }
        }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?,
                 initiatedByFrame frame: WKFrameInfo) async -> String? {
        guard own(frame) else { return nil }
        return await withCheckedContinuation { (done: CheckedContinuation<String?, Never>) in
            let alert = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
            alert.addTextField { $0.text = defaultText }
            alert.addAction(UIAlertAction(title: String(localized: "Cancel"), style: .cancel) { _ in done.resume(returning: nil) })
            alert.addAction(UIAlertAction(title: String(localized: "OK"), style: .default) { [weak alert] _ in
                done.resume(returning: alert?.textFields?.first?.text ?? "")
            })
            if !show(alert) { done.resume(returning: nil) }
        }
    }

    /// Shows a panel unless another is up; false when it was not shown.
    private func show(_ alert: UIAlertController) -> Bool {
        guard view.window != nil, presentedViewController == nil else { return false }
        present(alert, animated: true)
        return true
    }

    // MARK: Back

    // A swipe from the left edge asks the page first (an open dialog closes), then goes back in
    // the server's history, never to a sign-in page: what came before it was another session.
    @objc private func edgeSwipe(_ gesture: UIScreenEdgePanGestureRecognizer) {
        guard gesture.state == .ended, gesture.translation(in: view).x > 60, errorView == nil, ServerAddress.sameOrigin(server, webView.url) else { return }
        backAsked += 1
        let asked = backAsked
        webView.evaluateJavaScript(Self.backScript) { [weak self] answer, _ in
            guard let self, asked == self.backAsked else { return }
            if (answer as? Bool) != true, let previous = self.webView.backForwardList.backItem?.url,
               ServerAddress.sameOrigin(self.server, previous), !ServerAddress.isSignInPage(previous) {
                self.webView.goBack()
            }
        }
    }

    // MARK: App lock and screenshots

    /// The page's `appLock` message: method, authenticate, configure, state, release, lock.
    func appLock(_ message: Bridge.Message) async -> [String: Any] {
        switch message.string("action") {
        case "method":
            return AppLock.method()
        case "authenticate":
            let reason = String(message.string("reason").trimmingCharacters(in: .whitespacesAndNewlines).prefix(200))
            let result = await lock.authenticate(reason: reason.isEmpty ? nil : reason)
            if result == "ok" {
                lock.unlocked()
                removeCover(.lock, .pause)
            }
            return ["ok": true, "result": result]
        case "configure":
            guard lock.configure(message.fields) else { break }
            if !lock.clock.config.on { removeCover(.lock, .pause) }
            applySecure()
            return ["ok": true, "capabilities": AppLock.capabilities]
        case "state":
            return lock.state(covered: cover != nil)
        case "release":
            // The page shows its lock screen, or what it unlocked (`unlocked`, also with its own PIN).
            // The app switcher's cover stays until the app is active: the page hears it is visible before that.
            if message.fields["unlocked"] as? Bool == true { lock.unlocked() }
            removeCover(.lock)
            return ["ok": true]
        case "lock":
            lock.lockNow()
            if lock.clock.locked { files.closeSheet() }
            return ["ok": true]
        default:
            break
        }
        return ["ok": false, "error": String(localized: "UniHub could not use this lock setting.")]
    }

    /// Before the app switcher takes its picture, and while the Face ID sheet is up.
    func resignedActive() {
        if appMode && (lock.clock.config.on || secureHost.secure) && !ServerAddress.isSignInPage(webView.url) { addCover(.pause) }
    }

    func enteredBackground() {
        if appMode { lock.left() }
    }

    /// Coming back, before the page hears it is visible: a return that was due locks, and the page hears it behind the cover.
    func cameBack() {
        guard appMode, lock.returned(), !ServerAddress.isSignInPage(webView.url) else { return }
        addCover(.lock)
        tellPage(["type": "appLock", "event": "locked"])
    }

    func becameActive() {
        guard appMode else { return }
        cameBack()
        removeCover(.pause)
        applySecure()
    }

    /// A file may show: never while the cover hides the page or the whole app is locked. With only some areas
    /// locked, a file of another area opens; one asked for before the lock fell due is refused by `Files`.
    var filesAllowed: Bool {
        !appMode || !lock.clock.locked || !(coverReasons.contains(.lock) || lock.clock.config.scope == ["app"])
    }

    // When the policy forbids screenshots, and always in Chat: a screenshot shows a black page, a recording the cover.
    private func applySecure() {
        guard appMode else { return }
        secureHost.secure = lock.blockScreenshots || inChat
        if secureHost.secure && traitCollection.sceneCaptureState == .active { addCover(.capture) } else { removeCover(.capture) }
    }

    // A window of its own above the app's: the file sheets are presented over this controller's view.
    private func addCover(_ reason: CoverReason) {
        coverReasons.insert(reason)
        // An open file must not come back when the page lifts the cover.
        if reason == .lock { files.closeSheet() }
        if cover == nil, let scene = view.window?.windowScene ?? (UIApplication.shared.connectedScenes.first as? UIWindowScene) {
            let cover = LockCover(background: pageColor, dark: dark) { [weak self] in self?.unlockFromCover() }
            let holder = UIViewController()
            holder.view = cover
            let window = UIWindow(windowScene: scene)
            window.windowLevel = .alert + 1
            window.rootViewController = holder
            window.isHidden = false
            self.cover = cover
            coverWindow = window
        }
        updateCover()
    }

    private func removeCover(_ reasons: CoverReason...) {
        coverReasons.subtract(reasons)
        if coverReasons.isEmpty {
            coverWindow?.isHidden = true
            coverWindow = nil
            cover = nil
        }
        updateCover()
    }

    private func updateCover() {
        cover?.canUnlock = coverReasons.contains(.lock)
        cover?.capturing = coverReasons.contains(.capture)
        // VoiceOver reads every window: the page under the cover stays silent.
        view.accessibilityElementsHidden = cover != nil
    }

    private func unlockFromCover() {
        Task {
            guard await lock.authenticate(reason: nil) == "ok" else { return }
            lock.unlocked()
            removeCover(.lock, .pause)
            tellPage(["type": "appLock", "event": "unlocked"])
        }
    }

    /// News for the page without a question: only to the server's own committed page, in app mode.
    private func tellPage(_ fields: [String: Any]) {
        guard appMode, committedOrigin == server, let data = try? JSONSerialization.data(withJSONObject: fields) else { return }
        webView.callAsyncJavaScript("if (typeof window.\(Bridge.eventFunction) === 'function') window.\(Bridge.eventFunction)(data)",
                                    arguments: ["data": String(decoding: data, as: UTF8.self)], in: nil, in: .page)
    }

    // MARK: Error

    private func showError(retry: URL?) {
        guard errorView == nil else { return }
        let screen = ErrorView(host: ServerAddress.host(server), background: Color(uiColor: pageColor),
                               again: { [weak self] in
                                   self?.hideError()
                                   self?.load(retry)
                               },
                               change: { [weak self] in self?.onChangeServer() })
        let host = UIHostingController(rootView: screen)
        host.overrideUserInterfaceStyle = dark ? .dark : .light
        addChild(host)
        host.view.frame = view.bounds
        host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(host.view)
        host.didMove(toParent: self)
        errorHost = host
    }

    private func hideError() {
        errorHost?.willMove(toParent: nil)
        errorHost?.view.removeFromSuperview()
        errorHost?.removeFromParent()
        errorHost = nil
    }
}
