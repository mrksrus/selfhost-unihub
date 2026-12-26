import Foundation

/// A file the page sends in pieces (`saveFileStart`, `saveFileChunk`, `saveFileEnd`), such as a chat file it
/// decrypted: written to a copy as it comes, each piece confirmed before the next, so a large file never sits in
/// memory. A failed, aborted or abandoned one is deleted, and one whose session ended is never handed on.
@MainActor
final class FileAssembly {
    struct Done {
        let file: URL
        let target: String
    }

    static let targets: Set<String> = ["save", "open", "share"]
    static let maxOpen = 4
    // The page waits at most a minute for each reply, so a file untouched for longer was given up.
    static let idleSeconds: TimeInterval = 120

    private struct Open {
        let handle: FileHandle
        let file: URL
        let target: String
        let token: SessionScope.Token
        var used: Date
    }

    private let scope: SessionScope
    private let root: URL
    private var open: [String: Open] = [:]

    init(scope: SessionScope, root: URL = FileCopies.root) {
        self.scope = scope
        self.root = root
    }

    func start(_ id: String, name: String, target: String, now: Date = Date()) -> Bool {
        expire(now)
        guard Self.targets.contains(target), open[id] == nil, open.count < Self.maxOpen,
              let file = try? FileCopies.newCopy(name, in: root) else { return false }
        guard FileManager.default.createFile(atPath: file.path, contents: nil), let handle = try? FileHandle(forWritingTo: file) else {
            FileCopies.delete(file)
            return false
        }
        open[id] = Open(handle: handle, file: file, target: target, token: scope.current, used: now)
        return true
    }

    func append(_ id: String, base64: String, now: Date = Date()) -> Bool {
        guard var entry = open[id] else { return false }
        guard let data = Data(base64Encoded: base64), (try? entry.handle.write(contentsOf: data)) != nil else {
            cancel(id)
            return false
        }
        entry.used = now
        open[id] = entry
        return true
    }

    func finish(_ id: String) -> Done? {
        guard let entry = open.removeValue(forKey: id) else { return nil }
        guard (try? entry.handle.close()) != nil, scope.isCurrent(entry.token) else {
            FileCopies.delete(entry.file)
            return nil
        }
        return Done(file: entry.file, target: entry.target)
    }

    func cancel(_ id: String) {
        guard let entry = open.removeValue(forKey: id) else { return }
        try? entry.handle.close()
        FileCopies.delete(entry.file)
    }

    func cancelAll() {
        for id in open.keys { cancel(id) }
    }

    private func expire(_ now: Date) {
        open.filter { now.timeIntervalSince($0.value.used) > Self.idleSeconds }.keys.forEach { cancel($0) }
    }
}
