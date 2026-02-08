use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::io::Write;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;
use tauri::{
    image::Image,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{TrayIconBuilder, TrayIconEvent, MouseButton},
    webview::WebviewWindowBuilder,
    AppHandle, Emitter, Listener, Manager,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

static RECORDING: AtomicBool = AtomicBool::new(false);

// Embed tray icons directly in binary (avoids resource extraction issues with hot-swap)
static ICON_IDLE: &[u8] = include_bytes!("../icons/32x32.png");
static ICON_RECORDING: &[u8] = include_bytes!("../icons/32x32_recording.png");
static ICON_SUCCESS: &[u8] = include_bytes!("../icons/32x32_success.png");

// Store lock file handle globally to keep it open for app lifetime
static LOCK_FILE: std::sync::OnceLock<std::sync::Mutex<Option<std::fs::File>>> = std::sync::OnceLock::new();

// Store FFmpeg process for quick recording
static FFMPEG_PROCESS: std::sync::OnceLock<Mutex<Option<Child>>> = std::sync::OnceLock::new();
static FFMPEG_OUTPUT_PATH: std::sync::OnceLock<Mutex<Option<String>>> = std::sync::OnceLock::new();
static FFMPEG_PAUSED: AtomicBool = AtomicBool::new(false);
// Store FFmpeg PID for orphan cleanup safety net
static FFMPEG_PID: std::sync::OnceLock<Mutex<Option<u32>>> = std::sync::OnceLock::new();

fn get_log_path() -> PathBuf {
    // Use LOCAL app data folder for logs (not Roaming)
    #[cfg(target_os = "windows")]
    {
        let local_app_data = std::env::var("LOCALAPPDATA").unwrap_or_else(|_| {
            std::path::PathBuf::from(std::env::var("USERPROFILE").unwrap_or_else(|_| ".".to_string()))
                .join("AppData/Local")
                .to_string_lossy()
                .to_string()
        });
        PathBuf::from(local_app_data).join("Screencast2").join("logs.txt")
    }
    #[cfg(not(target_os = "windows"))]
    {
        PathBuf::from(std::env::var("HOME").unwrap_or_else(|_| ".".to_string()))
            .join(".screencast2/logs.txt")
    }
}

// Internal logging function callable from Rust
fn log_debug(message: &str) {
    let log_path = get_log_path();

    // Create parent directory if it doesn't exist
    if let Some(parent) = log_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }

    // Append to log file with timestamp
    let timestamp = chrono::Local::now().format("%Y-%m-%d %H:%M:%S%.3f").to_string();
    let log_entry = format!("[{}] {}\n", timestamp, message);

    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)
    {
        let _ = file.write_all(log_entry.as_bytes());
    }
}

#[tauri::command]
fn write_log(message: String) -> Result<(), String> {
    log_debug(&message);
    Ok(())
}

#[tauri::command]
fn get_log_path_cmd() -> String {
    get_log_path().to_string_lossy().to_string()
}

// Persistent storage commands that survive app reinstalls
#[tauri::command]
fn get_persistent_value(app: AppHandle, key: String) -> Result<Option<String>, String> {
    use tauri_plugin_store::StoreExt;

    let store = app.store("settings.json").map_err(|e| e.to_string())?;

    match store.get(&key) {
        Some(value) => {
            // Convert serde_json::Value to String
            if let Some(s) = value.as_str() {
                Ok(Some(s.to_string()))
            } else {
                Ok(Some(value.to_string()))
            }
        },
        None => Ok(None)
    }
}

#[tauri::command]
fn set_persistent_value(app: AppHandle, key: String, value: String) -> Result<(), String> {
    use tauri_plugin_store::StoreExt;

    let store = app.store("settings.json").map_err(|e| e.to_string())?;
    store.set(key, serde_json::json!(value));
    store.save().map_err(|e| e.to_string())?;

    Ok(())
}

fn check_single_instance() -> bool {
    use std::fs::{OpenOptions, remove_file, read_to_string};
    use std::io::{ErrorKind, Write};

    // Use temp directory for lock file
    let lock_path = std::env::temp_dir().join("screencast2.lock");

    // First, check if there's a stale lock file from a crashed instance
    if lock_path.exists() {
        // Read the PID from the lock file
        if let Ok(contents) = read_to_string(&lock_path) {
            if let Ok(old_pid) = contents.trim().parse::<u32>() {
                // Check if that process is still running
                if !is_process_running(old_pid) {
                    // Stale lock file - delete it
                    let _ = remove_file(&lock_path);
                }
            } else {
                // Invalid PID in file - delete stale lock
                let _ = remove_file(&lock_path);
            }
        }
    }

    // Try to create/open the file with exclusive access
    match OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .open(&lock_path)
    {
        Ok(mut file) => {
            // Try to get exclusive lock
            #[cfg(target_os = "windows")]
            {
                use std::os::windows::io::AsRawHandle;

                #[link(name = "kernel32")]
                extern "system" {
                    fn LockFile(
                        hFile: *mut std::ffi::c_void,
                        dwFileOffsetLow: u32,
                        dwFileOffsetHigh: u32,
                        nNumberOfBytesToLockLow: u32,
                        nNumberOfBytesToLockHigh: u32,
                    ) -> i32;
                }

                let handle = file.as_raw_handle();
                let result = unsafe {
                    LockFile(handle as *mut std::ffi::c_void, 0, 0, 1, 0)
                };

                if result == 0 {
                    return false; // Couldn't get lock - another instance exists
                }
            }

            // Write our PID to the lock file for stale lock detection
            let pid = std::process::id();
            let _ = file.write_all(pid.to_string().as_bytes());
            let _ = file.flush();

            // Store the file handle to keep lock alive
            let _ = LOCK_FILE.set(std::sync::Mutex::new(Some(file)));
            true
        }
        Err(e) if e.kind() == ErrorKind::PermissionDenied => {
            false // Another instance has the file locked
        }
        Err(_) => {
            true // Some other error, let app continue
        }
    }
}

/// Check if a process with the given PID is still running
#[cfg(target_os = "windows")]
fn is_process_running(pid: u32) -> bool {
    use std::ptr::null_mut;

    #[link(name = "kernel32")]
    extern "system" {
        fn OpenProcess(dwDesiredAccess: u32, bInheritHandle: i32, dwProcessId: u32) -> *mut std::ffi::c_void;
        fn CloseHandle(hObject: *mut std::ffi::c_void) -> i32;
        fn GetExitCodeProcess(hProcess: *mut std::ffi::c_void, lpExitCode: *mut u32) -> i32;
    }

    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
    const STILL_ACTIVE: u32 = 259;

    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return false; // Process doesn't exist
        }

        let mut exit_code: u32 = 0;
        let result = GetExitCodeProcess(handle, &mut exit_code);
        CloseHandle(handle);

        result != 0 && exit_code == STILL_ACTIVE
    }
}

#[cfg(not(target_os = "windows"))]
fn is_process_running(_pid: u32) -> bool {
    // On non-Windows platforms, just assume the process is running
    // to be safe (don't delete lock files)
    true
}

fn release_lock() {
    if let Some(mutex) = LOCK_FILE.get() {
        if let Ok(mut guard) = mutex.lock() {
            // Drop the file handle to release the lock
            *guard = None;
        }
    }
}

/// Force a window to the foreground on Windows, bypassing focus-stealing prevention.
/// This uses the proper Windows API calls including SetForegroundWindow with
/// AttachThreadInput to work around Windows' anti-focus-steal protection.
#[cfg(target_os = "windows")]
fn force_window_foreground(window: &tauri::WebviewWindow) {
    use tauri::Emitter;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, SetForegroundWindow, ShowWindow, SW_RESTORE, SW_SHOW,
        GetWindowThreadProcessId, IsIconic,
    };
    use windows_sys::Win32::System::Threading::{
        GetCurrentThreadId, AttachThreadInput,
    };

    // Get the raw HWND from Tauri window
    if let Ok(hwnd) = window.hwnd() {
        let hwnd = hwnd.0 as windows_sys::Win32::Foundation::HWND;

        unsafe {
            // If window is minimized, restore it first
            if IsIconic(hwnd) != 0 {
                ShowWindow(hwnd, SW_RESTORE);
            } else {
                ShowWindow(hwnd, SW_SHOW);
            }

            // Get the foreground window's thread
            let foreground_hwnd = GetForegroundWindow();
            let foreground_thread = GetWindowThreadProcessId(foreground_hwnd, std::ptr::null_mut());
            let our_thread = GetCurrentThreadId();

            // Attach to the foreground window's thread input
            // This allows us to call SetForegroundWindow successfully
            if foreground_thread != our_thread {
                AttachThreadInput(our_thread, foreground_thread, 1); // TRUE = attach
            }

            // Now SetForegroundWindow should work
            SetForegroundWindow(hwnd);

            // Detach from the foreground thread
            if foreground_thread != our_thread {
                AttachThreadInput(our_thread, foreground_thread, 0); // FALSE = detach
            }
        }
    }

    // Also emit an event to let the frontend know to maximize if needed
    let _ = window.emit("window-brought-to-foreground", ());
}

#[cfg(not(target_os = "windows"))]
fn force_window_foreground(window: &tauri::WebviewWindow) {
    // On non-Windows, just use the standard Tauri methods
    let _ = window.show();
    let _ = window.set_focus();
}

fn build_tray_menu(app: &AppHandle, recording: bool) -> tauri::Result<Menu<tauri::Wry>> {
    let version = env!("CARGO_PKG_VERSION");
    let sep = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let sep3 = PredefinedMenuItem::separator(app)?;

    // Version (disabled, just for info)
    let version_item = MenuItem::with_id(app, "version", format!("Screencast v{}", version), false, None::<&str>)?;

    // Recording controls
    let toggle = MenuItem::with_id(
        app,
        "toggle",
        if recording { "Stop Recording" } else { "Start Recording" },
        true,
        None::<&str>,
    )?;
    let pause_rec = MenuItem::with_id(app, "pause_recording", "Pause/Resume", recording, None::<&str>)?;
    let restart_rec = MenuItem::with_id(app, "restart_recording", "Restart Recording", recording, None::<&str>)?;
    let cancel_rec = MenuItem::with_id(app, "cancel_recording", "Cancel Recording", recording, None::<&str>)?;

    // Cleanup option (only enabled when NOT recording)
    let kill_ffmpeg = MenuItem::with_id(app, "kill_ffmpeg", "Kill Stuck FFmpeg", !recording, None::<&str>)?;

    // Window controls
    let show = MenuItem::with_id(app, "show", "Show Window", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "Settings", true, None::<&str>)?;

    // App controls
    let restart_app = MenuItem::with_id(app, "restart", "Restart App", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;

    Menu::with_items(app, &[
        &version_item,
        &sep,
        &toggle,
        &pause_rec,
        &restart_rec,
        &cancel_rec,
        &sep2,
        &kill_ffmpeg,
        &sep3,
        &show,
        &settings,
        &restart_app,
        &quit,
    ])
}

fn update_tray(app: &AppHandle, recording: bool) {
    println!("[TRAY DEBUG] update_tray called, recording={}", recording);

    if let Some(tray) = app.tray_by_id("main") {
        if let Ok(menu) = build_tray_menu(app, recording) {
            let _ = tray.set_menu(Some(menu));
        }

        // Update tooltip to show recording state
        let tooltip = if recording {
            "Screencast2 - Recording..."
        } else {
            "Screencast2"
        };
        let _ = tray.set_tooltip(Some(tooltip));
        println!("[TRAY DEBUG] Tooltip set to: {}", tooltip);

        // Update icon to show recording state (using embedded icons)
        let icon_bytes = if recording { ICON_RECORDING } else { ICON_IDLE };
        println!("[TRAY DEBUG] Using embedded icon, {} bytes, recording={}", icon_bytes.len(), recording);

        match image::load_from_memory(icon_bytes) {
            Ok(img) => {
                let rgba = img.to_rgba8();
                let (width, height) = rgba.dimensions();
                println!("[TRAY DEBUG] Image decoded: {}x{}", width, height);
                let icon = Image::new_owned(rgba.into_raw(), width, height);
                match tray.set_icon(Some(icon)) {
                    Ok(_) => println!("[TRAY DEBUG] Icon set successfully!"),
                    Err(e) => println!("[TRAY DEBUG] Failed to set icon: {:?}", e),
                }
            }
            Err(e) => println!("[TRAY DEBUG] Failed to decode embedded image: {:?}", e),
        }
    } else {
        println!("[TRAY DEBUG] Tray not found!");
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
fn show_tray_success(app: AppHandle) {
    // Change tray icon to success icon (using embedded icon)
    if let Some(tray) = app.tray_by_id("main") {
        if let Ok(img) = image::load_from_memory(ICON_SUCCESS) {
            let rgba = img.to_rgba8();
            let (width, height) = rgba.dimensions();
            let icon = Image::new_owned(rgba.into_raw(), width, height);
            let _ = tray.set_icon(Some(icon));

            // Revert to normal icon after 2 seconds
            let app_handle = app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(2));
                let recording = RECORDING.load(Ordering::SeqCst);
                update_tray(&app_handle, recording);
            });
        }
    }
}

/// Brings the main window to the foreground using proper Windows API calls
/// to bypass Windows focus-stealing prevention
#[tauri::command]
fn bring_to_foreground(app: AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        force_window_foreground(&w);
    }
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
fn open_file(path: String) {
    #[cfg(target_os = "windows")]
    {
        let _ = std::process::Command::new("cmd")
            .args(["/C", "start", "", &path])
            .spawn();
    }
}

#[tauri::command]
fn get_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[tauri::command]
fn read_file_bytes(path: String) -> Result<Vec<u8>, String> {
    std::fs::read(&path).map_err(|e| e.to_string())
}

#[tauri::command]
fn write_file_bytes(path: String, bytes: Vec<u8>) -> Result<(), String> {
    // Create parent directories if they don't exist
    if let Some(parent) = std::path::Path::new(&path).parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::write(&path, bytes).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_file_size(path: String) -> Result<u64, String> {
    std::fs::metadata(&path)
        .map(|m| m.len())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_file(path: String) -> Result<bool, String> {
    match std::fs::remove_file(&path) {
        Ok(_) => Ok(true),
        Err(e) => Err(e.to_string())
    }
}

// Get default save directory (Videos/Screencast2)
#[tauri::command]
fn get_default_save_dir() -> Result<String, String> {
    #[cfg(target_os = "windows")]
    {
        // Get Videos folder path from USERPROFILE\Videos
        let user_profile = std::env::var("USERPROFILE").map_err(|e| e.to_string())?;
        let videos_dir = PathBuf::from(user_profile).join("Videos").join("Screencast2");

        // Create directory if it doesn't exist
        std::fs::create_dir_all(&videos_dir).map_err(|e| e.to_string())?;

        Ok(videos_dir.to_string_lossy().to_string())
    }
    #[cfg(not(target_os = "windows"))]
    {
        // For non-Windows, use HOME/Videos/Screencast2
        let home = std::env::var("HOME").map_err(|e| e.to_string())?;
        let videos_dir = PathBuf::from(home).join("Videos").join("Screencast2");

        // Create directory if it doesn't exist
        std::fs::create_dir_all(&videos_dir).map_err(|e| e.to_string())?;

        Ok(videos_dir.to_string_lossy().to_string())
    }
}

// Get settings file path (in AppData, survives reinstalls)
fn get_settings_path() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        let local_app_data = std::env::var("LOCALAPPDATA").unwrap_or_else(|_| {
            std::path::PathBuf::from(std::env::var("USERPROFILE").unwrap_or_else(|_| ".".to_string()))
                .join("AppData/Local")
                .to_string_lossy()
                .to_string()
        });
        PathBuf::from(local_app_data).join("Screencast2").join("settings.json")
    }
    #[cfg(not(target_os = "windows"))]
    {
        PathBuf::from(std::env::var("HOME").unwrap_or_else(|_| ".".to_string()))
            .join(".screencast2/settings.json")
    }
}

