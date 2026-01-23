---
created: 2026-01-23T21:04
title: Add Settings action to tray menu item
area: backend
files:
  - src-tauri/src/lib.rs
  - src/App.tsx
---

## Problem

The right-click tray icon menu has a "Settings" menu item, but clicking it does nothing. Users expect clicking "Settings" to open the settings view directly.

## Solution

TBD - Need to:
1. Add event emission from Rust when Settings menu item is clicked
2. Listen for the event in React and navigate to settings view
3. Possibly need to show/focus the main window if hidden
