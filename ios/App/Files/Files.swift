import QuickLook
import UIKit
import WebKit

/// The one native sheet for every file, and the three ways in: `fileAction` and `download` (a download ticket's
/// URL), the `saveFile*` pieces (data the page made), and the page's own downloads (WKDownload). Ticket fetches
/// carry no cookie and follow no redirect (AppConnection); ticket URLs are never logged.
@MainActor
final class Files: NSObject, WKDownloadDelegate {
    private let server: String
    private let scope: SessionScope
    private let assembly: FileAssembly
    private weak var controller: WebViewController?
    private weak var sheet: UIViewController?
    /// Goes up whenever the lock falls due: a file asked for before that is not shown after it.
    private var round = 0
    private var downloads: [ObjectIdentifier: (file: URL, token: SessionScope.Token, round: Int)] = [:]

    init(server: String, scope: SessionScope, controller: WebViewController) {
        self.server = server
        self.scope = scope
        self.controller = controller
        assembly = FileAssembly(scope: scope)
    }

    private static func failure(_ text: String) -> [String: Any] { ["ok": false, "error": text] }
    private static var failed: String { String(localized: "UniHub could not get the file. Try again.") }

    /// The bridge's file messages; nil for one that wants no answer.
    func handle(_ message: Bridge.Message) async -> [String: Any]? {
        let id = message.id ?? ""
        switch message.type {
        case "saveFileStart":
            return ["ok": !id.isEmpty && assembly.start(id, name: message.string("name"), target: message.fields["target"] as? String ?? "save")]
        case "saveFileChunk":
            return ["ok": assembly.append(id, base64: message.string("data"))]
        case "saveFileEnd":
            guard let done = assembly.finish(id) else { return ["ok": false] }
            if present(done.file, as: done.target) { return ["ok": true] }
            FileCopies.delete(done.file)
            return ["ok": false]
        case "saveFileAbort":
            assembly.cancel(id)
        case "fileAction":
            return await fetch(message.string("action"), message.string("url"), name: message.string("name"))
        case "download":
            // Nobody waits for an answer: a failure is said here.
            Task {
                let answer = await fetch("save", message.string("url"), name: message.string("name"))
                if answer["ok"] as? Bool != true {
                    tell(answer["error"] as? String ?? Self.failed)
                }
            }
        default:
            break
        }
        return nil
    }

    func close() {
        assembly.cancelAll()
    }

    /// The lock fell due or the session ended: the open file goes, with anything it opened (its share sheet),
    /// and a file still coming is not shown. Asked for afterwards, a file of an area that is not locked opens.
    func closeSheet() {
        round += 1
        assembly.cancelAll()
        sheet?.presentingViewController?.dismiss(animated: false)
    }

    // MARK: Tickets

    private func fetch(_ action: String, _ address: String, name: String) async -> [String: Any] {
        let url = URL(string: address)
        guard FileAssembly.targets.contains(action), FileCopies.isTicket(url, server: server), let url else {
            return Self.failure(String(localized: "UniHub opens only files of its own server."))
        }
        let token = scope.current, asked = round
        FileCopies.prune()
        var request = URLRequest(url: url, timeoutInterval: 60)
        request.setValue(Bridge.userAgent, forHTTPHeaderField: "User-Agent")
        let file: URL
        do {
            let (temporary, response) = try await AppConnection.urlSession.download(for: request)
            defer { try? FileManager.default.removeItem(at: temporary) }
            guard let http = response as? HTTPURLResponse, http.statusCode == 200 else {
                // The server's own sentence, as Android shows it.
                let error = (try? Data(contentsOf: temporary)).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }?["error"] as? String
                return Self.failure(error.flatMap { !$0.isEmpty && $0.count < 200 ? $0 : nil } ?? Self.failed)
            }
            file = try FileCopies.newCopy(name)
            do { try FileManager.default.moveItem(at: temporary, to: file) } catch {
                FileCopies.delete(file)
                throw error
            }
        } catch {
            return Self.failure(Self.failed)
        }
        // Signed out or locked while it came: the copy must not outlive the session, nor show over the lock.
        guard scope.isCurrent(token), asked == round, present(file, as: action) else {
            FileCopies.delete(file)
            return Self.failure(Self.failed)
        }
        return ["ok": true]
    }

    // MARK: The sheet

    /// Quick Look with Share and Save to Files; a type it cannot show goes straight to the share sheet.
    private func present(_ file: URL, as target: String) -> Bool {
        guard let controller, controller.view.window != nil, controller.filesAllowed else { return false }
        var top: UIViewController = controller
        while let presented = top.presentedViewController { top = presented }
        let sheet: UIViewController
        switch target {
        case "save":
            sheet = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
        case "open" where QLPreviewController.canPreview(file as NSURL):
            sheet = FilePreview(file)
        default:
            sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        }
        sheet.view.accessibilityIdentifier = "file-sheet"
        top.present(sheet, animated: true)
        self.sheet = sheet
        return true
    }

    private func tell(_ text: String) {
        guard let controller, controller.view.window != nil else { return }
        var top: UIViewController = controller
        while let presented = top.presentedViewController { top = presented }
        let alert = UIAlertController(title: nil, message: text, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: String(localized: "OK"), style: .default))
        top.present(alert, animated: true)
    }

    // MARK: The page's own downloads (a link with `download`, an attachment the server sends)

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String) async -> URL? {
        // An error page, such as an expired ticket's answer, is no file.
        guard (response as? HTTPURLResponse).map({ $0.statusCode < 400 }) ?? true, let file = try? FileCopies.newCopy(suggestedFilename) else {
            tell(Self.failed)
            return nil
        }
        downloads[ObjectIdentifier(download)] = (file, scope.current, round)
        return file
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let done = downloads.removeValue(forKey: ObjectIdentifier(download)) else { return }
        if !scope.isCurrent(done.token) || done.round != round || !present(done.file, as: "open") { FileCopies.delete(done.file) }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        let done = downloads.removeValue(forKey: ObjectIdentifier(download))
        if let done { FileCopies.delete(done.file) }
        // A download refused before it had a destination was said then.
        if done != nil || (error as NSError).code != NSURLErrorCancelled { tell(Self.failed) }
    }
}

/// Quick Look for one file; its own data source, which Quick Look holds only weakly.
private final class FilePreview: QLPreviewController, QLPreviewControllerDataSource {
    private let file: URL

    init(_ file: URL) {
        self.file = file
        super.init(nibName: nil, bundle: nil)
        dataSource = self
    }

    required init?(coder: NSCoder) { nil }

    func numberOfPreviewItems(in controller: QLPreviewController) -> Int { 1 }

    func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem { file as NSURL }
}
