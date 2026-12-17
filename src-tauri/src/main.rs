// No console window in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! Paidi's shell. Two small transparent, click-through, always-on-top windows:
//! the cat, which moves with the cat, and its food bowl. Plus the tray menu,
//! the settings, and a thread that tells the page where the cursor is.
//! Everything the cat does lives in app/cat.js.

mod win;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{fs, path::PathBuf, sync::Mutex, thread, time::Duration};
use tauri::{
    image::Image,
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WebviewWindowBuilder, Wry,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

const SIZES: [(&str, &str, f64); 4] = [
    ("size-0.5", "Μικρό", 0.5),
    ("size-0.7", "Μεσαίο", 0.7),
    ("size-0.9", "Μεγάλο", 0.9),
    ("size-1.2", "Πολύ μεγάλο", 1.2),
];

#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
struct Settings {
    scale: f64,
    chase: bool,
    startup: bool,
    /// The cat's home screen (device name); None = the primary screen.
    monitor: Option<String>,
}

impl Default for Settings {
    fn default() -> Self {
        Self { scale: 0.7, chase: true, startup: false, monitor: None }
    }
}

struct Menus {
    menu: Menu<Wry>,
    chase: CheckMenuItem<Wry>,
    startup: CheckMenuItem<Wry>,
    sizes: Vec<(f64, CheckMenuItem<Wry>)>,
}

struct AppState {
    settings: Mutex<Settings>,
    file: PathBuf,
    geometry: Mutex<win::Geometry>,
    menus: Mutex<Option<Menus>>,
    bowl: Mutex<Value>,
    bowl_create: Mutex<()>,
}

fn geometry_json(g: &win::Geometry) -> Value {
    json!({ "width": g.width, "height": g.height, "floor": g.floor })
}

fn hwnd(app: &AppHandle, label: &str) -> Option<win::Hwnd> {
    app.get_webview_window(label)?.hwnd().ok().map(|h| h.0 as win::Hwnd)
}

/// Move and resize a window; x, y, w, h in DIPs relative to the primary screen.
fn place_window(app: &AppHandle, g: &win::Geometry, label: &str, x: f64, y: f64, w: f64, h: f64) {
    let Some(window) = app.get_webview_window(label) else { return };
    let Ok(hw) = window.hwnd() else { return };
    let hw = hw.0 as win::Hwnd;
    let px = g.ox + (x * g.sf).round() as i32;
    let py = g.oy + (y * g.sf).round() as i32;
    let pw = ((w * g.sf).round() as i32).max(1);
    let ph = ((h * g.sf).round() as i32).max(1);
    win::place(hw, px, py, pw, ph);
    if !win::is_visible(hw) {
        // through Tauri, not ShowWindow: it keeps its own idea of visibility
        // and re-applies it whenever it rewrites the window's style
        let _ = window.show();
        win::topmost(hw);
    }
}

// ------------------------------------------------------------ commands

/// The page asks for the screen and settings once it is ready for them.
#[tauri::command]
fn init(state: State<AppState>) -> Value {
    let g = *state.geometry.lock().unwrap();
    let s = state.settings.lock().unwrap().clone();
    json!({ "geometry": geometry_json(&g), "settings": s })
}

/// The pages' console and errors, on the shell's stdout (debug builds have a console).
#[tauri::command]
fn log(webview: tauri::WebviewWindow, msg: String) {
    println!("[{}] {}", webview.label(), msg);
}

/// Right click on the cat: the tray menu, at the cursor. Async, so the menu's
/// modal loop does not run inside WebView2's message handler.
#[tauri::command]
async fn menu(app: AppHandle, window: tauri::WebviewWindow) {
    let menu = app.state::<AppState>().menus.lock().unwrap().as_ref().map(|m| m.menu.clone());
    if let Some(menu) = menu {
        let _ = window.popup_menu(&menu);
    }
}

/// Let clicks through (ignore = true) or catch them (the cursor is on the cat).
#[tauri::command]
fn set_ignore(app: AppHandle, ignore: bool) {
    if let Some(w) = app.get_webview_window("cat") {
        // tauri.conf.json has focusable: false, which keeps WS_EX_NOACTIVATE
        // when this rewrites the window's extended style
        let _ = w.set_ignore_cursor_events(ignore);
    }
}

/// The cat was let go after a drag. If the cursor is on another screen now,
/// that screen becomes the cat's home: it is remembered, and the page gets
/// its geometry with the cat's feet (x, y) and the bowl (bowl_x) converted
/// to it. Null: still the same screen.
#[tauri::command]
fn adopt(app: AppHandle, x: f64, y: f64, bowl_x: Option<f64>) -> Value {
    let state = app.state::<AppState>();
    // held for the whole switch, so the watcher cannot put the old screen back
    let mut geo = state.geometry.lock().unwrap();
    let old = *geo;
    let (cx, cy) = win::cursor();
    let (new, name) = win::at(cx, cy);
    if (new.ox, new.oy) == (old.ox, old.oy) {
        return Value::Null;
    }
    let primary = win::primary().1;
    update_settings(&app, |s| s.monitor = if name == primary { None } else { Some(name) });
    *geo = new;
    // old screen's DIPs -> physical pixels -> new screen's DIPs
    let to_new = |x: f64, y: f64| {
        (
            (old.ox as f64 + x * old.sf - new.ox as f64) / new.sf,
            (old.oy as f64 + y * old.sf - new.oy as f64) / new.sf,
        )
    };
    let (nx, ny) = to_new(x, y);
    json!({
        "geometry": geometry_json(&new),
        "x": nx,
        "y": ny,
        "bowlX": bowl_x.map(|b| to_new(b, 0.0).0),
    })
}

#[tauri::command]
fn place(app: AppHandle, state: State<AppState>, label: String, x: f64, y: f64, w: f64, h: f64) {
    let g = *state.geometry.lock().unwrap();
    place_window(&app, &g, &label, x, y, w, h);
}

/// The bowl window exists only while there is a bowl: a hidden webview would
/// still keep a renderer process (~13 MB) alive. Async, because creating a
/// window from a sync command (the main thread) can deadlock on Windows.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn bowl(app: AppHandle, show: bool, x: f64, y: f64, w: f64, h: f64, fill: f64, scale: f64) {
    let state = app.state::<AppState>();
    let look = json!({ "fill": fill, "scale": scale });
    *state.bowl.lock().unwrap() = look.clone();
    if !show {
        if let Some(w) = app.get_webview_window("bowl") {
            let _ = w.destroy();
        }
        return;
    }
    {
        // one creator at a time: fill updates arrive in quick succession
        let _creating = state.bowl_create.lock().unwrap();
        if app.get_webview_window("bowl").is_none() {
            let Some(cfg) = app.config().app.windows.iter().find(|c| c.label == "bowl").cloned() else { return };
            match WebviewWindowBuilder::from_config(&app, &cfg).and_then(|b| b.build()) {
                Ok(w) => {
                    let _ = w.set_ignore_cursor_events(true);
                }
                Err(e) => {
                    eprintln!("bowl window: {e}");
                    return;
                }
            }
        }
    }
    // a page still loading asks for this itself (bowl_state)
    let _ = app.emit_to("bowl", "bowl", look);
    let g = *state.geometry.lock().unwrap();
    place_window(&app, &g, "bowl", x, y, w, h);
}

