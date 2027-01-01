import UIKit

// The mark in an iPad window's bottom right corner, for resizing it, is
// drawn by the system over the app, and there is no colour to give it. What
// an app can say is that it needn't stay: it goes a moment after the screen
// is last touched, and comes back with the next touch, as the bar at the
// foot of the screen does. The two are one preference, which Ennous sets as
// well (ChromeControl.swift). It is asked of the window's root view
// controller, tao's, which answers with what its own setter was last given.
enum WindowCorner {
    private static var installed = false

    static func install() {
        guard !installed, UIDevice.current.userInterfaceIdiom == .pad else { return }
        installed = true
        let center = NotificationCenter.default
        for name in [UIScene.didActivateNotification, UIWindow.didBecomeVisibleNotification] {
            center.addObserver(forName: name, object: nil, queue: .main) { _ in letGo() }
        }
        DispatchQueue.main.async { letGo() }
    }

    private static func letGo() {
        for (_, root) in Tao.windows() where !root.prefersHomeIndicatorAutoHidden {
            Tao.set("setPrefersHomeIndicatorAutoHidden:", true, on: root)
        }
    }
}
