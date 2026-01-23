---
created: 2026-01-23T23:35
title: Stop recording with same shortcut (Ctrl+Alt+R toggle)
area: backend
files:
  - src-tauri/src/lib.rs
  - src/App.tsx
---

## Problem

Currently Ctrl+Alt+R starts recording but users need a clear way to stop it too. The same shortcut should toggle recording on/off.

## Solution

Ensure Ctrl+Alt+R works as a toggle:
- If not recording: start FFmpeg recording
- If recording: stop FFmpeg recording

This may already work - verify and fix if needed.