/// What the bowl looks like now, for a bowl page that has just loaded.
#[tauri::command]
fn bowl_state(state: State<AppState>) -> Value {
    state.bowl.lock().unwrap().clone()
}

// ------------------------------------------------------------ settings

fn load_settings(file: &PathBuf) -> Settings {
    fs::read_to_string(file).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

fn update_settings(app: &AppHandle, change: impl FnOnce(&mut Settings)) {
    let state = app.state::<AppState>();
    let s = {
        let mut s = state.settings.lock().unwrap();
        change(&mut s);
        s.clone()
    };
    if let Ok(text) = serde_json::to_string_pretty(&s) {
        if let Some(dir) = state.file.parent() {
            let _ = fs::create_dir_all(dir);
        }
        let _ = fs::write(&state.file, text);
    }
    apply_startup(app, s.startup);
    sync_menu(app, &s);
    let _ = app.emit_to("cat", "settings", &s);
}

/// "Start with Windows" points at wherever the .exe is now, so a portable
/// copy that was moved keeps working once it has run from its new place.
fn apply_startup(app: &AppHandle, on: bool) {
    if cfg!(debug_assertions) {
        return; // never register a dev build
    }
    let al = app.autolaunch();
    if on {
        let _ = al.enable();
    } else if al.is_enabled().unwrap_or(false) {
        let _ = al.disable();
    }
}

// ------------------------------------------------------------ tray

fn sync_menu(app: &AppHandle, s: &Settings) {
    let state = app.state::<AppState>();
    let menus = state.menus.lock().unwrap();
    let Some(m) = menus.as_ref() else { return };
    let _ = m.chase.set_checked(s.chase);
    let _ = m.startup.set_checked(s.startup);
    for (v, item) in &m.sizes {
        let _ = item.set_checked((s.scale - v).abs() < 0.01);
    }
}

fn on_menu(app: &AppHandle, id: &str) {
    match id {
        "quit" => app.exit(0),
        "chase" => update_settings(app, |s| s.chase = !s.chase),
        "startup" => update_settings(app, |s| s.startup = !s.startup),
        id if id.starts_with("size-") => {
            if let Some(&(_, _, v)) = SIZES.iter().find(|(i, _, _)| *i == id) {
                update_settings(app, move |s| s.scale = v);
            }
        }
        // come, feed, sleep, wake, play: for the cat
        cmd => {
            let _ = app.emit_to("cat", "command", cmd);
        }
    }
}

fn build_tray(app: &AppHandle, s: &Settings) -> tauri::Result<()> {
    let item = |id: &str, label: &str| MenuItem::with_id(app, id, label, true, None::<&str>);
    let title = MenuItem::with_id(app, "title", "Paidi 🐾", false, None::<&str>)?;
    let come = item("come", "Έλα εδώ")?;
    let feed = item("feed", "Τάισμα 🥣")?;
    let sleep = item("sleep", "Ώρα για ύπνο")?;
    let wake = item("wake", "Ξύπνα")?;
    let play = item("play", "Παιχνίδι")?;
    let chase = CheckMenuItem::with_id(app, "chase", "Κυνηγάει το ποντίκι", true, s.chase, None::<&str>)?;
    let sizes = SIZES
        .iter()
        .map(|(id, label, v)| {
            CheckMenuItem::with_id(app, *id, *label, true, (s.scale - v).abs() < 0.01, None::<&str>).map(|i| (*v, i))
        })
        .collect::<tauri::Result<Vec<_>>>()?;
    let size_menu = Submenu::with_items(app, "Μέγεθος", true, &[&sizes[0].1, &sizes[1].1, &sizes[2].1, &sizes[3].1])?;
    let startup = CheckMenuItem::with_id(
        app,
        "startup",
        "Ξεκινά με τα Windows",
        !cfg!(debug_assertions),
        s.startup,
        None::<&str>,
    )?;
    let quit = item("quit", "Έξοδος")?;
    let menu = Menu::with_items(
        app,
        &[
            &title,
            &PredefinedMenuItem::separator(app)?,
            &come,
            &feed,
            &sleep,
            &wake,
            &play,
            &PredefinedMenuItem::separator(app)?,
            &chase,
            &size_menu,
            &startup,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;

    TrayIconBuilder::with_id("paidi")
        .icon(Image::from_bytes(include_bytes!("../../app/tray.png"))?)
        .tooltip("Paidi")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, e| on_menu(app, e.id().as_ref()))
        .on_tray_icon_event(|tray, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                let _ = tray.app_handle().emit_to("cat", "command", "come");
            }
        })
        .build(app)?;

    *app.state::<AppState>().menus.lock().unwrap() = Some(Menus { menu: menu.clone(), chase, startup, sizes });
    Ok(())
}

