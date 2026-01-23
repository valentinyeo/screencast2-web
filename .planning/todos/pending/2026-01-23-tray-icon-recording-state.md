---
created: 2026-01-23T22:42
title: Add dedicated recording state tray icon
area: backend
files:
  - src-tauri/src/lib.rs
---

## Problem

Currently the tray icon doesn't change when recording. Users can't tell at a glance if the app is recording without looking at the window.

Also, the double-click behavior isn't optimal for quick recording control.

## Solution

1. **Visual indicator**: Change tray icon when recording (e.g., red dot overlay or different icon)
2. **Double-click behavior**:
   - If NOT recording: double-click starts recording
   - If recording: double-click stops recording
3. **Single-click**: Opens/focuses the main window
4. **Right-click**: Opens context menu (existing behavior)

Need to:
- Create recording state icon asset
- Update tray icon dynamically based on RECORDING state
- Change double-click handler to toggle recording state
