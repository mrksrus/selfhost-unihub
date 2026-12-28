import Foundation
import WebKit
import WidgetKit

/// The app's side of the widgets. It asks GET /api/widgets with the page's session and writes the snapshot the
/// extension reads; the extension holds no cookie and makes no request. Asked when the app opens, when it is
/// left and after a tick, never in the background; emptied whenever the session ends.
@MainActor
enum WidgetData {
    private static var ticking: Set<String> = []
    // Two requests may overlap: an older one's answer never replaces a newer one's.
    private static var asked = 0
    private static var shownAnswer = 0

    /// `failedTick`: the task whose tick got no yes from the server.
    static func refresh(_ server: ContactsServer, store: WidgetStore = .shared, failedTick: String? = nil) async {
        guard store.folder != nil else { return }
        asked += 1
        let mine = asked
        let zone = TimeZone.current.identifier.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "UTC"
        if let answer = try? await server.request("GET", "/api/widgets?tz=\(zone)", body: nil, type: "application/json"),
           var snapshot = WidgetSnapshot(status: answer.status, body: answer.body) {
            guard mine > shownAnswer else { return }
            shownAnswer = mine
            // Off the list by now: it was done, only the answer to the tick was lost.
            snapshot.tickFailed = snapshot.tasks.contains { $0.id == failedTick }
            store.write(snapshot)
        } else if failedTick != nil, var shown = store.read() {
            // No new answer (no connection, a server error): what is shown stays and says that the tick failed.
            shown.tickFailed = true
            store.write(shown)
        }
        WidgetCenter.shared.reloadAllTimelines()
    }

    /// The session ended (sign-out, a 401, another server or person): the widgets show nothing of it.
    static func clear(store: WidgetStore = .shared) {
        guard store.folder != nil else { return }
        store.remove()
        WidgetCenter.shared.reloadAllTimelines()
    }

    /// A server that does not announce `ios` gives the widgets no data; they say what they need.
    static func browserMode(store: WidgetStore = .shared) {
        guard store.folder != nil else { return }
        store.write(WidgetSnapshot(state: .browser, generatedAt: Date()))
        WidgetCenter.shared.reloadAllTimelines()
    }

    /// The widget's tick: one request for the session the snapshot belongs to, never repeated, and only for a
    /// task the snapshot offers a tick for. Whatever comes of it, the widgets are asked for again.
    static func tick(_ id: String, server: ContactsServer?, store: WidgetStore = .shared) async {
        guard let server, ticking.insert(id).inserted else { return }
        defer { ticking.remove(id) }
        guard let snapshot = store.read(), snapshot.state == .ready, snapshot.tasks.contains(where: { $0.id == id && $0.canTick }),
              let name = id.addingPercentEncoding(withAllowedCharacters: .alphanumerics.union(CharacterSet(charactersIn: "-._~"))) else { return }
        let answer: AppSession.Answer?
        do {
            answer = try await server.request("PUT", "/api/calendar/events/\(name)/todo-status",
                                              body: Data(#"{"todo_status":"done"}"#.utf8), type: "application/json")
        } catch AppSession.Failure.stale {
            // The session ended meanwhile (sign-out, another server): its widgets are gone and stay gone.
            return
        } catch {
            answer = nil
        }
        let done = answer?.status == 200
        if done, var shown = store.read() {
            // Off the list at once: a second tap finds nothing to send, even if the new answer does not come.
            shown.tasks.removeAll { $0.id == id }
            shown.openTasks = max(0, shown.openTasks - 1)
            store.write(shown)
        }
        await refresh(server, store: store, failedTick: done ? nil : id)
    }

    static func tick(_ id: String) async {
        await tick(id, server: session())
    }

    private static func session() -> AppSession? {
        if let open = AppController.current?.session { return open }
        // iOS started the app for the tick, without a window: the stored server and the web view's cookies.
        guard let server = Storage.server, Storage.appMode else { return nil }
        SessionScope.app.onEnd { clear() }
        return AppSession(server: server, scope: .app, cookieStore: WKWebsiteDataStore.default().httpCookieStore)
    }
}
