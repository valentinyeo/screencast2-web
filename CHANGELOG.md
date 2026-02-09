# Changelog

All notable changes to Screencast 2 will be documented in this file.

## [0.1.182] - 2026-02-09

### Added
- **Website: Video editor** — browser-based video cutting/trimming using ffmpeg.wasm (SC2-124)
  - Mark cut zones on timeline, preview with cuts skipped, save back to R2
  - Keyboard shortcuts: I/O (mark), Space (play/pause), Ctrl+Z (undo), Ctrl+S (save)
  - Edit buttons added to video page and admin dashboard
- **Website: Server-side AI processing** — transcription, title, and summary generation (SC2-125)
  - New `/api/process` endpoint using Groq Whisper + OpenRouter (Gemini 3 Flash)
  - Auto-triggers on upload when no local transcript exists
  - Process/Reprocess buttons in admin dashboard
- **Website: Smart scene detection** — AI-powered scene segmentation with copy buttons (SC2-126)
  - Scenes tab on video page with title, summary, transcript per scene
  - Copy button per scene for structured AI-ready bundles
  - Client-side screenshot capture at scene keyframes

### Changed
- **Website: Admin grid layout** — compact YouTube/Loom-style thumbnail grid (SC2-127)
  - Fixed 240px card width, hover-only action buttons
  - Same-tab navigation, auto-detect grid view on desktop

## [0.1.181] - 2026-02-08

### Fixed
- **Screenshot: Fix wrong monitor capture on multi-monitor setups with DPI scaling**
  - Used Windows `MonitorFromPoint` API for DPI-aware monitor detection
  - Old code compared logical cursor coords against physical pixel dimensions, causing wrong monitor match
  - Affects all screenshot hotkeys: Ctrl+Alt+S, Ctrl+Alt+A, Ctrl+Alt+F, Ctrl+Alt+W, Ctrl+Alt+D

## [0.1.180] - 2026-02-05

### Added
- **Settings diagnostics** (SC2-123)
  - Settings file path now shown in AI Features section
  - "Open Folder" button to navigate to settings directory
  - "Verify Now" button to check if API keys are saved correctly
  - Debug logging in autoProcessVideo() shows settings source and key presence

### Fixed
- **Local path display** (SC2-114)
  - Video and screenshot detail pages now show local file path
  - Click path to open folder in Explorer with file selected
  - Copy button to copy path to clipboard

## [0.1.179] - 2026-02-04

### Fixed
- **Close to tray: Use native Windows API**
  - Replaced Tauri's `window.hide()` with direct `ShowWindow(hwnd, SW_HIDE)` call
  - Tauri's hide was silently failing, causing X button to do nothing

## [0.1.177] - 2026-02-02

### Fixed
- **Region selection: File-based logging** (SC2-107)
  - Added log_debug() function that writes to logs.txt
  - Logs are now readable via Local Helper MCP

## [0.1.176] - 2026-02-02

### Fixed
- **Region selection: JS sets title directly** (SC2-107)
  - safeEmit() now directly sets document.title with result data
  - Added detailed Rust logging for debugging via Windows logs
  - Simplified polling - removed redundant eval() call

## [0.1.175] - 2026-02-02

### Fixed
- **Region selection completion now works** (SC2-107)
  - Added polling mechanism to read overlay results via window title
  - Rust polls for OVERLAY_RESULT and emits events to complete the flow
  - Selection box draws correctly and completes on mouse release

## [0.1.174] - 2026-02-01

### Fixed
- **Region selection overlay complete rewrite** (SC2-107)
  - Root cause: Tauri API (`window.__TAURI__`) not injected into overlay window
  - New approach: Rust reads screenshot as base64, injects via `eval()`
  - No longer depends on Tauri IPC for background image
  - Debug panel shows initialization status
  - Mouse events work without Tauri (pure JS)

## [0.1.169] - 2026-02-01

### Fixed
- **Close to tray now works properly** (SC2-122)
  - Added window label check to only hide main window (not overlay windows)
  - Added error logging for hide failures to help debug issues
  - Overlay windows can now close normally instead of just hiding

## [0.1.168] - 2026-02-01

### Added
- **Separate overlay window for region selection** (SC2-109)
  - Ctrl+Alt+A/Z now use a transparent fullscreen overlay
  - Main app stays hidden until selection is complete (like Windows Snipping Tool)

### Fixed
- **Open in Browser button now works** (SC2-120)
  - Replaced window.open() with Tauri openUrl() in 4 locations
  - External URLs now properly open in system browser
- **Edited screenshots show updated version** (SC2-121)
  - Added cache-busting to Cloudflare URLs when displaying edited screenshots
  - No more stale cached images after editing

## [0.1.167] - 2026-02-01

### Added
- **V shortcut: Toggle Grid/List view** (SC2-119)
  - Press V in gallery to toggle between Grid and List view
  - Resolves conflict with Ctrl+1/2 which is used for tab switching
- **O shortcut: Open video file**
  - Press O in video detail to open the local file in default player

### Changed
- **Removed sidebar Edit tab** (SC2-117)
  - Video editing is now fullscreen-only via E key
  - Cleaner UI, consistent with screenshot workflow
- **Admin page full-width** (SC2-30)
  - Grid view no longer constrained to 1100px max-width
- **Admin page 1.3x playback on thumbnails** (SC2-62)
  - Video thumbnails play at 1.3x speed on hover

### Fixed
- **Delete Everywhere now verifies R2 deletion** (SC2-118)
  - API checks files are actually deleted before returning success
  - Frontend throws error if Cloudflare delete fails
  - No more silent failures leaving orphan cloud files
- **Region selection WebView timing**
  - Added 150ms delay for WebView to wake from suspension
  - Fixes race condition when app was minimized to tray

## [0.1.166] - 2026-01-31

### Added
- **Ctrl+Alt+Z: Region selection → open editor** (SC2-109)
  - Capture a region and immediately open it in the screenshot editor
- **Freehand draw tool in screenshot editor** (SC2-110)
  - Press D to switch to draw mode, sketch freely with mouse
- **Arrow key navigation in gallery** (SC2-113)
  - Use ↑/↓ arrow keys (same as j/k) to navigate items

### Fixed
- **System-wide region selection** (SC2-107)
  - Region selection now works regardless of which window is focused
  - Uses screen freeze approach for reliable capture
- **Keyframes persist across app restarts** (SC2-105)
  - Keyframes now stored in IndexedDB (localStorage had quota issues)
  - Keyframes available for upload even after closing/reopening app
- **Normalized keyboard shortcuts** (SC2-112)
  - E: Open editor (all views)
  - F: Copy file to clipboard (all views)
  - Removed Ctrl+C for copy file (use F instead)

## [0.1.165] - 2026-01-31

### Added
- **Region selection screenshot (Ctrl+Alt+A)** (SC2-107)
  - Snipping Tool replacement - select any region of the screen
  - Draws selection rectangle with live preview
  - Press Escape to cancel

## [0.1.164] - 2026-01-31

### Added
- **E key shortcut for screenshot editor**
  - Press E when a screenshot is selected to open the editor

### Fixed
- **Editor window focus**
  - Screenshot editor now brings window to foreground and maximizes when opened

## [0.1.163] - 2026-01-31

### Fixed
- **Fix app crash on startup**
  - Temporarily disabled Ctrl+Alt+Shift+R shortcut causing crashes
  - Investigating global shortcut registration issue with Modifiers::SHIFT

## [0.1.162] - 2026-01-31

### Fixed
- **Close-to-tray using Tauri 2 pattern** (SC2-90)
  - Migrated from .run() callback to .on_window_event() in Builder chain
  - Fixed lock file release on quit - app can now restart from Start menu

- **Keyframes upload to Cloudflare** (SC2-105)
  - Keyframes now included in video metadata when uploading
  - Website displays keyframes timeline for uploaded videos

