#if DEBUG
import SwiftUI

/// UI tests only: both widgets in both sizes, drawn by the views the extension uses from a server answer in the
/// launch environment. iOS gives a test no way to read a widget on the Home Screen.
enum WidgetPreview {
    static func controller() -> UIViewController? {
        let environment = ProcessInfo.processInfo.environment
        guard let answer = environment["WIDGET_PREVIEW"] else { return nil }
        let now = environment["WIDGET_PREVIEW_NOW"].flatMap { ISO8601DateFormatter().date(from: $0) } ?? Date()
        let snapshot = WidgetSnapshot(status: Int(environment["WIDGET_PREVIEW_STATUS"] ?? "") ?? 200, body: Data(answer.utf8), at: now)
        let controller = UIHostingController(rootView: Screen(snapshot: snapshot, now: now))
        controller.overrideUserInterfaceStyle = .dark
        return controller
    }

    private struct Screen: View {
        let snapshot: WidgetSnapshot?
        let now: Date

        var body: some View {
            ScrollView {
                VStack(spacing: 20) {
                    ForEach([WidgetKind.calendar, .tasks], id: \.self) { kind in
                        ForEach([158.0, 354.0], id: \.self) { height in
                            WidgetBody(kind: kind, snapshot: snapshot, now: now)
                                .padding(16)
                                .frame(width: 338, height: height)
                                .background(Palette.page.color, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
                                .accessibilityElement(children: .contain)
                                .accessibilityIdentifier("\(kind.rawValue)-\(Int(height))")
                        }
                    }
                }
                .padding(.vertical, 24)
                .frame(maxWidth: .infinity)
            }
            .background(Color(white: 0.11))
        }
    }
}
#endif
