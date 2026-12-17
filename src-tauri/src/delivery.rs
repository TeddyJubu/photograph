//! Native "Save a Copy" delivery.
//!
//! The webview sends the encoded file as a raw binary IPC body (never base64) and
//! supplies only a suggested display name and content type in headers. The
//! destination is chosen exclusively by the user in the native save sheet and
//! written with create-new semantics so existing files and originals are never
//! replaced.

use std::fs::OpenOptions;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};

use tauri::ipc::{InvokeBody, Request};
use tauri_plugin_dialog::DialogExt;

const NAME_HEADER: &str = "x-photograph-name";
const TYPE_HEADER: &str = "x-photograph-type";

const FALLBACK_STEM: &str = "photograph";
const MAX_STEM_CHARS: usize = 120;
const MAX_STEM_BYTES: usize = 180;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum OutputKind {
    Jpeg,
    Png,
    WebP,
    Avif,
    Tiff,
    Gif,
    Zip,
    Mp4,
    WebM,
}

impl OutputKind {
    fn from_mime(raw: &str) -> Option<Self> {
        let mime = raw
            .split(';')
            .next()
            .unwrap_or("")
            .trim()
            .to_ascii_lowercase();
        match mime.as_str() {
            "image/jpeg" | "image/jpg" | "image/pjpeg" => Some(Self::Jpeg),
            "image/png" | "image/x-png" => Some(Self::Png),
            "image/webp" => Some(Self::WebP),
            "image/avif" => Some(Self::Avif),
            "image/tiff" | "image/tif" => Some(Self::Tiff),
            "image/gif" => Some(Self::Gif),
            "application/zip" | "application/x-zip-compressed" => Some(Self::Zip),
            "video/mp4" => Some(Self::Mp4),
            "video/webm" => Some(Self::WebM),
            _ => None,
        }
    }

    fn canonical_ext(self) -> &'static str {
        match self {
            Self::Jpeg => "jpg",
            Self::Png => "png",
            Self::WebP => "webp",
            Self::Avif => "avif",
            Self::Tiff => "tif",
            Self::Gif => "gif",
            Self::Zip => "zip",
            Self::Mp4 => "mp4",
            Self::WebM => "webm",
        }
    }

    fn allowed_exts(self) -> &'static [&'static str] {
        match self {
            Self::Jpeg => &["jpg", "jpeg"],
            Self::Png => &["png"],
            Self::WebP => &["webp"],
            Self::Avif => &["avif"],
            Self::Tiff => &["tif", "tiff"],
            Self::Gif => &["gif"],
            Self::Zip => &["zip"],
            Self::Mp4 => &["mp4"],
            Self::WebM => &["webm"],
        }
    }

    fn filter(self) -> (&'static str, &'static [&'static str]) {
        match self {
            Self::Jpeg => ("JPEG image", &["jpg", "jpeg"]),
            Self::Png => ("PNG image", &["png"]),
            Self::WebP => ("WebP image", &["webp"]),
            Self::Avif => ("AVIF image", &["avif"]),
            Self::Tiff => ("TIFF image", &["tif", "tiff"]),
            Self::Gif => ("GIF image", &["gif"]),
            Self::Zip => ("ZIP archive", &["zip"]),
            Self::Mp4 => ("MP4 video", &["mp4"]),
            Self::WebM => ("WebM video", &["webm"]),
        }
    }

    fn display_name(self) -> &'static str {
        match self {
            Self::Jpeg => "JPEG",
            Self::Png => "PNG",
            Self::WebP => "WebP",
            Self::Avif => "AVIF",
            Self::Tiff => "TIFF",
            Self::Gif => "GIF",
            Self::Zip => "ZIP",
            Self::Mp4 => "MP4",
            Self::WebM => "WebM",
        }
    }
}

fn hex_val(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

/// Decodes the percent-encoded UTF-8 header value produced by the frontend.
fn decode_percent(raw: &str) -> Result<String, String> {
    if !raw.contains('%') {
        return Ok(raw.to_owned());
    }
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return Err("Suggested file name has an invalid escape sequence.".to_owned());
            }
            let hi = hex_val(bytes[i + 1])
                .ok_or_else(|| "Suggested file name has an invalid escape sequence.".to_owned())?;
            let lo = hex_val(bytes[i + 2])
                .ok_or_else(|| "Suggested file name has an invalid escape sequence.".to_owned())?;
            out.push((hi << 4) | lo);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|_| "Suggested file name is not valid UTF-8.".to_owned())
}