## [0.1.161] - 2026-01-30

### Added
- **Active window recording** (SC2-99)
  - Ctrl+Alt+Shift+R records only the currently active window
  - Uses FFmpeg gdigrab with window title targeting

- **Webcam overlay (PiP)** (SC2-100)
  - Loom-style circular webcam overlay in bottom-right corner
  - Enable in Settings → General → Camera Overlay
  - Webcam detection and device selection

- **Tab navigation** (SC2-98)
  - Tab+Shift jumps between Videos/Screenshots tabs

### Fixed
- **Imported video transcription** (SC2-103)
  - Transcribe button now works during background compression
  - Uses tempPath for files still being compressed

- **Admin view sync** (SC2-101)
  - Synced button labels with desktop app (Open, Link, Delete)
  - Added Open button to admin video/screenshot views

- **Filler word detection** (SC2-95, SC2-96)
  - Improved reliability and error handling
  - Better detection of common filler words

- **Silence removal** (SC2-94)
  - Fixed silence detection edge cases

- **Edit tab reorganization** (SC2-93)
  - Moved fullscreen button to actions, kept AI cleanup in sidebar

- **Screenshot sync** (SC2-97)
  - Fixed edited screenshots not syncing to Cloudflare

- **Edit button in list view** (SC2-92)
  - Added edit button to video/screenshot grid and list views

## [0.1.160] - 2026-01-30

### Added
- **Auto-open screenshot** (SC2-89)
  - Screenshots now auto-navigate to show the captured image immediately
  - Works for all screenshot hotkeys: Ctrl+Alt+S/F/E/Q

### Fixed
- **Close to tray restored** (SC2-90)
  - Clicking X minimizes to system tray again (instead of closing app)
  - Fixed window label matching issue in Tauri 2.x

- **Non-blocking video import** (SC2-86)
  - Imported videos appear in gallery immediately
  - Compression runs in background without freezing UI
  - Fixed copy_file parameter mismatch

- **Settings keyboard navigation** (SC2-81)
  - j/k navigation now focuses first control in each tab
  - Tab/Shift+Tab cycles through settings controls

## [0.1.159] - 2026-01-30

### Added
- **Dynamic codec options** (SC2-69)
  - Video codec dropdown now shows only codecs supported by your GPU
  - Labels indicate GPU acceleration: "AV1 (GPU accelerated)"
  - Info message when codec will use CPU fallback

- **Settings keyboard shortcuts** (SC2-81)
  - Ctrl+, opens Settings from anywhere
  - j/k navigates through Settings tabs

### Fixed
- **20-second startup freeze** (SC2-85)
  - FFmpeg detection, mic enumeration, encoder detection all deferred
  - Encoder results cached for 24 hours (↻ Refresh button to re-detect)
  - UI renders immediately, operations run in background

## [0.1.158] - 2026-01-30

### Added
- **Fullscreen video editor** (SC2-76)
  - Visual timeline with scrubbing and playhead
  - Multi-segment cuts with I/O keys (mark start/end)
  - E key opens editor from video detail view
  - Full keyboard controls: Space/K pause, J/L seek, Delete cut

- **F key file copy shortcut** (SC2-82)
  - Works in grid view, video detail, and screenshot views
  - Consistent behavior: F = copy file to clipboard

- **Delete Everywhere as default** (SC2-78)
  - Delete key on cards now removes from local AND Cloudflare
  - Detail views still have separate buttons for granular control

### Fixed
- **Shortcuts documentation** (SC2-83)
  - Grouped by category: Recording, Screenshots (Full), Screenshots (Window)
  - Clear color-coded badges: red=record, blue=URL, purple=editor, green=file

## [0.1.157] - 2026-01-30

### Added
- **Ctrl+Enter save shortcut** (SC2-80)
  - Works in screenshot editor (same as Ctrl+S)
  - Works in video edit tab to trigger trim
  - Consistent save shortcut across both editors

- **ESC key navigation** (SC2-79)
  - Pressing ESC on video detail page returns to video list
  - Pressing ESC on screenshot detail page returns to screenshot list

### Fixed
- **Screenshot editor Save button** (SC2-71)
  - Proper async/await error handling
  - Shows user-friendly error alerts when save fails
  - Handles image loading states correctly

- **Button labels** (SC2-77)
  - Renamed "Delete from List" to "Delete Local File" for clarity
  - Updated in both screenshot and video views

- **Admin tool styling** (SC2-73)
  - Updated to match Vercel/Geist design system
  - Pure black background, white underline tabs
  - Ghost-style buttons, tighter spacing

## [0.1.156] - 2026-01-30

### Added
- **Ctrl+Alt+Q hotkey** (SC2-74)
  - Active window screenshot → Upload to Cloudflare → Copy URL to clipboard
  - Quick way to share active window without opening editor

- **Shift+/ (?) shortcut** (SC2-75)
  - Opens Settings → Keyboard Shortcuts from anywhere
  - Shows all available hotkeys in one place

### Fixed
- **Ctrl+Alt+W now opens editor** (SC2-70)
  - Fixed race condition: screenshot now captured BEFORE window focus change
  - Previously was capturing Screencast2 itself instead of target window

- **Updated shortcuts documentation** (SC2-75)
  - Added Ctrl+Alt+E, Ctrl+Alt+Q to Settings → Shortcuts
  - Fixed Ctrl+Alt+W description

## [0.1.155] - 2026-01-30

### Added
- **Encoding settings tab** (SC2-69)
  - New dedicated "Encoding" tab in Settings
  - Hardware acceleration display showing detected GPUs (Intel QSV, NVIDIA NVENC)
  - Encoder selection dropdown with explanation of each type
  - Video format and audio settings consolidated in one place

- **Delete Everywhere button** (SC2-72)
  - Single button to delete from both Cloudflare AND local storage
  - Available for both videos and screenshots in detail view
  - Red color indicates destructive action

### Fixed
- **Screenshot editor Save button** (SC2-71, SC2-66)
  - Save button now properly closes editor and uploads to Cloudflare
  - Fixed forwardRef callback handling for data URL extraction
  - Thumbnails now update immediately after editing (cache-busting)

- **Video import encoding** (SC2-68)
  - Imported videos now use hardware encoding when available
  - Fixed VP9 settings that caused encoding to hang (was using slow presets)
  - Added retry logic for Cloudflare uploads (3 attempts with exponential backoff)
  - Added 100MB file size check with clear error message

## [0.1.154] - 2026-01-30

### Added
- **Delete screenshots from Cloudflare** (SC2-64)
  - New "Delete from Cloudflare" button in screenshot detail view
  - New API endpoint for authenticated screenshot deletion

### Fixed
- **Admin interface delete buttons** (SC2-63, SC2-65)
  - Delete buttons now work correctly (fixed event handling)
- **Arrow tool improvements** (SC2-67)
  - Wider default arrows (5px instead of 3px)
  - Pointy arrowhead instead of round
  - Width range increased (2-12px)
- **Active tab styling** (SC2-52)
  - White underline instead of blue

### Changed
- **Default video playback speed** (SC2-62)
  - Cloudflare video pages now default to 1.3x playback

## [0.1.153] - 2026-01-30

### Fixed
- **Ctrl+Alt+F Screenshot Reliability** (SC2-42)
  - Screenshot capture now runs directly in Rust, bypassing JavaScript
  - Clipboard copy happens instantly without waiting for UI updates
  - No longer affected by JavaScript throttling when window is hidden
  - UI updates (list, upload, AI) still run in JS but are non-blocking

## [0.1.152] - 2026-01-30

### Added
- **Low CPU Recording** (SC2-55)
  - Hardware encoder detection: Intel QSV and NVIDIA NVENC
  - New "Video Encoder" setting in Settings > Recording
  - Auto-detect best encoder (QSV > NVENC > CPU ultrafast)
  - Background compression after recording stops
  - Transcription runs in parallel with compression (no waiting)
  - "Compressing..." badge shown in video list during compression
