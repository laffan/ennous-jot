import UIKit

// The text on the clipboard. When another app put it there iOS asks whether
// Jot may paste, and an app that isn't on screen gets nothing at all: from
// Control Center Jot can be asked a moment before it is, so this waits.
enum Clipboard {
    struct Contents: Encodable {
        /// Whether there is text, which can be asked without being allowed to
        /// see it. Text that is there and not given was refused.
        let has: Bool
        let text: String?
    }

    static func read(_ done: @escaping (Contents) -> Void) {
        whenActive {
            // The answer to iOS's question can be a while coming.
            DispatchQueue.global(qos: .userInitiated).async {
                let board = UIPasteboard.general
                guard board.hasStrings || board.hasURLs else {
                    done(Contents(has: false, text: nil))
                    return
                }
                let text = board.hasStrings ? board.string : board.url?.absoluteString
                done(Contents(has: true, text: text))
            }
        }
    }

    private static func whenActive(_ go: @escaping () -> Void) {
        DispatchQueue.main.async {
            if UIApplication.shared.applicationState == .active {
                go()
            } else {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { whenActive(go) }
            }
        }
    }
}
