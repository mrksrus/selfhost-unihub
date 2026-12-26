import Foundation

/// The version of the bundle this code runs in; the app and the widget compile it both.
enum BuildInfo {
    static let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "?"
    static let build = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "?"

    static var summary: String {
        String(localized: "Version \(version), build \(build).")
    }
}
