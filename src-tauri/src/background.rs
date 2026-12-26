//! Praca w tle: ikona w zasobniku, zamykanie do zasobnika i start z systemem.

use std::sync::atomic::{AtomicBool, Ordering};

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, State, Webview};
use tauri_plugin_autostart::ManagerExt;

use crate::ensure_main;

/// Argument, z którym system uruchamia program przy logowaniu.
pub const HIDDEN_ARG: &str = "--hidden";

#[derive(Default)]
pub struct Background {
    /// Ustawienie użytkownika: zamknięcie okna chowa program do zasobnika.
    close_to_tray: AtomicBool,
    /// Bez działającej ikony nie wolno chować okna, bo nie byłoby jak do niego wrócić.
    has_tray: AtomicBool,
}

impl Background {
    pub fn hides_on_close(&self) -> bool {
        self.close_to_tray.load(Ordering::Relaxed) && self.has_tray()
    }

    pub fn has_tray(&self) -> bool {
        self.has_tray.load(Ordering::Relaxed)
    }
}

pub fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub fn create_tray(app: &AppHandle) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "Pokaż Pulpit X", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Zakończ", true, None::<&str>)?;
    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("Pulpit X")
        .menu(&Menu::with_items(app, &[&show, &quit])?)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    app.state::<Background>().has_tray.store(true, Ordering::Relaxed);
    Ok(())
}

#[tauri::command]
pub fn set_close_to_tray(webview: Webview, background: State<'_, Background>, enabled: bool) -> Result<(), String> {
    ensure_main(&webview)?;
    if enabled && !background.has_tray() {
        return Err("Ten system nie pokazuje ikony w zasobniku, więc okno nie może się tam chować.".into());
    }
    background.close_to_tray.store(enabled, Ordering::Relaxed);
    Ok(())
}

#[tauri::command(async)]
pub fn get_autostart(app: AppHandle, webview: Webview) -> Result<bool, String> {
    ensure_main(&webview)?;
    app.autolaunch()
        .is_enabled()
        .map_err(|e| format!("Nie udało się sprawdzić autostartu: {e}"))
}

#[tauri::command(async)]
pub fn set_autostart(app: AppHandle, webview: Webview, enabled: bool) -> Result<(), String> {
    ensure_main(&webview)?;
    let auto = app.autolaunch();
    if enabled { auto.enable() } else { auto.disable() }
        .map_err(|e| format!("Nie udało się zmienić autostartu: {e}"))
}
