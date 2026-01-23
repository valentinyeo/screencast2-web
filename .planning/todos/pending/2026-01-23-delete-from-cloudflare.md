---
created: 2026-01-23T23:15
title: Add delete from Cloudflare function
area: api
files:
  - src/App.tsx
  - pages/functions/api/delete.ts
---

## Problem

When deleting a video locally, it remains on Cloudflare R2. Users want the option to also delete the video from Cloudflare when using the standard delete function.

## Solution

1. Add a new API endpoint `pages/functions/api/delete.ts` to delete videos from R2
2. When user clicks delete on a shared video, ask if they also want to delete from Cloudflare
3. If yes, call the delete API endpoint to remove from R2
