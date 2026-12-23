import Foundation

/// The UniHub server this app opens, kept as an origin: scheme, host and port.
enum ServerAddress {
    // Plain HTTP only for a server on the device itself: development and the UI tests.
    static let devHosts: Set<String> = ["localhost", "127.0.0.1"]

    /// What a person typed or a link carried, as an origin; nil when it is no usable server address. No scheme means HTTPS.
    static func parse(_ input: String?) -> String? {
        let text = (input ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, let components = URLComponents(string: text.contains("://") ? text : "https://" + text),
              components.user == nil, components.password == nil,
              let scheme = components.scheme?.lowercased(),
              // The encoded (xn--) form, as the web view reports page addresses.
              let host = components.encodedHost?.lowercased(), !host.isEmpty else { return nil }
        guard scheme == "https" || (scheme == "http" && devHosts.contains(host)) else { return nil }
        return origin(scheme: scheme, host: host, port: components.port)
    }

    /// The origin of a scheme, host and port; port nil or 0 is the scheme's default.
    static func origin(scheme: String, host: String, port: Int?) -> String {
        let scheme = scheme.lowercased(), host = host.lowercased()
        let shownHost = host.contains(":") && !host.hasPrefix("[") ? "[\(host)]" : host
        let standard = scheme == "https" ? 443 : 80
        let suffix = port.map { $0 == 0 || $0 == standard ? "" : ":\($0)" } ?? ""
        return "\(scheme)://\(shownHost)\(suffix)"
    }

    static func origin(of url: URL?) -> String? {
        guard let url, let scheme = url.scheme, let host = url.host, !host.isEmpty else { return nil }
        return origin(scheme: scheme, host: host, port: url.port)
    }

    static func sameOrigin(_ origin: String, _ url: URL?) -> Bool {
        Self.origin(of: url) == origin
    }

    static func host(_ origin: String) -> String {
        URL(string: origin)?.host ?? origin
    }

    /// The server's start of a Microsoft or Google mailbox sign-in (`/api/oauth/<provider>/go`).
    static func isProviderSignInStart(_ url: URL) -> Bool {
        let parts = url.path.split(separator: "/")
        return parts.count == 4 && parts[0] == "api" && parts[1] == "oauth" && parts[3] == "go"
    }

    /// UniHub's sign-in pages (sign-in, sign-up, two-factor codes): the only place a new session starts.
    static func isSignInPage(_ url: URL?) -> Bool {
        guard let path = url?.path.lowercased() else { return false }
        return path == "/auth" || path.hasPrefix("/auth/")
    }
}

/// The server an "Open in app" link (unihub://connect?server=…) asks about; HTTPS only, a development host is typed.
enum ConnectLink {
    static func server(_ url: URL) -> String? {
        guard url.scheme?.lowercased() == "unihub", url.host?.lowercased() == "connect",
              let value = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "server" })?.value,
              let origin = ServerAddress.parse(value), origin.hasPrefix("https://") else { return nil }
        return origin
    }
}
