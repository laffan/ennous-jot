//! Settings that sync: `<library>/.jot/settings.json`, and styles beside
//! them in `styles.json`.
//!
//! Each key has the time it was last set, so two devices that changed two
//! settings while apart both get their way, and for one setting the later
//! change wins. A removed key stays as a null with its time.

use crate::atomic::write_atomic;
use crate::icloud;
use serde_json::{Map, Value};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(serde::Serialize, serde::Deserialize, Default, Clone, Debug, PartialEq)]
pub struct Store {
    values: BTreeMap<String, Value>,
    times: BTreeMap<String, u64>,
}

fn path(dir: &Path, name: &str) -> PathBuf {
    dir.join(format!("{name}.json"))
}

fn read(path: &Path) -> Option<Store> {
    serde_json::from_slice(&fs::read(path).ok()?).ok()
}

impl Store {
    fn absorb(&mut self, other: Store) {
        for (key, value) in other.values {
            let theirs = other.times.get(&key).copied().unwrap_or(0);
            if self.times.get(&key).is_none_or(|mine| theirs > *mine) {
                self.times.insert(key.clone(), theirs);
                self.values.insert(key, value);
            }
        }
    }

    fn alive(&self) -> Map<String, Value> {
        self.values.iter().filter(|(_, v)| !v.is_null()).map(|(k, v)| (k.clone(), v.clone())).collect()
    }
}

/// What is set, with any version iCloud was holding back folded in.
pub fn load(dir: &Path, name: &str) -> Map<String, Value> {
    let file = path(dir, name);
    if !file.exists() {
        icloud::start_download(&file);
    }
    let mut store = read(&file).unwrap_or_default();
    let before = store.clone();
    let losers = std::cell::RefCell::new(Vec::new());
    icloud::settle_conflicts(&file, |version| {
        let other = read(version);
        let ok = other.is_some();
        losers.borrow_mut().extend(other);
        ok
    });
    for other in losers.into_inner() {
        store.absorb(other);
    }
    if store != before {
        let _ = save(&file, &store);
    }
    store.alive()
}

/// What is set, only looked at. None where there is nothing to read.
pub fn peek(dir: &Path, name: &str) -> Option<Map<String, Value>> {
    read(&path(dir, name)).map(|s| s.alive())
}

/// Make the store in `to` the one in `from`, times and all, if there is one.
pub fn replace(from: &Path, to: &Path, name: &str) -> Result<(), String> {
    match read(&path(from, name)) {
        Some(store) => save(&path(to, name), &store),
        None => Ok(()),
    }
}

/// Fold the store in `from` into the one in `to`, the later change of each
/// key winning. `from` goes, unless the other can't be read yet.
pub fn join(from: &Path, to: &Path, name: &str) {
    let (mine, file) = (path(from, name), path(to, name));
    let Some(store) = read(&mine) else { return };
    let mut there = match read(&file) {
        Some(store) => store,
        None if is_somewhere(to, name) => {
            icloud::start_download(&file);
            return;
        }
        None => Store::default(),
    };
    let before = there.clone();
    there.absorb(store);
    if there == before || save(&file, &there).is_ok() {
        let _ = fs::remove_file(mine);
    }
}

/// There, or listed by iCloud, whether or not it can be read.
fn is_somewhere(dir: &Path, name: &str) -> bool {
    path(dir, name).exists() || dir.join(format!(".{name}.json.icloud")).exists()
}

fn save(file: &Path, store: &Store) -> Result<(), String> {
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    write_atomic(file, &serde_json::to_vec_pretty(store).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

/// Set the keys in `patch`; null removes one. Refused when the file is
/// there and can't be read: writing over it would drop everything else.
pub fn update(dir: &Path, name: &str, patch: Map<String, Value>, now: u64) -> Result<Map<String, Value>, String> {
    let file = path(dir, name);
    let mut store = match read(&file) {
        Some(store) => store,
        None if is_somewhere(dir, name) => {
            icloud::start_download(&file);
            return Err("Settings are still on their way from iCloud.".into());
        }
        None => Store::default(),
    };
    for (key, value) in patch {
        if store.values.get(&key) != Some(&value) {
            store.times.insert(key.clone(), now);
            store.values.insert(key, value);
        }
    }
    save(&file, &store)?;
    Ok(store.alive())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn patch(v: Value) -> Map<String, Value> {
        v.as_object().unwrap().clone()
    }

    #[test]
    fn keys_are_set_and_removed() {
        let d = tempfile::tempdir().unwrap();
        update(d.path(), "settings", patch(json!({"fontSize": 20, "darkTheme": "dracula"})), 1).unwrap();
        let now = update(d.path(), "settings", patch(json!({"fontSize": 22, "darkTheme": null})), 2).unwrap();
        assert_eq!(Value::Object(now), json!({"fontSize": 22}));
        assert_eq!(Value::Object(load(d.path(), "settings")), json!({"fontSize": 22}));
    }

    #[test]
    fn two_devices_each_keep_their_change() {
        let mut a = Store::default();
        a.values.insert("x".into(), json!(1));
        a.times.insert("x".into(), 10);
        let mut b = Store::default();
        b.values.insert("x".into(), json!(2));
        b.times.insert("x".into(), 5);
        b.values.insert("y".into(), json!(3));
        b.times.insert("y".into(), 5);
        a.absorb(b);
        assert_eq!(Value::Object(a.alive()), json!({"x": 1, "y": 3}));
    }

    #[test]
    fn a_file_that_cannot_be_read_is_left_alone() {
        let d = tempfile::tempdir().unwrap();
        fs::write(d.path().join("settings.json"), "{ half").unwrap();
        assert!(update(d.path(), "settings", patch(json!({"a": 1})), 1).is_err());
        assert_eq!(fs::read_to_string(d.path().join("settings.json")).unwrap(), "{ half");
    }
}
