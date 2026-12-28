import Foundation
import Network

/// A small HTTP server on the simulator's loopback that stands in for a UniHub server: path → page.
final class StubServer {
    struct Page {
        let type: String
        let body: String
        /// Answered "Not found" when the request carries a cookie: a download ticket is fetched without one.
        var refusesCookies = false
        /// While held, its headers go at once and its body a byte every 10 s: a file still coming, which the app's
        /// fetch does not give up on.
        var trickles = false
    }

    /// Paths whose answer waits until the test lets it through: the page's next step follows what the test has
    /// seen, not a clock that a slow simulator outruns.
    final class Gate {
        private let lock = NSLock()
        private var held: Set<String>
        private var heard: [String: String] = [:]

        init(_ held: Set<String>) { self.held = held }

        func hold(_ path: String) { lock.lock(); held.insert(path); lock.unlock() }
        func open(_ path: String) { lock.lock(); held.remove(path); lock.unlock() }

        /// The query of the last request for `path`: what the page told the stub.
        func query(_ path: String) -> String? {
            lock.lock()
            defer { lock.unlock() }
            return heard[path]
        }

        func forget(_ path: String) { lock.lock(); heard[path] = nil; lock.unlock() }
        fileprivate func asked(_ path: String, query: String) { lock.lock(); heard[path] = query; lock.unlock() }

        fileprivate func isHeld(_ path: String) -> Bool {
            lock.lock()
            defer { lock.unlock() }
            return held.contains(path)
        }
    }

    /// The next request for the page at / gets a proxy's bare 502 page, as while the server restarts.
    static var badGatewayOnce = false

    private let listener: NWListener
    let port: UInt16
    let gate: Gate

    var origin: String { "http://localhost:\(port)" }

    init(_ pages: [String: Page], held: Set<String> = []) throws {
        let gate = Gate(held)
        let queue = DispatchQueue(label: "stub-server")
        let parameters = NWParameters.tcp
        parameters.requiredInterfaceType = .loopback
        let listener = try NWListener(using: parameters, on: .any)
        let ready = DispatchSemaphore(value: 0)
        listener.stateUpdateHandler = { state in
            switch state {
            case .ready, .failed, .cancelled: ready.signal()
            default: break
            }
        }
        listener.newConnectionHandler = { connection in
            connection.start(queue: queue)
            StubServer.answer(connection, pages: pages, gate: gate, received: Data())
        }
        listener.start(queue: queue)
        _ = ready.wait(timeout: .now() + 10)
        guard let port = listener.port?.rawValue, port != 0 else {
            listener.cancel()
            throw URLError(.cannotConnectToHost)
        }
        self.listener = listener
        self.port = port
        self.gate = gate
    }

    func stop() {
        listener.cancel()
    }

    private static func answer(_ connection: NWConnection, pages: [String: Page], gate: Gate, received: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { data, _, isComplete, error in
            var request = received
            if let data { request.append(data) }
            guard let end = request.range(of: Data("\r\n\r\n".utf8)) else {
                if isComplete || error != nil { connection.cancel() } else { StubServer.answer(connection, pages: pages, gate: gate, received: request) }
                return
            }
            let head = String(decoding: request[request.startIndex..<end.lowerBound], as: UTF8.self)
            let target = head.split(separator: " ").dropFirst().first.map(String.init) ?? "/"
            let path = target.split(separator: "?").first.map(String.init) ?? target
            gate.asked(path, query: target.split(separator: "?", maxSplits: 1).dropFirst().first.map(String.init) ?? "")
            let cookie = head.lowercased().contains("\r\ncookie:")
            let page = pages[path].flatMap { $0.refusesCookies && cookie ? nil : $0 }
            let badGateway = path == "/" && StubServer.badGatewayOnce
            if badGateway { StubServer.badGatewayOnce = false }
            let body = Data((badGateway ? "<html><body><h1>502 Bad Gateway</h1></body></html>" : page?.body ?? "Not found").utf8)
            let status = badGateway ? "502 Bad Gateway" : page == nil ? "404 Not Found" : "200 OK"
            let response = "HTTP/1.1 \(status)\r\nContent-Type: \(badGateway ? "text/html" : page?.type ?? "text/plain")\r\n"
                + "Content-Length: \(body.count)\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
            let reply = Data(response.utf8) + body
            let trickles = page?.trickles == true && gate.isHeld(path)
            var sent = 0
            if trickles {
                sent = reply.count - body.count
                connection.send(content: reply.subdata(in: 0..<sent), completion: .contentProcessed { _ in })
            }
            func send() {
                guard gate.isHeld(path) else {
                    connection.send(content: reply.subdata(in: sent..<reply.count), completion: .contentProcessed { _ in connection.cancel() })
                    return
                }
                let byte = trickles && sent < reply.count - 1
                if byte {
                    connection.send(content: reply.subdata(in: sent..<sent + 1), completion: .contentProcessed { _ in })
                    sent += 1
                }
                DispatchQueue.global().asyncAfter(deadline: .now() + (byte ? 10 : 0.2), execute: send)
            }
            send()
        }
    }
}

