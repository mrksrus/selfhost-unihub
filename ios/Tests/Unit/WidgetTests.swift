import XCTest
@testable import UniHub

/// What the widgets show from a server answer at a given moment. Synthetic answers; the person's zone is Berlin (UTC+1).
final class WidgetTests: XCTestCase {
    private func answer(_ name: String) throws -> Data {
        try Data(contentsOf: XCTUnwrap(Bundle(for: Self.self).url(forResource: name, withExtension: "json")))
    }

    private func parsed(_ name: String = "widgets-full") throws -> WidgetSnapshot {
        try XCTUnwrap(WidgetSnapshot(status: 200, body: answer(name)))
    }

    private func at(_ text: String) -> Date {
        ISO8601DateFormatter().date(from: text)!
    }

    private func titles(_ rows: [WidgetRow]) -> [String] {
        rows.map { row in
            switch row {
            case .nothingToday: return "(nothing today)"
            case .day(.tomorrow): return "(tomorrow)"
            case .day(.date(let day)): return "(\(ISO8601DateFormatter().string(from: day)))"
            case .event(let event, let start, let end): return "\(start ?? "all day")\(end.map { "-" + $0 } ?? "") \(event.title)"
            case .task(let task): return task.title ?? "(task)"
            }
        }
    }

    func testANormalDayListsTodayFirstThenTheDaysAfter() throws {
        let snapshot = try parsed(), morning = at("2026-12-24T08:00:00Z")
        XCTAssertNil(snapshot.line(.calendar, at: morning))
        XCTAssertNil(snapshot.note(.calendar, at: morning))
        // A medium widget: three rows. The event that began yesterday and still goes on is today's.
        XCTAssertEqual(titles(snapshot.rows(.calendar, at: morning, height: 102)),
                       ["09:00-18:00 Conference", "09:30-10:00 Stand-up", "13:00-14:00 Lunch with Mara"])
        // A large one: the all-day event leads its day, and a later day has its date above it.
        XCTAssertEqual(titles(snapshot.rows(.calendar, at: morning, height: 296)), [
            "09:00-18:00 Conference", "09:30-10:00 Stand-up", "13:00-14:00 Lunch with Mara", "16:30-17:15 Dentist",
            "(tomorrow)", "all day Release day", "11:00-12:30 Quarterly review",
            "(2026-12-25T23:00:00Z)", "10:00-11:00 Yoga",
        ])
    }

    func testTheListWalksThroughTheDaysByItself() throws {
        let snapshot = try parsed()
        // An event leaves when it is over.
        XCTAssertEqual(titles(snapshot.rows(.calendar, at: at("2026-12-24T09:00:00Z"), height: 68)), ["09:00-18:00 Conference", "13:00-14:00 Lunch with Mara"])
        // An empty rest of the day says so, then come the days after.
        XCTAssertEqual(titles(snapshot.rows(.calendar, at: at("2026-12-24T17:30:00Z"), height: 296)), [
            "(nothing today)", "(tomorrow)", "all day Release day", "11:00-12:30 Quarterly review", "(2026-12-25T23:00:00Z)", "10:00-11:00 Yoga",
        ])
        // At the person's midnight, not UTC's, tomorrow becomes today; the all-day event lasts that whole day.
        XCTAssertEqual(titles(snapshot.rows(.calendar, at: at("2026-12-24T23:00:00Z"), height: 296)),
                       ["all day Release day", "11:00-12:30 Quarterly review", "(tomorrow)", "10:00-11:00 Yoga"])
        XCTAssertEqual(titles(snapshot.rows(.calendar, at: at("2026-12-25T22:59:59Z"), height: 296)), ["all day Release day", "(tomorrow)", "10:00-11:00 Yoga"])
        XCTAssertEqual(titles(snapshot.rows(.calendar, at: at("2026-12-25T23:00:00Z"), height: 296)), ["10:00-11:00 Yoga"])

        // The timeline has a moment for each of these changes, in order, starting now.
        let now = at("2026-12-24T08:00:00Z"), moments = snapshot.timeline(.calendar, from: now)
        XCTAssertEqual(moments.first, now)
        XCTAssertEqual(moments, moments.sorted())
        for change in ["2026-12-24T09:00:00Z", "2026-12-24T23:00:00Z", "2026-12-25T08:00:00Z", "2026-12-25T23:00:00Z", "2026-12-26T10:00:00Z"] {
            XCTAssertTrue(moments.contains(at(change)), change)
        }
        XCTAssertEqual(snapshot.timeline(.tasks, from: now), [now, at("2026-12-24T23:00:00Z")])
    }

    func testRowsFitTheHeightAndNeverEndOnADaysLine() throws {
        let snapshot = try parsed()
        XCTAssertEqual(titles(snapshot.rows(.calendar, at: at("2026-12-24T08:00:00Z"), height: 60)), ["09:00-18:00 Conference"])
        // One event left today: tomorrow's line needs its event to fit as well.
        let afternoon = at("2026-12-24T16:00:00Z")
        XCTAssertEqual(titles(snapshot.rows(.calendar, at: afternoon, height: 100)), ["09:00-18:00 Conference", "16:30-17:15 Dentist"])
        XCTAssertEqual(titles(snapshot.rows(.calendar, at: afternoon, height: 120)), ["09:00-18:00 Conference", "16:30-17:15 Dentist", "(tomorrow)", "all day Release day"])
        XCTAssertEqual(titles(snapshot.rows(.tasks, at: afternoon, height: 102)), ["Send the invoice to Hallberg & Co", "Book the train to Vienna", "Water the plants"])
        XCTAssertEqual(snapshot.rows(.tasks, at: afternoon, height: 20), [])
        XCTAssertEqual(snapshot.openTasks, 8)
    }

