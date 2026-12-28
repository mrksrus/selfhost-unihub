import UIKit
import XCTest

/// The app through the real UniHub pages, against a server on this Mac (tools/e2e/stack.sh with UNIHUB_E2E_TLS, the
/// ios-e2e job). tools/e2e/ios/helper.mjs does on the Mac what the simulator cannot: Face ID, a look at the App Group
/// folder and the contacts database, nginx's log, and a second person's browser.
class E2ECase: XCTestCase {
    let env = ProcessInfo.processInfo.environment
    let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    // The values tools/e2e/ios/helper.mjs prepares.
    static let subject = "Quarterly figures for the iPhone"
    static let attachment = "iphone-report.pdf"
    static let passphrase = "synthetic chat passphrase"

    override func setUpWithError() throws {
        continueAfterFailure = false
        try XCTSkipIf(env["UNIHUB_E2E_URL"] == nil, "No e2e server: the ios-e2e job runs these")
    }

    /// The app signed in as the administrator: a new install (`reset`) connects first; otherwise the app keeps the
    /// server and the session of the test before, as after a restart, and signs in only when that one signed out.
    func signedIn(reset: Bool = false) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = reset ? ["-reset"] : []
        app.launch()
        let field = app.textFields["server"], email = app.webViews.textFields.firstMatch, more = link(app, "More")
        eventually("the first screen", timeout: 90) { field.exists || email.exists || more.exists }
        if field.exists {
            app.connect(to: env["UNIHUB_E2E_URL"] ?? "")
            // On a freshly booted simulator the app's requests can fail for minutes. It gives up after 10 s and says so; a person taps again.
            let refused = app.staticTexts["connectError"], end = Date().addingTimeInterval(300)
            while !email.waitForExistence(timeout: 15), Date() < end {
                if refused.exists { app.buttons["connect"].tap() }
            }
            XCTAssertTrue(email.exists, refused.exists ? refused.label : "the sign-in page did not appear")
        }
        if more.exists { return app }
        email.tap()
        email.typeText("admin@example.com")
        let password = app.webViews.secureTextFields.firstMatch
        password.tap()
        // Return sends the form: a tap of "Sign in" may hit the tab of that name above it.
        password.typeText("local-dev-admin-password\n")
        XCTAssertTrue(link(app, "More").waitForExistence(timeout: 90))
        return app
    }

    /// The first element of the page whose label is `label` (or starts with it).
    func item(_ app: XCUIApplication, _ label: String, prefix: Bool = false) -> XCUIElement {
        app.webViews.descendants(matching: .any).matching(NSPredicate(format: prefix ? "label BEGINSWITH %@" : "label == %@", label)).firstMatch
    }

    func text(_ app: XCUIApplication, _ part: String) -> XCUIElement {
        app.webViews.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", part)).firstMatch
    }

    func tap(_ app: XCUIApplication, _ label: String, prefix: Bool = false) {
        let element = item(app, label, prefix: prefix)
        XCTAssertTrue(element.waitForExistence(timeout: 60), "\(label) is not on the page")
        element.tap()
    }

    /// A link to a page; the bottom bar adds a count to the name ("Mail, 27 unread").
    func link(_ app: XCUIApplication, _ page: String) -> XCUIElement {
        app.webViews.links.matching(NSPredicate(format: "label == %@ OR label BEGINSWITH %@", page, page + ", ")).firstMatch
    }

    /// A page of the bottom bar, or of More when it is not in the bar.
    func go(_ app: XCUIApplication, _ page: String) {
        if !link(app, page).exists {
            XCTAssertTrue(link(app, "More").waitForExistence(timeout: 60))
            link(app, "More").tap()
        }
        XCTAssertTrue(link(app, page).waitForExistence(timeout: 60), "no link to \(page)")
        link(app, page).tap()
    }

    /// A section of Settings; its row adds the state to the name ("App lock Off").
    func settings(_ app: XCUIApplication, _ section: String) {
        go(app, "Settings")
        let row = app.webViews.links.matching(NSPredicate(format: "label == %@ OR label BEGINSWITH %@", section, section + " ")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 60), "no \(section) in Settings")
        row.tap()
    }

    /// A step on the Mac; fails the test when it fails there.
    @discardableResult
    func helper(_ step: String) -> [String: Any] {
        var answer: (Data?, URLResponse?) = (nil, nil)
        let done = expectation(description: step)
        URLSession.shared.dataTask(with: URLRequest(url: URL(string: (env["UNIHUB_E2E_HELPER"] ?? "") + step)!, timeoutInterval: 240)) { data, response, _ in
            answer = (data, response)
            done.fulfill()
        }.resume()
        wait(for: [done], timeout: 250)
        let body = answer.0.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:]
        XCTAssertEqual((answer.1 as? HTTPURLResponse)?.statusCode, 200, "helper \(step): \(body)")
        return body
    }

    /// Waits for `check` to hold, asking it again every second.
    func eventually(_ what: String, timeout: TimeInterval = 60, _ check: () -> Bool) {
        let end = Date().addingTimeInterval(timeout)
        while !check() {
            XCTAssertLessThan(Date(), end, "\(what) did not happen")
            Thread.sleep(forTimeInterval: 1)
        }
    }

    /// The brightest pixel of a screenshot between the status bar and the home indicator, 0 to 255, on a small copy.
    func brightest() -> Int {
        guard let screen = XCUIScreen.main.screenshot().image.cgImage,
              let body = screen.cropping(to: CGRect(x: 0, y: screen.height / 10, width: screen.width, height: screen.height * 8 / 10)) else { return 255 }
        let width = 100, height = 200
        var pixels = [UInt8](repeating: 0, count: width * height * 4)
        let drawn: Void? = pixels.withUnsafeMutableBytes { bytes in
            CGContext(data: bytes.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
                      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)?
                .draw(body, in: CGRect(x: 0, y: 0, width: width, height: height))
        }
        guard drawn != nil else { return 255 }
        return stride(from: 0, to: pixels.count, by: 4).map { Int(max(pixels[$0], pixels[$0 + 1], pixels[$0 + 2])) }.max() ?? 255
    }

    /// The prepared mail's row; the star button beside it carries the subject too.
    func mailRow(_ app: XCUIApplication) -> XCUIElement {
        app.webViews.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Sam Sender' AND label CONTAINS %@", Self.subject)).firstMatch
    }

    func keep(_ name: String) {
        let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        picture.name = name
        picture.lifetime = .keepAlways
        add(picture)
    }
}