- **Video Trimming** (SC2-54)
  - New "Edit" tab in video detail sidebar
  - Visual timeline with draggable start/end handles
  - Click timeline to seek video to that position
  - "Set Start" / "Set End" buttons to set trim points at current playhead
  - Preview selection before trimming
  - Lossless FFmpeg trim (no re-encoding, instant processing)
  - Trimmed videos automatically added to video list

### Improved
- Recording now uses minimal CPU during capture
- Files are compressed to small sizes in background after recording
- AI transcription starts immediately on the temp file

## [0.1.150] - 2026-01-30

### Added
- **Vercel/Geist Styleguide** (SC2-53)
  - Complete design system documentation in STYLEGUIDE.md
  - Color system, typography scale, spacing, component patterns
  - Referenced in CLAUDE.md for all future sessions
- **Video grid action buttons** (SC2-50)
  - Video tiles now have same buttons as screenshot tiles: Link, Cloud, Play, Copy, Delete

### Improved
- **List view Vercel styling** (SC2-48)
  - More compact list items with 8px border-radius
  - Smaller thumbnails (56x32), tighter padding
  - Uppercase date headers with letter-spacing
  - Smaller, transparent action buttons
- **Screenshot page button styling** (SC2-51)
  - Sidebar buttons now have subtle borders and theme-consistent backgrounds
  - Better spacing between buttons
  - Less aggressive delete button styling
- **Admin tile view** (SC2-30)
  - Added Grid/List toggle matching the desktop app
  - Tile view with thumbnails, badges, and action buttons
  - View mode saved to localStorage
- **Screenshot editor navigation** (SC2-49)
  - After saving edited screenshot, app now goes to Screenshots tab (not Screencasts)

## [0.1.149] - 2026-01-30

### Added
- **YouTube-style keyboard shortcuts** (SC2-47)
  - K: Play/pause (same as Space)
  - J/L: Rewind/forward 10 seconds
  - Left/Right arrows: Rewind/forward 5 seconds
  - Up/Down arrows: Volume up/down 10%
  - M: Mute/unmute
  - F: Toggle fullscreen
  - 0-9: Seek to 0%-90% of video
  - </>: Decrease/increase playback speed
  - Shortcuts documented in Settings > Shortcuts

### Improved
- **Keyboard shortcut hints on buttons** (SC2-46)
  - Screenshot detail view buttons now show shortcuts on hover:
  - Edit Screenshot (E), Open in Viewer (O), Open in Browser (Enter), Copy URL (C), Delete (Del)

## [0.1.148] - 2026-01-30

### Added
- **Ctrl+Alt+E hotkey** (SC2-44)
  - Quick active window capture to clipboard (no upload, no AI)
  - Faster than Ctrl+Alt+W for quick captures

### Fixed
- **Ctrl+Alt+F reliability** (SC2-42)
  - Fixed stale closure bug causing screenshot hotkeys to fail
  - Handlers now use refs to avoid re-registration issues

### Improved
- **Inline stats bar** (SC2-35, SC2-43)
  - Stats moved inline next to tabs: `5 vid · 12 img · 2.4 GB · ☁ 3`
  - Much more compact, doesn't take a full line
  - Fixed tab active states (inactive tabs now properly dimmed)
- **Shortcuts documentation** (SC2-37)
  - Added Ctrl+C to Settings > Shortcuts overview

## [0.1.147] - 2026-01-30

### Added
- **Enter key plays video** (SC2-40)
  - Press Enter on video detail page to play/pause (alongside Spacebar)

### Improved
- **Vercel design guidelines compliance** (SC2-43)
  - Replaced `transition: all` with specific properties for better performance
  - Added `prefers-reduced-motion` support for accessibility
  - Fixed typography: proper ellipsis character (…) instead of (...)
  - Added aria-labels to icon-only buttons
  - Added `color-scheme: dark` for proper dark mode support

## [0.1.146] - 2026-01-30

### Added
- **Ctrl+C to copy files** (SC2-37)
  - Press Ctrl+C on video or screenshot detail view to copy file to clipboard
  - Copy File buttons now show (Ctrl+C) hint
- **Copy screenshot description** (SC2-36)
  - Copy button next to screenshot title to easily copy AI-generated description

### Improved
- **Stats bar compacted** (SC2-35)
  - Removed duplicate stats bar, made remaining one smaller
  - Reduced font sizes and padding for less visual noise

### Removed
- **Delete confirmation popups** (SC2-38)
  - Delete Local File button no longer asks for confirmation
  - Faster workflow with less interruption

## [0.1.145] - 2026-01-30

### Added
- **Screenshot list limit** (NCAS-31)
  - Shows only 30 most recent screenshots by default
  - "Show All" button to expand and see all screenshots
- **Vim-style navigation** (NCAS-24)
  - `gg` jumps to first item
  - `G` (Shift+G) jumps to last item

### Fixed
- **Removed console noise** (NCAS-28)
  - Cleaned up debug console.log statements from AI analysis and topic extraction
- **Button sizing** (NCAS-26)
  - Text buttons now properly expand to fit content instead of 26px fixed width
- **Version visibility** (NCAS-34)
  - Larger, bolder version number in bottom-right corner (16px, bold)
  - Version now shows on video detail and screenshot detail views too

## [0.1.144] - 2026-01-29

### Fixed
- **Window focus improvements** (NCAS-21, NCAS-22)
  - Ctrl+Alt+D now reliably brings window to foreground using always-on-top trick
  - Recording end now properly shows app in foreground and maximized
  - Added `unminimize()` call to handle minimized window state
- **Keyboard navigation performance** (NCAS-25)
  - Changed from O(n²) index lookup to O(1) ID-based focus tracking
  - Fixed potential stale closure bug in Enter handler
  - Fixed 1px layout shift in tile view (now always 2px border)
  - Fixed Settings panel showing wrong shortcut labels (Alt+1/Alt+2)

## [0.1.143] - 2026-01-29

### Fixed
- **Restored Gemini 3 Flash Preview** (NCAS-33)
  - Gemini 3 Flash Preview DOES exist on OpenRouter: https://openrouter.ai/google/gemini-3-flash-preview
  - Reverted incorrect downgrade from v0.1.142
  - Using `google/gemini-3-flash-preview` (latest and fastest Google vision model)

## [0.1.142] - 2026-01-29

### Fixed
- **AI screenshot naming finally works** (NCAS-1)
  - Fixed invalid model name: `gemini-3-flash-preview` → `gemini-2.0-flash-exp:free`
  - Gemini 3 doesn't exist yet! Was causing API failures.
  - Using correct Gemini 2.0 Flash model which supports vision

## [0.1.141] - 2026-01-29

### Fixed
- **Cloudflare Admin button now works** (NCAS-8, NCAS-32)
  - Changed from `window.open()` to Tauri's `shell.open()` API
  - Button now correctly opens default browser to R2 dashboard

## [0.1.140] - 2026-01-29

### Improved
- **Upgraded to Gemini 3 Flash Preview**
  - Switched from Gemini 2.0 Flash to Gemini 3 Flash Preview for AI screenshot recognition
  - Faster inference and more accurate screenshot titles
  - Latest Google model via OpenRouter (still free)

## [0.1.139] - 2026-01-29

### Fixed
- **AI screenshot naming works without upload** (NCAS-1)
  - AI analysis now runs even if upload secret is not configured or if upload fails
  - Uses Cloudflare URL for efficiency when available, falls back to local file base64 encoding
  - All 4 screenshot capture flows (Ctrl+Alt+S, Ctrl+Alt+D, Ctrl+Alt+F, Ctrl+Alt+W) now properly trigger AI analysis
  - Better logging: shows "AI analysis will still run" when no upload secret is configured

## [0.1.138] - 2026-01-29

