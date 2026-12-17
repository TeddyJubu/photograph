use std::sync::atomic::{AtomicBool, Ordering};
use tauri::AppHandle;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use tauri_plugin_updater::UpdaterExt;

const PUBLIC_KEY: Option<&str> = option_env!("PHOTOGRAPH_UPDATE_PUBLIC_KEY");
const FEED: &str = "https://github.com/TeddyJubu/photograph/releases/latest/download/latest.json";
static CHECKING: AtomicBool = AtomicBool::new(false);

pub fn configure(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    if let Some(key) = PUBLIC_KEY.filter(|key| !key.trim().is_empty()) {
        app.plugin(
            tauri_plugin_updater::Builder::new()
                .pubkey(key.trim())
                .build(),
        )?;
    }
    Ok(())
}

pub fn check(app: AppHandle) {
    if CHECKING.swap(true, Ordering::AcqRel) {
        return;
    }
    tauri::async_runtime::spawn(async move {
        let message = run(&app)
            .await
            .unwrap_or("Could not check or verify this update. Try again later.");
        if !message.is_empty() {
            app.dialog()
                .message(message)
                .title("Photograph")
                .show(|_| {});
        }
        CHECKING.store(false, Ordering::Release);
    });
}

async fn run(app: &AppHandle) -> tauri_plugin_updater::Result<&'static str> {
    if PUBLIC_KEY.is_none_or(|k| k.trim().is_empty()) {
        return Ok("This local build has no update verification key. No network request was made.");
    }
    let updater = app
        .updater_builder()
        .endpoints(vec![FEED.parse().unwrap()])?
        .build()?;
    let Some(update) = updater.check().await? else {
        return Ok("Photograph is up to date.");
    };
    if !app
        .dialog()
        .message(format!(
            "Download and install Photograph {}?",
            update.version
        ))
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Install".into(),
            "Cancel".into(),
        ))
        .blocking_show()
    {
        return Ok("");
    }
    update.download_and_install(|_, _| {}, || {}).await?;
    Ok("Update installed. Quit and reopen Photograph when you are ready.")
}
