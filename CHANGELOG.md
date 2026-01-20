# Changelog

All notable changes to Screencast 2 will be documented in this file.

## [0.1.0] - 2026-01-20

### Added
- Initial release
- Screen recording with VP9/AV1 encoding
- System tray integration with menu
- Global hotkey (Ctrl+Shift+R) to toggle recording
- Minimize to tray on window close
- Single instance lock to prevent duplicates
- Auto-open folder after recording saves
- 1 Mbps bitrate for small file sizes

### Technical
- Built with Tauri 2 for minimal RAM footprint (~30MB vs Electron's 170MB)
- WebM container with AV1 codec (falls back to VP9)
- NSIS installer for Windows with proper Start Menu integration
