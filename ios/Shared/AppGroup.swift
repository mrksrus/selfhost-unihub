import Foundation

/// The App Group this install's signature grants: read from the bundle's own profile, because a re-signing
/// tool such as Sideloadly may register the group under another name than the one the app was built with.
enum AppGroup {
    static let fixed = "group.io.github.mrksrus.unihub.sideload"
    /// In the app and in the widget extension alike, Bundle.main is that target's own bundle.
    static let current = group(ofProfile: Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision")
        .flatMap { try? Data(contentsOf: $0) }) ?? fixed

    /// The profile's group that starts with the fixed name, else its first; nil when it grants none.
    static func group(ofProfile data: Data?) -> String? {
        // The profile is a signed message around a plain XML property list.
        guard let data, let start = data.range(of: Data("<?xml".utf8)),
              let end = data.range(of: Data("</plist>".utf8), in: start.upperBound..<data.endIndex),
              let plist = try? PropertyListSerialization.propertyList(from: data[start.lowerBound..<end.upperBound], format: nil) as? [String: Any],
              let groups = (plist["Entitlements"] as? [String: Any])?["com.apple.security.application-groups"] as? [String]
        else { return nil }
        return groups.first { $0.hasPrefix(fixed) } ?? groups.first
    }
}
