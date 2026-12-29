import AppIntents

/// The Rust half, which has the library and the page (jot.h).
@available(iOS 17.0, *)
enum Jot {
    /// What Shortcuts says when the doc couldn't be made.
    struct Failure: Error, CustomLocalizedStringResourceConvertible {
        let message: String
        var localizedStringResource: LocalizedStringResource { "\(message)" }
    }

    /// A link to the doc that was made.
    static func newDoc(_ text: String) throws -> URL {
        var answer: UnsafeMutablePointer<CChar>?
        // It would be the end of the text over there.
        let made = jot_new_doc(text.replacingOccurrences(of: "\0", with: ""), &answer)
        defer { jot_free(answer) }
        let said = answer.map { String(cString: $0) } ?? ""
        guard made, let link = URL(string: said) else { throw Failure(message: said) }
        return link
    }

    static func follow(_ link: String) {
        jot_follow(link)
    }
}
