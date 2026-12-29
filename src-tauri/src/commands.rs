//! What the page can ask for. Everything touches the disk, so everything
//! runs on a blocking thread: a file iCloud has yet to deliver can hold a
//! read up for as long as it likes.

use crate::session::{Session, Status};
use jot_core::desks::{self, Desk, Parcel};
use jot_core::library::{Content, Found, Item, Library, Place, Saved};
use jot_core::mirror::{Moved, Preview, Standing};
use jot_core::names::Kind;
use jot_core::{handoff, icloud, images, now_ms, store};
use serde_json::{Map, Value};
use tauri::{AppHandle, Manager};

type Res<T> = Result<T, String>;

async fn off_main<T: Send + 'static>(
    app: AppHandle,
    ask: impl FnOnce(&Session) -> Res<T> + Send + 'static,
) -> Res<T> {
    tauri::async_runtime::spawn_blocking(move || ask(&app.state::<Session>())).await.map_err(|e| e.to_string())?
}

async fn library<T: Send + 'static>(
    app: AppHandle,
    ask: impl FnOnce(&mut Library) -> Res<T> + Send + 'static,
) -> Res<T> {
    off_main(app, |s| s.with(ask)).await
}

#[derive(serde::Serialize)]
pub struct Opened {
    #[serde(flatten)]
    status: Status,
    items: Vec<Item>,
    settings: Map<String, Value>,
    styles: Map<String, Value>,
}

fn everything(s: &Session, status: Status) -> Res<Opened> {
    s.with(|l| {
        l.surface_conflicts();
        let dir = l.meta_dir();
        Ok(Opened { status, items: l.list(), settings: store::load(&dir, "settings"), styles: store::load(&dir, "styles") })
    })
}

/// Hear of changes in the folder the library is in now.
fn listen(app: &AppHandle, root: &str) {
    #[cfg(desktop)]
    crate::desktop::watch(app, std::path::Path::new(root));
    #[cfg(mobile)]
    let _ = tauri_plugin_jot::watch(app, root);
}

/// Open the library and say what is in it.
#[tauri::command]
pub async fn library_open(app: AppHandle) -> Res<Opened> {
    let handle = app.clone();
    let opened = off_main(app, |s| everything(s, s.open())).await?;
    listen(&handle, &opened.status.root);
    // Ennous lists its desks only once there is a mailbox to list them in,
    // so it is made now and not when the first item is being sent.
    tauri::async_runtime::spawn(off_main(handle, |s| {
        s.mailboxes(icloud::container(icloud::ENNOUS).as_deref());
        Ok(())
    }));
    Ok(opened)
}

/// Keep the library in iCloud, or on this device alone.
#[tauri::command]
pub async fn cloud_use(app: AppHandle, on: bool) -> Res<Moved> {
    let handle = app.clone();
    let (status, moved) = off_main(app, move |s| s.use_cloud(on)).await?;
    listen(&handle, &status.root);
    Ok(moved)
}

#[tauri::command]
pub async fn cloud_standing(app: AppHandle) -> Res<Standing> {
    off_main(app, |s| s.standing()).await
}

#[tauri::command]
pub async fn cloud_preview(app: AppHandle) -> Res<Preview> {
    off_main(app, |s| s.preview()).await
}

#[tauri::command]
pub async fn cloud_refresh(app: AppHandle) -> Res<Moved> {
    off_main(app, |s| s.refresh()).await
}

#[tauri::command]
pub async fn library_list(app: AppHandle) -> Res<Vec<Item>> {
    library(app, |l| {
        l.surface_conflicts();
        Ok(l.list())
    })
    .await
}

#[tauri::command]
pub async fn library_search(app: AppHandle, query: String) -> Res<Vec<Found>> {
    library(app, move |l| Ok(l.search(&query))).await
}

#[tauri::command]
pub async fn item_read(app: AppHandle, id: String) -> Res<Content> {
    library(app, move |l| l.read(&id)).await
}

#[tauri::command]
pub async fn item_create(app: AppHandle, kind: Kind, place: Place, title: String, content: String) -> Res<Content> {
    library(app, move |l| l.create(kind, place, &title, &content)).await
}

