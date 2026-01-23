---
created: 2026-01-23T23:50
title: Rename app from "Screencast 2" to "Screencast2"
area: backend
files:
  - src-tauri/tauri.conf.json
  - src-tauri/src/lib.rs
---

## Problem

The app is currently named "Screencast 2" (with a space) but should be "Screencast2" (no space) to match the domain and branding.

## Solution

Update app name in:
1. `tauri.conf.json` - productName
2. `lib.rs` - any hardcoded "Screencast 2" references
3. Window title
4. Tray menu title
5. Install folder path (AppData\Local\Screencast2)
