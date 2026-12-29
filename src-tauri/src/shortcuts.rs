//! What Shortcuts, Siri and Control Center ask for on iOS. Their half is
//! Swift, in the app's own Xcode target (`shortcuts/`), because Xcode
//! reads the actions out of that; it calls the functions here
//! (`shortcuts/App/jot.h`).
//!
//! iOS can start the app for a shortcut with nothing on screen. Then there
//! is no page, and Tauri isn't set up beyond what `run` did before the
//! event loop, so a doc is made here and not by the page.

use crate::session::Session;
use std::ffi::{c_char, CStr, CString};
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Emitter, Manager};

static APP: OnceLock<AppHandle> = OnceLock::new();
static ASKED: Mutex<Vec<String>> = Mutex::new(Vec::new());

pub fn setup(app: &AppHandle) {
    let _ = APP.set(app.clone());
}

/// The links asked for since the page last looked. It may not be there yet
/// when one is, so they wait for it here, and an event says there is one.
#[tauri::command]
pub fn asked() -> Vec<String> {
    std::mem::take(&mut *ASKED.lock().unwrap_or_else(|p| p.into_inner()))
}

fn new_doc(text: &str) -> Result<String, String> {
    let app = APP.get().ok_or("Jot isn't ready.")?;
    let item = app.state::<Session>().with_or_open(|l| l.take_text(text))?;
    let _ = app.emit("library-changed", ());
    Ok(format!("ennousjot://open?id={}", item.id))
}

/// # Safety
/// `s` is null or a string that ends in a null.
unsafe fn text_of(s: *const c_char) -> String {
    if s.is_null() {
        return String::new();
    }
    unsafe { CStr::from_ptr(s) }.to_string_lossy().into_owned()
}

/// Make a doc of `text`. `answer` is a link to it, or when this returns
/// false, what went wrong; `jot_free` it. Not on the main thread: finding
/// iCloud can take a while.
///
/// # Safety
/// `text` ends in a null, and `answer` can be written to.
#[no_mangle]
pub unsafe extern "C" fn jot_new_doc(text: *const c_char, answer: *mut *mut c_char) -> bool {
    let text = unsafe { text_of(text) };
    // A panic must not cross into Swift.
    let done = std::panic::catch_unwind(|| new_doc(&text)).unwrap_or_else(|_| Err("Jot couldn't make the doc.".into()));
    let made = done.is_ok();
    let said = done.unwrap_or_else(|e| e).replace('\0', "");
    unsafe { *answer = CString::new(said).unwrap_or_default().into_raw() };
    made
}

/// Have the page follow one of Jot's own links, now or once there is one.
///
/// # Safety
/// `link` ends in a null.
#[no_mangle]
pub unsafe extern "C" fn jot_follow(link: *const c_char) {
    let link = unsafe { text_of(link) };
    ASKED.lock().unwrap_or_else(|p| p.into_inner()).push(link);
    if let Some(app) = APP.get() {
        let _ = app.emit("asked", ());
    }
}

/// # Safety
/// `s` came from `jot_new_doc`, once.
#[no_mangle]
pub unsafe extern "C" fn jot_free(s: *mut c_char) {
    if !s.is_null() {
        drop(unsafe { CString::from_raw(s) });
    }
}
