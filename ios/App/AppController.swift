import SwiftUI
import UIKit
import WebKit

/// Shows the connect screen or the server's pages, and owns the session scope of the server in use.
final class AppController: UIViewController {
    private var content: UIViewController?
    private var connectModel: ConnectModel?
    private var linkQuestion: UIAlertController?
    private let scope = SessionScope.app
    /// The native requests of later parts (contacts, widgets) go through it.
    private(set) var session: AppSession?
    /// Contacts on this iPhone, in app mode only; synced when the app opens and when it is left.
    private var contacts: ContactsSync?
    // The first page after a start syncs them, once the page has its session.
    private var contactsDue = false
    // And asks for the widgets' snapshot.
    private var widgetsDue = false
    /// The controller of the app's window; nil when iOS started the app without one.
    private(set) static weak var current: AppController?
    private var leaving = UIBackgroundTaskIdentifier.invalid

    override var childForStatusBarStyle: UIViewController? { content }

    override func viewDidLoad() {
        super.viewDidLoad()
        // UniHub's default page colour, as on the launch screen, until a page has drawn itself.
        view.backgroundColor = .black
        Self.current = self
        // Copies of files, shown notifications and the widgets' snapshot belong to the session.
        scope.onEveryEnd { [weak self] in
            (self?.content as? WebViewController)?.files.closeSheet()
            FileCopies.removeAll()
            LocalNotifications.shared.sessionEnded()
            WidgetData.clear()
            // There signing in would not bring them either.
            if Storage.server != nil && !Storage.appMode { WidgetData.browserMode() }
        }
        LocalNotifications.shared.onTap = { [weak self] server, url in
            guard let web = self?.content as? WebViewController, web.server == server else { return false }
            web.open(url)
            return true
        }
        removeContactsWhenSessionEnds()
        ContactsSync.removeLeftBehind()
        if Storage.takeChangeServer(), let current = Storage.server {
            changeServer(from: current)
        } else if let saved = Storage.server {
            showWeb(saved, appMode: Storage.appMode)
            refreshMode(saved)
        } else {
            showConnect()
        }
    }

    /// "Change server at next start" may have been set in the iPhone's Settings meanwhile.
    func returnedToForeground() {
        FileCopies.prune()
        if Storage.takeChangeServer(), let current = Storage.server {
            changeServer(from: current)
        } else {
            (content as? WebViewController)?.cameBack()
            if let contacts { Task { await contacts.sync() } }
            // After a start the first page asks for them.
            if let session, Storage.appMode, !widgetsDue { Task { await WidgetData.refresh(session) } }
        }
    }

    /// The app leaves the screen: the widgets' snapshot and one sync, given the few seconds iOS allows to finish them.
    func left() {
        guard let session, let contacts, leaving == .invalid else { return }
        leaving = UIApplication.shared.beginBackgroundTask(withName: "contacts") { [weak self] in
            MainActor.assumeIsolated { self?.endLeaving() }
        }
        Task {
            await WidgetData.refresh(session)
            await contacts.sync()
            endLeaving()
        }
    }

    private func endLeaving() {
        guard leaving != .invalid else { return }
        UIApplication.shared.endBackgroundTask(leaving)
        leaving = .invalid
    }

    /// Every end of a session (sign-out, a 401, another server or person) takes UniHub's cards off the phone.
    private func removeContactsWhenSessionEnds() {
        scope.onEnd { [weak self] in
            ContactsSync.sessionEnded()
            self?.removeContactsWhenSessionEnds()
        }
    }

    func resignedActive() { (content as? WebViewController)?.resignedActive() }
    func enteredBackground() { (content as? WebViewController)?.enteredBackground() }
    func becameActive() { (content as? WebViewController)?.becameActive() }

    // MARK: Connect links

    /// A link never switches server by itself: the first server is confirmed, a switch only fills in the connect screen.
    func open(_ url: URL) {
        // A tap in a widget: its page of the server in use, behind the cover while the lock is due.
        if let page = WidgetLink.path(url) {
            if let web = content as? WebViewController, web.server == Storage.server, let target = URL(string: web.server + page) { web.open(target) }
            return
        }
        guard let requested = ConnectLink.server(url), requested != Storage.server else { return }
        if let current = Storage.server {
            showConnect(prefill: requested, current: current)
            return
        }
        linkQuestion?.dismiss(animated: false)
        let question = UIAlertController(title: String(localized: "Connect to \(ServerAddress.host(requested))?"),
                                         message: String(localized: "A link asks UniHub to open this server. Connect only if you trust it."),
                                         preferredStyle: .alert)
        question.addAction(UIAlertAction(title: String(localized: "Cancel"), style: .cancel))
        question.addAction(UIAlertAction(title: String(localized: "Connect"), style: .default) { [weak self] _ in
            self?.showConnect(prefill: requested)
            self?.connectModel?.submit()
        })
        linkQuestion = question
        top().present(question, animated: true)
    }

