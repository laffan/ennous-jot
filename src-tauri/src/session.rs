//! The open library, and where it is.

use jot_core::icloud::{self, Availability};
use jot_core::library::Library;
use jot_core::mirror::{self, Moved, Preview, Standing};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

pub struct Session {
    pub data_dir: PathBuf,
    library: Mutex<Option<Library>>,
}

#[derive(serde::Serialize, Clone)]
pub struct Status {
    pub icloud: Availability,
    /// Whether the library is to be in iCloud when it can be. This
    /// device's own choice, so it is kept in a file here and not with the
    /// settings that sync.
    pub on: bool,
    pub root: String,
}

/// How long iCloud may go without delivering anything before we go on
/// without the rest.
const PATIENCE: Duration = Duration::from_secs(12);

const NO_CLOUD: &str = "iCloud can't be reached.";

impl Session {
    pub fn new() -> Session {
        let data_dir = dirs::data_dir().unwrap_or_else(|| PathBuf::from(".")).join("io.natelaffan.ennousjot");
        let _ = std::fs::create_dir_all(&data_dir);
        Session { data_dir, library: Mutex::new(None) }
    }

    fn off_mark(&self) -> PathBuf {
        self.data_dir.join("icloud-off")
    }

    fn is_on(&self) -> bool {
        !self.off_mark().exists()
    }

    /// The library in iCloud, whether or not it is the one in use.
    fn cloud(&self) -> Option<PathBuf> {
        let container = icloud::container(icloud::JOT)?;
        (icloud::availability() == Availability::Ready).then(|| container.join("Documents"))
    }

    fn local(&self) -> PathBuf {
        self.data_dir.join("Library")
    }

    /// What was in iCloud when it was copied to this device.
    fn copies(&self) -> PathBuf {
        self.data_dir.join("copied-from-icloud.json")
    }

    fn library_at(&self, root: PathBuf) -> Library {
        // The one that isn't in use has a list cache of its own.
        let cache = self.data_dir.join("other");
        let _ = std::fs::create_dir_all(&cache);
        Library::open(root, &cache)
    }

    /// Open the library, or open it again somewhere else when iCloud came
    /// or went since. What was written in the app's own folder meanwhile
    /// goes into iCloud. Slow the first time: never on the main thread.
    pub fn open(&self) -> Status {
        self.open_counting().0
    }

    fn open_counting(&self) -> (Status, usize) {
        let on = self.is_on();
        let root = self.cloud().filter(|_| on).unwrap_or_else(|| self.local());
        let mut moved = 0;
        let mut library = self.library.lock().unwrap_or_else(|p| p.into_inner());
        if library.as_ref().is_none_or(|l| l.root() != root) {
            let mut opened = Library::open(root.clone(), &self.data_dir);
            if root != self.local() && self.local().is_dir() {
                moved = mirror::give_back(&mut opened, &mut self.library_at(self.local()), &self.copies());
            }
            *library = Some(opened);
        }
        (Status { icloud: icloud::availability(), on, root: root.to_string_lossy().into_owned() }, moved)
    }

    /// Have iCloud deliver what it has only listed. Says how much hasn't
    /// come. The library isn't held meanwhile: this can take a while.
    fn fetch(&self, cloud: &Library) -> usize {
        let mut left = usize::MAX;
        let mut last = Instant::now();
        loop {
            let missing = mirror::not_here(cloud);
            if missing.is_empty() || (missing.len() >= left && last.elapsed() > PATIENCE) {
                return missing.len();
            }
            if left == usize::MAX {
                missing.iter().for_each(|file| icloud::start_download(file));
            }
            if missing.len() < left {
                left = missing.len();
                last = Instant::now();
            }
            std::thread::sleep(Duration::from_millis(250));
        }
    }

    /// Use the library in iCloud, or one on this device that starts as a
    /// copy of it. Nothing in iCloud changes when it is turned off.
    pub fn use_cloud(&self, on: bool) -> Result<(Status, Moved), String> {
        let mut done = Moved::default();
        if on == self.is_on() {
            return Ok((self.open(), done));
        }
        let cloud = self.cloud();
        if let Some(root) = &cloud {
            self.fetch(&self.library_at(root.clone()));
        }
        if on {
            std::fs::remove_file(self.off_mark()).map_err(|e| e.to_string())?;
            let (status, items) = self.open_counting();
            done.items = items;
            return Ok((status, done));
        }
        if let Some(root) = cloud {
            // Held, so that nothing is written to the one while the other
            // is made from it.
            let _held = self.library.lock().unwrap_or_else(|p| p.into_inner());
            let (mut cloud, mut local) = (self.library_at(root), Library::open(self.local(), &self.data_dir));
            mirror::give_back(&mut cloud, &mut local, &self.copies());
            done = mirror::overwrite(&mut cloud, &mut local, &self.copies())?;
        }
        std::fs::write(self.off_mark(), "").map_err(|e| e.to_string())?;
        Ok((self.open(), done))
    }

    /// What `refresh` would do.
    pub fn preview(&self) -> Result<Preview, String> {
        let mut cloud = self.library_at(self.cloud().ok_or(NO_CLOUD)?);
        if self.is_on() {
            return Ok(mirror::preview_fetch(&mut cloud));
        }
        // To say what is different it has to be here, and fetching it
        // touches only iCloud's own folder.
        self.fetch(&cloud);
        self.with(|here| mirror::preview(&mut cloud, here, &self.copies()))
    }

    /// Make what is on this device what is in iCloud.
    pub fn refresh(&self) -> Result<Moved, String> {
        let mut cloud = self.library_at(self.cloud().ok_or(NO_CLOUD)?);
        if self.is_on() {
            let before = mirror::not_here(&cloud).len();
            let waiting = self.fetch(&cloud);
            return Ok(Moved { items: before.saturating_sub(waiting), waiting });
        }
        self.with(|here| mirror::overwrite(&mut cloud, here, &self.copies()))
    }

    pub fn standing(&self) -> Result<Standing, String> {
        Ok(mirror::standing(&self.library_at(self.cloud().ok_or(NO_CLOUD)?)))
    }

    /// `with`, for someone who may be here before the page is: a shortcut
    /// can run with no window. A library that is open stays where it is.
    #[cfg(target_os = "ios")]
    pub fn with_or_open<T>(&self, ask: impl FnOnce(&mut Library) -> Result<T, String>) -> Result<T, String> {
        let closed = self.library.lock().unwrap_or_else(|p| p.into_inner()).is_none();
        if closed {
            self.open();
        }
        self.with(ask)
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
