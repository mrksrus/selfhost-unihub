import CryptoKit
import Foundation
import WebKit

/// The app's own requests to its server (contacts, the widget snapshot) with the web view's session,
/// so they need no password of their own and sign in and out with the page. They carry only the
/// cookies set for the server's exact host, follow no redirect, and keep no cookie of their own.
@MainActor
final class AppSession {
    let server: String
    let scope: SessionScope
    private let cookieStore: WKHTTPCookieStore
    private var onSignInPage = false
    private var leftSignInAt: Date?
    private var pending: (token: SessionScope.Token, sent: [String: String], cookies: [HTTPCookie])?

    init(server: String, scope: SessionScope, cookieStore: WKHTTPCookieStore) {
        self.server = server
        self.scope = scope
        self.cookieStore = cookieStore
    }

    struct Answer {
        let status: Int
        let body: Data
    }

    enum Failure: Error {
        /// The session the request was for has ended.
        case stale
    }

    /// The web view shows this address now.
    func pageShown(_ url: URL?) {
        let signIn = ServerAddress.isSignInPage(url)
        if onSignInPage && !signIn { leftSignInAt = Date() }
        onSignInPage = signIn
        Task { await applyPending() }
    }

    // Which session the person signed out of, as a hash, kept across starts.
    private static let signedOutKey = "signedOutSession"
    private static func key(_ session: String) -> String {
        SHA256.hash(data: Data(session.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    /// The person signed out and the server has not confirmed it yet (src/lib/sign-out.ts). Only the server can end
    /// the session, with the cookie the web view keeps for that; the app's own requests use it no more. The next
    /// sign-in brings another session.
    func signedOut() async {
        guard let host = URL(string: server)?.host else { return }
        let now = SessionRenewal.values(await cookieStore.allCookies(), host: host, https: server.hasPrefix("https://"))
        if let session = now[SessionRenewal.sessionCookie] { UserDefaults.standard.set(Self.key(session), forKey: Self.signedOutKey) }
    }

    func request(_ method: String, _ path: String, body: Data? = nil, type: String = "application/json") async throws -> Answer {
        let token = scope.current
        guard let url = URL(string: server + path), let host = url.host else { throw URLError(.badURL) }
        let sent = SessionRenewal.values(await cookieStore.allCookies(), host: host, https: url.scheme == "https")
        guard scope.isCurrent(token) else { throw Failure.stale }
        if let session = sent[SessionRenewal.sessionCookie], Self.key(session) == UserDefaults.standard.string(forKey: Self.signedOutKey) { throw Failure.stale }
        var request = URLRequest(url: url, timeoutInterval: 60)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("1", forHTTPHeaderField: "X-Background-Sync")
        request.setValue(Bridge.userAgent, forHTTPHeaderField: "User-Agent")
        if !sent.isEmpty {
            request.setValue(sent.map { "\($0.key)=\($0.value)" }.joined(separator: "; "), forHTTPHeaderField: "Cookie")
        }
        if method != "GET", let csrf = sent[SessionRenewal.csrfCookie] { request.setValue(csrf, forHTTPHeaderField: "X-CSRF-Token") }
        if let body {
            request.httpBody = body
            request.setValue(type, forHTTPHeaderField: "Content-Type")
        }
        let (data, response) = try await AppConnection.urlSession.data(for: request)
        guard scope.isCurrent(token), let http = response as? HTTPURLResponse else { throw Failure.stale }
        if http.statusCode == 401 {
            scope.end()
            throw Failure.stale
        }
        if let fields = http.allHeaderFields as? [String: String] {
            // Keeps HttpOnly and Secure as the server set them.
            let cookies = HTTPCookie.cookies(withResponseHeaderFields: fields, for: url)
            if !cookies.isEmpty {
                pending = (token, sent, cookies)
                await applyPending()
                guard scope.isCurrent(token) else { throw Failure.stale }
            }
        }
        return Answer(status: http.statusCode, body: data)
    }

    private func applyPending() async {
        guard let renewal = pending,
              SessionRenewal.canWriteNow(onSignInPage: onSignInPage, sinceLeftSignIn: leftSignInAt.map { Date().timeIntervalSince($0) }) else { return }
        pending = nil
        guard scope.isCurrent(renewal.token), let host = URL(string: server)?.host else { return }
        let now = SessionRenewal.values(await cookieStore.allCookies(), host: host, https: server.hasPrefix("https://"))
        guard scope.isCurrent(renewal.token), !onSignInPage else { return }
        for cookie in SessionRenewal.cookiesToWrite(sent: renewal.sent, now: now, received: renewal.cookies) {
            await cookieStore.setCookie(cookie)
        }
    }
}

/// The connection native requests and the handshake use: no cookie store, no cache, no redirect.
enum AppConnection {
    static let configuration: URLSessionConfiguration = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.httpCookieAcceptPolicy = .never
        configuration.urlCache = nil
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        return configuration
    }()

    static let urlSession = URLSession(configuration: configuration, delegate: NoRedirects(), delegateQueue: nil)

    /// A redirect is answered as it is, never followed: it could lead the session's cookie elsewhere.
    final class NoRedirects: NSObject, URLSessionTaskDelegate {
        func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                        newRequest request: URLRequest) async -> URLRequest? {
            nil
        }
    }
}
