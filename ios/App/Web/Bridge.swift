import Foundation

/// The page's side is src/lib/platform.ts. Offered only to a server that announces `ios`
/// (Handshake.Result.app); every other server's page sees a browser.
enum Bridge {
    /// The messages this app understands, sent as "UniHubBridge/<level>" in the user agent.
    static let level = 1
    static let handlerName = "unihub"
    static let maxMessageBytes = 4 << 20

    static var userAgent: String { "UniHubIOS/\(BuildInfo.version) (\(BuildInfo.build)) UniHubBridge/\(level)" }

    struct Message {
        let type: String
        /// Present only when it is 1 to 64 characters; a message that wants an answer needs it.
        let id: String?
        let fields: [String: Any]

        func string(_ key: String) -> String { fields[key] as? String ?? "" }
    }

    static func parse(_ body: Any) -> Message? {
        guard let text = body as? String, text.utf8.count <= maxMessageBytes,
              let object = (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any],
              let type = object["type"] as? String else { return nil }
        let id = (object["id"] as? String).flatMap { (1...64).contains($0.count) ? $0 : nil }
        return Message(type: type, id: id, fields: object)
    }

    /// Only the selected server's own main frame, once a page of that origin has committed in it.
    static func accepts(isMainFrame: Bool, frameOrigin: String?, committedOrigin: String?, server: String) -> Bool {
        isMainFrame && frameOrigin == server && committedOrigin == server
    }

    /// A reply as the page reads it: a JSON string with the question's id.
    static func reply(_ id: String, _ fields: [String: Any]) -> String? {
        var answer = fields
        answer["id"] = id
        guard let data = try? JSONSerialization.data(withJSONObject: answer, options: [.sortedKeys]) else { return nil }
        return String(decoding: data, as: UTF8.self)
    }

    /// Asked with `path`: whether the page's router went there itself (src/lib/platform.ts, onAppOpen).
    static let openScript = "var open = window.UniHubOpen; return typeof open === 'function' && open(path) === true"

    /// What the page's router opens of a server address: its path, query and fragment, as written.
    static func pagePath(_ url: URL) -> String {
        guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return "/" }
        return (parts.percentEncodedPath.isEmpty ? "/" : parts.percentEncodedPath)
            + (parts.percentEncodedQuery.map { "?" + $0 } ?? "") + (parts.percentEncodedFragment.map { "#" + $0 } ?? "")
    }

    /// `#rrggbb`, as Android's bridge takes it.
    static func color(_ value: String) -> (red: Double, green: Double, blue: Double)? {
        guard value.count == 7, value.hasPrefix("#"), let rgb = Int(value.dropFirst(), radix: 16) else { return nil }
        return (Double((rgb >> 16) & 0xFF) / 255, Double((rgb >> 8) & 0xFF) / 255, Double(rgb & 0xFF) / 255)
    }

    /// What the app calls in the page to tell it news no question asked for.
    static let eventFunction = "__uniHubIOSEvent"

    /// `window.UniHubIOS` in the main frame, the shape of Android's `UniHubAndroid`: postMessage(string), and
    /// replies as "message" events whose data is the reply's JSON string. The app's own news (an `appLock` event)
    /// comes the same way through `eventFunction`.
    static let script = """
    (function () {
      if (window.UniHubIOS || !window.webkit || !window.webkit.messageHandlers.\(handlerName)) return;
      var handler = window.webkit.messageHandlers.\(handlerName), listeners = [];
      function deliver(data) {
        listeners.slice().forEach(function (listener) { try { listener({ data: data }); } catch (e) {} });
      }
      Object.defineProperty(window, '\(eventFunction)', { value: function (data) { if (typeof data === 'string') deliver(data); } });
      Object.defineProperty(window, 'UniHubIOS', { value: Object.freeze({
        postMessage: function (message) {
          handler.postMessage(String(message)).then(function (reply) { if (typeof reply === 'string') deliver(reply); }, function () {});
        },
        addEventListener: function (type, listener) { if (type === 'message' && listeners.indexOf(listener) < 0) listeners.push(listener); },
        removeEventListener: function (type, listener) { var at = listeners.indexOf(listener); if (at >= 0) listeners.splice(at, 1); }
      }) });
    })();
    """
}