### Fixed
- **AI screenshot naming now works** (NCAS-1)
  - Fixed invalid OpenRouter model name (was `gemini-3-flash-preview`, now using `gemini-2.0-flash-exp:free`)
  - Screenshots should now get AI-generated descriptive titles automatically after upload

### Added
- **DevTools enabled** (NCAS-27)
  - Press F12 or right-click anywhere to open Developer Tools
  - Useful for debugging and viewing console logs

## [0.1.136] - 2026-01-29

### Added
- **Screenshot detail view** (NCAS-15)
  - Clicking a screenshot now opens a detail view similar to the video page
  - Large image display with zoom capability
  - Editable AI-generated title
  - Metadata display (date, size)
  - Cloudflare shared URL with copy button
  - Action buttons: Edit, Open in Viewer, Copy File, Open in Browser, Delete
  - ESC key navigation to go back

## [0.1.135] - 2026-01-29

### Removed
- **Removed duplicate Recent Videos view** - The main view already has video listing with grid/list toggle, so the separate "Recent Videos" page was redundant (NCAS-29)

### Added
- **Cloudflare Admin button on main view** - Quick access to R2 dashboard directly from the main screen

### Improved
- After recording, the app now navigates directly to the main view instead of a separate videos page

## [0.1.134] - 2026-01-29

### Fixed
- **AI screenshot naming now uses Cloudflare URL directly** (NCAS-1)
  - Instead of converting screenshots to base64, we now send the public Cloudflare URL directly to OpenRouter
  - More efficient and avoids potential memory/encoding issues
  - Better debug logging for tracking the AI analysis flow

### Improved
- Enhanced console logging for AI analysis - easier to diagnose issues

## [0.1.133] - 2026-01-29

### Fixed
- **Tray icon now actually changes when recording** - Icons are now embedded in the binary instead of loaded from external files (NCAS-13)
  - Hot-swap was only copying the exe, but resources (icon files) were never extracted
  - Now uses `include_bytes!` to embed icons directly in the Rust binary
  - Works correctly with both full install and hot-swap methods

## [0.1.132] - 2026-01-29

### Changed
- **Upgraded AI model for screenshot naming** - Switched from Gemini 1.5 Flash to Gemini 3 Flash Preview

## [0.1.131] - 2026-01-29

### Added
- **DevTools enabled** - Press F12 or right-click to open DevTools
  - View `[AI DEBUG]` logs in console to troubleshoot screenshot naming
  - No longer opens automatically on startup

## [0.1.129] - 2026-01-29

### Fixed
- **Tray icon red dot now shows when recording** - Fixed missing resource bundling for tray icon files (NCAS-13)
  - All icon variants (idle, recording, success) are now properly bundled in the app
  - Upgraded to Fluent UI icons: gray circle (idle), red circle (recording), green checkmark (success)
- **Success feedback after FFmpeg recording** - Tray icon now flashes green checkmark when recording stops

## [0.1.128] - 2026-01-29

### Fixed
- **AI-powered screenshot naming now works correctly** - Fixed race condition where stale closures overwrote AI-generated titles (NCAS-1)
  - Primary fix: `cleanupUploadedFiles` now uses callback pattern to read current state instead of stale closure
  - Added localStorage syncs to all state updates in `analyzeScreenshot` to prevent data loss
  - Added debug logging (`[AI DEBUG]`) to browser console for troubleshooting

## [0.1.127] - 2026-01-29

### Added
- **Alt+1/Alt+2 keyboard shortcuts** - Switch between Screencasts and Screenshots tabs (NCAS-23)
- **j/k keyboard navigation** - Cycle through items in list and tile views (NCAS-24)
- **Enter key opens focused item** - Opens video detail or screenshot file
- **Focused item indicator** - Blue border highlights the selected item

### Improved
- **Focused items auto-scroll** - Items automatically scroll into view when navigating with j/k

## [0.1.126] - 2026-01-29

### Fixed
- **Ctrl+Alt+D now opens app in foreground + fullscreen** - Screenshot editor shortcut brings window to front and maximizes it (NCAS-21)
- **Recording end now opens app in foreground + fullscreen** - Both browser and FFmpeg recordings now maximize the window when complete (NCAS-22)

## [0.1.125] - 2026-01-29

### Changed
- **Removed all emojis from the app** - Replaced emoji icons with text labels throughout the UI (NCAS-19)
  - Tray menu: Cleaner text-only menu items
  - Settings sidebar: Text-only navigation
  - Action buttons: "Open", "Copy", "Link", "Cloud", "Edit" instead of emoji icons
  - Recording controls: Plain text labels

### Fixed
- **Normalized Import button styling** - Import button now uses consistent dark styling instead of bright blue (NCAS-20)
  - Matches other buttons in the header (Clean Up, Cloudflare Admin)
  - Follows Vercel-style design: subtle, dark background with border

## [0.1.124] - 2026-01-29

### Fixed
- **Edited screenshots now always upload to Cloudflare** - Removed the condition that required `cloudflareUrl` to already exist (NCAS-17)
  - Previously, if you edited a screenshot before its initial upload completed (e.g., fast Ctrl+Alt+D edit), the re-upload was skipped
  - Now, any edited screenshot uploads to Cloudflare if `uploadSecret` is configured, regardless of prior upload status
  - Edited URL is automatically copied to clipboard after upload for convenience

## [0.1.123] - 2026-01-29

### Added
- **Screencast2 MCP Server** - New MCP server exposing screenshot upload functionality to Claude Code (NCAS-18)
  - `upload_screenshot` - Upload image files to Cloudflare R2
  - `upload_screenshot_base64` - Upload base64-encoded images
  - `list_screenshots` - List all screenshots in R2
  - `delete_screenshot` - Delete screenshots from R2
  - `get_screenshot_url` - Get public URL for a screenshot
- **Screenshot list API** - New `/api/list-screenshots` endpoint for programmatic access

### Fixed
- **Build fix** - Fixed Rust build error caused by incompatible `image` crate versions between `screenshots` (0.24.x) and project (0.25.x)

## [0.1.122] - 2026-01-29

### Added
- **Active window screenshot (Ctrl+Alt+W)** - New hotkey to capture only the focused window, excluding the taskbar and other windows (NCAS-14)
  - Uses Windows `GetForegroundWindow()` and `DwmGetWindowAttribute()` for accurate bounds
  - Excludes window shadows for cleaner captures
  - Works like other screenshot hotkeys: instant capture, upload to Cloudflare, copy URL to clipboard

### Fixed
- **AI screenshot naming** - Fixed "Maximum call stack size exceeded" error that was silently preventing AI analysis for large screenshots (NCAS-1)
- **Base64 encoding** - Screenshots are now converted to base64 in chunks instead of using spread operator, allowing analysis of screenshots of any size

## [0.1.121] - 2026-01-29

### Fixed
- **Edited screenshots auto-upload** - When you edit a screenshot that was uploaded to Cloudflare, the edited version now automatically re-uploads to the same URL (NCAS-17)
- **Race condition fix** - Editing immediately after Ctrl+Alt+D no longer skips the re-upload (was using stale state)
- **Cache headers** - Screenshot cache reduced from 1 year to 1 hour to ensure edits are visible

## [0.1.120] - 2026-01-29

### Added
- **ESC key navigation** - Press Escape to go back from any view:
  - Video detail → video list → main view
  - Videos view → main view
  - Screenshots view → main view
  - Settings → main view

## [0.1.119] - 2026-01-29

### Fixed
- **Reverted screenshot+edit hotkey** - Back to Ctrl+Alt+D (v0.1.118 change was a misunderstanding)

## [0.1.117] - 2026-01-29

### Improved
- **Instant screenshot capture** - Clipboard copy and sound feedback happen immediately after capture, upload runs in background
- All three screenshot hotkeys (Ctrl+Alt+S, Ctrl+Alt+D, Ctrl+Alt+F) now feel instant

## [0.1.116] - 2026-01-29