fn is_forbidden_char(c: char) -> bool {
    c.is_control()
        || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|')
        || matches!(
            c as u32,
            0x200B..=0x200F | 0x202A..=0x202E | 0x2066..=0x2069 | 0xFEFF
        )
}

fn trim_dots_space(s: &str) -> &str {
    s.trim_matches(|c: char| c.is_whitespace() || c == '.')
}

/// Produces a safe basename for the save sheet, with an extension matching the
/// actual encoded content type.
fn sanitize_suggested_name(raw: &str, kind: OutputKind) -> String {
    let base = raw.rsplit(['/', '\\']).next().unwrap_or("");
    let cleaned: String = base
        .chars()
        .map(|c| if is_forbidden_char(c) { '_' } else { c })
        .collect();
    let trimmed = trim_dots_space(&cleaned);
    let without_ext = match trimmed.rfind('.') {
        Some(dot) if dot > 0 => &trimmed[..dot],
        _ => trimmed,
    };
    let stem = trim_dots_space(without_ext);
    let stem = if stem.is_empty() { FALLBACK_STEM } else { stem };

    let mut limited = String::new();
    for (count, c) in stem.chars().enumerate() {
        if count >= MAX_STEM_CHARS || limited.len() + c.len_utf8() > MAX_STEM_BYTES {
            break;
        }
        limited.push(c);
    }
    let limited = trim_dots_space(&limited);
    let stem = if limited.is_empty() {
        FALLBACK_STEM
    } else {
        limited
    };
    format!("{stem}.{}", kind.canonical_ext())
}

/// Ensures the user's chosen destination has an extension matching the encoded
/// type. Missing extensions are appended; mismatched extensions are rejected.
fn ensure_type_extension(path: PathBuf, kind: OutputKind) -> Result<PathBuf, String> {
    let Some(file_name) = path.file_name().and_then(|name| name.to_str()) else {
        return Err("The chosen file name is not valid text. Choose another name.".to_owned());
    };
    match path.extension().and_then(|ext| ext.to_str()) {
        Some(ext)
            if kind
                .allowed_exts()
                .iter()
                .any(|allowed| allowed.eq_ignore_ascii_case(ext)) =>
        {
            Ok(path)
        }
        Some(_) => Err(format!(
            "The file name \"{file_name}\" does not match {}. Choose a .{} file name.",
            kind.display_name(),
            kind.canonical_ext()
        )),
        None => {
            let mut raw = path.into_os_string();
            raw.push(".");
            raw.push(kind.canonical_ext());
            Ok(PathBuf::from(raw))
        }
    }
}

/// Writes `bytes` only if `path` does not exist. `create_new` maps to
/// O_CREAT|O_EXCL (CreateNew on Windows), which fails for existing regular
/// files, directories, and symlinks (including dangling symlinks) without
/// touching what is already there.
fn write_new_file(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let mut file = match OpenOptions::new().write(true).create_new(true).open(path) {
        Ok(file) => file,
        Err(err) if err.kind() == ErrorKind::AlreadyExists => {
            let name = path
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_else(|| path.display().to_string());
            return Err(format!(
                "A file named \"{name}\" already exists. Choose a different name; Photograph never replaces existing files."
            ));
        }
        Err(err) => {
            return Err(format!("Could not create \"{}\": {err}", path.display()));
        }
    };
    if let Err(err) = file.write_all(bytes).and_then(|_| file.flush()) {
        // The name may have been replaced since opening. Never unlink by path.
        return Err(format!("Incomplete copy at \"{}\": {err}", path.display()));
    }
    Ok(())
}

fn header_value(request: &Request<'_>, name: &str) -> Result<Option<String>, String> {
    match request.headers().get(name) {
        None => Ok(None),
        Some(value) => value
            .to_str()
            .map(|value| Some(value.to_owned()))
            .map_err(|_| format!("The \"{name}\" header is not valid text.")),
    }
}

