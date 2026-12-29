//! The open library, and where it is.

use jot_core::icloud::{self, Availability};
use jot_core::library::Library;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub struct Session {
    pub data_dir: PathBuf,
    library: Mutex<Option<Library>>,
}

#[derive(serde::Serialize, Clone)]
pub struct Status {
    pub icloud: Availability,
    pub root: String,
}

impl Session {
    pub fn new() -> Session {
        let data_dir = dirs::data_dir().unwrap_or_else(|| PathBuf::from(".")).join("io.natelaffan.ennousjot");
        let _ = std::fs::create_dir_all(&data_dir);
        Session { data_dir, library: Mutex::new(None) }
    }

    fn root(&self) -> PathBuf {
        match icloud::container(icloud::JOT) {
            Some(c) if icloud::availability() == Availability::Ready => c.join("Documents"),
            _ => self.data_dir.join("Library"),
        }
    }

    /// Open the library, or open it again somewhere else when iCloud came
    /// or went since. What was written in the app's own folder meanwhile
    /// moves into iCloud. Slow the first time: never on the main thread.
    pub fn open(&self) -> Status {
        let root = self.root();
        let mut library = self.library.lock().unwrap_or_else(|p| p.into_inner());
        if library.as_ref().is_none_or(|l| l.root() != root) {
            let mut opened = Library::open(root.clone(), &self.data_dir);
            let local = self.data_dir.join("Library");
            if local != root && local.is_dir() {
                opened.take_in(&local);
            }
            *library = Some(opened);
        }
        Status { icloud: icloud::availability(), root: root.to_string_lossy().into_owned() }
    }

    pub fn with<T>(&self, ask: impl FnOnce(&mut Library) -> Result<T, String>) -> Result<T, String> {
        let mut library = self.library.lock().unwrap_or_else(|p| p.into_inner());
        ask(library.as_mut().ok_or("The library isn't open yet.")?)
    }

    /// Ennous's mailboxes this app can reach.
    pub fn mailboxes(&self, container: Option<&Path>) -> Vec<PathBuf> {
        let ennous = if cfg!(target_os = "macos") {
            dirs::data_dir().map(|d| d.join("io.natelaffan.ennouswriter"))
        } else {
            None
        };
        jot_core::handoff::mailboxes(container, ennous.as_deref())
    }
}
