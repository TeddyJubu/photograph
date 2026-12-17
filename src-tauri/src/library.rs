//! Local-library filesystem commands: folder selection and per-photo sidecars.
//!
//! Sidecars are only accessed through a scoped, supported original photo path.
//! The canonical sidecar name appends `.vignette.json` to the original file
//! name; older suffixes are read-only fallbacks. Originals are never modified.
//! Existing sidecars are replaced only when they are regular, bounded, valid
//! JSON files owned by Photograph, and the replacement is an atomic rename of a
//! temporary file created in the same directory.

use std::ffi::OsString;
use std::fs::{self, File, OpenOptions};
use std::io::{ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use tauri_plugin_fs::FsExt;

/// Current sidecar suffix appended to the original photo's file name.
const SIDECAR_SUFFIX: &str = ".vignette.json";

/// Older sidecar suffixes that are still read, in preference order after the
/// current suffix. Saving always targets `SIDECAR_SUFFIX`.
const LEGACY_SIDECAR_SUFFIXES: &[&str] = &[
    ".photograph.json",
    ".brightloom.json",
    ".lumens.json",
    ".safelight.json",
];

/// Hard bound for sidecar reads and writes (24 MiB).
const MAX_SIDECAR_BYTES: u64 = 24 * 1024 * 1024;

/// App identifiers accepted as ownership markers in a sidecar's `app` field.
/// `Vignette` is the legacy name used by existing `.vignette.json` files.
const OWNED_APP_IDS: &[&str] = &["Photograph", "Vignette", "com.photograph.app"];

/// Photo extensions supported by the viewer and local library.
const PHOTO_EXTENSIONS: &[&str] = &[
    "cr2", "cr3", "crw", "nef", "nrw", "arw", "srf", "sr2", "arq", "dng", "raf", "orf", "ori",
    "rw2", "rwl", "pef", "srw", "x3f", "3fr", "fff", "iiq", "mos", "erf", "kdc", "dcr", "dcs",
    "mrw", "mef", "gpr", "raw", "jpg", "jpeg", "png", "webp", "gif", "avif", "bmp", "heic", "heif",
];

static NEXT_TEMP_ID: AtomicU64 = AtomicU64::new(0);

pub(crate) fn is_supported_photo(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| {
            PHOTO_EXTENSIONS
                .iter()
                .any(|allowed| allowed.eq_ignore_ascii_case(extension))
        })
        .unwrap_or(false)
}

/// Validates that `path` is an existing, supported, regular non-symlink photo
/// and returns its canonical path. Leaf symlinks are rejected before resolving
/// aliased parent directories (such as `/tmp` on macOS), so scopes and queues
/// always receive the real file path.
pub(crate) fn canonical_supported_photo(path: &Path) -> Option<PathBuf> {
    if path.as_os_str().is_empty() || !is_supported_photo(path) {
        return None;
    }
    let metadata = fs::symlink_metadata(path).ok()?;
    let file_type = metadata.file_type();
    if file_type.is_symlink() || !file_type.is_file() {
        return None;
    }
    let canonical = fs::canonicalize(path).ok()?;
    if !is_supported_photo(&canonical) {
        return None;
    }
    let canonical_metadata = fs::symlink_metadata(&canonical).ok()?;
    let canonical_type = canonical_metadata.file_type();
    if canonical_type.is_symlink() || !canonical_type.is_file() {
        return None;
    }
    Some(canonical)
}

fn with_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut raw = OsString::from(path.as_os_str());
    raw.push(suffix);
    PathBuf::from(raw)
}

/// Resolves a caller-supplied original photo path after confirming it is a
/// supported, scoped, regular non-symlink file. Returns its canonical path so
/// sidecars are addressed next to the real original rather than through an
/// alias.
fn resolve_scoped_original(
    path: &Path,
    is_scoped: impl Fn(&Path) -> bool,
) -> Result<PathBuf, String> {
    if path.as_os_str().is_empty() {
        return Err("Photo path is empty.".to_owned());
    }
    if !is_supported_photo(path) {
        return Err("Sidecars are only available for supported photo files.".to_owned());
    }
    let canonical = canonical_supported_photo(path)
        .ok_or("Sidecars require an accessible regular photo, not a link or folder.")?;
    if !is_scoped(&canonical) {
        return Err("That photo is outside the files and folders you allowed.".to_owned());
    }
    Ok(canonical)
}

