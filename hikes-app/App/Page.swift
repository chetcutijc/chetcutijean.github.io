import UIKit
import WebKit

/// Shows the web app and answers what it asks for through bridge.js.
final class Page: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandlerWithReply {
    private let kept = Kept()
    private lazy var walk = Walk(kept: kept) { [weak self] in self?.tell($0) }
    private let scripts = WKUserContentController()
    private var web: WKWebView?
    private var gone = false      // iOS closed the web page to save memory

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(named: "Launch")
        scripts.addScriptMessageHandler(self, contentWorld: .page, name: "phone")
        let setup = WKWebViewConfiguration()
        setup.userContentController = scripts
        setup.setURLSchemeHandler(Files(), forURLScheme: Files.scheme)
        let web = WKWebView(frame: view.bounds, configuration: setup)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.isOpaque = false
        web.backgroundColor = UIColor(named: "Launch")
        web.underPageBackgroundColor = UIColor(named: "Launch")
        web.navigationDelegate = self
        web.uiDelegate = self
        #if DEBUG
        web.isInspectable = true
        #endif
        #if DEBUG
        if let plan = ProcessInfo.processInfo.environment["PLAN"] { kept["plan"] = plan; kept[Walk.key] = nil }      // for the tests
        #endif
        view.addSubview(web)
        self.web = web
        load()
    }

    private func load() {
        gone = false
        scripts.removeAllUserScripts()
        scripts.addUserScript(WKUserScript(source: bridge(), injectionTime: .atDocumentStart, forMainFrameOnly: true, in: .page))
        web?.load(URLRequest(url: Files.home))
    }

    private func bridge() -> String {
        guard let file = Bundle.main.url(forResource: "bridge", withExtension: "js"), let code = try? String(contentsOf: file, encoding: .utf8) else { fatalError("bridge.js is missing from the app") }
        return "((KEPT, GOING) => {\n\(code)\n})(\(kept.json), \(walk.going));"
    }

    func awake() {
        if gone { load() }
        walk.awake()
    }

    func asleep() { walk.save() }

    private func tell(_ detail: String) {
        guard UIApplication.shared.applicationState != .background, !gone else { return }
        web?.callAsyncJavaScript("dispatchEvent(new CustomEvent('phone', { detail: JSON.parse(detail) }))", arguments: ["detail": detail], in: nil, in: .page)
    }

    // MARK: what the web app asks for

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
        guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.protocol == Files.scheme, let ask = message.body as? [String: Any], let what = ask["what"] as? String else { return (nil, "not allowed") }
        do {
            switch what {
            case "follow": try await walk.follow(ask["hike"] as? String ?? "", from: ask["state"] as? String, sound: ask["sound"] as? Bool ?? true)
            case "stop": walk.stop()
            case "resume": walk.resume()
            case "sound": walk.alerts.sound = ask["on"] as? Bool ?? true
            case "share": try share(ask["id"] as? String ?? "")
            case "settings": if let url = URL(string: UIApplication.openSettingsURLString) { await UIApplication.shared.open(url) }
            case "keep": if let key = ask["key"] as? String, key != Walk.key { kept[key] = ask["text"] as? String }   // the walk in progress is saved by Walk itself
            default: return (nil, "unknown: \(what)")
            }
            return (true, nil)
        } catch {
            return (nil, "\(error)")
        }
    }

    private struct NoRoute: Error {}

    /// The share sheet offers Garmin Connect for a GPX file, which takes the route in as a course.
    private func share(_ id: String) throws {
        guard let file = Files.gpx(id) else { throw NoRoute() }
        let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = view
        present(sheet, animated: true)
    }

    // MARK: links open outside the app, and only when tapped

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = action.request.url else { return .cancel }
        if url.scheme == Files.scheme { return action.targetFrame?.isMainFrame == true ? .allow : .cancel }
        if action.navigationType == .linkActivated { open(url) }
        return .cancel
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if action.navigationType == .linkActivated, let url = action.request.url { open(url) }
        return nil
    }

    private func open(_ url: URL) {
        if ["https", "tel"].contains(url.scheme) { UIApplication.shared.open(url) }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        gone = true
        if UIApplication.shared.applicationState == .active { awake() }
    }
}

/// Serves the packed web files under hikes://app/, laid out as on the website.
final class Files: NSObject, WKURLSchemeHandler {
    static let scheme = "hikes"
    static let home = URL(string: "hikes://app/hikes/index.html")!
    static let folder = Bundle.main.resourceURL!.appending(path: "web", directoryHint: .isDirectory).standardizedFileURL
    private static let types = ["html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8", "json": "application/json", "svg": "image/svg+xml", "png": "image/png", "woff2": "font/woff2"]

    static func file(for url: URL) -> URL? {
        let file = folder.appending(path: String(url.path.dropFirst())).standardizedFileURL
        return file.path.hasPrefix(folder.path + "/") ? file : nil
    }

    static func gpx(_ id: String) -> URL? {
        guard !id.isEmpty, id.allSatisfy({ $0.isASCII && $0.isLowercase }) else { return nil }
        let file = folder.appending(path: "garmin/\(id).gpx")
        return FileManager.default.fileExists(atPath: file.path) ? file : nil
    }

    func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
        guard let url = task.request.url else { return task.didFailWithError(URLError(.badURL)) }
        let file = Self.file(for: url), data = file.flatMap { try? Data(contentsOf: $0) }
        let type = Self.types[url.pathExtension] ?? "application/octet-stream"
        task.didReceive(HTTPURLResponse(url: url, statusCode: data == nil ? 404 : 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": type, "Cache-Control": "no-store"])!)
        task.didReceive(data ?? Data())
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) {}
}
