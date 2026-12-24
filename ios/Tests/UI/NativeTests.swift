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
        launch(app)
        if reset, let server {
            let field = app.textFields["server"]
            XCTAssertTrue(field.waitForExistence(timeout: 30))
            field.tap()
            field.typeText(server.origin)
            app.buttons["connect"].tap()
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

    /// The sheet hides the page from accessibility as it comes up: it is awaited first, and the page's answer is
    /// read once Quick Look is closed.
    private func fileShown(_ app: XCUIApplication) {
        XCTAssertTrue(fileSheet(app).waitForExistence(timeout: 60))
        app.buttons["QLOverlayDoneButtonAccessibilityIdentifier"].tap()
        XCTAssertTrue(line(app, "file: shown").waitForExistence(timeout: 30))
    }

    func testFilesReachTheSheet() throws {
        let app = try start(reset: true)
        tap(app, "file in pieces")
        fileShown(app)

        // A ticket is fetched without the page's cookie (the stub refuses one that has it).
        let again = try start(reset: false)
        tap(again, "file by ticket")
        fileShown(again)
    }

    func testTheCoverIsUpOnReturnAndThroughAColdStart() throws {
        let app = try start(reset: true)
        XCTAssertTrue(line(app, "state: due false").exists)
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
        launch(again)
        XCTAssertTrue(again.staticTexts["lock-cover"].waitForExistence(timeout: 60))
        server?.gate.open(StubServer.release)
        XCTAssertTrue(again.staticTexts["lock-cover"].waitForNonExistence(timeout: 30))
        XCTAssertTrue(line(again, "state: due true").exists)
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
        // The page shows its lock screen for Mail and the cover is gone; the file arrives only now, well before
        // the app's fetch would give up (60 s) and fail for that reason instead.
        XCTAssertTrue(line(app, "file: none").exists)
        let asked = try XCTUnwrap(server?.gate.waiting(StubServer.slowTicket))
        XCTAssertLessThan(Date().timeIntervalSince(asked), 45, "Too slow a simulator for this test")
        server?.gate.open(StubServer.slowTicket)
        XCTAssertTrue(line(app, "file: failed").waitForExistence(timeout: 30))
        XCTAssertFalse(fileSheet(app).exists)

        // Mail stays locked, and a file of another area asked for now opens.
        tap(app, "file in pieces")
        fileShown(app)
    }

    func testALocalNotificationIsShownAndTapped() throws {
        let app = try start(reset: true)
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let allow = springboard.buttons["Allow"], on = line(app, "notifications: on")
        // On a slow simulator iOS's question has come late, and once not at all after the first tap.
        for _ in 0..<2 where !on.exists {
            if !allow.exists { tap(app, "notifications on") }
            if allow.waitForExistence(timeout: 60) { allow.tap() }
            _ = on.waitForExistence(timeout: 20)
        }
        XCTAssertTrue(on.exists)

        // The page sends it once the stub lets it, while the test already looks for the banner.
        server?.gate.open(StubServer.notify)
        let banner = springboard.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "Synthetic title")).firstMatch
        XCTAssertTrue(banner.waitForExistence(timeout: 60))
        banner.tap()
        XCTAssertTrue(line(app, "opened: yes").waitForExistence(timeout: 60))
    }
}
