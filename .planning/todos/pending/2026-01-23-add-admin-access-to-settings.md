---
created: 2026-01-23T11:45
title: Add admin access to desktop settings screen
area: ui
files:
  - src/App.tsx
  - src-tauri/src/lib.rs
---

## Problem

User wants a quick way to access their admin screen on the web directly from the desktop app settings. Currently there's no link or button to jump to the web admin interface.

## Solution

Add a button or link in the Settings tab (src/index.html) that opens the web admin URL in the default browser. Could be placed in the system tray menu or as a dedicated button in the settings UI.
