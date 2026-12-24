import AppIntents
import Foundation

/// The snapshot's file in the App Group folder: the one thing the app and the widget extension share.
/// An install without the group (the Sideloadly file) has no folder, and so no widgets.
struct WidgetStore {
    static let appGroup = "group.io.github.mrksrus.unihub.sideload"
    static let shared = WidgetStore(folder: FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup)?
        .appendingPathComponent("Widgets", isDirectory: true))

    let folder: URL?

    private var file: URL? { folder?.appendingPathComponent("snapshot.json") }

    func read() -> WidgetSnapshot? {
        guard let file, let data = try? Data(contentsOf: file) else { return nil }
        return try? JSONDecoder().decode(WidgetSnapshot.self, from: data)
    }

    func write(_ snapshot: WidgetSnapshot) {
        guard var folder, let file, let data = try? JSONEncoder().encode(snapshot) else { return }
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        // Calendar and task titles stay out of iCloud and computer backups, like the rest of the app's data.
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? folder.setResourceValues(values)
        // Readable while the iPhone is locked: iOS draws the widgets then too.
        try? data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    func remove() {
        if let file { try? FileManager.default.removeItem(at: file) }
    }
}

/// What a tap in a widget opens: unihub://widget/calendar?event=… and unihub://widget/todo?task=….
/// The app reads only the page and one id from it; the server is always the one it is connected to.
enum WidgetLink {
    static func url(_ kind: WidgetKind, id: String? = nil) -> URL {
        var link = URLComponents()
        link.scheme = "unihub"
        link.host = "widget"
        link.path = kind == .calendar ? "/calendar" : "/todo"
        if let id { link.queryItems = [URLQueryItem(name: kind == .calendar ? "event" : "task", value: id)] }
        return link.url ?? URL(fileURLWithPath: "/")
    }

    /// The page of the server a widget's link asks for ("/calendar?event=…"); nil for any other link.
    static func path(_ url: URL) -> String? {
        guard url.scheme?.lowercased() == "unihub", url.host?.lowercased() == "widget",
              let link = URLComponents(url: url, resolvingAgainstBaseURL: false),
              let name = ["/calendar": "event", "/todo": "task"][link.path] else { return nil }
        var page = URLComponents()
        page.path = link.path
        if let id = link.queryItems?.first(where: { $0.name == name })?.value, !id.isEmpty, id.count <= 64 {
            page.queryItems = [URLQueryItem(name: name, value: id)]
        }
        return page.string
    }
}

/// The ToDo widget's tick. The extension holds no session and makes no request, so the app has to do it: iOS
/// runs a plain widget intent in the extension's process, and one of this kind in the app's process without
/// opening the app.
struct TickIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Mark a task done"
    // Not offered in Shortcuts: it is the widget's own button.
    static let isDiscoverable = false

    /// What the app does with a tick; nil in the extension.
    @MainActor static var run: ((String) async -> Void)?

    @Parameter(title: "Task")
    var task: String

    init() {}

    init(task: String) {
        self.task = task
    }

    @MainActor
    func perform() async throws -> some IntentResult {
        await Self.run?(task)
        return .result()
    }
}
