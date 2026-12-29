import UIKit
import WebKit

// The colour behind the page. A transparent web view shows its window's,
// which is black until someone says otherwise: in the overscroll, during a
// rotation, and beside the keyboard while it slides.
enum Backdrop {
    /// Whether light and dark come from the system (Settings → Appearance →
    /// Automatic). The window's style must not be set then: the page reads
    /// it back as the system's, and would never hear of a change again.
    static var followsSystem = true { didSet { if let last = last { paint(last.webView, last.color) } } }
    private static var last: (webView: WKWebView, color: UIColor)?

    static func paint(_ webView: WKWebView, _ color: UIColor) {
        last = (webView, color)
        webView.backgroundColor = color
        webView.scrollView.backgroundColor = color
        webView.superview?.backgroundColor = color
        webView.window?.backgroundColor = color
        // Otherwise a light clock and keyboard on a dark style and the other
        // way round, whatever the system's own appearance is.
        var white: CGFloat = 0
        color.getWhite(&white, alpha: nil)
        webView.window?.overrideUserInterfaceStyle = followsSystem ? .unspecified : white < 0.5 ? .dark : .light
    }
}

extension UIColor {
    /// `#rrggbb`, and nothing else.
    convenience init?(hex: String) {
        guard hex.hasPrefix("#"), hex.count == 7, let value = Int(hex.dropFirst(), radix: 16) else { return nil }
        self.init(
            red: CGFloat((value >> 16) & 0xff) / 255,
            green: CGFloat((value >> 8) & 0xff) / 255,
            blue: CGFloat(value & 0xff) / 255,
            alpha: 1)
    }
}
