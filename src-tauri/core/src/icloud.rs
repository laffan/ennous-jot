//! The two iCloud containers: Jot's own, where its items live, and
//! Ennous's, where an item goes when it is sent to a desk.
//!
//! Jot is signed for both (icloud/Entitlements.plist), so each is always
//! asked for by name. Asking does two things, says where the container is
//! and lets this process into it, and can take a while: never on the main
//! thread. A build without the entitlement has no container, and the
//! library stays in the app's own folder (`library_root`).
//!
//! The Objective-C half is Ennous's (src-tauri/src/icloud.rs there), with
//! the container as an argument.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub const JOT: &str = "iCloud.io.natelaffan.ennousjot";
pub const ENNOUS: &str = "iCloud.io.natelaffan.ennouswriter";

#[derive(serde::Serialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Availability {
    /// Not an Apple system, or a build signed without iCloud.
    Unsupported,
    /// Signed out, or iCloud Drive is off for the app.
    Off,
    Ready,
}

/// The container's folder, asked for until there is an answer: the answer
/// is kept, a failure isn't (iCloud may be turned on while Jot runs).
pub fn container(id: &'static str) -> Option<PathBuf> {
    static FOUND: Mutex<Vec<(&'static str, PathBuf)>> = Mutex::new(Vec::new());
    if let Some((_, p)) = FOUND.lock().ok()?.iter().find(|(i, _)| *i == id) {
        return Some(p.clone());
    }
    let path = if apple::build_has_container() { apple::container_path(id).map(PathBuf::from) } else { None };
    let path = path.or_else(|| unsigned_mac_folder(id))?;
    if let Ok(mut found) = FOUND.lock() {
        found.push((id, path.clone()));
    }
    Some(path)
}

/// A Mac build that isn't signed for iCloud (`tauri dev`, an ad-hoc
/// build) and isn't sandboxed can still read the folder iCloud Drive keeps
/// for a container, once a signed build has made one. iCloud syncs what is
/// written there. Never created here: that would be a folder iCloud knows
/// nothing about.
#[cfg(target_os = "macos")]
fn unsigned_mac_folder(id: &str) -> Option<PathBuf> {
    let home = std::env::var_os("HOME")?;
    let dir = Path::new(&home).join("Library/Mobile Documents").join(id.replace('.', "~"));
    std::fs::read_dir(&dir).ok().map(|_| dir)
}

#[cfg(not(target_os = "macos"))]
fn unsigned_mac_folder(_id: &str) -> Option<PathBuf> {
    None
}

pub fn availability() -> Availability {
    if container(JOT).is_some() && (apple::signed_in() || !apple::build_has_container()) {
        Availability::Ready
    } else if apple::build_has_container() {
        Availability::Off
    } else {
        Availability::Unsupported
    }
}

/// Is this file's content on this device?
pub fn is_here(meta: &std::fs::Metadata) -> bool {
    !apple::is_dataless(meta)
}

pub fn start_download(file: &Path) {
    apple::start_download(file)
}

/// Has iCloud got this file as it is here? None when it won't say: a file
/// that isn't iCloud's, or an app that isn't the folder's own.
pub fn is_uploaded(file: &Path) -> Option<bool> {
    apple::is_uploaded(file)
}

/// Why it hasn't, in the system's words.
pub fn upload_error(file: &Path) -> Option<String> {
    apple::upload_error(file)
}

/// Is the content here the newest iCloud has told this device of?
pub fn is_current(file: &Path) -> bool {
    apple::is_current(file)
}

/// Hand each losing version of `file` to `keep`, resolved if `keep` says so.
pub fn settle_conflicts(file: &Path, keep: impl Fn(&Path) -> bool) {
    apple::settle_conflicts(file, keep)
}

/// One name for this device in every app of Ennous's, so Jot can tell "on
/// this iPad" from another one. Hashed: it goes into a synced file.
pub fn device_id() -> Option<String> {
    apple::hardware_id().map(|id| crate::sha256_hex(format!("ennous-handoff:{id}").as_bytes())[..16].to_string())
}

#[cfg(any(target_os = "macos", target_os = "ios"))]
mod apple {
    use crate::apple_objc::{describe_objc_exception, nsstring_from_str, nsstring_to_string};
    use objc2::runtime::AnyObject;
    use objc2::{class, msg_send};
    use std::panic::AssertUnwindSafe;
    use std::path::Path;
    use std::ptr::null_mut;

    /// Run `ask` in its own autorelease pool; an Objective-C exception is
    /// logged and reads as "no".
    fn asking<T: Default>(ask: impl FnOnce() -> T) -> T {
        let caught = objc2::rc::autoreleasepool(|_| unsafe { objc2::exception::catch(AssertUnwindSafe(ask)) });
        caught.unwrap_or_else(|e| {
            eprintln!("[icloud] {}", describe_objc_exception(e, "iCloud"));
            T::default()
        })
    }

    /// Does this build's Info.plist name an iCloud container?
    pub fn build_has_container() -> bool {
        static HAS: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
        *HAS.get_or_init(|| {
            asking(|| unsafe {
                let Ok(key) = nsstring_from_str("NSUbiquitousContainers") else { return false };
                let bundle: *mut AnyObject = msg_send![class!(NSBundle), mainBundle];
                let named: *mut AnyObject = msg_send![bundle, objectForInfoDictionaryKey: key];
                let _: () = msg_send![key, release];
                if named.is_null() {
                    return false;
                }
                let count: usize = msg_send![named, count];
                count > 0
            })
        })
    }

    pub fn signed_in() -> bool {
        asking(|| unsafe {
            let files: *mut AnyObject = msg_send![class!(NSFileManager), defaultManager];
            let token: *mut AnyObject = msg_send![files, ubiquityIdentityToken];
            !token.is_null()
        })
    }

    pub fn container_path(id: &str) -> Option<String> {
        asking(|| unsafe {
            let Ok(name) = nsstring_from_str(id) else { return None };
            let files: *mut AnyObject = msg_send![class!(NSFileManager), defaultManager];
            let url: *mut AnyObject = msg_send![files, URLForUbiquityContainerIdentifier: name];
            let _: () = msg_send![name, release];
            if url.is_null() {
                return None;
            }
            let path: *mut AnyObject = msg_send![url, path];
            nsstring_to_string(path)
        })
    }

    /// SF_DATALESS (sys/stat.h): the file is listed, its bytes aren't here.
    pub fn is_dataless(meta: &std::fs::Metadata) -> bool {
        #[cfg(target_os = "ios")]
        use std::os::ios::fs::MetadataExt;
        #[cfg(target_os = "macos")]
        use std::os::macos::fs::MetadataExt;
        meta.st_flags() & 0x4000_0000 != 0
    }

    unsafe fn file_url(file: &Path) -> Option<*mut AnyObject> {
        let name = nsstring_from_str(&file.to_string_lossy()).ok()?;
        let url: *mut AnyObject = msg_send![class!(NSURL), fileURLWithPath: name];
        let _: () = msg_send![name, release];
        Some(url)
    }

    pub fn start_download(file: &Path) {
        asking(|| unsafe {
            let Some(url) = file_url(file) else { return };
            let files: *mut AnyObject = msg_send![class!(NSFileManager), defaultManager];
            let _: bool = msg_send![files,
                startDownloadingUbiquitousItemAtURL: url,
                error: null_mut::<*mut AnyObject>()
            ];
        })
    }

    #[link(name = "Foundation", kind = "framework")]
    extern "C" {
        static NSURLUbiquitousItemHasUnresolvedConflictsKey: *mut AnyObject;
        static NSURLUbiquitousItemIsUploadedKey: *mut AnyObject;
        static NSURLUbiquitousItemUploadingErrorKey: *mut AnyObject;
        static NSURLUbiquitousItemDownloadingStatusKey: *mut AnyObject;
        static NSURLUbiquitousItemDownloadingStatusCurrent: *mut AnyObject;
    }

    /// One of the things iCloud knows of a file, or null.
    unsafe fn about(url: *mut AnyObject, key: *mut AnyObject) -> *mut AnyObject {
        let mut value: *mut AnyObject = null_mut();
        let known: bool = msg_send![url,
            getResourceValue: &mut value,
            forKey: key,
            error: null_mut::<*mut AnyObject>()
        ];
        if known { value } else { null_mut() }
    }

    pub fn is_uploaded(file: &Path) -> Option<bool> {
        asking(|| unsafe {
            let value = about(file_url(file)?, NSURLUbiquitousItemIsUploadedKey);
            if value.is_null() {
                return None;
            }
            let yes: bool = msg_send![value, boolValue];
            Some(yes)
        })
    }

    pub fn upload_error(file: &Path) -> Option<String> {
        asking(|| unsafe {
            let error = about(file_url(file)?, NSURLUbiquitousItemUploadingErrorKey);
            if error.is_null() {
                return None;
            }
            let words: *mut AnyObject = msg_send![error, localizedDescription];
            nsstring_to_string(words)
        })
    }

    pub fn is_current(file: &Path) -> bool {
        // "No" is what an exception reads as, so that is the one asked for.
        let old = asking(|| unsafe {
            let Some(url) = file_url(file) else { return false };
            let status = about(url, NSURLUbiquitousItemDownloadingStatusKey);
            if status.is_null() {
                return false;
            }
            let current: bool = msg_send![status, isEqual: NSURLUbiquitousItemDownloadingStatusCurrent];
            !current
        });
        !old
    }

    pub fn settle_conflicts(file: &Path, keep: impl Fn(&Path) -> bool) {
        asking(|| unsafe {
            let Some(url) = file_url(file) else { return };
            // The cheap question first: nearly always no.
            let any = about(url, NSURLUbiquitousItemHasUnresolvedConflictsKey);
            let conflicted: bool = !any.is_null() && msg_send![any, boolValue];
            if !conflicted {
                return;
            }
            let versions: *mut AnyObject =
                msg_send![class!(NSFileVersion), unresolvedConflictVersionsOfItemAtURL: url];
            if versions.is_null() {
                return;
            }
            let count: usize = msg_send![versions, count];
            for i in 0..count {
                let version: *mut AnyObject = msg_send![versions, objectAtIndex: i];
                let at: *mut AnyObject = msg_send![version, URL];
                if at.is_null() {
                    continue;
                }
                let path: *mut AnyObject = msg_send![at, path];
                let Some(path) = nsstring_to_string(path) else { continue };
                if keep(Path::new(&path)) {
                    let _: () = msg_send![version, setResolved: true];
                    let _: bool = msg_send![version, removeAndReturnError: null_mut::<*mut AnyObject>()];
                }
            }
        })
    }

    /// identifierForVendor is one value for every app of one developer on
    /// one device.
    #[cfg(target_os = "ios")]
    pub fn hardware_id() -> Option<String> {
        asking(|| unsafe {
            let device: *mut AnyObject = msg_send![class!(UIDevice), currentDevice];
            let id: *mut AnyObject = msg_send![device, identifierForVendor];
            if id.is_null() {
                return None;
            }
            let s: *mut AnyObject = msg_send![id, UUIDString];
            nsstring_to_string(s)
        })
    }

    #[cfg(target_os = "macos")]
    pub fn hardware_id() -> Option<String> {
        extern "C" {
            fn gethostuuid(id: *mut u8, wait: *const [i64; 2]) -> i32;
        }
        let mut id = [0u8; 16];
        let wait = [1i64, 0];
        (unsafe { gethostuuid(id.as_mut_ptr(), &wait) } == 0)
            .then(|| id.iter().map(|b| format!("{b:02x}")).collect())
    }
}

#[cfg(not(any(target_os = "macos", target_os = "ios")))]
mod apple {
    use std::path::Path;
    pub fn build_has_container() -> bool {
        false
    }
    pub fn signed_in() -> bool {
        false
    }
    pub fn container_path(_id: &str) -> Option<String> {
        None
    }
    pub fn is_dataless(_meta: &std::fs::Metadata) -> bool {
        false
    }
    pub fn is_uploaded(_file: &Path) -> Option<bool> {
        None
    }
    pub fn upload_error(_file: &Path) -> Option<String> {
        None
    }
    pub fn is_current(_file: &Path) -> bool {
        true
    }
    pub fn start_download(_file: &Path) {}
    pub fn settle_conflicts(_file: &Path, _keep: impl Fn(&Path) -> bool) {}
    pub fn hardware_id() -> Option<String> {
        None
    }
}
