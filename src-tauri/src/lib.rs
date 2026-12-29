//! Ennous Jot. The files are `jot-core`'s; here are the window, the
//! commands the page calls, and on iOS the plugin behind them.

mod commands;
#[cfg(desktop)]
mod desktop;
mod session;
#[cfg(target_os = "ios")]
mod shortcuts;

use session::Session;
#[cfg(desktop)]
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_global_shortcut::Builder::new().build());

    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_jot::init())
        .manage(Session::new())
        .setup(|_app| {
            #[cfg(desktop)]
            desktop::setup(_app)?;
            Ok(())
        })
        .on_page_load(|_webview, _payload| {
            // Shown once there is a page to show, not as an empty frame.
            #[cfg(desktop)]
            if matches!(_payload.event(), tauri::webview::PageLoadEvent::Finished) {
                desktop::show_once(_webview.app_handle());
            }
        })
        .on_window_event(|_window, _event| {
            #[cfg(desktop)]
            desktop::on_window_event(_window, _event);
        })
        .invoke_handler(tauri::generate_handler![
            commands::library_open,
            commands::cloud_use,
            commands::cloud_standing,
            commands::cloud_preview,
            commands::cloud_refresh,
            commands::library_list,
            commands::library_search,
            commands::item_read,
            commands::item_create,
            commands::item_write,
            commands::item_place,
            commands::item_rename,
            commands::item_duplicate,
            commands::item_delete,
            commands::trash_empty,
            commands::image_save,
            commands::image_load,
            commands::store_load,
            commands::store_update,
            commands::desks_list,
            commands::item_send,
            commands::set_native_background_color,
            commands::set_native_selection_tint,
            #[cfg(target_os = "ios")]
            shortcuts::asked,
            #[cfg(desktop)]
            desktop::set_summon_shortcut,
            #[cfg(desktop)]
            desktop::write_binary_file,
        ])
        .build(tauri::generate_context!())
        .expect("Ennous Jot couldn't start");

    // Before the event loop: a shortcut can come first.
    #[cfg(target_os = "ios")]
    shortcuts::setup(app.handle());

    app.run(|_app, _event| {
        // A click on the Dock icon while the window is closed.
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen { .. } = _event {
            desktop::show(_app);
        }
    });
}
