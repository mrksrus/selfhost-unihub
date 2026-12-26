import AppIntents
import SwiftUI
import WidgetKit

/// A widget's content: a small UniHub page with its header, its rows or one line, and one note under the rows.
/// The extension draws it; debug builds of the app draw it too, for the UI tests' pictures.
struct WidgetBody: View {
    let kind: WidgetKind
    let snapshot: WidgetSnapshot?
    let now: Date

    var body: some View {
        // Larger text has no room: the rows are cut to the widget's height, never clipped.
        WidgetContent(kind: kind, snapshot: snapshot, now: now)
            .dynamicTypeSize(...DynamicTypeSize.xxLarge)
    }
}

private struct WidgetContent: View {
    let kind: WidgetKind
    let snapshot: WidgetSnapshot?
    let now: Date
    // Every size follows the person's text size by this one factor.
    @ScaledMetric(relativeTo: .subheadline) private var scale: CGFloat = 1
    @Environment(\.widgetRenderingMode) private var rendering

    private var text: Color { Palette.text.color }
    private var muted: Color { Palette.muted.color }
    // In the tinted and clear looks iOS draws every shape in one colour: a filled shape would swallow its text.
    private var filled: Bool { rendering == .fullColor }

    private var line: WidgetLine? {
        guard let snapshot else { return .signedOut }
        return snapshot.line(kind, at: now)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 4 * scale) {
            HStack(alignment: .firstTextBaseline) {
                (kind == .calendar ? Text("Calendar") : Text("ToDo"))
                    .font(.system(size: 15 * scale, weight: .semibold))
                    .foregroundStyle(text)
                Spacer(minLength: 8)
                side
                    .font(.system(size: 12 * scale))
                    .monospacedDigit()
                    .foregroundStyle(muted)
            }
            .lineLimit(1)
            if let line {
                lineView(line)
            } else if let snapshot {
                GeometryReader { space in
                    let metrics = WidgetMetrics(row: 34 * scale, day: 18 * scale, nothingToday: 24 * scale)
                    VStack(alignment: .leading, spacing: 0) {
                        ForEach(Array(snapshot.rows(kind, at: now, height: space.size.height, metrics: metrics).enumerated()), id: \.offset) { item in
                            rowView(item.element)
                        }
                    }
                }
                if let note = snapshot.note(kind, at: now) {
                    noteText(note)
                        .font(.system(size: 11 * scale))
                        .foregroundStyle(muted)
                        .lineLimit(2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }

    private var side: Text {
        switch kind {
        case .calendar:
            return Text(verbatim: day(now))
        case .tasks:
            let open = snapshot?.state == .ready ? snapshot?.openTasks ?? 0 : 0
            return open > 0 ? Text("\(open) open") : Text(verbatim: "")
        }
    }

    private func day(_ date: Date) -> String {
        date.formatted(Date.FormatStyle(timeZone: snapshot?.zone ?? .current).weekday(.abbreviated).day().month(.abbreviated))
    }

    // MARK: Rows

    @ViewBuilder
    private func rowView(_ row: WidgetRow) -> some View {
        switch row {
        case .nothingToday:
            Text("Nothing today")
                .font(.system(size: 13 * scale))
                .foregroundStyle(muted)
                .frame(height: 24 * scale)
        case .day(.tomorrow):
            dayLine(Text("Tomorrow"))
        case .day(.date(let date)):
            dayLine(Text(verbatim: day(date)))
        case .event(let event, let start, let end):
            Link(destination: WidgetLink.url(.calendar, id: event.id)) {
                HStack(spacing: 0) {
                    VStack(alignment: .leading, spacing: 0) {
                        (start.map { Text(verbatim: $0) } ?? Text("All day"))
                            .font(.system(size: 12 * scale, weight: .medium))
                            .foregroundStyle(text)
                            .minimumScaleFactor(0.75)
                        if let end {
                            Text(verbatim: end)
                                .font(.system(size: 11 * scale))
                                .foregroundStyle(muted)
                        }
                    }
                    .monospacedDigit()
                    .frame(width: 44 * scale, alignment: .leading)
                    RoundedRectangle(cornerRadius: 1.5)
                        .fill(Palette.calendar(event.color))
                        .frame(width: 3, height: 26 * scale)
                        .padding(.leading, 4)
                        .padding(.trailing, 10)
                    (event.title.isEmpty ? Text("Event") : Text(verbatim: event.title))
                        .font(.system(size: 14 * scale, weight: .medium))
                        .foregroundStyle(text)
                    Spacer(minLength: 0)
                }
                .lineLimit(1)
                .frame(height: 34 * scale)
            }
        case .task(let task):
            taskRow(task)
        }
    }

    private func dayLine(_ label: Text) -> some View {
        label
            .font(.system(size: 12 * scale, weight: .medium))
            .foregroundStyle(muted)
            .lineLimit(1)
            .frame(height: 18 * scale, alignment: .bottom)
    }

    private func taskRow(_ task: WidgetSnapshot.Task) -> some View {
        HStack(spacing: 0) {
            if task.canTick {
                Toggle(isOn: false, intent: TickIntent(task: task.id)) { EmptyView() }
                    .toggleStyle(TickStyle(scale: scale, filled: filled))
                    .accessibilityLabel(Text("Mark done: \(task.title ?? String(localized: "Task"))"))
            } else {
                // A list the person only reads, or titles hidden: no tick here.
                Circle()
                    .strokeBorder(Palette.faint.color, lineWidth: 1.5)
                    .frame(width: 20 * scale, height: 20 * scale)
                    .frame(width: 32 * scale, alignment: .leading)
                    .accessibilityHidden(true)
            }
            Link(destination: WidgetLink.url(.tasks, id: task.id)) {
                VStack(alignment: .leading, spacing: 0) {
                    (task.title.map { Text(verbatim: $0) } ?? Text("Task"))
                        .font(.system(size: 14 * scale, weight: .medium))
                        .foregroundStyle(text)
                    if let when = task.dateText {
                        (task.overdue ? Text("Overdue · \(when)") : Text(verbatim: when))
                            .font(.system(size: 11 * scale))
                            .monospacedDigit()
                            .foregroundStyle(task.overdue ? Palette.warning.color : muted)
                    }
                }
                .lineLimit(1)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .frame(height: 34 * scale)
    }

    // MARK: One line instead of the rows, and the note under them

    private func lineView(_ line: WidgetLine) -> some View {
        VStack(spacing: 12 * scale) {
            lineText(line)
                .font(.system(size: 14 * scale))
                .foregroundStyle(muted)
                .multilineTextAlignment(.center)
            if line.opens {
                // The whole widget opens UniHub; this says so.
                Text("Open UniHub")
                    .font(.system(size: 13 * scale, weight: .semibold))
                    .foregroundStyle(filled ? Color.white : text)
                    .padding(.horizontal, 14 * scale)
                    .frame(height: 30 * scale)
                    .background {
                        if filled { Capsule().fill(Palette.accent.color) } else { Capsule().strokeBorder(text, lineWidth: 1) }
                    }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func lineText(_ line: WidgetLine) -> Text {
        switch line {
        case .signedOut:
            return kind == .calendar ? Text("Open UniHub and sign in to see your calendar.") : Text("Open UniHub and sign in to see your tasks.")
        case .moduleOff: return Text("Calendar is turned off.")
        case .twoFactor: return Text("Set up two-factor sign-in to see this.")
        case .appLock: return Text("Turn on the app lock to see this.")
        case .refused: return Text("UniHub cannot show this now.")
        case .browser: return Text("Widgets need UniHub 0.44 or later on the server.")
        case .nothing: return kind == .calendar ? Text("Nothing in the next 14 days.") : Text("No open tasks.")
        case .outdated(let date): return Text("Last updated on \(day(date)). Open UniHub to update.")
        }
    }

    private func noteText(_ note: WidgetNote) -> Text {
        switch note {
        case .tickFailed: return Text("That task could not be marked done. Open UniHub to check it.")
        case .stale(let date): return Text("Last updated on \(day(date)). Open UniHub to update.")
        case .titlesHidden: return Text("Titles are hidden, as in notifications.")
        }
    }
}

/// The ToDo page's done circle. It fills at once when tapped; the list follows when the server has answered.
private struct TickStyle: ToggleStyle {
    let scale: CGFloat
    let filled: Bool

    func makeBody(configuration: Configuration) -> some View {
        ZStack {
            if configuration.isOn {
                if filled { Circle().fill(Palette.accent.color) } else { Circle().strokeBorder(Palette.text.color, lineWidth: 1.5) }
                Image(systemName: "checkmark")
                    .font(.system(size: 10 * scale, weight: .bold))
                    .foregroundStyle(filled ? Color.white : Palette.text.color)
            } else {
                Circle().strokeBorder(Palette.muted.color, lineWidth: 1.5)
            }
        }
        .frame(width: 20 * scale, height: 20 * scale)
        .frame(width: 32 * scale, height: 34 * scale, alignment: .leading)
        .contentShape(Rectangle())
    }
}
