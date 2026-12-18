mod assistant;
mod delivery;
mod finder;
mod library;
mod menus;
mod updates;

use std::time::Instant;
use tauri::{DragDropEvent, Emitter, WindowEvent};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_fs::FsExt;

#[tauri::command]
fn copy_image(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else {
        return Err("Expected a PNG image.".into());
    };
    if data.len() < 24 || data.len() > 64 * 1024 * 1024 || !data.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err("Invalid clipboard image.".into());
    }
    for size in data[16..24].as_chunks::<4>().0 {
        if u32::from_be_bytes(*size) > 4096 {
            return Err("Copy a smaller image.".into());
        }
    }
    let image = tauri::image::Image::from_bytes(data).map_err(|_| "Cannot decode image.")?;
    app.clipboard()
        .write_image(&image)
        .map_err(|_| "Cannot copy image.".into())
}

#[tauri::command]
fn first_paint(app: tauri::AppHandle, start: tauri::State<'_, Instant>, stage: String) {
    if matches!(stage.as_str(), "home" | "photo")
        && std::env::var("PHOTOGRAPH_LAUNCH_PROBE").as_deref() == Ok(stage.as_str())
    {
        println!(
            "Photograph startup to {stage} paint: {} ms",
            start.elapsed().as_millis()
        );
        app.exit(0);
    }
}

fn main() {
    let start = Instant::now();
    tauri::Builder::default()
        .manage(start)
        .manage(finder::Pending::default())
        .manage(assistant::AssistantState::default())
        .menu(menus::build)
        .on_menu_event(|app, event| {
            let id = event.id().as_ref();
            if id == "updates" {
                updates::check(app.clone());
            } else {
                let _ = app.emit("photo-command", id);
            }
        })
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|app| updates::configure(app.handle()))
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            first_paint,
            copy_image,
            menus::text_editing,
            finder::take_opened,
            finder::reveal_photo,
            assistant::assist,
            assistant::cancel_assist,
            assistant::cli_status,
            assistant::key_status,
            assistant::store_key,
            assistant::remove_key,
            delivery::save_copy,
            library::pick_folder,
            library::read_sidecar,
            library::save_sidecar
        ])
        .on_window_event(|window, event| {
            // The plugin's default drop handler also grants recursive directory access.
            if let WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) = event {
                let scope = window.fs_scope();
                for path in paths
                    .iter()
                    .filter_map(|path| library::canonical_supported_photo(path))
                {
                    let _ = scope.allow_file(&path);
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("could not start Photograph")
        .run(|app, event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = event {
                finder::opened(app, urls);
            }
        });
}
