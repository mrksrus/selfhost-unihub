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

    func testFilesReachTheSheet() throws {
        let app = try start(reset: true)
        tap(app, "file in pieces")
        XCTAssertTrue(line(app, "file: shown").waitForExistence(timeout: 20))
        XCTAssertTrue(app.descendants(matching: .any)["file-sheet"].waitForExistence(timeout: 30))

        // A ticket is fetched without the page's cookie (the stub refuses one that has it).
        app.terminate()
        let again = try start(reset: false)
        tap(again, "file by ticket")
        XCTAssertTrue(line(again, "file: shown").waitForExistence(timeout: 20))
        XCTAssertTrue(again.descendants(matching: .any)["file-sheet"].waitForExistence(timeout: 30))
    }

    func testTheCoverIsUpOnReturnAndThroughAColdStart() throws {
        let app = try start(reset: true)
        XCTAssertTrue(line(app, "state: due false").exists)
        tap(app, "lock on")
        XCTAssertTrue(line(app, "lock: on").waitForExistence(timeout: 10))
        tap(app, "file in pieces")
        let sheet = app.descendants(matching: .any)["file-sheet"]
        XCTAssertTrue(sheet.waitForExistence(timeout: 30))

        XCUIDevice.shared.press(.home)
        app.activate()
        let cover = app.staticTexts["lock-cover"]
        XCTAssertTrue(cover.waitForExistence(timeout: 10))
        let picture = XCTAttachment(screenshot: app.screenshot())
        picture.name = "lock-cover"
        picture.lifetime = .keepAlways
        add(picture)
        // Up until the page shows its lock screen and releases it; the page is hidden from accessibility meanwhile.
        XCTAssertTrue(cover.waitForNonExistence(timeout: 15))
        // The open file went with the lock, and the page, visible again, already heard that the lock was due.
        XCTAssertFalse(sheet.exists)
        XCTAssertTrue(line(app, "visible: due true").waitForExistence(timeout: 10))
        XCTAssertTrue(line(app, "event: locked").exists)

        app.terminate()
        let again = XCUIApplication()
        again.launchArguments = []
        again.launch()
        XCTAssertTrue(again.staticTexts["lock-cover"].waitForExistence(timeout: 10))
        XCTAssertTrue(again.staticTexts["lock-cover"].waitForNonExistence(timeout: 30))
        XCTAssertTrue(line(again, "state: due true").exists)
    }

    func testTheFileStillComingWhenMailLocksIsNotShown() throws {
        let app = try start(reset: true)
        tap(app, "mail lock")
        XCTAssertTrue(line(app, "lock: on").waitForExistence(timeout: 10))
        tap(app, "slow file")

        XCUIDevice.shared.press(.home)
        app.activate()
        let cover = app.staticTexts["lock-cover"]
        XCTAssertTrue(cover.waitForExistence(timeout: 10))
        XCTAssertTrue(cover.waitForNonExistence(timeout: 15))
        // The page shows its lock screen for Mail and the cover is gone; the file arrives only now.
        XCTAssertTrue(line(app, "file: none").exists)
        XCTAssertTrue(line(app, "file: failed").waitForExistence(timeout: 45))
        let sheet = app.descendants(matching: .any)["file-sheet"]
        XCTAssertFalse(sheet.exists)

        // Mail stays locked, and a file of another area asked for now opens.
        tap(app, "file in pieces")
        XCTAssertTrue(line(app, "file: shown").waitForExistence(timeout: 20))
        XCTAssertTrue(sheet.waitForExistence(timeout: 30))
    }

    func testALocalNotificationIsShownAndTapped() throws {
        let app = try start(reset: true)
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let allow = springboard.buttons["Allow"], on = line(app, "notifications: on")
        // On a slow simulator the first tap has gone unanswered: neither iOS's question nor the page's answer came.
        for _ in 0..<3 where !on.exists {
            if !allow.exists { tap(app, "notifications on") }
            if allow.waitForExistence(timeout: 10) { allow.tap() }
            _ = on.waitForExistence(timeout: 10)
        }
        XCTAssertTrue(on.exists)

        tap(app, "notify")
        XCTAssertTrue(line(app, "notifications: sent").waitForExistence(timeout: 10))
        let banner = springboard.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "Synthetic title")).firstMatch
        XCTAssertTrue(banner.waitForExistence(timeout: 15))
        banner.tap()
        XCTAssertTrue(line(app, "opened: yes").waitForExistence(timeout: 20))
    }
}
