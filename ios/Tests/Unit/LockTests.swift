import XCTest
@testable import UniHub

@MainActor
final class LockTests: XCTestCase {
    private let everyReturn = LockClock.Config(scope: ["app"], relockAfterMs: 0)

    func testANewProcessStartsLockedWhileTheLockIsOn() {
        XCTAssertTrue(LockClock(everyReturn).locked)
        XCTAssertTrue(LockClock(everyReturn).freshProcess)
        XCTAssertFalse(LockClock(.off).locked)
    }

    func testOnlyTimeInTheBackgroundCounts() {
        var clock = LockClock(LockClock.Config(scope: ["app"], relockAfterMs: 60_000))
        clock.unlocked(0)
        // Inactive only (the Face ID sheet, the Control Center): never left, nothing measured.
        XCTAssertFalse(clock.returned(10 * 60_000))
        XCTAssertNil(clock.lastAwayMs)
        clock.left(1_000)
        XCTAssertFalse(clock.returned(61_000))
        XCTAssertEqual(clock.lastAwayMs, 60_000)
        clock.left(100_000)
        // A second "left" during the same absence keeps the first time.
        clock.left(150_000)
        XCTAssertTrue(clock.returned(160_001))
        XCTAssertEqual(clock.lastAwayMs, 60_001)
        XCTAssertTrue(clock.locked)
    }

    func testZeroAsksOnEveryReturnAndAnUnlockLifts() {
        var clock = LockClock(everyReturn)
        clock.unlocked(5)
        XCTAssertFalse(clock.locked)
        XCTAssertFalse(clock.freshProcess)
        XCTAssertEqual(clock.authenticatedAt, 5)
        clock.left(10)
        XCTAssertTrue(clock.returned(10))
        // Already locked: a further return does not lock again.
        clock.left(20)
        XCTAssertFalse(clock.returned(30))
        XCTAssertTrue(clock.locked)
    }

    func testTurningOffUnlocksAndLockNowNeedsTheLockOn() {
        var clock = LockClock(everyReturn)
        clock.configure(.off)
        XCTAssertFalse(clock.locked)
        clock.lockNow()
        XCTAssertFalse(clock.locked)
        clock.configure(everyReturn)
        XCTAssertFalse(clock.locked, "turning it on does not lock")
        clock.lockNow()
        XCTAssertTrue(clock.locked)
    }

    func testTheContinuousClockMovesForward() {
        let first = LockClock.now()
        XCTAssertGreaterThanOrEqual(LockClock.now(), first)
    }

    func testThePagesSettings() throws {
        let full = try XCTUnwrap(AppLock.parse(["scope": ["mail", "chat", "mail"], "relockAfterMs": 300_000, "blockScreenshots": true]))
        XCTAssertEqual(full.config, LockClock.Config(scope: ["mail", "chat"], relockAfterMs: 300_000))
        XCTAssertTrue(full.blockScreenshots)
        // The whole app covers every area; `on` without a scope locks the app; `on: false` is off.
        XCTAssertEqual(AppLock.parse(["scope": ["mail", "app"]])?.config.scope, ["app"])
        XCTAssertEqual(AppLock.parse(["on": true])?.config.scope, ["app"])
        XCTAssertEqual(AppLock.parse(["on": false, "scope": ["app"]])?.config.on, false)
        XCTAssertEqual(AppLock.parse([:])?.config, .off)
        XCTAssertNil(AppLock.parse(["scope": ["files"]]))
        XCTAssertNil(AppLock.parse(["scope": "app"]))
        XCTAssertNil(AppLock.parse(["scope": ["app"], "relockAfterMs": -1]))
        XCTAssertNil(AppLock.parse(["scope": ["app"], "relockAfterMs": AppLock.maxRelockMs + 1]))
    }

    func testTheCapabilitiesAnIPhoneHas() {
        // The secure layer black screenshots rest on still exists in this iOS.
        XCTAssertTrue(SecureHost.available)
        XCTAssertEqual(AppLock.capabilities["secureWindow"] as? Bool, true)
        XCTAssertEqual(AppLock.capabilities["deviceLockSignal"] as? Bool, false)
    }
}
