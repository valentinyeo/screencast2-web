---
created: 2026-01-23T21:03
title: Fix FFmpeg recording with audio - broken output
area: backend
files:
  - src-tauri/src/lib.rs
---

## Problem

FFmpeg recording mode (Ctrl+Alt+R) is completely broken when audio capture is enabled. The resulting video files are only 1KB instead of containing actual video content.

Evidence from screenshot:
- SC2-1769202179.webm: 1 KB (9:03 PM)
- SC2-1769202155.webm: 1 KB (9:02 PM)
- SC2-1769201936.webm: 1 KB (8:59 PM)
- SC2-1769201187.webm: 1 KB (8:46 PM)

Compare to earlier recordings without audio that worked:
- SC2-1769200300.webm: 250 KB (8:31 PM)
- SC2-1769199330.webm: 229 KB (8:15 PM)

The audio device detection was recently added in v0.1.34, but the FFmpeg command construction appears to be failing silently, producing empty/corrupt output files.

## Solution

TBD - Need to investigate:
1. Check how audio device is being passed to FFmpeg command
2. Verify the FFmpeg command string construction in lib.rs
3. Test FFmpeg command manually to see the actual error
4. Check if audio device name needs escaping or different format
