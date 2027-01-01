import SwiftRs
import Tauri
import UIKit
import WebKit

// The commands and events of Jot's native half. What each needs of UIKit
// is in the files beside this one.

class JotPlugin: Plugin, UIPencilInteractionDelegate {
    private weak var webView: WKWebView?
    private let updates = CloudUpdates()

    @objc public override func load(webview: WKWebView) {
        webView = webview

        // The double tap on a Pencil has no equivalent in a page.
        let pencil = UIPencilInteraction()
        pencil.delegate = self
        webview.addInteraction(pencil)

        // Long presses are the page's: a link in the list isn't one to preview.
        webview.allowsLinkPreview = false

        updates.changed = { [weak self] in self?.trigger("library-changed", data: [:]) }
        KeyboardFocus.install()
        WindowCorner.install()
        StatusBar.install()
        DispatchQueue.main.async {
            AccessoryBar.hide(in: webview)
            KeyboardFocus.claimAtLoad(webview)
        }
    }

    // MARK: - Commands

    /// The page has focused its editor; this is what makes iOS believe it.
    @objc public func raiseKeyboard(_ invoke: Invoke) throws {
        DispatchQueue.main.async { [weak self] in
            if let webView = self?.webView {
                AccessoryBar.hide(in: webView)
                webView.becomeFirstResponder()
            }
            invoke.resolve()
        }
    }

    @objc public func haptic(_ invoke: Invoke) throws {
        struct Args: Decodable { let kind: String }
        let kind = try invoke.parseArgs(Args.self).kind
        DispatchQueue.main.async {
            if kind == "done" {
                UINotificationFeedbackGenerator().notificationOccurred(.success)
            } else {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
            }
            invoke.resolve()
        }
    }

    @objc public func setColors(_ invoke: Invoke) throws {
        struct Args: Decodable {
            let back: String?
            let tint: String?
            /// "auto" or "fixed"
            let appearance: String?
        }
        let args = try invoke.parseArgs(Args.self)
        DispatchQueue.main.async { [weak self] in
            if let appearance = args.appearance { Backdrop.followsSystem = appearance == "auto" }
            if let webView = self?.webView {
                if let back = args.back.flatMap(UIColor.init(hex:)) { Backdrop.paint(webView, back) }
                if let tint = args.tint.flatMap(UIColor.init(hex:)) { webView.tintColor = tint }
            }
            invoke.resolve()
        }
    }

    @objc public func clipboard(_ invoke: Invoke) throws {
        Clipboard.read { invoke.resolve($0) }
    }

    @objc public func watch(_ invoke: Invoke) throws {
        struct Args: Decodable { let path: String }
        let path = try invoke.parseArgs(Args.self).path
        DispatchQueue.main.async { [weak self] in
            self?.updates.watch(path)
            invoke.resolve()
        }
    }

    // MARK: - Pencil

    func pencilInteractionDidTap(_ interaction: UIPencilInteraction) {
        trigger("double-tap", data: [:])
    }
}

@_cdecl("init_plugin_jot")
func initPlugin() -> Plugin {
    return JotPlugin()
}
