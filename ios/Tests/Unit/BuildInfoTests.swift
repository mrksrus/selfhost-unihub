import XCTest
@testable import UniHub

final class BuildInfoTests: XCTestCase {
    func testSummaryComesFromTheStringCatalogAndTheBundle() {
        XCTAssertNotEqual(BuildInfo.version, "?")
        XCTAssertNotEqual(BuildInfo.build, "?")
        XCTAssertEqual(BuildInfo.summary, "Version \(BuildInfo.version), build \(BuildInfo.build).")
    }
}
