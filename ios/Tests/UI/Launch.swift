import XCTest

extension XCTestCase {
    /// Starts the app, ending a running one. A slow simulator now and then loses the app while XCTest ends or starts
    /// it ("does not have a process ID", "Failed to terminate", no background assertion): that gets one more start,
    /// and the lost one stays in the results as an expected failure. Any other failure, or a second loss, fails the test.
    func launch(_ app: XCUIApplication) {
        var lost = false
        let options = XCTExpectedFailure.Options()
        options.isStrict = false
        options.issueMatcher = { issue in
            let text = issue.compactDescription
            let match = ["does not have a process ID", "Failed to terminate", "Failed to launch", "Failed to get background assertion"].contains(where: text.contains)
            if match { lost = true }
            return match
        }
        // An expected failure must not end the test before the second start.
        let continues = continueAfterFailure
        continueAfterFailure = true
        XCTExpectFailure("The simulator lost the app", options: options) { app.launch() }
        continueAfterFailure = continues
        if lost { app.launch() }
    }
}
