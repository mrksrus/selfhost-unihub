import Foundation

/// The app's temporary copies of files: one folder each, so two copies of one name never meet. A copy is kept
/// six hours (the app a file went to may read it later), and all go when the session ends.
enum FileCopies {
    static let ticketPath = "/api/files/tickets/"
    static let maxAge: TimeInterval = 6 * 60 * 60
    // Room for a name of 255 bytes of UTF-8, less what another app may add.
    static let maxNameBytes = 240

    static var root: URL { FileManager.default.temporaryDirectory.appendingPathComponent("files", isDirectory: true) }

    /// Where a new copy named `name` (made safe) goes; its folder exists, the file not yet.
    static func newCopy(_ name: String, in root: URL = root) throws -> URL {
        let folder = root.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder.appendingPathComponent(safeName(name))
    }

    static func delete(_ copy: URL) {
        try? FileManager.default.removeItem(at: copy.deletingLastPathComponent())
    }

    static func removeAll(in root: URL = root) {
        try? FileManager.default.removeItem(at: root)
    }

    static func prune(in root: URL = root, now: Date = Date()) {
        let folders = (try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: [.creationDateKey])) ?? []
        for folder in folders {
            let made = (try? folder.resourceValues(forKeys: [.creationDateKey]))?.creationDate ?? .distantPast
            if now.timeIntervalSince(made) > maxAge { try? FileManager.default.removeItem(at: folder) }
        }
    }

    /// A name that is one file in its folder: no path, no control or direction characters, not hidden, not empty,
    /// at most `maxNameBytes`, cut before its extension.
    static func safeName(_ name: String) -> String {
        let refused = CharacterSet(charactersIn: "\\/:*?\"<>|").union(.controlCharacters)
        var text = String(String.UnicodeScalarView(name.unicodeScalars.map { refused.contains($0) ? "_" : $0 }))
            .trimmingCharacters(in: .whitespacesAndNewlines)
        while text.hasPrefix(".") { text.removeFirst() }
        if text.isEmpty { text = "download" }
        guard text.utf8.count > maxNameBytes else { return text }
        let ext = (text as NSString).pathExtension
        let ending = !ext.isEmpty && ext.utf8.count <= 16 ? "." + ext : ""
        var stem = ""
        for character in text.dropLast(ending.count) {
            if stem.utf8.count + character.utf8.count + ending.utf8.count > maxNameBytes { break }
            stem.append(character)
        }
        return stem.trimmingCharacters(in: .whitespaces) + ending
    }

    /// Whether `url` is a download ticket of `server` with nothing that could make it another address:
    /// no user, query or fragment, and the raw path compared, so `%2F` or `..` cannot alias it.
    static func isTicket(_ url: URL?, server: String) -> Bool {
        guard let url, ServerAddress.sameOrigin(server, url), let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
              parts.user == nil, parts.password == nil, parts.query == nil, parts.fragment == nil,
              parts.percentEncodedPath.hasPrefix(ticketPath) else { return false }
        let token = parts.percentEncodedPath.dropFirst(ticketPath.count)
        return token.count == 43 && token.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-" || $0 == "_") }
    }
}
