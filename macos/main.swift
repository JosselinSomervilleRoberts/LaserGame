import AppKit
import Foundation
import WebKit

// The app presents the same loopback dashboard as the browser. Firmware files,
// USB credentials and history stay in the local repository/backend, not WebKit.
@MainActor
final class ConsoleApp: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate {
    private var window: NSWindow!
    private var web: WKWebView!
    private var status: NSTextField!
    private var server: Process?
    private var startedServer = false
    private var loadingGeneration = 0
    private let origin = URL(string: "http://127.0.0.1:8766/")!

    func applicationDidFinishLaunching(_ notification: Notification) {
        let menu = NSMenu()
        let appItem = NSMenuItem()
        menu.addItem(appItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "About LaserGame", action: #selector(showAbout), keyEquivalent: "")
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "Retry connection", action: #selector(retry), keyEquivalent: "r")
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "Quit LaserGame", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        NSApp.mainMenu = menu

        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 840),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable],
                          backing: .buffered, defer: false)
        window.title = "LaserGame"
        window.minSize = NSSize(width: 560, height: 480)
        window.backgroundColor = NSColor(calibratedWhite: 0.08, alpha: 1)
        window.center()
        let content = NSView(frame: window.contentView!.bounds)
        content.autoresizingMask = [.width, .height]
        web = WKWebView(frame: content.bounds)
        web.autoresizingMask = [.width, .height]
        web.navigationDelegate = self
        web.uiDelegate = self
        web.isHidden = true
        content.addSubview(web)
        status = NSTextField(wrappingLabelWithString: "Starting the local LaserGame console…")
        status.textColor = .labelColor
        status.font = .systemFont(ofSize: 16)
        status.alignment = .center
        status.translatesAutoresizingMaskIntoConstraints = false
        content.addSubview(status)
        NSLayoutConstraint.activate([
            status.centerXAnchor.constraint(equalTo: content.centerXAnchor),
            status.centerYAnchor.constraint(equalTo: content.centerYAnchor),
            status.widthAnchor.constraint(lessThanOrEqualToConstant: 560)
        ])
        window.contentView = content
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        retry()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    @objc private func showAbout() {
        NSApp.orderFrontStandardAboutPanel(options: [.applicationName: "LaserGame",
                                                     .applicationVersion: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "local"])
    }

    @objc private func retry() {
        loadingGeneration += 1
        startedServer = server?.isRunning == true
        status.stringValue = "Starting the local LaserGame console…"
        status.isHidden = false
        checkServer(generation: loadingGeneration, attempt: 0)
    }

    private func checkServer(generation: Int, attempt: Int) {
        var request = URLRequest(url: origin.appendingPathComponent("api/source"))
        request.timeoutInterval = 1
        // Validation prevents displaying an unrelated service occupying 8766.
        URLSession.shared.dataTask(with: request) { [weak self] data, response, _ in
            let http = response as? HTTPURLResponse
            let json = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
            let ready = http?.statusCode == 200 && json?["preview"] as? Bool == true
            DispatchQueue.main.async {
                guard let self, generation == self.loadingGeneration else { return }
                if ready {
                    self.status.isHidden = true
                    self.web.isHidden = false
                    self.web.load(URLRequest(url: URL(string: "?source=real", relativeTo: self.origin)!))
                    return
                }
                if !self.startedServer { self.launchServer() }
                if attempt >= 24 {
                    self.status.stringValue = "The local console did not start. Check Node.js 22+, uv and the repository location, then use Retry connection (⌘R)."
                    return
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) {
                    self.checkServer(generation: generation, attempt: attempt + 1)
                }
            }
        }.resume()
    }

    private func launchServer() {
        startedServer = true
        guard let root = Bundle.main.object(forInfoDictionaryKey: "LaserGameProjectRoot") as? String,
              let node = Bundle.main.object(forInfoDictionaryKey: "LaserGameNodePath") as? String,
              FileManager.default.isExecutableFile(atPath: node),
              FileManager.default.fileExists(atPath: root + "/scripts/preview.mjs") else {
            status.stringValue = "Repository or Node.js missing. Re-run scripts/install-macos.sh from your LaserGame checkout."
            return
        }
        let process = Process()
        process.executableURL = URL(fileURLWithPath: node)
        process.arguments = [root + "/scripts/preview.mjs"]
        process.currentDirectoryURL = URL(fileURLWithPath: root)
        var environment = ProcessInfo.processInfo.environment
        environment["PATH"] = "/opt/homebrew/bin:/usr/local/bin:" + (environment["PATH"] ?? "/usr/bin:/bin")
        process.environment = environment
        // Backend is shared with browser/CLI clients and is deliberately not
        // terminated when this window closes. It owns no hardware by default.
        let logURL = URL(fileURLWithPath: root + "/.build/console-macos.log")
        try? FileManager.default.createDirectory(at: logURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        _ = FileManager.default.createFile(atPath: logURL.path, contents: nil)
        if let log = try? FileHandle(forWritingTo: logURL) {
            process.standardOutput = log
            process.standardError = log
        }
        do { try process.run(); server = process }
        catch { status.stringValue = "Could not start the backend: \(error.localizedDescription)" }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if url.scheme == "http" && url.host == "127.0.0.1" && url.port == 8766 {
            decisionHandler(.allow)
        } else {
            // Remote content never inherits the local console's origin/controls.
            if action.navigationType == .linkActivated { NSWorkspace.shared.open(url) }
            decisionHandler(.cancel)
        }
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if action.targetFrame == nil, let url = action.request.url { NSWorkspace.shared.open(url) }
        return nil
    }

    // WebKit otherwise silently cancels JavaScript confirmations. Preset
    // deletion/default changes need the same explicit choice as the browser.
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard frame.securityOrigin.protocol == "http", frame.securityOrigin.host == "127.0.0.1",
              frame.securityOrigin.port == 8766 else { completionHandler(false); return }
        let alert = NSAlert()
        alert.messageText = "LaserGame"
        alert.informativeText = message
        alert.addButton(withTitle: "Continue")
        alert.addButton(withTitle: "Cancel")
        alert.beginSheetModal(for: window) { response in
            completionHandler(response == .alertFirstButtonReturn)
        }
    }
}

@main
struct Launcher {
    @MainActor static func main() {
        let application = NSApplication.shared
        application.setActivationPolicy(.regular)
        let delegate = ConsoleApp()
        application.delegate = delegate
        application.run()
    }
}
