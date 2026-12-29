//! The Mac window: one, in the Dock, summoned by a shortcut that works
//! from any app. Closing hides it, so it is there again at once.

use notify::{RecursiveMode, Watcher};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{App, AppHandle, Emitter, Manager, Window, WindowEvent};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

#[derive(serde::Serialize, serde::Deserialize, Clone, Copy)]
struct Frame {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

fn frame_path(app: &AppHandle) -> PathBuf {
    app.state::<crate::session::Session>().data_dir.join("window.json")
}

pub fn setup(app: &App) -> Result<(), Box<dyn std::error::Error>> {
    let handle = app.handle().clone();
    if let Some(window) = app.get_webview_window("main") {
        let frame = std::fs::read(frame_path(&handle)).ok().and_then(|b| serde_json::from_slice::<Frame>(&b).ok());
        if let Some(f) = frame {
            let _ = window.set_size(tauri::LogicalSize::new(f.width.max(320.0), f.height.max(320.0)));
            // Not onto a monitor that has gone.
            let seen = window.available_monitors().unwrap_or_default().iter().any(|m| {
                let at = m.position().to_logical::<f64>(m.scale_factor());
                let size = m.size().to_logical::<f64>(m.scale_factor());
                f.x + 80.0 > at.x && f.x < at.x + size.width - 80.0 && f.y >= at.y - 1.0 && f.y < at.y + size.height - 80.0
            });
            if seen {
                let _ = window.set_position(tauri::LogicalPosition::new(f.x, f.y));
            }
        }
    }
    // A page that never finishes loading would leave no window at all.
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(2500));
        show_once(&handle);
    });
    Ok(())
}

pub fn show(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn show_once(app: &AppHandle) {
    static SHOWN: AtomicBool = AtomicBool::new(false);
    if !SHOWN.swap(true, Ordering::SeqCst) {
        show(app);
    }
}

pub fn on_window_event(window: &Window, event: &WindowEvent) {
    if let WindowEvent::CloseRequested { api, .. } = event {
        api.prevent_close();
        let _ = window.hide();
        let _ = window.emit("window-hidden", ());
    }
    if matches!(event, WindowEvent::CloseRequested { .. } | WindowEvent::Focused(false)) {
        save_frame(window);
    }
}

fn save_frame(window: &Window) {
    let scale = window.scale_factor().unwrap_or(1.0);
    let (Ok(at), Ok(size)) = (window.outer_position(), window.inner_size()) else { return };
    if window.is_fullscreen().unwrap_or(false) || window.is_minimized().unwrap_or(false) {
        return;
    }
    let (at, size) = (at.to_logical::<f64>(scale), size.to_logical::<f64>(scale));
    let frame = Frame { x: at.x, y: at.y, width: size.width, height: size.height };
    if let Ok(json) = serde_json::to_vec(&frame) {
        let _ = std::fs::write(frame_path(window.app_handle()), json);
    }
}

/// The shortcut that brings Jot forward from anywhere, and puts it away
/// again. Empty for none.
#[tauri::command]
pub fn set_summon_shortcut(app: AppHandle, shortcut: String) -> Result<(), String> {
    let shortcuts = app.global_shortcut();
    let _ = shortcuts.unregister_all();
    if shortcut.trim().is_empty() {
        return Ok(());
    }
    shortcuts
        .on_shortcut(shortcut.as_str(), |app, _, event| {
            if event.state() != ShortcutState::Pressed {
                return;
            }
            let Some(window) = app.get_webview_window("main") else { return };
            if window.is_visible().unwrap_or(false) && window.is_focused().unwrap_or(false) {
                let _ = window.hide();
                let _ = window.emit("window-hidden", ());
            } else {
                show(app);
                let _ = window.emit("summoned", ());
            }
        })
        .map_err(|e| e.to_string())
}

/// What a notebook was exported as, where the save dialog said. The kinds of
/// file it can be are the only ones written.
#[tauri::command]
pub async fn write_binary_file(path: PathBuf, bytes: Vec<u8>) -> Result<(), String> {
    let kind = path.extension().and_then(|e| e.to_str()).unwrap_or_default().to_ascii_lowercase();
    if !path.is_absolute() || !["png", "jpg", "jpeg", "pdf", "ennousnote"].contains(&kind.as_str()) {
        return Err(format!("{} isn't a notebook export.", path.display()));
    }
    std::fs::write(&path, bytes).map_err(|e| format!("Couldn't write {}: {e}", path.display()))
}

/// Tell the page when a file in the library changes, whoever changed it.
pub fn watch(app: &AppHandle, root: &Path) {
    static WATCHER: Mutex<Option<(PathBuf, notify::RecommendedWatcher)>> = Mutex::new(None);
    let mut watcher = WATCHER.lock().unwrap_or_else(|p| p.into_inner());
    if watcher.as_ref().is_some_and(|(at, _)| at == root) {
        return;
    }
    let (tx, rx) = std::sync::mpsc::channel::<()>();
    let made = notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
        if event.is_ok_and(|e| !e.kind.is_access()) {
            let _ = tx.send(());
        }
    });
    let Ok(mut made) = made else { return };
    if made.watch(root, RecursiveMode::Recursive).is_err() {
        return;
    }
    *watcher = Some((root.to_path_buf(), made));
    let app = app.clone();
    // One event for a burst: iCloud writes a file in several steps.
    std::thread::spawn(move || {
        while rx.recv().is_ok() {
            while rx.recv_timeout(Duration::from_millis(250)).is_ok() {}
            let _ = app.emit("library-changed", ());
        }
    });
}