    func testAnEmptyAnswerSaysSoWithoutAButton() throws {
        let empty = try XCTUnwrap(WidgetSnapshot(status: 200, body: Data(#"{"detail":"full","agenda":[],"tasks":[],"more_tasks":0,"time_zone":"UTC","generated_at":"2026-12-24T08:00:00.000Z"}"#.utf8)))
        let now = at("2026-12-24T08:00:00Z")
        XCTAssertEqual(empty.line(.calendar, at: now), .nothing)
        XCTAssertEqual(empty.line(.tasks, at: now), .nothing)
        XCTAssertFalse(WidgetLine.nothing.opens)
    }

    func testDetailNoneKeepsNoTitleAndOffersNoTick() throws {
        let hidden = try parsed("widgets-none"), now = at("2026-12-24T08:00:00Z")
        XCTAssertEqual(titles(hidden.rows(.calendar, at: now, height: 296)), ["09:30-10:00 Event", "13:00-14:00 Busy"])
        XCTAssertEqual(titles(hidden.rows(.tasks, at: now, height: 296)), ["(task)", "(task)"])
        XCTAssertFalse(hidden.tasks.contains { $0.canTick })
        XCTAssertEqual(hidden.note(.calendar, at: now), .titlesHidden)
        XCTAssertEqual(hidden.note(.tasks, at: now), .titlesHidden)

        // Even if an answer with detail none carried task titles, none would reach the file the extension reads.
        var fields = try XCTUnwrap(JSONSerialization.jsonObject(with: answer("widgets-full")) as? [String: Any])
        fields["detail"] = "none"
        let cut = try XCTUnwrap(WidgetSnapshot(status: 200, body: JSONSerialization.data(withJSONObject: fields)))
        XCTAssertFalse(cut.tasks.contains { $0.title != nil || $0.canTick })
        XCTAssertFalse(String(decoding: try JSONEncoder().encode(cut), as: UTF8.self).contains("Hallberg"))
    }

    func testAStaleSnapshotSaysHowOldItIs() throws {
        var snapshot = try parsed()
        let made = at("2026-12-24T08:00:00Z")
        XCTAssertNil(snapshot.note(.calendar, at: at("2026-12-25T07:59:59Z")))
        // The ToDo widget shows the server's "Today" and "Tomorrow", which are wrong from the person's midnight.
        XCTAssertNil(snapshot.note(.tasks, at: at("2026-12-24T22:59:59Z")))
        XCTAssertEqual(snapshot.note(.tasks, at: at("2026-12-24T23:00:00Z")), .stale(made))
        XCTAssertEqual(snapshot.note(.calendar, at: at("2026-12-25T08:00:00Z")), .stale(made))
        // With nothing left of its 14 days it shows that one line, and the way into UniHub.
        XCTAssertEqual(snapshot.line(.calendar, at: at("2026-12-27T08:00:00Z")), .outdated(made))
        XCTAssertTrue(WidgetLine.outdated(made).opens)
        XCTAssertNil(snapshot.line(.tasks, at: at("2026-12-27T08:00:00Z")))
        // A failed tick is said first, on the ToDo widget only.
        snapshot.tickFailed = true
        XCTAssertEqual(snapshot.note(.tasks, at: at("2026-12-25T08:00:00Z")), .tickFailed)
        XCTAssertEqual(snapshot.note(.calendar, at: at("2026-12-24T08:00:00Z")), nil)
    }

    func testADayWithoutAMidnightEndsAtTheNextOne() throws {
        // Cairo's clocks went from midnight to one o'clock that night.
        var snapshot = try parsed()
        snapshot.timeZone = "Africa/Cairo"
        snapshot.generatedAt = at("2026-04-24T08:00:00Z")
        XCTAssertEqual(snapshot.staleFrom(.tasks), at("2026-04-24T21:00:00Z"))
    }

    func testARefusalIsOneLineAndAServerErrorKeepsWhatIsShown() throws {
        let now = at("2026-12-24T08:00:00Z")
        let lines: [(String, WidgetLine)] = [("MODULE_DISABLED", .moduleOff), ("TWO_FACTOR_REQUIRED", .twoFactor), ("APP_LOCK_REQUIRED", .appLock), ("SOMETHING_ELSE", .refused)]
        for (code, line) in lines {
            let refused = try XCTUnwrap(WidgetSnapshot(status: 403, body: Data(#"{"error":"Refused","code":"\#(code)"}"#.utf8), at: now), code)
            XCTAssertEqual(refused.line(.calendar, at: now), line, code)
            XCTAssertEqual(refused.line(.tasks, at: now), line, code)
            XCTAssertTrue(line.opens)
            XCTAssertEqual(refused.rows(.tasks, at: now, height: 296), [])
        }
        XCTAssertEqual(WidgetSnapshot(state: .browser, generatedAt: now).line(.tasks, at: now), .browser)
        XCTAssertNil(WidgetSnapshot(status: 500, body: Data("{}".utf8)))
        XCTAssertNil(WidgetSnapshot(status: 200, body: Data("<html>".utf8)))
    }
}