### Removed
- **Confirmation popups** - Copy and cleanup actions are now silent (results logged to console)
- No more double popup on cleanup button

### Added
- **Cloudflare Admin button** - Quick access to R2 bucket dashboard from Videos view

## [0.1.115] - 2026-01-29

### Fixed
- **AI screenshot naming for all hotkeys** - Screenshot+Edit (Ctrl+Alt+D) and Screenshot+Copy (Ctrl+Alt+F) now properly trigger AI analysis to generate descriptive titles (was missing in these handlers)

## [0.1.114] - 2026-01-29

### Changed
- **Post-recording behavior** - After recording ends, the app now shows the video detail page instead of opening Windows Explorer
- App window is brought to foreground with the just-recorded video selected and ready to view

## [0.1.113] - 2026-01-29

### Fixed
- **FFmpeg orphan cleanup** - Defense-in-depth approach to ensure FFmpeg processes never get orphaned:
  - PID tracking: Stores FFmpeg process ID for targeted cleanup
  - Pre-flight cleanup: Kills any orphaned FFmpeg before starting new recording
  - Safety net verification: After stop, verifies process is dead and kills by PID if needed
  - Frontend error handling: Triggers cleanup on start/stop failures

## [0.1.112] - 2026-01-29

### Added
- **Kill Stuck FFmpeg** - New tray menu option to kill orphaned FFmpeg processes that keep running after a crash
- **Auto-cleanup on startup** - App now automatically kills any orphaned FFmpeg processes when it starts
- **Force kill timeout** - If FFmpeg doesn't stop gracefully within 5 seconds, it's force killed

### Fixed
- **Runaway FFmpeg processes** - FFmpeg no longer continues running indefinitely after recording failures

## [0.1.111] - 2026-01-29

### Improved
- **Multi-monitor support** - Screenshots and FFmpeg recordings now capture the monitor where your mouse cursor is located
- No more hardcoded primary monitor - just move your mouse to the screen you want to capture and press the hotkey

## [0.1.110] - 2026-01-28

### Improved
- **Screenshot view icons** - Replaced text buttons with compact icon buttons in both list and tile views for a cleaner look
- **Click to open** - Clicking a screenshot thumbnail now opens the local file directly (previously opened Cloudflare URL)
- **Cloudflare icon** - New orange cloud button (☁) to navigate to the Cloudflare-hosted screenshot
- **Copy File button** - New clipboard button (📋) to copy the screenshot file to clipboard (supports pasting in other apps)

### Changed
- Removed redundant "Open" button since clicking the image serves that purpose
- Screenshot action buttons now use consistent icon styling across both views

## [0.1.109] - 2026-01-28

### Improved
- **Instant screenshots** - Screenshot capture is now nearly instant using native Windows DirectX API instead of FFmpeg (eliminates 100-300ms startup delay)
- **Immediate audio feedback** - Sound plays the moment you press the hotkey, before capture starts

### Fixed
- **AI screenshot naming** - Screenshot+Edit (Ctrl+Alt+D) and Screenshot+Copy (Ctrl+Alt+F) hotkeys now trigger AI analysis to generate descriptive titles (was only working for basic screenshot hotkey)

## [0.1.108] - 2026-01-27

### Added
- **Geist Design System** - App now uses Vercel's premium Geist font for a modern, professional look
- **Theme toggle** - Switch between Light, Dark, or System (auto) modes in Settings > Appearance
- **Video page theme support** - Web video pages now have theme toggle button and respect system preference

## [0.1.107] - 2026-01-27

### Added
- **Shortcuts settings page** - New "Shortcuts" tab in Settings documenting all keyboard shortcuts
- **Better AI logging** - Debug log now shows detailed [AI] prefixed logs for screenshot analysis troubleshooting

## [0.1.106] - 2026-01-27

### Added
- **Copy File button** - Screenshots view now has a "Copy File (F)" button to copy the image file to clipboard (not URL)
- **Ctrl+Alt+D hotkey** - Take screenshot and open editor immediately
- **Ctrl+Alt+F hotkey** - Take screenshot and copy file to clipboard (instead of URL)
- **F key shortcut** - Press F in Screenshots view to copy file to clipboard

### Changed
- **Pleasant notification sounds** - Recording start/stop sounds replaced with soft musical chimes instead of harsh beeps

## [0.1.104] - 2026-01-26

### Changed
- **Background Import** - Video imports now run in the background, app no longer blocks during large file processing
- Persistent status bar shows import progress at the bottom of the screen
- Navigate freely while videos are being processed

## [0.1.103] - 2026-01-26

### Fixed
- **Version display** - Fixed version number in Settings sidebar (was showing blank)

### Added
- **Analyze button** - Screenshots without AI titles now show a green "Analyze" button to trigger AI recognition
- Old screenshots can now be analyzed and renamed retroactively

## [0.1.102] - 2026-01-26

### Fixed
- **Build fix** - Corrected @toast-ui/react-image-editor version (3.15.2 not 3.15.3)

## [0.1.101] - 2026-01-26

### Added
- **Screenshot Editor** - Full image annotation with TOAST UI Image Editor (crop, draw, shapes, arrows, text)
- Press E key or click Edit button on any screenshot to open the editor
- Edited screenshots saved back to original file (or new file for cloud-only)

### Fixed
- **Import Videos button** - Restored missing button to main Videos tab header

## [0.1.100] - 2026-01-26

### Fixed
- **AI Screenshot Recognition** - Switched to Google Gemini Flash 1.5 for reliable vision analysis
- Screenshots now properly renamed on disk with AI-generated titles

### Added
- File renaming: Screenshot files are now renamed to match the AI-generated title (e.g., "GitHub Pull Request Review.png")
- New `rename_file` Rust command for file operations

## [0.1.99] - 2026-01-26

### Added
- **AI Screenshot Recognition** - Screenshots are now automatically analyzed by AI vision
- AI identifies the website/application and generates descriptive titles (e.g., "GitHub Pull Request Review", "VS Code TypeScript Editing")
- Shows "🔍 Analyzing..." while processing, then displays the generated title
- Original filename shown in metadata for reference

### Technical
- Uses OpenRouter API for vision analysis
- Requires OpenRouter API key configured in Settings
- Falls back to filename if no API key or analysis fails

## [0.1.98] - 2026-01-26

### Fixed
- **Transcription for cloud-only videos** - Now uses Tauri HTTP client to bypass CORS restrictions when downloading from Cloudflare

### Improved
- Version number is now larger and more visible in Settings sidebar

## [0.1.97] - 2026-01-26

### Added
- **Import Videos** - New button in Videos view to import existing video files from your computer
- Imported videos are automatically compressed using aggressive FFmpeg settings (VP9 CRF 48 or H.264 CRF 35)
- Files are copied to the Screencast2 folder with proper naming (SC2-timestamp)
- Auto-transcription and upload to Cloudflare after import
- Progress indicator shows current file being processed

### Fixed
- **Transcription for cloud-only videos** - Now uses Tauri HTTP client to bypass CORS restrictions when downloading from Cloudflare

### Improved
- Version number is now larger and more visible in Settings sidebar

### Technical
- New Rust commands: `get_video_duration` (FFprobe), `compress_video` (FFmpeg), `copy_file`
- Supports multiple file selection (mp4, webm, mov, avi, mkv, wmv, flv)

## [0.1.96] - 2026-01-26

### Fixed
- **Transcription for cloud-only videos** - Videos that were cleaned up locally can now be transcribed by downloading from Cloudflare first
- Better error messages when transcription fails (shows actual error instead of generic "check API key")

## [0.1.95] - 2026-01-26

### Added
- **Date grouping** - Videos and screenshots are now organized into date groups: Today, Yesterday, Last 7 days, Last 30 days, Older
- Section headers appear between date groups for better organization

### Improved
- Works seamlessly in both tile and list view modes

