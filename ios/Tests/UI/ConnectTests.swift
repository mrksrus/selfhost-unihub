import XCTest

extension XCUIApplication {
    /// Types the address into the connect screen's field and connects. A tap while an alert is still going away or
    /// the app is still starting comes to nothing, so the field is tapped until the keyboard is there.
    func connect(to origin: String) {
        let field = textFields["server"]
        XCTAssertTrue(field.wait(for: \.isHittable, toEqual: true, timeout: 60), "the server field is not ready")
        for _ in 0..<3 {
            field.tap()
            if keyboards.firstMatch.waitForExistence(timeout: 10) { break }
        }
        field.typeText(origin)
        buttons["connect"].tap()
    }

    /// Connects until the server's page shows `page`. On a freshly booted simulator the app's requests can fail for
    /// minutes. It gives up after 10 s and says so; a person taps again.
    func connect(to origin: String, until page: XCUIElement) {
        connect(to: origin)
        let refused = staticTexts["connectError"], end = Date().addingTimeInterval(300)
        while !page.waitForExistence(timeout: 15), Date() < end {
            if refused.exists { buttons["connect"].tap() }
        }
        XCTAssertTrue(page.exists, refused.exists ? refused.label : "the server's page did not appear")
    }

    /// Of SpringBoard: taps the notification that shows as a banner, where it is. XCTest may first wait a minute for the
    /// app to settle, which outlasts the banner; then it is opened from Notification Center.
    func tap(notification: XCUIElement, until opened: XCUIElement) {
        let origin = coordinate(withNormalizedOffset: .zero)
        origin.withOffset(CGVector(dx: notification.frame.midX, dy: notification.frame.midY)).tap()
        if !opened.waitForExistence(timeout: 15) { openFromNotificationCenter(notification, until: opened) }
    }

    /// Of SpringBoard: by a swipe to the right, as iOS 27 answers a tap there only by showing "Open".
    func openFromNotificationCenter(_ notification: XCUIElement, until opened: XCUIElement) {
        coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0)).press(forDuration: 0.1, thenDragTo: coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.8)))
        XCTAssertTrue(notification.waitForExistence(timeout: 20), "not in Notification Center")
        notification.coordinate(withNormalizedOffset: CGVector(dx: 0.05, dy: 0.5))
            .press(forDuration: 0.05, thenDragTo: notification.coordinate(withNormalizedOffset: CGVector(dx: 1, dy: 0.5)))
        XCTAssertTrue(opened.waitForExistence(timeout: 60), "the notification did not open its page")
    }
}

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
        // Ends the app of the step before, as a restart.
        app.launch()
        // Opening a link may start the app again with the same arguments.
        app.launchArguments = []
        return app
    }

    private func text(_ app: XCUIApplication, _ part: String) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", part)).firstMatch
    }

    // A picture of a screen the app draws itself, kept with the test results.
    private func keep(_ app: XCUIApplication, _ name: String) {
        let picture = XCTAttachment(screenshot: app.screenshot())
        picture.name = name
        picture.lifetime = .keepAlways
        add(picture)
    }

    func testAServerBefore044IsABrowserAndSaysSo() throws {
        let server = try StubServer.uniHub(ios: false)
        self.server = server
        let app = start()
        app.connect(to: server.origin)
        let notice = app.alerts.firstMatch
        XCTAssertTrue(notice.waitForExistence(timeout: 60))
        XCTAssertTrue(notice.staticTexts["This server is older than 0.44"].exists)
        notice.buttons["OK"].tap()
        // The page sees a browser: no bridge, and nothing that says Android.
        XCTAssertTrue(text(app, "bridge: none, iOS user agent").waitForExistence(timeout: 60))
        XCTAssertFalse(text(app, "Android").exists)

        // The server is kept, and the notice comes only on connecting.
        let again = start(reset: false)
        XCTAssertTrue(text(again, "bridge: none").waitForExistence(timeout: 60))
        XCTAssertFalse(again.alerts.firstMatch.exists)
    }

    func testAServerThatAnnouncesIOSGetsTheBridge() throws {
        let server = try StubServer.uniHub(ios: true)
        self.server = server
        let app = start()
        app.connect(to: server.origin)
        XCTAssertTrue(text(app, "bridge: iOS, iOS user agent").waitForExistence(timeout: 60))
        XCTAssertTrue(text(app, "install: simulator").waitForExistence(timeout: 60))
        XCTAssertFalse(app.alerts.firstMatch.exists)

        // A proxy's 502 while the server restarts is the error screen, and "Try again" loads the page.
        StubServer.badGatewayOnce = true
        let restarting = start(reset: false)
        XCTAssertTrue(restarting.buttons["Try again"].waitForExistence(timeout: 60))
        restarting.buttons["Try again"].tap()
        XCTAssertTrue(text(restarting, "bridge: iOS").waitForExistence(timeout: 60))

        // The server does not answer at the next start: the error screen, with the way to another server.
        server.stop()
        let later = start(reset: false)
        XCTAssertTrue(text(later, "UniHub cannot reach localhost.").waitForExistence(timeout: 60))
        XCTAssertTrue(later.buttons["Try again"].exists)
        keep(later, "error")
        later.buttons["Change server"].tap()
        XCTAssertTrue(later.textFields["server"].waitForExistence(timeout: 60))
    }

    func testTheConnectScreenNamesWhatIsWrong() {
        let app = start()
        XCTAssertTrue(app.textFields["server"].waitForExistence(timeout: 60))
        keep(app, "connect")
        app.connect(to: "http://unihub.example.com")
        XCTAssertTrue(text(app, "It must use HTTPS").waitForExistence(timeout: 60))
        keep(app, "connect-error")
    }

    func testALinkNeverSwitchesServerByItself() throws {
        let server = try StubServer.uniHub(ios: false)
        self.server = server
        let link = try XCTUnwrap(URL(string: "unihub://connect?server=https://other.example"))

        // Without a server, the link asks first; Cancel leaves the connect screen as it was.
        let app = start()
        XCTAssertTrue(app.textFields["server"].waitForExistence(timeout: 60))
        app.open(link)
        let question = app.alerts.firstMatch
        XCTAssertTrue(question.waitForExistence(timeout: 60))
        XCTAssertTrue(question.staticTexts["Connect to other.example?"].exists)
        question.buttons["Cancel"].tap()
        XCTAssertFalse(text(app, "bridge:").exists)

        // With a server in use, it only fills in the connect screen; staying keeps the server.
        app.connect(to: server.origin)
        XCTAssertTrue(app.alerts.firstMatch.waitForExistence(timeout: 60))
        app.alerts.firstMatch.buttons["OK"].tap()
        XCTAssertTrue(text(app, "bridge: none").waitForExistence(timeout: 60))
        app.open(link)
        XCTAssertTrue(app.buttons["stay"].waitForExistence(timeout: 60))
        keep(app, "connect-switch")
        XCTAssertEqual(app.textFields["server"].value as? String, "other.example")
        app.buttons["stay"].tap()
        XCTAssertTrue(text(app, "bridge: none").waitForExistence(timeout: 60))

        // And after a restart the same server opens.
        XCTAssertTrue(text(start(reset: false), "bridge: none").waitForExistence(timeout: 60))
    }
}
