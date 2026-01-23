---
created: 2026-01-23T21:07
title: Fix Cloudflare R2 upload - Unauthorized error
area: api
files:
  - pages/functions/api/upload.ts
  - src/App.tsx
---

## Problem

Video upload to Cloudflare R2 fails with "Upload failed: Unauthorized" error despite having added the secret to the Cloudflare Pages project.

Screenshot shows dialog: "Upload failed: Unauthorized"

The upload secret was configured in Cloudflare Pages environment variables, but the upload endpoint still rejects requests as unauthorized.

## Solution

TBD - Investigate:
1. Verify secret name matches between app (sc2-upload-secret in localStorage) and Pages env var
2. Check if Pages function is reading the environment variable correctly
3. Compare the secret value being sent vs what's configured
4. Check Cloudflare Pages deployment logs for errors
5. Verify R2 bucket bindings are configured correctly
