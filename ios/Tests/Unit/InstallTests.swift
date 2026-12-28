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

    func testTheAppGroupComesFromTheProfile() {
        func profile(_ groups: String) -> Data {
            var data = Data([0x30, 0x82, 0xFF, 0x00])
            data.append(Data("""
            <?xml version="1.0" encoding="UTF-8"?>
            <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
            <plist version="1.0"><dict><key>Entitlements</key><dict>
            <key>application-identifier</key><string>ABCDE12345.example.app</string>\(groups)
            </dict></dict></plist>
            """.utf8))
            data.append(Data([0xA0, 0x00, 0xFE]))
            return data
        }
        func groups(_ names: String...) -> String {
            "<key>com.apple.security.application-groups</key><array>" + names.map { "<string>\($0)</string>" }.joined() + "</array>"
        }
        // A re-signed install: the group under another name, preferred over one of another app.
        XCTAssertEqual(AppGroup.group(ofProfile: profile(groups("group.example.other", AppGroup.fixed + ".ABCDE12345"))), AppGroup.fixed + ".ABCDE12345")
        XCTAssertEqual(AppGroup.group(ofProfile: profile(groups("group.example.renamed"))), "group.example.renamed")
        XCTAssertEqual(AppGroup.group(ofProfile: profile(groups(AppGroup.fixed))), AppGroup.fixed)
        XCTAssertEqual(AppGroup.group(ofProfile: profile(groups(AppGroup.fixed + ".ABCDE12345", AppGroup.fixed))), AppGroup.fixed)
        // No group granted, or no profile (the simulator): the fixed name.
        XCTAssertNil(AppGroup.group(ofProfile: profile("")))
        XCTAssertNil(AppGroup.group(ofProfile: profile(groups())))
        XCTAssertNil(AppGroup.group(ofProfile: Data("<plist></plist>".utf8)))
        XCTAssertNil(AppGroup.group(ofProfile: nil))
        XCTAssertEqual(AppGroup.current, AppGroup.fixed)
    }

    func testABuildOutsideBuildIpaIsTheSimulators() {
        XCTAssertEqual(Install.channel, "simulator")
        XCTAssertEqual(Install.info()["channel"] as? String, "simulator")
        XCTAssertTrue(Install.info()["expires"] is NSNull)
    }

    /// iOS shows a default value of Settings.bundle untranslated, so the app writes the line itself.
    func testTheIPhonesSettingsSayInItsLanguageThatNoServerIsConnected() throws {
        let before = Storage.server
        defer { Storage.server = before }
        let bundle = try XCTUnwrap(Bundle.main.url(forResource: "Settings", withExtension: "bundle"))
        let lines = try XCTUnwrap(NSDictionary(contentsOf: bundle.appendingPathComponent("Root.plist"))?["PreferenceSpecifiers"] as? [[String: Any]])
        let key = try XCTUnwrap(lines.first { $0["Title"] as? String == "Address" }?["Key"] as? String)
        Storage.server = "https://unihub.example.com"
        XCTAssertEqual(UserDefaults.standard.string(forKey: key), "https://unihub.example.com")
        Storage.forgetServer()
        XCTAssertNil(Storage.server)
        XCTAssertEqual(UserDefaults.standard.string(forKey: key), String(localized: "Not connected"))
        let german = try XCTUnwrap(Bundle.main.url(forResource: "de", withExtension: "lproj").flatMap(Bundle.init(url:)))
        XCTAssertEqual(german.localizedString(forKey: "Not connected", value: nil, table: nil), "Nicht verbunden")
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
