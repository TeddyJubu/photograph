use tauri::menu::{AboutMetadata, Menu, MenuBuilder, MenuItemBuilder, Submenu, SubmenuBuilder};
use tauri::{AppHandle, Manager, Wry};

struct EditMenus {
    photo: Submenu<Wry>,
    text: Submenu<Wry>,
}

// AppKit needs the standard responder-chain items for the focused text field.
#[tauri::command]
pub fn text_editing(app: AppHandle, focused: bool) -> Result<(), String> {
    let menu = app.menu().ok_or("Menu unavailable")?;
    let edit = app.state::<EditMenus>();
    let (old, new) = if focused {
        (&edit.photo, &edit.text)
    } else {
        (&edit.text, &edit.photo)
    };
    if menu.get(old.id()).is_some() {
        menu.insert(new, 2).map_err(|e| e.to_string())?;
        menu.remove(old).map_err(|e| e.to_string())?;
    }
    Ok(())
}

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
        .item(&MenuItemBuilder::with_id("load-sidecar", "Load Sidecar").build(app)?)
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

    let edit_menu = |text: bool| {
        let builder = SubmenuBuilder::new(app, "Edit");
        let builder = if text {
            builder.undo().redo()
        } else {
            builder.item(&undo).item(&redo)
        };
        builder
            .separator()
            .cut()
            .copy()
            .paste()
            .select_all()
            .separator()
            .item(&copy_image)
            .build()
    };
    let photo = edit_menu(false)?;
    app.manage(EditMenus {
        photo: photo.clone(),
        text: edit_menu(true)?,
    });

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
        .item(&photo)
        .item(&view_menu)
        .item(&window_menu)
        .build()
}
