use tauri::menu::{AboutMetadata, Menu, MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use tauri::{AppHandle, Wry};

/// Build the native macOS menu bar.
///
/// The caller is responsible for installing the returned menu with
/// `app.set_menu(menu)` and routing custom item ids (`open`, `export`,
/// `reveal`, `copy-image`, `undo`, `redo`, `fit`, `actual`, `darkroom`)
/// through `on_menu_event`. Undo/Redo use custom ids so the host can keep
/// focused text fields on native editing while photo edits use history.
pub fn build(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let about = AboutMetadata {
        name: Some("Photograph".into()),
        version: Some(env!("CARGO_PKG_VERSION").into()),
        ..Default::default()
    };

    let app_menu = SubmenuBuilder::new(app, "Photograph")
        .about_with_text("About Photograph", Some(about))
        .item(&MenuItemBuilder::with_id("updates", "Check for Updates...").build(app)?)
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .quit()
        .build()?;

    let open = MenuItemBuilder::with_id("open", "Open Photos…")
        .accelerator("CmdOrCtrl+O")
        .build(app)?;
    let export = MenuItemBuilder::with_id("export", "Export…")
        .accelerator("CmdOrCtrl+E")
        .build(app)?;
    let reveal = MenuItemBuilder::with_id("reveal", "Reveal in Finder")
        .accelerator("CmdOrCtrl+Shift+R")
        .build(app)?;

    let file_menu = SubmenuBuilder::new(app, "File")
        .item(&open)
        .item(&export)
        .separator()
        .item(&reveal)
        .separator()
        .close_window()
        .build()?;

    let undo = MenuItemBuilder::with_id("undo", "Undo")
        .accelerator("CmdOrCtrl+Z")
        .build(app)?;
    let redo = MenuItemBuilder::with_id("redo", "Redo")
        .accelerator("CmdOrCtrl+Shift+Z")
        .build(app)?;
    let copy_image = MenuItemBuilder::with_id("copy-image", "Copy Image")
        .accelerator("CmdOrCtrl+Shift+C")
        .build(app)?;

    let edit_menu = SubmenuBuilder::new(app, "Edit")
        .item(&undo)
        .item(&redo)
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .separator()
        .item(&copy_image)
        .build()?;

    let fit = MenuItemBuilder::with_id("fit", "Fit")
        .accelerator("CmdOrCtrl+0")
        .build(app)?;
    let actual = MenuItemBuilder::with_id("actual", "100%")
        .accelerator("CmdOrCtrl+1")
        .build(app)?;
    let darkroom = MenuItemBuilder::with_id("darkroom", "Toggle Darkroom")
        .accelerator("CmdOrCtrl+Shift+D")
        .build(app)?;

    let view_menu = SubmenuBuilder::new(app, "View")
        .item(&fit)
        .item(&actual)
        .separator()
        .item(&darkroom)
        .separator()
        .fullscreen()
        .build()?;

    let window_menu = SubmenuBuilder::new(app, "Window")
        .minimize()
        .maximize()
        .separator()
        .bring_all_to_front()
        .build()?;

    MenuBuilder::new(app)
        .item(&app_menu)
        .item(&file_menu)
        .item(&edit_menu)
        .item(&view_menu)
        .item(&window_menu)
        .build()
}
