//! macOS Finder and "Open With" integration.
//!
//! Local photo files opened through Finder arrive as file URLs. Only supported
//! photo files that are regular, non-symlink files are added to the fs scope
//! and queued for the frontend, which drains the queue via [`take_opened`].
//! Revealing a photo in Finder only accepts scoped regular files and invokes
//! `/usr/bin/open -R` directly without a shell.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;

use tauri::{Emitter, Manager};
use tauri_plugin_fs::FsExt;

use crate::library::is_supported_photo;

/// Event emitted after one or more opened photos have been queued.
const PHOTOS_READY_EVENT: &str = "photos-ready";

/// Managed queue of opened photo paths waiting for the frontend to drain.
#[derive(Default)]
pub struct Pending {
    paths: Mutex<Vec<String>>,
}

impl Pending {
    fn enqueue(&self, paths: Vec<String>) {
        if paths.is_empty() {
            return;
        }
        let mut guard = self
            .paths
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        guard.extend(paths);
    }

    fn drain(&self) -> Vec<String> {
        let mut guard = self
            .paths
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        std::mem::take(&mut *guard)
    }
}

/// Converts a local `file:` URL into a supported photo path. Non-file URLs,
/// remote-host file URLs, and unsupported extensions are ignored.
fn local_photo_path(url: &tauri::Url) -> Option<PathBuf> {
    if url.scheme() != "file" {
        return None;
    }
    let path = url.to_file_path().ok()?;
    if path.as_os_str().is_empty() || !is_supported_photo(&path) {
        return None;
    }
    Some(path)
}

/// Handles local photo URLs delivered by Finder/Open With. Each supported
/// regular non-symlink photo is allowed in the fs scope and queued, then
/// `photos-ready` is emitted so the frontend can call [`take_opened`].
pub fn opened(app: &tauri::AppHandle, urls: Vec<tauri::Url>) {
    let Some(scope) = app.try_fs_scope() else {
        return;
    };
    let mut accepted = Vec::new();
    for url in urls {
        let Some(path) = local_photo_path(&url) else {
            continue;
        };
        let Ok(metadata) = std::fs::symlink_metadata(&path) else {
            continue;
        };
        let file_type = metadata.file_type();
        if file_type.is_symlink() || !file_type.is_file() {
            continue;
        }
        if scope.allow_file(&path).is_err() {
            continue;
        }
        accepted.push(path.to_string_lossy().into_owned());
    }
    if accepted.is_empty() {
        return;
    }
    let Some(pending) = app.try_state::<Pending>() else {
        return;
    };
    pending.enqueue(accepted);
    let _ = app.emit(PHOTOS_READY_EVENT, ());
}

/// Drains and returns all opened photo paths queued since the last call.
#[tauri::command]
pub fn take_opened(state: tauri::State<'_, Pending>) -> Vec<String> {
    state.drain()
}

fn validate_reveal_path(path: &Path, is_scoped: impl Fn(&Path) -> bool) -> Result<(), String> {
    if path.as_os_str().is_empty() {
        return Err("Photo path is empty.".to_owned());
    }
    if !path.is_absolute() || !is_supported_photo(path) || !is_scoped(path) {
        return Err("That photo is outside the files and folders you allowed.".to_owned());
    }
    let metadata = std::fs::symlink_metadata(path)
        .map_err(|_| "The photo is no longer accessible.".to_owned())?;
    let file_type = metadata.file_type();
    if file_type.is_symlink() || !file_type.is_file() {
        return Err("Only regular photo files can be revealed in Finder.".to_owned());
    }
    Ok(())
}

/// Reveals an existing scoped regular photo file in Finder via `/usr/bin/open -R`.
#[tauri::command]
pub fn reveal_photo(window: tauri::WebviewWindow, path: String) -> Result<(), String> {
    let Some(scope) = window.try_fs_scope() else {
        return Err("File access is not available.".to_owned());
    };
    let target = Path::new(&path);
    validate_reveal_path(target, |candidate| scope.is_allowed(candidate))?;
    let status = Command::new("/usr/bin/open")
        .arg("-R")
        .arg(target)
        .status()
        .map_err(|err| format!("Could not reveal the photo in Finder: {err}"))?;
    if !status.success() {
        return Err("Finder could not reveal the photo.".to_owned());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(raw: &str) -> tauri::Url {
        tauri::Url::parse(raw).expect("valid test url")
    }

    #[test]
    fn converts_only_local_supported_photo_urls() {
        assert_eq!(
            local_photo_path(&parse("file:///Users/me/Photos/beach.JPG")),
            Some(PathBuf::from("/Users/me/Photos/beach.JPG"))
        );
        assert_eq!(
            local_photo_path(&parse("file:///Users/me/Photos/My%20Trip/raw.CR2")),
            Some(PathBuf::from("/Users/me/Photos/My Trip/raw.CR2"))
        );
        assert_eq!(
            local_photo_path(&parse("file://localhost/Users/me/photo.heic")),
            Some(PathBuf::from("/Users/me/photo.heic"))
        );
    }

    #[test]
    fn rejects_non_file_unsupported_and_remote_urls() {
        assert_eq!(
            local_photo_path(&parse("https://example.com/photo.jpg")),
            None
        );
        assert_eq!(
            local_photo_path(&parse("http://example.com/photo.jpg")),
            None
        );
        assert_eq!(
            local_photo_path(&parse("data:image/jpeg;base64,AAAA")),
            None
        );
        assert_eq!(local_photo_path(&parse("file:///Users/me/notes.txt")), None);
        assert_eq!(
            local_photo_path(&parse("file:///Users/me/photo.jpg.vignette.json")),
            None
        );
        assert_eq!(local_photo_path(&parse("file:///Users/me/Photos")), None);
        assert_eq!(
            local_photo_path(&parse("file://server/share/photo.jpg")),
            None
        );
    }

    #[test]
    fn drain_returns_and_clears_queued_paths() {
        let pending = Pending::default();
        pending.enqueue(vec!["/a.jpg".to_owned(), "/b.png".to_owned()]);

        assert_eq!(
            pending.drain(),
            vec!["/a.jpg".to_owned(), "/b.png".to_owned()]
        );
        assert!(pending.drain().is_empty());

        pending.enqueue(vec!["/c.dng".to_owned()]);
        assert_eq!(pending.drain(), vec!["/c.dng".to_owned()]);
        assert!(pending.drain().is_empty());
    }

    #[test]
    fn retains_batches_until_drained() {
        let pending = Pending::default();
        pending.enqueue(Vec::new());
        pending.enqueue(vec!["/first.jpg".to_owned()]);
        pending.enqueue(vec!["/second.jpg".to_owned(), "/third.jpg".to_owned()]);

        assert_eq!(
            pending.drain(),
            vec![
                "/first.jpg".to_owned(),
                "/second.jpg".to_owned(),
                "/third.jpg".to_owned()
            ]
        );
        assert!(pending.drain().is_empty());
    }

    #[test]
    fn reveal_rejects_empty_path_without_touching_filesystem() {
        assert!(validate_reveal_path(Path::new(""), |_| true).is_err());
    }
}
