import Foundation
import UserNotifications

/// Notifications while UniHub is open: the page sends `notify`, the app shows it as a local notification, also
/// in the foreground. No push and no entitlement. A tap opens its address on the server's own origin through the
/// lock; one of an ended session opens nothing. `notifications` answers with Android's state, `delivery: open`.
@MainActor
final class LocalNotifications: NSObject, UNUserNotificationCenterDelegate {
    static let shared = LocalNotifications()
    private let center = UNUserNotificationCenter.current()
    private var tapped: (server: String, url: URL)?

    /// Opens a tapped address in the server's page; false while that page is not shown.
    var onTap: ((String, URL) -> Bool)? {
        didSet { deliverTap() }
    }

    private static let defaults = UserDefaults.standard

    /// The server whose page turned notifications on, until it turns them off or its session ends.
    private static var enabledFor: String? {
        get { defaults.string(forKey: "notifyServer") }
        set { defaults.set(newValue, forKey: "notifyServer") }
    }

    /// The session shown notifications belong to: a new one at every session end, kept across starts.
    static var mark: String {
        if let mark = defaults.string(forKey: "notifyMark") { return mark }
        let mark = UUID().uuidString
        defaults.set(mark, forKey: "notifyMark")
        return mark
    }

    func answer(_ action: String, server: String) async -> [String: Any] {
        switch action {
        case "enable":
            // A session that ended during iOS's question turns nothing on.
            let mark = Self.mark
            if (try? await center.requestAuthorization(options: [.alert, .sound, .badge])) == true, mark == Self.mark { Self.enabledFor = server }
        case "disable":
            if Self.enabledFor == server { Self.enabledFor = nil }
            center.removeAllDeliveredNotifications()
        case "status":
            break
        default:
            return ["ok": false, "error": String(localized: "UniHub cannot do this on an iPhone.")]
        }
        return ["ok": true, "state": await state(server)]
    }

    private func state(_ server: String) async -> [String: Any] {
        let permission = switch await center.notificationSettings().authorizationStatus {
        case .authorized, .provisional, .ephemeral: "granted"
        case .denied: "denied"
        default: "default"
        }
        let enabled = Self.enabledFor == server && permission == "granted"
        return ["enabled": enabled, "endpoint": NSNull(), "permission": permission, "background": "allowed", "connected": enabled, "delivery": "open"]
    }

    /// `notify { title, body, url, thread }`; false when it is not shown.
    func show(_ message: Bridge.Message, server: String) async -> Bool {
        guard Self.enabledFor == server, let url = URL(string: message.string("url")), ServerAddress.sameOrigin(server, url) else { return false }
        let content = UNMutableNotificationContent()
        content.title = String(message.string("title").prefix(200))
        content.body = String(message.string("body").prefix(1000))
        content.threadIdentifier = String(message.string("thread").prefix(64))
        content.sound = .default
        content.userInfo = ["server": server, "mark": Self.mark, "url": url.absoluteString]
        return (try? await center.add(UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil))) != nil
    }

    /// Signed out, another person or server: what was shown goes, and a tap of it could open nothing anyway.
    func sessionEnded() {
        Self.defaults.set(UUID().uuidString, forKey: "notifyMark")
        Self.enabledFor = nil
        tapped = nil
        center.removeAllDeliveredNotifications()
        center.removeAllPendingNotificationRequests()
    }

    /// The address a tap may open: only of the session that showed it, on that server's own origin.
    static func route(server: String?, mark: String?, url: String?, currentMark: String) -> (server: String, url: URL)? {
        guard let server, mark == currentMark, let url = url.flatMap(URL.init(string:)), ServerAddress.sameOrigin(server, url) else { return nil }
        return (server, url)
    }

    private func deliverTap() {
        guard let tap = tapped, let onTap, onTap(tap.server, tap.url) else { return }
        tapped = nil
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .list, .sound]
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                            withCompletionHandler completionHandler: @escaping () -> Void) {
        let info = response.notification.request.content.userInfo
        let server = info["server"] as? String, mark = info["mark"] as? String, url = info["url"] as? String
        // Not the async form: it answers on a thread of its own, and iOS ends an app that does so while it is coming to the front.
        DispatchQueue.main.async {
            self.tapped = Self.route(server: server, mark: mark, url: url, currentMark: Self.mark)
            self.deliverTap()
            completionHandler()
        }
    }
}
