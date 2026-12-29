//! Between the library in iCloud and one of this device's own.
//!
//! With iCloud on there is one library, in the folder iCloud keeps in
//! step. With it off the library is a folder of the app's own, which
//! starts as a copy of that one (`overwrite`) and goes its own way. What
//! was copied is written down (`Copies`), so that when iCloud is turned on
//! again (`give_back`) it is known which side changed an item: the side
//! that did is the one that is right, and where both did, both are kept.
//!
//! Nothing written here is ever deleted by any of this. What an overwrite
//! replaces goes to the Trash.

use crate::atomic::write_atomic;
use crate::library::{ago, err, file_of, keep_version, move_file, remove, Entry, Item, Library, Place, Res};
use crate::names::{derived_id, file_name};
use crate::{icloud, sha256_hex, store};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

const STORES: [&str; 2] = ["settings", "styles"];

/// What an item was when it was copied out of iCloud.
#[derive(serde::Serialize, serde::Deserialize, Clone)]
struct Copied {
    hash: String,
    place: Place,
}

struct Copies {
    path: PathBuf,
    of: HashMap<String, Copied>,
}

impl Copies {
    fn read(path: &Path) -> Copies {
        let of = fs::read(path).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        Copies { path: path.to_path_buf(), of }
    }

    fn keep(&self) -> Res<()> {
        write_atomic(&self.path, &serde_json::to_vec(&self.of).map_err(err)?).map_err(err)
    }

    fn changed_since(&self, id: &str, hash: &str) -> bool {
        self.of.get(id).is_none_or(|c| c.hash != hash)
    }
}

/// What a refresh would do to one item.
#[derive(serde::Serialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum What {
    /// Not on this device.
    New,
    /// Changed in iCloud since, and not here.
    Newer,
    /// Changed here as well: the one here goes to the Trash.
    Replaces,
    /// The same words in another folder.
    Moves,
    /// Known to iCloud and not downloaded, so nothing can be said yet.
    Waiting,
    /// Only on this device. The Trash, or with iCloud on, left to upload.
    Here,
}

#[derive(serde::Serialize, Clone, Debug)]
pub struct Change {
    pub what: What,
    pub item: Item,
}

#[derive(serde::Serialize, Clone, Debug, Default)]
pub struct Preview {
    /// How many items iCloud has.
    pub total: usize,
    pub changes: Vec<Change>,
    /// Whether the settings or the styles there are other ones.
    pub settings: bool,
}

#[derive(serde::Serialize, Clone, Copy, Debug, Default, PartialEq)]
pub struct Moved {
    pub items: usize,
    /// Still in iCloud, and so left out.
    pub waiting: usize,
}

fn hash_of(e: &Entry) -> Res<String> {
    Ok(sha256_hex(&fs::read(&e.path).map_err(err)?))
}

fn by_id(library: &Library) -> HashMap<String, Entry> {
    library.entries().into_iter().map(|e| (e.id.clone(), e)).collect()
}

/// What `overwrite` would do, and nothing done.
pub fn preview(cloud: &mut Library, here: &mut Library, copies: &Path) -> Res<Preview> {
    let copies = Copies::read(copies);
    let mut mine = by_id(here);
    let theirs = cloud.entries();
    let mut out = Preview { total: theirs.len(), ..Preview::default() };
    for c in &theirs {
        let l = mine.remove(&c.id);
        let what = match &l {
            _ if !c.here => What::Waiting,
            None => What::New,
            Some(l) => {
                let now = hash_of(l)?;
                if now != hash_of(c)? {
                    if copies.changed_since(&c.id, &now) { What::Replaces } else { What::Newer }
                } else if l.place != c.place {
                    What::Moves
                } else {
                    continue;
                }
            }
        };
        out.changes.push(Change { what, item: cloud.describe(c) });
    }
    for l in mine.values().filter(|l| l.place != Place::Trash) {
        out.changes.push(Change { what: What::Here, item: here.describe(l) });
    }
    out.changes.sort_by(|a, b| b.item.modified.cmp(&a.item.modified).then(a.item.id.cmp(&b.item.id)));
    out.settings = STORES.iter().any(|name| {
        let there = store::peek(&cloud.meta_dir(), name);
        there.is_some() && there != store::peek(&here.meta_dir(), name)
    });
    Ok(out)
}

