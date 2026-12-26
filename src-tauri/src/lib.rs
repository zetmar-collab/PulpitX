mod ai;
mod background;
mod backup;
mod spell;
mod timeline;

use tauri::{Manager, Webview, WindowEvent};
use tauri_plugin_notification::NotificationExt;

/// Komendy aplikacji przyjmujemy tylko z okna edytora, nigdy z widoku x.com.
pub(crate) fn ensure_main(webview: &Webview) -> Result<(), String> {
    if webview.label() == "main" {
        Ok(())
    } else {
        Err("Brak dostępu.".into())
    }
}

/// Powiadomienie systemowe (przypomnienia o publikacji).
#[tauri::command]
fn notify(app: tauri::AppHandle, webview: Webview, title: String, body: String) -> Result<(), String> {
    ensure_main(&webview)?;
    let title: String = title.chars().take(120).collect();
    let body: String = body.chars().take(300).collect();
    app.notification()
        .builder()
        .title(title)
        .body(body)
        .show()
        .map_err(|e| format!("Nie udało się pokazać powiadomienia: {e}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Musi być pierwsza: druga kopia programu nadpisywałaby szkice, więc tylko pokazujemy okno.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| background::show_main(app)))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![background::HIDDEN_ARG]),
        ))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .manage(timeline::Layout::default())
        .manage(spell::Engines::default())
        .manage(background::Background::default())
        .invoke_handler(tauri::generate_handler![
            timeline::open_timeline,
            timeline::go_home,
            timeline::set_sidebar,
            timeline::insert_into_x,
            timeline::open_in_browser,
            spell::spell_warm,
            spell::spell_check,
            spell::spell_suggest,
            backup::export_backup,
            backup::auto_backup,
            backup::list_auto_backups,
            backup::read_auto_backup,
            backup::open_auto_backups,
            background::set_close_to_tray,
            background::get_autostart,
            background::set_autostart,
            ai::ai_has_key,
            ai::ai_save_key,
            ai::ai_delete_key,
            ai::ai_ollama_models,
            ai::ai_run,
            notify,
        ])
        .setup(|app| {
            #[cfg(target_os = "linux")]
            timeline::create_main_window(app.handle())?;
            if let Err(error) = background::create_tray(app.handle()) {
                eprintln!("Brak ikony w zasobniku: {error}");
            }
            if let Some(window) = app.get_window("main") {
                // Start z systemem: tylko ikona w zasobniku, bez okna na wierzchu.
                if std::env::args().any(|arg| arg == background::HIDDEN_ARG)
                    && app.state::<background::Background>().has_tray()
                {
                    let _ = window.hide();
                }
                let handle = app.handle().clone();
                window.on_window_event(move |event| match event {
                    WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. } => timeline::relayout(&handle),
                    WindowEvent::CloseRequested { api, .. }
                        if handle.state::<background::Background>().hides_on_close() =>
                    {
                        api.prevent_close();
                        if let Some(window) = handle.get_window("main") {
                            let _ = window.hide();
                        }
                    }
                    _ => {}
                });
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
