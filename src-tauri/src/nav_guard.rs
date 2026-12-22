//! Keeps the main webview on the app's own origin.

use tauri::plugin::TauriPlugin;
use tauri::Url;

/// Whether `url` belongs to the app itself. `dev` also allows the Vite dev server.
pub fn is_app_url(url: &Url, dev: bool) -> bool {
    match (url.scheme(), url.host_str(), url.port()) {
        ("tauri", Some("localhost"), None) => true,
        ("http" | "https", Some("tauri.localhost"), None) => true,
        ("http", Some("localhost"), Some(1420)) => dev,
        _ => false,
    }
}

pub fn init<R: tauri::Runtime>() -> TauriPlugin<R> {
    tauri::plugin::Builder::new("nav-guard")
        .on_navigation(|_, url| is_app_url(url, cfg!(dev)))
        .build()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn allowed(url: &str, dev: bool) -> bool {
        is_app_url(&Url::parse(url).unwrap(), dev)
    }

    #[test]
    fn allows_tauri_scheme() {
        assert!(allowed("tauri://localhost/", false));
    }

    #[test]
    fn allows_windows_origin() {
        assert!(allowed("http://tauri.localhost/", false));
        assert!(allowed("https://tauri.localhost/", false));
    }

    #[test]
    fn allows_dev_server_only_in_dev() {
        assert!(allowed("http://localhost:1420/", true));
        assert!(!allowed("http://localhost:1420/", false));
    }

    #[test]
    fn rejects_external() {
        for url in [
            "https://example.com/",
            "http://tauri.localhost.evil.com/",
            "http://tauri.localhost:8080/",
            "tauri://evil.com/",
            "file:///etc/passwd",
        ] {
            assert!(!allowed(url, false), "{url}");
        }
    }

    #[test]
    fn rejects_other_dev_ports() {
        assert!(!allowed("http://localhost:8080/", true));
        assert!(!allowed("https://localhost:1420/", true));
        assert!(!allowed("http://example.com:1420/", true));
    }
}
