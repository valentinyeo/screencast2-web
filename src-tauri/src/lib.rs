use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Emitter, Manager, RunEvent, WindowEvent,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut};

static RECORDING: AtomicBool = AtomicBool::new(false);

#[cfg(target_os = "windows")]
fn check_single_instance() -> bool {
    use std::ptr;
    use std::ffi::CString;

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateMutexA(
            lpMutexAttributes: *mut std::ffi::c_void,
            bInitialOwner: i32,
            lpName: *const i8,
        ) -> *mut std::ffi::c_void;
        fn GetLastError() -> u32;
    }

    const ERROR_ALREADY_EXISTS: u32 = 183;

    // Use Global\ prefix for system-wide mutex
    let mutex_name = CString::new("Global\\Screencast2SingleInstance").unwrap();
    unsafe {
        let handle = CreateMutexA(ptr::null_mut(), 1, mutex_name.as_ptr());
        if handle.is_null() || GetLastError() == ERROR_ALREADY_EXISTS {
            return false; // Another instance exists
        }
        // Don't close the handle - keep it alive for app lifetime
        std::mem::forget(handle);
        true
    }
}

#[cfg(not(target_os = "windows"))]
fn check_single_instance() -> bool {
    true // Let the plugin handle it on other platforms
}

fn build_tray_menu(app: &AppHandle, recording: bool) -> tauri::Result<Menu<tauri::Wry>> {
    let version = env!("CARGO_PKG_VERSION");

    let version_item = MenuItem::with_id(app, "version", format!("Screencast v{}", version), false, None::<&str>)?;
    let toggle = MenuItem::with_id(
        app,
        "toggle",
        if recording { "Stop Recording" } else { "Start Recording" },
        true,
        None::<&str>,
    )?;
    let show = MenuItem::with_id(app, "show", "Show Window", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "Settings", true, None::<&str>)?;
    let restart = MenuItem::with_id(app, "restart", "Restart", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;

    Menu::with_items(app, &[&version_item, &toggle, &show, &settings, &restart, &quit])
}

fn update_tray(app: &AppHandle, recording: bool) {
    if let Some(tray) = app.tray_by_id("main") {
        if let Ok(menu) = build_tray_menu(app, recording) {
            let _ = tray.set_menu(Some(menu));
        }
        let tooltip = if recording {
            "Screencast 2 - Recording..."
        } else {
            "Screencast 2"
        };
        let _ = tray.set_tooltip(Some(tooltip));
    }
}

#[tauri::command]
fn set_recording_state(app: AppHandle, recording: bool) {
    RECORDING.store(recording, Ordering::SeqCst);
    update_tray(&app, recording);
}

#[tauri::command]
fn get_recording_state() -> bool {
    RECORDING.load(Ordering::SeqCst)
}

#[tauri::command]
fn open_folder(path: String) {
    #[cfg(target_os = "windows")]
    {
        let _ = std::process::Command::new("explorer")
            .args(["/select,", &path])
            .spawn();
    }
}

#[tauri::command]
fn get_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Exit immediately if another instance is already running
    if !check_single_instance() {
        return;
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![
            set_recording_state,
            get_recording_state,
            open_folder,
            get_version
        ])
        .setup(|app| {
            let handle = app.handle().clone();

            // Build tray menu
            let menu = build_tray_menu(&handle, false)?;

            // Create tray
            let _tray = TrayIconBuilder::with_id("main")
                .icon(app.default_window_icon().unwrap().clone())
                .menu(&menu)
                .tooltip("Screencast 2")
                .on_menu_event(move |app, event| {
                    match event.id.as_ref() {
                        "quit" => app.exit(0),
                        "show" => {
                            if let Some(w) = app.get_webview_window("main") {
                                let _ = w.show();
                                let _ = w.set_focus();
                            }
                        }
                        "toggle" => {
                            // Emit event to frontend to toggle recording
                            let _ = app.emit("toggle-recording", ());
                        }
                        "settings" => {
                            let _ = app.emit("open-settings", ());
                        }
                        "restart" => {
                            app.restart();
                        }
                        _ => {}
                    }
                })
                .build(app)?;

            // Register global hotkey (Ctrl+Shift+R)
            let shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyR);
            let handle_for_shortcut = app.handle().clone();

            app.global_shortcut().on_shortcut(shortcut, move |_app, _shortcut, _event| {
                let _ = handle_for_shortcut.emit("toggle-recording", ());
            })?;

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error building app")
        .run(|app, event| {
            if let RunEvent::WindowEvent { label, event: WindowEvent::CloseRequested { api, .. }, .. } = event {
                if label == "main" {
                    // Hide window instead of closing
                    if let Some(window) = app.get_webview_window("main") {
                        let _ = window.hide();
                    }
                    api.prevent_close();
                }
            }
        });
}
