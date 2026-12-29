import AppIntents
import SwiftUI
import WidgetKit

// The buttons Jot has for Control Center, the Lock Screen and the Action
// button. Nothing happens here but the drawing of them: a press opens Jot
// (Shared/OpenJot.swift).

@main
struct Controls: WidgetBundle {
    var body: some Widget {
        NewDocControl()
        ClipboardControl()
    }
}

struct NewDocControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "io.natelaffan.ennousjot.new-doc") {
            ControlWidgetButton(action: OpenJot(.blank)) {
                Label("New Doc", systemImage: "square.and.pencil")
            }
        }
        .displayName("New Doc")
        .description("Opens Jot at a new doc.")
    }
}

struct ClipboardControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "io.natelaffan.ennousjot.clipboard") {
            ControlWidgetButton(action: OpenJot(.clipboard)) {
                Label("New Doc from Clipboard", systemImage: "doc.on.clipboard")
            }
        }
        .displayName("New Doc from Clipboard")
        .description("Opens Jot at a new doc with what is on the clipboard.")
    }
}
