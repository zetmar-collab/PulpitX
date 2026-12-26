//! Widok x.com osadzony obok edytora.
//!
//! Webview tworzy i układa Rust, nie frontend. Dzięki temu:
//! - nasłuch zmiany rozmiaru jest jeden na całe okno (brak wycieku),
//! - „Strona główna X” nawiguje w istniejącym widoku zamiast go odtwarzać (brak wyścigu),
//! - nawigacja poza x.com trafia do przeglądarki systemowej,
//! - frontend nie potrzebuje uprawnień do tworzenia webview.

use std::sync::{mpsc, Mutex};
use std::time::{Duration, Instant};

use tauri::webview::{NewWindowResponse, WebviewBuilder};
use serde::Deserialize;
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, State, Url, Webview, WebviewUrl};
use tauri_plugin_opener::OpenerExt;

use crate::ensure_main;

pub const X_LABEL: &str = "x-home";
const MAIN_WINDOW: &str = "main";
const HOME_URL: &str = "https://x.com/home";

pub const DEFAULT_SIDEBAR: f64 = 440.0;
pub const MIN_SIDEBAR: f64 = 360.0;
pub const MIN_STAGE: f64 = 420.0;

pub struct Layout {
    sidebar: Mutex<f64>,
    /// Serializuje tworzenie widoku, żeby nie powstały dwa webview o tej samej etykiecie.
    create: Mutex<()>,
}

impl Default for Layout {
    fn default() -> Self {
        Self {
            sidebar: Mutex::new(DEFAULT_SIDEBAR),
            create: Mutex::new(()),
        }
    }
}

