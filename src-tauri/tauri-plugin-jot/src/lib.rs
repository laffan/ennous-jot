//! The Swift half does what a page can't on iOS: raise the keyboard
//! without a tap, hear the Pencil's double tap, colour what is behind the
//! page, read the clipboard, and be told when iCloud has brought something.
//! Elsewhere every call is a quiet no-op.

use serde::{Deserialize, Serialize};
use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
use tauri::{AppHandle, Manager, Runtime};

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_jot);

struct Native<R: Runtime>(Option<PluginHandle<R>>);

#[derive(Deserialize)]
struct Nothing {}

fn ask<R: Runtime>(app: &AppHandle<R>, what: &str, with: impl Serialize) -> Result<(), String> {
    #[cfg(target_os = "ios")]
    if let Some(handle) = app.state::<Native<R>>().0.as_ref() {
        return handle.run_mobile_plugin::<Nothing>(what, with).map(|_| ()).map_err(|e| e.to_string());
    }
    let _ = (app, what, with, std::marker::PhantomData::<Nothing>);
    Ok(())
}

/// Bring the keyboard up for whatever the page has focused.
#[tauri::command]
async fn raise_keyboard<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    ask(&app, "raiseKeyboard", ())
}

/// The text on the clipboard. `has` without `text` is text iOS wasn't
/// allowed to give.
#[derive(Default, Serialize, Deserialize)]
pub struct Clip {
    has: bool,
    text: Option<String>,
}

#[tauri::command]
async fn clipboard<R: Runtime>(app: AppHandle<R>) -> Result<Clip, String> {
    #[cfg(target_os = "ios")]
    {
        // Not `ask`: this can wait for the person to answer iOS.
        let handle = app.state::<Native<R>>().0.clone().ok_or("Jot's native half isn't here.")?;
        handle.run_mobile_plugin_async("clipboard", ()).await.map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "ios"))]
    {
        let _ = app;
        Ok(Clip::default())
    }
}

/// A tap under the finger: "light", or "done".
#[tauri::command]
async fn haptic<R: Runtime>(app: AppHandle<R>, kind: String) -> Result<(), String> {
    ask(&app, "haptic", args(&[("kind", Some(kind))]))
}

/// Whether light and dark are the system's to choose ("auto") or have been
/// chosen ("fixed").
#[tauri::command]
async fn appearance<R: Runtime>(app: AppHandle<R>, kind: String) -> Result<(), String> {
    ask(&app, "setColors", args(&[("appearance", Some(kind))]))
}

pub fn set_colors<R: Runtime>(app: &AppHandle<R>, back: Option<String>, tint: Option<String>) -> Result<(), String> {
    ask(app, "setColors", args(&[("back", back), ("tint", tint)]))
}

/// Send the `library-changed` event when iCloud touches anything under
/// `path`. Again for another path replaces the first.
pub fn watch<R: Runtime>(app: &AppHandle<R>, path: &str) -> Result<(), String> {
    ask(app, "watch", args(&[("path", Some(path.to_string()))]))
}

fn args(pairs: &[(&'static str, Option<String>)]) -> std::collections::BTreeMap<&'static str, String> {
    pairs.iter().filter_map(|(k, v)| v.clone().map(|v| (*k, v))).collect()
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("jot")
        .invoke_handler(tauri::generate_handler![raise_keyboard, haptic, appearance, clipboard])
        .setup(|app, _api| {
            #[cfg(target_os = "ios")]
            app.manage(Native::<R>(Some(_api.register_ios_plugin(init_plugin_jot)?)));
            #[cfg(not(target_os = "ios"))]
            app.manage(Native::<R>(None));
            Ok(())
        })
        .build()
}
