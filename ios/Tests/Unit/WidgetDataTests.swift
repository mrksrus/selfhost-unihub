import XCTest
@testable import UniHub

/// The app's side of the widgets against a stand-in server and a folder of its own: what is written, what a
/// tick sends, and that the end of a session leaves nothing.
@MainActor
final class WidgetDataTests: XCTestCase {
    private final class FakeServer: ContactsServer {
        var widgets = (status: 200, body: Data())
        var tickStatus = 200
        var offline = false
        var sessionEndsDuringTick = false
        var log: [String] = []
        /// Holds the next GET back until the test lets it go.
        var hold: CheckedContinuation<Void, Never>?
        var holding = false

        func request(_ method: String, _ path: String, body: Data?, type: String) async throws -> AppSession.Answer {
            log.append("\(method) \(path.split(separator: "?")[0])" + (body.map { " " + String(decoding: $0, as: UTF8.self) } ?? ""))
            // Lets a second tap arrive while the first is on its way.
            await Task.yield()
            if holding && method == "GET" {
                holding = false
                let old = widgets
                await withCheckedContinuation { hold = $0 }
                return AppSession.Answer(status: old.status, body: old.body)
            }
            if offline { throw URLError(.notConnectedToInternet) }
            if method == "PUT" && sessionEndsDuringTick { throw AppSession.Failure.stale }
            return method == "GET" ? AppSession.Answer(status: widgets.status, body: widgets.body) : AppSession.Answer(status: tickStatus, body: Data("{}".utf8))
        }
    }

    private var server: FakeServer!
    private var store: WidgetStore!

