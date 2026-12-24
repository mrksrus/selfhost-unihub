import XCTest

/// The widgets as the extension's own views draw them from a server answer, on a debug screen of the app:
/// medium and large of each. A picture of every state is kept with the test results.
final class WidgetPictureTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = true
    }

    private func show(_ name: String, answer: String? = nil, status: Int = 200, at now: String = "2026-12-24T08:00:00Z") throws -> XCUIApplication {
        let body = try answer ?? String(contentsOf: XCTUnwrap(Bundle(for: Self.self).url(forResource: "widgets-full", withExtension: "json")), encoding: .utf8)
        let app = XCUIApplication()
        app.launchEnvironment = ["WIDGET_PREVIEW": body, "WIDGET_PREVIEW_STATUS": String(status), "WIDGET_PREVIEW_NOW": now]
        app.launch()
        XCTAssertTrue(app.otherElements["tasks-354"].waitForExistence(timeout: 60), name)
        for part in ["top", "bottom"] {
            let picture = XCTAttachment(screenshot: app.screenshot())
            picture.name = "\(name)-\(part)"
            picture.lifetime = .keepAlways
            add(picture)
            if part == "top" { app.swipeUp() }
        }
        return app
    }

    private func has(_ app: XCUIApplication, _ widget: String, _ text: String) -> Bool {
        app.otherElements[widget].descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch.exists
    }

    func testANormalDay() throws {
        let app = try show("normal")
        for text in ["Conference", "Stand-up", "Lunch with Mara"] { XCTAssertTrue(has(app, "calendar-158", text), text) }
        XCTAssertFalse(has(app, "calendar-158", "Dentist"), "A medium widget has room for three rows")
        for text in ["Dentist", "Tomorrow", "All day", "Release day", "Yoga"] { XCTAssertTrue(has(app, "calendar-354", text), text) }
        for text in ["8 open", "Send the invoice to Hallberg & Co", "Overdue · Mon 21 Dec", "Mark done: Book the train to Vienna"] {
            XCTAssertTrue(has(app, "tasks-158", text), text)
        }
        // A task of a list the person only reads is shown without a tick.
        XCTAssertTrue(has(app, "tasks-354", "Read the shared budget"))
        XCTAssertFalse(has(app, "tasks-354", "Mark done: Read the shared budget"))
    }

    func testDetailNoneShowsNoTitleAndNoTick() throws {
        let answer = try String(contentsOf: XCTUnwrap(Bundle(for: Self.self).url(forResource: "widgets-none", withExtension: "json")), encoding: .utf8)
        let app = try show("detail-none", answer: answer)
        for widget in ["calendar-158", "calendar-354", "tasks-158", "tasks-354"] {
            XCTAssertTrue(has(app, widget, "Titles are hidden, as in notifications."), widget)
            XCTAssertFalse(has(app, widget, "Mark done"), widget)
        }
        XCTAssertTrue(has(app, "calendar-354", "Busy"))
        XCTAssertTrue(has(app, "tasks-354", "Task"))
    }

    func testWhatAWidgetSaysWithoutItsRows() throws {
        // A day and an hour after the answer, with its last event still to come.
        var app = try show("stale", at: "2026-12-25T09:00:00Z")
        for widget in ["calendar-354", "tasks-354"] { XCTAssertTrue(has(app, widget, "Last updated on"), widget) }
        XCTAssertTrue(has(app, "calendar-354", "Yoga"))

        app = try show("calendar-off", answer: #"{"error":"Calendar is turned off","code":"MODULE_DISABLED"}"#, status: 403)
        for widget in ["calendar-158", "tasks-354"] {
            XCTAssertTrue(has(app, widget, "Calendar is turned off."), widget)
            XCTAssertTrue(has(app, widget, "Open UniHub"), widget)
        }

        // No snapshot at all: signed out, or UniHub was never opened.
        app = try show("signed-out", answer: "{}", status: 401)
        XCTAssertTrue(has(app, "calendar-158", "Open UniHub and sign in to see your calendar."))
        XCTAssertTrue(has(app, "tasks-158", "Open UniHub and sign in to see your tasks."))
    }
}
