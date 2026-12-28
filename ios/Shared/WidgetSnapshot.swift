import Foundation

enum WidgetKind: String {
    case calendar, tasks
}

/// What the widgets show: the server's GET /api/widgets answer (api/src/contracts/widgets.ts), already cut to
/// its `detail`, or why there is nothing. The app writes it; the extension only reads it.
struct WidgetSnapshot: Codable, Equatable {
    enum State: String, Codable {
        case ready
        /// The server refused: Calendar is off, two-factor sign-in or the app lock is required, or another reason.
        case moduleOff, twoFactor, appLock, refused
        /// A server that does not announce `ios`: the app is a browser there.
        case browser
    }

    struct Event: Codable, Equatable {
        var id: String
        var title: String
        var start: Date
        var end: Date
        var allDay: Bool
        var color: String
    }

    struct Task: Codable, Equatable {
        var id: String
        /// nil when titles are hidden.
        var title: String?
        var dateText: String?
        var overdue: Bool
        var canTick: Bool
    }

    var state: State
    var titlesHidden = false
    var events: [Event] = []
    var tasks: [Task] = []
    /// Every open task, also those beyond the listed ones.
    var openTasks = 0
    var timeZone = "UTC"
    var generatedAt: Date
    /// The last tick was refused or could not be sent; the next refresh without a tick clears it.
    var tickFailed = false

    /// From the server's answer; nil for an answer that says nothing about the widgets (a server error), which keeps what is shown.
    init?(status: Int, body: Data, at now: Date = Date()) {
        let fields = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any] ?? [:]
        guard status == 200 else {
            guard status == 403 else { return nil }
            switch fields["code"] as? String {
            case "MODULE_DISABLED": self.init(state: .moduleOff, generatedAt: now)
            case "TWO_FACTOR_REQUIRED": self.init(state: .twoFactor, generatedAt: now)
            case "APP_LOCK_REQUIRED": self.init(state: .appLock, generatedAt: now)
            default: self.init(state: .refused, generatedAt: now)
            }
            return
        }
        guard let agenda = fields["agenda"] as? [[String: Any]], let open = fields["tasks"] as? [[String: Any]] else { return nil }
        self.init(state: .ready, generatedAt: (fields["generated_at"] as? String).flatMap(Self.date) ?? now)
        titlesHidden = fields["detail"] as? String == "none"
        timeZone = fields["time_zone"] as? String ?? "UTC"
        events = agenda.compactMap { item in
            guard let id = item["id"] as? String, let start = (item["start_time"] as? String).flatMap(Self.date),
                  let end = (item["end_time"] as? String).flatMap(Self.date) else { return nil }
            return Event(id: id, title: item["title"] as? String ?? "", start: start, end: end,
                         allDay: item["all_day"] as? Bool ?? false, color: item["color"] as? String ?? "")
        }
        tasks = open.compactMap { item in
            guard let id = item["id"] as? String else { return nil }
            // Titles stay out of the file when the server hides them, whatever else it sent.
            return Task(id: id, title: titlesHidden ? nil : item["title"] as? String, dateText: item["date_text"] as? String,
                        overdue: item["overdue"] as? Bool ?? false, canTick: !titlesHidden && item["can_tick"] as? Bool ?? false)
        }
        openTasks = tasks.count + (fields["more_tasks"] as? Int ?? 0)
    }

    init(state: State, generatedAt: Date) {
        self.state = state
        self.generatedAt = generatedAt
    }

    private static func date(_ text: String) -> Date? {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = formatter.date(from: text) { return date }
        formatter.formatOptions = [.withInternetDateTime]
        return formatter.date(from: text)
    }
}

// MARK: What a widget shows at a moment

/// One line of a widget's list.
enum WidgetRow: Equatable {
    enum Day: Equatable {
        case tomorrow
        /// The start of a later day.
        case date(Date)
    }

    /// Before the first event when today has none.
    case nothingToday
    /// Above the first event of a day after today; today's events have no line above them.
    case day(Day)
    /// `start` is nil for an all-day event; `end` when it differs from the start.
    case event(WidgetSnapshot.Event, start: String?, end: String?)
    case task(WidgetSnapshot.Task)
}

/// The one line a widget shows instead of its list.
enum WidgetLine: Equatable {
    /// No snapshot: signed out, another server, or UniHub was never opened.
    case signedOut
    case moduleOff, twoFactor, appLock, refused, browser
    /// Nothing in the next 14 days, or no open task.
    case nothing
    /// Nothing left to show of a snapshot older than a day.
    case outdated(Date)

    /// Whether "Open UniHub" stands under it.
    var opens: Bool { self != .nothing }
}

/// The one line under a widget's list.
enum WidgetNote: Equatable {
    case tickFailed
    case stale(Date)
    case titlesHidden
}

/// The heights the rows are fitted into, in points.
struct WidgetMetrics {
    var row = 34.0
    var day = 18.0
    var nothingToday = 24.0
}

extension WidgetSnapshot {
    static let staleAfter: TimeInterval = 24 * 60 * 60

    var zone: TimeZone { TimeZone(identifier: timeZone) ?? .current }

