import XCTest

final class SmokeTests: XCTestCase {
    func testLaunchShowsTheVersion() {
        let app = XCUIApplication()
        app.launchArguments = ["-reset"]
        app.launch()
        let version = app.staticTexts["version"]
        XCTAssertTrue(version.waitForExistence(timeout: 30))
        XCTAssertTrue(version.label.hasPrefix("Version "), version.label)
    }
}
