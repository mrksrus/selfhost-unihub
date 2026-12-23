import XCTest
@testable import UniHub

final class ServerAddressTests: XCTestCase {
    func testTypedAddressesBecomeOrigins() {
        XCTAssertEqual(ServerAddress.parse("unihub.example.com"), "https://unihub.example.com")
        XCTAssertEqual(ServerAddress.parse("  HTTPS://UniHub.Example.com/mail?x=1 "), "https://unihub.example.com")
        XCTAssertEqual(ServerAddress.parse("https://unihub.example.com:443"), "https://unihub.example.com")
        XCTAssertEqual(ServerAddress.parse("unihub.example.com:8443"), "https://unihub.example.com:8443")
        XCTAssertEqual(ServerAddress.parse("http://localhost:8080"), "http://localhost:8080")
        XCTAssertEqual(ServerAddress.parse("http://127.0.0.1"), "http://127.0.0.1")
        // A non-ASCII domain is kept in the form the web view reports.
        XCTAssertEqual(ServerAddress.parse("müller.example"), "https://xn--mller-kva.example")
        XCTAssertEqual(ServerAddress.parse("https://xn--mller-kva.example"), "https://xn--mller-kva.example")
        XCTAssertTrue(ServerAddress.sameOrigin(ServerAddress.parse("müller.example")!, URL(string: "https://xn--mller-kva.example/mail")))
    }

    func testProviderSignInStartOpensOutside() {
        XCTAssertTrue(ServerAddress.isProviderSignInStart(URL(string: "https://unihub.example.com/api/oauth/microsoft/go?key=k")!))
        XCTAssertTrue(ServerAddress.isProviderSignInStart(URL(string: "https://unihub.example.com/api/oauth/google/go")!))
        XCTAssertFalse(ServerAddress.isProviderSignInStart(URL(string: "https://unihub.example.com/api/oauth/google/callback")!))
        XCTAssertFalse(ServerAddress.isProviderSignInStart(URL(string: "https://unihub.example.com/mail")!))
    }

    func testUnusableAddressesAreRefused() {
        XCTAssertNil(ServerAddress.parse(""))
        XCTAssertNil(ServerAddress.parse("   "))
        XCTAssertNil(ServerAddress.parse(nil))
        // Plain HTTP only to the device itself.
        XCTAssertNil(ServerAddress.parse("http://unihub.example.com"))
        XCTAssertNil(ServerAddress.parse("http://192.0.2.10"))
        XCTAssertNil(ServerAddress.parse("ftp://unihub.example.com"))
        XCTAssertNil(ServerAddress.parse("https://someone:secret@unihub.example.com"))
        XCTAssertNil(ServerAddress.parse("https://"))
    }

    func testSameOriginNeedsSchemeHostAndPort() {
        let server = "https://unihub.example.com"
        XCTAssertTrue(ServerAddress.sameOrigin(server, URL(string: "https://unihub.example.com/chat")))
        XCTAssertTrue(ServerAddress.sameOrigin(server, URL(string: "https://UNIHUB.example.com:443/")))
        XCTAssertFalse(ServerAddress.sameOrigin(server, URL(string: "http://unihub.example.com/")))
        XCTAssertFalse(ServerAddress.sameOrigin(server, URL(string: "https://unihub.example.com:8443/")))
        XCTAssertFalse(ServerAddress.sameOrigin(server, URL(string: "https://mail.unihub.example.com/")))
        XCTAssertFalse(ServerAddress.sameOrigin(server, URL(string: "https://unihub.example.com.example.net/")))
        XCTAssertFalse(ServerAddress.sameOrigin(server, URL(string: "about:blank")))
        XCTAssertFalse(ServerAddress.sameOrigin(server, nil))
        XCTAssertEqual(ServerAddress.origin(scheme: "https", host: "unihub.example.com", port: 0), server)
    }

    func testSignInPages() {
        XCTAssertTrue(ServerAddress.isSignInPage(URL(string: "https://unihub.example.com/auth")))
        XCTAssertTrue(ServerAddress.isSignInPage(URL(string: "https://unihub.example.com/auth/two-factor")))
        XCTAssertFalse(ServerAddress.isSignInPage(URL(string: "https://unihub.example.com/authors")))
        XCTAssertFalse(ServerAddress.isSignInPage(URL(string: "https://unihub.example.com/mail")))
    }

    func testConnectLinksAreHTTPSOnly() {
        XCTAssertEqual(ConnectLink.server(URL(string: "unihub://connect?server=https://unihub.example.com")!), "https://unihub.example.com")
        XCTAssertEqual(ConnectLink.server(URL(string: "unihub://connect?server=unihub.example.com")!), "https://unihub.example.com")
        XCTAssertNil(ConnectLink.server(URL(string: "unihub://connect?server=http://localhost:8080")!))
        XCTAssertNil(ConnectLink.server(URL(string: "unihub://connect")!))
        XCTAssertNil(ConnectLink.server(URL(string: "unihub://other?server=https://unihub.example.com")!))
        XCTAssertNil(ConnectLink.server(URL(string: "https://connect?server=https://unihub.example.com")!))
    }

    private func answer(_ json: String, status: Int = 200) -> Handshake.Result {
        Handshake.judge(status: status, body: Data(json.utf8), appVersion: "0.44.0")
    }

    func testAServerWithoutIOSIsABrowser() {
        // A 0.42 answer, whose minApp is Android's and not this app's business.
        let old = #"{"app":"unihub","server":"0.42.1","protocol":1,"minApp":"0.99.0","features":["calendar-widgets"],"android":null}"#
        XCTAssertEqual(answer(old), .browser)
    }

    func testAServerWithIOSIsTheApp() {
        XCTAssertEqual(answer(#"{"app":"unihub","server":"0.44.0","protocol":1,"ios":{"minApp":"0.44.0"}}"#), .app)
        XCTAssertEqual(answer(#"{"app":"unihub","protocol":1,"ios":{}}"#), .app)
        XCTAssertEqual(answer(#"{"app":"unihub","protocol":1,"ios":{"minApp":"0.45.0"}}"#), .appTooOld)
        XCTAssertEqual(answer(#"{"app":"unihub","protocol":1,"ios":{"minApp":"0.44.10"}}"#), .appTooOld)
    }

    func testOtherAnswers() {
        XCTAssertEqual(answer(#"{"app":"unihub","protocol":2,"ios":{}}"#), .incompatible)
        XCTAssertEqual(answer(#"{"app":"other","protocol":1}"#), .notUniHub)
        XCTAssertEqual(answer("<html></html>"), .notUniHub)
        XCTAssertEqual(answer(#"{"app":"unihub","protocol":1}"#, status: 302), .notUniHub)
    }

    func testVersionsCompareByNumber() {
        XCTAssertEqual(Handshake.compareVersions("0.44.10", "0.44.9"), 1)
        XCTAssertEqual(Handshake.compareVersions("0.44", "0.44.0"), 0)
        XCTAssertEqual(Handshake.compareVersions("0.43.2", "0.44.0"), -1)
    }
}
