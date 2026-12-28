import WebKit
import XCTest
@testable import UniHub

@MainActor
final class SessionTests: XCTestCase {
    private func cookie(_ name: String, _ value: String, domain: String = "unihub.example.com", secure: Bool = true, expires: Date? = nil) -> HTTPCookie {
        var properties: [HTTPCookiePropertyKey: Any] = [.name: name, .value: value, .domain: domain, .path: "/"]
        if secure { properties[.secure] = "TRUE" }
        if let expires { properties[.expires] = expires }
        return HTTPCookie(properties: properties)!
    }

    func testRequestsCarryOnlyTheExactHostsCookies() {
        let cookies = [
            cookie("auth-token", "s1"), cookie("csrf-token", "c1"),
            cookie("parent", "p", domain: ".example.com"), cookie("other", "o", domain: "other.example"),
            cookie("old", "x", expires: Date(timeIntervalSinceNow: -60)),
        ]
        XCTAssertEqual(SessionRenewal.values(cookies, host: "unihub.example.com", https: true), ["auth-token": "s1", "csrf-token": "c1"])
        XCTAssertEqual(SessionRenewal.values(cookies, host: "unihub.example.com", https: false), [:])
    }

    func testARenewalReachesOnlyTheSameSession() {
        let sent = ["auth-token": "s1", "csrf-token": "c1"]
        let renewed = [cookie("auth-token", "s1"), cookie("csrf-token", "c1")]
        XCTAssertEqual(SessionRenewal.cookiesToWrite(sent: sent, now: sent, received: renewed).map(\.name), ["auth-token", "csrf-token"])
        // Signed in again (or as someone else) meanwhile: nothing is written.
        XCTAssertTrue(SessionRenewal.cookiesToWrite(sent: sent, now: ["auth-token": "s2", "csrf-token": "c1"], received: renewed).isEmpty)
        XCTAssertTrue(SessionRenewal.cookiesToWrite(sent: sent, now: [:], received: renewed).isEmpty)
        // The page got a new CSRF cookie since: that one stays.
        XCTAssertEqual(SessionRenewal.cookiesToWrite(sent: sent, now: ["auth-token": "s1", "csrf-token": "c2"], received: renewed).map(\.name), ["auth-token"])
        // A request without a session renews none, and a cookie it did not send is not taken.
        XCTAssertTrue(SessionRenewal.cookiesToWrite(sent: ["csrf-token": "c1"], now: sent, received: renewed).isEmpty)
        XCTAssertEqual(SessionRenewal.cookiesToWrite(sent: sent, now: sent, received: [cookie("new", "n")]).count, 0)
    }

    func testRenewedCookiesKeepHttpOnly() throws {
        let url = try XCTUnwrap(URL(string: "https://unihub.example.com/api/contacts"))
        let cookies = HTTPCookie.cookies(withResponseHeaderFields: ["Set-Cookie": "auth-token=s1; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=1814400"], for: url)
        XCTAssertEqual(cookies.first?.name, "auth-token")
        XCTAssertEqual(cookies.first?.isHTTPOnly, true)
        XCTAssertEqual(cookies.first?.isSecure, true)
    }

    func testNoRenewalIsWrittenAroundASignIn() {
        XCTAssertTrue(SessionRenewal.canWriteNow(onSignInPage: false, sinceLeftSignIn: nil))
        XCTAssertFalse(SessionRenewal.canWriteNow(onSignInPage: true, sinceLeftSignIn: nil))
        XCTAssertFalse(SessionRenewal.canWriteNow(onSignInPage: false, sinceLeftSignIn: 30))
        XCTAssertTrue(SessionRenewal.canWriteNow(onSignInPage: false, sinceLeftSignIn: SessionRenewal.signInGrace))
    }

    func testAnEndedGenerationDropsItsWork() {
        let scope = SessionScope()
        let token = scope.current
        var cleaned = 0
        scope.onEnd { cleaned += 1 }
        XCTAssertTrue(scope.isCurrent(token))
        scope.end()
        XCTAssertFalse(scope.isCurrent(token))
        XCTAssertTrue(scope.isCurrent(scope.current))
        scope.end()
        XCTAssertEqual(cleaned, 1)
    }

    /// Signed out without a connection: the web view keeps the cookie to end the session with, the app uses it no more.
    func testASessionThePersonSignedOutOfIsNotUsed() async throws {
        let data = WKWebsiteDataStore.nonPersistent()
        await data.httpCookieStore.setCookie(cookie("auth-token", "signed-out"))
        await AppSession(server: "https://unihub.example.com", scope: SessionScope(), cookieStore: data.httpCookieStore).signedOut()
        // Also after the app has started again, and for a tick without its window.
        let later = AppSession(server: "https://unihub.example.com", scope: SessionScope(), cookieStore: data.httpCookieStore)
        do {
            _ = try await later.request("GET", "/api/widgets")
            XCTFail("The request went out")
        } catch {
            XCTAssertTrue(error is AppSession.Failure, "\(error)")
        }
        // The next sign-in is another session; the made-up host does not answer it.
        await data.httpCookieStore.setCookie(cookie("auth-token", "signed-in-again"))
        do { _ = try await later.request("GET", "/api/widgets") } catch { XCTAssertFalse(error is AppSession.Failure, "\(error)") }
    }

    func testNativeRequestsKeepNoCookiesAndFollowNoRedirect() async throws {
        let configuration = AppConnection.configuration
        XCTAssertNil(configuration.httpCookieStorage)
        XCTAssertFalse(configuration.httpShouldSetCookies)
        XCTAssertEqual(configuration.httpCookieAcceptPolicy, .never)
        XCTAssertNil(configuration.urlCache)
        let url = try XCTUnwrap(URL(string: "https://unihub.example.com/api/contacts"))
        let redirect = try XCTUnwrap(HTTPURLResponse(url: url, statusCode: 302, httpVersion: "HTTP/1.1", headerFields: ["Location": "https://other.example/"]))
        let task = AppConnection.urlSession.dataTask(with: url)
        let next = await AppConnection.NoRedirects().urlSession(AppConnection.urlSession, task: task, willPerformHTTPRedirection: redirect,
                                                               newRequest: URLRequest(url: URL(string: "https://other.example/")!))
        XCTAssertNil(next)
    }
}
