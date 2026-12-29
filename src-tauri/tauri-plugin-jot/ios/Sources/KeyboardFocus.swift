import GameController
import UIKit
import WebKit

// A hardware keyboard's keys go to the first responder and nowhere else,
// and until the web view has that role no shortcut reaches the page at
// all. Nothing gives it the role at launch, and a trackpad click doesn't
// either. So it is claimed: at load, whenever the window becomes key or
// its scene active, and when a keyboard is attached. This is Ennous's
// KeyboardFocus.swift, for one window; the whole story is told there.
//
// Only with a hardware keyboard: without one, a claim on a page that has
// focused its editor is what raises the on-screen keyboard, and that is
// `raiseKeyboard`'s to decide.
enum KeyboardFocus {
    private static var installed = false

    static func install() {
        guard !installed else { return }
        installed = true
        let center = NotificationCenter.default
        center.addObserver(forName: UIWindow.didBecomeKeyNotification, object: nil, queue: .main) { note in
            if let window = note.object as? UIWindow { claim(in: window) }
        }
        center.addObserver(forName: UIScene.didActivateNotification, object: nil, queue: .main) { note in
            (note.object as? UIWindowScene)?.windows.forEach(claim(in:))
        }
        center.addObserver(forName: .GCKeyboardDidConnect, object: nil, queue: .main) { _ in
            for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
                scene.windows.forEach(claim(in:))
            }
        }
    }

    /// The web view may not be in its window yet, so ask for a few seconds.
    static func claimAtLoad(_ webView: WKWebView, attempts: Int = 20) {
        if webView.window != nil { return claim(webView) }
        guard attempts > 1 else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
            claimAtLoad(webView, attempts: attempts - 1)
        }
    }

    private static func claim(in window: UIWindow) {
        if let webView = webView(in: window) { claim(webView) }
    }

    private static func webView(in view: UIView) -> WKWebView? {
        if let found = view as? WKWebView { return found }
        for sub in view.subviews {
            if let found = webView(in: sub) { return found }
        }
        return nil
    }

    private static func claim(_ webView: WKWebView) {
        HistoryKeys.attach(to: webView)
        guard GCKeyboard.coalesced != nil,
            let window = webView.window,
            window.rootViewController?.presentedViewController == nil,
            !holdsFirstResponder(webView)
        else { return }
        webView.becomeFirstResponder()
    }

    private static func holdsFirstResponder(_ view: UIView) -> Bool {
        view.isFirstResponder || view.subviews.contains(where: holdsFirstResponder)
    }
}
