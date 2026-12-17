mod assistant;
mod delivery;
mod library;

use tauri::{DragDropEvent, WindowEvent};
use tauri_plugin_fs::FsExt;

fn main() {
    tauri::Builder::default()
        .manage(assistant::AssistantState::default())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            assistant::assist,
            assistant::cancel_assist,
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
                for path in paths.iter().filter(|path| path.is_file()) {
                    let _ = scope.allow_file(path);
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("could not start Photograph");
}
