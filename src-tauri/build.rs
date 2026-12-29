fn main() {
    // swift-rs names one clang version in the library search path, which
    // may not be the installed Xcode's. Ask clang, as Ennous's build does.
    if std::env::var("TARGET").unwrap_or_default().contains("apple-ios") {
        if let Ok(out) = std::process::Command::new("clang").arg("--print-resource-dir").output() {
            let dir = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if !dir.is_empty() {
                println!("cargo:rustc-link-search=native={dir}/lib/darwin");
            }
        }
    }
    tauri_build::build()
}