    private var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        return calendar
    }

    /// The ToDo widget shows the server's due words ("Today", "Tomorrow"), so it is old from the next midnight.
    func staleFrom(_ kind: WidgetKind) -> Date {
        let dayOld = generatedAt.addingTimeInterval(Self.staleAfter)
        guard kind == .tasks, let midnight = dayStart(1, after: generatedAt) else { return dayOld }
        return min(midnight, dayOld)
    }

    /// When the day `days` after `date`'s begins: at one o'clock where the clocks skip midnight, and only then.
    private func dayStart(_ days: Int, after date: Date) -> Date? {
        calendar.date(byAdding: .day, value: days, to: calendar.startOfDay(for: date)).map(calendar.startOfDay)
    }

    func isStale(_ kind: WidgetKind, at now: Date) -> Bool { now >= staleFrom(kind) }

    // An all-day date is stored at UTC midnight: the same day in the person's zone, not the same moment.
    private func shown(_ date: Date, allDay: Bool) -> Date {
        guard allDay else { return date }
        var utc = Calendar(identifier: .gregorian)
        utc.timeZone = TimeZone(secondsFromGMT: 0) ?? zone
        return calendar.date(from: utc.dateComponents([.year, .month, .day, .hour, .minute, .second], from: date)) ?? date
    }

    private func span(_ event: Event) -> (start: Date, end: Date) {
        let start = shown(event.start, allDay: event.allDay), end = shown(event.end, allDay: event.allDay)
        guard event.allDay else { return (start, end) }
        // An all-day event lasts to the end of its day at least, however its end is stored.
        let dayEnd = dayStart(1, after: start) ?? end
        return (start, max(end, dayEnd))
    }

    /// The events not yet over at `now`, each under its day; one that began earlier and still goes on is today's.
    /// Sorted by day, all-day first, then by start.
    func agenda(at now: Date) -> [(day: Date, event: Event)] {
        let today = calendar.startOfDay(for: now)
        return events.compactMap { event -> (day: Date, start: Date, event: Event)? in
            let (start, end) = span(event)
            guard end > now else { return nil }
            return (max(calendar.startOfDay(for: start), today), start, event)
        }
        .sorted { ($0.day, $0.event.allDay ? 0 : 1, $0.start) < ($1.day, $1.event.allDay ? 0 : 1, $1.start) }
        .map { ($0.day, $0.event) }
    }

    func line(_ kind: WidgetKind, at now: Date) -> WidgetLine? {
        switch state {
        case .ready: break
        case .moduleOff: return .moduleOff
        case .twoFactor: return .twoFactor
        case .appLock: return .appLock
        case .refused: return .refused
        case .browser: return .browser
        }
        guard kind == .calendar ? agenda(at: now).isEmpty : tasks.isEmpty else { return nil }
        return isStale(kind, at: now) ? .outdated(generatedAt) : .nothing
    }

    func note(_ kind: WidgetKind, at now: Date) -> WidgetNote? {
        if kind == .tasks && tickFailed { return .tickFailed }
        if isStale(kind, at: now) { return .stale(generatedAt) }
        return titlesHidden ? .titlesHidden : nil
    }

    /// The rows that fit into `height`, never ending on a day's line.
    func rows(_ kind: WidgetKind, at now: Date, height: Double, metrics: WidgetMetrics = WidgetMetrics()) -> [WidgetRow] {
        guard state == .ready else { return [] }
        guard kind == .calendar else { return tasks.prefix(max(0, Int(height / metrics.row))).map { .task($0) } }
        let items = agenda(at: now), today = calendar.startOfDay(for: now)
        guard let first = items.first else { return [] }
        let time = DateFormatter()
        time.locale = Locale(identifier: "en_US_POSIX")
        time.timeZone = zone
        // The server writes a task's time this way; both widgets agree.
        time.dateFormat = "HH:mm"
        var rows: [WidgetRow] = [], used = 0.0, current = today
        if first.day != today {
            rows.append(.nothingToday)
            used += metrics.nothingToday
        }
        for (day, event) in items {
            let needed = metrics.row + (day == current ? 0 : metrics.day)
            guard used + needed <= height else { break }
            if day != current {
                rows.append(.day(calendar.dateComponents([.day], from: today, to: day).day == 1 ? .tomorrow : .date(day)))
                current = day
            }
            let start = event.allDay ? nil : time.string(from: event.start)
            let end = event.allDay || event.end == event.start ? nil : time.string(from: event.end)
            rows.append(.event(event, start: start, end: end))
            used += needed
        }
        return rows
    }

    /// When the widget changes by itself: each midnight of the 14 days (the days move up), each event's end
    /// (it leaves the list) and the moment the snapshot is old.
    func timeline(_ kind: WidgetKind, from now: Date) -> [Date] {
        var dates: Set<Date> = [staleFrom(kind)]
        if kind == .calendar && state == .ready {
            for event in events { dates.insert(span(event).end) }
            for days in 1...15 {
                if let midnight = dayStart(days, after: now) { dates.insert(midnight) }
            }
        }
        return [now] + dates.filter { $0 > now }.sorted()
    }
}