final class E2ETests: E2ECase {
    func testSignInWritesTheWidgetsSnapshotAndSignOutRemovesIt() {
        let app = signedIn(reset: true)
        eventually("the snapshot after sign-in") { helper("/widget")["exists"] as? Bool == true }
        go(app, "More")
        tap(app, "Sign out")
        XCTAssertTrue(app.webViews.secureTextFields.firstMatch.waitForExistence(timeout: 60))
        eventually("the snapshot gone after sign-out") { helper("/widget")["exists"] as? Bool == false }
    }

    func testAMailAttachmentOpensInTheFileSheet() {
        let app = signedIn()
        go(app, "Mail")
        let row = mailRow(app)
        XCTAssertTrue(row.waitForExistence(timeout: 120))
        row.tap()
        tap(app, Self.attachment, prefix: true)
        tap(app, "Open with…")
        XCTAssertTrue(app.descendants(matching: .any)["file-sheet"].waitForExistence(timeout: 60))
    }

    func testTheAppLockAsksAfterAColdStartAndFaceIDUnlocksIt() {
        let app = signedIn()
        settings(app, "App lock")
        // Once the page knows the app's unlock method: before that, a tap of the choice can come to nothing.
        XCTAssertTrue(text(app, "Set up on this iPhone.").waitForExistence(timeout: 60))
        tap(app, "Whole app")
        // Saved only after a Face ID match.
        Thread.sleep(forTimeInterval: 5)
        XCTAssertFalse(isOn(item(app, "Whole app", prefix: true)))
        faceID(app) { isOn(item(app, "Whole app", prefix: true)) }

        // A cold start asks before anything private shows, whatever the time away.
        let again = XCUIApplication()
        again.launch()
        // The cover stays up while the page asks for Face ID, and nothing of the page is shown or reachable.
        XCTAssertTrue(again.staticTexts["lock-cover"].waitForExistence(timeout: 60))
        XCTAssertFalse(link(again, "More").waitForExistence(timeout: 15))
        keep("locked")
        faceID(again) { link(again, "More").exists }
    }

    private func isOn(_ radio: XCUIElement) -> Bool {
        radio.isSelected || (radio.value as? String) == "1" || (radio.value as? NSNumber)?.intValue == 1
    }

    /// Answers Face ID's prompts with a match until `done` holds: iOS asks first whether UniHub may use Face ID.
    private func faceID(_ app: XCUIApplication, until done: () -> Bool) {
        eventually("the Face ID unlock", timeout: 90) {
            for alert in [app.alerts.firstMatch, springboard.alerts.firstMatch] where alert.buttons["OK"].exists { alert.buttons["OK"].tap() }
            if done() { return true }
            helper("/face-id/match")
            Thread.sleep(forTimeInterval: 2)
            return done()
        }
    }

