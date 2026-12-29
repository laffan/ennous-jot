//! The mailbox between Jot and Ennous, for desks Jot can't write to.
//!
//! ```text
//! <Ennous's container>/Handoff/desks/<deviceId>.json     Ennous writes
//!                      Handoff/outbox/<sendId>/request.json   Jot writes
//!                                              body.md
//!                                              cow-1f2e3d4c.png
//! ```
//!
//! Each device running Ennous lists the desks only it has. Jot leaves an
//! item addressed to one desk on one device; that device's Ennous files
//! it and deletes the folder. The mailbox is outside `Documents`, so it
//! isn't shown in iCloud Drive. `HANDOFF.md` is the same in both repos,
//! and `src-tauri/src/handoff.rs` in Ennous is the other end.
//!
//! iCloud brings files one at a time and in any order: `request.json`
//! names every file with its hash, and nothing is taken until all match.

use crate::desks::{copy_whole, Desk, Parcel};
use crate::names::{new_id, Kind};
use crate::{icloud, images, now_ms, sha256_hex};
use std::fs;
use std::path::{Path, PathBuf};

pub const VERSION: u32 = 1;

/// Ennous writes its list again every day it is used. A device that hasn't
/// for this long was probably wiped or replaced, and anything sent to it
/// would never arrive.
const FORGOTTEN_MS: u64 = 60 * 24 * 60 * 60 * 1000;

#[derive(serde::Serialize, serde::Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DeviceDesks {
    pub version: u32,
    pub device_id: String,
    pub device_name: String,
    /// When it was last written, in ms.
    #[serde(default)]
    pub seen: u64,
    pub desks: Vec<DeskName>,
}

#[derive(serde::Serialize, serde::Deserialize, Debug)]
pub struct DeskName {
    pub id: String,
    pub name: String,
}

#[derive(serde::Serialize, serde::Deserialize, Debug)]
pub struct FileHash {
    pub name: String,
    pub sha256: String,
}

#[derive(serde::Serialize, serde::Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    pub version: u32,
    pub id: String,
    pub device_id: String,
    pub desk_id: String,
    pub kind: Kind,
    pub title: String,
    pub created: u64,
    pub body: FileHash,
    #[serde(default)]
    pub images: Vec<FileHash>,
}

/// Where the mailbox can be: in Ennous's container, and on a Mac without
/// iCloud in Ennous's own data folder, which an app that isn't sandboxed
/// can reach.
///
/// Made here if there is none. Ennous lists its desks only where Jot has
/// made a mailbox, so that nothing is written for people without Jot.
pub fn mailboxes(container: Option<&Path>, ennous_data: Option<&Path>) -> Vec<PathBuf> {
    let places = container.map(|c| c.join("Handoff")).into_iter();
    let places = places.chain(ennous_data.filter(|d| d.is_dir()).map(|d| d.join("handoff")));
    places.filter(|m| make(m).is_ok()).collect()
}

fn make(mailbox: &Path) -> std::io::Result<()> {
    if mailbox.join("outbox").is_dir() {
        return Ok(());
    }
    fs::create_dir_all(mailbox.join("outbox"))?;
    // iCloud can take its time over an empty folder, but not over a file.
    crate::atomic::write_atomic(&mailbox.join("jot.json"), format!("{{\"version\":{VERSION}}}").as_bytes())
}

/// The desks devices have listed here.
pub fn desks(mailbox: &Path, this_device: Option<&str>) -> Vec<Desk> {
    let dir = mailbox.join("desks");
    let mut out = Vec::new();
    for file in fs::read_dir(&dir).into_iter().flatten().flatten() {
        let name = file.file_name().to_string_lossy().into_owned();
        if let Some(real) = name.strip_prefix('.').and_then(|n| n.strip_suffix(".icloud")) {
            icloud::start_download(&dir.join(real));
            continue;
        }
        let Some(list) = fs::read(file.path()).ok().and_then(|b| serde_json::from_slice::<DeviceDesks>(&b).ok()) else {
            continue;
        };
        if list.version != VERSION || (list.seen > 0 && list.seen + FORGOTTEN_MS < now_ms()) {
            continue;
        }
        for desk in list.desks {
            out.push(Desk {
                id: desk.id,
                name: desk.name,
                device_id: list.device_id.clone(),
                device_name: list.device_name.clone(),
                this_device: this_device == Some(list.device_id.as_str()),
            });
        }
    }
    out
}