## [0.1.94] - 2026-01-26

### Added
- **Cloud-only thumbnails** - Videos and screenshots uploaded to Cloudflare but cleaned up locally now display thumbnails from Cloudflare instead of placeholder icons
- For screenshots: uses cloudflareUrl directly as image source
- For videos: loads video element with preload="metadata" to show first frame

### Improved
- Badge now shows "Cloud only" for items without local file, "Uploaded" when both local and cloud exist

## [0.1.93] - 2026-01-26

### Added
- **View mode toggle** - Switch between tile and list views for both Videos and Screenshots tabs
- Tile view shows large cards with thumbnail previews and action buttons
- List view shows compact rows for quick navigation
- View preference saved to localStorage and persists between sessions

## [0.1.92] - 2026-01-25

### Added
- **Both image AND URL in clipboard** - Screenshot copies image file first, then URL. Both appear in Win+V history.
- Ctrl+V pastes URL (most recent), Win+V lets you choose between image or URL

## [0.1.91] - 2026-01-25

### Fixed
- **Screenshot URL clipboard** - Now uses native Windows clipboard API so URLs appear in Win+V history
- More reliable clipboard writes (no longer depends on window focus)

## [0.1.90] - 2026-01-25

### Added
- **Microphone selector** - Prominent dropdown next to Record button to choose audio input device
- **No Audio option** - Record screen without microphone for silent recordings
- Mic preference saved and restored between sessions

## [0.1.89] - 2026-01-25

### Improved
- **Unified Clean Up button** - Now cleans both videos AND screenshots in one click. Shows combined summary before deletion.

### Removed
- Separate screenshot cleanup from Settings (consolidated into main Clean Up button)

## [0.1.88] - 2026-01-25

### Fixed
- **Clean Up button now visible** - Moved cleanup button to main view top bar (only shows when there are uploaded videos with local files). Was previously stuck in unreachable 'videos' view.
- **Screenshots view blank screen** - Moved useEffect hook outside conditional to fix React hooks violation.

## [0.1.87] - 2026-01-25

### Fixed
- **Screenshots view blank screen** - Moved useEffect hook outside conditional to fix React hooks violation. Hooks must be called at the top level of the component, not inside conditionals.

## [0.1.86] - 2026-01-25

### Fixed
- **Video detail back button** - Improved Plyr player cleanup to prevent blank screen when navigating back to video list. Properly destroys player instance and forces fresh mount to avoid stale state issues.

## [0.1.85] - 2026-01-25

### Fixed
- **CRITICAL: Cloud-only video playback** - Fixed blank screen when clicking on videos after cleanup:
  - Video detail view now uses Cloudflare URL when local file is missing
  - Main view buttons ("Open File", "Copy File") only show when local file exists
  - Video detail sidebar shows "Cloud-only" label when local file is cleaned up
  - Ctrl+D keyboard shortcut only works when local file exists
  - Added "☁ only" badge for videos that have been cleaned up
- **Complete cloud-only support** - Videos can now be viewed, played, and managed after local cleanup

## [0.1.84] - 2026-01-24

### Fixed
- **Cloud-only video/screenshot support** - Fixed UI buttons that would fail after cleanup:
  - Video list: "Open File" and "Copy File" buttons now only show when local file exists
  - Screenshots: "Open File" button and "O" keyboard shortcut now only work when local file exists
  - After running cleanup to delete local files, UI correctly displays only cloud-accessible actions
- **Cloudflare reference preservation** - Verified cleanup functions correctly preserve `cloudflareUrl` while clearing `path`

## [0.1.83] - 2026-01-24

### Added
- **Copy Transcript buttons** - New "Copy Transcript" buttons in three locations:
  - **Video list view**: Icon button (📝) next to each video with transcript, shows tooltip with Ctrl+Shift+C shortcut
  - **Video detail view**: Full button in sidebar with Ctrl+Shift+C shortcut label
  - **Website video page**: Copy button in transcript tab header with visual feedback
- **Ctrl+Shift+C keyboard shortcut** - Works in video detail view and website to copy transcript to clipboard
- **Visual feedback** - Buttons show "✓" or "Copied!" briefly after successful copy

## [0.1.82] - 2026-01-24

### Fixed
- **CRITICAL: Video detail back button** - Fixed blank screen bug when clicking back or pressing Escape from video detail view. The app now correctly returns to the previous view (video list) instead of switching to the main view.

## [0.1.81] - 2026-01-24

### Added
- **Keyboard shortcuts in video detail view** - Added shortcuts matching the website functionality:
  - **Spacebar**: Play/pause video (when not typing in input fields)
  - **Ctrl+D**: Open/download video file
  - **Ctrl+T**: Download transcript as text file
  - **Tab**: Cycle through Summary/Transcript/Keyframes tabs (when not typing)
  - **Escape**: Return to main screen
- **Download Transcript button** - New button in video detail sidebar with Ctrl+T shortcut label
- **Keyboard shortcut labels** - Added visual indicators to "Open File" button showing (Ctrl+D) and "Download Transcript" showing (Ctrl+T)

## [0.1.80] - 2026-01-24

### Improved
- **Screenshot button labels** - Keyboard shortcuts now shown directly in button labels (Copy URL (C), Open File (O), × (Del)) for better discoverability

## [0.1.79] - 2026-01-24

### Added
- **Keyboard navigation in Screenshots view** - Added Tab key to cycle through screenshot cards and buttons
- **Escape key to return to main screen** - Press Escape in Screenshots view to quickly go back to main view
- **Keyboard shortcuts for screenshot actions**:
  - Press **C** to copy URL of focused screenshot
  - Press **O** to open file in default image viewer
  - Press **Delete** to remove screenshot from list
  - All shortcuts shown in button tooltips

## [0.1.78] - 2026-01-24

### Added
- **Screenshots view** - New tab in the app to view all captured screenshots with thumbnails, upload status, and quick actions (Copy URL, Open File, Delete)
- **Screenshot navigation** - Added camera icon button in main view to access Screenshots view

## [0.1.77] - 2026-01-24

### Added
- **Clean Up Uploaded Files** - New button in Videos view to delete local files that have been uploaded to Cloudflare, freeing up disk space while keeping videos accessible online

### Improved
- **App loading performance** - Optimized initial video list loading with lazy parsing to make the app start faster

### Fixed
- **Screenshot clipboard race condition** - Added 100ms delay after window focus and wrapped clipboard write in try-catch to prevent "Document is not focused" error

## [0.1.74] - 2026-01-24

### Changed
- **Silent screenshot confirmation** - Removed alert dialog, now shows temporary checkmark in tray icon (2 seconds)
- Screenshot workflow is now fully silent: Ctrl+Alt+S → capture → upload → copy URL → play sound → show checkmark → done

## [0.1.73] - 2026-01-24

### Fixed
- **Screenshot clipboard error** - Fixed clipboard write failure by focusing window before copying URL

## [0.1.72] - 2026-01-24

### Added
- **Screenshot hotkey (Ctrl+Alt+S)** - Instantly capture primary screen and upload to screencast2.com/{id}.png
- **Screenshot upload API** - Upload and share screenshots with direct PNG URLs
- **Screenshot auto-upload** - Screenshots automatically upload and copy URL to clipboard

## [0.1.71] - 2026-01-24

### Fixed
- **Blank screen navigation bug** - Fixed blank screen when clicking back from video detail view by resetting view state to 'main' in back button handler

## [0.1.70] - 2026-01-24

### Added
- **Website: Video file size display** - Shows file size below video title on screencast2.com

## [0.1.69] - 2026-01-24

### Added
- **AI-Driven Topic Clustering** - Videos are now organized by topics instead of flat timeline
- **Extract Topics Button** - Analyze transcript to identify distinct themes and chapters
- **Topic-Based Keyframes View** - Keyframes grouped by topic with title, description, and transcript
- **Clickable Topic Headers** - Jump to specific sections in the video

