import XCTest

final class ConnectTests: XCTestCase {
    private var server: StubServer?

    override func setUp() {
        continueAfterFailure = false
    }

    override func tearDown() {
        server?.stop()
    }

    private func start(reset: Bool = true) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = reset ? ["-reset"] : []
        app.launch()
        // Opening a link may start the app again with the same arguments.
        app.launchArguments = []
        return app
    }

    private func text(_ app: XCUIApplication, _ part: String) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", part)).firstMatch
    }

    private func connect(_ app: XCUIApplication, to origin: String) {
        let field = app.textFields["server"]
        XCTAssertTrue(field.waitForExistence(timeout: 30))
        field.tap()
        field.typeText(origin)
        app.buttons["connect"].tap()
    }

    func testAServerBefore044IsABrowserAndSaysSo() throws {
        let server = try StubServer.uniHub(ios: false)
        self.server = server
        let app = start()
        connect(app, to: server.origin)
        let notice = app.alerts.firstMatch
        XCTAssertTrue(notice.waitForExistence(timeout: 20))
        XCTAssertTrue(notice.staticTexts["This server is older than 0.44"].exists)
        notice.buttons["OK"].tap()
        // The page sees a browser: no bridge, and nothing that says Android.
        XCTAssertTrue(text(app, "bridge: none, iOS user agent").waitForExistence(timeout: 20))
        XCTAssertFalse(text(app, "Android").exists)

        // The server is kept, and the notice comes only on connecting.
        app.terminate()
        let again = start(reset: false)
        XCTAssertTrue(text(again, "bridge: none").waitForExistence(timeout: 20))
        XCTAssertFalse(again.alerts.firstMatch.exists)
    }

    func testAServerThatAnnouncesIOSGetsTheBridge() throws {
        let server = try StubServer.uniHub(ios: true)
        self.server = server
        let app = start()
        connect(app, to: server.origin)
        XCTAssertTrue(text(app, "bridge: iOS, iOS user agent").waitForExistence(timeout: 20))
        XCTAssertTrue(text(app, "install: simulator").waitForExistence(timeout: 20))
        XCTAssertFalse(app.alerts.firstMatch.exists)
    }

    func testTheConnectScreenNamesWhatIsWrong() {
        let app = start()
        connect(app, to: "http://unihub.example.com")
        XCTAssertTrue(text(app, "It must use HTTPS").waitForExistence(timeout: 10))
    }

    func testALinkNeverSwitchesServerByItself() throws {
        let server = try StubServer.uniHub(ios: false)
        self.server = server
        let link = try XCTUnwrap(URL(string: "unihub://connect?server=https://other.example"))

        // Without a server, the link asks first; Cancel leaves the connect screen as it was.
        let app = start()
        XCTAssertTrue(app.textFields["server"].waitForExistence(timeout: 30))
        app.open(link)
        let question = app.alerts.firstMatch
        XCTAssertTrue(question.waitForExistence(timeout: 20))
        XCTAssertTrue(question.staticTexts["Connect to other.example?"].exists)
        question.buttons["Cancel"].tap()
        XCTAssertFalse(text(app, "bridge:").exists)

        // With a server in use, it only fills in the connect screen; staying keeps the server.
        connect(app, to: server.origin)
        XCTAssertTrue(app.alerts.firstMatch.waitForExistence(timeout: 20))
        app.alerts.firstMatch.buttons["OK"].tap()
        XCTAssertTrue(text(app, "bridge: none").waitForExistence(timeout: 20))
        app.open(link)
        XCTAssertTrue(app.buttons["stay"].waitForExistence(timeout: 20))
        XCTAssertEqual(app.textFields["server"].value as? String, "other.example")
        app.buttons["stay"].tap()
        XCTAssertTrue(text(app, "bridge: none").waitForExistence(timeout: 20))

        // And after a restart the same server opens.
        app.terminate()
        XCTAssertTrue(text(start(reset: false), "bridge: none").waitForExistence(timeout: 20))
    }
}
