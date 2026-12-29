#if DEVICE_CHECK
import WebKit

/// Pre-release builds only: a bundled page that drives the bridge with synthetic data, so the
/// native parts can be tried on an iPhone before any server speaks to them. Treated as a server
/// of its own origin in app mode; publish-ipa in ios.yml refuses a release whose binary still has it.
enum DeviceCheck {
    static let scheme = "unihub-check"
    static let origin = "unihub-check://device"

    final class Pages: NSObject, WKURLSchemeHandler {
        func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
            // A made-up file the server would send as an attachment: the browser download path.
            let download = task.request.url?.path == "/download.txt"
            let fields = download ? ["Content-Type": "text/plain; charset=utf-8", "Content-Disposition": "attachment; filename=\"device-check.txt\""]
                : ["Content-Type": "text/html; charset=utf-8"]
            guard let url = task.request.url,
                  let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: fields) else {
                task.didFailWithError(URLError(.badURL))
                return
            }
            task.didReceive(response)
            task.didReceive(Data((download ? "A made-up file of the device check.\n" : DeviceCheck.page).utf8))
            task.didFinish()
        }

        func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) {}
    }

    static let page = """
    <!doctype html>
    <html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Device check</title>
    <style>
      body { font: -apple-system-body; margin: 24px; background: #000; color: #eee; }
      button { display: block; width: 100%; margin: 8px 0; padding: 12px; font: inherit; border-radius: 10px; border: 1px solid #444; background: #1c1c1e; color: #fff; }
      pre { white-space: pre-wrap; background: #111; padding: 12px; border-radius: 10px; }
    </style></head>
    <body>
    <h1>Device check</h1>
    <p>Each button asks the app through its bridge, with made-up data only. What the app answers appears below.</p>
    <button id="install">What is this install?</button>
    <button id="haptic">A haptic tick</button>
    <button id="light">Light theme</button>
    <button id="dark">Dark theme</button>
    <button id="external">Open example.com outside the app</button>
    <h2>Lock and screenshots</h2>
    <button id="method">What can this iPhone unlock with?</button>
    <button id="faceid">Ask Face ID</button>
    <button id="lockon">Lock on every return, screenshots forbidden</button>
    <button id="lockoff">Lock off, screenshots allowed</button>
    <button id="state">Lock state</button>
    <p>With the lock on, leave UniHub and come back: the app switcher shows the cover, and the cover stays until this page answers. With screenshots forbidden, a screenshot is black and a screen recording shows the cover.</p>
    <h2>Files</h2>
    <button id="fileopen">Open a made-up file</button>
    <button id="fileshare">Share a made-up file</button>
    <button id="filesave">Save a made-up file to Files</button>
    <a href="/download.txt"><button>Download a made-up file as a browser does</button></a>
    <h2>Notifications</h2>
    <button id="notifyon">Turn notifications on</button>
    <button id="notify">Show a notification</button>
    <p>A notification shows while UniHub is open. Tapping it later in the Notification Center opens this page through the lock.</p>
    <button id="close">Close the device check</button>
    <pre id="log"></pre>
    <script>
      var bridge = window.UniHubIOS, log = document.getElementById('log'), next = 0;
      function say(text) { log.textContent = text + '\\n' + log.textContent; }
      say('Bridge: ' + (bridge ? 'present' : 'missing') + '. Android bridge: ' + (window.UniHubAndroid ? 'present (wrong)' : 'absent') + '.');
      say('User agent: ' + navigator.userAgent);
      var waiting = {};
      if (bridge) bridge.addEventListener('message', function (event) {
        say('Answer: ' + event.data);
        var reply = JSON.parse(event.data), done = waiting[reply.id];
        if (done) { delete waiting[reply.id]; done(reply); }
        // The page's lock screen would show now; this page has none and shows itself.
        if (JSON.parse(event.data).event === 'locked') ask({ type: 'appLock', action: 'release', unlocked: false });
      });
      if (location.search.indexOf('tapped') >= 0) say('Opened from a notification.');
      function send(message) { if (bridge) bridge.postMessage(JSON.stringify(message)); }
      function ask(message) { message.id = 'check-' + (++next); send(message); }
      document.getElementById('install').onclick = function () { ask({ type: 'install', action: 'info' }); };
      document.getElementById('haptic').onclick = function () { send({ type: 'haptic' }); };
      document.getElementById('light').onclick = function () { send({ type: 'theme', dark: false, background: '#ffffff' }); };
      document.getElementById('dark').onclick = function () { send({ type: 'theme', dark: true, background: '#000000' }); };
      document.getElementById('external').onclick = function () { send({ type: 'openExternal', url: 'https://example.com/' }); };
      function lock(on) { ask({ type: 'appLock', action: 'configure', userId: 'device-check', scope: on ? ['app'] : [], relockAfterMs: 0, onDeviceLock: false, blockScreenshots: on }); }
      function file(target) {
        // Each piece waits for the answer to the one before, as the server's page does.
        var id = 'file-' + (++next), text = 'A made-up file of the device check, sent in two pieces.\n';
        function step(message) { return new Promise(function (done) { message.id = id; waiting[id] = done; send(message); }); }
        step({ type: 'saveFileStart', name: 'device-check.txt', mime: 'text/plain', target: target })
          .then(function () { return step({ type: 'saveFileChunk', data: btoa(text.slice(0, 20)) }); })
          .then(function () { return step({ type: 'saveFileChunk', data: btoa(text.slice(20)) }); })
          .then(function () { return step({ type: 'saveFileEnd' }); });
      }
      document.getElementById('method').onclick = function () { ask({ type: 'appLock', action: 'method' }); };
      document.getElementById('faceid').onclick = function () { ask({ type: 'appLock', action: 'authenticate', reason: 'Unlock the device check.' }); };
      document.getElementById('lockon').onclick = function () { lock(true); };
      document.getElementById('lockoff').onclick = function () { lock(false); };
      document.getElementById('state').onclick = function () { ask({ type: 'appLock', action: 'state' }); };
      document.getElementById('fileopen').onclick = function () { file('open'); };
      document.getElementById('fileshare').onclick = function () { file('share'); };
      document.getElementById('filesave').onclick = function () { file('save'); };
      document.getElementById('notifyon').onclick = function () { ask({ type: 'notifications', action: 'enable' }); };
      document.getElementById('notify').onclick = function () {
        ask({ type: 'notify', title: 'Device check', body: 'A made-up message. Tap to open the device check.', url: location.origin + '/?tapped=1', thread: 'device-check' });
      };
      document.getElementById('close').onclick = function () { send({ type: 'changeServer' }); };
    </script>
    </body></html>
    """
}
#endif
