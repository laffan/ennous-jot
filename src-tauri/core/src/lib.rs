//! What Ennous Jot does to files, and nothing about windows.
//!
//! - `library`: the items. A folder says where an item is (Inbox, Pinned,
//!   Archive, Trash), its file name says which one it is.
//! - `mirror`: between that library and a copy of this device's own.
//! - `store`: settings and styles, kept beside the items so they sync.
//! - `icloud`: where the containers are, and what is really on this device.
//! - `desks`, `handoff`: getting an item into a desk of Ennous's.
//!
//! `atomic.rs`, `ennousnote.rs` and `apple_objc.rs` are Ennous's own files,
//! byte for byte (scripts/carry.mjs checks).

pub mod atomic;
#[cfg(any(target_os = "macos", target_os = "ios"))]
pub mod apple_objc;
pub mod desks;
pub mod ennousnote;
pub mod handoff;
pub mod icloud;
pub mod images;
pub mod library;
pub mod mirror;
pub mod names;
pub mod store;
pub mod titles;

pub fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}
