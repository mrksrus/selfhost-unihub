import XCTest
@testable import UniHub

@MainActor
final class FileTests: XCTestCase {
    private var root: URL!

    override func setUp() {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("file-tests-\(UUID().uuidString)", isDirectory: true)
    }

    override func tearDown() {
        try? FileManager.default.removeItem(at: root)
    }

    private func folders() -> [URL] {
        (try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)) ?? []
    }

    func testPiecesArriveByteIdentical() throws {
        let assembly = FileAssembly(scope: SessionScope(), root: root)
        var bytes = [UInt8](repeating: 0, count: 300_001)
        for index in bytes.indices { bytes[index] = UInt8.random(in: 0...255) }
        let data = Data(bytes)
        XCTAssertTrue(assembly.start("f1", name: "chat photo.jpg", target: "open"))
        for offset in stride(from: 0, to: data.count, by: 65_536) {
            XCTAssertTrue(assembly.append("f1", base64: data[offset..<min(offset + 65_536, data.count)].base64EncodedString()))
        }
        let done = try XCTUnwrap(assembly.finish("f1"))
        XCTAssertEqual(done.target, "open")
        XCTAssertEqual(done.file.lastPathComponent, "chat photo.jpg")
        XCTAssertEqual(try Data(contentsOf: done.file), data)
    }

    func testAFailedOrAbortedTransferLeavesNoFile() {
        let assembly = FileAssembly(scope: SessionScope(), root: root)
        XCTAssertTrue(assembly.start("f1", name: "a.txt", target: "save"))
        XCTAssertFalse(assembly.append("f1", base64: "not base64!"))
        XCTAssertNil(assembly.finish("f1"))
        XCTAssertTrue(assembly.start("f2", name: "b.txt", target: "share"))
        assembly.cancel("f2")
        XCTAssertFalse(assembly.append("f2", base64: "AAAA"))
        XCTAssertEqual(folders(), [])
    }

    func testAnEndedSessionGetsNothing() {
        let scope = SessionScope()
        let assembly = FileAssembly(scope: scope, root: root)
        XCTAssertTrue(assembly.start("f1", name: "a.txt", target: "open"))
        XCTAssertTrue(assembly.append("f1", base64: "AAAA"))
        scope.end()
        XCTAssertNil(assembly.finish("f1"))
        XCTAssertEqual(folders(), [])
    }

    func testOnlyKnownTargetsFewFilesAndNoIdleOnes() {
        let assembly = FileAssembly(scope: SessionScope(), root: root)
        XCTAssertFalse(assembly.start("x", name: "a.txt", target: "print"))
        let start = Date()
        for index in 0..<FileAssembly.maxOpen { XCTAssertTrue(assembly.start("f\(index)", name: "a.txt", target: "save", now: start)) }
        XCTAssertFalse(assembly.start("f9", name: "a.txt", target: "save", now: start))
        XCTAssertFalse(assembly.start("f0", name: "a.txt", target: "save", now: start), "an id in use")
        // Given up by the page: the abandoned ones go, a new one fits.
        XCTAssertTrue(assembly.start("f9", name: "a.txt", target: "save", now: start.addingTimeInterval(FileAssembly.idleSeconds + 1)))
        XCTAssertEqual(folders().count, 1)
        assembly.cancelAll()
        XCTAssertEqual(folders(), [])
    }

    func testNamesAreMadeSafe() {
        XCTAssertEqual(FileCopies.safeName("report.pdf"), "report.pdf")
        XCTAssertEqual(FileCopies.safeName("../../etc/passwd"), "_.._etc_passwd")
        XCTAssertEqual(FileCopies.safeName("..hidden"), "hidden")
        XCTAssertEqual(FileCopies.safeName("a:b*c?\"<>|\u{0}\n.txt"), "a_b_c_______.txt")
        // A direction override could make "exe.txt" read as "txt.exe".
        XCTAssertEqual(FileCopies.safeName("photo\u{202E}gpj.exe"), "photo_gpj.exe")
        XCTAssertEqual(FileCopies.safeName("  "), "download")
        XCTAssertEqual(FileCopies.safeName("..."), "download")
        let long = FileCopies.safeName(String(repeating: "ü", count: 300) + ".pdf")
        XCTAssertLessThanOrEqual(long.utf8.count, FileCopies.maxNameBytes)
        XCTAssertTrue(long.hasSuffix("ü.pdf"))
    }

    func testOnlyTicketsOfTheServerAreFetched() {
        let server = "https://unihub.example.com"
        let token = String(repeating: "aB3_-", count: 8) + "xyz"
        XCTAssertEqual(token.count, 43)
        XCTAssertTrue(FileCopies.isTicket(URL(string: "\(server)/api/files/tickets/\(token)"), server: server))
        for address in [
            "https://other.example/api/files/tickets/\(token)",
            "https://unihub.example.com:8443/api/files/tickets/\(token)",
            "http://unihub.example.com/api/files/tickets/\(token)",
            "https://user@unihub.example.com/api/files/tickets/\(token)",
            "\(server)/api/files/tickets/\(token)?next=1",
            "\(server)/api/files/tickets/\(token)#x",
            "\(server)/api/files/tickets/\(token)x",
            "\(server)/api/files/tickets/%2E%2E/\(token.dropFirst(6))",
            "\(server)/api/files/\(token)",
            "\(server)/api/mail",
        ] {
            XCTAssertFalse(FileCopies.isTicket(URL(string: address), server: server), address)
        }
    }

    func testOldCopiesArePruned() throws {
        let copy = try FileCopies.newCopy("a.txt", in: root)
        XCTAssertTrue(FileManager.default.createFile(atPath: copy.path, contents: Data("x".utf8)))
        FileCopies.prune(in: root)
        XCTAssertEqual(folders().count, 1)
        FileCopies.prune(in: root, now: Date().addingTimeInterval(FileCopies.maxAge + 60))
        XCTAssertEqual(folders(), [])
    }

    func testATappedNotificationOpensOnlyItsSessionsServerPage() {
        let server = "https://unihub.example.com"
        XCTAssertEqual(LocalNotifications.route(server: server, mark: "m1", url: "\(server)/chat/c1", currentMark: "m1")?.url.path, "/chat/c1")
        // The session that showed it has ended.
        XCTAssertNil(LocalNotifications.route(server: server, mark: "m0", url: "\(server)/chat/c1", currentMark: "m1"))
        XCTAssertNil(LocalNotifications.route(server: server, mark: nil, url: "\(server)/chat/c1", currentMark: "m1"))
        // Another origin than the server's.
        XCTAssertNil(LocalNotifications.route(server: server, mark: "m1", url: "https://other.example/chat", currentMark: "m1"))
        XCTAssertNil(LocalNotifications.route(server: nil, mark: "m1", url: "\(server)/chat", currentMark: "m1"))
    }
}