impl Layout {
    fn sidebar(&self) -> f64 {
        *self.sidebar.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn set_sidebar(&self, width: f64) {
        *self.sidebar.lock().unwrap_or_else(|e| e.into_inner()) = width;
    }
}

/// Szerokość panelu edytora mieszcząca się w oknie.
pub fn clamp_sidebar(requested: f64, window_width: f64) -> f64 {
    let max = (window_width - MIN_STAGE).max(MIN_SIDEBAR);
    let wanted = if requested.is_finite() { requested } else { DEFAULT_SIDEBAR };
    wanted.clamp(MIN_SIDEBAR, max)
}

/// Pozycja i rozmiar widoku X (logiczne piksele): x, y, szerokość, wysokość.
pub fn stage_bounds(sidebar: f64, width: f64, height: f64) -> (f64, f64, f64, f64) {
    let x = clamp_sidebar(sidebar, width);
    (x, 0.0, (width - x).max(1.0), height.max(1.0))
}

fn host_matches(host: &str, domain: &str) -> bool {
    host == domain || host.ends_with(&format!(".{domain}"))
}

pub fn is_x_host(host: &str) -> bool {
    ["x.com", "twitter.com"].iter().any(|d| host_matches(host, d))
}

/// Strony logowania, którymi X loguje przez konto Google lub Apple.
pub fn is_auth_host(host: &str) -> bool {
    ["accounts.google.com", "accounts.youtube.com", "appleid.apple.com"].contains(&host)
}

#[derive(Debug, PartialEq, Eq)]
pub enum Nav {
    /// Zostaje w widoku X.
    Stay,
    /// Otwiera się w przeglądarce systemowej.
    External,
    /// Zablokowane (np. file:).
    Block,
}

pub fn classify(url: &Url) -> Nav {
    match url.scheme() {
        "http" | "https" => match url.host_str() {
            Some(host) if is_x_host(host) || is_auth_host(host) => Nav::Stay,
            Some(_) => Nav::External,
            None => Nav::Block,
        },
        "about" | "blob" | "data" => Nav::Stay,
        "mailto" => Nav::External,
        _ => Nav::Block,
    }
}

/// Strony osadzane w ramkach na x.com (wideo, captcha). WebKitGTK zgłasza także nawigację ramek
/// i nie pozwala ich odróżnić od głównej strony, więc na Linuksie zostają w widoku.
pub fn is_embed(url: &Url) -> bool {
    let Some(host) = url.host_str() else {
        return false;
    };
    let path = url.path();
    let on = |domain: &str| host_matches(host, domain);
    (on("youtube.com") && path.starts_with("/embed/"))
        || on("youtube-nocookie.com")
        || on("player.vimeo.com")
        || on("arkoselabs.com")
        || on("hcaptcha.com")
        || on("challenges.cloudflare.com")
        || ((host == "www.google.com" || on("recaptcha.net")) && path.starts_with("/recaptcha/"))
}

#[derive(Debug, PartialEq, Eq)]
pub enum Popup {
    /// Okienko logowania Google/Apple: musi się otworzyć, inaczej logowanie nie zadziała.
    Allow,
    /// Strona x.com: otwiera się w widoku X.
    InView,
    External,
    Block,
}

/// Nowe okna. Do programu systemowego trafiają tylko adresy http(s) i mailto.
pub fn classify_popup(url: &Url) -> Popup {
    match (url.scheme(), url.host_str()) {
        ("http" | "https", Some(host)) if is_auth_host(host) => Popup::Allow,
        ("http" | "https", Some(host)) if is_x_host(host) => Popup::InView,
        ("http" | "https", Some(_)) | ("mailto", _) => Popup::External,
        _ => Popup::Block,
    }
}

fn open_external(app: &AppHandle, url: &Url) {
    let _ = app.opener().open_url(url.as_str(), None::<&str>);
}

fn current_bounds(app: &AppHandle, layout: &Layout) -> Option<(f64, f64, f64, f64)> {
    let window = app.get_window(MAIN_WINDOW)?;
    let scale = window.scale_factor().ok()?;
    let size = window.inner_size().ok()?;
    if size.width == 0 || size.height == 0 {
        // Okno zminimalizowane — nie ruszamy widoku.
        return None;
    }
    let logical = size.to_logical::<f64>(scale);
    Some(stage_bounds(layout.sidebar(), logical.width, logical.height))
}

/// Linux (GTK): webview z konfiguracji okna układa się w pionowym boksie i ignoruje pozycje
/// widoków dodanych przez `add_child`. Dlatego okno jest puste, a edytor i X to dwa widoki-dzieci.
#[cfg(target_os = "linux")]
pub fn create_main_window(app: &AppHandle) -> tauri::Result<()> {
    use tauri::window::{Color, WindowBuilder};

    let window = WindowBuilder::new(app, MAIN_WINDOW)
        .title("Pulpit X")
        .inner_size(1360.0, 860.0)
        .min_inner_size(1100.0, 700.0)
        .background_color(Color(0x1c, 0x17, 0x12, 0xff))
        .build()?;
    let scale = window.scale_factor()?;
    let size = window.inner_size()?.to_logical::<f64>(scale);
    window.add_child(
        WebviewBuilder::new(MAIN_WINDOW, WebviewUrl::App("index.html".into())),
        LogicalPosition::new(0.0, 0.0),
        LogicalSize::new(size.width, size.height),
    )?;
    Ok(())
}

/// Linux: edytor zajmuje lewy panel, a bez widoku X całe okno.
///
/// Tauri pakuje wszystkie widoki w jeden gtk::Box i ignoruje ich pozycje, a WebKit zgłasza
/// „naturalną" szerokość równą oknu, więc sam box nie podzieli miejsca. Gdy widok X istnieje,
/// oba widoki trafiają do gtk::Paned, którego pozycja dzielnika to szerokość panelu.
#[cfg(target_os = "linux")]
fn layout_editor(app: &AppHandle, layout: &Layout) {
    let Some(editor) = app.get_webview(MAIN_WINDOW) else {
        return;
    };
    let Some(window) = app.get_window(MAIN_WINDOW) else {
        return;
    };
    let (Ok(scale), Ok(size)) = (window.scale_factor(), window.inner_size()) else {
        return;
    };
    if size.width == 0 || size.height == 0 {
        return;
    }
    let logical = size.to_logical::<f64>(scale);
    // Szerokość lewego panelu; None = edytor wypełnia całe okno (widok X jeszcze nie istnieje).
    let sidebar = app
        .get_webview(X_LABEL)
        .is_some()
        .then(|| clamp_sidebar(layout.sidebar(), logical.width).round() as i32);
    let _ = editor.with_webview(move |platform| {
        use gtk::prelude::*;
        let widget = platform.inner();
        let Some(parent) = widget.parent() else {
            return;
        };
        if let Some(paned) = parent.downcast_ref::<gtk::Paned>() {
            if let Some(width) = sidebar {
                paned.set_position(width);
            }
            return;
        }
        let Ok(container) = parent.downcast::<gtk::Box>() else {
            return;
        };
        container.set_orientation(gtk::Orientation::Horizontal);
        let Some(width) = sidebar else {
            return;
        };
        let Some(other) = container.children().into_iter().find(|c| *c != widget) else {
            return;
        };
        container.remove(&widget);
        container.remove(&other);
        let paned = gtk::Paned::new(gtk::Orientation::Horizontal);
        widget.set_size_request(MIN_SIDEBAR as i32, -1);
        paned.pack1(&widget, false, false);
        paned.pack2(&other, true, true);
        container.pack_start(&paned, true, true, 0);
        paned.show_all();
        paned.set_position(width);
    });
}

/// Dopasowuje widok X do okna. Wołane przy zmianie rozmiaru, skali i szerokości panelu.
pub fn relayout(app: &AppHandle) {
    let layout = app.state::<Layout>();
    #[cfg(target_os = "linux")]
    layout_editor(app, &layout);
    let Some(webview) = app.get_webview(X_LABEL) else {
        return;
    };
    let Some((x, y, width, height)) = current_bounds(app, &layout) else {
        return;
    };
    let _ = webview.set_position(LogicalPosition::new(x, y));
    let _ = webview.set_size(LogicalSize::new(width, height));
}

fn build(app: &AppHandle, layout: &Layout) -> Result<Webview, String> {
    let window = app
        .get_window(MAIN_WINDOW)
        .ok_or_else(|| "Nie znaleziono okna aplikacji.".to_string())?;
    let (x, y, width, height) = current_bounds(app, layout).unwrap_or((
        layout.sidebar(),
        0.0,
        800.0,
        700.0,
    ));
    let url = Url::parse(HOME_URL).map_err(|e| e.to_string())?;

    let nav_app = app.clone();
    let popup_app = app.clone();
    let builder = WebviewBuilder::new(X_LABEL, WebviewUrl::External(url))
        .on_navigation(move |url| match classify(url) {
            Nav::Stay => true,
            Nav::External if cfg!(target_os = "linux") && is_embed(url) => true,
            Nav::External => {
                open_external(&nav_app, url);
                false
            }
            Nav::Block => false,
        })
        .on_new_window(move |url, _features| {
            match classify_popup(&url) {
                Popup::Allow => return NewWindowResponse::Allow,
                Popup::InView => {
                    // Poza tym wywołaniem zwrotnym, żeby nie wchodzić w ten sam webview drugi raz.
                    let app = popup_app.clone();
                    std::thread::spawn(move || {
                        if let Some(view) = app.get_webview(X_LABEL) {
                            let _ = view.navigate(url);
                        }
                    });
                }
                Popup::External => open_external(&popup_app, &url),
                Popup::Block => {}
            }
            NewWindowResponse::Deny
        })
        .disable_drag_drop_handler()
        .focused(false);

    window
        .add_child(builder, LogicalPosition::new(x, y), LogicalSize::new(width, height))
        .map_err(|e| format!("Nie udało się otworzyć X: {e}"))
}

/// Otwiera widok X (jeśli jeszcze go nie ma) i ustawia szerokość panelu.
#[tauri::command(async)]
pub fn open_timeline(
    app: AppHandle,
    webview: Webview,
    layout: State<'_, Layout>,
    sidebar: f64,
) -> Result<f64, String> {
    ensure_main(&webview)?;
    let _guard = layout.create.lock().unwrap_or_else(|e| e.into_inner());
    layout.set_sidebar(sidebar);
    if app.get_webview(X_LABEL).is_none() {
        build(&app, &layout)?;
    }
    relayout(&app);
    Ok(layout.sidebar())
}

/// Wraca na x.com/home w istniejącym widoku (albo go tworzy).
#[tauri::command(async)]
pub fn go_home(app: AppHandle, webview: Webview, layout: State<'_, Layout>) -> Result<(), String> {
    ensure_main(&webview)?;
    let _guard = layout.create.lock().unwrap_or_else(|e| e.into_inner());
    match app.get_webview(X_LABEL) {
        Some(view) => {
            let url = Url::parse(HOME_URL).map_err(|e| e.to_string())?;
            view.navigate(url).map_err(|e| format!("Nie udało się wrócić na stronę główną: {e}"))
        }
        None => build(&app, &layout).map(|_| ()),
    }?;
    relayout(&app);
    Ok(())
}

/// Zmienia szerokość panelu edytora. Zwraca szerokość po dopasowaniu do okna.
#[tauri::command]
pub fn set_sidebar(app: AppHandle, webview: Webview, layout: State<'_, Layout>, width: f64) -> Result<f64, String> {
    ensure_main(&webview)?;
    let window_width = app
        .get_window(MAIN_WINDOW)
        .and_then(|w| {
            let scale = w.scale_factor().ok()?;
            Some(w.inner_size().ok()?.to_logical::<f64>(scale).width)
        })
        .unwrap_or(width + MIN_STAGE);
    let clamped = clamp_sidebar(width, window_width);
    layout.set_sidebar(clamped);
    relayout(&app);
    Ok(clamped)
}

const INSERT_JS: &str = include_str!("insert.js");

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum InsertMode {
    /// Tylko do pustego pola.
    Post,
    /// Dopisuje do tekstu, który już jest w polu.
    Append,
    /// Dodaje kolejny post wątku.
    Thread,
}

impl InsertMode {
    fn as_str(self) -> &'static str {
        match self {
            Self::Post => "post",
            Self::Append => "append",
            Self::Thread => "thread",
        }
    }
}

