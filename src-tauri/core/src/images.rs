//! Images in Docs, kept the way Ennous keeps them: a file in `Images/`,
//! named in the text as `![alt](name.png)`.
//!
//! Jot puts part of the content's hash in the name, so an image pasted
//! twice is one file, and an image that travels to a desk is never
//! another image of the same name there.

use crate::atomic::write_atomic;
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use std::path::{Path, PathBuf};

const EXTS: [(&str, &str); 9] = [
    ("png", "image/png"),
    ("jpg", "image/jpeg"),
    ("jpeg", "image/jpeg"),
    ("gif", "image/gif"),
    ("webp", "image/webp"),
    ("svg", "image/svg+xml"),
    ("heic", "image/heic"),
    ("bmp", "image/bmp"),
    ("avif", "image/avif"),
];

pub fn mime_for(name: &str) -> &'static str {
    let ext = name.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    EXTS.iter().find(|(e, _)| *e == ext).map(|(_, m)| *m).unwrap_or("application/octet-stream")
}

fn ext_for(mime: &str) -> &'static str {
    EXTS.iter().find(|(_, m)| *m == mime).map(|(e, _)| *e).unwrap_or("png")
}

/// Is `name` a bare file name, one that can't leave the folder?
pub fn is_plain_name(name: &str) -> bool {
    !name.is_empty() && !name.starts_with('.') && !name.contains(['/', '\\', '\0']) && !name.contains("..")
}

pub fn save(dir: &Path, name: &str, data_url: &str) -> Result<String, String> {
    let (mime, payload) = data_url
        .strip_prefix("data:")
        .and_then(|r| r.split_once(";base64,"))
        .ok_or("That isn't an image.")?;
    let bytes = B64.decode(payload).map_err(|e| e.to_string())?;
    let stem = Path::new(name).file_stem().and_then(|s| s.to_str()).unwrap_or("image");
    let stem: String = stem
        .to_lowercase()
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { '-' })
        .take(40)
        .collect();
    let stem = stem.split('-').filter(|s| !s.is_empty()).collect::<Vec<_>>().join("-");
    let stem = if stem.is_empty() { "image" } else { &stem };
    let hash = &crate::sha256_hex(&bytes)[..8];
    let ext = ext_for(mime);
    let file = if stem.ends_with(hash) { format!("{stem}.{ext}") } else { format!("{stem}-{hash}.{ext}") };
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let path = dir.join(&file);
    if !path.exists() {
        write_atomic(&path, &bytes).map_err(|e| e.to_string())?;
    }
    Ok(file)
}

pub fn load(dir: &Path, name: &str) -> Result<String, String> {
    if !is_plain_name(name) {
        return Err("Not an image name.".into());
    }
    let path = dir.join(name);
    if !path.exists() && dir.join(format!(".{name}.icloud")).exists() {
        crate::icloud::start_download(&path);
        return Err("Still in iCloud.".into());
    }
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    Ok(format!("data:{};base64,{}", mime_for(name), B64.encode(bytes)))
}

/// The image files a Doc names, those that are bare names.
pub fn refs(text: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut rest = text;
    while let Some(at) = rest.find("![") {
        rest = &rest[at + 2..];
        let Some(mid) = rest.find("](") else { break };
        if rest[..mid].contains('\n') {
            continue;
        }
        let Some(end) = rest[mid + 2..].find(')') else { continue };
        let target = rest[mid + 2..mid + 2 + end].trim();
        // IMAGE_MD_RE in src/state/state-images.js: a name with spaces is
        // quoted, and a title may follow one without.
        let target = match target.strip_prefix('"') {
            Some(quoted) => quoted.split('"').next().unwrap_or(""),
            None => target.split_whitespace().next().unwrap_or(""),
        };
        let target = target.to_string();
        if is_plain_name(&target) && !target.contains(':') && !out.contains(&target) {
            out.push(target);
        }
        rest = &rest[mid + 2 + end..];
    }
    out
}

/// The files behind `refs`, those that are here.
pub fn files(dir: &Path, text: &str) -> Vec<(String, PathBuf)> {
    refs(text).into_iter().map(|n| (n.clone(), dir.join(n))).filter(|(_, p)| p.is_file()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_file_for_one_image() {
        let d = tempfile::tempdir().unwrap();
        let url = format!("data:image/png;base64,{}", B64.encode(b"\x89PNGxyz"));
        let a = save(d.path(), "Brown Cow.PNG", &url).unwrap();
        let b = save(d.path(), "Brown Cow.PNG", &url).unwrap();
        assert_eq!(a, b);
        assert!(a.starts_with("brown-cow-") && a.ends_with(".png"), "{a}");
        assert_eq!(load(d.path(), &a).unwrap(), url);
        assert!(load(d.path(), "../secret").is_err());
    }

    #[test]
    fn refs_are_files_only() {
        let text = r#"![a](one.png) ![b](https://x.y/two.png) ![]("three 3.jpg") ![](four.gif "t") [no](five.png) ![a](one.png)"#;
        assert_eq!(refs(text), ["one.png", "three 3.jpg", "four.gif"]);
    }
}
