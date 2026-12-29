const COMMANDS: &[&str] = &["raise_keyboard", "haptic", "appearance"];

fn main() {
    tauri_plugin::Builder::new(COMMANDS).ios_path("ios").build();
}