/// Skrypt wklejający tekst w pole posta na x.com. Niczego nie publikuje.
pub fn insert_script(text: &str, mode: InsertMode) -> String {
    let literal = serde_json::to_string(text).unwrap_or_else(|_| "\"\"".into());
    format!("{}({literal}, \"{}\")", INSERT_JS.trim_end(), mode.as_str())
}

fn eval_status(view: &Webview, script: String) -> Result<String, String> {
    let (tx, rx) = mpsc::channel();
    view.eval_with_callback(script, move |result| {
        let _ = tx.send(result);
    })
    .map_err(|e| format!("Nie udało się wstawić tekstu: {e}"))?;
    let raw = rx
        .recv_timeout(Duration::from_secs(4))
        .map_err(|_| "X nie odpowiedział.".to_string())?;
    Ok(serde_json::from_str::<String>(&raw).unwrap_or(raw))
}

/// Grafika do posta: typ MIME i treść w base64.
#[derive(Debug, serde::Deserialize)]
pub struct Media {
    mime: String,
    data: String,
}

const MAX_MEDIA: usize = 4;
/// 15 MB (limit GIF na X) w base64, z zapasem.
const MAX_MEDIA_CHARS: usize = 21 * 1024 * 1024;
const CHUNK: usize = 512 * 1024;

