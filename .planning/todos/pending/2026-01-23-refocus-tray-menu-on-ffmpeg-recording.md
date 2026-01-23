---
created: 2026-01-23T21:05
title: Refocus tray menu on FFmpeg recording as primary
area: backend
files:
  - src-tauri/src/lib.rs
  - src/App.tsx
---

## Problem

The tray icon right-click menu controls are mismatched with the recording modes:

1. **Current state**: Tray menu controls only relate to browser-based recording
2. **Desired state**: Tray menu should control FFmpeg recording as the primary mode
3. **Confusion**: Two recording modes (browser vs FFmpeg) with unclear which one tray controls

The FFmpeg recording (Ctrl+Alt+R) should be the primary/default recording method, but the tray menu currently doesn't reflect this.

## Solution

Consider:
1. Make tray menu "Start Recording" trigger FFmpeg recording (not browser)
2. Hide/archive browser recording temporarily to reduce complexity
3. Focus development effort on making FFmpeg recording robust
4. Tray pause/resume controls should work with FFmpeg (currently only browser supports pause)

Alternatively: Add clear labels like "Start FFmpeg Recording" vs "Start Browser Recording" if both need to stay visible.
