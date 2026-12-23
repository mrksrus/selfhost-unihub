#if DEVICE_CHECK
import WebKit

/// Pre-release builds only: a bundled page that drives the bridge with synthetic data, so the
/// native parts can be tried on an iPhone before any server speaks to them. Treated as a server
/// of its own origin in app mode; check-ipa.sh fails a release whose binary still has it.
enum DeviceCheck {
    static let scheme = "unihub-check"
    static let origin = "unihub-check://device"

    final class Pages: NSObject, WKURLSchemeHandler {
        func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
            guard let url = task.request.url,
                  let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "text/html; charset=utf-8"]) else {
                task.didFailWithError(URLError(.badURL))
                return
            }
            task.didReceive(response)
            task.didReceive(Data(DeviceCheck.page.utf8))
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
    <button id="close">Close the device check</button>
    <pre id="log"></pre>
    <script>
      var bridge = window.UniHubIOS, log = document.getElementById('log'), next = 0;
      function say(text) { log.textContent = text + '\\n' + log.textContent; }
      say('Bridge: ' + (bridge ? 'present' : 'missing') + '. Android bridge: ' + (window.UniHubAndroid ? 'present (wrong)' : 'absent') + '.');
      say('User agent: ' + navigator.userAgent);
      if (bridge) bridge.addEventListener('message', function (event) { say('Answer: ' + event.data); });
      function send(message) { if (bridge) bridge.postMessage(JSON.stringify(message)); }
      function ask(message) { message.id = 'check-' + (++next); send(message); }
      document.getElementById('install').onclick = function () { ask({ type: 'install', action: 'info' }); };
      document.getElementById('haptic').onclick = function () { send({ type: 'haptic' }); };
      document.getElementById('light').onclick = function () { send({ type: 'theme', dark: false, background: '#ffffff' }); };
      document.getElementById('dark').onclick = function () { send({ type: 'theme', dark: true, background: '#000000' }); };
      document.getElementById('external').onclick = function () { send({ type: 'openExternal', url: 'https://example.com/' }); };
      document.getElementById('close').onclick = function () { send({ type: 'changeServer' }); };
    </script>
    </body></html>
    """
}
#endif