fn is_owned_app_id(app: &str) -> bool {
    OWNED_APP_IDS
        .iter()
        .any(|allowed| allowed.eq_ignore_ascii_case(app))
}

fn validate_sidecar_text(text: &str) -> Result<(), String> {
    if text.len() as u64 > MAX_SIDECAR_BYTES {
        return Err("Sidecar data exceeds the 24 MB limit.".to_owned());
    }
    let value: serde_json::Value =
        serde_json::from_str(text).map_err(|_| "Sidecar data is not valid JSON.".to_owned())?;
    let object = value
        .as_object()
        .ok_or_else(|| "Sidecar data must be a JSON object.".to_owned())?;
    let app = object
        .get("app")
        .and_then(serde_json::Value::as_str)
        .ok_or_else(|| "Sidecar data is missing its app identifier.".to_owned())?;
    if !is_owned_app_id(app) {
        return Err("Sidecar data is not owned by Photograph.".to_owned());
    }
    if !matches!(object.get("v").and_then(|v| v.as_u64()), Some(1 | 2))
        || !object.get("recipe").is_some_and(|v| v.is_object())
    {
        return Err("Unknown or incomplete sidecar. Existing data was not changed.".to_owned());
    }
    Ok(())
}

/// Reads a bounded UTF-8 regular file. Callers must have already checked that
/// the path is not a symlink.
fn read_regular_bounded(path: &Path) -> Result<String, String> {
    let file = File::open(path).map_err(|err| format!("Could not open sidecar: {err}"))?;
    let metadata = file
        .metadata()
        .map_err(|err| format!("Could not inspect sidecar: {err}"))?;
    if !metadata.file_type().is_file() {
        return Err("Sidecar is not a regular file.".to_owned());
    }
    if metadata.len() > MAX_SIDECAR_BYTES {
        return Err("Sidecar exceeds the 24 MB limit.".to_owned());
    }
    let mut bytes = Vec::new();
    file.take(MAX_SIDECAR_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|err| format!("Could not read sidecar: {err}"))?;
    if bytes.len() as u64 > MAX_SIDECAR_BYTES {
        return Err("Sidecar exceeds the 24 MB limit.".to_owned());
    }
    String::from_utf8(bytes).map_err(|_| "Sidecar is not valid UTF-8 text.".to_owned())
}

/// Reads one candidate sidecar. Missing, symlink, or non-regular candidates
/// are treated as absent; symlinks are never followed. Oversized candidates
/// are rejected.
fn read_candidate(path: &Path) -> Result<Option<String>, String> {
    let metadata = match fs::symlink_metadata(path) {
        Ok(metadata) => metadata,
        Err(err) if err.kind() == ErrorKind::NotFound => return Ok(None),
        Err(err) => return Err(format!("Could not inspect sidecar: {err}")),
    };
    if metadata.file_type().is_symlink() || !metadata.file_type().is_file() {
        return Ok(None);
    }
    if metadata.len() > MAX_SIDECAR_BYTES {
        return Err("Sidecar exceeds the 24 MB limit.".to_owned());
    }
    read_regular_bounded(path).map(Some)
}

fn read_sidecar_impl(
    path: &Path,
    is_scoped: impl Fn(&Path) -> bool,
) -> Result<Option<String>, String> {
    let original = resolve_scoped_original(path, is_scoped)?;
    let mut suffixes = Vec::with_capacity(1 + LEGACY_SIDECAR_SUFFIXES.len());
    suffixes.push(SIDECAR_SUFFIX);
    suffixes.extend_from_slice(LEGACY_SIDECAR_SUFFIXES);
    for suffix in suffixes {
        let candidate = with_suffix(&original, suffix);
        if let Some(text) = read_candidate(&candidate)? {
            return Ok(Some(text));
        }
    }
    Ok(None)
}

