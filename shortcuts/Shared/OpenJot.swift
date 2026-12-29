import AppIntents

// In the app and in the controls: iOS runs a control's action in the app
// only when both have it.

/// Where a control opens Jot.
@available(iOS 17.0, *)
enum Start: String, AppEnum {
    case blank
    case clipboard

    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Start"
    static let caseDisplayRepresentations: [Start: DisplayRepresentation] = [
        .blank: "New Doc",
        .clipboard: "New Doc from Clipboard",
    ]

    /// What the page knows it by (`follow` in src/app/links.js).
    var link: String {
        switch self {
        case .blank: return "ennousjot://new"
        case .clipboard: return "ennousjot://clipboard"
        }
    }
}

/// What a control does. Shortcuts has actions of its own (Actions.swift).
@available(iOS 17.0, *)
struct OpenJot: OpenIntent {
    static let title: LocalizedStringResource = "Open Jot"
    static let isDiscoverable = false

    @Parameter(title: "Start")
    var target: Start

    init() {}
    init(_ target: Start) {
        self.target = target
    }

    func perform() async throws -> some IntentResult {
        // Never run in the controls' own process, which has no Rust in it.
        #if !JOT_CONTROLS
        Jot.follow(target.link)
        #endif
        return .result()
    }
}