    func testAChatMessageNotifiesWhileOpenAndItsTapOpensTheChatWithoutAReload() {
        let app = signedIn()
        settings(app, "Notifications")
        let on = text(app, "On for this iPhone")
        // On a slow simulator iOS's question has come late, and once not at all after the first tap (T2).
        for _ in 0..<2 where !on.exists {
            if !springboard.buttons["Allow"].exists { tap(app, "Turn on") }
            if springboard.buttons["Allow"].waitForExistence(timeout: 60) { springboard.buttons["Allow"].tap() }
            _ = on.waitForExistence(timeout: 20)
        }
        XCTAssertTrue(on.exists)

        go(app, "Chat")
        // Return sends the form: the keyboard covers its button.
        for (field, typed) in [Self.passphrase, Self.passphrase + "\n"].enumerated() {
            let passphrase = app.webViews.secureTextFields.element(boundBy: field)
            XCTAssertTrue(passphrase.waitForExistence(timeout: 90))
            passphrase.tap()
            passphrase.typeText(typed)
        }
        XCTAssertTrue(text(app, "No chats yet").waitForExistence(timeout: 120))

        // Not the chat on screen: Mail is, and a screenshot shows it.
        go(app, "Mail")
        XCTAssertTrue(mailRow(app).waitForExistence(timeout: 60))
        XCTAssertGreaterThan(brightest(), 60, "Mail shows in a screenshot")
        // Counted before: the banner shows for only a few seconds.
        let pages = helper("/documents")["count"] as? Int
        let message = "Lunch at noon, from Alex"
        helper("/chat?text=" + message.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed)!)
        let banner = springboard.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "Alex Example")).firstMatch
        XCTAssertTrue(banner.waitForExistence(timeout: 120))
        // Tapped where it is, as in NativeTests: an element tap first waits for idle, and the banner can be gone by then.
        let middle = CGVector(dx: banner.frame.midX, dy: banner.frame.midY)
        springboard.coordinate(withNormalizedOffset: .zero).withOffset(middle).tap()
        XCTAssertTrue(text(app, message).waitForExistence(timeout: 60))
        XCTAssertEqual(helper("/documents")["count"] as? Int, pages, "the tap loaded the page again")
        // Chat is always in the secure layer: a screenshot shows a black page (on a real iPhone too, row 44-04).
        XCTAssertLessThan(brightest(), 16, "Chat is black in a screenshot")
        keep("chat-screenshot")
    }

    func testContactsReachThisIPhoneAndRemoveTakesThemOff() {
        let app = signedIn()
        let own = helper("/contact")["cards"] as? Int
        settings(app, "Offline reading")
        tap(app, "Turn on…")
        tap(app, "Turn on")
        let synced = text(app, "last synced")
        XCTAssertTrue(synced.waitForExistence(timeout: 120))
        let phone = helper("/contact")
        XCTAssertEqual(phone["count"] as? Int, 1, "\(synced.label) \(phone)")

        tap(app, "Remove…")
        tap(app, "Remove from this iPhone")
        XCTAssertTrue(text(app, "Off for this iPhone.").waitForExistence(timeout: 60))
        let left = helper("/contact")
        XCTAssertEqual(left["count"] as? Int, 0, "\(left)")
        XCTAssertEqual(left["cards"] as? Int, own, "the iPhone's own cards stay")
    }
}

/// The App Store's pictures (the screenshots job, a tag ios-shots-*): the 6.9-inch iPhone with synthetic data.
final class StoreScreenshots: E2ECase {
    override func setUpWithError() throws {
        try super.setUpWithError()
        try XCTSkipIf(env["UNIHUB_SHOTS"] != "1", "Only the screenshots job takes the pictures")
    }

    func testThePictures() {
        let app = signedIn()
        go(app, "Mail")
        XCTAssertTrue(mailRow(app).waitForExistence(timeout: 120))
        keep("1-mail")
        for (number, page) in ["Calendar", "ToDo", "Contacts"].enumerated() {
            go(app, page)
            Thread.sleep(forTimeInterval: 3)
            keep("\(number + 2)-\(page.lowercased())")
        }
        // Last: an open message covers the bottom bar.
        go(app, "Mail")
        mailRow(app).tap()
        XCTAssertTrue(item(app, Self.attachment, prefix: true).waitForExistence(timeout: 60))
        keep("5-message")
    }
}
