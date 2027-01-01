import UIKit

// The status bar is hidden, and comes back while the pointer is at the top
// of the window. This is Ennous's ChromeControl.swift, for one window, with
// the whole top edge for its corner; the whole story is told there.
//
// A window that doesn't fill the screen keeps its bar: on iPadOS 26 that is
// where the system puts the buttons that close and resize it. In one that
// does, they come and go with the bar.
//
// The bar comes in over the page. By itself it would make the safe area
// taller, and the page would jump down and up again each time, so its height
// is taken off the safe area for as long as it is there.
enum StatusBar {
    private static var installed = false
    private static var geometry: NSKeyValueObservation?
    private static weak var observed: UIWindowScene?
    /// An iPad's, until it has been measured.
    private static var height: CGFloat = 24

    static func install() {
        guard !installed else { return }
        installed = true
        let center = NotificationCenter.default
        for name in [UIScene.didActivateNotification, UIWindow.didBecomeVisibleNotification] {
            center.addObserver(forName: name, object: nil, queue: .main) { _ in refresh() }
        }
        DispatchQueue.main.async { refresh() }
    }

    static func fillsScreen(_ window: UIWindow) -> Bool {
        guard let screen = window.windowScene?.screen.bounds.size else { return true }
        let size = window.bounds.size
        return abs(size.width - screen.width) < 1 && abs(size.height - screen.height) < 1
    }

    static func refresh(smooth: Bool = false) {
        for (window, root) in Tao.windows() {
            observe(window.windowScene)
            let hides = fillsScreen(window)
            // An iPhone has no pointer, and keeps its safe area for the notch.
            let hover = UIDevice.current.userInterfaceIdiom == .pad ? TopHover.on(window) : nil
            if !hides { hover?.forget() }
            let atTop = hover?.atTop == true
            let hidden = hides && !atTop
            let change = {
                hover?.take(atTop ? height : 0, from: root)
                if root.prefersStatusBarHidden != hidden {
                    Tao.set("setPrefersStatusBarHidden:", hidden, on: root)
                }
            }
            if smooth { UIView.animate(withDuration: 0.2, animations: change) } else { change() }
            if atTop { DispatchQueue.main.async { measure(window, root) } }
        }
    }

    private static func measure(_ window: UIWindow, _ root: UIViewController) {
        guard let hover = TopHover.existing(on: window), hover.atTop,
            let real = window.windowScene?.statusBarManager?.statusBarFrame.height,
            real > 0, abs(real - height) > 0.5
        else { return }
        height = real
        hover.take(real, from: root)
    }

    /// Between filling the screen and not, as the window is resized.
    private static func observe(_ scene: UIWindowScene?) {
        guard #available(iOS 16.0, *), let scene = scene, scene !== observed else { return }
        observed = scene
        geometry = scene.observe(\.effectiveGeometry, options: [.new]) { _, _ in
            DispatchQueue.main.async { refresh() }
        }
    }
}

/// Whether the pointer is at the top. It is on the window, so that it sees
/// the pointer over everything in it, and beside WebKit's own. A Pencil held
/// over the page is no pointer.
final class TopHover: UIHoverGestureRecognizer, UIGestureRecognizerDelegate {
    /// Less than it takes to press one of Jot's buttons up there, which the
    /// bar would be over.
    private static let edge: CGFloat = 10
    /// How long the bar stays when the pointer has left, for a hand that
    /// overshoots on its way to the window's buttons.
    private static let linger: TimeInterval = 1.2

    private(set) var atTop = false
    private var leaving: DispatchWorkItem?
    private var last: (y: CGFloat, rising: Bool, time: TimeInterval)?
    private var taken: CGFloat = 0

    static func existing(on window: UIWindow) -> TopHover? {
        window.gestureRecognizers?.first { $0 is TopHover } as? TopHover
    }

    static func on(_ window: UIWindow) -> TopHover {
        if let hover = existing(on: window) { return hover }
        let hover = TopHover(target: nil, action: nil)
        hover.addTarget(hover, action: #selector(moved))
        hover.delegate = hover
        hover.cancelsTouchesInView = false
        hover.delaysTouchesBegan = false
        hover.delaysTouchesEnded = false
        hover.allowedTouchTypes = [NSNumber(value: UITouch.TouchType.indirectPointer.rawValue)]
        window.addGestureRecognizer(hover)
        return hover
    }

    /// The bar, and the window's buttons, which reach further once they open.
    private static func isNear(_ p: CGPoint) -> Bool {
        p.y <= 48 || (p.x <= 320 && p.y <= 120)
    }

    @objc private func moved() {
        guard let window = view as? UIWindow, StatusBar.fillsScreen(window) else { return }
        let now = ProcessInfo.processInfo.systemUptime
        switch state {
        case .began, .changed:
            let p = location(in: window)
            last = (p.y, last.map { p.y < $0.y } ?? false, now)
            if p.y <= Self.edge {
                arrive()
            } else if atTop, !Self.isNear(p) {
                leave()
            } else {
                stay()
            }
        case .ended:
            // The system has a strip of its own along the top, and the window
            // can stop hearing of the pointer before it is at the edge. On
            // its way up when last heard of, that is where it went; pressing
            // something ends a hover too, but not on the way.
            if let last = last, last.rising, last.y <= 48, now - last.time < 0.1 { arrive() }
            last = nil
        default:
            last = nil
        }
    }

    private func arrive() {
        stay()
        guard !atTop else { return }
        atTop = true
        StatusBar.refresh(smooth: true)
    }

    private func stay() {
        leaving?.cancel()
        leaving = nil
    }

    private func leave() {
        guard leaving == nil else { return }
        let work = DispatchWorkItem { [weak self] in
            self?.forget()
            StatusBar.refresh(smooth: true)
        }
        leaving = work
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.linger, execute: work)
    }

    func forget() {
        stay()
        atTop = false
    }

    /// Only what was taken here is ever given back.
    func take(_ height: CGFloat, from root: UIViewController) {
        guard taken != height else { return }
        root.additionalSafeAreaInsets.top += taken - height
        taken = height
    }

    func gestureRecognizer(
        _ gestureRecognizer: UIGestureRecognizer,
        shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer
    ) -> Bool {
        true
    }
}
