import LocalAuthentication
import UIKit

/// The app lock. The page decides what is locked and draws the lock screen (`appLock` messages, the shape of
/// Android's); the app keeps time while the page cannot, covers the page and asks the phone (Face ID, then its
/// passcode). One for the process, so a new web view of the same server keeps its state; the page's settings are
/// kept per server, so a cold start covers the page before it loads.
@MainActor
final class AppLock {
    static let shared = AppLock()

    struct Settings {
        let config: LockClock.Config
        /// The policy forbids screenshots: the page sits in the secure layer, also with the lock off.
        let blockScreenshots: Bool
    }

    private(set) var clock = LockClock(.off)
    private(set) var blockScreenshots = false
    private var server: String?
    private var prompt: LAContext?
    // Each question gets a number; only the last one, asked since the app last locked, may unlock.
    private var asked = 0
    /// iOS's question; a test's stand-in.
    var evaluate: @MainActor (LAContext, String) async throws -> Bool = { try await $0.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: $1) }

    static let areas: Set<String> = ["app", "mail", "contacts", "calendar", "recordings", "chat"]
    static let maxRelockMs: Int64 = 24 * 60 * 60_000
    /// iOS tells only a running app that the phone locked, and a hidden app is suspended within seconds.
    static var capabilities: [String: Any] { ["secureWindow": SecureHost.available, "hideRecents": true, "deviceLockSignal": false, "calls": false] }

    private static func key(_ server: String) -> String { "lock:" + server }

    /// Uses `server`'s settings; another server than before starts locked, as a new process does.
    func attach(_ server: String) {
        guard server != self.server else { return }
        self.server = server
        let stored = UserDefaults.standard.dictionary(forKey: Self.key(server)).flatMap(Self.parse)
        clock = LockClock(stored?.config)
        blockScreenshots = stored?.blockScreenshots ?? false
    }

    /// The page runs as a browser on `server`: what it locks from here on, the app does not learn.
    static func forget(_ server: String) { UserDefaults.standard.removeObject(forKey: key(server)) }

    /// The page's `configure`: `scope` (areas; empty is off), `relockAfterMs`, `blockScreenshots`, and `on`
    /// (false turns it off whatever the scope). Nil when a value is not one the app knows.
    static func parse(_ fields: [String: Any]) -> Settings? {
        var scope: [String] = []
        if let value = fields["scope"] {
            guard let list = value as? [String], list.allSatisfy(areas.contains) else { return nil }
            for area in list where !scope.contains(area) { scope.append(area) }
        } else if fields["on"] as? Bool == true {
            // An `on` without a scope locks the whole app rather than nothing.
            scope = ["app"]
        }
        if fields["on"] as? Bool == false { scope = [] }
        if scope.contains("app") { scope = ["app"] }
        var relock: Int64 = 60_000
        if let value = fields["relockAfterMs"] {
            guard let number = value as? NSNumber, number.doubleValue.rounded() == number.doubleValue,
                  (0...Double(maxRelockMs)).contains(number.doubleValue) else { return nil }
            relock = number.int64Value
        }
        return Settings(config: LockClock.Config(scope: scope, relockAfterMs: relock), blockScreenshots: fields["blockScreenshots"] as? Bool ?? false)
    }

    func configure(_ fields: [String: Any]) -> Bool {
        guard let server, let settings = Self.parse(fields) else { return false }
        UserDefaults.standard.set(["scope": settings.config.scope, "relockAfterMs": settings.config.relockAfterMs,
                                   "blockScreenshots": settings.blockScreenshots], forKey: Self.key(server))
        clock.configure(settings.config)
        blockScreenshots = settings.blockScreenshots
        return true
    }

    func left() { clock.left(LockClock.now()) }
    func returned() -> Bool {
        guard clock.returned(LockClock.now()) else { return false }
        endPrompt()
        return true
    }
    func unlocked() { clock.unlocked(LockClock.now()) }
    func lockNow() {
        clock.lockNow()
        endPrompt()
    }

    /// A question from before the app locked: it closes, or never shows, and its answer unlocks nothing.
    private func endPrompt() {
        asked += 1
        prompt?.invalidate()
        prompt = nil
    }

    /// The `state` answer; times for the page on the wall clock, measured on the continuous one.
    func state(covered: Bool) -> [String: Any] {
        let now = LockClock.now()
        let wall = Int64(Date().timeIntervalSince1970 * 1000)
        return ["ok": true, "due": clock.due, "freshProcess": clock.freshProcess, "deviceLockedSinceHidden": false,
                "hiddenForMs": clock.lastAwayMs.map { $0 as Any } ?? NSNull(),
                "authenticatedAt": clock.authenticatedAt.map { (wall - (now - $0)) as Any } ?? NSNull(),
                "covered": covered]
    }

    /// What the phone offers. Without a passcode the page asks for its UniHub PIN.
    static func method() -> [String: Any] {
        let context = LAContext()
        let secure = context.canEvaluatePolicy(.deviceOwnerAuthentication, error: nil)
        var error: NSError?
        let biometric = context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &error)
            ? "available" : error?.code == LAError.biometryNotEnrolled.rawValue ? "not_enrolled" : "none"
        let method = !secure ? "pin" : biometric == "available" ? "biometric" : "device_credential"
        return ["ok": true, "method": method, "biometric": biometric, "deviceSecure": secure, "capabilities": capabilities]
    }

    /// ok, cancelled, lockout, unavailable, or pin when the phone has no passcode. A newer prompt cancels an older one.
    func authenticate(reason: String?) async -> String {
        endPrompt()
        let question = asked
        // The page's lock screen asks as soon as it is visible; iOS shows Face ID only to an active app.
        if UIApplication.shared.applicationState != .active {
            for await _ in NotificationCenter.default.notifications(named: UIApplication.didBecomeActiveNotification) { break }
        }
        // Another page, or the connect screen, took over while it waited.
        guard question == asked else { return "cancelled" }
        let context = LAContext()
        prompt = context
        defer { if prompt === context { prompt = nil } }
        do {
            let ok = try await evaluate(context, reason ?? String(localized: "Unlock UniHub."))
            return question != asked ? "cancelled" : ok ? "ok" : "unavailable"
        } catch let error as LAError {
            switch error.code {
            case .userCancel, .appCancel, .systemCancel, .userFallback: return "cancelled"
            case .biometryLockout: return "lockout"
            case .passcodeNotSet: return "pin"
            default: return "unavailable"
            }
        } catch {
            return "unavailable"
        }
    }
}
