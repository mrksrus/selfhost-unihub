import Foundation

/// When the app lock asks again: the rules of AppLock without UIKit, so the unit tests run them.
/// Times are milliseconds of a continuous clock: it counts while the iPhone sleeps, and changing
/// the phone's clock cannot skip the lock. A new process starts locked while the lock is on.
/// Only "did enter background" counts as away: the Face ID sheet makes the app inactive, not hidden.
struct LockClock {
    struct Config: Equatable {
        /// Areas locked: empty is off, `app` the whole app, otherwise module ids.
        var scope: [String]
        /// Time away before it asks again; 0 asks every time UniHub opens.
        var relockAfterMs: Int64

        var on: Bool { !scope.isEmpty }

        static let off = Config(scope: [], relockAfterMs: 60_000)
    }

    private(set) var config: Config
    /// Locked as far as the app knows: since a start or a return that was due, until an unlock.
    private(set) var locked: Bool
    /// No unlock happened in this process yet.
    private(set) var freshProcess = true
    private(set) var authenticatedAt: Int64?
    /// The last time away, measured when the app came back.
    private(set) var lastAwayMs: Int64?
    private var leftAt: Int64?
    /// The page has not said yet what it locks on this server (it was a browser here before): it may have a lock of its own.
    private var unset: Bool

    /// `config` is nil where the page never set one.
    init(_ config: Config?) {
        self.config = config ?? .off
        locked = self.config.on
        unset = config == nil
    }

    /// Whether the page has to ask before it shows what it locks.
    var due: Bool { locked || unset }

    private static let start = ContinuousClock.now

    static func now() -> Int64 {
        let elapsed = (ContinuousClock.now - start).components
        return elapsed.seconds * 1000 + elapsed.attoseconds / 1_000_000_000_000_000
    }

    /// Turning the lock on does not lock (the page just confirmed it); turning it off unlocks. The page's first
    /// settings lock until it has asked, or says it is open.
    mutating func configure(_ next: Config) {
        config = next
        if !next.on { locked = false } else if unset { locked = true }
        unset = false
    }

    mutating func left(_ now: Int64) {
        if leftAt == nil { leftAt = now }
    }

    /// Back on screen. Measures the time away once per absence; true when this locked the app.
    mutating func returned(_ now: Int64) -> Bool {
        guard let from = leftAt else { return false }
        leftAt = nil
        let away = max(0, now - from)
        lastAwayMs = away
        guard config.on, !locked, config.relockAfterMs == 0 || away > config.relockAfterMs else { return false }
        locked = true
        return true
    }

    /// Face ID, the phone's passcode or the page's own PIN.
    mutating func unlocked(_ now: Int64) {
        locked = false
        unset = false
        freshProcess = false
        authenticatedAt = now
    }

    /// The page locked itself ("Lock now", a sign-out).
    mutating func lockNow() {
        if config.on { locked = true }
    }
}
