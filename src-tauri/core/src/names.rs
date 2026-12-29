//! File names: `<Title> ~<id>.md` and `<Title> ~<id>.ennousnote`.
//!
//! The id is what an item is; the title in front of it is for whoever
//! opens the folder in Finder or Files. Two devices can each make an item
//! called "Untitled" and nothing collides, and a rename on one device and
//! an edit on another are still the same item. What is sent to Ennous
//! loses the id (`desks.rs`).

use std::path::{Path, PathBuf};

#[derive(serde::Serialize, serde::Deserialize, Clone, Copy, Debug, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Doc,
    Notebook,
}

impl Kind {
    pub fn ext(self) -> &'static str {
        match self {
            Kind::Doc => "md",
            Kind::Notebook => "ennousnote",
        }
    }

    pub fn of(path: &Path) -> Option<Kind> {
        match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
            "md" | "markdown" | "txt" => Some(Kind::Doc),
            "ennousnote" | "hushnote" => Some(Kind::Notebook),
            _ => None,
        }
    }
}

const ID_LEN: usize = 8;
const ALPHABET: &[u8; 32] = b"abcdefghijkmnpqrstuvwxyz23456789";

fn encode(bytes: &[u8]) -> String {
    bytes.iter().take(ID_LEN).map(|b| ALPHABET[(b & 31) as usize] as char).collect()
}

/// A new id: the clock and a counter, hashed with this process's address
/// space layout, which is as unique as eight characters need here.
pub fn new_id() -> String {
    use std::hash::{BuildHasher, Hasher};
    use std::sync::atomic::{AtomicU64, Ordering};
    static N: AtomicU64 = AtomicU64::new(0);
    let mut h = std::collections::hash_map::RandomState::new().build_hasher();
    h.write_u64(N.fetch_add(1, Ordering::Relaxed));
    let seed = format!("{:?}{}", std::time::SystemTime::now(), h.finish());
    derived_id(&seed)
}

/// The same id for the same seed, on every device. For files that arrive
/// without one (dropped into the folder by hand), and for the losing side
/// of a conflict, which two devices may both rescue.
pub fn derived_id(seed: &str) -> String {
    use sha2::{Digest, Sha256};
    encode(&Sha256::digest(seed.as_bytes()))
}

fn is_id(s: &str) -> bool {
    s.len() == ID_LEN && s.bytes().all(|b| ALPHABET.contains(&b))
}

/// `Shopping ~abcd2345` → (`Shopping`, Some(`abcd2345`)).
pub fn split_stem(stem: &str) -> (String, Option<String>) {
    if let Some((title, id)) = stem.rsplit_once('~') {
        if is_id(id) {
            return (title.trim_end().to_string(), Some(id.to_string()));
        }
    }
    (stem.to_string(), None)
}

/// A title as a file name can hold it, on every system Ennous runs on.
pub fn clean_title(title: &str) -> String {
    let mut out = String::new();
    for c in title.chars() {
        let bad = c.is_control() || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' | '~');
        out.push(if bad { ' ' } else { c });
    }
    let out = out.split_whitespace().collect::<Vec<_>>().join(" ");
    let out = out.trim_matches(|c| c == '.' || c == ' ');
    let mut short = String::new();
    for c in out.chars() {
        // 255 bytes is the limit for a name; Images and conflict suffixes
        // want room, and nobody reads more than this of a file name.
        if short.len() + c.len_utf8() > 90 {
            break;
        }
        short.push(c);
    }
    let short = short.trim_end();
    if short.is_empty() { "Untitled".to_string() } else { short.to_string() }
}

pub fn file_name(title: &str, id: &str, kind: Kind) -> String {
    format!("{} ~{}.{}", clean_title(title), id, kind.ext())
}

/// `dir/<title>.<ext>`, or the first of "title 2", "title 3"… that is free
/// both as a file and as something iCloud has only listed.
pub fn free_path(dir: &Path, title: &str, ext: &str) -> PathBuf {
    let base = clean_title(title);
    let mut n = 1;
    loop {
        let name = if n == 1 { format!("{base}.{ext}") } else { format!("{base} {n}.{ext}") };
        let path = dir.join(&name);
        if !path.exists() && !dir.join(format!(".{name}.icloud")).exists() {
            return path;
        }
        n += 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_gives_its_id_back() {
        let id = new_id();
        let name = file_name("Milk: 2/3 eggs ~ maybe", &id, Kind::Doc);
        let stem = Path::new(&name).file_stem().unwrap().to_str().unwrap().to_string();
        assert_eq!(split_stem(&stem), ("Milk 2 3 eggs maybe".to_string(), Some(id)));
    }

    #[test]
    fn a_tilde_that_is_no_id_stays_in_the_title() {
        assert_eq!(split_stem("cost ~40"), ("cost ~40".to_string(), None));
        assert_eq!(split_stem("plain"), ("plain".to_string(), None));
    }

    #[test]
    fn ids_differ_and_derived_ids_do_not() {
        let many: std::collections::HashSet<_> = (0..2000).map(|_| new_id()).collect();
        assert_eq!(many.len(), 2000);
        assert_eq!(derived_id("x"), derived_id("x"));
    }

    #[test]
    fn long_and_empty_titles() {
        assert_eq!(clean_title("  ... "), "Untitled");
        assert!(clean_title(&"é".repeat(300)).len() <= 90);
    }
}
