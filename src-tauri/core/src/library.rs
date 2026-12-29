//! The items, as files.
//!
//! ```text
//! <root>/Inbox/    Shopping list ~k3f9a2bc.md
//!        Pinned/   Address book ~m2n8p4qr.md
//!        Archive/  Sketch ~x7y6z5ab.ennousnote
//!        Trash/
//!        Images/   cow-1f2e3d4c.png
//!        .jot/     settings.json  styles.json
//! ```
//!
//! There is no index and no tree. A folder is a state, a name carries the
//! id, and listing the folders is the whole truth, so iCloud can bring
//! files in any order, one at a time, and no two files have to agree.
//!
//! Each save names the text it started from (`base`). When the file no
//! longer holds that text, another device got there first: nothing is
//! written, and the front end merges and saves again.

use crate::atomic::write_atomic;
use crate::names::{derived_id, file_name, new_id, split_stem, Kind};
use crate::{ennousnote, icloud, sha256_hex, titles};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

#[derive(serde::Serialize, serde::Deserialize, Clone, Copy, Debug, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
pub enum Place {
    Inbox,
    Pinned,
    Archive,
    Trash,
}

impl Place {
    pub const ALL: [Place; 4] = [Place::Inbox, Place::Pinned, Place::Archive, Place::Trash];

    pub fn folder(self) -> &'static str {
        match self {
            Place::Inbox => "Inbox",
            Place::Pinned => "Pinned",
            Place::Archive => "Archive",
            Place::Trash => "Trash",
        }
    }
}

#[derive(serde::Serialize, Clone, Debug, PartialEq)]
pub struct Item {
    pub id: String,
    pub kind: Kind,
    pub place: Place,
    pub title: String,
    pub excerpt: String,
    /// Milliseconds since 1970.
    pub modified: u64,
    /// False while the content is still in iCloud.
    pub here: bool,
}

#[derive(serde::Serialize, Clone, Debug)]
pub struct Content {
    pub item: Item,
    pub content: String,
    pub hash: String,
}

/// How a save ended.
#[derive(serde::Serialize, Clone, Debug)]
#[serde(tag = "state", rename_all = "lowercase")]
pub enum Saved {
    Saved { item: Item, hash: String },
    /// The file changed since `base`: this is what it holds now.
    Changed { item: Item, content: String, hash: String },
    /// The file is gone, deleted on another device.
    Gone,
}

/// An item a search found. `line` is the one with the words in it, or
/// empty when they are in the title, which is shown anyway.
#[derive(serde::Serialize, Clone, Debug, PartialEq)]
pub struct Found {
    pub id: String,
    pub line: String,
}

/// What was read out of a file last time, so listing reads only what is new.
#[derive(serde::Serialize, serde::Deserialize, Clone, Debug)]
struct Seen {
    modified: u64,
    len: u64,
    title: String,
    excerpt: String,
}

pub(crate) struct Entry {
    pub path: PathBuf,
    pub id: String,
    pub kind: Kind,
    pub place: Place,
    pub named: String,
    pub modified: u64,
    len: u64,
    pub here: bool,
}

pub struct Library {
    root: PathBuf,
    cache_path: PathBuf,
    seen: HashMap<String, Seen>,
    dirty: bool,
}

pub(crate) type Res<T> = Result<T, String>;
pub(crate) fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn ms(t: std::io::Result<SystemTime>) -> u64 {
    t.ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_millis() as u64).unwrap_or(0)
}