// ------------------------------------------------------------ watcher

/// Tells the page where the cursor is (it gets no mouse events while clicks
/// pass through), notices screen changes, and keeps the windows on top.
fn spawn_watcher(app: AppHandle) {
    thread::spawn(move || {
        let mut last = (i32::MIN, i32::MIN);
        let mut tick: u32 = 0;
        loop {
            // ~60 Hz: the page also follows the cursor with this while
            // the cat is dragged
            thread::sleep(Duration::from_millis(16));
            tick = tick.wrapping_add(1);
            let state = app.state::<AppState>();

            // every 2 s: resolution, scaling or taskbar changed? Or the home
            // screen was unplugged (then the cat moves to the primary one).
            if tick % 120 == 0 {
                let mut geo = state.geometry.lock().unwrap();
                let name = state.settings.lock().unwrap().monitor.clone();
                let now = win::home(name.as_deref()).0;
                if now != *geo {
                    *geo = now;
                    drop(geo);
                    let _ = app.emit_to("cat", "geometry", geometry_json(&now));
                }
            }
            let g = *state.geometry.lock().unwrap();
            // every 4 s: back on top (bowl last, so the cat eats out of it)
            if tick % 240 == 0 {
                for label in ["cat", "bowl"] {
                    if let Some(h) = hwnd(&app, label) {
                        if win::is_visible(h) {
                            win::topmost(h);
                        }
                    }
                }
            }

            let p = win::cursor();
            if p != last {
                last = p;
                let x = (p.0 - g.ox) as f64 / g.sf;
                let y = (p.1 - g.oy) as f64 / g.sf;
                let _ = app.emit_to("cat", "cursor", json!({ "x": x, "y": y }));
            }
        }
    });
}

