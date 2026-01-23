---
created: 2026-01-23T11:48
title: Improve video deletion options with separate controls
area: ui
files:
  - src/index.html
  - src/main.js
---

## Problem

Currently, video deletion is not granular enough. Users need separate control over:
1. Deleting from Cloudflare (cloud storage)
2. Deleting from local storage

Videos should only disappear from the overview list once they are deleted from BOTH locations, not just one. This prevents accidental data loss and gives users full control over where their videos are stored.

## Solution

Replace single "Delete" button with two separate actions:
- "Delete from Cloudflare" button
- "Delete from Local" button

Add logic to track deletion status for both locations. Only remove video from the overview list when both `deleted_from_cloudflare` AND `deleted_from_local` are true.

May need to add state tracking in the video metadata to track which locations still have the video.