    // MARK: Screens

    private func showConnect(prefill: String? = nil, current: String? = nil) {
        // Time on this screen is not measured, so every way back to a page asks again.
        AppLock.shared.lockNow()
        let address = prefill.map { $0.hasPrefix("https://") ? String($0.dropFirst("https://".count)) : $0 } ?? ""
        let model = ConnectModel(address: address, current: current)
        model.onConnect = { [weak self, weak model] origin, result in
            guard let self, let model, self.connectModel === model else { return }
            self.connect(origin, appMode: result == .app)
        }
        model.onStay = { [weak self] server in self?.showWeb(server, appMode: Storage.appMode) }
        #if DEVICE_CHECK
        model.onDeviceCheck = { [weak self] in self?.showDeviceCheck() }
        #endif
        show(ShellHost(rootView: ConnectView(model: model)))
        connectModel = model
    }

    private func connect(_ origin: String, appMode: Bool) {
        Task {
            // Another server: the session ends, and the previous server's sign-in and data go.
            if Storage.server != origin { scope.end() }
            if let previous = Storage.dataOf, previous != origin { await Storage.clearWebData() }
            Storage.server = origin
            Storage.appMode = appMode
            Storage.dataOf = origin
            showWeb(origin, appMode: appMode)
            if !appMode { showBrowserNotice() }
        }
    }

    private func changeServer(from current: String) {
        Storage.forgetServer()
        scope.end()
        showConnect(prefill: current)
    }

    private func showWeb(_ server: String, appMode: Bool) {
        let web = WebViewController(server: server, appMode: appMode, scope: scope)
        let session = AppSession(server: server, scope: scope, cookieStore: WKWebsiteDataStore.default().httpCookieStore)
        web.onChangeServer = { [weak self] in self?.changeServer(from: server) }
        web.onPageShown = { [weak self] url in
            session.pageShown(url)
            guard let self else { return }
            // Signed out, here or elsewhere: what belonged to the session goes.
            if ServerAddress.isSignInPage(url) {
                self.scope.end()
                return
            }
            if self.contactsDue, let contacts = self.contacts {
                self.contactsDue = false
                Task { await contacts.sync() }
            }
            if self.widgetsDue {
                self.widgetsDue = false
                Task { await WidgetData.refresh(session) }
            }
        }
        web.onSignOutPending = { [weak self] in
            Task {
                await session.signedOut()
                // What began with the session since the sign-in page showed goes too.
                self?.scope.end()
            }
        }
        show(web)
        self.session = session
        contacts = appMode ? ContactsSync(origin: server, server: session, scope: scope) : nil
        web.contacts = contacts
        contactsDue = true
        widgetsDue = appMode
        if !appMode { WidgetData.browserMode() }
    }

    #if DEVICE_CHECK
    private func showDeviceCheck() {
        let web = WebViewController(server: DeviceCheck.origin, appMode: true, scope: scope)
        web.onChangeServer = { [weak self] in self?.showConnect() }
        show(web)
    }
    #endif

    // A server updated since the last start may announce `ios` now, or no longer: its page opens again in that mode.
    private func refreshMode(_ server: String) {
        Task {
            let result = await Handshake.check(server)
            guard result == .app || result == .browser, Storage.server == server, (result == .app) != Storage.appMode else { return }
            Storage.appMode = result == .app
            if let web = content as? WebViewController, web.server == server { showWeb(server, appMode: Storage.appMode) }
        }
    }

    private func showBrowserNotice() {
        let notice = UIAlertController(title: String(localized: "This server is older than 0.44"),
                                       message: String(localized: "UniHub works here as in a browser. Signing in, every page and calls in the page work. The app's own features, such as contacts on this iPhone and widgets, need UniHub 0.44 or later on the server. The iPhone's Settings show this again under Apps, UniHub."),
                                       preferredStyle: .alert)
        notice.addAction(UIAlertAction(title: String(localized: "OK"), style: .default))
        top().present(notice, animated: true)
    }

    private func show(_ controller: UIViewController) {
        if let old = content {
            (old as? WebViewController)?.close()
            old.willMove(toParent: nil)
            old.view.removeFromSuperview()
            old.removeFromParent()
        }
        // A panel of the page that is going away goes with it.
        if let presented = presentedViewController, presented !== linkQuestion { presented.dismiss(animated: false) }
        connectModel = nil
        session = nil
        contacts = nil
        addChild(controller)
        controller.view.frame = view.bounds
        controller.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(controller.view)
        controller.didMove(toParent: self)
        content = controller
        setNeedsStatusBarAppearanceUpdate()
    }

    private func top() -> UIViewController {
        var top: UIViewController = self
        while let presented = top.presentedViewController { top = presented }
        return top
    }
}
