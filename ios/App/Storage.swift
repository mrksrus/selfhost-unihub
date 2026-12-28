import Foundation
import WebKit

/// What the app keeps between starts. Settings.bundle shows `address`, `mode` and `widgets`, and sets `changeServer`.
enum Storage {
    private static let defaults = UserDefaults.standard

    /// The server the app opens, as an origin.
    static var server: String? {
        get { defaults.string(forKey: "server") }
        set {
            defaults.set(newValue, forKey: "server")
            noteAddress()
        }
    }

    /// Whether `server` announced `ios` at its last handshake.
    static var appMode: Bool {
        get { defaults.string(forKey: "mode") == "app" }
        set { defaults.set(newValue ? "app" : "browser", forKey: "mode") }
    }

    /// The server whose sign-in and page data the web view holds.
    static var dataOf: String? {
        get { defaults.string(forKey: "dataOf") }
        set { defaults.set(newValue, forKey: "dataOf") }
    }

    /// "Change server at next start" in the iPhone's Settings: read once.
    static func takeChangeServer() -> Bool {
        guard defaults.bool(forKey: "changeServer") else { return false }
        defaults.set(false, forKey: "changeServer")
        return true
    }

    /// Settings.bundle's "Address" line. iOS shows a default value of the bundle as it is, never translated.
    private static func noteAddress() {
        defaults.set(server ?? String(localized: "Not connected"), forKey: "address")
    }

    /// Settings.bundle's lines in the iPhone's language; "Widgets" shows whether the signature gave the install their folder.
    static func noteSettings() {
        noteAddress()
        let shared = Install.widgets
        defaults.set(shared ? String(localized: "Shared data available") : String(localized: "No shared data"), forKey: "widgets")
    }

    static func forgetServer() {
        server = nil
        defaults.removeObject(forKey: "mode")
    }

    /// Everything of the previous server: its sign-in, its pages' storage (chat keys among them) and caches.
    @MainActor static func clearWebData() async {
        await WKWebsiteDataStore.default().removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast)
        dataOf = nil
    }

    /// Nothing of this app goes into an iCloud or computer backup: the web view's session and chat keys
    /// included. Run at every start and when the app leaves the screen, so folders made since are covered.
    static func excludeFromBackup() {
        let files = FileManager.default
        var places = [files.urls(for: .libraryDirectory, in: .userDomainMask)[0], files.urls(for: .documentDirectory, in: .userDomainMask)[0]]
        places += (try? files.contentsOfDirectory(at: places[0], includingPropertiesForKeys: nil)) ?? []
        for var place in places where files.fileExists(atPath: place.path) {
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try? place.setResourceValues(values)
        }
    }

    #if DEBUG
    /// `-reset` (UI tests): start as a new install.
    static func resetIfAsked() {
        guard ProcessInfo.processInfo.arguments.contains("-reset"), let id = Bundle.main.bundleIdentifier else { return }
        defaults.removePersistentDomain(forName: id)
        Task { await clearWebData() }
    }
    #endif
}

/// What this install is: the `install` message's answer, and Settings → App's in the page.
enum Install {
    /// Fixed at build time by build-ipa.sh; a build that did not go through it runs from Xcode or in the simulator.
    static var channel: String {
        Bundle.main.object(forInfoDictionaryKey: "UniHubChannel") as? String ?? "simulator"
    }

    /// Widgets need the extension (not in the Sideloadly file) and the App Group folder the signature grants.
    static var widgets: Bool {
        channel != "sideload" && WidgetStore.shared.folder != nil
    }

    /// When the installed signature runs out (a free Apple ID: after 7 days), from the bundle's profile; nil when unreadable.
    static var expires: Date? {
        expiry(ofProfile: Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision").flatMap { try? Data(contentsOf: $0) })
    }

    // The profile is a signed message around a plain XML property list.
    static func expiry(ofProfile data: Data?) -> Date? {
        guard let data else { return nil }
        let text = String(decoding: data, as: UTF8.self)
        guard let key = text.range(of: "<key>ExpirationDate</key>"),
              let start = text.range(of: "<date>", range: key.upperBound..<text.endIndex),
              let end = text.range(of: "</date>", range: start.upperBound..<text.endIndex) else { return nil }
        return ISO8601DateFormatter().date(from: String(text[start.upperBound..<end.lowerBound]).trimmingCharacters(in: .whitespacesAndNewlines))
    }

    static func info() -> [String: Any] {
        ["ok": true, "channel": channel, "expires": expires.map { ISO8601DateFormatter().string(from: $0) } ?? NSNull(), "widgets": widgets]
    }
}