#[tauri::command]
pub async fn item_write(app: AppHandle, id: String, content: String, base: String) -> Res<Saved> {
    library(app, move |l| l.write(&id, &content, &base)).await
}

#[tauri::command]
pub async fn item_place(app: AppHandle, id: String, place: Place) -> Res<Item> {
    library(app, move |l| l.place(&id, place)).await
}

#[tauri::command]
pub async fn item_rename(app: AppHandle, id: String, title: Option<String>) -> Res<Item> {
    library(app, move |l| l.rename(&id, title.as_deref())).await
}

#[tauri::command]
pub async fn item_duplicate(app: AppHandle, id: String) -> Res<Item> {
    library(app, move |l| l.duplicate(&id)).await
}

#[tauri::command]
pub async fn item_delete(app: AppHandle, id: String) -> Res<()> {
    library(app, move |l| l.delete(&id)).await
}

#[tauri::command]
pub async fn trash_empty(app: AppHandle) -> Res<usize> {
    library(app, |l| l.empty_trash()).await
}

#[tauri::command]
pub async fn image_save(app: AppHandle, name: String, data_url: String) -> Res<String> {
    library(app, move |l| images::save(&l.images_dir(), &name, &data_url)).await
}

#[tauri::command]
pub async fn image_load(app: AppHandle, name: String) -> Res<String> {
    library(app, move |l| images::load(&l.images_dir(), &name)).await
}

fn known_store(name: &str) -> Res<()> {
    if matches!(name, "settings" | "styles") { Ok(()) } else { Err(format!("No store called {name}.")) }
}

#[tauri::command]
pub async fn store_load(app: AppHandle, name: String) -> Res<Map<String, Value>> {
    known_store(&name)?;
    library(app, move |l| Ok(store::load(&l.meta_dir(), &name))).await
}

#[tauri::command]
pub async fn store_update(app: AppHandle, name: String, patch: Map<String, Value>) -> Res<Map<String, Value>> {
    known_store(&name)?;
    library(app, move |l| store::update(&l.meta_dir(), &name, patch, now_ms())).await
}

/// Every desk an item can go to.
#[tauri::command]
pub async fn desks_list(app: AppHandle) -> Res<Vec<Desk>> {
    off_main(app, |s| {
        let container = icloud::container(icloud::ENNOUS);
        let boxes = s.mailboxes(container.as_deref());
        Ok(desks::all(container.as_deref(), &boxes, icloud::device_id().as_deref()))
    })
    .await
}

/// Send a copy to a desk. What becomes of the item here is the page's to
/// decide, once this has said it worked.
#[tauri::command]
pub async fn item_send(app: AppHandle, id: String, desk: Desk) -> Res<()> {
    off_main(app, move |s| {
        let container = icloud::container(icloud::ENNOUS);
        let boxes = s.mailboxes(container.as_deref());
        let (item, file, images) = s.with(|l| {
            let (item, file) = l.file(&id)?;
            Ok((item, file, l.images_dir()))
        })?;
        let parcel = Parcel { title: &item.title, kind: item.kind, file: &file, images: &images };
        if desk.device_id.is_empty() {
            let container = container.ok_or("Ennous's iCloud folder can't be reached.")?;
            return desks::deliver(&container, &desk, &parcel).map(|_| ());
        }
        let mailbox = boxes
            .iter()
            .find(|b| handoff::desks(b, None).iter().any(|d| d.id == desk.id && d.device_id == desk.device_id))
            .ok_or_else(|| format!("{} isn't listed by Ennous any more.", desk.name))?;
        handoff::leave(mailbox, &desk, &parcel).map(|_| ())
    })
    .await
}

/// Colour what is behind the page (iOS): it shows in the overscroll, on
/// rotation, and under the keyboard as it moves.
#[tauri::command]
pub async fn set_native_background_color(app: AppHandle, label: String, color: String) -> Res<()> {
    let _ = label;
    tauri_plugin_jot::set_colors(&app, Some(color), None)
}

/// The system's own selection and caret, which the page can't reach.
#[tauri::command]
pub async fn set_native_selection_tint(app: AppHandle, label: String, color: String) -> Res<()> {
    let _ = label;
    tauri_plugin_jot::set_colors(&app, None, Some(color))
}
