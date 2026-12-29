import UIKit
import WebKit

// The colour behind the page. A transparent web view shows its window's,
// which is black until someone says otherwise: in the overscroll, during a
// rotation, and beside the keyboard while it slides.
enum Backdrop {
    static func paint(_ webView: WKWebView, _ color: UIColor) {
        webView.backgroundColor = color
        webView.scrollView.backgroundColor = color
        webView.superview?.backgroundColor = color
        webView.window?.backgroundColor = color
        // Light clock on a dark style and the other way round, whatever
        // the system's own appearance is.
        var white: CGFloat = 0
        color.getWhite(&white, alpha: nil)
        webView.window?.overrideUserInterfaceStyle = white < 0.5 ? .dark : .light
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
