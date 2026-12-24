import XCTest
@testable import UniHub

final class BridgeTests: XCTestCase {
    private struct Fixture: Decodable {
        struct Case: Decodable {
            let name: String
            let raw: String
            let type: String?
            let id: String?
        }
        let messages: [Case]
    }

    func testMessagesOfTheSharedFixture() throws {
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "bridge-messages", withExtension: "json"))
        let fixture = try JSONDecoder().decode(Fixture.self, from: Data(contentsOf: url))
        XCTAssertFalse(fixture.messages.isEmpty)
        for test in fixture.messages {
            let message = Bridge.parse(test.raw)
            XCTAssertEqual(message?.type, test.type, test.name)
            XCTAssertEqual(message?.id, test.id, test.name)
        }
    }

    func testOnlyStringsAreMessages() {
        XCTAssertNil(Bridge.parse(["type": "install"]))
        XCTAssertNil(Bridge.parse(3))
        XCTAssertNil(Bridge.parse(String(repeating: " ", count: Bridge.maxMessageBytes + 1)))
    }

    func testOnlyTheServersCommittedMainFrameIsAnswered() {
        let server = "https://unihub.example.com"
        XCTAssertTrue(Bridge.accepts(isMainFrame: true, frameOrigin: server, committedOrigin: server, server: server))
        // A frame inside the page, such as a displayed email, even of the same origin.
        XCTAssertFalse(Bridge.accepts(isMainFrame: false, frameOrigin: server, committedOrigin: server, server: server))
        XCTAssertFalse(Bridge.accepts(isMainFrame: true, frameOrigin: "https://other.example", committedOrigin: server, server: server))
        XCTAssertFalse(Bridge.accepts(isMainFrame: true, frameOrigin: "https://unihub.example.com:8443", committedOrigin: server, server: server))
        XCTAssertFalse(Bridge.accepts(isMainFrame: true, frameOrigin: "http://unihub.example.com", committedOrigin: server, server: server))
        // Nothing has committed yet, or another origin did.
        XCTAssertFalse(Bridge.accepts(isMainFrame: true, frameOrigin: server, committedOrigin: nil, server: server))
        XCTAssertFalse(Bridge.accepts(isMainFrame: true, frameOrigin: server, committedOrigin: "https://other.example", server: server))
    }

    func testRepliesCarryTheQuestionsId() throws {
        let reply = try XCTUnwrap(Bridge.reply("a1", ["ok": true, "channel": "sideload", "expires": NSNull()]))
        let object = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(reply.utf8)) as? [String: Any])
        XCTAssertEqual(object["id"] as? String, "a1")
        XCTAssertEqual(object["ok"] as? Bool, true)
        XCTAssertTrue(object["expires"] is NSNull)
    }

    func testTheUserAgentNeverPretendsToBeAndroid() {
        XCTAssertTrue(Bridge.userAgent.hasPrefix("UniHubIOS/\(BuildInfo.version) (\(BuildInfo.build)) UniHubBridge/"))
        XCTAssertFalse(Bridge.userAgent.contains("Android"))
        XCTAssertFalse(Bridge.script.contains("UniHubAndroid"))
    }

    func testATappedAddressReachesThePageAsWritten() throws {
        let page = { (address: String) in Bridge.pagePath(try XCTUnwrap(URL(string: address))) }
        XCTAssertEqual(try page("https://unihub.example.com/chat?c=a%2Fb"), "/chat?c=a%2Fb")
        XCTAssertEqual(try page("https://unihub.example.com:8443/calendar?event=e1#top"), "/calendar?event=e1#top")
        XCTAssertEqual(try page("https://unihub.example.com"), "/")
    }

    func testColors() {
        XCTAssertEqual(Bridge.color("#ff8000")?.red, 1)
        XCTAssertEqual(Bridge.color("#000000")?.blue, 0)
        XCTAssertNil(Bridge.color("red"))
        XCTAssertNil(Bridge.color("#fff"))
        XCTAssertNil(Bridge.color("#gggggg"))
    }
}
