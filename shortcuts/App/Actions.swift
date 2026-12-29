import AppIntents
import Foundation

// Jot's actions in the Shortcuts app. They are compiled into the app itself
// and not into its plugin, because Xcode only looks for actions there.

/// Text in, a doc out. It runs without opening Jot when "Open When Run" is
/// off, a switch Shortcuts adds because of the `opensIntent` in the result.
@available(iOS 17.0, *)
struct NewDoc: AppIntent {
    static let title: LocalizedStringResource = "New Doc"
    static let description = IntentDescription(
        "Makes a doc in the Inbox from text, and gives a link to it. Turn off Open When Run to stay where you are."
    )

    @Parameter(
        title: "Text",
        inputOptions: String.IntentInputOptions(multiline: true),
        requestValueDialog: "What should it say?"
    )
    var text: String

    static var parameterSummary: some ParameterSummary {
        Summary("New doc from \(\.$text)")
    }

    func perform() async throws -> some IntentResult & ReturnsValue<URL> & OpensIntent {
        let link = try Jot.newDoc(text)
        return .result(value: link, opensIntent: ShowDoc(link))
    }
}

/// iOS shows the clipboard only to an app that is on screen, so this one
/// always opens Jot. A shortcut that has the clipboard already ("Get
/// Clipboard") can hand it to `NewDoc` and stay where it is.
@available(iOS 17.0, *)
struct NewDocFromClipboard: AppIntent {
    static let title: LocalizedStringResource = "New Doc from Clipboard"
    static let description = IntentDescription("Opens Jot at a new doc with what is on the clipboard.")
    static let openAppWhenRun = true

    func perform() async throws -> some IntentResult {
        Jot.follow(Start.clipboard.link)
        return .result()
    }
}

/// The second half of `NewDoc`, and nothing to find on its own.
@available(iOS 17.0, *)
struct ShowDoc: AppIntent {
    static let title: LocalizedStringResource = "Show Doc"
    static let isDiscoverable = false
    static let openAppWhenRun = true

    @Parameter(title: "Link")
    var link: URL

    init() {}
    init(_ link: URL) {
        self.link = link
    }

    func perform() async throws -> some IntentResult {
        Jot.follow(link.absoluteString)
        return .result()
    }
}

/// What is there without making a shortcut first: in the Shortcuts app,
/// Spotlight, the Action button, and by voice.
@available(iOS 17.0, *)
struct JotShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: NewDocFromClipboard(),
            phrases: [
                "New doc from clipboard in \(.applicationName)",
                "New \(.applicationName) doc from clipboard",
            ],
            shortTitle: "New Doc from Clipboard",
            systemImageName: "doc.on.clipboard"
        )
        AppShortcut(
            intent: NewDoc(),
            phrases: [
                "New doc in \(.applicationName)",
                "New \(.applicationName) doc",
            ],
            shortTitle: "New Doc",
            systemImageName: "square.and.pencil"
        )
    }
}