/// Validates an existing canonical sidecar before it may be replaced: it must
/// be a regular non-symlink file containing bounded, valid JSON owned by
/// Photograph. Any other data is left untouched.
fn existing_owned_sidecar(path: &Path) -> Result<String, String> {
    let metadata = fs::symlink_metadata(path)
        .map_err(|_| "Could not inspect the existing sidecar.".to_owned())?;
    if metadata.file_type().is_symlink() || !metadata.file_type().is_file() {
        return Err(
            "Refusing to replace an existing sidecar that is not a regular file.".to_owned(),
        );
    }
    if metadata.len() > MAX_SIDECAR_BYTES {
        return Err(
            "Refusing to replace an existing sidecar that exceeds the 24 MB limit.".to_owned(),
        );
    }
    let text = read_regular_bounded(path)
        .map_err(|err| format!("Refusing to replace the existing sidecar: {err}"))?;
    validate_sidecar_text(&text)
        .map_err(|err| format!("Refusing to replace an unrecognized sidecar: {err}"))?;
    Ok(text)
}

fn write_all_synced(file: &mut File, bytes: &[u8]) -> Result<(), String> {
    file.write_all(bytes)
        .and_then(|_| file.sync_all())
        .map_err(|err| format!("Could not write sidecar: {err}"))
}

/// Atomically replaces an already-validated owned sidecar by writing a fresh
/// temporary file in the same directory and renaming it over the target. The
/// target is re-validated immediately before the rename; temp files are never
/// derived from unrelated paths and are removed only when created here.
fn atomic_replace_owned_sidecar(target: &Path, text: &str, previous: &str) -> Result<(), String> {
    let parent = target
        .parent()
        .ok_or_else(|| "The sidecar folder is not accessible.".to_owned())?;
    let file_name = target
        .file_name()
        .ok_or_else(|| "The sidecar name is not valid.".to_owned())?;

    let mut created: Option<(PathBuf, File)> = None;
    for _ in 0..64 {
        let sequence = NEXT_TEMP_ID.fetch_add(1, Ordering::Relaxed);
        let mut temp_name = OsString::from(".");
        temp_name.push(file_name);
        temp_name.push(format!(".tmp-{}-{sequence}", std::process::id()));
        let candidate = parent.join(temp_name);
        match OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&candidate)
        {
            Ok(file) => {
                created = Some((candidate, file));
                break;
            }
            Err(err) if err.kind() == ErrorKind::AlreadyExists => continue,
            Err(err) => return Err(format!("Could not create a temporary sidecar: {err}")),
        }
    }
    let Some((temp_path, mut file)) = created else {
        return Err("Could not create a unique temporary sidecar.".to_owned());
    };

    if let Err(err) = write_all_synced(&mut file, text.as_bytes()) {
        drop(file);
        let _ = fs::remove_file(&temp_path);
        return Err(err);
    }
    drop(file);

    if existing_owned_sidecar(target).as_deref() != Ok(previous) {
        let _ = fs::remove_file(&temp_path);
        return Err("The sidecar changed while saving. Review the file before retrying.".into());
    }
    if let Err(err) = fs::rename(&temp_path, target) {
        let _ = fs::remove_file(&temp_path);
        return Err(format!("Could not replace sidecar: {err}"));
    }
    Ok(())
}

fn save_with_confirmation(
    path: &Path,
    text: &str,
    is_scoped: impl Fn(&Path) -> bool,
    confirm: impl FnOnce() -> bool,
) -> Result<(), String> {
    validate_sidecar_text(text)?;
    let original = resolve_scoped_original(path, is_scoped)?;
    let target = with_suffix(&original, SIDECAR_SUFFIX);

    let exists = match fs::symlink_metadata(&target) {
        Ok(_) => true,
        Err(err) if err.kind() == ErrorKind::NotFound => false,
        Err(err) => return Err(format!("Could not inspect sidecar: {err}")),
    };

    if !exists {
        // O_CREAT|O_EXCL / CreateNew: fails for existing files, directories, and
        // symlinks (including dangling symlinks) without touching them.
        match OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&target)
        {
            Ok(mut file) => {
                write_all_synced(&mut file, text.as_bytes())?;
                return Ok(());
            }
            Err(err) if err.kind() == ErrorKind::AlreadyExists => {
                // The target appeared between the check and create; fall through
                // to the ownership checks before any replacement.
            }
            Err(err) => return Err(format!("Could not create sidecar: {err}")),
        }
    }

    let previous = existing_owned_sidecar(&target)?;
    if !confirm() {
        return Err("Sidecar not replaced.".into());
    }
    atomic_replace_owned_sidecar(&target, text, &previous)
}

