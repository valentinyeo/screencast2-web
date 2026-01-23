---
created: 2026-01-23T23:35
title: Play sound when recording stops
area: ui
files:
  - src/App.tsx
  - public/sounds/
---

## Problem

When stopping a recording, there's no audio feedback. Users don't know if the recording actually stopped/saved without looking at the screen.

## Solution

Play a different conclusion sound effect when recording ends. Should be distinct from the start sound so users can tell the difference.
