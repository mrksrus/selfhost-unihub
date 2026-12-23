import SwiftUI
import WidgetKit

@main
struct UniHubWidgets: WidgetBundle {
    var body: some Widget {
        InstalledWidget()
    }
}

struct InstalledWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "installed", provider: FixedProvider()) { _ in
            VStack(alignment: .leading, spacing: 4) {
                Text("The UniHub widget is installed.")
                Text(BuildInfo.summary)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            .containerBackground(.background, for: .widget)
        }
        .configurationDisplayName("UniHub")
        .description("Shows that the UniHub widget is installed.")
        .supportedFamilies([.systemSmall])
    }
}

struct FixedEntry: TimelineEntry {
    let date: Date
}

struct FixedProvider: TimelineProvider {
    func placeholder(in context: Context) -> FixedEntry {
        FixedEntry(date: .now)
    }

    func getSnapshot(in context: Context, completion: @escaping (FixedEntry) -> Void) {
        completion(FixedEntry(date: .now))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<FixedEntry>) -> Void) {
        completion(Timeline(entries: [FixedEntry(date: .now)], policy: .never))
    }
}