/// Make `here` what `cloud` is. An item with changes of its own, or that
/// iCloud doesn't have, goes to the Trash; one that iCloud has yet to
/// deliver is left as it is here.
pub fn overwrite(cloud: &mut Library, here: &mut Library, copies: &Path) -> Res<Moved> {
    let mut copies = Copies::read(copies);
    let mut mine = by_id(here);
    let mut done = Moved::default();
    let theirs = cloud.entries();
    if theirs.is_empty() && !mine.is_empty() {
        // More likely not listed yet than emptied on purpose.
        return Err("iCloud has nothing in it, so nothing here was changed.".into());
    }
    for c in theirs {
        let l = mine.remove(&c.id);
        if !c.here {
            done.waiting += 1;
            continue;
        }
        let bytes = fs::read(&c.path).map_err(err)?;
        let hash = sha256_hex(&bytes);
        let to = here.root().join(c.place.folder()).join(file_of(&c));
        let now = l.as_ref().map(hash_of).transpose()?;
        if let (Some(l), Some(now)) = (&l, &now) {
            if *now != hash && copies.changed_since(&c.id, now) {
                set_aside(here, l)?;
            }
        }
        if now.as_ref() != Some(&hash) || l.as_ref().is_some_and(|l| l.path != to) {
            // The new one is there before the old one goes.
            write_atomic(&to, &bytes).map_err(err)?;
            ago(&to, c.modified);
            if let Some(l) = l.filter(|l| l.path != to) {
                remove(&l)?;
            }
            done.items += 1;
        }
        copies.of.insert(c.id.clone(), Copied { hash, place: c.place });
    }
    for l in mine.values().filter(|l| l.place != Place::Trash) {
        here.place(&l.id, Place::Trash)?;
    }
    for (name, from) in images(cloud) {
        let to = here.images_dir().join(name);
        if !to.exists() {
            fs::create_dir_all(here.images_dir()).map_err(err)?;
            fs::copy(from, to).map_err(err)?;
        }
    }
    for name in STORES {
        store::replace(&cloud.meta_dir(), &here.meta_dir(), name)?;
    }
    copies.keep()?;
    Ok(done)
}

/// Keep what an item says now as another one, in the Trash. Its id comes
/// from its content, so doing this twice makes one.
fn set_aside(here: &Library, e: &Entry) -> Res<()> {
    let bytes = fs::read(&e.path).map_err(err)?;
    let id = derived_id(&sha256_hex(&bytes));
    let to = here.root().join(Place::Trash.folder()).join(file_name(&e.named, &id, e.kind));
    write_atomic(&to, &bytes).map_err(err)?;
    ago(&to, e.modified);
    Ok(())
}

/// Bring what was written while iCloud was off into the library in iCloud,
/// and leave nothing behind but what can't be settled yet: an item whose
/// other half is still on its way waits for the next time.
///
/// An item missing from either side is never read as deleted. It may only
/// not have been listed yet. Says how many items iCloud's library got.
pub fn give_back(cloud: &mut Library, local: &mut Library, copies: &Path) -> usize {
    let known = Copies::read(copies);
    let mut theirs = by_id(cloud);
    let mut moved = 0;
    let mut left = 0;
    for l in local.entries() {
        match settle(cloud, theirs.remove(&l.id), &l, &known) {
            Ok(Some(n)) => moved += n,
            Ok(None) => left += 1,
            Err(e) => {
                eprintln!("[library] {}: {e}", l.path.display());
                left += 1;
            }
        }
    }
    for (name, from) in images(local) {
        let to = cloud.images_dir().join(name);
        if to.exists() {
            let same = fs::read(&to).ok().is_some_and(|there| fs::read(&from).ok() == Some(there));
            if same {
                let _ = fs::remove_file(from);
            }
        } else {
            let _ = move_file(&from, &to);
        }
    }
    for name in STORES {
        store::join(&local.meta_dir(), &cloud.meta_dir(), name);
    }
    if left == 0 {
        let _ = fs::remove_file(copies);
    }
    moved
}