#[tauri::command]
pub async fn save_copy(
    window: tauri::WebviewWindow,
    request: tauri::ipc::Request<'_>,
) -> Result<Option<String>, String> {
    let bytes = match request.body() {
        InvokeBody::Raw(bytes) if !bytes.is_empty() => bytes,
        _ => return Err("save_copy expects binary file data.".to_owned()),
    };

    let raw_type = header_value(&request, TYPE_HEADER)?.unwrap_or_default();
    let kind = OutputKind::from_mime(&raw_type).ok_or("Missing or unsupported export format.")?;

    let raw_name = match header_value(&request, NAME_HEADER)? {
        Some(value) => decode_percent(&value)?,
        None => String::new(),
    };
    let suggested_name = sanitize_suggested_name(&raw_name, kind);

    let (filter_name, extensions) = kind.filter();
    let dialog = window
        .dialog()
        .file()
        .set_title("Save a Copy")
        .set_file_name(suggested_name)
        .add_filter(filter_name, extensions);
    #[cfg(desktop)]
    let dialog = dialog.set_parent(&window);

    let Some(chosen) = dialog.blocking_save_file() else {
        return Ok(None);
    };
    let path = chosen
        .into_path()
        .map_err(|_| "The selected save location is not a local file.".to_owned())?;
    let path = ensure_type_extension(path, kind)?;
    write_new_file(&path, bytes)?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::atomic::{AtomicU64, Ordering};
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
                "photograph-delivery-{label}-{}-{sequence}-{nanos}",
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

    #[test]
    fn maps_supported_mime_types() {
        assert_eq!(OutputKind::from_mime("image/jpeg"), Some(OutputKind::Jpeg));
        assert_eq!(
            OutputKind::from_mime("image/jpeg; charset=binary"),
            Some(OutputKind::Jpeg)
        );
        assert_eq!(OutputKind::from_mime("IMAGE/JPG"), Some(OutputKind::Jpeg));
        assert_eq!(OutputKind::from_mime("image/png"), Some(OutputKind::Png));
        assert_eq!(OutputKind::from_mime("image/webp"), Some(OutputKind::WebP));
        assert_eq!(OutputKind::from_mime("image/avif"), Some(OutputKind::Avif));
        assert_eq!(OutputKind::from_mime("image/tiff"), Some(OutputKind::Tiff));
        assert_eq!(OutputKind::from_mime("image/gif"), Some(OutputKind::Gif));
        assert_eq!(
            OutputKind::from_mime("application/zip"),
            Some(OutputKind::Zip)
        );
        assert_eq!(OutputKind::from_mime("video/mp4"), Some(OutputKind::Mp4));
        assert_eq!(OutputKind::from_mime("application/octet-stream"), None);
        assert_eq!(OutputKind::from_mime(""), None);
    }

    #[test]
    fn decodes_percent_encoded_names() {
        assert_eq!(decode_percent("photo.jpg").unwrap(), "photo.jpg");
        assert_eq!(
            decode_percent("photo%20one%2Ejpg").unwrap(),
            "photo one.jpg"
        );
        assert_eq!(decode_percent("%C3%89t%C3%A9.png").unwrap(), "Été.png");
        assert_eq!(decode_percent("100%25.jpg").unwrap(), "100%.jpg");
        assert!(decode_percent("bad%").is_err());
        assert!(decode_percent("bad%2").is_err());
        assert!(decode_percent("bad%ZZ").is_err());
        assert!(decode_percent("%FF").is_err());
    }

    #[test]
    fn sanitizes_and_type_matches_suggested_names() {
        assert_eq!(
            sanitize_suggested_name("photo.jpg", OutputKind::Jpeg),
            "photo.jpg"
        );
        assert_eq!(
            sanitize_suggested_name("photo.PNG", OutputKind::Png),
            "photo.png"
        );
        // The blob's type wins over a misleading suggested extension.
        assert_eq!(
            sanitize_suggested_name("photo.png", OutputKind::Jpeg),
            "photo.jpg"
        );
        assert_eq!(
            sanitize_suggested_name("photo.jpeg", OutputKind::Jpeg),
            "photo.jpg"
        );
        assert_eq!(
            sanitize_suggested_name("../../etc/passwd.jpg", OutputKind::Jpeg),
            "passwd.jpg"
        );
        assert_eq!(
            sanitize_suggested_name("..\\..\\evil.png", OutputKind::Png),
            "evil.png"
        );
        assert_eq!(
            sanitize_suggested_name("a:b*c?.png", OutputKind::Png),
            "a_b_c_.png"
        );
        assert_eq!(
            sanitize_suggested_name("line\nbreak.jpg", OutputKind::Jpeg),
            "line_break.jpg"
        );
        assert_eq!(
            sanitize_suggested_name("  .hidden  ", OutputKind::Jpeg),
            "hidden.jpg"
        );
        assert_eq!(
            sanitize_suggested_name("Été 2026.png", OutputKind::Png),
            "Été 2026.png"
        );
        assert_eq!(
            sanitize_suggested_name("", OutputKind::Png),
            "photograph.png"
        );
        assert_eq!(
            sanitize_suggested_name("...", OutputKind::Jpeg),
            "photograph.jpg"
        );
        assert_eq!(
            sanitize_suggested_name("///", OutputKind::Zip),
            "photograph.zip"
        );
        assert_eq!(
            sanitize_suggested_name("photo.", OutputKind::Jpeg),
            "photo.jpg"
        );

        let long = format!("{}.jpg", "a".repeat(300));
        let sanitized = sanitize_suggested_name(&long, OutputKind::Jpeg);
        let stem = sanitized.strip_suffix(".jpg").unwrap();
        assert_eq!(stem.chars().count(), MAX_STEM_CHARS);
        assert!(sanitized.len() <= MAX_STEM_BYTES + 4);

        let emoji = format!("{}.png", "😀".repeat(100));
        let sanitized = sanitize_suggested_name(&emoji, OutputKind::Png);
        let stem = sanitized.strip_suffix(".png").unwrap();
        assert!(stem.len() <= MAX_STEM_BYTES);
        assert!(stem.chars().all(|c| c == '😀'));
    }

    #[test]
    fn enforces_type_matched_destination_extension() {
        assert_eq!(
            ensure_type_extension(PathBuf::from("/tmp/photo.jpg"), OutputKind::Jpeg).unwrap(),
            PathBuf::from("/tmp/photo.jpg")
        );
        assert_eq!(
            ensure_type_extension(PathBuf::from("/tmp/photo.JPEG"), OutputKind::Jpeg).unwrap(),
            PathBuf::from("/tmp/photo.JPEG")
        );
        assert_eq!(
            ensure_type_extension(PathBuf::from("/tmp/photo"), OutputKind::Png).unwrap(),
            PathBuf::from("/tmp/photo.png")
        );
        assert_eq!(
            ensure_type_extension(PathBuf::from("/tmp/photo.tiff"), OutputKind::Tiff).unwrap(),
            PathBuf::from("/tmp/photo.tiff")
        );
        let err = ensure_type_extension(PathBuf::from("/tmp/photo.png"), OutputKind::Jpeg)
            .expect_err("mismatched extension must be rejected");
        assert!(err.contains(".jpg"), "unexpected error: {err}");
    }

    #[test]
    fn writes_new_file_with_exact_bytes() {
        let temp = TempDir::new("write");
        let path = temp.path().join("new.jpg");
        write_new_file(&path, b"fresh bytes").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"fresh bytes");
    }

    #[test]
    fn create_only_refuses_to_replace_existing_file() {
        let temp = TempDir::new("existing");
        let path = temp.path().join("original.jpg");
        fs::write(&path, b"original contents").unwrap();

        let err = write_new_file(&path, b"replacement").expect_err("must not replace");
        assert!(err.contains("already exists"), "unexpected error: {err}");
        assert_eq!(fs::read(&path).unwrap(), b"original contents");

        // A second write to a newly created file is refused too.
        let fresh = temp.path().join("fresh.jpg");
        write_new_file(&fresh, b"first").unwrap();
        assert!(write_new_file(&fresh, b"second").is_err());
        assert_eq!(fs::read(&fresh).unwrap(), b"first");
    }

    #[cfg(unix)]
    #[test]
    fn create_only_refuses_symlinks_without_touching_targets() {
        use std::os::unix::fs::symlink;

        let temp = TempDir::new("symlink");
        let original = temp.path().join("original.jpg");
        fs::write(&original, b"original contents").unwrap();

        let link = temp.path().join("link.jpg");
        symlink(&original, &link).unwrap();
        let err = write_new_file(&link, b"replacement").expect_err("must not follow symlink");
        assert!(err.contains("already exists"), "unexpected error: {err}");
        assert_eq!(fs::read(&original).unwrap(), b"original contents");
        assert!(fs::symlink_metadata(&link)
            .unwrap()
            .file_type()
            .is_symlink());

        let missing_target = temp.path().join("missing.jpg");
        let dangling = temp.path().join("dangling.jpg");
        symlink(&missing_target, &dangling).unwrap();
        let err =
            write_new_file(&dangling, b"replacement").expect_err("must not write through symlink");
        assert!(err.contains("already exists"), "unexpected error: {err}");
        assert!(!missing_target.exists());
        assert!(fs::symlink_metadata(&dangling)
            .unwrap()
            .file_type()
            .is_symlink());
    }
}