/// Leave an item for `desk`. Built beside the outbox and renamed into it,
/// so on this device it is there whole or not at all.
pub fn leave(mailbox: &Path, desk: &Desk, parcel: &Parcel) -> Result<String, String> {
    let id = format!("{:x}-{}", now_ms(), new_id());
    let outbox = mailbox.join("outbox");
    let building = outbox.join(format!(".{id}"));
    let done = (|| {
        let hash = |p: &Path| fs::read(p).map(|b| sha256_hex(&b)).map_err(|e| e.to_string());
        let body = format!("body.{}", parcel.kind.ext());
        copy_whole(parcel.file, &building.join(&body))?;
        let mut sent = Vec::new();
        if parcel.kind == Kind::Doc {
            let text = fs::read_to_string(parcel.file).map_err(|e| e.to_string())?;
            for (name, from) in images::files(parcel.images, &text) {
                copy_whole(&from, &building.join(&name))?;
                sent.push(FileHash { sha256: hash(&from)?, name });
            }
        }
        let request = Request {
            version: VERSION,
            id: id.clone(),
            device_id: desk.device_id.clone(),
            desk_id: desk.id.clone(),
            kind: parcel.kind,
            title: parcel.title.to_string(),
            created: now_ms(),
            body: FileHash { sha256: hash(parcel.file)?, name: body },
            images: sent,
        };
        let json = serde_json::to_vec_pretty(&request).map_err(|e| e.to_string())?;
        crate::atomic::write_atomic(&building.join("request.json"), &json).map_err(|e| e.to_string())?;
        fs::rename(&building, outbox.join(&id)).map_err(|e| e.to_string())
    })();
    if done.is_err() {
        let _ = fs::remove_dir_all(&building);
    }
    done.map(|_| id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_letter_names_everything_in_it() {
        let d = tempfile::tempdir().unwrap();
        let mailbox = d.path().join("Handoff");
        let nowhere = d.path().join("nothing here");
        assert_eq!(mailboxes(Some(d.path()), Some(&nowhere)), [mailbox.clone()]);
        assert!(mailbox.join("jot.json").exists() && !nowhere.exists());
        fs::create_dir_all(mailbox.join("desks")).unwrap();
        let list = r#"{"version":1,"deviceId":"ipad1","deviceName":"iPad","desks":[{"id":"d1","name":"Home"}]}"#;
        fs::write(mailbox.join("desks/ipad1.json"), list).unwrap();
        fs::write(mailbox.join("desks/other.json"), r#"{"version":9}"#).unwrap();
        let wiped = list.replace("ipad1", "ipad0").replace(r#""desks""#, r#""seen":1000,"desks""#);
        fs::write(mailbox.join("desks/ipad0.json"), wiped).unwrap();
        let desks = desks(&mailbox, Some("ipad1"));
        assert_eq!(desks.len(), 1);
        assert!(desks[0].this_device);

        fs::create_dir_all(d.path().join("Images")).unwrap();
        fs::write(d.path().join("Images/cow.png"), "moo").unwrap();
        fs::write(d.path().join("a.md"), "Hi ![](cow.png)").unwrap();
        let parcel = Parcel { title: "Hi", kind: Kind::Doc, file: &d.path().join("a.md"), images: &d.path().join("Images") };
        let id = leave(&mailbox, &desks[0], &parcel).unwrap();
        let dir = mailbox.join("outbox").join(id);
        let r: Request = serde_json::from_slice(&fs::read(dir.join("request.json")).unwrap()).unwrap();
        assert_eq!((r.device_id.as_str(), r.desk_id.as_str(), r.title.as_str()), ("ipad1", "d1", "Hi"));
        assert_eq!(r.images[0].sha256, sha256_hex(b"moo"));
        assert_eq!(fs::read_dir(mailbox.join("outbox")).unwrap().count(), 1);
    }
}
