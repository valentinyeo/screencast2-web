---
created: 2026-01-23T23:35
title: Improve tray icon click behavior
area: backend
files:
  - src-tauri/src/lib.rs
  - src/App.tsx
---

## Problem

Current tray icon click behavior is confusing. Users want:
- Single click: open main window
- Double click: toggle recording (start if idle, stop if recording)
- Right click: open tray menu

## Solution

1. Single click on tray icon → show and focus main window
2. Double click on tray icon → toggle FFmpeg recording
   - If not recording: start recording (play start sound)
   - If recording: stop recording (play stop sound)
3. Right click → show context menu (already works)

Need to detect single vs double click in Rust and emit appropriate events.