fn check_media(media: &[Media]) -> Result<(), String> {
    if media.len() > MAX_MEDIA {
        return Err("X przyjmuje najwyżej 4 grafiki w poście.".into());
    }
    let valid = media.iter().all(|m| {
        matches!(m.mime.as_str(), "image/jpeg" | "image/png" | "image/webp" | "image/gif")
            && m.data.len() <= MAX_MEDIA_CHARS
            && m.data.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'='))
    });
    if valid { Ok(()) } else { Err("Nieprawidłowy plik grafiki.".into()) }
}

/// Skrypty przekazujące grafiki stronie w kawałkach, bo jeden wielomegabajtowy skrypt może nie przejść.
/// `check_media` pilnuje, że w treści są tylko znaki base64.
fn media_scripts(media: &[Media]) -> Vec<String> {
    let mut out = vec!["window.__pulpitxMedia=[];'ok'".to_string()];
    for (i, m) in media.iter().enumerate() {
        out.push(format!("window.__pulpitxMedia.push({{mime:\"{}\",data:\"\"}});'ok'", m.mime));
        for start in (0..m.data.len()).step_by(CHUNK) {
            let part = &m.data[start..m.data.len().min(start + CHUNK)];
            out.push(format!("window.__pulpitxMedia[{i}].data+=\"{part}\";'ok'"));
        }
    }
    out
}

/// Wkleja tekst i grafiki w pole posta w widoku X. Zwraca: inserted | noimage | busy | loading | missing.
#[tauri::command(async)]
pub fn insert_into_x(
    app: AppHandle,
    webview: Webview,
    text: String,
    mode: InsertMode,
    media: Vec<Media>,
) -> Result<String, String> {
    ensure_main(&webview)?;
    check_media(&media)?;
    if text.trim().is_empty() && media.is_empty() {
        return Err("Najpierw napisz post.".into());
    }
    let view = app
        .get_webview(X_LABEL)
        .ok_or_else(|| "Widok X nie jest otwarty.".to_string())?;
    // Widok może akurat pokazywać logowanie Google lub Apple; tam tekst nie może trafić.
    let on_x = view.url().is_ok_and(|url| url.host_str().is_some_and(is_x_host));
    if !on_x {
        return Err("Po prawej nie ma teraz strony X. Dokończ logowanie albo kliknij „Strona główna X”.".into());
    }
    for script in media_scripts(&media) {
        if eval_status(&view, script)? != "ok" {
            return Err("Nie udało się przekazać grafiki do X.".into());
        }
    }
    let mut status = eval_status(&view, insert_script(&text, mode))?;
    let deadline = Instant::now() + Duration::from_secs(6);
    while status == "opening" && Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(150));
        status = eval_status(&view, "window.__pulpitxInsert".into())?;
    }
    match status.as_str() {
        "inserted" | "noimage" => {
            let _ = view.set_focus();
            Ok(status)
        }
        "busy" | "loading" => Ok(status),
        _ => Ok("missing".into()),
    }
}