### Changed
- **Keyframes Tab** - Now shows topics when available, falls back to flat view otherwise

## [0.1.68] - 2026-01-24

### Added
- **Audio Quality Setting** - Choose Basic/Enhanced/Studio audio processing for FFmpeg recordings
- **Audio Filters** - Highpass/lowpass filters, noise reduction, compression, EQ, loudness normalization
- **Enhanced Quality (Recommended)** - Podcast-quality audio with professional processing filters
- **Studio Quality** - Maximum audio processing for best sound quality

## [0.1.67] - 2026-01-24

### Added
- **Website: Summary/Transcript/Keyframes tabs** - Matching desktop app layout
- **Website: Clickable timestamps** - Click transcript timestamps to seek video
- **Website: Clickable keyframes** - Click keyframes to jump to that moment

## [0.1.66] - 2026-01-24

### Added
- **Plyr video player** - Integrated Plyr in both desktop app and website for better playback controls
- **Playback speed controls** - Added 0.5x, 0.75x, 1x, 1.25x, 1.5x, 2x speed options
- **Keyboard shortcuts** - Space to play/pause, arrow keys for seeking

## [0.1.65] - 2026-01-24

### Fixed
- **localStorage quota errors** - Created saveVideosToStorage() helper that strips keyframes before saving to avoid QuotaExceededError
- **Upload quota error** - Fixed uploadToCloudflare to use helper function

## [0.1.64] - 2026-01-24

### Fixed
- **Video title generation** - Added error handling and increased max_tokens from 30 to 50
- **Title generation logging** - Now logs errors when title generation fails for easier debugging

## [0.1.63] - 2026-01-24

### Fixed
- **Keyframe localStorage quota error** - Keyframes no longer saved to localStorage (kept in memory only) to avoid QuotaExceededError

## [0.1.62] - 2026-01-24

### Added
- **Clickable timestamps in transcript** - Jump to any moment in the video by clicking timestamps
- **YouTube-style timestamped segments** - Transcript now displays with timestamps from Groq Whisper API
- **TranscriptSegment interface** - New data structure to store segment timing and text from API

### Changed
- **Enhanced transcript storage** - Videos now store both full text and timestamped segments for better UX

## [0.1.61] - 2026-01-24

### Fixed
- **Keyframe extraction CORS error** - Now loads video as blob to avoid tainted canvas security error

## [0.1.60] - 2026-01-24

### Added
- **Keyframes tab** - New tab alongside Summary and Transcript showing visual timeline
- **AI-readable format** - Screenshots + transcript snippets make videos consumable by AI
- **Click-to-seek** - Click any keyframe to jump to that moment in the video
- **Extract Keyframes button** - Generates keyframes at 5-second intervals from video
- **Automatic transcript matching** - Each keyframe shows relevant transcript text

## [0.1.59] - 2026-01-24

### Changed
- **Debug logging for tray icon** - Added detailed console logs to diagnose why recording icon doesn't show

## [0.1.58] - 2026-01-24

### Fixed
- **Recording tray icon** - Fixed recording state icon not showing by adding it to bundled resources

## [0.1.57] - 2026-01-24

### Changed
- **YouTube-style video detail layout** - Redesigned video detail view with two-column layout: video player on left, tabbed sidebar (Summary/Transcript) on right
- **Tabbed sidebar** - Summary and Transcript now in separate tabs in the right sidebar instead of stacked vertically
- **Action buttons in sidebar** - All video actions (transcribe, share, delete) moved to sidebar below tabs

## [0.1.56] - 2026-01-24

### Added
- **Delete from Cloudflare** - New API endpoint and function to delete shared videos from R2 storage
- **Separate delete controls** - Video detail view now has distinct buttons for "Delete from Cloudflare" and "Delete Local File"
- **Enhanced clipboard copy** - After recording with auto-upload, both share link AND transcript are copied to clipboard with confirmation sound

### Changed
- **Screencast2 branding** - Fixed brand name in video page footer and title (removed space)

## [0.1.55] - 2026-01-24

### Fixed
- **Transcription API bug** - Fixed timestamp_granularities parameter format (changed from 'segment' to array notation 'segment[]' as required by Groq API)
- **Build failure** - Fixed Tauri Image API compatibility issue (Image::from_bytes replaced with image crate decoder + Image::new_owned)

## [0.1.54] - 2026-01-24

### Fixed
- **Transcription API bug** - Fixed timestamp_granularities parameter format (changed from 'segment' to array notation 'segment[]' as required by Groq API)

## [0.1.53] - 2026-01-24

### Added
- **Recording state tray icon** - Tray icon now changes to a red recording indicator when actively recording, making it easy to see recording status at a glance

## [0.1.52] - 2026-01-24

### Changed
- **Default save location changed to Videos/Screencast2** - New installations and users without a custom save location will now default to the Videos/Screencast2 folder instead of Downloads

## [0.1.51] - 2026-01-24

### Fixed
- **Recording beep no longer captured in video** - Both browser and FFmpeg recording modes now play the start beep 300ms before recording begins, preventing the beep sound from being included in the recorded video

## [0.1.50] - 2026-01-24

### Added
- **Tauri store plugin** - Added backup persistent storage system with get/set commands for critical settings
- **Store permissions** - Added store plugin capabilities to capabilities/default.json

## [0.1.49] - 2026-01-24

### Added
- **Auto-generated summaries** - Transcriptions now auto-generate HTML summaries with strict formatting rules
- **Timestamp support** - Whisper API now returns verbose_json with segment timestamps
- **Summary tab** - Video detail view shows summary before transcript, rendered as HTML

### Changed
- **Improved summary prompt** - Maximum 2 sentences per paragraph, 20 words per sentence, banned AI vocabulary
- **Removed manual Summarize button** - Summaries now generate automatically after transcription

## [0.1.48] - 2026-01-24

### Fixed
- **API keys now persist across reinstalls** - Settings are saved to %APPDATA% instead of localStorage
- **Auto-migration** - Existing localStorage settings automatically migrate to persistent storage

## [0.1.47] - 2026-01-24

### Changed
- **Switched to Groq Whisper** - Transcription now uses Groq's Whisper API (faster and cheaper than OpenAI)
- **Groq API key field** - Settings now accept Groq API keys (gsk_...) instead of OpenAI keys

## [0.1.46] - 2026-01-24

### Changed
- **All-black scrollbars** - Scrollbar styling now matches pure black theme
- **Pure black body background** - Consistent #000 background across all elements

## [0.1.45] - 2026-01-23

