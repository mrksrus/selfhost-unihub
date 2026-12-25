import SwiftUI
import WidgetKit

@main
struct UniHubWidgets: WidgetBundle {
    var body: some Widget {
        CalendarWidget()
        TasksWidget()
    }
}

struct CalendarWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "calendar", provider: SnapshotProvider(kind: .calendar)) { entry in
            SnapshotView(kind: .calendar, entry: entry)
        }
        .configurationDisplayName("Calendar")
        .description("What is coming in the next 14 days.")
        .supportedFamilies([.systemMedium, .systemLarge])
    }
}

struct TasksWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "tasks", provider: SnapshotProvider(kind: .tasks)) { entry in
            SnapshotView(kind: .tasks, entry: entry)
        }
        .configurationDisplayName("ToDo")
        .description("Your open tasks, ticked off from the Home Screen.")
        .supportedFamilies([.systemMedium, .systemLarge])
    }
}

struct SnapshotEntry: TimelineEntry {
    let date: Date
    let snapshot: WidgetSnapshot?
}

struct SnapshotView: View {
    let kind: WidgetKind
    let entry: SnapshotEntry

    var body: some View {
        WidgetBody(kind: kind, snapshot: entry.snapshot, now: entry.date)
            .containerBackground(Palette.page.color, for: .widget)
            .widgetURL(WidgetLink.url(kind))
    }
}

/// Reads the snapshot the app wrote and nothing else: no cookie, no request. The timeline walks through the
/// snapshot's days by itself; the app reloads it whenever it writes or removes the snapshot.
struct SnapshotProvider: TimelineProvider {
    let kind: WidgetKind

    func placeholder(in context: Context) -> SnapshotEntry {
        SnapshotEntry(date: .now, snapshot: WidgetSnapshot.sample(at: .now))
    }

    func getSnapshot(in context: Context, completion: @escaping (SnapshotEntry) -> Void) {
        // The widget gallery shows the person's own widget, or made-up rows before UniHub has been opened.
        completion(SnapshotEntry(date: .now, snapshot: WidgetStore.shared.read() ?? (context.isPreview ? WidgetSnapshot.sample(at: .now) : nil)))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<SnapshotEntry>) -> Void) {
        let snapshot = WidgetStore.shared.read(), now = Date()
        let moments = snapshot?.timeline(kind, from: now) ?? [now]
        completion(Timeline(entries: moments.map { SnapshotEntry(date: $0, snapshot: snapshot) }, policy: .never))
    }
}

extension WidgetSnapshot {
    /// Made-up rows for the placeholder and the widget gallery.
    static func sample(at now: Date) -> WidgetSnapshot {
        var sample = WidgetSnapshot(state: .ready, generatedAt: now)
        sample.timeZone = TimeZone.current.identifier
        let titles = [String(localized: "Team meeting"), String(localized: "Lunch"), String(localized: "Dentist")]
        let colors = ["#3b82f6", "#22c55e", "#f59e0b"]
        let hour = Calendar.current.dateInterval(of: .hour, for: now)?.end ?? now
        sample.events = titles.indices.map { index in
            let start = hour.addingTimeInterval(Double(index) * 2 * 3600)
            return Event(id: "sample-\(index)", title: titles[index], start: start, end: start.addingTimeInterval(3600), allDay: false, color: colors[index])
        }
        sample.tasks = [String(localized: "Water the plants"), String(localized: "Book the train"), String(localized: "Call the plumber")].enumerated().map {
            Task(id: "sample-\($0.offset)", title: $0.element, dateText: nil, overdue: false, canTick: false)
        }
        sample.openTasks = sample.tasks.count
        return sample
    }
}