impl Library {
    /// `cache_dir` is this device's own; the root may sync.
    pub fn open(root: PathBuf, cache_dir: &Path) -> Library {
        for place in Place::ALL {
            let _ = fs::create_dir_all(root.join(place.folder()));
        }
        let cache_path = cache_dir.join("list-cache.json");
        let seen = fs::read(&cache_path).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        Library { root, cache_path, seen, dirty: false }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn images_dir(&self) -> PathBuf {
        self.root.join("Images")
    }

    pub fn meta_dir(&self) -> PathBuf {
        self.root.join(".jot")
    }

    pub(crate) fn entries(&self) -> Vec<Entry> {
        let mut out: Vec<Entry> = Vec::new();
        let mut at: HashMap<String, usize> = HashMap::new();
        for place in Place::ALL {
            let dir = self.root.join(place.folder());
            let Ok(files) = fs::read_dir(&dir) else { continue };
            for file in files.flatten() {
                let Some(e) = entry_of(&dir, &file, place) else { continue };
                // One id in two folders: moved here on one device and there
                // on another. The one touched last is the item, and the
                // other goes once the winner's content is really here.
                match at.get(&e.id) {
                    Some(&i) if out[i].modified >= e.modified => continue,
                    Some(&i) => out[i] = e,
                    None => {
                        at.insert(e.id.clone(), out.len());
                        out.push(e);
                    }
                }
            }
        }
        out
    }

    /// By name first, which asks the disk about one file and not all.
    fn find(&self, id: &str) -> Option<Entry> {
        let mark = format!("~{id}.");
        let mut named = Vec::new();
        for place in Place::ALL {
            let dir = self.root.join(place.folder());
            let files = fs::read_dir(&dir).into_iter().flatten().flatten();
            named.extend(files.filter(|f| f.file_name().to_string_lossy().contains(&mark)).filter_map(|f| entry_of(&dir, &f, place)));
        }
        if named.len() == 1 {
            return named.pop();
        }
        self.entries().into_iter().find(|e| e.id == id)
    }

    pub(crate) fn describe(&mut self, e: &Entry) -> Item {
        let mut title = e.named.clone();
        let mut excerpt = String::new();
        let key = e.id.clone();
        let known = self.seen.get(&key).filter(|s| s.modified == e.modified && s.len == e.len).cloned();
        if let Some(s) = known {
            title = if e.kind == Kind::Notebook { title } else { s.title };
            excerpt = s.excerpt;
        } else if e.here {
            if let Ok(bytes) = fs::read(&e.path) {
                match e.kind {
                    Kind::Doc => (title, excerpt) = titles::of_doc(&String::from_utf8_lossy(&bytes)),
                    Kind::Notebook => {
                        excerpt = ennousnote::read_data_json(&bytes).map(|d| titles::of_notebook(&d)).unwrap_or_default()
                    }
                }
                let seen = Seen { modified: e.modified, len: e.len, title: title.clone(), excerpt: excerpt.clone() };
                self.seen.insert(key, seen);
                self.dirty = true;
            }
        } else if let Some(s) = self.seen.get(&key) {
            excerpt = s.excerpt.clone();
        }
        if title.is_empty() {
            title = "Untitled".into();
        }
        Item { id: e.id.clone(), kind: e.kind, place: e.place, title, excerpt, modified: e.modified, here: e.here }
    }

    /// Everything, newest first. Asks iCloud for what it has only listed:
    /// on iOS nothing else would.
    pub fn list(&mut self) -> Vec<Item> {
        let entries = self.entries();
        for e in entries.iter().filter(|e| !e.here) {
            icloud::start_download(&e.path);
        }
        let mut items: Vec<Item> = entries.iter().map(|e| self.describe(e)).collect();
        items.sort_by(|a, b| b.modified.cmp(&a.modified).then(a.id.cmp(&b.id)));
        let before = self.seen.len();
        self.seen.retain(|id, _| entries.iter().any(|e| e.id == *id));
        if self.dirty || self.seen.len() != before {
            if let Ok(json) = serde_json::to_vec(&self.seen) {
                self.dirty = write_atomic(&self.cache_path, &json).is_err();
            }
        }
        items
    }

    /// The items with every word of `query` in them, whatever its case, and
    /// where. What is still in iCloud can't be looked into.
    pub fn search(&self, query: &str) -> Vec<Found> {
        let words: Vec<String> = query.split_whitespace().map(str::to_lowercase).collect();
        if words.is_empty() {
            return Vec::new();
        }
        let look = |e: &Entry| {
            let (content, _) = read_file(e).ok()?;
            let text = if e.kind == Kind::Doc { content } else { titles::all_words(&content) };
            let all = format!("{} {}", if e.kind == Kind::Doc { "" } else { &e.named }, text).to_lowercase();
            let line = || titles::line_with(&text, &words, e.kind == Kind::Doc);
            words.iter().all(|w| all.contains(w)).then(|| Found { id: e.id.clone(), line: line() })
        };
        self.entries().iter().filter(|e| e.here).filter_map(look).collect()
    }

    pub fn read(&mut self, id: &str) -> Res<Content> {
        let e = self.find(id).ok_or("That item isn't here any more.")?;
        if !e.here {
            icloud::start_download(&e.path);
            return Err("Still in iCloud.".into());
        }
        let (content, hash) = read_file(&e)?;
        Ok(Content { item: self.describe(&e), content, hash })
    }

    /// Create an item. Nothing with nothing in it is ever created: the
    /// front end asks for this with the first character.
    pub fn create(&mut self, kind: Kind, place: Place, title: &str, content: &str) -> Res<Content> {
        let id = new_id();
        let title = if title.is_empty() { titles::of_doc(content).0 } else { title.to_string() };
        let path = self.root.join(place.folder()).join(file_name(&title, &id, kind));
        fs::create_dir_all(path.parent().unwrap_or(&self.root)).map_err(err)?;
        let bytes = encode(kind, content)?;
        write_atomic(&path, &bytes).map_err(err)?;
        self.read(&id)
    }

    /// Text from outside the app, as a Doc in the Inbox. An empty one is
    /// never kept, wherever it comes from.
    pub fn take_text(&mut self, text: &str) -> Res<Item> {
        if text.trim().is_empty() {
            return Err("There is no text to make a doc of.".into());
        }
        let text = text.replace("\r\n", "\n").replace('\r', "\n");
        Ok(self.create(Kind::Doc, Place::Inbox, "", &text)?.item)
    }

    pub fn write(&mut self, id: &str, content: &str, base: &str) -> Res<Saved> {
        let Some(e) = self.find(id) else { return Ok(Saved::Gone) };
        let now = fs::read(&e.path).map_err(err)?;
        let bytes = encode(e.kind, content)?;
        let hash = sha256_hex(&bytes);
        if hash != sha256_hex(&now) {
            if sha256_hex(&now) != base {
                let (content, hash) = decode(e.kind, &now)?;
                return Ok(Saved::Changed { item: self.describe(&e), content, hash });
            }
            write_atomic(&e.path, &bytes).map_err(err)?;
        }
        let e = self.find(id).ok_or("The save didn't take.")?;
        Ok(Saved::Saved { item: self.describe(&e), hash })
    }

    /// Put an item somewhere else. Its time of change stays what it was,
    /// so the list doesn't reorder itself around being tidied.
    pub fn place(&mut self, id: &str, place: Place) -> Res<Item> {
        let e = self.find(id).ok_or("That item isn't here any more.")?;
        if e.place != place {
            let to = self.root.join(place.folder()).join(file_of(&e));
            move_file(&e.path, &to)?;
        }
        let e = self.find(id).ok_or("The move didn't take.")?;
        Ok(self.describe(&e))
    }

    /// Give the file the name its item has: a notebook's when it is
    /// renamed, a Doc's when it is put down and not at every keystroke,
    /// since each rename is a file for iCloud to move everywhere.
    pub fn rename(&mut self, id: &str, title: Option<&str>) -> Res<Item> {
        let e = self.find(id).ok_or("That item isn't here any more.")?;
        let title = match title {
            Some(t) => t.to_string(),
            None => self.describe(&e).title,
        };
        let to = e.path.with_file_name(file_name(&title, &e.id, e.kind));
        if e.here && to != e.path {
            fs::rename(&e.path, &to).map_err(err)?;
        }
        let e = self.find(id).ok_or("The rename didn't take.")?;
        Ok(self.describe(&e))
    }

    pub fn duplicate(&mut self, id: &str) -> Res<Item> {
        let c = self.read(id)?;
        let title = if c.item.kind == Kind::Notebook { format!("{} copy", c.item.title) } else { String::new() };
        Ok(self.create(c.item.kind, Place::Inbox, &title, &c.content)?.item)
    }

    /// Gone for good. Only out of the Trash.
    pub fn delete(&mut self, id: &str) -> Res<()> {
        let e = self.find(id).ok_or("That item isn't here any more.")?;
        if e.place != Place::Trash {
            return Err("Only an item in the Trash can be deleted.".into());
        }
        remove(&e)
    }

    pub fn empty_trash(&mut self) -> Res<usize> {
        let trash: Vec<Entry> = self.entries().into_iter().filter(|e| e.place == Place::Trash).collect();
        for e in &trash {
            remove(e)?;
        }
        Ok(trash.len())
    }

    /// The path of an item whose content is here, for sending it on.
    pub fn file(&mut self, id: &str) -> Res<(Item, PathBuf)> {
        let e = self.find(id).ok_or("That item isn't here any more.")?;
        if !e.here {
            icloud::start_download(&e.path);
            return Err("This item is still in iCloud. Try again when it has arrived.".into());
        }
        Ok((self.describe(&e), e.path))
    }

    /// Two devices saved one file at once: iCloud shows one and holds the
    /// other back as a "version" nobody would ever see. Each comes out as
    /// an item of its own, beside the one that won. The id is derived from
    /// the content, so two devices rescuing it make one item, not two.
    pub fn surface_conflicts(&mut self) -> usize {
        let mut made = 0;
        for e in self.entries().into_iter().filter(|e| e.here) {
            let count = std::cell::Cell::new(0);
            icloud::settle_conflicts(&e.path, |version| {
                let kept = keep_version(&e, version);
                count.set(count.get() + usize::from(kept == Some(true)));
                kept.is_some()
            });
            made += count.get();
        }
        made
    }
}

fn placeholder_of(path: &Path) -> PathBuf {
    path.with_file_name(format!(".{}.icloud", path.file_name().unwrap_or_default().to_string_lossy()))
}

fn entry_of(dir: &Path, file: &fs::DirEntry, place: Place) -> Option<Entry> {
    let on_disk = file.file_name().to_string_lossy().into_owned();
    let listed = on_disk.strip_prefix('.').and_then(|n| n.strip_suffix(".icloud"));
    let name = listed.unwrap_or(&on_disk).to_string();
    if name.starts_with('.') || name.ends_with(".tmp") {
        return None;
    }
    let path = dir.join(&name);
    let kind = Kind::of(&path)?;
    let meta = file.metadata().ok().filter(|m| m.is_file())?;
    let (named, id) = split_stem(path.file_stem()?.to_str()?);
    // Dropped in by hand: the name is all there is to tell it by.
    let id = id.unwrap_or_else(|| derived_id(&name));
    let here = listed.is_none() && icloud::is_here(&meta);
    Some(Entry { path, id, kind, place, named, modified: ms(meta.modified()), len: meta.len(), here })
}

/// The name a file keeps when it moves: with its id in it, from now on, if
/// it came without one.
pub(crate) fn file_of(e: &Entry) -> String {
    let name = e.path.file_name().unwrap_or_default().to_string_lossy().into_owned();
    if name.contains(&format!("~{}.", e.id)) { name } else { file_name(&e.named, &e.id, e.kind) }
}

fn encode(kind: Kind, content: &str) -> Res<Vec<u8>> {
    match kind {
        Kind::Doc => Ok(content.as_bytes().to_vec()),
        Kind::Notebook => ennousnote::pack(content).map_err(err),
    }
}

fn decode(kind: Kind, bytes: &[u8]) -> Res<(String, String)> {
    let content = match kind {
        Kind::Doc => String::from_utf8_lossy(bytes).into_owned(),
        Kind::Notebook => ennousnote::unpack(bytes).map_err(err)?,
    };
    Ok((content, sha256_hex(bytes)))
}

fn read_file(e: &Entry) -> Res<(String, String)> {
    decode(e.kind, &fs::read(&e.path).map_err(err)?)
}

/// A rename, or a copy and a delete where the two are on different disks.
/// The time of change survives either way.
pub(crate) fn move_file(from: &Path, to: &Path) -> Res<()> {
    if let Some(dir) = to.parent() {
        fs::create_dir_all(dir).map_err(err)?;
    }
    if to.exists() {
        return Err(format!("There is already a file called {}.", to.display()));
    }
    // Not here yet: what moves is the placeholder.
    let ghost = placeholder_of(from);
    if !from.exists() && ghost.exists() {
        return fs::rename(ghost, placeholder_of(to)).map_err(err);
    }
    if fs::rename(from, to).is_ok() {
        return Ok(());
    }
    let when = fs::metadata(from).and_then(|m| m.modified());
    fs::copy(from, to).map_err(err)?;
    ago(to, ms(when));
    fs::remove_file(from).map_err(err)
}

/// Give a file the time of change it had somewhere else.
pub(crate) fn ago(path: &Path, modified: u64) {
    if let Ok(f) = fs::File::options().write(true).open(path) {
        let _ = f.set_modified(UNIX_EPOCH + Duration::from_millis(modified));
    }
}

pub(crate) fn remove(e: &Entry) -> Res<()> {
    let path = if e.path.exists() { e.path.clone() } else { placeholder_of(&e.path) };
    fs::remove_file(path).map_err(err)
}

/// None when it couldn't be kept; Some(true) when it became an item.
pub(crate) fn keep_version(e: &Entry, version: &Path) -> Option<bool> {
    let bytes = fs::read(version).ok()?;
    if fs::read(&e.path).ok()? == bytes {
        return Some(false);
    }
    let id = derived_id(&sha256_hex(&bytes));
    let title = format!("{} (other version)", e.named);
    let to = e.path.with_file_name(file_name(&title, &id, e.kind));
    if !to.exists() {
        write_atomic(&to, &bytes).ok()?;
        ago(&to, e.modified.saturating_sub(1));
    }
    Some(true)
}

#[cfg(test)]
#[path = "library_tests.rs"]
mod tests;