/// Otwiera x.com/home w przeglądarce systemowej.
#[tauri::command]
pub fn open_in_browser(app: AppHandle, webview: Webview) -> Result<(), String> {
    ensure_main(&webview)?;
    app.opener()
        .open_url(HOME_URL, None::<&str>)
        .map_err(|e| format!("Nie udało się otworzyć przeglądarki: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn nav(url: &str) -> Nav {
        classify(&Url::parse(url).unwrap())
    }

    #[test]
    fn media_is_checked_and_sent_in_chunks() {
        let item = |mime: &str, data: String| Media { mime: mime.into(), data };
        assert!(check_media(&[item("image/png", "aGVq+/==".into())]).is_ok());
        assert!(check_media(&[item("image/svg+xml", "aGVq".into())]).is_err());
        assert!(check_media(&[item("image/png", "\";alert(1);\"".into())]).is_err());
        assert!(check_media(&(0..5).map(|_| item("image/png", "aa".into())).collect::<Vec<_>>()).is_err());
        assert_eq!(media_scripts(&[]).len(), 1);
        assert_eq!(media_scripts(&[item("image/png", "a".repeat(CHUNK + 1))]).len(), 4);
    }

    #[test]
    fn x_pages_stay_in_view() {
        assert_eq!(nav("https://x.com/home"), Nav::Stay);
        assert_eq!(nav("https://mobile.x.com/i/flow/login"), Nav::Stay);
        assert_eq!(nav("https://twitter.com/settings"), Nav::Stay);
        assert_eq!(nav("https://accounts.google.com/o/oauth2"), Nav::Stay);
        assert_eq!(nav("about:blank"), Nav::Stay);
    }

    #[test]
    fn other_sites_go_to_browser() {
        assert_eq!(nav("https://t.co/abc"), Nav::External);
        assert_eq!(nav("https://example.com"), Nav::External);
        assert_eq!(nav("https://notx.com"), Nav::External);
        assert_eq!(nav("https://x.com.evil.example"), Nav::External);
        assert_eq!(nav("mailto:a@b.pl"), Nav::External);
    }

    #[test]
    fn local_schemes_are_blocked() {
        assert_eq!(nav("file:///C:/Windows/win.ini"), Nav::Block);
        assert_eq!(nav("ms-settings:privacy"), Nav::Block);
    }

    #[test]
    fn sidebar_stays_inside_window() {
        assert_eq!(clamp_sidebar(440.0, 1360.0), 440.0);
        assert_eq!(clamp_sidebar(100.0, 1360.0), MIN_SIDEBAR);
        assert_eq!(clamp_sidebar(5000.0, 1360.0), 1360.0 - MIN_STAGE);
        assert_eq!(clamp_sidebar(f64::NAN, 1360.0), DEFAULT_SIDEBAR);
        assert_eq!(clamp_sidebar(500.0, 600.0), MIN_SIDEBAR);
    }

    #[test]
    fn stage_fills_rest_of_window() {
        assert_eq!(stage_bounds(440.0, 1360.0, 860.0), (440.0, 0.0, 920.0, 860.0));
    }

    #[test]
    fn insert_script_escapes_text() {
        let script = insert_script("a\"); alert(1); (\"\n</script>", InsertMode::Post);
        assert!(script.contains(r#"("a\"); alert(1); (\"\n</script>", "post")"#));
    }

    #[test]
    fn popups_only_open_safe_addresses() {
        let popup = |url: &str| classify_popup(&Url::parse(url).unwrap());
        assert_eq!(popup("https://accounts.google.com/gsi/select"), Popup::Allow);
        assert_eq!(popup("https://x.com/tos"), Popup::InView);
        assert_eq!(popup("https://example.com"), Popup::External);
        assert_eq!(popup("mailto:a@b.pl"), Popup::External);
        for url in ["data:text/html,x", "about:blank", "blob:https://x.com/1", "file:///C:/x", "ms-settings:privacy"] {
            assert_eq!(popup(url), Popup::Block, "{url}");
        }
    }

    #[test]
    fn embeds_are_recognised() {
        let embed = |url: &str| is_embed(&Url::parse(url).unwrap());
        assert!(embed("https://www.youtube.com/embed/abc"));
        assert!(embed("https://client-api.arkoselabs.com/fc/gc"));
        assert!(!embed("https://www.youtube.com/watch?v=abc"));
        assert!(!embed("https://www.google.com/search?q=x"));
        assert!(!embed("https://notyoutube.com/embed/abc"));
    }
}
