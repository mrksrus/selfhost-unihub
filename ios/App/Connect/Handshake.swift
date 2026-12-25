import Foundation

/// Asks a server's public GET /api/version whether it is UniHub and whether it knows this app (api/src/services/app-version.ts).
enum Handshake {
    // The handshake version this app speaks.
    static let protocolVersion = 1

    enum Result: Equatable {
        /// A server that announces `ios`: the page uses the bridge.
        case app
        /// A UniHub server without `ios` (every server before 0.44): the app is a browser.
        case browser
        case notUniHub
        case unreachable
        /// The server speaks another handshake version.
        case incompatible
        /// The server's `ios.minApp` is newer than this app.
        case appTooOld
    }

    static func judge(status: Int, body: Data, appVersion: String) -> Result {
        guard status == 200, let info = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any],
              info["app"] as? String == "unihub" else { return .notUniHub }
        if let version = info["protocol"] as? Int, version != protocolVersion { return .incompatible }
        // Android's own minApp is not this app's business.
        guard let ios = info["ios"] as? [String: Any] else { return .browser }
        if let minApp = ios["minApp"] as? String, compareVersions(appVersion, minApp) < 0 { return .appTooOld }
        return .app
    }

    /// Compares "major.minor.patch"; a part that is not a number counts as 0.
    static func compareVersions(_ a: String, _ b: String) -> Int {
        let left = a.split(separator: ".").map { Int($0) ?? 0 }, right = b.split(separator: ".").map { Int($0) ?? 0 }
        for index in 0..<max(left.count, right.count) {
            let l = index < left.count ? left[index] : 0, r = index < right.count ? right[index] : 0
            if l != r { return l < r ? -1 : 1 }
        }
        return 0
    }

    static func check(_ origin: String) async -> Result {
        guard let url = URL(string: origin + "/api/version") else { return .notUniHub }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 10)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        do {
            let (data, response) = try await AppConnection.urlSession.data(for: request)
            return judge(status: (response as? HTTPURLResponse)?.statusCode ?? 0, body: data, appVersion: BuildInfo.version)
        } catch {
            return .unreachable
        }
    }
}
