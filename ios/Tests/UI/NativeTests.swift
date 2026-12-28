import XCTest

/// The native halves against a stub 0.44 page: the file sheet, the lock's cover, a local notification.
final class NativeTests: XCTestCase {
    private var server: StubServer?

    override func setUp() {
        continueAfterFailure = false
    }

    override func tearDown() {
        server?.stop()
    }

    private func start(reset: Bool) throws -> XCUIApplication {
        if server == nil { server = try StubServer.native() }
        let app = XCUIApplication()
        app.launchArguments = reset ? ["-reset"] : []
        app.launch()
        if reset, let server {
            app.connect(to: server.origin, until: line(app, "state: due"))
        }
        XCTAssertTrue(line(app, "state: due").waitForExistence(timeout: 60))
        return app
    }

    private func line(_ app: XCUIApplication, _ text: String) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", text)).firstMatch
    }

    private func tap(_ app: XCUIApplication, _ button: String) {
        app.webViews.buttons[button].firstMatch.tap()
    }

    private func fileSheet(_ app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any)["file-sheet"]
    }

    /// Taps `button` and waits for its file. The sheet hides the page from accessibility: the page's answer is what
    /// it told the stub.
    private func fileShown(_ app: XCUIApplication, tapping button: String) {
        server?.gate.forget(StubServer.said)
        tap(app, button)
        XCTAssertTrue(fileSheet(app).waitForExistence(timeout: 60))
        let answer = XCTNSPredicateExpectation(predicate: NSPredicate { [server] _, _ in server?.gate.query(StubServer.said) == "shown" }, object: nil)
        XCTAssertEqual(XCTWaiter().wait(for: [answer], timeout: 30), .completed)
    }

    func testFilesReachTheSheet() throws {
        let app = try start(reset: true)
        fileShown(app, tapping: "file in pieces")

        // A ticket is fetched without the page's cookie (the stub refuses one that has it).
        let again = try start(reset: false)
        fileShown(again, tapping: "file by ticket")
    }

    func testTheCoverIsUpOnReturnAndThroughAColdStart() throws {
        let app = try start(reset: true)
        // On a server it does not know yet the app cannot tell whether the page has a lock.
        XCTAssertTrue(line(app, "state: due true").exists)
        tap(app, "lock on")
        XCTAssertTrue(line(app, "lock: on").waitForExistence(timeout: 10))
        tap(app, "file in pieces")
        let sheet = fileSheet(app)
        XCTAssertTrue(sheet.waitForExistence(timeout: 60))

        XCUIDevice.shared.press(.home)
        app.activate()
        let cover = app.staticTexts["lock-cover"]
        XCTAssertTrue(cover.waitForExistence(timeout: 60))
        let picture = XCTAttachment(screenshot: app.screenshot())
        picture.name = "lock-cover"
        picture.lifetime = .keepAlways
        add(picture)
        // Up until the page, its lock screen shown, releases it (the stub lets it once the test has seen the cover);
        // the page is hidden from accessibility meanwhile.
        server?.gate.open(StubServer.release)
        XCTAssertTrue(cover.waitForNonExistence(timeout: 30))
        // The open file went with the lock, and the page, visible again, already heard that the lock was due.
        XCTAssertFalse(sheet.exists)
        XCTAssertTrue(line(app, "visible: due true").waitForExistence(timeout: 10))
        XCTAssertTrue(line(app, "event: locked").exists)

        server?.gate.hold(StubServer.release)
        let again = XCUIApplication()
        again.launchArguments = []
        again.launch()
        XCTAssertTrue(again.staticTexts["lock-cover"].waitForExistence(timeout: 60))
        server?.gate.open(StubServer.release)
        XCTAssertTrue(again.staticTexts["lock-cover"].waitForNonExistence(timeout: 30))
        XCTAssertTrue(line(again, "state: due true").exists)
    }

    func testBackFromTheConnectScreenTheLockIsDue() throws {
        let app = try start(reset: true)
        tap(app, "lock on")
        XCTAssertTrue(line(app, "lock: on").waitForExistence(timeout: 10))
        tap(app, "change server")
        XCTAssertTrue(app.textFields["server"].waitForExistence(timeout: 60))
        app.buttons["connect"].tap()
        let cover = app.staticTexts["lock-cover"]
        XCTAssertTrue(cover.waitForExistence(timeout: 60))
        server?.gate.open(StubServer.release)
        XCTAssertTrue(cover.waitForNonExistence(timeout: 30))
        XCTAssertTrue(line(app, "state: due true").exists)
    }

    func testTheFileStillComingWhenMailLocksIsNotShown() throws {
        let app = try start(reset: true)
        tap(app, "mail lock, slow file")
        XCTAssertTrue(line(app, "lock: on").waitForExistence(timeout: 10))

        XCUIDevice.shared.press(.home)
        app.activate()
        let cover = app.staticTexts["lock-cover"]
        XCTAssertTrue(cover.waitForExistence(timeout: 60))
        server?.gate.open(StubServer.release)
        XCTAssertTrue(cover.waitForNonExistence(timeout: 30))
        // The page shows its lock screen for Mail and the cover is gone; the file arrives only now.
        XCTAssertTrue(line(app, "file: none").exists)
        server?.gate.open(StubServer.slowTicket)
        XCTAssertTrue(line(app, "file: failed").waitForExistence(timeout: 30))
        XCTAssertFalse(fileSheet(app).exists)

        // Mail stays locked, and a file of another area asked for now opens.
        fileShown(app, tapping: "file in pieces")
    }

    func testALocalNotificationIsShownAndTapped() throws {
        let app = try start(reset: true), banner = notified(app)
        springboard.tap(notification: banner, until: line(app, "opened: yes"))
    }

    /// Opened there, the app comes to the front with it, as from the lock screen.
    func testANotificationOpensFromNotificationCenter() throws {
        let app = try start(reset: true), banner = notified(app)
        XCTAssertTrue(banner.waitForNonExistence(timeout: 60))
        springboard.openFromNotificationCenter(banner, until: line(app, "opened: yes"))
    }

    private let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    /// The banner of a notification the page sent, after iOS's question.
    private func notified(_ app: XCUIApplication) -> XCUIElement {
        let allow = springboard.buttons["Allow"], on = line(app, "notifications: on")
        // On a slow simulator iOS's question has come late, and once not at all after the first tap.
        for _ in 0..<2 where !on.exists {
            if !allow.exists { tap(app, "notifications on") }
            // iOS asks only once; the test before may have answered.
            if on.waitForExistence(timeout: 5) { break }
            if allow.waitForExistence(timeout: 60) { allow.tap() }
            _ = on.waitForExistence(timeout: 20)
        }
        XCTAssertTrue(on.exists)

        // The page sends it once the stub lets it, while the test already looks for the banner.
        server?.gate.open(StubServer.notify)
        let banner = springboard.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "Synthetic title")).firstMatch
        XCTAssertTrue(banner.waitForExistence(timeout: 60))
        return banner
    }
}