### Changed
- **Vercel-style dark theme** - Pure black background (#000), white/gray accents, no blue highlights

## [0.1.44] - 2026-01-23

### Added
- **Auto-minimize on record** - Window minimizes automatically when recording starts

### Changed
- **Renamed to Screencast2** - App name no longer has a space (Screencast2 instead of Screencast 2)
- **Tray tooltip shows recording** - Tooltip changes to "Screencast2 - Recording..." when active

## [0.1.43] - 2026-01-23

### Added
- **Recording sounds** - Chime when recording starts, different tone when it stops
- **Copy link button** - Copy Cloudflare share URL from video list
- **Tray click behavior** - Single click shows window, double click toggles recording
- **Auto-copy URL** - Share URL copied to clipboard immediately after recording

### Changed
- **Use screencast2.com** - All URLs now use custom domain instead of pages.dev

## [0.1.42] - 2026-01-23

### Fixed
- **Settings tray menu** - Added missing window permissions for show/focus (was silently failing)

## [0.1.41] - 2026-01-23

### Added
- **Settings tray menu action** - Clicking Settings in tray menu now opens settings and focuses window
- **Action icons in video list** - Quick access to Open, Copy, Share, Delete directly from list view
- **FFmpeg as primary recording** - Tray menu Start/Stop now triggers instant FFmpeg recording

## [0.1.40] - 2026-01-23

### Fixed
- **Auto-upload to Cloudflare** - Fixed localStorage key mismatch (sc2-uploadsecret → sc2-upload-secret)

## [0.1.39] - 2026-01-23

### Changed
- **Maximum compression** - VP9 CRF 48 (was 40), H.264 CRF 35 (was 28), Opus 16k (was 24k), AAC 32k (was 48k)
- **Anchored core principles** - CLAUDE.md now documents speed/latency/size priority

## [0.1.38] - 2026-01-23

### Changed
- **Minimum audio bitrate** - Opus 24kbps, AAC 48kbps (smallest intelligible for voice)

## [0.1.37] - 2026-01-23

### Changed
- **Smaller file sizes** - Increased VP9 CRF from 35→40, reduced audio bitrate from 128k→64k (Opus)

## [0.1.36] - 2026-01-23

### Changed
- **Removed Ctrl+Shift+R shortcut** - Only Ctrl+Alt+R remains (for FFmpeg recording)

## [0.1.35] - 2026-01-23

### Fixed
- **FFmpeg audio recording** - Fixed broken WebM recordings with audio (was using AAC codec which WebM doesn't support, now uses Opus)

## [0.1.34] - 2026-01-23

### Fixed
- **Audio device detection** - Fixed microphone detection that was failing to find devices

### Changed
- **New app icon** - Screen with recording indicator design

## [0.1.33] - 2026-01-23

### Added
- **Microphone audio capture** - FFmpeg recordings now capture microphone audio automatically (if available)
- **Pause/Resume for FFmpeg** - Can now pause and resume FFmpeg recordings using process suspension

## [0.1.25] - 2026-01-23

### Fixed
- **Hotkeys fire once** - Fixed bug where Ctrl+Shift+R and Ctrl+Alt+R fired twice (on press AND release)

## [0.1.24] - 2026-01-23

### Added
- **FFmpeg installer** - One-click install from Settings for instant recording

### Fixed
- **Ctrl+Alt+R hotkey** - Now works correctly (was using stale FFmpeg detection)

## [0.1.23] - 2026-01-23

### Fixed
- **Settings back button** - Can now return to main view from Settings

### Changed
- **Tray double-click** - Now opens main window instead of toggling recording

## [0.1.22] - 2026-01-23

### Added
- **One-click recording** - Record full screen instantly without picker (requires FFmpeg)
- **Ctrl+Alt+R shortcut** - Quick start full-screen recording
- **Pick Screen button** - Browser-based recording with screen selection
- **Restart button** - Discard current recording and start fresh

## [0.1.21] - 2026-01-23

### Added
- **Auto-transcribe** - Videos transcribed automatically after recording (if API key set)
- **Auto-title** - Generates video titles from transcript content

## [0.1.20] - 2026-01-23

### Fixed
- **Stop sharing button** - Recording now stops properly when clicking browser's "Stop sharing"
- **Stuck recording state** - Forced cleanup prevents recordings getting stuck
- **Video validation** - Checks data before saving (prevents corrupted files)
- **Error handling** - Better logging throughout recording flow

## [0.1.19] - 2026-01-21

### Added
- **Persistent log file** - All logs now written to `C:\Users\{user}\AppData\Local\Screencast 2\logs.txt`
- **Open log file button** - Click "📁 Open File" in Debug tab to view/edit logs
- **Timestamped entries** - Each log entry includes millisecond precision timestamp

## [0.1.18] - 2026-01-21

### Fixed
- **Cloudflare upload** - Deploy upload secret environment variable fix from wrangler.toml

## [0.1.17] - 2026-01-21

### Fixed
- **Cloudflare upload** - Now uses Tauri HTTP client (fixes "Failed to fetch" errors)

## [0.1.16] - 2026-01-21

### Added
- **Tray double-click** - Double-click tray icon to toggle recording

### Fixed
- **Restart function** - Now properly releases file lock before restarting (was killing app without restart)

## [0.1.14] - 2026-01-20

### Changed
- **R2 video sharing** - Switched from Cloudflare Stream (paid) to R2 (free)
- **Simpler settings** - Only Upload Secret needed now (no Account ID or API Token)
- **New URLs** - Videos shared at screencast2.pages.dev/{id}

## [0.1.13] - 2026-01-20

### Fixed
- **Video player** - Enabled asset protocol with full scope for local file playback

## [0.1.12] - 2026-01-20

### Fixed
- **Video player** - Now works using Tauri asset protocol instead of file://

### Added
- **Debug log** - New tab in Settings for troubleshooting uploads
- **Detailed logging** - Cloudflare upload now logs each step

## [0.1.11] - 2026-01-20

### Added
- **MP4 codec** - H.264 codec option for universal compatibility
- **Bitrate selector** - Choose from 0.5, 1, 2, 4, or 8 Mbps
- **Custom save location** - Pick any folder for recordings
- **Video player** - Embedded player in video detail view
- **Copy buttons** - One-click copy for transcript and summary
- **Rename videos** - Click title to rename (persisted)
- **Cloudflare Stream** - Share videos to Cloudflare with one click
- **Delete button** - Removes video file from disk

### Changed
- "Play Video" renamed to "Open File"
- Video list shows cloud indicator for shared videos

## [0.1.10] - 2026-01-20

### Changed
- Test build for /swap skill verification

## [0.1.9] - 2026-01-20

### Added
- **OpenRouter support** - Use OpenRouter API for cheaper summaries with Claude
- Summaries now prefer OpenRouter when key is set, fallback to OpenAI

## [0.1.8] - 2026-01-20

### Added
- **Video transcription** - Transcribe videos using OpenAI Whisper API
- **Video summary** - Generate AI summaries from transcripts
- **Video detail view** - Click videos to see transcript and summary
- **API key setting** - Configure OpenAI API key in Settings

## [0.1.7] - 2026-01-20

### Changed
- **Prefer full screen** - Screen picker now defaults to monitor/full screen capture

## [0.1.6] - 2026-01-20

### Changed
- **Video list format** - Replaced grid with compact list layout
- **Visible delete button** - Always visible (no hover needed)

## [0.1.5] - 2026-01-20

### Added
- **Codec selector** - Choose between AV1 and VP9 in Settings

## [0.1.4] - 2026-01-20

### Added
- **FFmpeg post-processing** - Videos now seekable in VLC (if FFmpeg installed)

## [0.1.3] - 2026-01-20

### Added
- **Recent Videos** - View and manage recorded videos with thumbnails
- **SC2 naming** - Videos now named SC2-{timestamp}.webm for easy identification
- **Double-click to play** - Open videos directly from the app

### Changed
- **Videos button** - Added to main screen with badge showing count

## [0.1.2] - 2026-01-20

### Changed
- **Larger window** - Increased from 700x500 to 950x650 for better screen picker display

## [0.1.1] - 2026-01-20

### Fixed
- **Double tray icon** - Removed duplicate tray icon from config (was defined in both config and code)
- **Single instance lock** - Improved with file-based locking

### Changed
- **Bigger window** - Increased from 400x350 to 700x500 for better screen picker display
- **Bigger record button** - Increased from 70px to 140px diameter
- **Window is now resizable** - Min size 500x400
- **X button minimizes to tray** - App stays running in background

### Added
- **AV1 encoding** - Uses AV1 codec for ~30% smaller files (falls back to VP9)
- **Version management** - CLAUDE.md now tracks version requirements

## [0.1.0] - 2026-01-20

### Added
- Initial release
- Screen recording with VP9/AV1 encoding
- System tray integration with menu
- Global hotkey (Ctrl+Shift+R) to toggle recording
- Auto-open folder after recording saves
- 1 Mbps bitrate for small file sizes

### Technical
- Built with Tauri 2 for minimal RAM footprint (~30MB vs Electron's 170MB)
- WebM container with AV1 codec (falls back to VP9)
- NSIS installer for Windows with proper Start Menu integration