#[tauri::command]
fn read_settings() -> Result<String, String> {
    let path = get_settings_path();
    if path.exists() {
        std::fs::read_to_string(&path).map_err(|e| e.to_string())
    } else {
        Ok("{}".to_string()) // Return empty object if no settings file
    }
}

#[tauri::command]
fn write_settings(settings: String) -> Result<bool, String> {
    let path = get_settings_path();

    // Create parent directory if it doesn't exist
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }

    std::fs::write(&path, settings).map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
fn get_settings_path_string() -> String {
    get_settings_path().to_string_lossy().to_string()
}

// Helper to get save location from settings, falling back to default
fn get_save_location_from_settings() -> String {
    // Try to read settings file
    let path = get_settings_path();
    if path.exists() {
        if let Ok(contents) = std::fs::read_to_string(&path) {
            // Parse JSON to extract saveLocation
            if let Ok(json) = serde_json::from_str::<serde_json::Value>(&contents) {
                if let Some(save_loc) = json.get("saveLocation").and_then(|v| v.as_str()) {
                    if !save_loc.is_empty() {
                        return save_loc.to_string();
                    }
                }
            }
        }
    }

    // Fall back to default save dir
    get_default_save_dir().unwrap_or_else(|_| {
        // Ultimate fallback to user's Videos folder
        #[cfg(target_os = "windows")]
        {
            let user_profile = std::env::var("USERPROFILE").unwrap_or_else(|_| ".".to_string());
            PathBuf::from(user_profile).join("Videos").to_string_lossy().to_string()
        }
        #[cfg(not(target_os = "windows"))]
        {
            let home = std::env::var("HOME").unwrap_or_else(|_| ".".to_string());
            PathBuf::from(home).join("Videos").to_string_lossy().to_string()
        }
    })
}

// Copy file to clipboard (Windows only - for pasting into apps)
#[tauri::command]
fn copy_file_to_clipboard(path: String) -> Result<bool, String> {
    #[cfg(target_os = "windows")]
    {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;
        use std::ptr::null_mut;

        #[link(name = "user32")]
        extern "system" {
            fn OpenClipboard(hWndNewOwner: *mut std::ffi::c_void) -> i32;
            fn CloseClipboard() -> i32;
            fn EmptyClipboard() -> i32;
            fn SetClipboardData(uFormat: u32, hMem: *mut std::ffi::c_void) -> *mut std::ffi::c_void;
        }

        #[link(name = "kernel32")]
        extern "system" {
            fn GlobalAlloc(uFlags: u32, dwBytes: usize) -> *mut std::ffi::c_void;
            fn GlobalLock(hMem: *mut std::ffi::c_void) -> *mut std::ffi::c_void;
            fn GlobalUnlock(hMem: *mut std::ffi::c_void) -> i32;
        }

        const CF_HDROP: u32 = 15;
        const GMEM_MOVEABLE: u32 = 0x0002;
        const GMEM_ZEROINIT: u32 = 0x0040;

        // DROPFILES structure
        #[repr(C, packed)]
        struct DROPFILES {
            pFiles: u32,  // Offset to file list
            pt_x: i32,
            pt_y: i32,
            fNC: i32,
            fWide: i32,   // TRUE = Unicode
        }

        // Convert path to wide string (UTF-16)
        let wide_path: Vec<u16> = OsStr::new(&path)
            .encode_wide()
            .chain(std::iter::once(0))  // Null terminator for the path
            .chain(std::iter::once(0))  // Double null terminator for the list
            .collect();

        let dropfiles_size = std::mem::size_of::<DROPFILES>();
        let total_size = dropfiles_size + (wide_path.len() * 2);

        unsafe {
            if OpenClipboard(null_mut()) == 0 {
                return Err("Failed to open clipboard".to_string());
            }

            EmptyClipboard();

            let hglobal = GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, total_size);
            if hglobal.is_null() {
                CloseClipboard();
                return Err("Failed to allocate memory".to_string());
            }

            let ptr = GlobalLock(hglobal);
            if ptr.is_null() {
                CloseClipboard();
                return Err("Failed to lock memory".to_string());
            }

            // Write DROPFILES header
            let dropfiles = DROPFILES {
                pFiles: dropfiles_size as u32,
                pt_x: 0,
                pt_y: 0,
                fNC: 0,
                fWide: 1,  // Unicode
            };
            std::ptr::copy_nonoverlapping(
                &dropfiles as *const DROPFILES as *const u8,
                ptr as *mut u8,
                dropfiles_size
            );

            // Write the file path
            let path_ptr = (ptr as *mut u8).add(dropfiles_size) as *mut u16;
            std::ptr::copy_nonoverlapping(
                wide_path.as_ptr(),
                path_ptr,
                wide_path.len()
            );

            GlobalUnlock(hglobal);

            if SetClipboardData(CF_HDROP, hglobal).is_null() {
                CloseClipboard();
                return Err("Failed to set clipboard data".to_string());
            }

            CloseClipboard();
            Ok(true)
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        Err("Copy file to clipboard only supported on Windows".to_string())
    }
}

