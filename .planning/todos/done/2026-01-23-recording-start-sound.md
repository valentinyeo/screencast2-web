---
created: 2026-01-23T23:35
title: Play sound when recording starts
area: ui
files:
  - src/App.tsx
  - public/sounds/
---

## Problem

When starting a recording, there's no audio feedback. Users don't know if the recording actually started without looking at the screen.

## Solution

Play a short pleasant chime/boop sound when recording starts. This should work for both browser-based and FFmpeg recording modes.

Consider embedding a small audio file or using Web Audio API to generate a simple tone.
