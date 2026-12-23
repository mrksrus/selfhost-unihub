import XCTest
@testable import UniHub

final class InstallTests: XCTestCase {
    func testTheExpiryComesFromTheProfile() {
        // A profile is a signed message around a plain property list; the bytes around it are not text.
        var profile = Data([0x30, 0x82, 0xFF, 0x00])
        profile.append(Data("""
        <plist version="1.0"><dict><key>CreationDate</key><date>2026-12-01T10:00:00Z</date>
        <key>ExpirationDate</key>
        <date>2026-12-08T10:00:00Z</date></dict></plist>
        """.utf8))
        profile.append(Data([0xA0, 0x00, 0xFE]))
        XCTAssertEqual(Install.expiry(ofProfile: profile), ISO8601DateFormatter().date(from: "2026-12-08T10:00:00Z"))
        XCTAssertNil(Install.expiry(ofProfile: Data("<plist></plist>".utf8)))
        XCTAssertNil(Install.expiry(ofProfile: nil))
    }

    func testABuildOutsideBuildIpaIsTheSimulators() {
        XCTAssertEqual(Install.channel, "simulator")
        XCTAssertEqual(Install.info()["channel"] as? String, "simulator")
        XCTAssertTrue(Install.info()["expires"] is NSNull)
    }

    func testNothingGoesIntoABackup() throws {
        Storage.excludeFromBackup()
        let library = try XCTUnwrap(FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask).first)
        let documents = try XCTUnwrap(FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first)
        for place in [library, documents] where FileManager.default.fileExists(atPath: place.path) {
            XCTAssertEqual(try place.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup, true, place.path)
        }
    }
}
