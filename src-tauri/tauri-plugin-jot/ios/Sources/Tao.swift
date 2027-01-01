import UIKit

// The app's windows are tao's, and so are their root view controllers. What
// UIKit asks of one (is the status bar hidden?) tao's answers with what its
// own setter was last given, so that is where it has to be said.
enum Tao {
    /// Not the keyboard's window, or others of the system's: their root
    /// view controllers have no such setters.
    static func windows() -> [(window: UIWindow, root: UIViewController)] {
        UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .flatMap { $0.windows }
            .compactMap { window in
                guard let root = window.rootViewController,
                    root.responds(to: NSSelectorFromString("setPrefersStatusBarHidden:"))
                else { return nil }
                return (window, root)
            }
    }

    /// The setter also tells UIKit to ask again.
    static func set(_ name: String, _ value: Bool, on root: UIViewController) {
        let setter = NSSelectorFromString(name)
        guard root.responds(to: setter) else { return }
        typealias Setter = @convention(c) (AnyObject, Selector, Bool) -> Void
        unsafeBitCast(root.method(for: setter), to: Setter.self)(root, setter, value)
    }
}
