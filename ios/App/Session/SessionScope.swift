import Foundation

/// Every native task, copy and reply belongs to one session generation of one server.
/// Sign-out, a 401, a change of server or person ends the generation first: what it
/// had running is dropped when it comes back, and its cleanups run.
@MainActor
final class SessionScope {
    struct Token: Equatable {
        fileprivate let generation: Int
    }

    /// The app's one session: of its window, and of a widget's tick iOS starts it for without one.
    static let app = SessionScope()

    private var generation = 0
    private var cleanups: [() -> Void] = []
    private var everyEnd: [() -> Void] = []

    var current: Token { Token(generation: generation) }

    func isCurrent(_ token: Token) -> Bool { token.generation == generation }

    func end() {
        generation += 1
        let work = cleanups + everyEnd
        cleanups = []
        work.forEach { $0() }
    }

    /// Runs once when the current generation ends.
    func onEnd(_ cleanup: @escaping () -> Void) { cleanups.append(cleanup) }

    /// Runs whenever a generation ends.
    func onEveryEnd(_ cleanup: @escaping () -> Void) { everyEnd.append(cleanup) }
}

/// When a session cookie the server renewed in an answer to a native request may reach the web view.
/// The server extends a session at most once a day and sends its cookie again; the web view must get
/// that expiry, or the person is signed out 21 days after the page's own last renewal. Writing it must
/// never undo a sign-in, and a new session starts only on a sign-in page.
enum SessionRenewal {
    static let sessionCookie = "auth-token"
    static let csrfCookie = "csrf-token"
    // Outlasts a sign-in request still under way after the page left /auth.
    static let signInGrace: TimeInterval = 5 * 60

    static func canWriteNow(onSignInPage: Bool, sinceLeftSignIn: TimeInterval?) -> Bool {
        !onSignInPage && (sinceLeftSignIn.map { $0 >= signInGrace } ?? true)
    }

    /// The renewed cookies to write: none when the web view has another session than the request sent,
    /// and each cookie only when it still has the value the request sent (one the page got since stays).
    static func cookiesToWrite(sent: [String: String], now: [String: String], received: [HTTPCookie]) -> [HTTPCookie] {
        guard let session = sent[sessionCookie], now[sessionCookie] == session else { return [] }
        return received.filter { cookie in sent[cookie.name].map { now[cookie.name] == $0 } ?? false }
    }

    /// The cookies a request to `host` carries: those set for exactly that host, unexpired, secure ones only over HTTPS.
    static func values(_ cookies: [HTTPCookie], host: String, https: Bool, at date: Date = Date()) -> [String: String] {
        var values: [String: String] = [:]
        for cookie in cookies {
            let domain = cookie.domain.lowercased()
            guard domain == host.lowercased() || domain == "." + host.lowercased(),
                  !cookie.isSecure || https, cookie.expiresDate.map({ $0 > date }) ?? true else { continue }
            values[cookie.name] = cookie.value
        }
        return values
    }
}