    override func setUp() async throws {
        server = FakeServer()
        server.widgets.body = try Data(contentsOf: XCTUnwrap(Bundle(for: Self.self).url(forResource: "widgets-full", withExtension: "json")))
        store = WidgetStore(folder: FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true))
    }

    override func tearDown() async throws {
        if let folder = store.folder { try? FileManager.default.removeItem(at: folder) }
    }

    private let tick = #"PUT /api/calendar/events/t-train/todo-status {"todo_status":"done"}"#

    func testTheSnapshotIsWrittenKeptThroughAnOutageAndGoneWithTheSession() async throws {
        await WidgetData.refresh(server, store: store)
        XCTAssertEqual(store.read()?.tasks.count, 5)
        XCTAssertEqual(server.log, ["GET /api/widgets"])
        let folder = try XCTUnwrap(store.folder)
        XCTAssertEqual(try folder.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup, true)

        // No connection, or a server error: what is shown stays.
        server.offline = true
        await WidgetData.refresh(server, store: store)
        server.offline = false
        server.widgets = (500, Data("{}".utf8))
        await WidgetData.refresh(server, store: store)
        XCTAssertEqual(store.read()?.tasks.count, 5)

        // A refusal replaces it with its one line.
        server.widgets = (403, Data(#"{"code":"APP_LOCK_REQUIRED"}"#.utf8))
        await WidgetData.refresh(server, store: store)
        XCTAssertEqual(store.read()?.state, .appLock)
        XCTAssertEqual(store.read()?.tasks, [])

        WidgetData.clear(store: store)
        XCTAssertNil(store.read())
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: folder.path), [])
    }

    func testATickIsSentOnceAndTheTaskLeavesTheList() async throws {
        await WidgetData.refresh(server, store: store)
        server.log = []
        // Two taps on the same circle.
        async let first: Void = WidgetData.tick("t-train", server: server, store: store)
        async let second: Void = WidgetData.tick("t-train", server: server, store: store)
        _ = await (first, second)
        XCTAssertEqual(server.log.filter { $0.hasPrefix("PUT") }, [tick])
        XCTAssertEqual(server.log.last, "GET /api/widgets")

        // The new answer did not come: the task is off the list all the same, and a later tap sends nothing.
        server.log = []
        server.widgets = (500, Data("{}".utf8))
        await WidgetData.tick("t-plants", server: server, store: store)
        XCTAssertEqual(store.read()?.tasks.contains { $0.id == "t-plants" }, false)
        XCTAssertEqual(store.read()?.tickFailed, false)
        await WidgetData.tick("t-plants", server: server, store: store)
        XCTAssertEqual(server.log.filter { $0.hasPrefix("PUT") }.count, 1)
    }

    func testATickIsNotSentWhereTheSnapshotOffersNone() async throws {
        // No snapshot: signed out, or another session since.
        await WidgetData.tick("t-train", server: server, store: store)
        XCTAssertEqual(server.log, [])
        await WidgetData.refresh(server, store: store)
        server.log = []
        // A list the person only reads, a task the snapshot does not have, and no session at all.
        await WidgetData.tick("t-budget", server: server, store: store)
        await WidgetData.tick("t-unknown", server: server, store: store)
        await WidgetData.tick("t-train", server: nil, store: store)
        XCTAssertEqual(server.log, [])
        XCTAssertEqual(store.read()?.tasks.count, 5)
    }

    func testAFailedTickIsSaidAndNotRepeated() async throws {
        await WidgetData.refresh(server, store: store)
        server.log = []
        server.tickStatus = 403
        await WidgetData.tick("t-train", server: server, store: store)
        XCTAssertEqual(server.log, [tick, "GET /api/widgets"])
        XCTAssertEqual(store.read()?.tickFailed, true)
        XCTAssertEqual(store.read()?.tasks.count, 5)

        // Without a connection the tick is lost, not queued; the next ordinary refresh clears the note.
        server.log = []
        server.offline = true
        await WidgetData.tick("t-plants", server: server, store: store)
        XCTAssertEqual(server.log.filter { $0.hasPrefix("PUT") }.count, 1)
        XCTAssertEqual(store.read()?.tickFailed, true)
        server.offline = false
        await WidgetData.refresh(server, store: store)
        XCTAssertEqual(store.read()?.tickFailed, false)

        // The session ended while the tick was on its way (another server): nothing is asked or written for it.
        server.log = []
        server.sessionEndsDuringTick = true
        await WidgetData.tick("t-plants", server: server, store: store)
        XCTAssertEqual(server.log.map { $0.prefix(3) }, ["PUT"])
        XCTAssertEqual(store.read()?.tickFailed, false)
    }

    func testATickWhoseAnswerWasLostIsNotCalledFailed() async throws {
        await WidgetData.refresh(server, store: store)
        // UniHub marked it done; its answer did not arrive, and the new list is without the task.
        server.tickStatus = 502
        server.widgets.body = Data(#"{"agenda":[],"tasks":[],"detail":"full","time_zone":"UTC"}"#.utf8)
        await WidgetData.tick("t-train", server: server, store: store)
        XCTAssertEqual(store.read()?.tasks, [])
        XCTAssertEqual(store.read()?.tickFailed, false)
    }

    func testAnOlderAnswerDoesNotReplaceANewerOne() async throws {
        server.holding = true
        async let older: Void = WidgetData.refresh(server, store: store)
        while server.hold == nil { await Task.yield() }
        server.widgets.body = Data(#"{"agenda":[],"tasks":[],"detail":"full","time_zone":"UTC"}"#.utf8)
        await WidgetData.refresh(server, store: store)
        server.hold?.resume()
        await older
        XCTAssertEqual(store.read()?.tasks.count, 0)
    }

    func testAWidgetsLinkOpensOnlyItsTwoPages() throws {
        XCTAssertEqual(WidgetLink.path(WidgetLink.url(.calendar, id: "e-1")), "/calendar?event=e-1")
        // An id cannot bring a second parameter or another page with it.
        let odd = try XCTUnwrap(WidgetLink.path(WidgetLink.url(.tasks, id: "t 1&x=2/../admin")))
        XCTAssertEqual(URLComponents(string: odd)?.path, "/todo")
        XCTAssertEqual(URLComponents(string: odd)?.queryItems, [URLQueryItem(name: "task", value: "t 1&x=2/../admin")])
        XCTAssertEqual(WidgetLink.path(WidgetLink.url(.tasks)), "/todo")
        for other in ["unihub://widget/admin", "unihub://widget//other.example/calendar", "unihub://connect?server=https://other.example",
                      "https://widget/calendar", "unihub://widget/calendar/../admin"] {
            XCTAssertNil(WidgetLink.path(try XCTUnwrap(URL(string: other))), other)
        }
        // An id of no sensible length is dropped, the page still opens.
        XCTAssertEqual(WidgetLink.path(try XCTUnwrap(URL(string: "unihub://widget/calendar?event=" + String(repeating: "a", count: 65)))), "/calendar")
    }
}