// Copy text to clipboard (Windows native - reliable, works with Win+V history)
#[tauri::command]
fn copy_text_to_clipboard(text: String) -> Result<bool, String> {
    #[cfg(target_os = "windows")]
    {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;
        use std::ptr::null_mut;

        #[link(name = "user32")]
        extern "system" {
            fn OpenClipboard(hWndNewOwner: *mut std::ffi::c_void) -> i32;
            fn CloseClipboard() -> i32;
            fn EmptyClipboard() -> i32;
            fn SetClipboardData(uFormat: u32, hMem: *mut std::ffi::c_void) -> *mut std::ffi::c_void;
        }

        #[link(name = "kernel32")]
        extern "system" {
            fn GlobalAlloc(uFlags: u32, dwBytes: usize) -> *mut std::ffi::c_void;
            fn GlobalLock(hMem: *mut std::ffi::c_void) -> *mut std::ffi::c_void;
            fn GlobalUnlock(hMem: *mut std::ffi::c_void) -> i32;
        }

        const CF_UNICODETEXT: u32 = 13;
        const GMEM_MOVEABLE: u32 = 0x0002;

        // Convert text to wide string (UTF-16)
        let wide_text: Vec<u16> = OsStr::new(&text)
            .encode_wide()
            .chain(std::iter::once(0))  // Null terminator
            .collect();

        let size = wide_text.len() * 2;

        unsafe {
            if OpenClipboard(null_mut()) == 0 {
                return Err("Failed to open clipboard".to_string());
            }

            EmptyClipboard();

            let hglobal = GlobalAlloc(GMEM_MOVEABLE, size);
            if hglobal.is_null() {
                CloseClipboard();
                return Err("Failed to allocate memory".to_string());
            }

            let ptr = GlobalLock(hglobal);
            if ptr.is_null() {
                CloseClipboard();
                return Err("Failed to lock memory".to_string());
            }

            std::ptr::copy_nonoverlapping(
                wide_text.as_ptr(),
                ptr as *mut u16,
                wide_text.len()
            );

            GlobalUnlock(hglobal);

            if SetClipboardData(CF_UNICODETEXT, hglobal).is_null() {
                CloseClipboard();
                return Err("Failed to set clipboard data".to_string());
            }

            CloseClipboard();
            Ok(true)
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        Err("Copy text to clipboard only supported on Windows".to_string())
    }
}

// Get video duration using FFprobe
#[tauri::command]
fn get_video_duration(path: String) -> Result<f64, String> {
    #[cfg(target_os = "windows")]
    let output = Command::new("ffprobe")
        .args([
            "-v", "error",
            "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1",
            &path
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to run ffprobe: {}", e))?;

    #[cfg(not(target_os = "windows"))]
    let output = Command::new("ffprobe")
        .args([
            "-v", "error",
            "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1",
            &path
        ])
        .output()
        .map_err(|e| format!("Failed to run ffprobe: {}", e))?;

    if !output.status.success() {
        return Err("FFprobe failed".to_string());
    }

    let duration_str = String::from_utf8_lossy(&output.stdout).trim().to_string();
    duration_str.parse::<f64>().map_err(|e| format!("Failed to parse duration: {}", e))
}

// Compress video using FFmpeg (fast compression with hardware acceleration)
// encoder: "auto", "qsv", "nvenc", or "cpu"
#[tauri::command]
fn compress_video(input_path: String, output_path: String, codec: String, encoder: String) -> Result<bool, String> {
    // Build FFmpeg args
    let mut args = vec![
        "-y".to_string(),                    // Overwrite output
        "-i".to_string(), input_path.clone(),
    ];

    // Auto-detect best encoder if "auto" is specified
    let selected_encoder = if encoder == "auto" {
        let available = detect_encoders();
        if available.contains(&"qsv".to_string()) {
            "qsv"
        } else if available.contains(&"nvenc".to_string()) {
            "nvenc"
        } else {
            "cpu"
        }
    } else {
        encoder.as_str()
    };

    if codec == "mp4" {
        match selected_encoder {
            "qsv" => {
                // Intel Quick Sync - very low CPU, fast encoding
                args.extend([
                    "-c:v".to_string(), "h264_qsv".to_string(),
                    "-preset".to_string(), "veryfast".to_string(),
                    "-global_quality".to_string(), "32".to_string(),  // Good compression
                    "-pix_fmt".to_string(), "nv12".to_string(),
                    "-c:a".to_string(), "aac".to_string(),
                    "-b:a".to_string(), "32k".to_string(),
                ]);
            }
            "nvenc" => {
                // NVIDIA NVENC - very low CPU, fast encoding
                args.extend([
                    "-c:v".to_string(), "h264_nvenc".to_string(),
                    "-preset".to_string(), "p1".to_string(),  // Fastest preset
                    "-cq".to_string(), "32".to_string(),      // Good compression
                    "-pix_fmt".to_string(), "yuv420p".to_string(),
                    "-c:a".to_string(), "aac".to_string(),
                    "-b:a".to_string(), "32k".to_string(),
                ]);
            }
            _ => {
                // CPU - use ultrafast for speed
                args.extend([
                    "-c:v".to_string(), "libx264".to_string(),
                    "-preset".to_string(), "ultrafast".to_string(),  // Fast encoding
                    "-crf".to_string(), "32".to_string(),            // Good compression
                    "-pix_fmt".to_string(), "yuv420p".to_string(),
                    "-c:a".to_string(), "aac".to_string(),
                    "-b:a".to_string(), "32k".to_string(),
                ]);
            }
        }
    } else {
        // WebM/VP9 - use fastest CPU settings (no HW acceleration for VP9 on Windows)
        args.extend([
            "-c:v".to_string(), "libvpx-vp9".to_string(),
            "-crf".to_string(), "42".to_string(),              // Good compression
            "-b:v".to_string(), "0".to_string(),
            "-deadline".to_string(), "realtime".to_string(),   // Fastest encoding
            "-cpu-used".to_string(), "8".to_string(),          // Maximum speed
            "-row-mt".to_string(), "1".to_string(),
            "-c:a".to_string(), "libopus".to_string(),
            "-b:a".to_string(), "16k".to_string(),
        ]);
    }

    args.push(output_path.clone());

    #[cfg(target_os = "windows")]
    let status = Command::new("ffmpeg")
        .args(&args)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to run FFmpeg: {}", e))?;

    #[cfg(not(target_os = "windows"))]
    let status = Command::new("ffmpeg")
        .args(&args)
        .output()
        .map_err(|e| format!("Failed to run FFmpeg: {}", e))?;

    if status.status.success() {
        Ok(true)
    } else {
        let stderr = String::from_utf8_lossy(&status.stderr);
        Err(format!("FFmpeg compression failed: {}", stderr))
    }
}

// Copy file to destination
#[tauri::command]
fn copy_file(source: String, dest: String) -> Result<bool, String> {
    std::fs::copy(&source, &dest)
        .map(|_| true)
        .map_err(|e| format!("Failed to copy file: {}", e))
}

// Rename file (move to new path)
#[tauri::command]
fn rename_file(old_path: String, new_path: String) -> Result<String, String> {
    std::fs::rename(&old_path, &new_path)
        .map(|_| new_path.clone())
        .map_err(|e| format!("Failed to rename file: {}", e))
}

// Format timestamp as HH:MM:SS.mmm for FFmpeg
fn format_ffmpeg_timestamp(secs: f64) -> String {
    let hours = (secs / 3600.0) as u32;
    let mins = ((secs % 3600.0) / 60.0) as u32;
    let secs_remainder = secs % 60.0;
    format!("{:02}:{:02}:{:06.3}", hours, mins, secs_remainder)
}

// Trim video using FFmpeg (lossless copy, no re-encoding)
#[tauri::command]
fn trim_video(input_path: String, start_secs: f64, end_secs: f64) -> Result<String, String> {
    // Validate times
    if start_secs < 0.0 || end_secs <= start_secs {
        return Err("Invalid trim times: start must be >= 0 and end must be > start".to_string());
    }

    // Format timestamps
    let start_ts = format_ffmpeg_timestamp(start_secs);
    let end_ts = format_ffmpeg_timestamp(end_secs);

    // Generate output path: insert _trimmed before extension
    let path = std::path::Path::new(&input_path);
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("video");
    let ext = path.extension().and_then(|s| s.to_str()).unwrap_or("mp4");
    let parent = path.parent().map(|p| p.to_path_buf()).unwrap_or_else(|| std::path::PathBuf::from("."));
    let output_path = parent.join(format!("{}_trimmed.{}", stem, ext));
    let output_str = output_path.to_string_lossy().to_string();

    // Run FFmpeg to trim (lossless copy)
    #[cfg(target_os = "windows")]
    let output = Command::new("ffmpeg")
        .args([
            "-y",                       // Overwrite output
            "-ss", &start_ts,           // Start time (before -i for fast seek)
            "-to", &end_ts,             // End time (absolute, not duration)
            "-i", &input_path,
            "-c", "copy",               // Copy streams, no re-encode
            "-avoid_negative_ts", "make_zero",
            &output_str
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to run FFmpeg: {}", e))?;

    #[cfg(not(target_os = "windows"))]
    let output = Command::new("ffmpeg")
        .args([
            "-y",
            "-ss", &start_ts,
            "-to", &end_ts,
            "-i", &input_path,
            "-c", "copy",
            "-avoid_negative_ts", "make_zero",
            &output_str
        ])
        .output()
        .map_err(|e| format!("Failed to run FFmpeg: {}", e))?;

    if output.status.success() {
        Ok(output_str)
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr).to_string();
        Err(format!("FFmpeg trim failed: {}", stderr))
    }
}

// Helper function to check if a video file has an audio track
fn video_has_audio(input_path: &str) -> bool {
    let mut cmd = Command::new("ffprobe");
    cmd.args([
        "-v", "error",
        "-select_streams", "a:0",
        "-show_entries", "stream=codec_type",
        "-of", "csv=p=0",
        input_path
    ]);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    match cmd.output() {
        Ok(output) => {
            let stdout = String::from_utf8_lossy(&output.stdout);
            stdout.trim().contains("audio")
        }
        Err(_) => false
    }
}

// Cut multiple segments from video using FFmpeg complex filter
// cuts_json: JSON array of {start, end} objects representing segments to REMOVE
#[tauri::command]
fn multi_cut_video(input_path: String, cuts_json: String) -> Result<String, String> {
    // Parse cuts JSON
    #[derive(serde::Deserialize)]
    struct Cut {
        start: f64,
        end: f64,
    }

    let cuts: Vec<Cut> = serde_json::from_str(&cuts_json)
        .map_err(|e| format!("Invalid cuts JSON: {}", e))?;

    if cuts.is_empty() {
        return Err("No cuts specified".to_string());
    }

    // Check if video has audio track
    let has_audio = video_has_audio(&input_path);

    // Get video duration for building segments
    let mut cmd = Command::new("ffprobe");
    cmd.args([
        "-v", "error",
        "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1",
        &input_path
    ]);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);
    let duration_output = cmd.output()
        .map_err(|e| format!("Failed to get duration: {}", e))?;

    let duration: f64 = String::from_utf8_lossy(&duration_output.stdout)
        .trim()
        .parse()
        .unwrap_or(0.0);

    if duration <= 0.0 {
        return Err("Could not determine video duration".to_string());
    }

    // Sort cuts by start time
    let mut sorted_cuts = cuts;
    sorted_cuts.sort_by(|a, b| a.start.partial_cmp(&b.start).unwrap_or(std::cmp::Ordering::Equal));

    // Build segments to KEEP (inverse of cuts)
    let mut keep_segments: Vec<(f64, f64)> = Vec::new();
    let mut current_pos = 0.0;

    for cut in &sorted_cuts {
        if cut.start > current_pos {
            keep_segments.push((current_pos, cut.start));
        }
        current_pos = cut.end;
    }

    // Add final segment if needed
    if current_pos < duration {
        keep_segments.push((current_pos, duration));
    }

    if keep_segments.is_empty() {
        return Err("No content remaining after cuts".to_string());
    }

    // Generate output path
    let path = std::path::Path::new(&input_path);
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("video");
    let ext = path.extension().and_then(|s| s.to_str()).unwrap_or("mp4");
    let parent = path.parent().map(|p| p.to_path_buf()).unwrap_or_else(|| std::path::PathBuf::from("."));
    let output_path = parent.join(format!("{}_edited.{}", stem, ext));
    let output_str = output_path.to_string_lossy().to_string();

    // Build FFmpeg complex filter for multi-segment concat
    // Format: [0:v]trim=start=X:end=Y,setpts=PTS-STARTPTS[v0]; ... concat
    let mut filter_parts: Vec<String> = Vec::new();
    let mut video_labels: Vec<String> = Vec::new();
    let mut audio_labels: Vec<String> = Vec::new();

    for (i, (start, end)) in keep_segments.iter().enumerate() {
        let start_ts = format_ffmpeg_timestamp(*start);
        let end_ts = format_ffmpeg_timestamp(*end);

        // Video trim
        filter_parts.push(format!(
            "[0:v]trim=start={}:end={},setpts=PTS-STARTPTS[v{}]",
            start_ts, end_ts, i
        ));
        video_labels.push(format!("[v{}]", i));

        // Audio trim (only if audio track exists)
        if has_audio {
            filter_parts.push(format!(
                "[0:a]atrim=start={}:end={},asetpts=PTS-STARTPTS[a{}]",
                start_ts, end_ts, i
            ));
            audio_labels.push(format!("[a{}]", i));
        }
    }

    // Add concat filter - with or without audio depending on input
    let n = keep_segments.len();
    if has_audio {
        filter_parts.push(format!(
            "{}concat=n={}:v=1:a=1[outv][outa]",
            video_labels.join("") + &audio_labels.join(""),
            n
        ));
    } else {
        filter_parts.push(format!(
            "{}concat=n={}:v=1:a=0[outv]",
            video_labels.join(""),
            n
        ));
    }

    let filter_complex = filter_parts.join(";");

    // Build FFmpeg arguments based on whether audio exists
    let mut args = vec![
        "-y".to_string(),
        "-i".to_string(), input_path.clone(),
        "-filter_complex".to_string(), filter_complex,
        "-map".to_string(), "[outv]".to_string(),
    ];

    if has_audio {
        args.push("-map".to_string());
        args.push("[outa]".to_string());
    }

    args.extend([
        "-c:v".to_string(), "libx264".to_string(),
        "-preset".to_string(), "fast".to_string(),
        "-crf".to_string(), "23".to_string(),
    ]);

    if has_audio {
        args.extend([
            "-c:a".to_string(), "aac".to_string(),
            "-b:a".to_string(), "128k".to_string(),
        ]);
    }

    args.push(output_str.clone());

    // Run FFmpeg with complex filter
    let mut cmd = Command::new("ffmpeg");
    cmd.args(&args);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let output = cmd.output()
        .map_err(|e| format!("Failed to run FFmpeg: {}", e))?;

    if output.status.success() {
        Ok(output_str)
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr).to_string();
        Err(format!("FFmpeg multi-cut failed: {}", stderr))
    }
}

// Detect silence in video using FFmpeg silencedetect filter
// Returns JSON array of {start, end, duration} silence segments
#[tauri::command]
fn detect_silence(input_path: String, threshold_db: f64, min_duration: f64) -> Result<String, String> {
    // First check if video has an audio track
    if !video_has_audio(&input_path) {
        return Err("Video has no audio track. Silence detection requires audio.".to_string());
    }

    // Build the silencedetect filter string
    // n = noise threshold in dB (e.g., -50dB)
    // d = minimum duration in seconds (e.g., 0.5)
    let filter = format!("silencedetect=n={}dB:d={}", threshold_db, min_duration);

    // Run FFmpeg with silencedetect filter
    let mut cmd = Command::new("ffmpeg");
    cmd.args([
        "-i", &input_path,
        "-af", &filter,
        "-f", "null",
        "-"
    ]);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let output = cmd.output()
        .map_err(|e| format!("Failed to run FFmpeg: {}", e))?;

    // silencedetect outputs to stderr (FFmpeg convention)
    let stderr = String::from_utf8_lossy(&output.stderr);

    // Parse silence_start and silence_end from output
    // Format: [silencedetect @ ...] silence_start: 1.234
    // Format: [silencedetect @ ...] silence_end: 3.456 | silence_duration: 2.222
    let mut segments: Vec<serde_json::Value> = Vec::new();
    let mut current_start: Option<f64> = None;

    for line in stderr.lines() {
        if line.contains("silence_start:") {
            // Extract start time
            if let Some(pos) = line.find("silence_start:") {
                let rest = &line[pos + 14..];
                if let Some(time_str) = rest.split_whitespace().next() {
                    if let Ok(time) = time_str.parse::<f64>() {
                        current_start = Some(time);
                    }
                }
            }
        } else if line.contains("silence_end:") && current_start.is_some() {
            // Extract end time
            if let Some(pos) = line.find("silence_end:") {
                let rest = &line[pos + 12..];
                if let Some(time_str) = rest.split_whitespace().next() {
                    if let Ok(end_time) = time_str.parse::<f64>() {
                        let start_time = current_start.unwrap();
                        segments.push(serde_json::json!({
                            "start": start_time,
                            "end": end_time,
                            "duration": end_time - start_time
                        }));
                        current_start = None;
                    }
                }
            }
        }
    }

    // Return JSON array of segments
    serde_json::to_string(&segments)
        .map_err(|e| format!("Failed to serialize silence segments: {}", e))
}

// Apply video overlays (redaction boxes) using FFmpeg drawbox filter
// overlays_json: JSON array of {x, y, width, height, startTime, endTime, color} objects
// x, y, width, height are percentages (0-100) of video dimensions
#[tauri::command]
fn apply_video_overlays(input_path: String, overlays_json: String) -> Result<String, String> {
    #[derive(serde::Deserialize)]
    struct Overlay {
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        #[serde(rename = "startTime")]
        start_time: f64,
        #[serde(rename = "endTime")]
        end_time: f64,
        color: String,
    }

    let overlays: Vec<Overlay> = serde_json::from_str(&overlays_json)
        .map_err(|e| format!("Invalid overlays JSON: {}", e))?;

    if overlays.is_empty() {
        return Err("No overlays specified".to_string());
    }

    // Generate output path
    let path = std::path::Path::new(&input_path);
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("video");
    let ext = path.extension().and_then(|s| s.to_str()).unwrap_or("mp4");
    let parent = path.parent().map(|p| p.to_path_buf()).unwrap_or_else(|| std::path::PathBuf::from("."));
    let output_path = parent.join(format!("{}_redacted.{}", stem, ext));
    let output_str = output_path.to_string_lossy().to_string();

    // Build FFmpeg drawbox filter chain
    // Each overlay: drawbox=x=iw*{x/100}:y=ih*{y/100}:w=iw*{width/100}:h=ih*{height/100}:color={color}:t=fill:enable='between(t,{start},{end})'
    let filter_parts: Vec<String> = overlays.iter().map(|o| {
        // Convert hex color to FFmpeg format (remove # if present)
        let color = if o.color.starts_with('#') {
            format!("0x{}", &o.color[1..])
        } else {
            o.color.clone()
        };

        format!(
            "drawbox=x=iw*{}:y=ih*{}:w=iw*{}:h=ih*{}:color={}:t=fill:enable='between(t\\,{}\\,{})'",
            o.x / 100.0,
            o.y / 100.0,
            o.width / 100.0,
            o.height / 100.0,
            color,
            o.start_time,
            o.end_time
        )
    }).collect();

    let video_filter = filter_parts.join(",");

    // Run FFmpeg with drawbox filter
    #[cfg(target_os = "windows")]
    let output = Command::new("ffmpeg")
        .args([
            "-y",
            "-i", &input_path,
            "-vf", &video_filter,
            "-c:v", "libx264",
            "-preset", "fast",
            "-crf", "23",
            "-c:a", "copy",
            &output_str
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to run FFmpeg: {}", e))?;

    #[cfg(not(target_os = "windows"))]
    let output = Command::new("ffmpeg")
        .args([
            "-y",
            "-i", &input_path,
            "-vf", &video_filter,
            "-c:v", "libx264",
            "-preset", "fast",
            "-crf", "23",
            "-c:a", "copy",
            &output_str
        ])
        .output()
        .map_err(|e| format!("Failed to run FFmpeg: {}", e))?;

    if output.status.success() {
        Ok(output_str)
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr).to_string();
        Err(format!("FFmpeg overlay failed: {}", stderr))
    }
}

// Export video with both cuts and overlays
// First applies overlays, then cuts out segments
#[tauri::command]
fn export_video_with_edits(input_path: String, cuts_json: String, overlays_json: String) -> Result<String, String> {
    #[derive(serde::Deserialize)]
    struct Cut {
        start: f64,
        end: f64,
    }

    #[derive(serde::Deserialize)]
    struct Overlay {
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        #[serde(rename = "startTime")]
        start_time: f64,
        #[serde(rename = "endTime")]
        end_time: f64,
        color: String,
    }

    let cuts: Vec<Cut> = serde_json::from_str(&cuts_json)
        .map_err(|e| format!("Invalid cuts JSON: {}", e))?;
    let overlays: Vec<Overlay> = serde_json::from_str(&overlays_json)
        .map_err(|e| format!("Invalid overlays JSON: {}", e))?;

    // Get video duration
    let mut cmd = Command::new("ffprobe");
    cmd.args([
        "-v", "error",
        "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1",
        &input_path
    ]);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);
    let duration_output = cmd.output()
        .map_err(|e| format!("Failed to get duration: {}", e))?;

    let duration: f64 = String::from_utf8_lossy(&duration_output.stdout)
        .trim()
        .parse()
        .unwrap_or(0.0);

    if duration <= 0.0 {
        return Err("Could not determine video duration".to_string());
    }

    // Sort cuts by start time
    let mut sorted_cuts = cuts;
    sorted_cuts.sort_by(|a, b| a.start.partial_cmp(&b.start).unwrap_or(std::cmp::Ordering::Equal));

    // Build segments to KEEP (inverse of cuts)
    let mut keep_segments: Vec<(f64, f64)> = Vec::new();
    let mut current_pos = 0.0;

    for cut in &sorted_cuts {
        if cut.start > current_pos {
            keep_segments.push((current_pos, cut.start));
        }
        current_pos = cut.end;
    }

    // Add final segment if needed
    if current_pos < duration {
        keep_segments.push((current_pos, duration));
    }

    if keep_segments.is_empty() {
        return Err("No content remaining after cuts".to_string());
    }

    // Generate output path
    let path = std::path::Path::new(&input_path);
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("video");
    let ext = path.extension().and_then(|s| s.to_str()).unwrap_or("mp4");
    let parent = path.parent().map(|p| p.to_path_buf()).unwrap_or_else(|| std::path::PathBuf::from("."));
    let output_path = parent.join(format!("{}_edited.{}", stem, ext));
    let output_str = output_path.to_string_lossy().to_string();

    // Build overlay filter string
    let overlay_filters: Vec<String> = overlays.iter().map(|o| {
        let color = if o.color.starts_with('#') {
            format!("0x{}", &o.color[1..])
        } else {
            o.color.clone()
        };

        format!(
            "drawbox=x=iw*{}:y=ih*{}:w=iw*{}:h=ih*{}:color={}:t=fill:enable='between(t\\,{}\\,{})'",
            o.x / 100.0,
            o.y / 100.0,
            o.width / 100.0,
            o.height / 100.0,
            color,
            o.start_time,
            o.end_time
        )
    }).collect();

    let overlay_chain = if overlay_filters.is_empty() {
        String::new()
    } else {
        overlay_filters.join(",") + ","
    };

    // Build FFmpeg complex filter for multi-segment concat with overlays
    let mut filter_parts: Vec<String> = Vec::new();
    let mut video_labels: Vec<String> = Vec::new();
    let mut audio_labels: Vec<String> = Vec::new();

    for (i, (start, end)) in keep_segments.iter().enumerate() {
        let start_ts = format_ffmpeg_timestamp(*start);
        let end_ts = format_ffmpeg_timestamp(*end);

        // Video: first apply overlays, then trim
        filter_parts.push(format!(
            "[0:v]{}trim=start={}:end={},setpts=PTS-STARTPTS[v{}]",
            overlay_chain, start_ts, end_ts, i
        ));
        video_labels.push(format!("[v{}]", i));

        // Audio trim
        filter_parts.push(format!(
            "[0:a]atrim=start={}:end={},asetpts=PTS-STARTPTS[a{}]",
            start_ts, end_ts, i
        ));
        audio_labels.push(format!("[a{}]", i));
    }

    // Add concat filter
    let n = keep_segments.len();
    filter_parts.push(format!(
        "{}concat=n={}:v=1:a=1[outv][outa]",
        video_labels.join("") + &audio_labels.join(""),
        n
    ));

    let filter_complex = filter_parts.join(";");

    // Run FFmpeg
    #[cfg(target_os = "windows")]
    let output = Command::new("ffmpeg")
        .args([
            "-y",
            "-i", &input_path,
            "-filter_complex", &filter_complex,
            "-map", "[outv]",
            "-map", "[outa]",
            "-c:v", "libx264",
            "-preset", "fast",
            "-crf", "23",
            "-c:a", "aac",
            "-b:a", "128k",
            &output_str
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to run FFmpeg: {}", e))?;

    #[cfg(not(target_os = "windows"))]
    let output = Command::new("ffmpeg")
        .args([
            "-y",
            "-i", &input_path,
            "-filter_complex", &filter_complex,
            "-map", "[outv]",
            "-map", "[outa]",
            "-c:v", "libx264",
            "-preset", "fast",
            "-crf", "23",
            "-c:a", "aac",
            "-b:a", "128k",
            &output_str
        ])
        .output()
        .map_err(|e| format!("Failed to run FFmpeg: {}", e))?;

    if output.status.success() {
        Ok(output_str)
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr).to_string();
        Err(format!("FFmpeg export failed: {}", stderr))
    }
}

// Detect available hardware encoders
#[tauri::command]
fn detect_encoders() -> Vec<String> {
    let mut available = vec!["cpu".to_string()];

    #[cfg(target_os = "windows")]
    {
        // Run ffmpeg to check available encoders
        if let Ok(output) = Command::new("ffmpeg")
            .args(["-hide_banner", "-encoders"])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            let stdout = String::from_utf8_lossy(&output.stdout);

            // Check for Intel QSV
            if stdout.contains("h264_qsv") {
                available.push("qsv".to_string());
            }

            // Check for NVIDIA NVENC
            if stdout.contains("h264_nvenc") {
                available.push("nvenc".to_string());
            }
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        // Run ffmpeg to check available encoders
        if let Ok(output) = Command::new("ffmpeg")
            .args(["-hide_banner", "-encoders"])
            .output()
        {
            let stdout = String::from_utf8_lossy(&output.stdout);

            // Check for Intel QSV
            if stdout.contains("h264_qsv") {
                available.push("qsv".to_string());
            }

            // Check for NVIDIA NVENC
            if stdout.contains("h264_nvenc") {
                available.push("nvenc".to_string());
            }
        }
    }

    available
}

// Detect detailed encoder capabilities (which codecs each encoder supports)
// Returns a map of encoder -> supported codecs
#[tauri::command]
fn detect_encoder_codecs() -> std::collections::HashMap<String, Vec<String>> {
    use std::collections::HashMap;
    let mut encoder_codecs: HashMap<String, Vec<String>> = HashMap::new();

    // CPU always supports all codecs via software encoding
    encoder_codecs.insert("cpu".to_string(), vec![
        "h264".to_string(),
        "hevc".to_string(),
        "vp9".to_string(),
        "av1".to_string(),
    ]);

    #[cfg(target_os = "windows")]
    let output_result = Command::new("ffmpeg")
        .args(["-hide_banner", "-encoders"])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    #[cfg(not(target_os = "windows"))]
    let output_result = Command::new("ffmpeg")
        .args(["-hide_banner", "-encoders"])
        .output();

    if let Ok(output) = output_result {
        let stdout = String::from_utf8_lossy(&output.stdout);

        // Intel QSV codec support
        let mut qsv_codecs: Vec<String> = Vec::new();
        if stdout.contains("h264_qsv") {
            qsv_codecs.push("h264".to_string());
        }
        if stdout.contains("hevc_qsv") {
            qsv_codecs.push("hevc".to_string());
        }
        if stdout.contains("vp9_qsv") {
            qsv_codecs.push("vp9".to_string());
        }
        if stdout.contains("av1_qsv") {
            qsv_codecs.push("av1".to_string());
        }
        if !qsv_codecs.is_empty() {
            encoder_codecs.insert("qsv".to_string(), qsv_codecs);
        }

        // NVIDIA NVENC codec support
        let mut nvenc_codecs: Vec<String> = Vec::new();
        if stdout.contains("h264_nvenc") {
            nvenc_codecs.push("h264".to_string());
        }
        if stdout.contains("hevc_nvenc") {
            nvenc_codecs.push("hevc".to_string());
        }
        if stdout.contains("av1_nvenc") {
            nvenc_codecs.push("av1".to_string());
        }
        // Note: NVENC doesn't support VP9
        if !nvenc_codecs.is_empty() {
            encoder_codecs.insert("nvenc".to_string(), nvenc_codecs);
        }
    }

    encoder_codecs
}

// Detect available webcams/video capture devices
#[tauri::command]
fn detect_webcams() -> Vec<String> {
    let mut webcams: Vec<String> = Vec::new();

    #[cfg(target_os = "windows")]
    {
        // Run ffmpeg -list_devices to enumerate DirectShow video devices
        if let Ok(output) = Command::new("ffmpeg")
            .args(["-hide_banner", "-list_devices", "true", "-f", "dshow", "-i", "dummy"])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            // Device list is in stderr (FFmpeg quirk)
            let stderr = String::from_utf8_lossy(&output.stderr);

            // Parse output looking for video devices
            // Format: [dshow @ ...] "Device Name" (video)
            let mut in_video_section = false;
            for line in stderr.lines() {
                // Check if we're entering video devices section
                if line.contains("DirectShow video devices") {
                    in_video_section = true;
                    continue;
                }
                // Check if we're entering audio devices section (exit video section)
                if line.contains("DirectShow audio devices") {
                    in_video_section = false;
                    continue;
                }

                if in_video_section {
                    // Look for device names in quotes, but skip "Alternative name" lines
                    if line.contains("Alternative name") {
                        continue;
                    }
                    if let Some(start) = line.find('"') {
                        if let Some(end) = line[start+1..].find('"') {
                            let device_name = &line[start+1..start+1+end];
                            // Skip virtual/system devices that aren't real webcams
                            if !device_name.to_lowercase().contains("virtual") {
                                webcams.push(device_name.to_string());
                            }
                        }
                    }
                }
            }
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        // Linux: list v4l2 devices
        if let Ok(output) = Command::new("v4l2-ctl")
            .args(["--list-devices"])
            .output()
        {
            let stdout = String::from_utf8_lossy(&output.stdout);
            // Parse output - device names are on lines without leading whitespace
            for line in stdout.lines() {
                let trimmed = line.trim();
                if !trimmed.is_empty() && !trimmed.starts_with('/') && !trimmed.contains(':') {
                    webcams.push(trimmed.to_string());
                }
            }
        }
    }

    webcams
}

// Check if FFmpeg is available
#[tauri::command]
fn check_ffmpeg() -> bool {
    Command::new("ffmpeg")
        .arg("-version")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

// Install FFmpeg via winget
#[tauri::command]
async fn install_ffmpeg() -> Result<bool, String> {
    let output = Command::new("winget")
        .args(["install", "Gyan.FFmpeg", "-e", "--accept-source-agreements", "--accept-package-agreements"])
        .output()
        .map_err(|e| format!("Failed to run winget: {}", e))?;

    if output.status.success() {
        Ok(true)
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr);
        Err(format!("Installation failed: {}", stderr))
    }
}

// Get monitor bounds at cursor position (captures the screen where mouse is)
fn get_monitor_bounds_at_cursor() -> (i32, i32, u32, u32) {
    // Returns (x, y, width, height) of the monitor containing the cursor
    #[cfg(target_os = "windows")]
    {
        use std::mem::zeroed;

        #[repr(C)]
        struct POINT {
            x: i32,
            y: i32,
        }

        #[repr(C)]
        struct RECT {
            left: i32,
            top: i32,
            right: i32,
            bottom: i32,
        }

        #[repr(C)]
        struct MONITORINFO {
            cbSize: u32,
            rcMonitor: RECT,
            rcWork: RECT,
            dwFlags: u32,
        }

        #[link(name = "user32")]
        extern "system" {
            fn GetCursorPos(lpPoint: *mut POINT) -> i32;
            fn MonitorFromPoint(pt_x: i32, pt_y: i32, dwFlags: u32) -> *mut std::ffi::c_void;
            fn GetMonitorInfoW(hMonitor: *mut std::ffi::c_void, lpmi: *mut MONITORINFO) -> i32;
        }

        const MONITOR_DEFAULTTONEAREST: u32 = 2;

        unsafe {
            // Get current cursor position
            let mut cursor: POINT = zeroed();
            GetCursorPos(&mut cursor);

            // Get handle to monitor containing the cursor
            let hmonitor = MonitorFromPoint(cursor.x, cursor.y, MONITOR_DEFAULTTONEAREST);

            let mut mi: MONITORINFO = zeroed();
            mi.cbSize = std::mem::size_of::<MONITORINFO>() as u32;

            if GetMonitorInfoW(hmonitor, &mut mi) != 0 {
                let x = mi.rcMonitor.left;
                let y = mi.rcMonitor.top;
                let width = (mi.rcMonitor.right - mi.rcMonitor.left) as u32;
                let height = (mi.rcMonitor.bottom - mi.rcMonitor.top) as u32;
                (x, y, width, height)
            } else {
                (0, 0, 1920, 1080) // Fallback
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        (0, 0, 1920, 1080) // Default fallback
    }
}

// Get current cursor position
fn get_cursor_position() -> (i32, i32) {
    #[cfg(target_os = "windows")]
    {
        use std::mem::zeroed;

        #[repr(C)]
        struct POINT {
            x: i32,
            y: i32,
        }

        #[link(name = "user32")]
        extern "system" {
            fn GetCursorPos(lpPoint: *mut POINT) -> i32;
        }

        unsafe {
            let mut cursor: POINT = zeroed();
            GetCursorPos(&mut cursor);
            (cursor.x, cursor.y)
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        (0, 0) // Default fallback
    }
}

// Get the logical position of the monitor containing a given point using MonitorFromPoint.
// This handles DPI scaling correctly, unlike comparing coords against physical pixel dimensions.
#[cfg(target_os = "windows")]
fn get_monitor_position_for_point(px: i32, py: i32) -> Option<(i32, i32)> {
    use std::mem::zeroed;

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct POINT {
        x: i32,
        y: i32,
    }

    #[repr(C)]
    struct RECT {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }

    #[repr(C)]
    struct MONITORINFO {
        cb_size: u32,
        rc_monitor: RECT,
        rc_work: RECT,
        dw_flags: u32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn MonitorFromPoint(pt: POINT, dwFlags: u32) -> *mut std::ffi::c_void;
        fn GetMonitorInfoW(hMonitor: *mut std::ffi::c_void, lpmi: *mut MONITORINFO) -> i32;
    }

    const MONITOR_DEFAULTTONEAREST: u32 = 2;

    unsafe {
        let pt = POINT { x: px, y: py };
        let hmonitor = MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST);
        if hmonitor.is_null() {
            return None;
        }

        let mut info: MONITORINFO = zeroed();
        info.cb_size = std::mem::size_of::<MONITORINFO>() as u32;
        if GetMonitorInfoW(hmonitor, &mut info) == 0 {
            return None;
        }

        // Return the monitor's top-left position in logical coordinates
        Some((info.rc_monitor.left, info.rc_monitor.top))
    }
}

// Find the screenshots::Screen matching the monitor that contains a given point.
// Uses MonitorFromPoint for correct DPI-aware detection, falls back to bounds check.
fn find_screen_for_point(screens: &[screenshots::Screen], px: i32, py: i32) -> Option<&screenshots::Screen> {
    #[cfg(target_os = "windows")]
    {
        if let Some((mon_x, mon_y)) = get_monitor_position_for_point(px, py) {
            if let Some(screen) = screens.iter().find(|s| {
                s.display_info.x == mon_x && s.display_info.y == mon_y
            }) {
                return Some(screen);
            }
        }
    }

    // Fallback: manual bounds check (may be wrong with DPI scaling)
    screens.iter().find(|s| {
        let info = s.display_info;
        let x = info.x;
        let y = info.y;
        let w = info.width as i32;
        let h = info.height as i32;
        px >= x && px < x + w && py >= y && py < y + h
    })
}

// Convenience: find the screen under the cursor
fn find_cursor_screen(screens: &[screenshots::Screen]) -> Option<&screenshots::Screen> {
    let (cx, cy) = get_cursor_position();
    find_screen_for_point(screens, cx, cy)
}

// Get default audio device for FFmpeg dshow capture
#[cfg(target_os = "windows")]
fn get_default_audio_device() -> Option<String> {
    // Run FFmpeg to list dshow devices
    let output = Command::new("ffmpeg")
        .args(["-list_devices", "true", "-f", "dshow", "-i", "dummy"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;

    // FFmpeg outputs device list to stderr
    let stderr = String::from_utf8_lossy(&output.stderr);

    // Parse for audio devices - look for lines like:
    // [dshow @ ...] "Microphone Name" (audio)
    for line in stderr.lines() {
        // Look for lines containing (audio) marker
        if line.contains("(audio)") {
            // Extract device name between quotes
            if let Some(start) = line.find('"') {
                if let Some(end) = line[start + 1..].find('"') {
                    let device_name = &line[start + 1..start + 1 + end];
                    // Skip virtual/loopback devices, prefer actual microphones
                    let lower = device_name.to_lowercase();
                    if !lower.contains("stereo mix")
                        && !lower.contains("what u hear")
                        && !lower.contains("virtual")
                    {
                        return Some(device_name.to_string());
                    }
                }
            }
        }
    }

    None
}

#[cfg(not(target_os = "windows"))]
fn get_default_audio_device() -> Option<String> {
    None
}

// Start FFmpeg screen recording (full screen, no picker)
// encoder: "auto", "qsv", "nvenc", or "cpu"
// webcam: optional webcam device name for picture-in-picture overlay
#[tauri::command]
fn start_ffmpeg_recording(output_dir: String, codec: String, bitrate: String, audio_quality: String, encoder: String, webcam: Option<String>) -> Result<String, String> {
    // Initialize statics if needed
    let _ = FFMPEG_PROCESS.get_or_init(|| Mutex::new(None));
    let _ = FFMPEG_OUTPUT_PATH.get_or_init(|| Mutex::new(None));

    // Check if already recording
    if let Some(mutex) = FFMPEG_PROCESS.get() {
        if let Ok(guard) = mutex.lock() {
            if guard.is_some() {
                return Err("Already recording".to_string());
            }
        }
    }

    // Kill any orphaned FFmpeg processes before starting (safety net)
    let orphans = count_ffmpeg_processes();
    if orphans > 0 {
        println!("[FFMPEG] Found {} orphan(s) before start, killing...", orphans);
        let _ = kill_orphaned_ffmpeg();
        std::thread::sleep(std::time::Duration::from_millis(100));
    }

    // Get monitor bounds at cursor position (captures screen where mouse is)
    let (x, y, width, height) = get_monitor_bounds_at_cursor();

    // Generate output filename
    let timestamp = chrono::Local::now().format("%s").to_string();
    let extension = if codec == "mp4" { "mp4" } else { "webm" };
    let filename = format!("SC2-{}.{}", timestamp, extension);
    let output_path = PathBuf::from(&output_dir).join(&filename);
    let output_str = output_path.to_string_lossy().to_string();

    // Build FFmpeg command for Windows screen capture
    // gdigrab captures only the primary monitor using its actual position
    let mut args = vec![
        "-y".to_string(),                    // Overwrite output
        "-f".to_string(), "gdigrab".to_string(),  // Windows screen capture
        "-framerate".to_string(), "30".to_string(),
        "-offset_x".to_string(), x.to_string(),
        "-offset_y".to_string(), y.to_string(),
        "-video_size".to_string(), format!("{}x{}", width, height),
        "-i".to_string(), "desktop".to_string(),  // Capture desktop at specified region
    ];

    // Add webcam capture if specified (second video input for PiP overlay)
    let has_webcam = if let Some(ref webcam_device) = webcam {
        if !webcam_device.is_empty() {
            args.extend([
                "-f".to_string(), "dshow".to_string(),
                "-framerate".to_string(), "30".to_string(),
                "-video_size".to_string(), "320x240".to_string(),  // Small webcam resolution
                "-i".to_string(), format!("video={}", webcam_device),
            ]);
            true
        } else {
            false
        }
    } else {
        false
    };

    // Add audio capture via dshow (microphone)
    let has_audio = if let Some(audio_device) = get_default_audio_device() {
        args.extend([
            "-f".to_string(), "dshow".to_string(),
            "-i".to_string(), format!("audio={}", audio_device),
        ]);
        true
    } else {
        false
    };

    // Add filter_complex for webcam overlay (PiP in bottom-right corner, circular mask)
    if has_webcam {
        // Circle overlay filter: scale webcam, make it circular, position bottom-right with 20px margin
        // Input 0 = screen, Input 1 = webcam
        let filter = "[1:v]scale=200:-1,format=yuva444p,geq=lum='lum(X,Y)':a='if(gt(pow(abs(W/2-X),2)+pow(abs(H/2-Y),2),pow(min(W,H)/2,2)),0,255)'[pip];[0:v][pip]overlay=main_w-overlay_w-20:main_h-overlay_h-20[vout]";
        args.extend([
            "-filter_complex".to_string(), filter.to_string(),
            "-map".to_string(), "[vout]".to_string(),
        ]);
        // Map audio if present (input index depends on whether webcam is present)
        if has_audio {
            args.extend([
                "-map".to_string(), "2:a".to_string(),  // Audio is input 2 (screen=0, webcam=1, audio=2)
            ]);
        }
    }

    // Video encoding - LOW CPU during recording (will compress in background after)
    // Priority: minimal CPU usage > quality. Background compression creates small files after.
    //
    // Encoder selection:
    // - "auto": Try QSV first, then NVENC, fallback to CPU ultrafast
    // - "qsv": Intel Quick Sync Video (GPU)
    // - "nvenc": NVIDIA NVENC (GPU)
    // - "cpu": CPU with ultrafast preset (lowest CPU but larger files)
    //
    // NOTE: When webcam overlay is enabled, we force CPU encoding because
    // filter_complex doesn't work well with hardware encoders
    let selected_encoder = if has_webcam {
        // Force CPU encoding when using webcam overlay (filter_complex)
        "cpu"
    } else if encoder == "auto" {
        // Auto-detect best encoder
        let available = detect_encoders();
        if available.contains(&"qsv".to_string()) {
            "qsv"
        } else if available.contains(&"nvenc".to_string()) {
            "nvenc"
        } else {
            "cpu"
        }
    } else {
        encoder.as_str()
    };

    // MP4/H.264 encoding with hardware acceleration or fast CPU preset
    if codec == "mp4" {
        match selected_encoder {
            "qsv" => {
                // Intel Quick Sync - very low CPU, good quality
                args.extend([
                    "-c:v".to_string(), "h264_qsv".to_string(),
                    "-preset".to_string(), "veryfast".to_string(),
                    "-global_quality".to_string(), "28".to_string(),  // Good quality for temp file
                    "-pix_fmt".to_string(), "nv12".to_string(),
                ]);
            }
            "nvenc" => {
                // NVIDIA NVENC - very low CPU, good quality
                args.extend([
                    "-c:v".to_string(), "h264_nvenc".to_string(),
                    "-preset".to_string(), "p1".to_string(),  // Fastest preset
                    "-cq".to_string(), "28".to_string(),      // Good quality for temp file
                    "-pix_fmt".to_string(), "yuv420p".to_string(),
                ]);
            }
            _ => {
                // CPU ultrafast - lowest CPU usage for software encoding
                args.extend([
                    "-c:v".to_string(), "libx264".to_string(),
                    "-preset".to_string(), "ultrafast".to_string(),  // Minimal CPU
                    "-crf".to_string(), "28".to_string(),            // Good quality (will compress later)
                    "-pix_fmt".to_string(), "yuv420p".to_string(),
                ]);
            }
        }
    } else {
        // WebM/VP9 - no hardware acceleration, use fastest CPU settings
        // Will be compressed in background after recording
        args.extend([
            "-c:v".to_string(), "libvpx-vp9".to_string(),
            "-crf".to_string(), "35".to_string(),         // Reasonable quality (will compress later)
            "-b:v".to_string(), "0".to_string(),          // Required for CRF mode
            "-deadline".to_string(), "realtime".to_string(),  // Fastest encoding
            "-cpu-used".to_string(), "8".to_string(),     // Maximum speed (0-8, 8 is fastest)
            "-row-mt".to_string(), "1".to_string(),       // Enable row-based multithreading
        ]);
    }

    // Audio processing filters based on quality setting
    if has_audio {
        let audio_filter = match audio_quality.as_str() {
            "enhanced" => {
                // Enhanced: Professional podcast quality
                // - Remove low rumble and harsh highs
                // - Noise reduction
                // - Compression to even out volume
                // - EQ to reduce sibilance
                // - Normalize to broadcast standards
                "highpass=f=80,lowpass=f=8000,afftdn=nf=-25,acompressor=threshold=-20dB:ratio=4:attack=5:release=50,equalizer=f=3000:width_type=h:width=2000:g=-3,loudnorm"
            }
            "studio" => {
                // Studio: Maximum processing
                // - Aggressive noise reduction
                // - Strong compression
                // - De-essing for sibilance
                // - Loudness normalization
                "highpass=f=80,lowpass=f=8000,afftdn=nf=-30,acompressor=threshold=-22dB:ratio=6:attack=5:release=50,equalizer=f=3000:width_type=h:width=2000:g=-5,equalizer=f=6000:width_type=h:width=3000:g=-4,loudnorm"
            }
            "basic" | _ => {
                // Basic: Light filtering (default)
                // - Remove rumble and extreme highs
                // - Gentle compression
                "highpass=f=100,lowpass=f=7000,acompressor=threshold=-18dB:ratio=3:attack=5:release=50"
            }
        };

        args.extend([
            "-af".to_string(), audio_filter.to_string(),
        ]);
    }

    // Audio encoding - MINIMUM bitrates for voice intelligibility
    // Phone call quality is acceptable. Increase only if users complain.
    if has_audio {
        if codec == "mp4" {
            args.extend([
                "-c:a".to_string(), "aac".to_string(),
                "-b:a".to_string(), "32k".to_string(),    // Phone quality AAC
            ]);
        } else {
            // Opus is excellent at ultra-low bitrates
            args.extend([
                "-c:a".to_string(), "libopus".to_string(),
                "-b:a".to_string(), "16k".to_string(),    // Phone quality Opus (still very clear)
            ]);
        }
    }

    args.push(output_str.clone());

    // Start FFmpeg process (hidden window on Windows)
    let mut cmd = Command::new("ffmpeg");
    cmd.args(&args)
        .stdin(Stdio::piped())  // We'll send 'q' to stop
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let child = cmd.spawn()
        .map_err(|e| format!("Failed to start FFmpeg: {}", e))?;

    // Store PID for safety net cleanup
    let pid = child.id();
    let _ = FFMPEG_PID.get_or_init(|| Mutex::new(None));
    if let Some(mutex) = FFMPEG_PID.get() {
        if let Ok(mut guard) = mutex.lock() {
            *guard = Some(pid);
        }
    }

    // Store process and output path, reset paused state
    FFMPEG_PAUSED.store(false, Ordering::SeqCst);
    if let Some(mutex) = FFMPEG_PROCESS.get() {
        if let Ok(mut guard) = mutex.lock() {
            *guard = Some(child);
        }
    }
    if let Some(mutex) = FFMPEG_OUTPUT_PATH.get() {
        if let Ok(mut guard) = mutex.lock() {
            *guard = Some(output_str.clone());
        }
    }

    Ok(output_str)
}

// Pause FFmpeg recording using Windows NtSuspendProcess
#[tauri::command]
fn pause_ffmpeg_recording() -> Result<bool, String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::io::AsRawHandle;

        #[link(name = "ntdll")]
        extern "system" {
            fn NtSuspendProcess(handle: *mut std::ffi::c_void) -> i32;
        }

        if let Some(mutex) = FFMPEG_PROCESS.get() {
            if let Ok(guard) = mutex.lock() {
                if let Some(ref child) = *guard {
                    let handle = child.as_raw_handle();
                    let result = unsafe { NtSuspendProcess(handle as *mut std::ffi::c_void) };
                    if result == 0 {
                        FFMPEG_PAUSED.store(true, Ordering::SeqCst);
                        return Ok(true);
                    } else {
                        return Err(format!("NtSuspendProcess failed with code {}", result));
                    }
                }
            }
        }
        Err("No FFmpeg process to pause".to_string())
    }

    #[cfg(not(target_os = "windows"))]
    {
        Err("Pause only supported on Windows".to_string())
    }
}

// Resume FFmpeg recording using Windows NtResumeProcess
#[tauri::command]
fn resume_ffmpeg_recording() -> Result<bool, String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::io::AsRawHandle;

        #[link(name = "ntdll")]
        extern "system" {
            fn NtResumeProcess(handle: *mut std::ffi::c_void) -> i32;
        }

        if let Some(mutex) = FFMPEG_PROCESS.get() {
            if let Ok(guard) = mutex.lock() {
                if let Some(ref child) = *guard {
                    let handle = child.as_raw_handle();
                    let result = unsafe { NtResumeProcess(handle as *mut std::ffi::c_void) };
                    if result == 0 {
                        FFMPEG_PAUSED.store(false, Ordering::SeqCst);
                        return Ok(true);
                    } else {
                        return Err(format!("NtResumeProcess failed with code {}", result));
                    }
                }
            }
        }
        Err("No FFmpeg process to resume".to_string())
    }

    #[cfg(not(target_os = "windows"))]
    {
        Err("Resume only supported on Windows".to_string())
    }
}

// Check if FFmpeg recording is paused
#[tauri::command]
fn is_ffmpeg_paused() -> bool {
    FFMPEG_PAUSED.load(Ordering::SeqCst)
}

// Stop FFmpeg recording
#[tauri::command]
fn stop_ffmpeg_recording() -> Result<String, String> {
    // If paused, resume first so FFmpeg can process the stop command
    if FFMPEG_PAUSED.load(Ordering::SeqCst) {
        let _ = resume_ffmpeg_recording();
    }

    let output_path = if let Some(mutex) = FFMPEG_OUTPUT_PATH.get() {
        if let Ok(mut guard) = mutex.lock() {
            guard.take()
        } else {
            None
        }
    } else {
        None
    };

    if let Some(mutex) = FFMPEG_PROCESS.get() {
        if let Ok(mut guard) = mutex.lock() {
            if let Some(mut child) = guard.take() {
                // Send 'q' to FFmpeg stdin to stop gracefully
                if let Some(ref mut stdin) = child.stdin {
                    let _ = stdin.write_all(b"q");
                }

                // Wait with timeout - if FFmpeg doesn't stop gracefully, force kill
                let start = std::time::Instant::now();
                let timeout = std::time::Duration::from_secs(5);

                loop {
                    match child.try_wait() {
                        Ok(Some(_)) => break, // Process exited
                        Ok(None) => {
                            if start.elapsed() > timeout {
                                // Timeout - force kill
                                println!("[FFMPEG] Graceful stop timed out, force killing...");
                                let _ = child.kill();
                                let _ = child.wait();
                                break;
                            }
                            // Wait a bit before checking again
                            std::thread::sleep(std::time::Duration::from_millis(100));
                        }
                        Err(_) => break, // Error checking - assume exited
                    }
                }
            }
        }
    }

    // Reset paused state
    FFMPEG_PAUSED.store(false, Ordering::SeqCst);

    // SAFETY NET: Get stored PID and verify process is dead
    let stored_pid = if let Some(mutex) = FFMPEG_PID.get() {
        if let Ok(mut guard) = mutex.lock() { guard.take() } else { None }
    } else { None };

    // If we had a PID, verify the process is actually dead
    if let Some(pid) = stored_pid {
        std::thread::sleep(std::time::Duration::from_millis(200));
        if is_pid_running(pid) {
            println!("[FFMPEG] Process {} still running after stop, killing by PID...", pid);
            kill_ffmpeg_by_pid(pid);
        }
    }

    output_path.ok_or_else(|| "No recording in progress".to_string())
}

// Check if FFmpeg is currently recording
#[tauri::command]
fn is_ffmpeg_recording() -> bool {
    if let Some(mutex) = FFMPEG_PROCESS.get() {
        if let Ok(guard) = mutex.lock() {
            return guard.is_some();
        }
    }
    false
}

// Kill all FFmpeg processes (cleanup orphaned processes)
#[tauri::command]
fn kill_orphaned_ffmpeg() -> Result<u32, String> {
    #[cfg(target_os = "windows")]
    {
        // Use taskkill to terminate all FFmpeg processes
        // /F = force, /IM = image name
        let output = Command::new("taskkill")
            .args(["/F", "/IM", "ffmpeg.exe"])
            .creation_flags(CREATE_NO_WINDOW)
            .output();

        match output {
            Ok(out) => {
                let stdout = String::from_utf8_lossy(&out.stdout);
                let stderr = String::from_utf8_lossy(&out.stderr);

                // Count how many were killed (each successful kill has "SUCCESS" in output)
                let killed = stdout.matches("SUCCESS").count() as u32;

                // If no processes found, stderr contains "not found" - that's fine
                if stderr.contains("not found") || stderr.contains("not running") {
                    Ok(0)
                } else {
                    Ok(killed)
                }
            }
            Err(e) => Err(format!("Failed to run taskkill: {}", e))
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        // On Linux/Mac, use pkill
        let output = Command::new("pkill")
            .args(["-9", "ffmpeg"])
            .output();

        match output {
            Ok(_) => Ok(1), // pkill doesn't report count easily
            Err(e) => Err(format!("Failed to run pkill: {}", e))
        }
    }
}

// Check if any FFmpeg processes are running (system-wide)
fn count_ffmpeg_processes() -> u32 {
    #[cfg(target_os = "windows")]
    {
        let output = Command::new("tasklist")
            .args(["/FI", "IMAGENAME eq ffmpeg.exe", "/NH"])
            .creation_flags(CREATE_NO_WINDOW)
            .output();

        match output {
            Ok(out) => {
                let stdout = String::from_utf8_lossy(&out.stdout);
                // Each ffmpeg process is on a separate line containing "ffmpeg.exe"
                stdout.lines().filter(|l| l.contains("ffmpeg.exe")).count() as u32
            }
            Err(_) => 0
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        let output = Command::new("pgrep")
            .args(["-c", "ffmpeg"])
            .output();

        match output {
            Ok(out) => {
                String::from_utf8_lossy(&out.stdout)
                    .trim()
                    .parse()
                    .unwrap_or(0)
            }
            Err(_) => 0
        }
    }
}

// Kill FFmpeg by specific PID (for safety net cleanup)
fn kill_ffmpeg_by_pid(pid: u32) -> bool {
    #[cfg(target_os = "windows")]
    {
        Command::new("taskkill")
            .args(["/F", "/PID", &pid.to_string()])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
    }
    #[cfg(not(target_os = "windows"))]
    {
        Command::new("kill")
            .args(["-9", &pid.to_string()])
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
    }
}

// Check if specific PID is still running as FFmpeg
fn is_pid_running(pid: u32) -> bool {
    #[cfg(target_os = "windows")]
    {
        Command::new("tasklist")
            .args(["/FI", &format!("PID eq {}", pid), "/NH"])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map(|o| String::from_utf8_lossy(&o.stdout).contains("ffmpeg.exe"))
            .unwrap_or(false)
    }
    #[cfg(not(target_os = "windows"))]
    {
        std::path::Path::new(&format!("/proc/{}", pid)).exists()
    }
}

// Cleanup orphaned FFmpeg on startup (only if we're not supposed to be recording)
fn cleanup_orphaned_ffmpeg_on_startup() {
    // Check if app thinks it's recording
    let app_is_recording = RECORDING.load(Ordering::SeqCst);
    let ffmpeg_tracked = if let Some(mutex) = FFMPEG_PROCESS.get() {
        if let Ok(guard) = mutex.lock() {
            guard.is_some()
        } else {
            false
        }
    } else {
        false
    };

    // If app doesn't think it's recording but FFmpeg is running, kill them
    if !app_is_recording && !ffmpeg_tracked {
        let count = count_ffmpeg_processes();
        if count > 0 {
            println!("[CLEANUP] Found {} orphaned FFmpeg process(es), killing...", count);
            let _ = kill_orphaned_ffmpeg();
        }
    }
}

// Capture screenshot of monitor where cursor is located (instant, no FFmpeg startup)
#[tauri::command]
fn capture_screenshot(output_dir: String) -> Result<String, String> {
    use screenshots::Screen;

    // Get all screens
    let screens = Screen::all().map_err(|e| format!("Failed to get screens: {}", e))?;

    // Find screen containing cursor (DPI-aware via MonitorFromPoint)
    let screen = find_cursor_screen(&screens)
        .or_else(|| screens.first())
        .ok_or("No screens found")?;

    // Capture screenshot - this is instant using native DirectX capture
    let capture = screen.capture().map_err(|e| format!("Failed to capture screen: {}", e))?;

    // Generate output filename with timestamp
    let timestamp = chrono::Local::now().format("%s").to_string();
    let filename = format!("SC2-{}.png", timestamp);
    let output_path = PathBuf::from(&output_dir).join(&filename);
    let output_str = output_path.to_string_lossy().to_string();

    // Save to file
    capture.save(&output_path).map_err(|e| format!("Failed to save screenshot: {}", e))?;

    Ok(output_str)
}

// Get active (foreground) window bounds
#[cfg(target_os = "windows")]
fn get_active_window_bounds() -> Option<(i32, i32, u32, u32)> {
    use std::mem::zeroed;

    #[repr(C)]
    struct RECT {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn GetForegroundWindow() -> *mut std::ffi::c_void;
        fn GetWindowRect(hWnd: *mut std::ffi::c_void, lpRect: *mut RECT) -> i32;
        fn IsIconic(hWnd: *mut std::ffi::c_void) -> i32;
        fn DwmGetWindowAttribute(
            hwnd: *mut std::ffi::c_void,
            dwAttribute: u32,
            pvAttribute: *mut RECT,
            cbAttribute: u32,
        ) -> i32;
    }

    const DWMWA_EXTENDED_FRAME_BOUNDS: u32 = 9;

    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.is_null() {
            return None;
        }

        // Check if window is minimized
        if IsIconic(hwnd) != 0 {
            return None;
        }

        // Try DwmGetWindowAttribute first for accurate bounds (excludes shadow)
        let mut rect: RECT = zeroed();
        let dwm_result = DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS,
            &mut rect,
            std::mem::size_of::<RECT>() as u32,
        );

        // Fall back to GetWindowRect if DWM fails
        if dwm_result != 0 {
            if GetWindowRect(hwnd, &mut rect) == 0 {
                return None;
            }
        }

        let x = rect.left;
        let y = rect.top;
        let width = (rect.right - rect.left) as u32;
        let height = (rect.bottom - rect.top) as u32;

        // Sanity check - window must have reasonable size
        if width < 10 || height < 10 || width > 10000 || height > 10000 {
            return None;
        }

        Some((x, y, width, height))
    }
}

#[cfg(not(target_os = "windows"))]
fn get_active_window_bounds() -> Option<(i32, i32, u32, u32)> {
    None
}

// Get active window info including title (for FFmpeg window capture)
#[cfg(target_os = "windows")]
fn get_active_window_info() -> Option<(String, i32, i32, u32, u32)> {
    use std::mem::zeroed;

    #[repr(C)]
    struct RECT {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn GetForegroundWindow() -> *mut std::ffi::c_void;
        fn GetWindowRect(hWnd: *mut std::ffi::c_void, lpRect: *mut RECT) -> i32;
        fn IsIconic(hWnd: *mut std::ffi::c_void) -> i32;
        fn GetWindowTextW(hWnd: *mut std::ffi::c_void, lpString: *mut u16, nMaxCount: i32) -> i32;
        fn GetWindowTextLengthW(hWnd: *mut std::ffi::c_void) -> i32;
        fn DwmGetWindowAttribute(
            hwnd: *mut std::ffi::c_void,
            dwAttribute: u32,
            pvAttribute: *mut RECT,
            cbAttribute: u32,
        ) -> i32;
    }

    const DWMWA_EXTENDED_FRAME_BOUNDS: u32 = 9;

    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.is_null() {
            return None;
        }

        // Check if window is minimized
        if IsIconic(hwnd) != 0 {
            return None;
        }

        // Get window title
        let title_len = GetWindowTextLengthW(hwnd);
        if title_len <= 0 {
            return None; // No title, can't capture by title
        }

        let mut title_buf: Vec<u16> = vec![0; (title_len + 1) as usize];
        let actual_len = GetWindowTextW(hwnd, title_buf.as_mut_ptr(), title_len + 1);
        if actual_len <= 0 {
            return None;
        }

        let title = String::from_utf16_lossy(&title_buf[..actual_len as usize]);

        // Get window bounds
        let mut rect: RECT = zeroed();
        let dwm_result = DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS,
            &mut rect,
            std::mem::size_of::<RECT>() as u32,
        );

        if dwm_result != 0 {
            if GetWindowRect(hwnd, &mut rect) == 0 {
                return None;
            }
        }

        let x = rect.left;
        let y = rect.top;
        let width = (rect.right - rect.left) as u32;
        let height = (rect.bottom - rect.top) as u32;

        // Sanity check
        if width < 10 || height < 10 || width > 10000 || height > 10000 {
            return None;
        }

        Some((title, x, y, width, height))
    }
}

#[cfg(not(target_os = "windows"))]
fn get_active_window_info() -> Option<(String, i32, i32, u32, u32)> {
    None
}

// Start FFmpeg recording of the active window only
#[tauri::command]
fn start_ffmpeg_window_recording(output_dir: String, codec: String, bitrate: String, audio_quality: String, encoder: String) -> Result<String, String> {
    // Initialize statics if needed
    let _ = FFMPEG_PROCESS.get_or_init(|| Mutex::new(None));
    let _ = FFMPEG_OUTPUT_PATH.get_or_init(|| Mutex::new(None));

    // Check if already recording
    if let Some(mutex) = FFMPEG_PROCESS.get() {
        if let Ok(guard) = mutex.lock() {
            if guard.is_some() {
                return Err("Already recording".to_string());
            }
        }
    }

    // Get active window info (title and bounds)
    let (title, x, y, width, height) = get_active_window_info()
        .ok_or("No active window found or window is minimized")?;

    // Kill any orphaned FFmpeg processes before starting
    let orphans = count_ffmpeg_processes();
    if orphans > 0 {
        println!("[FFMPEG] Found {} orphan(s) before start, killing...", orphans);
        let _ = kill_orphaned_ffmpeg();
        std::thread::sleep(std::time::Duration::from_millis(100));
    }

    // Generate output filename
    let timestamp = chrono::Local::now().format("%s").to_string();
    let extension = if codec == "mp4" { "mp4" } else { "webm" };
    let filename = format!("SC2-{}.{}", timestamp, extension);
    let output_path = PathBuf::from(&output_dir).join(&filename);
    let output_str = output_path.to_string_lossy().to_string();

    // Build FFmpeg command for window capture
    // Use region capture with window bounds (more reliable than title capture)
    let mut args = vec![
        "-y".to_string(),
        "-f".to_string(), "gdigrab".to_string(),
        "-framerate".to_string(), "30".to_string(),
        "-offset_x".to_string(), x.to_string(),
        "-offset_y".to_string(), y.to_string(),
        "-video_size".to_string(), format!("{}x{}", width, height),
        "-i".to_string(), "desktop".to_string(),
    ];

    // Add audio capture via dshow (microphone)
    let has_audio = if let Some(audio_device) = get_default_audio_device() {
        args.extend([
            "-f".to_string(), "dshow".to_string(),
            "-i".to_string(), format!("audio={}", audio_device),
        ]);
        true
    } else {
        false
    };

    // Video encoding (same as full screen recording)
    let selected_encoder = if encoder == "auto" {
        let available = detect_encoders();
        if available.contains(&"qsv".to_string()) {
            "qsv"
        } else if available.contains(&"nvenc".to_string()) {
            "nvenc"
        } else {
            "cpu"
        }
    } else {
        encoder.as_str()
    };

    if codec == "mp4" {
        match selected_encoder {
            "qsv" => {
                args.extend([
                    "-c:v".to_string(), "h264_qsv".to_string(),
                    "-preset".to_string(), "veryfast".to_string(),
                    "-global_quality".to_string(), "28".to_string(),
                    "-pix_fmt".to_string(), "nv12".to_string(),
                ]);
            }
            "nvenc" => {
                args.extend([
                    "-c:v".to_string(), "h264_nvenc".to_string(),
                    "-preset".to_string(), "p1".to_string(),
                    "-cq".to_string(), "28".to_string(),
                    "-pix_fmt".to_string(), "yuv420p".to_string(),
                ]);
            }
            _ => {
                args.extend([
                    "-c:v".to_string(), "libx264".to_string(),
                    "-preset".to_string(), "ultrafast".to_string(),
                    "-crf".to_string(), "28".to_string(),
                    "-pix_fmt".to_string(), "yuv420p".to_string(),
                ]);
            }
        }
    } else {
        args.extend([
            "-c:v".to_string(), "libvpx-vp9".to_string(),
            "-crf".to_string(), "35".to_string(),
            "-b:v".to_string(), "0".to_string(),
            "-deadline".to_string(), "realtime".to_string(),
            "-cpu-used".to_string(), "8".to_string(),
            "-row-mt".to_string(), "1".to_string(),
        ]);
    }

    // Audio encoding (simplified - use default settings)
    if has_audio {
        args.extend([
            "-af".to_string(), "highpass=f=80,lowpass=f=8000".to_string(),
            "-c:a".to_string(), "aac".to_string(),
            "-b:a".to_string(), "128k".to_string(),
        ]);
    }

    args.push(output_str.clone());

    println!("[FFMPEG WINDOW] Starting recording of window: \"{}\" at {}x{} + {}x{}", title, x, y, width, height);
    println!("[FFMPEG WINDOW] Args: {:?}", args);

    // Spawn FFmpeg process
    let child = std::process::Command::new("ffmpeg")
        .args(&args)
        .creation_flags(0x08000000) // CREATE_NO_WINDOW
        .spawn()
        .map_err(|e| format!("Failed to start FFmpeg: {}", e))?;

    // Store process and output path
    if let Some(mutex) = FFMPEG_PROCESS.get() {
        if let Ok(mut guard) = mutex.lock() {
            *guard = Some(child);
        }
    }

    if let Some(mutex) = FFMPEG_OUTPUT_PATH.get() {
        if let Ok(mut guard) = mutex.lock() {
            *guard = Some(output_str.clone());
        }
    }

    Ok(format!("Recording window \"{}\" to {}", title, output_str))
}

// Capture screenshot of the active (foreground) window only
#[tauri::command]
fn capture_active_window(output_dir: String) -> Result<String, String> {
    use screenshots::Screen;

    // Get active window bounds
    let (win_x, win_y, win_width, win_height) = get_active_window_bounds()
        .ok_or("No active window found or window is minimized")?;

    // Get all screens to find which one contains the window
    let screens = Screen::all().map_err(|e| format!("Failed to get screens: {}", e))?;

    // Find screen containing the window's top-left corner (DPI-aware)
    let screen = find_screen_for_point(&screens, win_x, win_y)
        .or_else(|| screens.first())
        .ok_or("No screens found")?;

    // Capture the full screen first
    let capture = screen.capture().map_err(|e| format!("Failed to capture screen: {}", e))?;

    // Calculate window position relative to screen
    let screen_info = screen.display_info;
    let rel_x = (win_x - screen_info.x) as u32;
    let rel_y = (win_y - screen_info.y) as u32;

    // Clamp to screen bounds to handle windows partially off-screen
    let crop_x = rel_x.min(screen_info.width);
    let crop_y = rel_y.min(screen_info.height);
    let crop_width = win_width.min(screen_info.width.saturating_sub(crop_x));
    let crop_height = win_height.min(screen_info.height.saturating_sub(crop_y));

    // Use screenshots crate's image module (0.24.x) for cropping since that's what capture() returns
    use screenshots::image::GenericImageView;
    let cropped = capture.view(crop_x, crop_y, crop_width, crop_height).to_image();

    // Generate output filename with timestamp
    let timestamp = chrono::Local::now().format("%s").to_string();
    let filename = format!("SC2-{}.png", timestamp);
    let output_path = PathBuf::from(&output_dir).join(&filename);
    let output_str = output_path.to_string_lossy().to_string();

    // Save to file using screenshots crate's image save
    use screenshots::image::ImageOutputFormat;
    let file = std::fs::File::create(&output_path).map_err(|e| format!("Failed to create file: {}", e))?;
    let mut buf_writer = std::io::BufWriter::new(file);
    cropped.write_to(&mut buf_writer, ImageOutputFormat::Png).map_err(|e| format!("Failed to save screenshot: {}", e))?;

    Ok(output_str)
}

// Capture a specific region of the screen (for region selection screenshot)
// Takes screen coordinates (x, y, width, height) and captures that region
#[tauri::command]
fn capture_region(output_dir: String, x: i32, y: i32, width: u32, height: u32) -> Result<String, String> {
    use screenshots::Screen;

    // Get all screens
    let screens = Screen::all().map_err(|e| format!("Failed to get screens: {}", e))?;

    // Find screen containing the region's top-left corner (DPI-aware)
    let screen = find_screen_for_point(&screens, x, y)
        .or_else(|| screens.first())
        .ok_or("No screens found")?;

    // Capture the full screen first
    let capture = screen.capture().map_err(|e| format!("Failed to capture screen: {}", e))?;

    // Calculate region position relative to screen
    let screen_info = screen.display_info;
    let rel_x = ((x - screen_info.x) as u32).min(screen_info.width);
    let rel_y = ((y - screen_info.y) as u32).min(screen_info.height);

    // Clamp dimensions to screen bounds
    let crop_width = width.min(screen_info.width.saturating_sub(rel_x));
    let crop_height = height.min(screen_info.height.saturating_sub(rel_y));

    // Validate dimensions
    if crop_width == 0 || crop_height == 0 {
        return Err("Invalid region dimensions".to_string());
    }

    // Use screenshots crate's image module for cropping
    use screenshots::image::GenericImageView;
    let cropped = capture.view(rel_x, rel_y, crop_width, crop_height).to_image();

    // Generate output filename with timestamp
    let timestamp = chrono::Local::now().format("%s").to_string();
    let filename = format!("SC2-{}.png", timestamp);
    let output_path = PathBuf::from(&output_dir).join(&filename);
    let output_str = output_path.to_string_lossy().to_string();

    // Save to file
    use screenshots::image::ImageOutputFormat;
    let file = std::fs::File::create(&output_path).map_err(|e| format!("Failed to create file: {}", e))?;
    let mut buf_writer = std::io::BufWriter::new(file);
    cropped.write_to(&mut buf_writer, ImageOutputFormat::Png).map_err(|e| format!("Failed to save screenshot: {}", e))?;

    Ok(output_str)
}

// Capture screenshot info - returned to JS for region selection
#[derive(Clone, serde::Serialize)]
struct RegionSelectScreenshot {
    path: String,
    monitor_x: i32,  // Monitor's X offset (for coordinate conversion)
    monitor_y: i32,  // Monitor's Y offset (for coordinate conversion)
}

// Capture screenshot of monitor where cursor is located and save to temp file
// Returns the path, monitor offset so JS can convert coordinates correctly
// Used for region selection - "freeze" the screen before showing overlay
fn capture_screenshot_to_temp() -> Result<RegionSelectScreenshot, String> {
    use screenshots::Screen;

    // Get all screens
    let screens = Screen::all().map_err(|e| format!("Failed to get screens: {}", e))?;

    // Find screen containing cursor (DPI-aware via MonitorFromPoint)
    let screen = find_cursor_screen(&screens)
        .or_else(|| screens.first())
        .ok_or("No screens found")?;

    // Get monitor offset for coordinate conversion
    let monitor_x = screen.display_info.x;
    let monitor_y = screen.display_info.y;

    // Capture screenshot - this is instant using native DirectX capture
    let capture = screen.capture().map_err(|e| format!("Failed to capture screen: {}", e))?;

    // Save to temp file
    let temp_dir = std::env::temp_dir();
    let timestamp = chrono::Local::now().format("%s").to_string();
    let temp_path = temp_dir.join(format!("screencast2-region-select-{}.png", timestamp));
    let temp_path_str = temp_path.to_string_lossy().to_string();

    capture.save(&temp_path).map_err(|e| format!("Failed to save temp screenshot: {}", e))?;

    Ok(RegionSelectScreenshot {
        path: temp_path_str,
        monitor_x,
        monitor_y,
    })
}

// Crop an existing screenshot file to the specified region
// Used for region selection - crops the "frozen" screenshot that was captured when hotkey was pressed
#[tauri::command]
fn crop_screenshot(source_path: String, output_dir: String, x: u32, y: u32, width: u32, height: u32) -> Result<String, String> {
    use screenshots::image::GenericImageView;

    // Open the source image
    let img = screenshots::image::open(&source_path)
        .map_err(|e| format!("Failed to open source image: {}", e))?;

    // Get image dimensions
    let (img_width, img_height) = img.dimensions();

    // Clamp coordinates to image bounds
    let crop_x = x.min(img_width);
    let crop_y = y.min(img_height);
    let crop_width = width.min(img_width - crop_x);
    let crop_height = height.min(img_height - crop_y);

    // Validate dimensions
    if crop_width == 0 || crop_height == 0 {
        return Err("Invalid crop dimensions".to_string());
    }

    // Crop the image
    let cropped = img.view(crop_x, crop_y, crop_width, crop_height).to_image();

    // Generate output filename with timestamp
    let timestamp = chrono::Local::now().format("%s").to_string();
    let filename = format!("SC2-{}.png", timestamp);
    let output_path = PathBuf::from(&output_dir).join(&filename);
    let output_str = output_path.to_string_lossy().to_string();

    // Save to file
    use screenshots::image::ImageOutputFormat;
    let file = std::fs::File::create(&output_path).map_err(|e| format!("Failed to create file: {}", e))?;
    let mut buf_writer = std::io::BufWriter::new(file);
    cropped.write_to(&mut buf_writer, ImageOutputFormat::Png).map_err(|e| format!("Failed to save cropped screenshot: {}", e))?;

    // Clean up the temp file
    let _ = std::fs::remove_file(&source_path);

    Ok(output_str)
}

// Data sent to overlay window for initialization
#[derive(Clone, serde::Serialize)]
struct OverlayInitData {
    path: String,
    monitor_x: i32,
    monitor_y: i32,
    mode: String, // "save" or "edit"
}

// Create a fullscreen transparent overlay window for region selection
// This window appears OVER the screen while the main app stays hidden
fn create_region_overlay(handle: &AppHandle, screenshot_info: RegionSelectScreenshot, mode: &str) -> Result<(), String> {
    // For Windows, get the monitor info to position the overlay correctly
    let screen_width: u32;
    let screen_height: u32;

    #[cfg(target_os = "windows")]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXSCREEN, SM_CYSCREEN};
        unsafe {
            screen_width = GetSystemMetrics(SM_CXSCREEN) as u32;
            screen_height = GetSystemMetrics(SM_CYSCREEN) as u32;
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        screen_width = 1920;
        screen_height = 1080;
    }

    // Read screenshot file and convert to base64
    let screenshot_bytes = std::fs::read(&screenshot_info.path)
        .map_err(|e| format!("Failed to read screenshot: {}", e))?;
    use base64::Engine;
    let base64_data = base64::engine::general_purpose::STANDARD.encode(&screenshot_bytes);
    let data_url = format!("data:image/png;base64,{}", base64_data);

    // Create the overlay window (no URL params needed, we'll inject data via eval)
    let overlay_window = WebviewWindowBuilder::new(
        handle,
        "region-overlay",
        tauri::WebviewUrl::App(std::path::PathBuf::from("region-overlay.html"))
    )
    .title("Select Region")
    .inner_size(screen_width as f64, screen_height as f64)
    .position(screenshot_info.monitor_x as f64, screenshot_info.monitor_y as f64)
    .fullscreen(true)
    .transparent(true)
    .decorations(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .focused(true)
    .build()
    .map_err(|e| format!("Failed to create overlay window: {}", e))?;

    // Give window time to load
    std::thread::sleep(std::time::Duration::from_millis(300));

    // Inject the data directly via JavaScript eval
    let js_code = format!(
        r#"
        window.OVERLAY_DATA = {{
            screenshotPath: "{}",
            dataUrl: "{}",
            monitorX: {},
            monitorY: {},
            mode: "{}"
        }};
        if (typeof initOverlay === 'function') {{
            initOverlay();
        }} else {{
            document.body.style.backgroundImage = 'url(' + window.OVERLAY_DATA.dataUrl + ')';
        }}
        "#,
        screenshot_info.path.replace("\\", "\\\\").replace("\"", "\\\""),
        data_url,
        screenshot_info.monitor_x,
        screenshot_info.monitor_y,
        mode
    );
    let _ = overlay_window.eval(&js_code);

    // Force the overlay window to the foreground
    force_window_foreground(&overlay_window);

    // Since Tauri IPC isn't available in the overlay window, we need to poll for results
    // The JS stores results in window.OVERLAY_RESULT which we read via eval
    let handle_clone = handle.clone();

    std::thread::spawn(move || {
        log_debug("Region overlay: Polling thread started");

        // Poll for result every 100ms, timeout after 60 seconds
        for poll_count in 0..600 {
            std::thread::sleep(std::time::Duration::from_millis(100));

            // Check if overlay window still exists
            let overlay = match handle_clone.get_webview_window("region-overlay") {
                Some(w) => w,
                None => {
                    log_debug("Region overlay: Window closed externally");
                    return;
                }
            };

            // JS sets document.title directly in safeEmit() with format: RESULT:event:json
            // We just need to poll and read the title
            if let Ok(title) = overlay.title() {
                // Log every 10 polls (1 second) to avoid spam
                if poll_count % 10 == 0 {
                    let title_preview = if title.len() > 50 { format!("{}...", &title[..50]) } else { title.clone() };
                    log_debug(&format!("Region overlay: Poll #{}, title = '{}'", poll_count, title_preview));
                }

                if title.starts_with("RESULT:") {
                    log_debug("Region overlay: Got result signal!");
                    let parts: Vec<&str> = title.splitn(3, ':').collect();
                    if parts.len() >= 3 {
                        let event_name = parts[1];
                        let data_json = parts[2];
                        log_debug(&format!("Region overlay: event={}, data_len={}", event_name, data_json.len()));

                        // Close the overlay first
                        let _ = overlay.close();
                        log_debug("Region overlay: Closed overlay window");

                        if event_name == "overlay-complete" {
                            // Parse the data and emit the event
                            match serde_json::from_str::<serde_json::Value>(data_json) {
                                Ok(data) => {
                                    log_debug("Region overlay: Emitting overlay-complete");
                                    let _ = handle_clone.emit("overlay-complete", data);
                                }
                                Err(e) => {
                                    log_debug(&format!("Region overlay: Failed to parse JSON: {}", e));
                                }
                            }
                        } else if event_name == "overlay-cancel" {
                            log_debug("Region overlay: Emitting overlay-cancel");
                            let _ = handle_clone.emit("overlay-cancel", serde_json::json!({}));
                        }
                        return;
                    }
                }
            }
        }

        // Timeout - close overlay and treat as cancel
        log_debug("Region overlay: Timeout after 60 seconds");
        if let Some(overlay) = handle_clone.get_webview_window("region-overlay") {
            let _ = overlay.close();
        }
    });

    Ok(())
}

#[tauri::command]
async fn fix_video_seeking(path: String) -> Result<bool, String> {
    // Run FFmpeg to remux the video and add proper seeking metadata (Cues)
    // This makes the video seekable in VLC and other players

    let temp_path = format!("{}.tmp.webm", &path);

    // Try to run FFmpeg
    let result = std::process::Command::new("ffmpeg")
        .args([
            "-y",           // Overwrite output
            "-i", &path,    // Input file
            "-c", "copy",   // Copy streams without re-encoding
            &temp_path      // Output to temp file
        ])
        .output();

    match result {
        Ok(output) => {
            if output.status.success() {
                // Replace original with fixed file
                if std::fs::remove_file(&path).is_ok() {
                    if std::fs::rename(&temp_path, &path).is_ok() {
                        return Ok(true);
                    }
                }
                // Cleanup temp if rename failed
                let _ = std::fs::remove_file(&temp_path);
                Ok(false)
            } else {
                // FFmpeg failed, cleanup temp
                let _ = std::fs::remove_file(&temp_path);
                Ok(false)
            }
        }
        Err(_) => {
            // FFmpeg not installed
            Ok(false)
        }
    }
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
                force_window_foreground(&w);
            }
        }))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            set_recording_state,
            get_recording_state,
            show_tray_success,
            bring_to_foreground,
            open_folder,
            open_file,
            get_version,
            read_file_bytes,
            write_file_bytes,
            get_file_size,
            delete_file,
            get_default_save_dir,
            copy_file_to_clipboard,
            copy_text_to_clipboard,
            fix_video_seeking,
            write_log,
            get_log_path_cmd,
            get_persistent_value,
            set_persistent_value,
            check_ffmpeg,
            install_ffmpeg,
            detect_encoders,
            detect_encoder_codecs,
            detect_webcams,
            start_ffmpeg_recording,
            start_ffmpeg_window_recording,
            stop_ffmpeg_recording,
            pause_ffmpeg_recording,
            resume_ffmpeg_recording,
            is_ffmpeg_recording,
            is_ffmpeg_paused,
            capture_screenshot,
            capture_active_window,
            capture_region,
            crop_screenshot,
            read_settings,
            write_settings,
            get_settings_path_string,
            get_video_duration,
            compress_video,
            copy_file,
            rename_file,
            trim_video,
            multi_cut_video,
            apply_video_overlays,
            export_video_with_edits,
            detect_silence,
            kill_orphaned_ffmpeg
        ])
        .setup(|app| {
            // Cleanup any orphaned FFmpeg processes from previous crashes
            cleanup_orphaned_ffmpeg_on_startup();

            let handle = app.handle().clone();

            // Build tray menu
            let menu = build_tray_menu(&handle, false)?;

            // Create tray with default app icon
            let handle_for_tray = app.handle().clone();
            let _tray = TrayIconBuilder::with_id("main")
                .icon(app.default_window_icon().unwrap().clone())
                .menu(&menu)
                .tooltip("Screencast2")
                .on_tray_icon_event(move |_tray, event| {
                    match event {
                        // Single click on tray icon shows and focuses main window
                        TrayIconEvent::Click { button: MouseButton::Left, .. } => {
                            if let Some(w) = handle_for_tray.get_webview_window("main") {
                                force_window_foreground(&w);
                            }
                        }
                        // Double-click toggles FFmpeg recording
                        TrayIconEvent::DoubleClick { button: MouseButton::Left, .. } => {
                            let _ = handle_for_tray.emit("quick-record", ());
                        }
                        _ => {}
                    }
                })
                .on_menu_event(move |app, event| {
                    match event.id.as_ref() {
                        "quit" => {
                            release_lock();
                            app.exit(0);
                        }
                        "show" => {
                            if let Some(w) = app.get_webview_window("main") {
                                force_window_foreground(&w);
                            }
                        }
                        "toggle" => {
                            // Emit event to frontend to toggle FFmpeg recording (primary mode)
                            let _ = app.emit("toggle-recording", ());
                        }
                        "pause_recording" => {
                            // Emit event to frontend to toggle pause/resume
                            let _ = app.emit("pause-recording", ());
                        }
                        "restart_recording" => {
                            // Emit event to frontend to restart recording
                            let _ = app.emit("restart-recording", ());
                        }
                        "cancel_recording" => {
                            // Emit event to frontend to cancel recording
                            let _ = app.emit("cancel-recording", ());
                        }
                        "settings" => {
                            // Bring window to foreground first
                            if let Some(w) = app.get_webview_window("main") {
                                force_window_foreground(&w);
                            }
                            let _ = app.emit("open-settings", ());
                        }
                        "kill_ffmpeg" => {
                            // Kill any stuck FFmpeg processes
                            match kill_orphaned_ffmpeg() {
                                Ok(count) => {
                                    if count > 0 {
                                        println!("[TRAY] Killed {} FFmpeg process(es)", count);
                                    } else {
                                        println!("[TRAY] No FFmpeg processes found");
                                    }
                                }
                                Err(e) => {
                                    println!("[TRAY] Error killing FFmpeg: {}", e);
                                }
                            }
                        }
                        "restart" => {
                            release_lock();
                            app.restart();
                        }
                        _ => {}
                    }
                })
                .build(app)?;

            // Register global hotkey (Ctrl+Alt+R) - toggle FFmpeg recording (full screen)
            let quick_shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyR);
            let handle_for_quick = app.handle().clone();

            app.global_shortcut().on_shortcut(quick_shortcut, move |_app, _shortcut, event| {
                // Only fire on key press, not release
                if event.state == ShortcutState::Pressed {
                    let _ = handle_for_quick.emit("quick-record", ());
                }
            })?;

            // TEMPORARILY DISABLED - Ctrl+Alt+Shift+R shortcut causing crash on some systems
            // TODO: Investigate why this shortcut registration fails
            // let window_record_shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT | Modifiers::SHIFT), Code::KeyR);
            // let handle_for_window_record = app.handle().clone();
            // app.global_shortcut().on_shortcut(window_record_shortcut, move |_app, _shortcut, event| {
            //     if event.state == ShortcutState::Pressed {
            //         let _ = handle_for_window_record.emit("quick-record-window", ());
            //     }
            // })?;

            // Register global hotkey (Ctrl+Alt+S) - take screenshot
            let screenshot_shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyS);
            let handle_for_screenshot = app.handle().clone();

            app.global_shortcut().on_shortcut(screenshot_shortcut, move |_app, _shortcut, event| {
                // Only fire on key press, not release
                if event.state == ShortcutState::Pressed {
                    let _ = handle_for_screenshot.emit("quick-screenshot", ());
                }
            })?;

            // Register global hotkey (Ctrl+Alt+D) - take screenshot and open editor
            let screenshot_edit_shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyD);
            let handle_for_screenshot_edit = app.handle().clone();

            app.global_shortcut().on_shortcut(screenshot_edit_shortcut, move |_app, _shortcut, event| {
                // Only fire on key press, not release
                if event.state == ShortcutState::Pressed {
                    // Bring window to foreground and maximize it
                    if let Some(w) = handle_for_screenshot_edit.get_webview_window("main") {
                        force_window_foreground(&w);
                        let _ = w.maximize();
                    }
                    let _ = handle_for_screenshot_edit.emit("screenshot-and-edit", ());
                }
            })?;

            // Register global hotkey (Ctrl+Alt+F) - take screenshot and copy file to clipboard
            // This is handled DIRECTLY in Rust to be instant - doesn't wait for JS event loop
            let screenshot_copy_shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyF);
            let handle_for_screenshot_copy = app.handle().clone();

            app.global_shortcut().on_shortcut(screenshot_copy_shortcut, move |_app, _shortcut, event| {
                // Only fire on key press, not release
                if event.state == ShortcutState::Pressed {
                    let handle = handle_for_screenshot_copy.clone();

                    // Do the critical work directly in Rust - instant, no JS delay
                    std::thread::spawn(move || {
                        // Get save location from settings (or use default)
                        let output_dir = get_save_location_from_settings();

                        // Capture screenshot
                        match capture_screenshot(output_dir) {
                            Ok(screenshot_path) => {
                                // Copy file to clipboard immediately
                                if let Err(e) = copy_file_to_clipboard(screenshot_path.clone()) {
                                    eprintln!("Failed to copy to clipboard: {}", e);
                                }

                                // Show tray success icon
                                show_tray_success(handle.clone());

                                // Emit event for UI update (non-blocking, JS can be slow)
                                let _ = handle.emit("screenshot-captured", screenshot_path);
                            }
                            Err(e) => {
                                eprintln!("Screenshot capture failed: {}", e);
                            }
                        }
                    });
                }
            })?;

            // Register global hotkey (Ctrl+Alt+W) - capture active window screenshot and open editor
            // IMPORTANT: Must capture BEFORE bringing window to foreground, otherwise we capture Screencast2 itself!
            let active_window_shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyW);
            let handle_for_active_window = app.handle().clone();

            app.global_shortcut().on_shortcut(active_window_shortcut, move |_app, _shortcut, event| {
                // Only fire on key press, not release
                if event.state == ShortcutState::Pressed {
                    let handle = handle_for_active_window.clone();

                    std::thread::spawn(move || {
                        // Get save location from settings (or use default)
                        let output_dir = get_save_location_from_settings();

                        // FIRST: Capture active window screenshot BEFORE bringing window to foreground
                        // This ensures we capture the user's target window, not Screencast2
                        match capture_active_window(output_dir) {
                            Ok(screenshot_path) => {
                                // Copy file to clipboard immediately
                                if let Err(e) = copy_file_to_clipboard(screenshot_path.clone()) {
                                    eprintln!("Failed to copy to clipboard: {}", e);
                                }

                                // Show tray success icon
                                show_tray_success(handle.clone());

                                // NOW bring window to foreground and maximize (after capture is done)
                                if let Some(w) = handle.get_webview_window("main") {
                                    force_window_foreground(&w);
                                    let _ = w.maximize();
                                }

                                // Emit event with screenshot path so JS can open editor
                                let _ = handle.emit("active-window-screenshot-captured", screenshot_path);
                            }
                            Err(e) => {
                                eprintln!("Active window screenshot failed: {}", e);
                            }
                        }
                    });
                }
            })?;

            // Register global hotkey (Ctrl+Alt+E) - capture active window and copy to clipboard only (no upload)
            let active_window_copy_shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyE);
            let handle_for_active_window_copy = app.handle().clone();

            app.global_shortcut().on_shortcut(active_window_copy_shortcut, move |_app, _shortcut, event| {
                // Only fire on key press, not release
                if event.state == ShortcutState::Pressed {
                    let _ = handle_for_active_window_copy.emit("active-window-copy", ());
                }
            })?;

            // Register global hotkey (Ctrl+Alt+Q) - capture active window, upload to Cloudflare, copy URL
            // IMPORTANT: Must capture BEFORE bringing window to foreground, otherwise we capture Screencast2 itself!
            let active_window_upload_shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyQ);
            let handle_for_active_window_upload = app.handle().clone();

            app.global_shortcut().on_shortcut(active_window_upload_shortcut, move |_app, _shortcut, event| {
                // Only fire on key press, not release
                if event.state == ShortcutState::Pressed {
                    let handle = handle_for_active_window_upload.clone();

                    std::thread::spawn(move || {
                        // Get save location from settings (or use default)
                        let output_dir = get_save_location_from_settings();

                        // FIRST: Capture active window screenshot BEFORE bringing window to foreground
                        // This ensures we capture the user's target window, not Screencast2
                        match capture_active_window(output_dir) {
                            Ok(screenshot_path) => {
                                // Copy file to clipboard immediately (will be overwritten by URL after upload)
                                if let Err(e) = copy_file_to_clipboard(screenshot_path.clone()) {
                                    eprintln!("Failed to copy to clipboard: {}", e);
                                }

                                // Show tray success icon
                                show_tray_success(handle.clone());

                                // Emit event with screenshot path so JS can upload to Cloudflare and copy URL
                                let _ = handle.emit("active-window-upload", screenshot_path);
                            }
                            Err(e) => {
                                eprintln!("Active window screenshot failed: {}", e);
                            }
                        }
                    });
                }
            })?;

            // Register global hotkey (Ctrl+Alt+A) - region selection screenshot
            // Creates a separate fullscreen transparent overlay window for selection
            // Main app stays HIDDEN until selection is complete
            let region_select_shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyA);
            let handle_for_region_select = app.handle().clone();

            app.global_shortcut().on_shortcut(region_select_shortcut, move |_app, _shortcut, event| {
                if event.state == ShortcutState::Pressed {
                    let handle = handle_for_region_select.clone();

                    std::thread::spawn(move || {
                        // STEP 1: Capture screenshot to temp file (FREEZE THE SCREEN)
                        match capture_screenshot_to_temp() {
                            Ok(screenshot_info) => {
                                // STEP 2: Create separate overlay window (main app stays hidden)
                                if let Err(e) = create_region_overlay(&handle, screenshot_info, "save") {
                                    eprintln!("Region selection: Failed to create overlay: {}", e);
                                }
                            }
                            Err(e) => {
                                eprintln!("Region selection: Failed to capture temp screenshot: {}", e);
                            }
                        }
                    });
                }
            })?;

            // Register global hotkey (Ctrl+Alt+Z) - region selection + open editor
            // Same as Ctrl+Alt+A but opens the screenshot editor after capture
            let region_edit_shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyZ);
            let handle_for_region_edit = app.handle().clone();

            app.global_shortcut().on_shortcut(region_edit_shortcut, move |_app, _shortcut, event| {
                if event.state == ShortcutState::Pressed {
                    let handle = handle_for_region_edit.clone();

                    std::thread::spawn(move || {
                        match capture_screenshot_to_temp() {
                            Ok(screenshot_info) => {
                                // Create overlay with "edit" mode
                                if let Err(e) = create_region_overlay(&handle, screenshot_info, "edit") {
                                    eprintln!("Region selection + edit: Failed to create overlay: {}", e);
                                }
                            }
                            Err(e) => {
                                eprintln!("Region selection + edit: Failed to capture temp screenshot: {}", e);
                            }
                        }
                    });
                }
            })?;

            // Listen for overlay-cancel event (user pressed ESC or clicked without selection)
            let handle_for_cancel = app.handle().clone();
            app.listen("overlay-cancel", move |_event| {
                // Close the overlay window
                if let Some(overlay) = handle_for_cancel.get_webview_window("region-overlay") {
                    let _ = overlay.close();
                }
            });

            // Listen for overlay-complete event (user completed region selection)
            let handle_for_complete = app.handle().clone();
            app.listen("overlay-complete", move |event| {
                // Parse the selection data from JSON payload
                if let Ok(payload) = serde_json::from_str::<serde_json::Value>(event.payload()) {
                    let x = payload.get("x").and_then(|v| v.as_i64()).unwrap_or(0) as u32;
                    let y = payload.get("y").and_then(|v| v.as_i64()).unwrap_or(0) as u32;
                    let width = payload.get("width").and_then(|v| v.as_i64()).unwrap_or(0) as u32;
                    let height = payload.get("height").and_then(|v| v.as_i64()).unwrap_or(0) as u32;
                    let mode = payload.get("mode").and_then(|v| v.as_str()).unwrap_or("save").to_string();
                    let screenshot_path = payload.get("screenshotPath").and_then(|v| v.as_str()).unwrap_or("").to_string();

                    // Close the overlay window
                    if let Some(overlay) = handle_for_complete.get_webview_window("region-overlay") {
                        let _ = overlay.close();
                    }

                    // Get save location from app's path or use default
                    let save_dir = handle_for_complete.path().picture_dir()
                        .unwrap_or_else(|_| PathBuf::from("."))
                        .join("Screencast2");

                    // Create directory if it doesn't exist
                    let _ = std::fs::create_dir_all(&save_dir);
                    let save_dir_str = save_dir.to_string_lossy().to_string();

                    // Crop the screenshot (this also cleans up the temp file)
                    match crop_screenshot(screenshot_path, save_dir_str, x, y, width, height) {
                        Ok(cropped_path) => {
                            // Send result to main app
                            #[derive(Clone, serde::Serialize)]
                            struct RegionCaptureResult {
                                path: String,
                                mode: String,
                            }

                            let result = RegionCaptureResult {
                                path: cropped_path,
                                mode: mode.clone()
                            };

                            // Bring main window to foreground
                            if let Some(w) = handle_for_complete.get_webview_window("main") {
                                force_window_foreground(&w);
                                let _ = w.maximize();
                            }

                            // Wait for window to be ready
                            std::thread::sleep(std::time::Duration::from_millis(150));

                            // Emit the appropriate event based on mode
                            if mode == "edit" {
                                let _ = handle_for_complete.emit("region-capture-and-edit", result);
                            } else {
                                let _ = handle_for_complete.emit("region-capture-complete", result);
                            }
                        }
                        Err(e) => {
                            eprintln!("Failed to crop region screenshot: {}", e);
                        }
                    }
                }
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                // Only minimize to tray for the main window
                // Other windows (like overlay) should close normally
                if window.label() == "main" {
                    // Use native Windows API to hide - Tauri's window.hide() can silently fail
                    #[cfg(target_os = "windows")]
                    {
                        use windows_sys::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_HIDE};
                        if let Ok(hwnd) = window.hwnd() {
                            let hwnd = hwnd.0 as windows_sys::Win32::Foundation::HWND;
                            unsafe { ShowWindow(hwnd, SW_HIDE); }
                        }
                    }
                    #[cfg(not(target_os = "windows"))]
                    {
                        let _ = window.hide();
                    }
                    api.prevent_close();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error building app")
        .run(|_app, _event| {
            // Window close handling is done via .on_window_event() above
        });
}