/// Lists supported direct regular non-symlink photo children of `folder`.
/// Subdirectories are not traversed and sidecars/other files are ignored.
fn collect_folder_photos(folder: &Path) -> Result<Vec<PathBuf>, String> {
    let folder = fs::canonicalize(folder)
        .map_err(|err| format!("Could not list the chosen folder: {err}"))?;
    let entries =
        fs::read_dir(&folder).map_err(|err| format!("Could not list the chosen folder: {err}"))?;
    let mut photos = Vec::new();
    for entry in entries {
        let Ok(entry) = entry else { continue };
        if let Some(photo) = canonical_supported_photo(&entry.path()) {
            photos.push(photo);
        }
    }
    photos.sort();
    Ok(photos)
}

/// Shows the native folder picker and allows the filesystem plugin to read
/// only the supported direct regular non-symlink photo children of the chosen
/// folder. Returns those photo paths, or an empty list if cancelled.
#[tauri::command]
pub async fn pick_folder(window: tauri::WebviewWindow) -> Result<Vec<String>, String> {
    let dialog = window.dialog().file().set_title("Open Folder");
    #[cfg(desktop)]
    let dialog = dialog.set_parent(&window);

    let Some(chosen) = dialog.blocking_pick_folder() else {
        return Ok(Vec::new());
    };
    let folder = chosen
        .into_path()
        .map_err(|_| "The selected folder is not a local folder.".to_owned())?;
    let photos = collect_folder_photos(&folder)?;
    let scope = window.fs_scope();
    let mut allowed = Vec::with_capacity(photos.len());
    for photo in photos {
        scope
            .allow_file(&photo)
            .map_err(|err| format!("Could not allow access to \"{}\": {err}", photo.display()))?;
        allowed.push(photo.to_string_lossy().into_owned());
    }
    Ok(allowed)
}

/// Reads the sidecar for a scoped original photo, trying `.vignette.json` and
/// then legacy suffixes. Returns `None` when no safe sidecar exists.
#[tauri::command]
pub async fn read_sidecar(
    window: tauri::WebviewWindow,
    path: String,
) -> Result<Option<String>, String> {
    let scope = window.fs_scope();
    read_sidecar_impl(Path::new(&path), |candidate| scope.is_allowed(candidate))
}