fn main() {
    let result = tauri::Builder::default()
        // A second launch talks to the running cat: `paidi.exe --feed` (or
        // --sleep, --wake, --play, --come) sends that command, a plain launch
        // calls the cat over.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            let cmd = args
                .iter()
                .filter_map(|a| a.strip_prefix("--"))
                .find(|c| ["come", "feed", "sleep", "wake", "play"].contains(c))
                .unwrap_or("come")
                .to_string();
            let _ = app.emit_to("cat", "command", cmd);
        }))
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .invoke_handler(tauri::generate_handler![init, log, menu, set_ignore, adopt, place, bowl, bowl_state])
        .setup(|app| {
            let handle = app.handle().clone();
            let file = app.path().app_config_dir()?.join("settings.json");
            let settings = load_settings(&file);
            app.manage(AppState {
                settings: Mutex::new(settings.clone()),
                file,
                geometry: Mutex::new(win::home(settings.monitor.as_deref()).0),
                menus: Mutex::new(None),
                bowl: Mutex::new(json!({ "fill": 1.0, "scale": settings.scale })),
                bowl_create: Mutex::new(()),
            });
            if let Some(w) = app.get_webview_window("cat") {
                let _ = w.set_ignore_cursor_events(true);
            }
            build_tray(&handle, &settings)?;
            apply_startup(&handle, settings.startup);
            spawn_watcher(handle);
            Ok(())
        })
        .run(tauri::generate_context!());
    if let Err(e) = result {
        win::error_box(&format!(
            "Η Paidi δεν μπόρεσε να ξεκινήσει.\n\n{e}\n\n\
             Αν λείπει το Microsoft Edge WebView2 Runtime (σπάνιο, μόνο σε παλιά Windows 10), \
             κατέβασέ το από https://go.microsoft.com/fwlink/p/?LinkId=2124703"
        ));
    }
}
