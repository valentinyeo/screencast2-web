---
created: 2026-01-24T01:11
title: Remove recording beep from captured video
area: backend
files:
  - src/App.tsx
  - src-tauri/src/lib.rs
---

## Problem

The beep sound that indicates recording has started is being captured in the video itself. This is undesirable as it adds unwanted audio to recordings.

## Solution

Delay the actual recording start by a few hundred milliseconds after playing the beep:

1. Play the start beep sound
2. Wait 300-500ms for the sound to finish
3. Then start the actual screen recording

This ensures the beep is heard by the user but not captured in the video file.

Alternative: Move the beep to after recording starts (but then it wouldn't serve as a start indicator).