/// Saves validated Photograph sidecar text for a scoped original photo.
/// Creates `.vignette.json` exclusively if absent; otherwise atomically
/// replaces it only if it is a regular Photograph-owned sidecar.
#[tauri::command]
pub async fn save_sidecar(
    window: tauri::WebviewWindow,
    path: String,
    text: String,
) -> Result<(), String> {
    let scope = window.fs_scope();
    save_with_confirmation(
        Path::new(&path),
        &text,
        |candidate| scope.is_allowed(candidate),
        || {
            window
                .dialog()
                .message("Replace the existing sidecar with your current edits? To review the saved recipe first, cancel and choose File > Load Sidecar.")
                .parent(&window)
                .buttons(MessageDialogButtons::OkCancelCustom("Replace".into(), "Cancel".into()))
                .blocking_show()
        },
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn save_sidecar_impl(
        path: &Path,
        text: &str,
        is_scoped: impl Fn(&Path) -> bool,
    ) -> Result<(), String> {
        save_with_confirmation(path, text, is_scoped, || true)
    }

    #[test]
    fn sidecar_replacement_honors_cancel_and_concurrent_changes() {
        let temp = TempDir::new("conflict");
        let photo = temp.path().join("test.jpg");
        fs::write(&photo, b"original").unwrap();
        let target = with_suffix(&photo, SIDECAR_SUFFIX);
        fs::write(&target, owned_json("1")).unwrap();
        assert!(save_with_confirmation(&photo, &owned_json("2"), |_| true, || false).is_err());
        assert_eq!(fs::read_to_string(&target).unwrap(), owned_json("1"));
        let result = save_with_confirmation(
            &photo,
            &owned_json("2"),
            |_| true,
            || {
                fs::write(&target, owned_json("3")).unwrap();
                true
            },
        );
        assert!(result.is_err());
        assert_eq!(fs::read_to_string(&target).unwrap(), owned_json("3"));
    }
    use std::sync::atomic::AtomicU64;
    use std::time::{SystemTime, UNIX_EPOCH};

    struct TempDir(PathBuf);

    impl TempDir {
        fn new(label: &str) -> Self {
            static NEXT: AtomicU64 = AtomicU64::new(0);
            let sequence = NEXT.fetch_add(1, Ordering::Relaxed);
            let nanos = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .expect("clock before epoch")
                .as_nanos();
            let dir = std::env::temp_dir().join(format!(
                "photograph-library-{label}-{}-{sequence}-{nanos}",
                std::process::id()
            ));
            fs::create_dir_all(&dir).expect("create test temp dir");
            Self(dir)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn owned_json(recipe: &str) -> String {
        format!(r#"{{"app":"Photograph","v":1,"recipe":{{"exposure":{recipe}}}}}"#)
    }

    #[test]
    fn reads_current_and_legacy_sidecars_in_preference_order() {
        let temp = TempDir::new("read");
        let photo = temp.path().join("photo.jpg");
        fs::write(&photo, b"original bytes").unwrap();
        let allow_all = |_: &Path| true;

        assert_eq!(read_sidecar_impl(&photo, allow_all).unwrap(), None);

        let legacy = temp.path().join("photo.jpg.brightloom.json");
        fs::write(&legacy, r#"{"app":"Brightloom","v":1}"#).unwrap();
        assert_eq!(
            read_sidecar_impl(&photo, allow_all).unwrap().as_deref(),
            Some(r#"{"app":"Brightloom","v":1}"#)
        );

        let current = temp.path().join("photo.jpg.vignette.json");
        fs::write(&current, owned_json("1.25")).unwrap();
        assert_eq!(
            read_sidecar_impl(&photo, allow_all).unwrap().as_deref(),
            Some(owned_json("1.25").as_str())
        );

        let other = temp.path().join("other.png");
        fs::write(&other, b"png").unwrap();
        fs::write(
            temp.path().join("other.png.lumens.json"),
            r#"{"app":"Lumens","v":1}"#,
        )
        .unwrap();
        assert_eq!(
            read_sidecar_impl(&other, allow_all).unwrap().as_deref(),
            Some(r#"{"app":"Lumens","v":1}"#)
        );
    }

    #[test]
    fn rejects_unscoped_and_non_photo_paths() {
        let temp = TempDir::new("scope");
        let photo = temp.path().join("photo.jpg");
        fs::write(&photo, b"original").unwrap();
        let sidecar = temp.path().join("photo.jpg.vignette.json");
        let text = owned_json("0.5");

        assert!(read_sidecar_impl(&photo, |_| false).is_err());
        assert!(save_sidecar_impl(&photo, &text, |_| false).is_err());
        assert!(!sidecar.exists());

        let notes = temp.path().join("notes.txt");
        fs::write(&notes, b"hello").unwrap();
        assert!(read_sidecar_impl(&notes, |_| true).is_err());
        assert!(save_sidecar_impl(&notes, &text, |_| true).is_err());
        assert!(!temp.path().join("notes.txt.vignette.json").exists());

        assert!(save_sidecar_impl(&sidecar, &text, |_| true).is_err());
        assert!(!temp
            .path()
            .join("photo.jpg.vignette.json.vignette.json")
            .exists());
    }

    #[test]
    fn validates_json_and_app_id_before_writing() {
        let temp = TempDir::new("validate");
        let photo = temp.path().join("photo.jpg");
        fs::write(&photo, b"original").unwrap();
        let sidecar = temp.path().join("photo.jpg.vignette.json");

        for bad in [
            "",
            "not json",
            "[]",
            r#"{"v":1}"#,
            r#"{"app":42}"#,
            r#"{"app":"OtherApp","v":1}"#,
            r#"{"app":"Photograph","v":3,"recipe":{}}"#,
            r#"{"app":"Photograph","v":1}"#,
        ] {
            assert!(
                save_sidecar_impl(&photo, bad, |_| true).is_err(),
                "expected rejection for {bad:?}"
            );
            assert!(!sidecar.exists(), "bad data must not create a sidecar");
        }

        save_sidecar_impl(&photo, &owned_json("1"), |_| true).unwrap();
        assert_eq!(fs::read_to_string(&sidecar).unwrap(), owned_json("1"));

        // Legacy Vignette-owned sidecars are recognized for updates.
        fs::write(&sidecar, r#"{"app":"Vignette","v":1,"recipe":{}}"#).unwrap();
        save_sidecar_impl(&photo, &owned_json("2"), |_| true).unwrap();
        assert_eq!(fs::read_to_string(&sidecar).unwrap(), owned_json("2"));
        assert_eq!(fs::read(&photo).unwrap(), b"original");
    }

    #[test]
    fn exclusive_initial_write_then_atomic_update() {
        let temp = TempDir::new("atomic");
        let photo = temp.path().join("photo.jpg");
        fs::write(&photo, b"original bytes").unwrap();
        let sidecar = temp.path().join("photo.jpg.vignette.json");
        let unrelated = temp.path().join("notes.txt");
        fs::write(&unrelated, b"keep me").unwrap();
        let old_sidecar = temp.path().join("photo.jpg.lumens.json");
        fs::write(&old_sidecar, r#"{"app":"Lumens","v":1}"#).unwrap();

        save_sidecar_impl(&photo, &owned_json("0.1"), |_| true).unwrap();
        assert_eq!(fs::read_to_string(&sidecar).unwrap(), owned_json("0.1"));
        save_sidecar_impl(&photo, &owned_json("0.75"), |_| true).unwrap();
        assert_eq!(fs::read_to_string(&sidecar).unwrap(), owned_json("0.75"));

        assert_eq!(fs::read(&photo).unwrap(), b"original bytes");
        assert_eq!(fs::read(&unrelated).unwrap(), b"keep me");
        assert_eq!(
            fs::read_to_string(&old_sidecar).unwrap(),
            r#"{"app":"Lumens","v":1}"#
        );
        let names: Vec<String> = fs::read_dir(temp.path())
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(
            names.len(),
            4,
            "no temp or extra files left behind: {names:?}"
        );
    }

    #[test]
    fn refuses_to_replace_unrecognized_data_and_directories() {
        let temp = TempDir::new("unrecognized");
        let photo = temp.path().join("photo.jpg");
        fs::write(&photo, b"original").unwrap();
        let sidecar = temp.path().join("photo.jpg.vignette.json");

        for existing in [
            "not json",
            "[]",
            r#"{"app":"OtherApp","v":1}"#,
            r#"{"v":1}"#,
        ] {
            fs::write(&sidecar, existing).unwrap();
            assert!(save_sidecar_impl(&photo, &owned_json("3"), |_| true).is_err());
            assert_eq!(fs::read_to_string(&sidecar).unwrap(), existing);
        }

        fs::remove_file(&sidecar).unwrap();
        fs::create_dir(&sidecar).unwrap();
        assert!(save_sidecar_impl(&photo, &owned_json("3"), |_| true).is_err());
        assert!(sidecar.is_dir());
        assert_eq!(fs::read(&photo).unwrap(), b"original");
    }

    #[test]
    fn bounds_reads_and_writes_at_24_mb() {
        let temp = TempDir::new("bound");
        let photo = temp.path().join("photo.jpg");
        fs::write(&photo, b"original").unwrap();
        let sidecar = temp.path().join("photo.jpg.vignette.json");

        let oversized = "a".repeat(MAX_SIDECAR_BYTES as usize + 1);
        assert!(save_sidecar_impl(&photo, &oversized, |_| true).is_err());
        assert!(!sidecar.exists());

        let file = File::create(&sidecar).unwrap();
        file.set_len(MAX_SIDECAR_BYTES + 1).unwrap();
        drop(file);
        assert!(read_sidecar_impl(&photo, |_| true).is_err());
        assert!(save_sidecar_impl(&photo, &owned_json("1"), |_| true).is_err());
        assert_eq!(
            fs::symlink_metadata(&sidecar).unwrap().len(),
            MAX_SIDECAR_BYTES + 1
        );
    }

    #[test]
    fn collects_only_direct_regular_supported_photos() {
        let temp = TempDir::new("folder");
        let root = temp.path();
        fs::write(root.join("b.PNG"), b"png").unwrap();
        fs::write(root.join("a.jpg"), b"jpg").unwrap();
        fs::write(root.join("c.CR2"), b"raw").unwrap();
        fs::write(root.join("notes.txt"), b"text").unwrap();
        fs::write(root.join("a.jpg.vignette.json"), owned_json("0")).unwrap();
        let nested = root.join("nested");
        fs::create_dir(&nested).unwrap();
        fs::write(nested.join("inside.jpg"), b"jpg").unwrap();

        let found = collect_folder_photos(root).unwrap();
        let names: Vec<String> = found
            .iter()
            .map(|path| path.file_name().unwrap().to_string_lossy().into_owned())
            .collect();
        assert_eq!(names, vec!["a.jpg", "b.PNG", "c.CR2"]);

        #[cfg(unix)]
        {
            use std::os::unix::fs::symlink;

            let linked_photo = root.join("linked.jpg");
            symlink(root.join("a.jpg"), &linked_photo).unwrap();
            let linked_dir = root.join("linked-dir");
            symlink(&nested, &linked_dir).unwrap();

            let found = collect_folder_photos(root).unwrap();
            let names: Vec<String> = found
                .iter()
                .map(|path| path.file_name().unwrap().to_string_lossy().into_owned())
                .collect();
            assert_eq!(names, vec!["a.jpg", "b.PNG", "c.CR2"]);
        }
    }

    #[cfg(unix)]
    #[test]
    fn canonicalizes_aliased_parent_photos_before_scoping() {
        use std::os::unix::fs::symlink;

        let temp = TempDir::new("alias");
        let root = temp.path();
        let photo = root.join("photo.jpg");
        fs::write(&photo, b"original bytes").unwrap();
        let real = fs::canonicalize(&photo).unwrap();

        let alias = root.join("alias");
        symlink(root, &alias).unwrap();
        let alias_photo = alias.join("photo.jpg");

        assert_eq!(canonical_supported_photo(&alias_photo), Some(real.clone()));
        assert_eq!(collect_folder_photos(&alias).unwrap(), vec![real.clone()]);

        let link = root.join("link.jpg");
        symlink(&photo, &link).unwrap();
        assert_eq!(canonical_supported_photo(&link), None);
        assert_eq!(canonical_supported_photo(&alias.join("link.jpg")), None);

        let allowed = real.clone();
        assert_eq!(
            read_sidecar_impl(&alias_photo, |candidate| candidate == allowed.as_path()).unwrap(),
            None
        );
        save_sidecar_impl(&alias_photo, &owned_json("1.5"), |candidate| {
            candidate == allowed.as_path()
        })
        .unwrap();
        assert_eq!(
            read_sidecar_impl(&alias_photo, |candidate| candidate == allowed.as_path())
                .unwrap()
                .as_deref(),
            Some(owned_json("1.5").as_str())
        );
        assert_eq!(fs::read(&photo).unwrap(), b"original bytes");
    }

    #[cfg(unix)]
    #[test]
    fn never_follows_or_replaces_symlinks() {
        use std::os::unix::fs::symlink;

        let temp = TempDir::new("symlink");
        let root = temp.path();
        let original = root.join("photo.jpg");
        fs::write(&original, b"original bytes").unwrap();

        let original_link = root.join("link.jpg");
        symlink(&original, &original_link).unwrap();
        assert!(read_sidecar_impl(&original_link, |_| true).is_err());
        assert!(save_sidecar_impl(&original_link, &owned_json("1"), |_| true).is_err());
        assert!(!root.join("link.jpg.vignette.json").exists());

        let outside = root.join("outside.json");
        fs::write(&outside, owned_json("9")).unwrap();
        let sidecar_link = root.join("photo.jpg.vignette.json");
        symlink(&outside, &sidecar_link).unwrap();

        assert_eq!(read_sidecar_impl(&original, |_| true).unwrap(), None);
        assert!(save_sidecar_impl(&original, &owned_json("2"), |_| true).is_err());
        assert!(fs::symlink_metadata(&sidecar_link)
            .unwrap()
            .file_type()
            .is_symlink());
        assert_eq!(fs::read_to_string(&outside).unwrap(), owned_json("9"));
        assert_eq!(fs::read(&original).unwrap(), b"original bytes");

        let dangling_target = root.join("missing.json");
        fs::remove_file(&sidecar_link).unwrap();
        symlink(&dangling_target, &sidecar_link).unwrap();
        assert!(save_sidecar_impl(&original, &owned_json("2"), |_| true).is_err());
        assert!(!dangling_target.exists());
        assert!(fs::symlink_metadata(&sidecar_link)
            .unwrap()
            .file_type()
            .is_symlink());
    }
}