/// One item of `give_back`: 1 when iCloud's library changed for it, None
/// when it has to wait.
fn settle(cloud: &mut Library, c: Option<Entry>, l: &Entry, known: &Copies) -> Res<Option<usize>> {
    let Some(c) = c else {
        move_file(&l.path, &cloud.root().join(l.place.folder()).join(file_of(l)))?;
        return Ok(Some(1));
    };
    let base = known.of.get(&l.id);
    let mut changed = 0;
    let bytes = fs::read(&l.path).map_err(err)?;
    let now = sha256_hex(&bytes);
    if known.changed_since(&l.id, &now) {
        if !c.here {
            icloud::start_download(&c.path);
            return Ok(None);
        }
        let there = hash_of(&c)?;
        if there != now {
            if base.is_some_and(|b| b.hash == there) {
                write_atomic(&c.path, &bytes).map_err(err)?;
                ago(&c.path, l.modified);
            } else {
                keep_version(&c, &l.path).ok_or("The other version couldn't be kept.")?;
            }
            changed = 1;
        }
    }
    // Filed somewhere else here, and not there.
    if base.is_some_and(|b| b.place == c.place && b.place != l.place) {
        cloud.place(&l.id, l.place)?;
        changed = 1;
    }
    remove(l)?;
    Ok(Some(changed))
}

/// The pictures that are here to be copied.
fn images(library: &Library) -> Vec<(String, PathBuf)> {
    let files = fs::read_dir(library.images_dir()).into_iter().flatten().flatten();
    files
        .filter(|f| f.metadata().is_ok_and(|m| m.is_file() && icloud::is_here(&m)))
        .map(|f| (f.file_name().to_string_lossy().into_owned(), f.path()))
        .filter(|(name, _)| !name.starts_with('.') && !name.ends_with(".tmp"))
        .collect()
}

/// The files of a library in iCloud that are not on this device, or are on
/// it in an older version.
pub fn not_here(cloud: &Library) -> Vec<PathBuf> {
    let items = cloud.entries().into_iter().filter(|e| !e.here || !icloud::is_current(&e.path)).map(|e| e.path);
    let others = [cloud.images_dir(), cloud.meta_dir()].into_iter().flat_map(|dir| {
        fs::read_dir(&dir).into_iter().flatten().flatten().filter_map(move |f| {
            let name = f.file_name().to_string_lossy().into_owned();
            if let Some(listed) = name.strip_prefix('.').and_then(|n| n.strip_suffix(".icloud")) {
                return Some(dir.join(listed));
            }
            let far = f.metadata().is_ok_and(|m| m.is_file() && !icloud::is_here(&m));
            (far && !name.starts_with('.')).then(|| f.path())
        })
    });
    items.chain(others).collect()
}

/// What a refresh would fetch when the library is the one in iCloud: it
/// has no other copy to overwrite, only files that are missing or old. An
/// item that has yet to be uploaded is said, and left alone.
pub fn preview_fetch(cloud: &mut Library) -> Preview {
    let all = cloud.entries();
    let mut out = Preview { total: all.len(), ..Preview::default() };
    for e in &all {
        let what = if !e.here {
            What::New
        } else if icloud::is_uploaded(&e.path) == Some(false) {
            out.total -= 1;
            What::Here
        } else if !icloud::is_current(&e.path) {
            What::Newer
        } else {
            continue;
        };
        out.changes.push(Change { what, item: cloud.describe(e) });
    }
    out.changes.sort_by(|a, b| b.item.modified.cmp(&a.item.modified).then(a.item.id.cmp(&b.item.id)));
    out
}

/// Where things stand with iCloud, asked of each file.
#[derive(serde::Serialize, Clone, Debug, Default)]
pub struct Standing {
    pub items: usize,
    /// Those iCloud says it has.
    pub sent: usize,
    /// Those it says it hasn't yet.
    pub unsent: usize,
    /// Why, in the system's words, when it gives a reason.
    pub trouble: Option<String>,
}

pub fn standing(cloud: &Library) -> Standing {
    let mut out = Standing::default();
    for e in cloud.entries() {
        out.items += 1;
        match icloud::is_uploaded(&e.path) {
            Some(true) => out.sent += 1,
            Some(false) => {
                out.unsent += 1;
                out.trouble = out.trouble.or_else(|| icloud::upload_error(&e.path));
            }
            // Listed and not downloaded: it came from there.
            None if !e.here => out.sent += 1,
            None => {}
        }
    }
    out
}

#[cfg(test)]
#[path = "mirror_tests.rs"]
mod tests;
