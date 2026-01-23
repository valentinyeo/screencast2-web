---
created: 2026-01-23T23:50
title: Use screencast2.com URLs everywhere (not pages.dev)
area: ui
files:
  - src/App.tsx
  - pages/functions/api/upload.ts
---

## Problem

Some places still show screencast2.pages.dev URLs instead of the custom domain screencast2.com.

## Solution

Search for all occurrences of "screencast2.pages.dev" and replace with "screencast2.com":
1. `src/App.tsx` - any URL displays or copies
2. `pages/functions/api/upload.ts` - returned URL after upload
3. Any other files with hardcoded pages.dev URLs