extension StubServer {
    static let ticket = "/api/files/tickets/" + String(repeating: "t", count: 43)
    static let slowTicket = "/api/files/tickets/" + String(repeating: "s", count: 43)

    /// Held until the test opens them: the page releases the lock's cover, or sends its notification, only after that.
    static let release = "/release"
    static let notify = "/notify"
    /// The page tells the stub its file line too: the file sheet hides the page from accessibility.
    static let said = "/said"

    /// A 0.44 server whose page drives the native parts: lock, files, notifications. The cover's release, the
    /// notification and the slow file are held until the test opens them.
    static func native() throws -> StubServer {
        try StubServer([
            "/api/version": Page(type: "application/json", body: #"{"app":"unihub","server":"0.44.0","protocol":1,"features":[],"android":null,"ios":{"minApp":"0.44.0"}}"#),
            "/": Page(type: "text/html; charset=utf-8", body: nativePage),
            ticket: Page(type: "text/plain", body: "A made-up file behind a ticket.", refusesCookies: true),
            slowTicket: Page(type: "text/plain", body: "A made-up file that comes slowly.", trickles: true),
            release: Page(type: "text/plain", body: "release"),
            notify: Page(type: "text/plain", body: "notify"),
            said: Page(type: "text/plain", body: "heard"),
        ], held: [release, notify, slowTicket])
    }

    // Each button asks the app and writes its answer into a line the test reads.
    private static let nativePage = """
    <!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Stub</title></head>
    <body><h1>Native parts</h1>
    <button id="lockon">lock on</button> <button id="maillock">mail lock, slow file</button>
    <button id="chunks">file in pieces</button> <button id="ticket">file by ticket</button>
    <button id="notifyon">notifications on</button> <button id="change">change server</button>
    <p id="state">state: asking</p><p id="lock">lock: off</p><p id="event">event: none</p><p id="file">file: none</p>
    <p id="notifications">notifications: off</p><p id="opened">opened: no</p><p id="visible">visible: not yet</p>
    <script>
      var ios = window.UniHubIOS, next = 0, waiting = {};
      function show(line, text) {
        document.getElementById(line).textContent = line + ': ' + text;
        if (line === 'file') fetch('\(said)?' + encodeURIComponent(text), { cache: 'no-store' });
      }
      function ask(message, id) {
        return new Promise(function (done) { message.id = id || 'q' + (++next); waiting[message.id] = done; ios.postMessage(JSON.stringify(message)); });
      }
      // The page's lock screen would show now; it releases the cover once the test has seen it.
      function release() { fetch('\(release)', { cache: 'no-store' }).then(function () { ask({ type: 'appLock', action: 'release', unlocked: false }); }); }
      ios.addEventListener('message', function (event) {
        var reply = JSON.parse(event.data), done = waiting[reply.id];
        if (done) { delete waiting[reply.id]; done(reply); }
        else if (reply.type === 'appLock') { show('event', reply.event); release(); }
      });
      if (location.search.indexOf('opened=1') >= 0) show('opened', 'yes');
      ask({ type: 'appLock', action: 'state' }).then(function (reply) {
        show('state', 'due ' + reply.due);
        // As the real page: without a lock of its own on this server it says it is open.
        if (localStorage.getItem('lock')) { if (reply.due) release(); } else ask({ type: 'appLock', action: 'release', unlocked: true });
      });
      // As the real page: visible again, it asks whether the lock is due and, if not, says it is open.
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState !== 'visible') return;
        ask({ type: 'appLock', action: 'state' }).then(function (reply) {
          show('visible', 'due ' + reply.due);
          if (reply.due) release(); else ask({ type: 'appLock', action: 'release', unlocked: true });
        });
      });
      function lockOn(scope) {
        return ask({ type: 'appLock', action: 'configure', userId: 'u1', scope: scope, relockAfterMs: 0, onDeviceLock: false, blockScreenshots: false })
          .then(function (reply) { if (reply.ok) localStorage.setItem('lock', 'on'); show('lock', reply.ok ? 'on' : 'refused'); });
      }
      document.getElementById('lockon').onclick = function () { lockOn(['app']); };
      document.getElementById('maillock').onclick = function () { lockOn(['mail']).then(function () { byTicket('\(slowTicket)'); }); };
      document.getElementById('chunks').onclick = function () {
        var id = 'f' + (++next);
        ask({ type: 'saveFileStart', name: 'pieces.txt', mime: 'text/plain', target: 'open' }, id)
          .then(function () { return ask({ type: 'saveFileChunk', data: btoa('A made-up file ') }, id); })
          .then(function () { return ask({ type: 'saveFileChunk', data: btoa('in two pieces.') }, id); })
          .then(function () { return ask({ type: 'saveFileEnd' }, id); })
          .then(function (reply) { show('file', reply.ok ? 'shown' : 'failed'); });
      };
      function byTicket(path) {
        // The page's own cookie must not travel with the ticket.
        document.cookie = 'auth-token=synthetic; path=/';
        ask({ type: 'fileAction', action: 'open', url: location.origin + path, name: 'ticket.txt', mime: 'text/plain' })
          .then(function (reply) { show('file', reply.ok ? 'shown' : 'failed ' + reply.error); });
      }
      document.getElementById('change').onclick = function () { ios.postMessage(JSON.stringify({ type: 'changeServer' })); };
      document.getElementById('ticket').onclick = function () { byTicket('\(ticket)'); };
      var notifying = false;
      document.getElementById('notifyon').onclick = function () {
        ask({ type: 'notifications', action: 'enable' }).then(function (reply) {
          show('notifications', reply.state.enabled ? 'on' : 'off');
          // Sent when the test watches for it: iOS shows a banner for less time than a slow tap takes.
          if (!reply.state.enabled || notifying) return;
          notifying = true;
          fetch('\(notify)', { cache: 'no-store' }).then(function () {
            return ask({ type: 'notify', title: 'Synthetic title', body: 'A made-up message.', url: location.origin + '/?opened=1', thread: 't1' });
          }).then(function (reply) { show('notifications', reply.ok ? 'sent' : 'refused'); });
        });
      };
    </script></body></html>
    """

    /// A UniHub server: before 0.44 (no `ios` in its version answer) or after.
    static func uniHub(ios: Bool) throws -> StubServer {
        let version = ios
            ? #"{"app":"unihub","server":"0.44.0","protocol":1,"minApp":"0.39.2","features":[],"android":null,"ios":{"minApp":"0.44.0"}}"#
            : #"{"app":"unihub","server":"0.42.1","protocol":1,"minApp":"0.39.2","features":[],"android":null}"#
        return try StubServer([
            "/api/version": Page(type: "application/json", body: version),
            "/": Page(type: "text/html; charset=utf-8", body: page),
        ])
    }

    // Says what the page sees: which bridge, which user agent, and the app's answer to `install`.
    private static let page = """
    <!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Stub</title></head>
    <body><h1>UniHub stub page</h1><p id="bridge">bridge: checking</p><p id="install">install: none</p>
    <script>
      var ios = window.UniHubIOS, ua = navigator.userAgent;
      document.getElementById('bridge').textContent = 'bridge: ' + (window.UniHubAndroid ? 'Android' : ios ? 'iOS' : 'none')
        + (/UniHubAndroid/.test(ua) ? ', Android user agent' : '') + (/UniHubIOS\\//.test(ua) ? ', iOS user agent' : '');
      if (ios) {
        ios.addEventListener('message', function (event) {
          var reply = JSON.parse(event.data);
          if (reply.id === 'i1') document.getElementById('install').textContent = 'install: ' + reply.channel;
        });
        ios.postMessage(JSON.stringify({ type: 'install', action: 'info', id: 'i1' }));
      }
    </script></body></html>
    """
}
