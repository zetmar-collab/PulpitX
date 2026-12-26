//! Kopia zapasowa szkiców, słownika i ustawień do pliku JSON w folderze Pobrane.

use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager, Webview};
use tauri_plugin_opener::OpenerExt;

use crate::ensure_main;

const MAX_BYTES: usize = 10 * 1024 * 1024;
const AUTO_PREFIX: &str = "pulpitx-auto-";
const AUTO_KEEP: usize = 7;

/// Zostawia w znaczniku czasu tylko cyfry, '-' i '_', żeby nazwa pliku była bezpieczna.
pub fn safe_stamp(stamp: &str) -> String {
    let clean: String = stamp
        .chars()
        .filter(|c| c.is_ascii_digit() || *c == '-' || *c == '_')
        .take(32)
        .collect();
    if clean.is_empty() { "kopia".into() } else { clean }
}

/// Wolna nazwa pliku: pulpitx-kopia-<stamp>.json, a gdy zajęta: ...-2.json itd.
pub fn free_path(dir: &Path, stamp: &str) -> PathBuf {
    let base = format!("pulpitx-kopia-{}", safe_stamp(stamp));
    let mut path = dir.join(format!("{base}.json"));
    let mut n = 2;
    while path.exists() {
        path = dir.join(format!("{base}-{n}.json"));
        n += 1;
    }
    path
}

fn validate(json: &str) -> Result<(), String> {
    if json.len() > MAX_BYTES {
        return Err("Kopia jest za duża.".into());
    }
    serde_json::from_str::<serde_json::Value>(json)
        .map(|_| ())
        .map_err(|_| "Nieprawidłowe dane kopii.".to_string())
}

#[tauri::command(async)]
pub fn export_backup(app: AppHandle, webview: Webview, json: String, stamp: String) -> Result<String, String> {
    ensure_main(&webview)?;
    validate(&json)?;
    let dir = app
        .path()
        .download_dir()
        .or_else(|_| app.path().document_dir())
        .map_err(|_| "Nie znaleziono folderu Pobrane.".to_string())?;
    let path = free_path(&dir, &stamp);
    std::fs::write(&path, json).map_err(|e| format!("Nie udało się zapisać kopii: {e}"))?;
    Ok(path.display().to_string())
}

// --- kopie automatyczne: jeden plik na dzień, ostatnie 7 dni ---

/// Dzień w postaci RRRR-MM-DD.
fn is_day(day: &str) -> bool {
    day.len() == 10
        && day.char_indices().all(|(i, c)| if i == 4 || i == 7 { c == '-' } else { c.is_ascii_digit() })
}

/// Dzień z nazwy pliku kopii albo None, gdy to inny plik.
fn auto_day(name: &str) -> Option<&str> {
    let day = name.strip_prefix(AUTO_PREFIX)?.strip_suffix(".json")?;
    is_day(day).then_some(day)
}

/// Dni, z których są kopie, od najnowszego.
fn auto_days(dir: &Path) -> Vec<String> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut days: Vec<String> = entries
        .flatten()
        .filter_map(|entry| auto_day(entry.file_name().to_str()?).map(str::to_string))
        .collect();
    days.sort_by(|a, b| b.cmp(a));
    days
}

fn auto_path(dir: &Path, day: &str) -> Result<PathBuf, String> {
    if !is_day(day) {
        return Err("Nieprawidłowa data kopii.".into());
    }
    Ok(dir.join(format!("{AUTO_PREFIX}{day}.json")))
}

/// Zapisuje kopię dnia (przez plik tymczasowy, żeby przerwany zapis nie zepsuł poprzedniej)
/// i usuwa kopie automatyczne starsze niż ostatnie 7.
fn write_auto(dir: &Path, day: &str, json: &str) -> Result<(), String> {
    let path = auto_path(dir, day)?;
    let fail = |e: std::io::Error| format!("Nie udało się zapisać kopii automatycznej: {e}");
    std::fs::create_dir_all(dir).map_err(fail)?;
    let temp = path.with_extension("tmp");
    std::fs::write(&temp, json).map_err(fail)?;
    std::fs::rename(&temp, &path).map_err(fail)?;
    for old in auto_days(dir).iter().skip(AUTO_KEEP) {
        let _ = std::fs::remove_file(auto_path(dir, old)?);
    }
    Ok(())
}

fn auto_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join("kopie"))
        .map_err(|_| "Nie znaleziono folderu danych programu.".to_string())
}

#[tauri::command(async)]
pub fn auto_backup(app: AppHandle, webview: Webview, json: String, day: String) -> Result<(), String> {
    ensure_main(&webview)?;
    validate(&json)?;
    write_auto(&auto_dir(&app)?, &day, &json)
}

#[tauri::command(async)]
pub fn list_auto_backups(app: AppHandle, webview: Webview) -> Result<Vec<String>, String> {
    ensure_main(&webview)?;
    Ok(auto_days(&auto_dir(&app)?))
}

#[tauri::command(async)]
pub fn read_auto_backup(app: AppHandle, webview: Webview, day: String) -> Result<String, String> {
    ensure_main(&webview)?;
    std::fs::read_to_string(auto_path(&auto_dir(&app)?, &day)?)
        .map_err(|e| format!("Nie udało się odczytać kopii: {e}"))
}

#[tauri::command(async)]
pub fn open_auto_backups(app: AppHandle, webview: Webview) -> Result<(), String> {
    ensure_main(&webview)?;
    let dir = auto_dir(&app)?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("Nie udało się otworzyć folderu: {e}"))?;
    app.opener()
        .open_path(dir.to_string_lossy(), None::<&str>)
        .map_err(|e| format!("Nie udało się otworzyć folderu: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stamp_cannot_escape_folder() {
        assert_eq!(safe_stamp("../../Windows/x"), "kopia");
        assert_eq!(safe_stamp("..\\2026/../01"), "202601");
        assert_eq!(safe_stamp("2026-11-26_1430"), "2026-11-26_1430");
        assert_eq!(safe_stamp(""), "kopia");
    }

    #[test]
    fn free_path_does_not_overwrite() {
        let dir = std::env::temp_dir().join(format!("pulpitx-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let first = free_path(&dir, "1");
        std::fs::write(&first, "{}").unwrap();
        let second = free_path(&dir, "1");
        assert_ne!(first, second);
        assert!(second.ends_with("pulpitx-kopia-1-2.json"));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn auto_backup_keeps_last_seven_and_leaves_other_files() {
        let dir = std::env::temp_dir().join(format!("pulpitx-auto-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("moje.json"), "{}").unwrap();
        for day in 1..=9 {
            write_auto(&dir, &format!("2026-12-0{day}"), "{}").unwrap();
        }
        write_auto(&dir, "2026-12-09", r#"{"a":1}"#).unwrap();
        let days = auto_days(&dir);
        assert_eq!(days.len(), AUTO_KEEP);
        assert_eq!(days.first().unwrap(), "2026-12-09");
        assert_eq!(days.last().unwrap(), "2026-12-03");
        assert_eq!(std::fs::read_to_string(auto_path(&dir, "2026-12-09").unwrap()).unwrap(), r#"{"a":1}"#);
        assert!(dir.join("moje.json").exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn auto_backup_day_cannot_escape_folder() {
        for day in ["../../x", "2026-12-1", "2026-12-0a", "", "2026/12/01", "żółwżółw"] {
            assert!(auto_path(Path::new("x"), day).is_err(), "{day}");
        }
    }
}
