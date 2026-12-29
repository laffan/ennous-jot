//! Ennous's desks, and putting an item into one.
//!
//! A desk in Ennous's iCloud container is a folder Jot can write to, so
//! an item goes straight into its `Inbox/` and Ennous takes it in as it
//! would any file that arrived there. Every other desk (inside Ennous, or
//! in a folder of the user's) is out of reach, and goes by the mailbox
//! (`handoff.rs`).

use crate::names::{free_path, Kind};
use crate::{handoff, images};
use std::fs;
use std::path::{Path, PathBuf};

/// Where an item can be sent.
#[derive(serde::Serialize, serde::Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Desk {
    /// The folder's name for a desk in iCloud, the desk's id for the rest.
    pub id: String,
    pub name: String,
    /// Empty for a desk in iCloud, which every device has.
    pub device_id: String,
    pub device_name: String,
    pub this_device: bool,
}

/// What is being sent.
pub struct Parcel<'a> {
    pub title: &'a str,
    pub kind: Kind,
    pub file: &'a Path,
    pub images: &'a Path,
}

fn is_desk(folder: &Path) -> bool {
    [".ennousdesk", "..ennousdesk.icloud", ".ennous/tree.json", ".ennous/index.json"].iter().any(|p| folder.join(p).exists())
}

/// Desks in the container's `Documents`, by name.
pub fn in_icloud(container: &Path) -> Vec<Desk> {
    let mut out: Vec<Desk> = fs::read_dir(container.join("Documents"))
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.path().is_dir() && is_desk(&e.path()))
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .map(|name| Desk { id: name.clone(), name, device_id: String::new(), device_name: String::new(), this_device: false })
        .collect();
    out.sort_by_key(|d| d.name.to_lowercase());
    out
}

/// Write into a desk's folder; the name it got there.
pub fn deliver(container: &Path, desk: &Desk, parcel: &Parcel) -> Result<String, String> {
    if !images::is_plain_name(&desk.id) {
        return Err("Not a desk.".into());
    }
    let root = container.join("Documents").join(&desk.id);
    if !is_desk(&root) {
        return Err(format!("{} isn't in iCloud any more.", desk.name));
    }
    put_in(&root, parcel)
}

fn put_in(root: &Path, parcel: &Parcel) -> Result<String, String> {
    let inbox = root.join("Inbox");
    fs::create_dir_all(&inbox).map_err(|e| e.to_string())?;
    // The images go first: a Doc must never be there without them.
    if parcel.kind == Kind::Doc {
        let text = fs::read_to_string(parcel.file).map_err(|e| e.to_string())?;
        for (name, from) in images::files(parcel.images, &text) {
            let to = root.join("Images").join(&name);
            if !to.exists() {
                copy_whole(&from, &to)?;
            }
        }
    }
    let to = free_path(&inbox, parcel.title, parcel.kind.ext());
    copy_whole(parcel.file, &to)?;
    Ok(to.file_stem().unwrap_or_default().to_string_lossy().into_owned())
}

/// A copy that appears complete or not at all.
pub(crate) fn copy_whole(from: &Path, to: &Path) -> Result<(), String> {
    let bytes = fs::read(from).map_err(|e| e.to_string())?;
    if let Some(dir) = to.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    crate::atomic::write_atomic(to, &bytes).map_err(|e| e.to_string())
}

/// Everywhere an item can go: desks in iCloud, then the desks of this
/// device, then those of others.
pub fn all(container: Option<&Path>, mailboxes: &[PathBuf], this_device: Option<&str>) -> Vec<Desk> {
    let mut out = container.map(in_icloud).unwrap_or_default();
    let mut rest: Vec<Desk> = Vec::new();
    for mailbox in mailboxes {
        for desk in handoff::desks(mailbox, this_device) {
            if !rest.iter().any(|d| d.id == desk.id && d.device_id == desk.device_id) {
                rest.push(desk);
            }
        }
    }
    rest.sort_by_key(|d| (!d.this_device, d.device_name.to_lowercase(), d.name.to_lowercase()));
    out.extend(rest);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_doc_arrives_with_its_images_under_a_free_name() {
        let d = tempfile::tempdir().unwrap();
        let desk_root = d.path().join("ennous/Documents/Writing");
        fs::create_dir_all(desk_root.join("Inbox")).unwrap();
        fs::write(desk_root.join(".ennousdesk"), "{}").unwrap();
        fs::write(desk_root.join("Inbox/Plan.md"), "older").unwrap();
        fs::create_dir_all(d.path().join("ennous/Documents/Not a desk")).unwrap();
        fs::create_dir_all(d.path().join("Images")).unwrap();
        fs::write(d.path().join("Images/cow-1.png"), "moo").unwrap();
        fs::write(d.path().join("Plan ~abcd2345.md"), "Plan\n![](cow-1.png)").unwrap();

        let desks = all(Some(&d.path().join("ennous")), &[], None);
        assert_eq!(desks.iter().map(|d| d.name.as_str()).collect::<Vec<_>>(), ["Writing"]);
        let parcel = Parcel {
            title: "Plan",
            kind: Kind::Doc,
            file: &d.path().join("Plan ~abcd2345.md"),
            images: &d.path().join("Images"),
        };
        let name = deliver(&d.path().join("ennous"), &desks[0], &parcel).unwrap();
        assert_eq!(name, "Plan 2");
        assert_eq!(fs::read_to_string(desk_root.join("Inbox/Plan 2.md")).unwrap(), "Plan\n![](cow-1.png)");
        assert_eq!(fs::read_to_string(desk_root.join("Inbox/Plan.md")).unwrap(), "older");
        assert_eq!(fs::read_to_string(desk_root.join("Images/cow-1.png")).unwrap(), "moo");
    }

    #[test]
    fn a_desk_that_left_is_an_error() {
        let d = tempfile::tempdir().unwrap();
        let desk = Desk { id: "Gone".into(), name: "Gone".into(), device_id: String::new(), device_name: String::new(), this_device: false };
        let parcel = Parcel { title: "x", kind: Kind::Doc, file: d.path(), images: d.path() };
        assert!(deliver(d.path(), &desk, &parcel).unwrap_err().contains("isn't in iCloud"));
    }
}
