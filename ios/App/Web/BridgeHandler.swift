import UIKit
import WebKit

/// Answers the page's bridge messages (Bridge). Registered only for a server in app mode.
@MainActor
final class BridgeHandler: NSObject, WKScriptMessageHandlerWithReply {
    weak var controller: WebViewController?
    private let scope: SessionScope

    init(scope: SessionScope) {
        self.scope = scope
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
        guard let controller else { return (nil, nil) }
        let frame = message.frameInfo.securityOrigin
        let frameOrigin = ServerAddress.origin(scheme: frame.protocol, host: frame.host, port: frame.port)
        guard Bridge.accepts(isMainFrame: message.frameInfo.isMainFrame, frameOrigin: frameOrigin,
                             committedOrigin: controller.committedOrigin, server: controller.server),
              let question = Bridge.parse(message.body) else { return (nil, nil) }
        let token = scope.current
        let answer = await handle(question, controller)
        // An answer for a session that ended since the question is dropped.
        guard scope.isCurrent(token), let answer, let id = question.id else { return (nil, nil) }
        return (Bridge.reply(id, answer), nil)
    }

    private func handle(_ message: Bridge.Message, _ controller: WebViewController) async -> [String: Any]? {
        switch message.type {
        case "theme":
            if let color = Bridge.color(message.string("background")) {
                controller.applyTheme(dark: message.fields["dark"] as? Bool ?? true,
                                      background: UIColor(red: color.red, green: color.green, blue: color.blue, alpha: 1))
            }
        case "haptic":
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
        case "openExternal":
            if let url = URL(string: message.string("url")) { External.open(url) }
        case "changeServer":
            controller.onChangeServer()
        case "install" where message.string("action") == "info":
            return Install.info()
        case "appLock":
            return await controller.appLock(message)
        case "saveFileStart", "saveFileChunk", "saveFileEnd", "saveFileAbort", "fileAction", "download":
            return await controller.files.handle(message)
        case "notifications":
            return await LocalNotifications.shared.answer(message.string("action"), server: controller.server)
        case "notify":
            return ["ok": await LocalNotifications.shared.show(message, server: controller.server)]
        case "contacts":
            return await controller.contacts?.answer(message.string("action"))
        default:
            break
        }
        return nil
    }
}

/// Links that leave UniHub: a website, a mail or phone app.
enum External {
    static let schemes: Set<String> = ["http", "https", "mailto", "tel"]

    @MainActor static func open(_ url: URL) {
        guard let scheme = url.scheme?.lowercased(), schemes.contains(scheme) else { return }
        UIApplication.shared.open(url)
    }
}
