import ObjectiveC
import UIKit
import WebKit

// WebKit puts a bar of its own (‹ › Done) above the keyboard. Jot has one
// with things to do in a Doc, drawn by the page in the same place, and
// two would leave a phone with half a screen to write on.
//
// The bar is the `inputAccessoryView` of WebKit's content view, which has
// no setting for it. So that one view gets a class of its own that answers
// nil, and nothing else in the app is touched. If WebKit ever lays itself
// out differently there is nothing to find, and its bar simply stays.
enum AccessoryBar {
    private static let name = "JotContentView"

    static func hide(in webView: WKWebView) {
        guard
            let content = webView.scrollView.subviews.first(where: {
                String(describing: type(of: $0)).hasPrefix("WKContent")
            }),
            let base = object_getClass(content)
        else { return }
        if let made = NSClassFromString(name) {
            object_setClass(content, made)
            return
        }
        let getter = #selector(getter: UIResponder.inputAccessoryView)
        guard
            let made = objc_allocateClassPair(base, name, 0),
            let method = class_getInstanceMethod(UIResponder.self, getter)
        else { return }
        let none: @convention(block) (AnyObject) -> UIView? = { _ in nil }
        class_addMethod(made, getter, imp_implementationWithBlock(none), method_getTypeEncoding(method))
        objc_registerClassPair(made)
        object_setClass(content, made)
    }
}
