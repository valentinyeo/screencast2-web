---
created: 2026-01-23T21:06
title: Auto-transcribe videos with audio on save
area: ui
files:
  - src/App.tsx
---

## Problem

Currently, transcription is a separate manual action the user must trigger after recording. When a video is saved that contains audio, it should be automatically transcribed without requiring user intervention.

This adds friction to the workflow - the user records with audio specifically because they want the transcript, so requiring a separate click is unnecessary.

## Solution

TBD - After recording completes with audio:
1. Detect if the recording had audio enabled
2. Automatically trigger transcription in the background
3. Show progress indicator while transcribing
4. Update video metadata when complete
