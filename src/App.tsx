import React, { useState, useRef, useCallback, useEffect, forwardRef, useImperativeHandle } from 'react'
import { invoke, convertFileSrc } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { downloadDir } from '@tauri-apps/api/path'
import { open } from '@tauri-apps/plugin-dialog'
import { open as openUrl } from '@tauri-apps/plugin-shell'
import { fetch as tauriFetch } from '@tauri-apps/plugin-http'
import { Plyr } from 'plyr-react'
import 'plyr-react/plyr.css'
// Custom ScreenshotEditor component defined below replaces Toast UI

// Generate short unique ID (5 chars = 916M possibilities)
function generateShortId(): string {
  const chars = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'
  let id = ''
  const array = new Uint8Array(5)
  crypto.getRandomValues(array)
  for (let i = 0; i < 5; i++) {
    id += chars[array[i] % 62]
  }
  return id
}

// Audio feedback for recording start/stop - soft pleasant notification sounds
function playSound(type: 'start' | 'stop'): void {
  try {
    const ctx = new AudioContext()
    const gainNode = ctx.createGain()
    gainNode.connect(ctx.destination)

    if (type === 'start') {
      // Soft ascending chime - gentle notification (like macOS)
      // C5 -> E5 -> G5 (major chord arpeggio, very soft)
      const notes = [523, 659, 784] // C5, E5, G5
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator()
        const oscGain = ctx.createGain()
        osc.type = 'sine'
        osc.frequency.value = freq
        osc.connect(oscGain)
        oscGain.connect(ctx.destination)
        // Soft volume with fade out
        oscGain.gain.setValueAtTime(0.15, ctx.currentTime + i * 0.08)
        oscGain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + i * 0.08 + 0.15)
        osc.start(ctx.currentTime + i * 0.08)
        osc.stop(ctx.currentTime + i * 0.08 + 0.15)
        if (i === notes.length - 1) {
          osc.onended = () => ctx.close()
        }
      })
    } else {
      // Soft completion sound - gentle two-note confirmation
      // G5 -> C6 (perfect fourth, very soft with longer decay)
      const notes = [784, 1047] // G5, C6
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator()
        const oscGain = ctx.createGain()
        osc.type = 'sine'
        osc.frequency.value = freq
        osc.connect(oscGain)
        oscGain.connect(ctx.destination)
        // Soft volume with gentle fade
        oscGain.gain.setValueAtTime(0.12, ctx.currentTime + i * 0.1)
        oscGain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + i * 0.1 + 0.2)
        osc.start(ctx.currentTime + i * 0.1)
        osc.stop(ctx.currentTime + i * 0.1 + 0.2)
        if (i === notes.length - 1) {
          osc.onended = () => ctx.close()
        }
      })
    }
  } catch {
    // Ignore audio errors - feedback is non-critical
  }
}

type RecordingState = 'idle' | 'recording' | 'paused'
type View = 'main' | 'settings' | 'screenshots'
type SettingsTab = 'general' | 'encoding' | 'shortcuts' | 'whatsnew' | 'debug'
type Codec = 'av1' | 'vp9' | 'mp4'
type Bitrate = '500000' | '1000000' | '2000000' | '4000000' | '8000000'
type Encoder = 'auto' | 'qsv' | 'nvenc' | 'cpu'

interface Keyframe {
  timestamp: number  // seconds
  imageData: string  // base64 JPEG
  transcriptText?: string  // transcript snippet for this timeframe
}

interface TranscriptSegment {
  start: number  // seconds
  end: number    // seconds
  text: string
}

interface TopicCluster {
  title: string
  description: string
  startTime: number  // seconds
  endTime: number    // seconds
  keyframes?: Keyframe[]  // Keyframes in this topic's time range
  transcriptText?: string  // Combined transcript for this topic
}

interface VideoInfo {
  id: string
  filename: string
  path: string
  date: string
  duration: number
  size: number
  transcript?: string
  transcriptSegments?: TranscriptSegment[]  // Timestamped segments from Groq API
  summary?: string
  transcribing?: boolean
  cloudflareUrl?: string
  customName?: string
  codec?: string
  bitrate?: string
  keyframes?: Keyframe[]
  extractingKeyframes?: boolean
  topics?: TopicCluster[]
  extractingTopics?: boolean
  compressing?: boolean  // Background compression in progress
  tempPath?: string      // Original uncompressed file path (during compression)
}

interface ScreenshotInfo {
  id: string
  filename: string
  path: string
  date: string
  size: number
  cloudflareUrl?: string
  uploading?: boolean
  title?: string  // AI-generated description
  analyzing?: boolean  // Currently being analyzed by AI
  lastModified?: number  // Timestamp for cache busting after edits
}

// Geist Design System Theme
type ThemeMode = 'light' | 'dark' | 'system'

interface ThemeTokens {
  bg: string
  bgSecondary: string
  bgTertiary: string
  fg: string
  fgSecondary: string
  fgTertiary: string
  border: string
  borderLight: string
  accent: string
  accentLight: string
  error: string
  success: string
  warning: string
}

const themes: Record<'light' | 'dark', ThemeTokens> = {
  dark: {
    bg: '#000000',
    bgSecondary: '#0a0a0a',
    bgTertiary: '#111111',
    fg: '#ffffff',
    fgSecondary: '#888888',
    fgTertiary: '#666666',
    border: '#333333',
    borderLight: '#222222',
    accent: '#0070f3',
    accentLight: '#3291ff',
    error: '#ff1a1a',
    success: '#3291ff',
    warning: '#f7b955'
  },
  light: {
    bg: '#ffffff',
    bgSecondary: '#fafafa',
    bgTertiary: '#f5f5f5',
    fg: '#000000',
    fgSecondary: '#666666',
    fgTertiary: '#888888',
    border: '#eaeaea',
    borderLight: '#f5f5f5',
    accent: '#0070f3',
    accentLight: '#3291ff',
    error: '#e00000',
    success: '#0070f3',
    warning: '#f5a623'
  }
}

// Inject Geist font CSS and global styles
const geistFontCSS = `
@font-face {
  font-family: 'Geist';
  src: url('https://cdn.vercel.com/fonts/geist/GeistVF.woff2') format('woff2');
  font-weight: 100 900;
  font-display: swap;
}
@font-face {
  font-family: 'Geist Mono';
  src: url('https://cdn.vercel.com/fonts/geist/GeistMonoVF.woff2') format('woff2');
  font-weight: 100 900;
  font-display: swap;
}
:root {
  color-scheme: dark;
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
}
`

// Inject styles once on load
if (typeof document !== 'undefined' && !document.getElementById('geist-fonts')) {
  const style = document.createElement('style')
  style.id = 'geist-fonts'
  style.textContent = geistFontCSS
  document.head.appendChild(style)
}

// Helper to get resolved theme based on mode and system preference
function getResolvedTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'system') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  return mode
}

// Changelog data
const CHANGELOG = [
  {
    version: '0.1.166',
    date: '2026-01-31',
    changes: [
      { type: 'added', text: 'Ctrl+Alt+Z: Region selection → open editor (SC2-109)' },
      { type: 'added', text: 'Freehand draw tool (D key) in screenshot editor (SC2-110)' },
      { type: 'added', text: 'Arrow key navigation (↑↓) in gallery view (SC2-113)' },
      { type: 'fixed', text: 'System-wide region selection using screen freeze (SC2-107)' },
      { type: 'fixed', text: 'Keyframes persist in IndexedDB across restarts (SC2-105)' },
      { type: 'fixed', text: 'Normalized shortcuts: E=editor, F=copy file (SC2-112)' },
    ]
  },
  {
    version: '0.1.165',
    date: '2026-01-31',
    changes: [
      { type: 'added', text: 'Ctrl+Alt+A: Region selection screenshot - Snipping Tool replacement (SC2-107)' },
    ]
  },
  {
    version: '0.1.164',
    date: '2026-01-31',
    changes: [
      { type: 'added', text: 'E key shortcut to open screenshot editor' },
      { type: 'fixed', text: 'Editor window now focuses and maximizes when opened' },
    ]
  },
  {
    version: '0.1.163',
    date: '2026-01-31',
    changes: [
      { type: 'fixed', text: 'Fix app crash on startup (disabled Ctrl+Alt+Shift+R shortcut)' },
    ]
  },
  {
    version: '0.1.162',
    date: '2026-01-31',
    changes: [
      { type: 'fixed', text: 'Close-to-tray now uses correct Tauri 2 pattern (SC2-90)' },
      { type: 'fixed', text: 'Keyframes now upload to Cloudflare with video (SC2-105)' },
    ]
  },
  {
    version: '0.1.161',
    date: '2026-01-30',
    changes: [
      { type: 'added', text: 'Active window recording: Ctrl+Alt+Shift+R (SC2-99)' },
      { type: 'added', text: 'Webcam overlay (PiP) for recordings (SC2-100)' },
      { type: 'added', text: 'Tab+Shift jumps between Videos/Screenshots (SC2-98)' },
      { type: 'fixed', text: 'Transcribe button works during import (SC2-103)' },
      { type: 'fixed', text: 'Admin view synced with desktop (SC2-101)' },
      { type: 'fixed', text: 'Filler word detection + silence removal (SC2-94-96)' },
    ]
  },
  {
    version: '0.1.160',
    date: '2026-01-30',
    changes: [
      { type: 'added', text: 'Auto-open screenshot after capture (SC2-89)' },
      { type: 'fixed', text: 'Close to tray restored - X minimizes to tray (SC2-90)' },
      { type: 'fixed', text: 'Non-blocking video import - no UI freeze (SC2-86)' },
      { type: 'fixed', text: 'Settings j/k navigation focuses tab content (SC2-81)' },
    ]
  },
  {
    version: '0.1.159',
    date: '2026-01-30',
    changes: [
      { type: 'added', text: 'Dynamic codec options based on GPU capabilities (SC2-69)' },
      { type: 'added', text: 'Ctrl+, opens Settings, j/k navigates tabs (SC2-81)' },
      { type: 'fixed', text: '20-second startup freeze - deferred + cached detection (SC2-85)' },
    ]
  },
  {
    version: '0.1.158',
    date: '2026-01-30',
    changes: [
      { type: 'added', text: 'Fullscreen video editor with timeline and multi-segment cuts (SC2-76)' },
      { type: 'added', text: 'F key copies file in all views, Delete key = Delete Everywhere (SC2-78, SC2-82)' },
      { type: 'fixed', text: 'Shortcuts grouped by category with clear color-coded badges (SC2-83)' },
    ]
  },
  {
    version: '0.1.157',
    date: '2026-01-30',
    changes: [
      { type: 'added', text: 'Ctrl+Enter saves in both screenshot and video editors (SC2-80)' },
      { type: 'added', text: 'ESC key returns to overview from detail pages (SC2-79)' },
      { type: 'fixed', text: 'Screenshot editor Save button - proper async error handling (SC2-71)' },
      { type: 'fixed', text: 'Renamed "Delete from List" to "Delete Local File" (SC2-77)' },
      { type: 'fixed', text: 'Admin tool styling matches Vercel/Geist design (SC2-73)' },
    ]
  },
  {
    version: '0.1.156',
    date: '2026-01-30',
    changes: [
      { type: 'added', text: 'Ctrl+Alt+Q: Active window → Upload → Copy URL (SC2-74)' },
      { type: 'added', text: 'Shift+/ (?) opens keyboard shortcuts help (SC2-75)' },
      { type: 'fixed', text: 'Ctrl+Alt+W now opens editor correctly (SC2-70)' },
      { type: 'fixed', text: 'Updated shortcuts list with all hotkeys (SC2-75)' },
    ]
  },
  {
    version: '0.1.155',
    date: '2026-01-30',
    changes: [
      { type: 'added', text: 'Encoding settings tab with hardware detection (SC2-69)' },
      { type: 'added', text: 'Delete Everywhere button - Cloudflare + local in one click (SC2-72)' },
      { type: 'fixed', text: 'Screenshot editor Save button now works (SC2-71, SC2-66)' },
      { type: 'fixed', text: 'Video import uses hardware encoding, retry uploads (SC2-68)' },
    ]
  },
  {
    version: '0.1.154',
    date: '2026-01-30',
    changes: [
      { type: 'added', text: 'Delete screenshots from Cloudflare button (SC2-64)' },
      { type: 'fixed', text: 'Arrow tool: wider default, pointy head (SC2-67)' },
      { type: 'fixed', text: 'Active tab now uses white underline (SC2-52)' },
    ]
  },
  {
    version: '0.1.153',
    date: '2026-01-30',
    changes: [
      { type: 'fixed', text: 'Ctrl+Alt+F screenshot now instant - runs in Rust, bypasses JS throttling (SC2-42)' },
    ]
  },
  {
    version: '0.1.152',
    date: '2026-01-30',
    changes: [
      { type: 'added', text: 'Video Trimming - Edit tab in video detail with visual timeline (SC2-54)' },
      { type: 'added', text: 'Low CPU Recording with hardware encoder support (SC2-55)' },
      { type: 'added', text: 'Video Encoder setting - Auto/Intel QSV/NVIDIA NVENC/CPU' },
      { type: 'added', text: 'Background compression after recording stops' },
      { type: 'added', text: 'Compressing indicator badge in video list' },
      { type: 'improved', text: 'Transcription runs in parallel with compression' },
    ]
  },
  {
    version: '0.1.150',
    date: '2026-01-30',
    changes: [
      { type: 'added', text: 'Vercel/Geist Styleguide documentation (SC2-53)' },
      { type: 'added', text: 'Video grid action buttons matching screenshot tiles (SC2-50)' },
      { type: 'improved', text: 'List view Vercel styling - compact items, uppercase headers (SC2-48)' },
      { type: 'improved', text: 'Screenshot page sidebar button styling (SC2-51)' },
      { type: 'improved', text: 'Admin tile view with Grid/List toggle (SC2-30)' },
      { type: 'improved', text: 'Screenshot editor now navigates to Screenshots tab (SC2-49)' },
    ]
  },
  {
    version: '0.1.149',
    date: '2026-01-30',
    changes: [
      { type: 'added', text: 'YouTube-style keyboard shortcuts: K, J, L, arrows, M, F, 0-9, <> (SC2-47)' },
      { type: 'improved', text: 'Keyboard shortcut hints on screenshot detail buttons (SC2-46)' },
    ]
  },
  {
    version: '0.1.148',
    date: '2026-01-30',
    changes: [
      { type: 'added', text: 'Ctrl+Alt+E for quick active window capture (SC2-44)' },
      { type: 'fixed', text: 'Ctrl+Alt+F reliability - stale closure bug (SC2-42)' },
      { type: 'improved', text: 'Inline stats bar, tab active states, shortcuts docs (SC2-35, SC2-37, SC2-43)' },
    ]
  },
  {
    version: '0.1.147',
    date: '2026-01-30',
    changes: [
      { type: 'added', text: 'Enter key plays/pauses video on detail page (SC2-40)' },
      { type: 'improved', text: 'Vercel design guidelines: transitions, reduced motion, typography, aria-labels (SC2-43)' },
    ]
  },
  {
    version: '0.1.146',
    date: '2026-01-30',
    changes: [
      { type: 'added', text: 'Ctrl+C keyboard shortcut to copy files to clipboard (SC2-37)' },
      { type: 'added', text: 'Copy button for screenshot description/title (SC2-36)' },
      { type: 'improved', text: 'Stats bar made more compact (SC2-35)' },
      { type: 'removed', text: 'Confirmation popups for delete actions (SC2-38)' },
    ]
  },
  {
    version: '0.1.145',
    date: '2026-01-30',
    changes: [
      { type: 'added', text: 'Screenshot list limited to 30 items with "Show All" option (NCAS-31)' },
      { type: 'added', text: 'Vim navigation: gg to top, G to bottom (NCAS-24)' },
      { type: 'fixed', text: 'Cleaned up console noise, button sizing, version visibility (NCAS-26, NCAS-28, NCAS-34)' },
    ]
  },
  {
    version: '0.1.144',
    date: '2026-01-29',
    changes: [
      { type: 'fixed', text: 'Window now reliably comes to foreground (Ctrl+Alt+D and after recording) (NCAS-21, NCAS-22)' },
      { type: 'improved', text: 'Keyboard navigation performance: O(1) focus tracking instead of O(n²) (NCAS-25)' },
    ]
  },
  {
    version: '0.1.143',
    date: '2026-01-29',
    changes: [
      { type: 'fixed', text: 'Restored Gemini 3 Flash Preview - it DOES exist on OpenRouter (NCAS-33)' },
      { type: 'improved', text: 'Reverted incorrect downgrade to Gemini 2.0 - using latest Gemini 3 Flash Preview again' },
    ]
  },
  {
    version: '0.1.142',
    date: '2026-01-29',
    changes: [
      { type: 'fixed', text: 'AI screenshot naming finally works - fixed invalid Gemini model name (NCAS-1)' },
      { type: 'improved', text: 'Using correct Gemini 2.0 Flash model (gemini-3-flash-preview doesn\'t exist!)' },
    ]
  },
  {
    version: '0.1.141',
    date: '2026-01-29',
    changes: [
      { type: 'fixed', text: 'Cloudflare Admin button now works - opens R2 dashboard in browser (NCAS-8, NCAS-32)' },
      { type: 'improved', text: 'Changed from window.open() to Tauri shell API for proper external URL handling' },
    ]
  },
  {
    version: '0.1.140',
    date: '2026-01-29',
    changes: [
      { type: 'improved', text: 'Upgraded AI model from Gemini 2.0 Flash to Gemini 3 Flash Preview for better screenshot recognition' },
      { type: 'improved', text: 'Faster and more accurate AI-generated screenshot titles' },
    ]
  },
  {
    version: '0.1.139',
    date: '2026-01-29',
    changes: [
      { type: 'fixed', text: 'AI screenshot naming now works even without upload secret or if upload fails (NCAS-1)' },
      { type: 'improved', text: 'analyzeScreenshot runs independently of Cloudflare upload - uses local file fallback if needed' },
      { type: 'improved', text: 'Better logging: "AI analysis will still run" message when no upload secret configured' },
    ]
  },
  {
    version: '0.1.138',
    date: '2026-01-29',
    changes: [
      { type: 'added', text: 'DevTools enabled - press F12 or right-click anywhere to open Developer Tools (NCAS-27)' },
      { type: 'improved', text: 'Console now accessible for debugging and viewing [AI DEBUG] logs' },
    ]
  },
  {
    version: '0.1.136',
    date: '2026-01-29',
    changes: [
      { type: 'added', text: 'Screenshot detail view - click any screenshot to see large image, edit title, and access actions (NCAS-15)' },
      { type: 'added', text: 'ESC key navigation in screenshot detail view' },
      { type: 'improved', text: 'Screenshots now open in-app instead of new tab for better UX' },
    ]
  },
  {
    version: '0.1.135',
    date: '2026-01-29',
    changes: [
      { type: 'removed', text: 'Removed duplicate Recent Videos view - main view now has all features (NCAS-29)' },
      { type: 'added', text: 'Cloudflare Admin button added to main view for quick R2 dashboard access' },
      { type: 'improved', text: 'After recording, now goes directly to main view instead of separate videos page' },
    ]
  },
  {
    version: '0.1.134',
    date: '2026-01-29',
    changes: [
      { type: 'fixed', text: 'AI screenshot naming now uses Cloudflare URL directly - more efficient, avoids base64 issues (NCAS-1)' },
      { type: 'improved', text: 'Better debug logging for AI analysis flow' },
    ]
  },
  {
    version: '0.1.133',
    date: '2026-01-29',
    changes: [
      { type: 'fixed', text: 'Tray icon now actually changes when recording - icons embedded in binary (NCAS-13)' },
      { type: 'fixed', text: 'Hot-swap now works correctly - no longer depends on external resource files' },
    ]
  },
  {
    version: '0.1.132',
    date: '2026-01-29',
    changes: [
      { type: 'changed', text: 'Upgraded AI model for screenshot naming - now using Gemini 3 Flash Preview' },
    ]
  },
  {
    version: '0.1.131',
    date: '2026-01-29',
    changes: [
      { type: 'added', text: 'DevTools enabled - press F12 or right-click to open' },
      { type: 'added', text: 'View [AI DEBUG] logs in console to troubleshoot screenshot naming' },
    ]
  },
  {
    version: '0.1.129',
    date: '2026-01-29',
    changes: [
      { type: 'fixed', text: 'Tray icon red dot now shows when recording - fixed missing resource bundling (NCAS-13)' },
      { type: 'fixed', text: 'Upgraded to Fluent UI icons: gray circle (idle), red circle (recording), green checkmark (success)' },
      { type: 'fixed', text: 'Success feedback after FFmpeg recording - tray icon flashes green when recording stops' },
    ]
  },
  {
    version: '0.1.128',
    date: '2026-01-29',
    changes: [
      { type: 'fixed', text: 'AI-powered screenshot naming now works correctly - fixed race condition (NCAS-1)' },
      { type: 'fixed', text: 'cleanupUploadedFiles now uses callback pattern to avoid stale closure' },
      { type: 'added', text: 'Debug logging ([AI DEBUG]) in browser console for troubleshooting' },
    ]
  },
  {
    version: '0.1.127',
    date: '2026-01-29',
    changes: [
      { type: 'added', text: 'Alt+1/Alt+2 keyboard shortcuts to switch between Screencasts and Screenshots tabs (NCAS-23)' },
      { type: 'added', text: 'j/k keyboard navigation to cycle through items in list and tile views (NCAS-24)' },
      { type: 'added', text: 'Enter key opens focused item (video detail or screenshot file)' },
      { type: 'added', text: 'Focused item indicator - blue border highlights the selected item' },
      { type: 'improved', text: 'Focused items automatically scroll into view when navigating with j/k' },
    ]
  },
  {
    version: '0.1.125',
    date: '2026-01-29',
    changes: [
      { type: 'changed', text: 'Removed all emojis from the app - replaced with text labels (NCAS-19)' },
    ]
  },
  {
    version: '0.1.124',
    date: '2026-01-29',
    changes: [
      { type: 'fixed', text: 'Edited screenshots now always upload to Cloudflare - removed check for prior upload (NCAS-17)' },
      { type: 'added', text: 'Edited URL automatically copied to clipboard after upload' },
    ]
  },
  {
    version: '0.1.123',
    date: '2026-01-29',
    changes: [
      { type: 'added', text: 'MCP server for Claude Code - upload screenshots directly from AI sessions (NCAS-18)' },
      { type: 'added', text: 'Screenshot list API - new /api/list-screenshots endpoint' },
    ]
  },
  {
    version: '0.1.122',
    date: '2026-01-29',
    changes: [
      { type: 'fixed', text: 'AI screenshot naming now works - fixed call stack overflow for large screenshots (NCAS-1)' },
      { type: 'added', text: 'Active window screenshot (Ctrl+Alt+W) - capture only the focused window, excludes taskbar (NCAS-14)' },
    ]
  },
  {
    version: '0.1.121',
    date: '2026-01-29',
    changes: [
      { type: 'fixed', text: 'Edited screenshots now auto-upload to Cloudflare under the same URL (NCAS-17)' },
      { type: 'fixed', text: 'Fixed race condition where editing immediately after Ctrl+Alt+D would skip re-upload' },
    ]
  },
  {
    version: '0.1.120',
    date: '2026-01-29',
    changes: [
      { type: 'added', text: 'ESC key navigation - press Escape to go back from any view (video detail, videos, screenshots, settings)' },
    ]
  },
  {
    version: '0.1.119',
    date: '2026-01-29',
    changes: [
      { type: 'fixed', text: 'Reverted screenshot+edit hotkey back to Ctrl+Alt+D' },
    ]
  },
  {
    version: '0.1.117',
    date: '2026-01-29',
    changes: [
      { type: 'improved', text: 'Instant screenshot capture - clipboard copy and sound feedback happen immediately, upload runs in background' },
    ]
  },
  {
    version: '0.1.116',
    date: '2026-01-29',
    changes: [
      { type: 'removed', text: 'Confirmation popups removed - copy and cleanup actions are now silent (results logged to console)' },
      { type: 'added', text: 'Cloudflare Admin button - quick access to R2 bucket dashboard from Videos view' },
    ]
  },
  {
    version: '0.1.115',
    date: '2026-01-29',
    changes: [
      { type: 'fixed', text: 'AI screenshot naming now works for Screenshot+Edit and Screenshot+Copy hotkeys' },
    ]
  },
  {
    version: '0.1.114',
    date: '2026-01-29',
    changes: [
      { type: 'changed', text: 'After recording ends, app shows the video detail page instead of opening Windows Explorer' },
    ]
  },
  {
    version: '0.1.113',
    date: '2026-01-29',
    changes: [
      { type: 'fixed', text: 'FFmpeg orphan cleanup - defense-in-depth with PID tracking, pre-flight cleanup, and safety net verification' },
    ]
  },
  {
    version: '0.1.112',
    date: '2026-01-29',
    changes: [
      { type: 'added', text: 'Kill Stuck FFmpeg - new tray menu option to kill orphaned FFmpeg processes' },
      { type: 'added', text: 'Auto-cleanup on startup - kills any orphaned FFmpeg processes when app starts' },
      { type: 'fixed', text: 'Runaway FFmpeg processes no longer continue after recording failures' },
    ]
  },
  {
    version: '0.1.111',
    date: '2026-01-29',
    changes: [
      { type: 'improved', text: 'Multi-monitor support - screenshots and FFmpeg recordings capture the monitor where your cursor is' },
    ]
  },
  {
    version: '0.1.110',
    date: '2026-01-28',
    changes: [
      { type: 'improved', text: 'Screenshot view icons - replaced text buttons with compact icon buttons in both list and tile views' },
      { type: 'improved', text: 'Click to open - clicking screenshot thumbnail opens local file directly' },
      { type: 'added', text: 'Cloudflare icon (☁) - orange button to navigate to Cloudflare-hosted screenshot' },
      { type: 'added', text: 'Copy File button (📋) - copy screenshot file to clipboard for pasting in other apps' },
    ]
  },
  {
    version: '0.1.109',
    date: '2026-01-28',
    changes: [
      { type: 'improved', text: 'Instant screenshots - native Windows DirectX capture instead of FFmpeg (100-300ms faster)' },
      { type: 'improved', text: 'Immediate audio feedback - sound plays instantly when hotkey pressed' },
      { type: 'fixed', text: 'AI screenshot naming - Screenshot+Edit and Screenshot+Copy hotkeys now trigger AI analysis' },
    ]
  },
  {
    version: '0.1.108',
    date: '2026-01-27',
    changes: [
      { type: 'added', text: 'Geist Design System - Vercel\'s premium font for a modern, clean look' },
      { type: 'added', text: 'Theme toggle - switch between Light, Dark, or System (auto) modes' },
      { type: 'improved', text: 'Video page now has theme toggle button and respects system preference' },
    ]
  },
  {
    version: '0.1.107',
    date: '2026-01-27',
    changes: [
      { type: 'added', text: 'Shortcuts settings page - new tab documenting all keyboard shortcuts' },
      { type: 'added', text: 'Better AI logging - debug log shows detailed [AI] logs for troubleshooting' },
    ]
  },
  {
    version: '0.1.106',
    date: '2026-01-27',
    changes: [
      { type: 'added', text: 'Copy File (F) button - copy screenshot image file to clipboard' },
      { type: 'added', text: 'Ctrl+Alt+D hotkey - take screenshot and open editor immediately' },
      { type: 'added', text: 'Ctrl+Alt+F hotkey - take screenshot and copy file to clipboard' },
      { type: 'improved', text: 'Pleasant sounds - soft musical chimes replace harsh Windows beeps' },
    ]
  },
  {
    version: '0.1.104',
    date: '2026-01-26',
    changes: [
      { type: 'improved', text: 'Background Import - video imports now run in background, no more UI blocking' },
      { type: 'added', text: 'Persistent status bar shows import progress at bottom of screen' },
      { type: 'improved', text: 'Navigate freely while videos are being processed' },
    ]
  },
  {
    version: '0.1.103',
    date: '2026-01-26',
    changes: [
      { type: 'fixed', text: 'Version display - fixed version number in Settings (was showing blank)' },
      { type: 'added', text: 'Analyze button - screenshots without AI titles now show a green "Analyze" button' },
      { type: 'added', text: 'Old screenshots can now be analyzed and renamed retroactively' },
    ]
  },
  {
    version: '0.1.102',
    date: '2026-01-26',
    changes: [
      { type: 'fixed', text: 'Build fix - corrected TOAST UI dependency version' },
    ]
  },
  {
    version: '0.1.101',
    date: '2026-01-26',
    changes: [
      { type: 'added', text: 'Screenshot Editor - annotate screenshots with arrows, shapes, text, and crop using TOAST UI' },
      { type: 'added', text: 'Press E key or click Edit button to open the editor on any screenshot' },
      { type: 'fixed', text: 'Import Videos button restored to main Videos tab header' },
    ]
  },
  {
    version: '0.1.100',
    date: '2026-01-26',
    changes: [
      { type: 'fixed', text: 'AI Screenshot Recognition now works - switched to Gemini Flash 1.5 model' },
      { type: 'added', text: 'File renaming - screenshots are automatically renamed on disk with AI-generated titles' },
      { type: 'improved', text: 'Sanitized filenames (removes invalid characters, limits length to 60 chars)' },
    ]
  },
  {
    version: '0.1.99',
    date: '2026-01-26',
    changes: [
      { type: 'added', text: 'AI Screenshot Recognition - Claude vision identifies websites and content in screenshots' },
      { type: 'added', text: 'Auto-generated titles like "GitHub PR Review" or "VS Code Debugging"' },
      { type: 'improved', text: 'Screenshots view shows AI title with original filename in metadata' },
    ]
  },
  {
    version: '0.1.98',
    date: '2026-01-26',
    changes: [
      { type: 'fixed', text: 'Transcription for cloud-only videos now works (uses Tauri HTTP to bypass CORS)' },
      { type: 'improved', text: 'Version number now more visible in Settings sidebar' },
    ]
  },
  {
    version: '0.1.97',
    date: '2026-01-26',
    changes: [
      { type: 'added', text: 'Import Videos - new button in Videos view to import and compress existing video files' },
      { type: 'added', text: 'Automatic FFmpeg compression (VP9 CRF 48 or H.264 CRF 35) for imported files' },
      { type: 'added', text: 'Auto-transcription and Cloudflare upload after import' },
    ]
  },
  {
    version: '0.1.96',
    date: '2026-01-26',
    changes: [
      { type: 'fixed', text: 'Transcription for cloud-only videos - now downloads from Cloudflare first if local file missing' },
      { type: 'improved', text: 'Better error messages when transcription fails (shows actual error instead of generic message)' },
    ]
  },
  {
    version: '0.1.95',
    date: '2026-01-26',
    changes: [
      { type: 'added', text: 'Date grouping - videos and screenshots now organized by Today, Yesterday, Last 7 days, Last 30 days, Older' },
      { type: 'improved', text: 'Section headers appear between date groups for better organization' },
      { type: 'improved', text: 'Works in both tile and list view modes' },
    ]
  },
  {
    version: '0.1.94',
    date: '2026-01-26',
    changes: [
      { type: 'added', text: 'Cloud-only thumbnails - Videos and screenshots without local files now show thumbnails from Cloudflare' },
      { type: 'improved', text: 'Badge now shows "Cloud only" for items without local file, "Uploaded" when local file exists' },
    ]
  },
  {
    version: '0.1.93',
    date: '2026-01-26',
    changes: [
      { type: 'added', text: 'View mode toggle - switch between tile and list views for Videos and Screenshots' },
      { type: 'added', text: 'List view shows compact rows, tile view shows large cards with thumbnails' },
      { type: 'improved', text: 'View preference saved to localStorage and persists between sessions' },
    ]
  },
  {
    version: '0.1.92',
    date: '2026-01-25',
    changes: [
      { type: 'added', text: 'Screenshot copies BOTH image AND URL to clipboard - both visible in Win+V history' },
      { type: 'improved', text: 'Ctrl+V pastes URL, Win+V shows both image and URL for flexible pasting' },
    ]
  },
  {
    version: '0.1.91',
    date: '2026-01-25',
    changes: [
      { type: 'fixed', text: 'Screenshot URL now copies to Windows clipboard properly (visible in Win+V history)' },
      { type: 'improved', text: 'Uses native Windows clipboard API instead of browser API for reliability' },
    ]
  },
  {
    version: '0.1.90',
    date: '2026-01-25',
    changes: [
      { type: 'added', text: 'Microphone selector - prominent dropdown next to Record button to choose audio input device' },
      { type: 'added', text: 'No Audio option - record screen without microphone' },
      { type: 'improved', text: 'Mic preference saved and restored between sessions' },
    ]
  },
  {
    version: '0.1.89',
    date: '2026-01-25',
    changes: [
      { type: 'improved', text: 'Unified Clean Up button - now cleans both videos AND screenshots in one click' },
      { type: 'removed', text: 'Removed separate screenshot cleanup from Settings (consolidated into main Clean Up button)' },
    ]
  },
  {
    version: '0.1.85',
    date: '2026-01-25',
    changes: [
      { type: 'fixed', text: 'CRITICAL: Cloud-only video playback - Fixed blank screen when clicking videos after cleanup. Video detail view now streams from Cloudflare when local file is missing.' },
      { type: 'fixed', text: 'Main view and sidebar buttons only show when local file exists. Added "☁ only" badge for cleaned-up videos.' },
      { type: 'fixed', text: 'Ctrl+D keyboard shortcut only works when local file exists' },
    ]
  },
  {
    version: '0.1.84',
    date: '2026-01-24',
    changes: [
      { type: 'fixed', text: 'Cloud-only video/screenshot support - Open File and Copy File buttons now only show when local file exists (prevents errors after cleanup)' },
      { type: 'fixed', text: 'Screenshot keyboard shortcut - O key only works when local file exists' },
      { type: 'verified', text: 'Cleanup functions correctly preserve Cloudflare URLs while clearing local paths' },
    ]
  },
  {
    version: '0.1.88',
    date: '2026-01-25',
    changes: [
      { type: 'fixed', text: 'Clean Up button now visible on main view - was previously hidden in unreachable view' },
      { type: 'fixed', text: 'Screenshots view blank screen - moved useEffect hook outside conditional to fix React hooks violation' },
    ]
  },
  {
    version: '0.1.86',
    date: '2026-01-25',
    changes: [
      { type: 'fixed', text: 'Video detail back button - improved Plyr player cleanup to prevent blank screen when navigating back to video list' },
    ]
  },
  {
    version: '0.1.83',
    date: '2026-01-24',
    changes: [
      { type: 'added', text: 'Copy Transcript buttons - new buttons in video list view (📝 icon), video detail sidebar, and website transcript tab to quickly copy transcript to clipboard' },
      { type: 'added', text: 'Ctrl+Shift+C keyboard shortcut - copy transcript to clipboard in video detail view and website' },
      { type: 'added', text: 'Visual feedback - buttons show "✓" or "Copied!" briefly after successful copy' },
    ]
  },
  {
    version: '0.1.82',
    date: '2026-01-24',
    changes: [
      { type: 'fixed', text: 'CRITICAL: Video detail back button - fixed blank screen bug when clicking back or pressing Escape from video detail view. App now correctly returns to the previous view (video list) instead of switching to main view' },
    ]
  },
  {
    version: '0.1.81',
    date: '2026-01-24',
    changes: [
      { type: 'added', text: 'Keyboard shortcuts in video detail view - Spacebar (play/pause), Ctrl+D (download video), Ctrl+T (download transcript), Tab (cycle tabs), Escape (back to main)' },
      { type: 'added', text: 'Download Transcript button in video detail sidebar with keyboard shortcut label' },
      { type: 'improved', text: 'Keyboard shortcut labels on Open File (Ctrl+D) and Download Transcript (Ctrl+T) buttons' },
    ]
  },
  {
    version: '0.1.80',
    date: '2026-01-24',
    changes: [
      { type: 'improved', text: 'Screenshot button labels - keyboard shortcuts now shown directly in button labels (Copy URL (C), Open File (O), × (Del)) for better discoverability' },
    ]
  },
  {
    version: '0.1.79',
    date: '2026-01-24',
    changes: [
      { type: 'added', text: 'Keyboard navigation in Screenshots view - Tab key cycles through screenshot cards and buttons' },
      { type: 'added', text: 'Escape key to return to main screen from Screenshots view' },
      { type: 'added', text: 'Keyboard shortcuts for screenshot actions: C (copy URL), O (open file), Delete (remove from list)' },
      { type: 'added', text: 'All keyboard shortcuts shown in button tooltips' },
    ]
  },
  {
    version: '0.1.78',
    date: '2026-01-24',
    changes: [
      { type: 'added', text: 'Screenshots view - new tab to view all captured screenshots with thumbnails, upload status, and quick actions (Copy URL, Open File, Delete)' },
      { type: 'added', text: 'Screenshot navigation - added camera icon button in main view to access Screenshots view' },
    ]
  },
  {
    version: '0.1.77',
    date: '2026-01-24',
    changes: [
      { type: 'added', text: 'Clean Up Uploaded Files - new button in Videos view to delete local files that have been uploaded to Cloudflare, freeing up disk space while keeping videos accessible online' },
      { type: 'improved', text: 'App loading performance - optimized initial video list loading with lazy parsing to make the app start faster' },
      { type: 'fixed', text: 'Screenshot clipboard race condition - added delay after window focus and error handling to prevent "Document is not focused" error' },
    ]
  },
  {
    version: '0.1.74',
    date: '2026-01-24',
    changes: [
      { type: 'changed', text: 'Silent screenshot confirmation - removed alert dialog, now shows temporary checkmark in tray icon for 2 seconds' },
      { type: 'changed', text: 'Screenshot workflow is now fully silent and non-intrusive' },
    ]
  },
  {
    version: '0.1.73',
    date: '2026-01-24',
    changes: [
      { type: 'fixed', text: 'Screenshot clipboard error - fixed "Document is not focused" error by focusing window before copying URL' },
    ]
  },
  {
    version: '0.1.72',
    date: '2026-01-24',
    changes: [
      { type: 'added', text: 'Screenshot hotkey (Ctrl+Alt+S) - instantly capture and upload screenshots to screencast2.com/{id}.png' },
      { type: 'added', text: 'Screenshot auto-upload - screenshots automatically upload and copy URL to clipboard' },
    ]
  },
  {
    version: '0.1.71',
    date: '2026-01-24',
    changes: [
      { type: 'fixed', text: 'Blank screen navigation bug - fixed blank screen when clicking back from video detail view to main view' },
    ]
  },
  {
    version: '0.1.70',
    date: '2026-01-24',
    changes: [
      { type: 'added', text: 'Website: Video file size display - shows file size below video title on screencast2.com' },
    ]
  },
  {
    version: '0.1.69',
    date: '2026-01-24',
    changes: [
      { type: 'added', text: 'AI-driven topic clustering - videos are now organized by topics instead of flat timeline' },
      { type: 'added', text: 'Extract Topics button - analyze transcript to identify distinct themes and chapters' },
      { type: 'added', text: 'Topic-based keyframes view - keyframes grouped by topic with title, description, and transcript' },
      { type: 'added', text: 'Clickable topic headers - jump to specific sections in the video' },
      { type: 'changed', text: 'Keyframes tab now shows topics when available, falls back to flat view otherwise' },
    ]
  },
  {
    version: '0.1.68',
    date: '2026-01-24',
    changes: [
      { type: 'added', text: 'Audio Quality setting - choose Basic/Enhanced/Studio processing for FFmpeg recordings' },
      { type: 'added', text: 'Enhanced quality (recommended) - podcast-quality with professional filters' },
    ]
  },
  {
    version: '0.1.67',
    date: '2026-01-24',
    changes: [
      { type: 'added', text: 'Website: Summary/Transcript/Keyframes tabs with clickable timestamps and keyframes' },
    ]
  },
  {
    version: '0.1.66',
    date: '2026-01-24',
    changes: [
      { type: 'added', text: 'Plyr video player - better playback controls with speed options and keyboard shortcuts' },
    ]
  },
  {
    version: '0.1.65',
    date: '2026-01-24',
    changes: [
      { type: 'fixed', text: 'localStorage quota errors - strips keyframes before saving to avoid QuotaExceededError' },
      { type: 'fixed', text: 'Upload quota error - fixed uploadToCloudflare to use helper function' },
    ]
  },
  {
    version: '0.1.64',
    date: '2026-01-24',
    changes: [
      { type: 'fixed', text: 'Video title generation - added error handling and increased token limit' },
    ]
  },
  {
    version: '0.1.63',
    date: '2026-01-24',
    changes: [
      { type: 'fixed', text: 'Keyframe localStorage quota error - no longer persisted to avoid QuotaExceededError' },
    ]
  },
  {
    version: '0.1.62',
    date: '2026-01-24',
    changes: [
      { type: 'added', text: 'Clickable timestamps in transcript - jump to any moment in the video' },
      { type: 'added', text: 'YouTube-style timestamped segments from Groq Whisper API' },
    ]
  },
  {
    version: '0.1.61',
    date: '2026-01-24',
    changes: [
      { type: 'fixed', text: 'Keyframe extraction CORS error - loads video as blob to avoid security issue' },
    ]
  },
  {
    version: '0.1.60',
    date: '2026-01-24',
    changes: [
      { type: 'added', text: 'Keyframes tab - visual timeline with screenshots every 5 seconds' },
      { type: 'added', text: 'AI-readable format - screenshots + transcript make videos consumable by AI' },
      { type: 'added', text: 'Click-to-seek - click keyframes to jump to that moment' },
    ]
  },
  {
    version: '0.1.59',
    date: '2026-01-24',
    changes: [
      { type: 'changed', text: 'Added debug logging to diagnose tray icon issue' },
    ]
  },
  {
    version: '0.1.58',
    date: '2026-01-24',
    changes: [
      { type: 'fixed', text: 'Recording tray icon now displays correctly when recording' },
    ]
  },
  {
    version: '0.1.57',
    date: '2026-01-24',
    changes: [
      { type: 'changed', text: 'YouTube-style two-column layout - video player on left, tabbed sidebar on right' },
      { type: 'changed', text: 'Summary and Transcript now in separate tabs' },
      { type: 'changed', text: 'Action buttons moved to sidebar below tabs' },
    ]
  },
  {
    version: '0.1.56',
    date: '2026-01-24',
    changes: [
      { type: 'added', text: 'Delete from Cloudflare - new API endpoint and separate delete button' },
      { type: 'added', text: 'Enhanced clipboard - copies both share link AND transcript with confirmation sound' },
      { type: 'changed', text: 'Fixed Screencast2 branding (removed space) in video page' },
    ]
  },
  {
    version: '0.1.55',
    date: '2026-01-24',
    changes: [
      { type: 'fixed', text: 'Transcription API bug - fixed timestamp_granularities parameter format (now uses array notation)' },
      { type: 'fixed', text: 'Build failure - fixed Tauri Image API compatibility issue with new image decoder' },
    ]
  },
  {
    version: '0.1.54',
    date: '2026-01-24',
    changes: [
      { type: 'fixed', text: 'Transcription API bug - fixed timestamp_granularities parameter format (now uses array notation)' },
    ]
  },
  {
    version: '0.1.53',
    date: '2026-01-24',
    changes: [
      { type: 'added', text: 'Recording state tray icon - icon changes to red when recording' },
    ]
  },
  {
    version: '0.1.52',
    date: '2026-01-24',
    changes: [
      { type: 'changed', text: 'Default save location changed to Videos/Screencast2 folder (instead of Downloads)' },
    ]
  },
  {
    version: '0.1.51',
    date: '2026-01-24',
    changes: [
      { type: 'fixed', text: 'Recording beep no longer captured in video - beep now plays 300ms before recording starts' },
    ]
  },
  {
    version: '0.1.50',
    date: '2026-01-24',
    changes: [
      { type: 'added', text: 'Tauri store plugin - backup persistent storage system with get/set commands for critical settings' },
      { type: 'added', text: 'Store permissions - added store plugin capabilities to capabilities/default.json' },
    ]
  },
  {
    version: '0.1.49',
    date: '2026-01-24',
    changes: [
      { type: 'added', text: 'Auto-generated HTML summaries after transcription with strict formatting rules' },
      { type: 'added', text: 'Timestamp support - Whisper API returns verbose_json with segment timestamps' },
      { type: 'added', text: 'Summary tab in video detail view (shows before transcript, rendered as HTML)' },
      { type: 'changed', text: 'Improved summary prompt - max 2 sentences/paragraph, 20 words/sentence, banned AI vocabulary' },
      { type: 'changed', text: 'Removed manual Summarize button - summaries now auto-generate after transcription' },
    ]
  },
  {
    version: '0.1.48',
    date: '2026-01-24',
    changes: [
      { type: 'fixed', text: 'API keys now persist across reinstalls (saved to %APPDATA%)' },
      { type: 'fixed', text: 'Auto-migration from localStorage to persistent storage' },
    ]
  },
  {
    version: '0.1.47',
    date: '2026-01-24',
    changes: [
      { type: 'changed', text: 'Switched from OpenAI Whisper to Groq Whisper for transcription (faster, cheaper)' },
      { type: 'changed', text: 'API key field now accepts Groq API keys (gsk_...)' },
    ]
  },
  {
    version: '0.1.46',
    date: '2026-01-24',
    changes: [
      { type: 'changed', text: 'All-black scrollbars match pure black theme' },
      { type: 'changed', text: 'Pure black body background (#000) across all elements' },
    ]
  },
  {
    version: '0.1.45',
    date: '2026-01-23',
    changes: [
      { type: 'changed', text: 'Vercel-style dark theme - pure black, white/gray accents, no blue' },
    ]
  },
  {
    version: '0.1.44',
    date: '2026-01-23',
    changes: [
      { type: 'added', text: 'Auto-minimize - window minimizes when recording starts' },
      { type: 'changed', text: 'Renamed to Screencast2 (no space)' },
      { type: 'changed', text: 'Tray tooltip shows "Recording..." when active' },
    ]
  },
  {
    version: '0.1.43',
    date: '2026-01-23',
    changes: [
      { type: 'added', text: 'Recording sounds - chime on start, tone on stop' },
      { type: 'added', text: 'Copy link button - copy share URL from video list' },
      { type: 'added', text: 'Tray click - single shows window, double toggles recording' },
      { type: 'added', text: 'Auto-copy URL - share link copied immediately after recording' },
      { type: 'changed', text: 'All URLs now use screencast2.com domain' },
    ]
  },
  {
    version: '0.1.42',
    date: '2026-01-23',
    changes: [
      { type: 'fixed', text: 'Settings tray menu now works - added missing window permissions' },
    ]
  },
  {
    version: '0.1.41',
    date: '2026-01-23',
    changes: [
      { type: 'added', text: 'Settings tray menu - clicking Settings now opens settings view and focuses window' },
      { type: 'added', text: 'Action icons in video list - Open, Copy, Share, Delete directly from list view' },
      { type: 'added', text: 'FFmpeg as primary - tray menu Start/Stop now triggers instant FFmpeg recording' },
    ]
  },
  {
    version: '0.1.40',
    date: '2026-01-23',
    changes: [
      { type: 'fixed', text: 'Auto-upload to Cloudflare - fixed localStorage key mismatch' },
    ]
  },
  {
    version: '0.1.39',
    date: '2026-01-23',
    changes: [
      { type: 'changed', text: 'Maximum compression - VP9 CRF 48, Opus 16k, smallest possible files' },
    ]
  },
  {
    version: '0.1.38',
    date: '2026-01-23',
    changes: [
      { type: 'changed', text: 'Minimum audio bitrate - Opus 24k, AAC 48k' },
    ]
  },
  {
    version: '0.1.37',
    date: '2026-01-23',
    changes: [
      { type: 'changed', text: 'Smaller files - VP9 CRF 35→40, audio 128k→64k Opus' },
    ]
  },
  {
    version: '0.1.36',
    date: '2026-01-23',
    changes: [
      { type: 'changed', text: 'Removed Ctrl+Shift+R shortcut - only Ctrl+Alt+R remains (FFmpeg recording)' },
    ]
  },
  {
    version: '0.1.35',
    date: '2026-01-23',
    changes: [
      { type: 'fixed', text: 'FFmpeg audio recording - WebM now uses Opus codec (was broken with AAC)' },
    ]
  },
  {
    version: '0.1.34',
    date: '2026-01-23',
    changes: [
      { type: 'fixed', text: 'Audio device detection now works correctly (finds microphones)' },
      { type: 'changed', text: 'New app icon - screen with recording indicator' },
    ]
  },
  {
    version: '0.1.33',
    date: '2026-01-23',
    changes: [
      { type: 'added', text: 'Microphone audio capture for FFmpeg recordings (auto-detected)' },
      { type: 'added', text: 'Pause/Resume support for FFmpeg recordings (uses process suspension)' },
    ]
  },
  {
    version: '0.1.32',
    date: '2026-01-23',
    changes: [
      { type: 'added', text: 'Pause/Resume recording for browser-based recordings' },
      { type: 'added', text: 'Pause button in UI and tray menu (not available for FFmpeg recording)' },
    ]
  },
  {
    version: '0.1.31',
    date: '2026-01-23',
    changes: [
      { type: 'changed', text: 'Improved tray menu: grouped recording controls with Restart/Cancel' },
      { type: 'added', text: 'Restart and Cancel recording from tray menu (only enabled during recording)' },
    ]
  },
  {
    version: '0.1.30',
    date: '2026-01-23',
    changes: [
      { type: 'fixed', text: 'MAJOR: File sizes now ~6x smaller using CRF encoding instead of constant bitrate' },
      { type: 'changed', text: 'H.264: slow preset + CRF 28' },
      { type: 'changed', text: 'VP9: CRF 35 + cpu-used 2' },
    ]
  },
  {
    version: '0.1.29',
    date: '2026-01-23',
    changes: [
      { type: 'added', text: 'Cancel button to discard recording without saving' },
      { type: 'added', text: 'Copy File button to copy video to clipboard for pasting in email/Slack' },
    ]
  },
  {
    version: '0.1.28',
    date: '2026-01-23',
    changes: [
      { type: 'added', text: 'Auto-upload to Cloudflare after transcription (if Upload Secret is set)' },
      { type: 'added', text: 'Link automatically copied to clipboard after upload' },
    ]
  },
  {
    version: '0.1.27',
    date: '2026-01-23',
    changes: [
      { type: 'fixed', text: 'FFmpeg console window now hidden during recording' },
      { type: 'fixed', text: 'File sizes now show correctly for FFmpeg recordings' },
      { type: 'added', text: 'Codec and bitrate info shown in video details' },
    ]
  },
  {
    version: '0.1.26',
    date: '2026-01-23',
    changes: [
      { type: 'fixed', text: 'FFmpeg now captures primary monitor only (not all screens)' },
      { type: 'changed', text: 'Combined main view with videos list for simpler UI' },
    ]
  },
  {
    version: '0.1.25',
    date: '2026-01-23',
    changes: [
      { type: 'fixed', text: 'Hotkeys now fire once (was firing on both key press AND release)' },
    ]
  },
  {
    version: '0.1.24',
    date: '2026-01-23',
    changes: [
      { type: 'added', text: 'FFmpeg status and one-click install in Settings' },
      { type: 'fixed', text: 'Ctrl+Alt+R now works correctly (was using stale FFmpeg detection)' },
    ]
  },
  {
    version: '0.1.23',
    date: '2026-01-23',
    changes: [
      { type: 'fixed', text: 'Added back button to Settings view' },
      { type: 'changed', text: 'Double-click tray icon now opens main window (instead of toggle recording)' },
    ]
  },
  {
    version: '0.1.22',
    date: '2026-01-23',
    changes: [
      { type: 'added', text: 'One-click full-screen recording (no picker) - requires FFmpeg' },
      { type: 'added', text: 'Ctrl+Alt+R shortcut for instant recording' },
      { type: 'added', text: '"Pick Screen" button for browser-based recording with selection' },
      { type: 'added', text: 'Restart button to discard current recording and start fresh' },
    ]
  },
  {
    version: '0.1.21',
    date: '2026-01-23',
    changes: [
      { type: 'added', text: 'Auto-transcribe videos immediately after recording (if API key set)' },
      { type: 'added', text: 'Auto-generate video titles from transcript content' },
    ]
  },
  {
    version: '0.1.20',
    date: '2026-01-23',
    changes: [
      { type: 'fixed', text: 'Recording now stops properly when clicking "Stop sharing" button' },
      { type: 'fixed', text: 'Forced cleanup prevents stuck recording state' },
      { type: 'fixed', text: 'Validates video data before saving (prevents corrupted files)' },
      { type: 'fixed', text: 'Better error handling and logging throughout recording flow' },
    ]
  },
  {
    version: '0.1.19',
    date: '2026-01-21',
    changes: [
      { type: 'added', text: 'Persistent log file written to AppData\Local\Screencast 2\logs.txt' },
      { type: 'added', text: 'Open File button in Debug tab to view logs' },
    ]
  },
  {
    version: '0.1.18',
    date: '2026-01-21',
    changes: [
      { type: 'fixed', text: 'Cloudflare upload secret now deployed correctly to Cloudflare Pages' },
    ]
  },
  {
    version: '0.1.17',
    date: '2026-01-21',
    changes: [
      { type: 'fixed', text: 'Cloudflare upload now uses Tauri HTTP client (fixes "Failed to fetch")' },
    ]
  },
  {
    version: '0.1.16',
    date: '2026-01-21',
    changes: [
      { type: 'added', text: 'Double-click tray icon to toggle recording' },
      { type: 'fixed', text: 'Restart function now works (releases file lock before restart)' },
    ]
  },
  {
    version: '0.1.14',
    date: '2026-01-20',
    changes: [
      { type: 'changed', text: 'Switched from Cloudflare Stream to R2 for video sharing (free)' },
      { type: 'changed', text: 'Videos now shared at screencast2.pages.dev/{id}' },
      { type: 'changed', text: 'Settings simplified - only Upload Secret needed' },
    ]
  },
  {
    version: '0.1.13',
    date: '2026-01-20',
    changes: [
      { type: 'fixed', text: 'Video player - enabled asset protocol with full scope' },
    ]
  },
  {
    version: '0.1.12',
    date: '2026-01-20',
    changes: [
      { type: 'fixed', text: 'Video player now works (uses Tauri asset protocol)' },
      { type: 'added', text: 'Debug log tab in Settings for troubleshooting' },
      { type: 'added', text: 'Detailed Cloudflare upload logging' },
    ]
  },
  {
    version: '0.1.11',
    date: '2026-01-20',
    changes: [
      { type: 'added', text: 'MP4 (H.264) codec option for universal compatibility' },
      { type: 'added', text: 'Bitrate selector (0.5 - 8 Mbps)' },
      { type: 'added', text: 'Custom save location picker' },
      { type: 'added', text: 'Embedded video player in detail view' },
      { type: 'added', text: 'Copy buttons for transcript and summary' },
      { type: 'added', text: 'Click-to-rename video titles' },
      { type: 'added', text: 'Cloudflare Stream integration for sharing' },
      { type: 'added', text: 'Delete button that removes file from disk' },
      { type: 'changed', text: 'Play Video renamed to Open File' },
    ]
  },
  {
    version: '0.1.10',
    date: '2026-01-20',
    changes: [
      { type: 'changed', text: 'Test build for /swap skill verification' },
    ]
  },
  {
    version: '0.1.9',
    date: '2026-01-20',
    changes: [
      { type: 'added', text: 'OpenRouter support for cheaper summaries (Claude)' },
    ]
  },
  {
    version: '0.1.8',
    date: '2026-01-20',
    changes: [
      { type: 'added', text: 'Video transcription using Groq Whisper API' },
      { type: 'added', text: 'Video summary generation from transcripts' },
      { type: 'added', text: 'Video detail view with transcript display' },
      { type: 'added', text: 'Groq Whisper API key setting in Settings' },
    ]
  },
  {
    version: '0.1.7',
    date: '2026-01-20',
    changes: [
      { type: 'changed', text: 'Prefer full screen - screen picker defaults to monitor' },
    ]
  },
  {
    version: '0.1.6',
    date: '2026-01-20',
    changes: [
      { type: 'changed', text: 'Video list format - compact list layout' },
      { type: 'changed', text: 'Visible delete button - always visible' },
    ]
  },
  {
    version: '0.1.5',
    date: '2026-01-20',
    changes: [
      { type: 'added', text: 'Codec selector in Settings (AV1/VP9)' },
    ]
  },
  {
    version: '0.1.4',
    date: '2026-01-20',
    changes: [
      { type: 'added', text: 'FFmpeg post-processing for VLC seeking (if FFmpeg installed)' },
    ]
  },
  {
    version: '0.1.3',
    date: '2026-01-20',
    changes: [
      { type: 'added', text: 'Recent Videos view with thumbnails' },
      { type: 'added', text: 'SC2-{timestamp}.webm naming for easy identification' },
      { type: 'added', text: 'Double-click to play videos' },
    ]
  },
  {
    version: '0.1.2',
    date: '2026-01-20',
    changes: [
      { type: 'changed', text: 'Larger window (950x650) for better screen picker display' },
    ]
  },
  {
    version: '0.1.1',
    date: '2026-01-20',
    changes: [
      { type: 'fixed', text: 'Double tray icon - removed duplicate from config' },
      { type: 'fixed', text: 'Single instance lock - improved with file-based locking' },
      { type: 'changed', text: 'Bigger window (700x500) for better screen picker' },
      { type: 'changed', text: 'Bigger record button (140px diameter)' },
      { type: 'changed', text: 'Window is now resizable (min 500x400)' },
      { type: 'changed', text: 'X button minimizes to tray' },
      { type: 'added', text: 'AV1 encoding for ~30% smaller files' },
    ]
  },
  {
    version: '0.1.0',
    date: '2026-01-20',
    changes: [
      { type: 'added', text: 'Initial release' },
      { type: 'added', text: 'Screen recording with VP9/AV1 encoding' },
      { type: 'added', text: 'System tray integration' },
      { type: 'added', text: 'Global hotkey (Ctrl+Shift+R)' },
      { type: 'added', text: 'Auto-open folder after save' },
    ]
  }
]

// ============================================================================
// Custom Screenshot Editor Component
// ============================================================================

type EditorTool = 'arrow' | 'crop' | 'rect' | 'draw'

interface ScreenshotEditorProps {
  imageSrc: string
  onSave: (dataUrl: string) => void
  onCancel: () => void
}

interface DrawAction {
  type: 'arrow' | 'rect' | 'draw'
  startX: number
  startY: number
  endX: number
  endY: number
  color: string
  lineWidth: number
  points?: { x: number; y: number }[]  // For freehand draw paths
}

interface CropArea {
  x: number
  y: number
  width: number
  height: number
}

const ScreenshotEditor = forwardRef<{ getInstance: () => { toDataURL: () => string } }, ScreenshotEditorProps>(
  ({ imageSrc, onSave, onCancel }, ref) => {
    const canvasRef = useRef<HTMLCanvasElement>(null)
    const [tool, setTool] = useState<EditorTool>('arrow')
    const [color, setColor] = useState('#ff0000')
    const [lineWidth, setLineWidth] = useState(5)
    const [actions, setActions] = useState<DrawAction[]>([])
    const [cropArea, setCropArea] = useState<CropArea | null>(null)
    const [isDrawing, setIsDrawing] = useState(false)
    const [startPos, setStartPos] = useState({ x: 0, y: 0 })
    const [currentPos, setCurrentPos] = useState({ x: 0, y: 0 })
    const [image, setImage] = useState<HTMLImageElement | null>(null)
    const [canvasSize, setCanvasSize] = useState({ width: 800, height: 600 })
    const [currentPath, setCurrentPath] = useState<{ x: number; y: number }[]>([])  // For freehand drawing

    // Load image
    useEffect(() => {
      const img = new Image()
      // Allow cross-origin for Tauri asset URLs to avoid tainted canvas
      img.crossOrigin = 'anonymous'
      img.onload = () => {
        setImage(img)
        const maxWidth = window.innerWidth - 200
        const maxHeight = window.innerHeight - 200
        let width = img.width
        let height = img.height
        if (width > maxWidth) {
          height = (maxWidth / width) * height
          width = maxWidth
        }
        if (height > maxHeight) {
          width = (maxHeight / height) * width
          height = maxHeight
        }
        setCanvasSize({ width: Math.floor(width), height: Math.floor(height) })
      }
      img.onerror = (e) => {
        console.error('ScreenshotEditor: Failed to load image', e, imageSrc)
      }
      img.src = imageSrc
    }, [imageSrc])

    // Draw arrow helper
    const drawArrow = useCallback((ctx: CanvasRenderingContext2D, fromX: number, fromY: number, toX: number, toY: number, arrowColor: string, width: number) => {
      const headLen = width * 5 // Longer arrowhead
      const headAngle = Math.PI / 5 // Narrower angle = pointier head (was PI/6 = 30°, now PI/5 = 36°)
      const angle = Math.atan2(toY - fromY, toX - fromX)
      ctx.strokeStyle = arrowColor
      ctx.fillStyle = arrowColor
      ctx.lineWidth = width
      ctx.lineCap = 'butt' // Flat end for shaft
      ctx.lineJoin = 'miter' // Sharp corners
      // Draw shaft (stop before arrowhead)
      const shaftEndX = toX - headLen * 0.5 * Math.cos(angle)
      const shaftEndY = toY - headLen * 0.5 * Math.sin(angle)
      ctx.beginPath()
      ctx.moveTo(fromX, fromY)
      ctx.lineTo(shaftEndX, shaftEndY)
      ctx.stroke()
      // Draw pointy arrowhead
      ctx.beginPath()
      ctx.moveTo(toX, toY) // Tip
      ctx.lineTo(toX - headLen * Math.cos(angle - headAngle), toY - headLen * Math.sin(angle - headAngle))
      ctx.lineTo(toX - headLen * 0.4 * Math.cos(angle), toY - headLen * 0.4 * Math.sin(angle)) // Indent at base
      ctx.lineTo(toX - headLen * Math.cos(angle + headAngle), toY - headLen * Math.sin(angle + headAngle))
      ctx.closePath()
      ctx.fill()
    }, [])

    // Generate final image data URL (used by Save button and exposed via ref)
    const getDataUrl = useCallback(() => {
      if (!image) {
        console.warn('ScreenshotEditor: Image not loaded yet, cannot generate data URL')
        return ''
      }
      const finalCanvas = document.createElement('canvas')
      const scale = image.width / canvasSize.width
      if (cropArea) {
        finalCanvas.width = cropArea.width * scale
        finalCanvas.height = cropArea.height * scale
      } else {
        finalCanvas.width = image.width
        finalCanvas.height = image.height
      }
      const ctx = finalCanvas.getContext('2d')
      if (!ctx) {
        console.error('ScreenshotEditor: Failed to get canvas context')
        return ''
      }
      if (cropArea) {
        ctx.drawImage(image, cropArea.x * scale, cropArea.y * scale, cropArea.width * scale, cropArea.height * scale, 0, 0, finalCanvas.width, finalCanvas.height)
      } else {
        ctx.drawImage(image, 0, 0)
      }
      actions.forEach(action => {
        const sx = cropArea ? -cropArea.x * scale : 0
        const sy = cropArea ? -cropArea.y * scale : 0
        if (action.type === 'arrow') {
          drawArrow(ctx, action.startX * scale + sx, action.startY * scale + sy, action.endX * scale + sx, action.endY * scale + sy, action.color, action.lineWidth * scale)
        } else if (action.type === 'rect') {
          ctx.fillStyle = action.color
          ctx.fillRect(Math.min(action.startX, action.endX) * scale + sx, Math.min(action.startY, action.endY) * scale + sy, Math.abs(action.endX - action.startX) * scale, Math.abs(action.endY - action.startY) * scale)
        } else if (action.type === 'draw' && action.points && action.points.length > 1) {
          ctx.strokeStyle = action.color
          ctx.lineWidth = action.lineWidth * scale
          ctx.lineCap = 'round'
          ctx.lineJoin = 'round'
          ctx.beginPath()
          ctx.moveTo(action.points[0].x * scale + sx, action.points[0].y * scale + sy)
          for (let i = 1; i < action.points.length; i++) {
            ctx.lineTo(action.points[i].x * scale + sx, action.points[i].y * scale + sy)
          }
          ctx.stroke()
        }
      })
      try {
        return finalCanvas.toDataURL('image/png')
      } catch (error) {
        console.error('ScreenshotEditor: toDataURL failed (possible tainted canvas)', error)
        return ''
      }
    }, [image, canvasSize, cropArea, actions, drawArrow])

    // Expose toDataURL via ref for parent component
    useImperativeHandle(ref, () => ({
      getInstance: () => ({
        toDataURL: getDataUrl
      })
    }), [getDataUrl])

    // Redraw canvas
    useEffect(() => {
      const canvas = canvasRef.current
      if (!canvas || !image) return
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(image, 0, 0, canvasSize.width, canvasSize.height)
      actions.forEach(action => {
        if (action.type === 'arrow') {
          drawArrow(ctx, action.startX, action.startY, action.endX, action.endY, action.color, action.lineWidth)
        } else if (action.type === 'rect') {
          ctx.fillStyle = action.color
          ctx.fillRect(Math.min(action.startX, action.endX), Math.min(action.startY, action.endY), Math.abs(action.endX - action.startX), Math.abs(action.endY - action.startY))
        } else if (action.type === 'draw' && action.points && action.points.length > 1) {
          ctx.strokeStyle = action.color
          ctx.lineWidth = action.lineWidth
          ctx.lineCap = 'round'
          ctx.lineJoin = 'round'
          ctx.beginPath()
          ctx.moveTo(action.points[0].x, action.points[0].y)
          for (let i = 1; i < action.points.length; i++) {
            ctx.lineTo(action.points[i].x, action.points[i].y)
          }
          ctx.stroke()
        }
      })
      // Draw current freehand path while drawing
      if (isDrawing && tool === 'draw' && currentPath.length > 1) {
        ctx.strokeStyle = color
        ctx.lineWidth = lineWidth
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        ctx.beginPath()
        ctx.moveTo(currentPath[0].x, currentPath[0].y)
        for (let i = 1; i < currentPath.length; i++) {
          ctx.lineTo(currentPath[i].x, currentPath[i].y)
        }
        ctx.stroke()
      }
      if (isDrawing) {
        if (tool === 'arrow') {
          drawArrow(ctx, startPos.x, startPos.y, currentPos.x, currentPos.y, color, lineWidth)
        } else if (tool === 'rect') {
          ctx.fillStyle = color
          ctx.fillRect(Math.min(startPos.x, currentPos.x), Math.min(startPos.y, currentPos.y), Math.abs(currentPos.x - startPos.x), Math.abs(currentPos.y - startPos.y))
        } else if (tool === 'crop') {
          ctx.fillStyle = 'rgba(0, 0, 0, 0.5)'
          ctx.fillRect(0, 0, canvas.width, canvas.height)
          const x = Math.min(startPos.x, currentPos.x), y = Math.min(startPos.y, currentPos.y)
          const w = Math.abs(currentPos.x - startPos.x), h = Math.abs(currentPos.y - startPos.y)
          ctx.clearRect(x, y, w, h)
          ctx.drawImage(image, 0, 0, canvasSize.width, canvasSize.height)
          ctx.fillStyle = 'rgba(0, 0, 0, 0.5)'
          ctx.fillRect(0, 0, canvas.width, y)
          ctx.fillRect(0, y + h, canvas.width, canvas.height - y - h)
          ctx.fillRect(0, y, x, h)
          ctx.fillRect(x + w, y, canvas.width - x - w, h)
          ctx.strokeStyle = '#fff'
          ctx.lineWidth = 2
          ctx.setLineDash([5, 5])
          ctx.strokeRect(x, y, w, h)
          ctx.setLineDash([])
        }
      }
      if (cropArea && !isDrawing) {
        ctx.strokeStyle = '#0070f3'
        ctx.lineWidth = 2
        ctx.setLineDash([5, 5])
        ctx.strokeRect(cropArea.x, cropArea.y, cropArea.width, cropArea.height)
        ctx.setLineDash([])
      }
    }, [image, canvasSize, actions, isDrawing, startPos, currentPos, tool, color, lineWidth, cropArea, drawArrow, currentPath])

    const getCanvasCoords = (e: React.MouseEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current
      if (!canvas) return { x: 0, y: 0 }
      const rect = canvas.getBoundingClientRect()
      return { x: e.clientX - rect.left, y: e.clientY - rect.top }
    }

    const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
      const pos = getCanvasCoords(e)
      setStartPos(pos)
      setCurrentPos(pos)
      setIsDrawing(true)
      if (tool === 'draw') {
        setCurrentPath([pos])
      }
    }

    const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (!isDrawing) return
      const pos = getCanvasCoords(e)
      setCurrentPos(pos)
      if (tool === 'draw') {
        setCurrentPath(prev => [...prev, pos])
      }
    }

    const handleMouseUp = () => {
      if (!isDrawing) return
      setIsDrawing(false)
      if (tool === 'arrow' || tool === 'rect') {
        const dx = Math.abs(currentPos.x - startPos.x), dy = Math.abs(currentPos.y - startPos.y)
        if (dx > 5 || dy > 5) {
          setActions([...actions, { type: tool, startX: startPos.x, startY: startPos.y, endX: currentPos.x, endY: currentPos.y, color, lineWidth }])
        }
      } else if (tool === 'draw') {
        if (currentPath.length > 1) {
          setActions([...actions, { type: 'draw', startX: currentPath[0].x, startY: currentPath[0].y, endX: currentPos.x, endY: currentPos.y, color, lineWidth, points: [...currentPath] }])
        }
        setCurrentPath([])
      } else if (tool === 'crop') {
        const x = Math.min(startPos.x, currentPos.x), y = Math.min(startPos.y, currentPos.y)
        const w = Math.abs(currentPos.x - startPos.x), h = Math.abs(currentPos.y - startPos.y)
        if (w > 10 && h > 10) setCropArea({ x, y, width: w, height: h })
      }
    }

    const handleUndo = () => {
      if (actions.length > 0) setActions(actions.slice(0, -1))
      else if (cropArea) setCropArea(null)
    }

    // Keyboard shortcuts
    useEffect(() => {
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          onCancel()
        } else if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
          e.preventDefault()
          if (actions.length > 0) setActions(prev => prev.slice(0, -1))
          else if (cropArea) setCropArea(null)
        } else if ((e.ctrlKey || e.metaKey) && e.key === 's') {
          e.preventDefault()
          onSave(getDataUrl())
        } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault()
          onSave(getDataUrl())
        } else if (e.key === 'a' || e.key === 'A') {
          setTool('arrow')
        } else if (e.key === 'r' || e.key === 'R') {
          setTool('rect')
        } else if (e.key === 'c' || e.key === 'C') {
          setTool('crop')
        } else if (e.key === 'd' || e.key === 'D') {
          setTool('draw')
        }
      }
      window.addEventListener('keydown', handleKeyDown)
      return () => window.removeEventListener('keydown', handleKeyDown)
    }, [actions, cropArea, onCancel, onSave, imageSrc, ref])

    const toolbarStyle: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px', background: '#0a0a0a', borderRadius: '8px', border: '1px solid #333' }
    const toolBtnStyle = (active: boolean): React.CSSProperties => ({ width: '40px', height: '40px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: active ? '#333' : 'transparent', border: '1px solid ' + (active ? '#555' : '#333'), borderRadius: '6px', color: active ? '#fff' : '#888', cursor: 'pointer', transition: 'all 0.2s' })
    const colorBtnStyle = (c: string, active: boolean): React.CSSProperties => ({ width: '24px', height: '24px', background: c, border: active ? '2px solid #fff' : '2px solid transparent', borderRadius: '4px', cursor: 'pointer' })

    return (
      <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.95)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000 }}>
        <div style={{ display: 'flex', gap: '16px', alignItems: 'flex-start' }}>
          <div style={toolbarStyle}>
            <button style={toolBtnStyle(tool === 'arrow')} onClick={() => setTool('arrow')} title="Arrow (A)">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="5" y1="19" x2="19" y2="5" /><polyline points="10 5 19 5 19 14" /></svg>
            </button>
            <button style={toolBtnStyle(tool === 'rect')} onClick={() => setTool('rect')} title="Rectangle (R)">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><rect x="4" y="6" width="16" height="12" rx="1" /></svg>
            </button>
            <button style={toolBtnStyle(tool === 'crop')} onClick={() => setTool('crop')} title="Crop (C)">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 2v4h12v12h4M2 6h4m12 12v4" /><rect x="6" y="6" width="12" height="12" strokeDasharray="3 3" /></svg>
            </button>
            <button style={toolBtnStyle(tool === 'draw')} onClick={() => setTool('draw')} title="Draw (D)">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 19l7-7 3 3-7 7-3-3z" /><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z" /><path d="M2 2l7.586 7.586" /></svg>
            </button>
            <div style={{ height: '1px', background: '#333', margin: '4px 0' }} />
            <div style={{ display: 'flex', gap: '4px', justifyContent: 'center', flexWrap: 'wrap' }}>
              <button style={colorBtnStyle('#ff0000', color === '#ff0000')} onClick={() => setColor('#ff0000')} title="Red" />
              <button style={colorBtnStyle('#ffcc00', color === '#ffcc00')} onClick={() => setColor('#ffcc00')} title="Yellow" />
              <button style={colorBtnStyle('#ffffff', color === '#ffffff')} onClick={() => setColor('#ffffff')} title="White" />
              <button style={colorBtnStyle('#000000', color === '#000000')} onClick={() => setColor('#000000')} title="Black" />
            </div>
            <div style={{ height: '1px', background: '#333', margin: '4px 0' }} />
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
              <span style={{ fontSize: '10px', color: '#666' }}>Width</span>
              <input type="range" min="2" max="12" value={lineWidth} onChange={e => setLineWidth(Number(e.target.value))} style={{ width: '36px' }} />
            </div>
            <div style={{ height: '1px', background: '#333', margin: '4px 0' }} />
            <button style={{ ...toolBtnStyle(false), opacity: actions.length > 0 || cropArea ? 1 : 0.3 }} onClick={handleUndo} disabled={actions.length === 0 && !cropArea} title="Undo (Ctrl+Z)">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 10h10a5 5 0 0 1 5 5v2" /><polyline points="3 10 8 5 8 15" /></svg>
            </button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <canvas ref={canvasRef} width={canvasSize.width} height={canvasSize.height} onMouseDown={handleMouseDown} onMouseMove={handleMouseMove} onMouseUp={handleMouseUp} onMouseLeave={handleMouseUp} style={{ border: '1px solid #333', borderRadius: '8px', cursor: tool === 'crop' || tool === 'draw' ? 'crosshair' : 'default' }} />
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
              <button onClick={onCancel} style={{ padding: '8px 16px', background: 'transparent', border: '1px solid #333', borderRadius: '6px', color: '#888', cursor: 'pointer', fontSize: '13px' }}>Cancel</button>
              <button onClick={() => onSave(getDataUrl())} style={{ padding: '8px 16px', background: '#0070f3', border: 'none', borderRadius: '6px', color: '#fff', cursor: 'pointer', fontSize: '13px', fontWeight: 500 }} title="Save (Ctrl+S or Ctrl+Enter)">Save <span style={{opacity: 0.5, fontSize: 11}}>(Ctrl+Enter)</span></button>
            </div>
          </div>
        </div>
      </div>
    )
  }
)

// ============================================================================
// Video Editor Component - Fullscreen timeline editor with multi-segment cuts
// ============================================================================

interface CutSegment {
  id: string
  start: number  // seconds
  end: number    // seconds
}

interface VideoOverlay {
  id: string
  type: 'solid' | 'blur'
  x: number      // % of video width (0-100)
  y: number      // % of video height (0-100)
  width: number  // % of video width
  height: number // % of video height
  startTime: number  // seconds
  endTime: number    // seconds
  color: string     // for solid type (e.g., '#000000')
}

interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  suggestedCuts?: CutSegment[]  // Cuts suggested by AI
}

// Region Selection Overlay - Snipping Tool style region capture
interface RegionSelectionOverlayProps {
  frozenImagePath: string | null // Path to frozen screenshot to display as background
  onCapture: (x: number, y: number, width: number, height: number) => void
  onCancel: () => void
}

const RegionSelectionOverlay: React.FC<RegionSelectionOverlayProps> = ({ frozenImagePath, onCapture, onCancel }) => {
  const [startPos, setStartPos] = useState<{ x: number; y: number } | null>(null)
  const [currentPos, setCurrentPos] = useState<{ x: number; y: number } | null>(null)
  const [isSelecting, setIsSelecting] = useState(false)

  const handleMouseDown = (e: React.MouseEvent) => {
    // Get screen coordinates (not window coordinates)
    // The overlay covers the entire screen, so clientX/clientY are effectively screen coords
    setStartPos({ x: e.screenX, y: e.screenY })
    setCurrentPos({ x: e.screenX, y: e.screenY })
    setIsSelecting(true)
  }

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isSelecting && startPos) {
      setCurrentPos({ x: e.screenX, y: e.screenY })
    }
  }

  const handleMouseUp = () => {
    if (isSelecting && startPos && currentPos) {
      // Calculate the region
      const x = Math.min(startPos.x, currentPos.x)
      const y = Math.min(startPos.y, currentPos.y)
      const width = Math.abs(currentPos.x - startPos.x)
      const height = Math.abs(currentPos.y - startPos.y)

      // Only capture if the region has meaningful size
      if (width > 5 && height > 5) {
        onCapture(x, y, width, height)
      } else {
        onCancel()
      }
    }
    setIsSelecting(false)
    setStartPos(null)
    setCurrentPos(null)
  }

  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      onCancel()
    }
  }, [onCancel])

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [handleKeyDown])

  // Calculate selection rectangle (in window coordinates for display)
  const getSelectionRect = () => {
    if (!startPos || !currentPos) return null

    // Convert screen coords to window coords for display
    const windowStartX = startPos.x - window.screenX
    const windowStartY = startPos.y - window.screenY
    const windowCurrentX = currentPos.x - window.screenX
    const windowCurrentY = currentPos.y - window.screenY

    return {
      left: Math.min(windowStartX, windowCurrentX),
      top: Math.min(windowStartY, windowCurrentY),
      width: Math.abs(windowCurrentX - windowStartX),
      height: Math.abs(windowCurrentY - windowStartY),
    }
  }

  const selectionRect = getSelectionRect()

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        // Display frozen screenshot as background (system-wide region selection)
        backgroundImage: frozenImagePath ? `url(${convertFileSrc(frozenImagePath)})` : undefined,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundColor: frozenImagePath ? undefined : 'rgba(0, 0, 0, 0.3)',
        cursor: 'crosshair',
        zIndex: 99999,
        userSelect: 'none',
      }}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
    >
      {/* Instructions */}
      {!isSelecting && (
        <div style={{
          position: 'absolute',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          background: 'rgba(0, 0, 0, 0.8)',
          color: '#fff',
          padding: '16px 24px',
          borderRadius: 8,
          fontSize: 14,
          textAlign: 'center',
          pointerEvents: 'none',
        }}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>Select Region</div>
          <div style={{ opacity: 0.8 }}>Click and drag to select area • ESC to cancel</div>
        </div>
      )}

      {/* Selection rectangle */}
      {selectionRect && selectionRect.width > 0 && selectionRect.height > 0 && (
        <div
          style={{
            position: 'absolute',
            left: selectionRect.left,
            top: selectionRect.top,
            width: selectionRect.width,
            height: selectionRect.height,
            border: '2px solid #0070f3',
            backgroundColor: 'rgba(0, 112, 243, 0.1)',
            boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.5)',
            pointerEvents: 'none',
          }}
        >
          {/* Size indicator */}
          <div style={{
            position: 'absolute',
            bottom: -24,
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'rgba(0, 0, 0, 0.8)',
            color: '#fff',
            padding: '2px 8px',
            borderRadius: 4,
            fontSize: 12,
            fontFamily: 'monospace',
            whiteSpace: 'nowrap',
          }}>
            {Math.round(selectionRect.width)} × {Math.round(selectionRect.height)}
          </div>
        </div>
      )}
    </div>
  )
}

interface VideoEditorProps {
  video: VideoInfo
  onSave: (cuts: CutSegment[], overlays: VideoOverlay[]) => void
  onCancel: () => void
  openRouterKey?: string  // For AI chat commands
  apiKey?: string         // Fallback API key (Groq)
}

const VideoEditor: React.FC<VideoEditorProps> = ({ video, onSave, onCancel, openRouterKey, apiKey }) => {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(video.duration || 0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [playbackRate, setPlaybackRate] = useState(1)
  const [volume, setVolume] = useState(1)
  const [cuts, setCuts] = useState<CutSegment[]>([])
  const [cutStart, setCutStart] = useState<number | null>(null)
  const [selectedCut, setSelectedCut] = useState<string | null>(null)
  const [, setIsDraggingPlayhead] = useState(false)
  const timelineRef = useRef<HTMLDivElement>(null)
  const videoContainerRef = useRef<HTMLDivElement>(null)

  // Overlay state
  const [overlays, setOverlays] = useState<VideoOverlay[]>([])
  const [overlayMode, setOverlayMode] = useState(false) // true when redact tool is active
  const [drawingOverlay, setDrawingOverlay] = useState<{startX: number, startY: number, currentX: number, currentY: number} | null>(null)
  const [selectedOverlay, setSelectedOverlay] = useState<string | null>(null)
  const [overlayColor, setOverlayColor] = useState('#000000')

  // Chat state for AI-powered editing
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([])
  const [chatInput, setChatInput] = useState('')
  const [chatProcessing, setChatProcessing] = useState(false)
  const [chatExpanded, setChatExpanded] = useState(false)
  const chatInputRef = useRef<HTMLInputElement>(null)

  // Use tempPath for playback while compressing (original file), otherwise use final path
  const videoSrc = (video.tempPath || video.path) ? convertFileSrc(video.tempPath || video.path) : video.cloudflareUrl || ''

  const formatTime = (secs: number): string => {
    const h = Math.floor(secs / 3600)
    const m = Math.floor((secs % 3600) / 60)
    const s = Math.floor(secs % 60)
    if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
    return `${m}:${s.toString().padStart(2, '0')}`
  }

  // Handle AI chat commands for video editing
  const handleChatSubmit = async () => {
    const message = chatInput.trim()
    if (!message || chatProcessing) return

    const chatApiKey = openRouterKey || apiKey
    if (!chatApiKey) {
      setChatMessages(prev => [...prev, {
        id: `msg-${Date.now()}`,
        role: 'assistant',
        content: 'Please configure your OpenRouter or Groq API key in Settings to use AI editing commands.'
      }])
      return
    }

    // Add user message
    const userMessage: ChatMessage = {
      id: `msg-${Date.now()}`,
      role: 'user',
      content: message
    }
    setChatMessages(prev => [...prev, userMessage])
    setChatInput('')
    setChatProcessing(true)

    try {
      // Build context for LLM
      const transcriptText = video.transcriptSegments?.map(seg =>
        `[${formatTime(seg.start)}-${formatTime(seg.end)}] ${seg.text}`
      ).join('\n') || video.transcript || 'No transcript available'

      const currentCutsText = cuts.length > 0
        ? cuts.map(c => `- Cut from ${formatTime(c.start)} to ${formatTime(c.end)}`).join('\n')
        : 'No cuts yet'

      const systemPrompt = `You are a video editor assistant. The user wants to edit their video using natural language commands.

VIDEO INFO:
- Duration: ${formatTime(duration)} (${duration.toFixed(1)} seconds)
- Has transcript: ${video.transcriptSegments ? 'Yes' : 'No'}

CURRENT CUTS (segments to remove):
${currentCutsText}

TRANSCRIPT:
${transcriptText.slice(0, 4000)}${transcriptText.length > 4000 ? '\n...(truncated)' : ''}

INSTRUCTIONS:
When the user asks to cut/remove/trim parts of the video, respond with a JSON object like this:
{
  "action": "add_cuts",
  "cuts": [
    {"start": 5.0, "end": 10.5, "reason": "Removing filler word"},
    {"start": 30.0, "end": 32.0, "reason": "Silence"}
  ],
  "explanation": "Brief explanation of what you're doing"
}

If the user asks a question or you can't determine cuts, respond with:
{
  "action": "message",
  "explanation": "Your response here"
}

Time can be specified as:
- Seconds: "5.5" means 5.5 seconds
- MM:SS format: "1:30" means 90 seconds

Always provide specific timestamps. If you can't find what the user is asking for in the transcript, say so.`

      const apiUrl = openRouterKey
        ? 'https://openrouter.ai/api/v1/chat/completions'
        : 'https://api.groq.com/openai/v1/chat/completions'

      const headers: Record<string, string> = {
        'Content-Type': 'application/json'
      }
      if (openRouterKey) {
        headers['Authorization'] = `Bearer ${openRouterKey}`
        headers['HTTP-Referer'] = 'https://screencast2.com'
        headers['X-Title'] = 'Screencast2'
      } else {
        headers['Authorization'] = `Bearer ${apiKey}`
      }

      const response = await tauriFetch(apiUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: openRouterKey ? 'google/gemini-3-flash-preview' : 'llama-3.1-8b-instant',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: message }
          ],
          max_tokens: 1000,
          temperature: 0.3
        })
      })

      const data = await response.json()
      const assistantContent = data.choices?.[0]?.message?.content || 'No response from AI'

      // Try to parse as JSON
      try {
        // Extract JSON from response (may be wrapped in markdown code blocks)
        const jsonMatch = assistantContent.match(/\{[\s\S]*\}/)
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0])

          if (parsed.action === 'add_cuts' && Array.isArray(parsed.cuts)) {
            // Add suggested cuts
            const newCuts: CutSegment[] = parsed.cuts.map((c: {start: number, end: number}, i: number) => ({
              id: `cut-ai-${Date.now()}-${i}`,
              start: Number(c.start),
              end: Number(c.end)
            })).filter((c: CutSegment) => c.start < c.end && c.start >= 0 && c.end <= duration)

            if (newCuts.length > 0) {
              setCuts(prev => [...prev, ...newCuts].sort((a, b) => a.start - b.start))
            }

            setChatMessages(prev => [...prev, {
              id: `msg-${Date.now()}`,
              role: 'assistant',
              content: parsed.explanation || `Added ${newCuts.length} cut(s) to the timeline.`,
              suggestedCuts: newCuts
            }])
          } else {
            setChatMessages(prev => [...prev, {
              id: `msg-${Date.now()}`,
              role: 'assistant',
              content: parsed.explanation || assistantContent
            }])
          }
        } else {
          setChatMessages(prev => [...prev, {
            id: `msg-${Date.now()}`,
            role: 'assistant',
            content: assistantContent
          }])
        }
      } catch {
        // Not JSON, just show as text
        setChatMessages(prev => [...prev, {
          id: `msg-${Date.now()}`,
          role: 'assistant',
          content: assistantContent
        }])
      }
    } catch (error) {
      setChatMessages(prev => [...prev, {
        id: `msg-${Date.now()}`,
        role: 'assistant',
        content: `Error: ${error instanceof Error ? error.message : 'Failed to process command'}`
      }])
    } finally {
      setChatProcessing(false)
    }
  }

  useEffect(() => {
    const vid = videoRef.current
    if (!vid) return
    const handleLoaded = () => {
      if (vid.duration && isFinite(vid.duration)) setDuration(vid.duration)
    }
    vid.addEventListener('loadedmetadata', handleLoaded)
    return () => vid.removeEventListener('loadedmetadata', handleLoaded)
  }, [])

  useEffect(() => {
    const vid = videoRef.current
    if (!vid) return
    const handleTimeUpdate = () => setCurrentTime(vid.currentTime)
    vid.addEventListener('timeupdate', handleTimeUpdate)
    return () => vid.removeEventListener('timeupdate', handleTimeUpdate)
  }, [])

  useEffect(() => {
    const vid = videoRef.current
    if (!vid) return
    const handlePlay = () => setIsPlaying(true)
    const handlePause = () => setIsPlaying(false)
    vid.addEventListener('play', handlePlay)
    vid.addEventListener('pause', handlePause)
    return () => {
      vid.removeEventListener('play', handlePlay)
      vid.removeEventListener('pause', handlePause)
    }
  }, [])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) return
      const vid = videoRef.current
      if (!vid) return

      switch (e.key) {
        case ' ':
          e.preventDefault()
          if (isPlaying) vid.pause()
          else vid.play()
          break
        case 'i':
        case 'I':
          e.preventDefault()
          setCutStart(currentTime)
          break
        case 'o':
        case 'O':
          e.preventDefault()
          if (cutStart !== null && currentTime > cutStart) {
            const newCut: CutSegment = { id: `cut-${Date.now()}`, start: cutStart, end: currentTime }
            setCuts(prev => [...prev, newCut].sort((a, b) => a.start - b.start))
            setCutStart(null)
          }
          break
        case 'Delete':
        case 'Backspace':
          e.preventDefault()
          if (selectedOverlay) {
            setOverlays(prev => prev.filter(o => o.id !== selectedOverlay))
            setSelectedOverlay(null)
          } else if (selectedCut) {
            setCuts(prev => prev.filter(c => c.id !== selectedCut))
            setSelectedCut(null)
          }
          break
        case 'Escape':
          e.preventDefault()
          if (drawingOverlay) setDrawingOverlay(null)
          else if (overlayMode) setOverlayMode(false)
          else if (cutStart !== null) setCutStart(null)
          else onCancel()
          break
        case 'r':
        case 'R':
          e.preventDefault()
          setOverlayMode(prev => !prev)
          break
        case 's':
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault()
            if (cuts.length > 0 || overlays.length > 0) onSave(cuts, overlays)
          }
          break
        case 'ArrowLeft':
          e.preventDefault()
          vid.currentTime = Math.max(0, vid.currentTime - 5)
          break
        case 'ArrowRight':
          e.preventDefault()
          vid.currentTime = Math.min(duration, vid.currentTime + 5)
          break
        case 'j':
        case 'J':
          e.preventDefault()
          vid.currentTime = Math.max(0, vid.currentTime - 10)
          break
        case 'k':
        case 'K':
          e.preventDefault()
          if (isPlaying) vid.pause()
          else vid.play()
          break
        case 'l':
        case 'L':
          e.preventDefault()
          vid.currentTime = Math.min(duration, vid.currentTime + 10)
          break
        case ',':
          e.preventDefault()
          vid.currentTime = Math.max(0, vid.currentTime - 1/30)
          break
        case '.':
          e.preventDefault()
          vid.currentTime = Math.min(duration, vid.currentTime + 1/30)
          break
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [currentTime, cutStart, selectedCut, selectedOverlay, isPlaying, duration, cuts, overlays, overlayMode, drawingOverlay, onCancel, onSave])

  const handleTimelineClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!timelineRef.current || !videoRef.current) return
    const rect = timelineRef.current.getBoundingClientRect()
    const x = e.clientX - rect.left
    const percent = Math.max(0, Math.min(1, x / rect.width))
    videoRef.current.currentTime = percent * duration
  }

  const handlePlayheadMouseDown = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDraggingPlayhead(true)
    const vid = videoRef.current
    const timeline = timelineRef.current
    if (!vid || !timeline) return

    const handleMove = (moveE: MouseEvent) => {
      const rect = timeline.getBoundingClientRect()
      const x = moveE.clientX - rect.left
      const percent = Math.max(0, Math.min(1, x / rect.width))
      vid.currentTime = percent * duration
    }

    const handleUp = () => {
      setIsDraggingPlayhead(false)
      document.removeEventListener('mousemove', handleMove)
      document.removeEventListener('mouseup', handleUp)
    }

    document.addEventListener('mousemove', handleMove)
    document.addEventListener('mouseup', handleUp)
  }

  const outputDuration = duration - cuts.reduce((sum, cut) => sum + (cut.end - cut.start), 0)

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#000', display: 'flex', flexDirection: 'column', zIndex: 10000, fontFamily: 'Geist, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', borderBottom: '1px solid #222' }}>
        <button onClick={onCancel} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', background: 'transparent', border: '1px solid #333', borderRadius: 6, color: '#888', cursor: 'pointer', fontSize: 13 }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="15 18 9 12 15 6" /></svg>
          Back
        </button>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {/* Redact tool toggle */}
          <button
            onClick={() => setOverlayMode(!overlayMode)}
            style={{
              padding: '8px 12px',
              background: overlayMode ? '#f7b955' : 'transparent',
              border: '1px solid #333',
              borderRadius: 6,
              color: overlayMode ? '#000' : '#888',
              cursor: 'pointer',
              fontSize: 13,
              display: 'flex',
              alignItems: 'center',
              gap: 6
            }}
            title="Redact Tool (R) - Draw boxes to hide sensitive info"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <line x1="3" y1="9" x2="21" y2="9" />
              <line x1="9" y1="21" x2="9" y2="9" />
            </svg>
            Redact
          </button>
          {overlayMode && (
            <input
              type="color"
              value={overlayColor}
              onChange={(e) => setOverlayColor(e.target.value)}
              style={{ width: 32, height: 32, padding: 0, border: '1px solid #333', borderRadius: 4, cursor: 'pointer' }}
              title="Overlay color"
            />
          )}
          <button onClick={onCancel} style={{ padding: '8px 16px', background: 'transparent', border: '1px solid #333', borderRadius: 6, color: '#888', cursor: 'pointer', fontSize: 13 }}>Cancel</button>
          <button
            onClick={() => (cuts.length > 0 || overlays.length > 0) && onSave(cuts, overlays)}
            disabled={cuts.length === 0 && overlays.length === 0}
            style={{
              padding: '8px 16px',
              background: (cuts.length > 0 || overlays.length > 0) ? '#0070f3' : '#333',
              border: 'none',
              borderRadius: 6,
              color: '#fff',
              cursor: (cuts.length > 0 || overlays.length > 0) ? 'pointer' : 'not-allowed',
              fontSize: 13,
              fontWeight: 500,
              opacity: (cuts.length === 0 && overlays.length === 0) ? 0.5 : 1
            }}
          >
            Export ({cuts.length} cut{cuts.length !== 1 ? 's' : ''}{overlays.length > 0 ? `, ${overlays.length} redaction${overlays.length !== 1 ? 's' : ''}` : ''})
          </button>
        </div>
      </div>

      {/* Video player with overlay drawing */}
      <div
        ref={videoContainerRef}
        style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#000', overflow: 'hidden', padding: 24, position: 'relative' }}
        onMouseDown={(e) => {
          if (!overlayMode || !videoContainerRef.current || !videoRef.current) return
          const videoRect = videoRef.current.getBoundingClientRect()
          // Check if click is on the video
          if (e.clientX < videoRect.left || e.clientX > videoRect.right ||
              e.clientY < videoRect.top || e.clientY > videoRect.bottom) return

          const startX = ((e.clientX - videoRect.left) / videoRect.width) * 100
          const startY = ((e.clientY - videoRect.top) / videoRect.height) * 100
          setDrawingOverlay({ startX, startY, currentX: startX, currentY: startY })
        }}
        onMouseMove={(e) => {
          if (!drawingOverlay || !videoRef.current) return
          const videoRect = videoRef.current.getBoundingClientRect()
          const currentX = Math.max(0, Math.min(100, ((e.clientX - videoRect.left) / videoRect.width) * 100))
          const currentY = Math.max(0, Math.min(100, ((e.clientY - videoRect.top) / videoRect.height) * 100))
          setDrawingOverlay(prev => prev ? { ...prev, currentX, currentY } : null)
        }}
        onMouseUp={() => {
          if (!drawingOverlay) return
          const { startX, startY, currentX, currentY } = drawingOverlay
          const x = Math.min(startX, currentX)
          const y = Math.min(startY, currentY)
          const width = Math.abs(currentX - startX)
          const height = Math.abs(currentY - startY)

          // Only create overlay if it has some size
          if (width > 1 && height > 1) {
            const newOverlay: VideoOverlay = {
              id: `overlay-${Date.now()}`,
              type: 'solid',
              x,
              y,
              width,
              height,
              startTime: currentTime,
              endTime: duration,
              color: overlayColor
            }
            setOverlays(prev => [...prev, newOverlay])
          }
          setDrawingOverlay(null)
        }}
        onMouseLeave={() => {
          if (drawingOverlay) setDrawingOverlay(null)
        }}
      >
        <div style={{ position: 'relative' }}>
          <video
            ref={videoRef}
            src={videoSrc}
            style={{
              maxWidth: '100%',
              maxHeight: 'calc(100vh - 300px)',
              borderRadius: 8,
              background: '#111',
              cursor: overlayMode ? 'crosshair' : 'pointer'
            }}
            onClick={(e) => {
              if (overlayMode) { e.stopPropagation(); return } // Don't toggle play when in redact mode
              const vid = videoRef.current; if (!vid) return; if (isPlaying) vid.pause(); else vid.play()
            }}
          />
          {/* Overlay previews - show overlays active at current time */}
          {overlays.filter(o => currentTime >= o.startTime && currentTime <= o.endTime).map(overlay => (
            <div
              key={overlay.id}
              onClick={(e) => { e.stopPropagation(); setSelectedOverlay(selectedOverlay === overlay.id ? null : overlay.id) }}
              style={{
                position: 'absolute',
                left: `${overlay.x}%`,
                top: `${overlay.y}%`,
                width: `${overlay.width}%`,
                height: `${overlay.height}%`,
                background: overlay.color,
                border: selectedOverlay === overlay.id ? '2px solid #0070f3' : '1px solid rgba(255,255,255,0.3)',
                cursor: 'pointer',
                pointerEvents: 'auto'
              }}
              title={`Redaction: ${formatTime(overlay.startTime)} - ${formatTime(overlay.endTime)}`}
            />
          ))}
          {/* Drawing preview */}
          {drawingOverlay && (
            <div
              style={{
                position: 'absolute',
                left: `${Math.min(drawingOverlay.startX, drawingOverlay.currentX)}%`,
                top: `${Math.min(drawingOverlay.startY, drawingOverlay.currentY)}%`,
                width: `${Math.abs(drawingOverlay.currentX - drawingOverlay.startX)}%`,
                height: `${Math.abs(drawingOverlay.currentY - drawingOverlay.startY)}%`,
                background: overlayColor,
                opacity: 0.7,
                border: '2px dashed #fff',
                pointerEvents: 'none'
              }}
            />
          )}
        </div>
      </div>

      {/* Playback controls */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 16, padding: '12px 16px', borderTop: '1px solid #222' }}>
        <button onClick={() => { const vid = videoRef.current; if (!vid) return; if (isPlaying) vid.pause(); else vid.play() }} style={{ width: 40, height: 40, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#111', border: '1px solid #333', borderRadius: 6, color: '#fff', cursor: 'pointer' }} title="Play/Pause (Space or K)">
          {isPlaying ? <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1" /><rect x="14" y="4" width="4" height="16" rx="1" /></svg> : <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><polygon points="5,3 19,12 5,21" /></svg>}
        </button>
        <span style={{ color: '#fff', fontFamily: 'Geist Mono, monospace', fontSize: 14, minWidth: 80 }}>{formatTime(currentTime)}</span>
        <span style={{ color: '#666' }}>/</span>
        <span style={{ color: '#888', fontFamily: 'Geist Mono, monospace', fontSize: 14, minWidth: 80 }}>{formatTime(duration)}</span>
        <select value={playbackRate} onChange={(e) => { const rate = Number(e.target.value); setPlaybackRate(rate); if (videoRef.current) videoRef.current.playbackRate = rate }} style={{ padding: '6px 10px', background: '#111', border: '1px solid #333', borderRadius: 6, color: '#fff', fontSize: 13, cursor: 'pointer' }}>
          <option value={0.5}>0.5x</option>
          <option value={1}>1x</option>
          <option value={1.5}>1.5x</option>
          <option value={2}>2x</option>
        </select>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#888" strokeWidth="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" /><path d="M15.54 8.46a5 5 0 0 1 0 7.07" /></svg>
          <input type="range" min="0" max="1" step="0.1" value={volume} onChange={(e) => { const v = Number(e.target.value); setVolume(v); if (videoRef.current) videoRef.current.volume = v }} style={{ width: 80, accentColor: '#0070f3' }} />
        </div>
        <div style={{ marginLeft: 'auto', color: '#666', fontSize: 12 }}>
          Output: <span style={{ color: '#0070f3', fontWeight: 500 }}>{formatTime(outputDuration)}</span>
          {cuts.length > 0 && <span style={{ color: '#666' }}> (removing {formatTime(duration - outputDuration)})</span>}
        </div>
      </div>

      {/* Timeline */}
      <div style={{ padding: '16px', borderTop: '1px solid #222' }}>
        <div ref={timelineRef} onClick={handleTimelineClick} style={{ position: 'relative', height: 48, background: '#111', borderRadius: 6, cursor: 'pointer', overflow: 'hidden', border: '1px solid #333' }}>
          {/* Cut segments (red) */}
          {cuts.map(cut => (
            <div key={cut.id} onClick={(e) => { e.stopPropagation(); setSelectedCut(selectedCut === cut.id ? null : cut.id); setSelectedOverlay(null) }} style={{ position: 'absolute', top: 0, bottom: 0, left: `${(cut.start / duration) * 100}%`, width: `${((cut.end - cut.start) / duration) * 100}%`, background: selectedCut === cut.id ? 'rgba(255, 26, 26, 0.6)' : 'rgba(255, 26, 26, 0.4)', borderLeft: selectedCut === cut.id ? '2px solid #ff1a1a' : '1px solid rgba(255, 26, 26, 0.8)', borderRight: selectedCut === cut.id ? '2px solid #ff1a1a' : '1px solid rgba(255, 26, 26, 0.8)', cursor: 'pointer', zIndex: 1 }} title={`Cut: ${formatTime(cut.start)} - ${formatTime(cut.end)}`}>
              <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', fontSize: 10, color: '#fff', fontWeight: 500, opacity: 0.8, pointerEvents: 'none' }}>✂️</div>
            </div>
          ))}
          {/* Overlay segments (purple/blue) */}
          {overlays.map(overlay => (
            <div
              key={overlay.id}
              onClick={(e) => { e.stopPropagation(); setSelectedOverlay(selectedOverlay === overlay.id ? null : overlay.id); setSelectedCut(null) }}
              style={{
                position: 'absolute',
                top: 4,
                bottom: 4,
                left: `${(overlay.startTime / duration) * 100}%`,
                width: `${((overlay.endTime - overlay.startTime) / duration) * 100}%`,
                background: selectedOverlay === overlay.id ? 'rgba(112, 0, 243, 0.6)' : 'rgba(112, 0, 243, 0.3)',
                borderLeft: selectedOverlay === overlay.id ? '2px solid #7000f3' : '1px solid rgba(112, 0, 243, 0.6)',
                borderRight: selectedOverlay === overlay.id ? '2px solid #7000f3' : '1px solid rgba(112, 0, 243, 0.6)',
                borderRadius: 4,
                cursor: 'pointer',
                zIndex: 2
              }}
              title={`Redaction: ${formatTime(overlay.startTime)} - ${formatTime(overlay.endTime)}`}
            >
              <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', fontSize: 10, color: '#fff', fontWeight: 500, opacity: 0.8, pointerEvents: 'none' }}>▓</div>
            </div>
          ))}
          {cutStart !== null && <div style={{ position: 'absolute', top: 0, bottom: 0, left: `${(cutStart / duration) * 100}%`, width: currentTime > cutStart ? `${((currentTime - cutStart) / duration) * 100}%` : 2, background: 'rgba(247, 185, 85, 0.4)', borderLeft: '2px solid #f7b955', zIndex: 3 }} />}
          <div onMouseDown={handlePlayheadMouseDown} style={{ position: 'absolute', top: 0, bottom: 0, left: `${(currentTime / duration) * 100}%`, width: 3, background: '#fff', cursor: 'ew-resize', zIndex: 10, boxShadow: '0 0 8px rgba(255,255,255,0.5)' }}>
            <div style={{ position: 'absolute', top: -6, left: -5, width: 13, height: 13, background: '#fff', borderRadius: '50%', boxShadow: '0 2px 4px rgba(0,0,0,0.3)' }} />
          </div>
        </div>

        {/* Cut controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 12 }}>
          <button onClick={() => setCutStart(currentTime)} style={{ padding: '8px 16px', background: cutStart !== null ? '#f7b955' : '#111', border: '1px solid #333', borderRadius: 6, color: cutStart !== null ? '#000' : '#fff', cursor: 'pointer', fontSize: 13, fontWeight: cutStart !== null ? 600 : 400 }} title="Mark cut start (I)">
            {cutStart !== null ? `Cut from ${formatTime(cutStart)}` : 'Mark Start (I)'}
          </button>
          {cutStart !== null && (
            <>
              <button onClick={() => { if (currentTime > cutStart) { const newCut: CutSegment = { id: `cut-${Date.now()}`, start: cutStart, end: currentTime }; setCuts(prev => [...prev, newCut].sort((a, b) => a.start - b.start)); setCutStart(null) } }} disabled={currentTime <= cutStart} style={{ padding: '8px 16px', background: currentTime > cutStart ? '#ff1a1a' : '#333', border: 'none', borderRadius: 6, color: '#fff', cursor: currentTime > cutStart ? 'pointer' : 'not-allowed', fontSize: 13, fontWeight: 500 }} title="Mark cut end (O)">Mark End (O)</button>
              <button onClick={() => setCutStart(null)} style={{ padding: '8px 12px', background: 'transparent', border: '1px solid #333', borderRadius: 6, color: '#888', cursor: 'pointer', fontSize: 13 }} title="Cancel (Escape)">Cancel</button>
            </>
          )}
          {selectedCut && <button onClick={() => { setCuts(prev => prev.filter(c => c.id !== selectedCut)); setSelectedCut(null) }} style={{ padding: '8px 16px', background: '#dc2626', border: 'none', borderRadius: 6, color: '#fff', cursor: 'pointer', fontSize: 13, fontWeight: 500, marginLeft: 'auto' }} title="Delete cut (Delete)">Delete Cut</button>}
          {selectedOverlay && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginLeft: 'auto' }}>
              <span style={{ color: '#888', fontSize: 12 }}>
                Redaction: {formatTime(overlays.find(o => o.id === selectedOverlay)?.startTime || 0)} - {formatTime(overlays.find(o => o.id === selectedOverlay)?.endTime || 0)}
              </span>
              <button
                onClick={() => {
                  const overlay = overlays.find(o => o.id === selectedOverlay)
                  if (overlay) {
                    setOverlays(prev => prev.map(o => o.id === selectedOverlay ? { ...o, startTime: currentTime } : o))
                  }
                }}
                style={{ padding: '6px 10px', background: '#111', border: '1px solid #333', borderRadius: 6, color: '#888', cursor: 'pointer', fontSize: 11 }}
                title="Set start to current time"
              >
                Start Here
              </button>
              <button
                onClick={() => {
                  const overlay = overlays.find(o => o.id === selectedOverlay)
                  if (overlay) {
                    setOverlays(prev => prev.map(o => o.id === selectedOverlay ? { ...o, endTime: currentTime } : o))
                  }
                }}
                style={{ padding: '6px 10px', background: '#111', border: '1px solid #333', borderRadius: 6, color: '#888', cursor: 'pointer', fontSize: 11 }}
                title="Set end to current time"
              >
                End Here
              </button>
              <button onClick={() => { setOverlays(prev => prev.filter(o => o.id !== selectedOverlay)); setSelectedOverlay(null) }} style={{ padding: '8px 16px', background: '#dc2626', border: 'none', borderRadius: 6, color: '#fff', cursor: 'pointer', fontSize: 13, fontWeight: 500 }} title="Delete redaction (Delete)">Delete Redaction</button>
            </div>
          )}
          {cuts.length > 0 && !selectedCut && !selectedOverlay && <div style={{ marginLeft: 'auto', color: '#666', fontSize: 12 }}>{cuts.length} cut{cuts.length !== 1 ? 's' : ''}{overlays.length > 0 ? `, ${overlays.length} redaction${overlays.length !== 1 ? 's' : ''}` : ''}</div>}
          {overlays.length > 0 && cuts.length === 0 && !selectedCut && !selectedOverlay && <div style={{ marginLeft: 'auto', color: '#666', fontSize: 12 }}>{overlays.length} redaction{overlays.length !== 1 ? 's' : ''}</div>}
        </div>

        {/* Shortcuts hint */}
        <div style={{ display: 'flex', gap: 16, marginTop: 12, padding: '8px 12px', background: '#0a0a0a', borderRadius: 6, fontSize: 11, color: '#666', flexWrap: 'wrap' }}>
          <span><kbd style={{ color: '#888', background: '#222', padding: '2px 6px', borderRadius: 3 }}>Space</kbd> Play/Pause</span>
          <span><kbd style={{ color: '#888', background: '#222', padding: '2px 6px', borderRadius: 3 }}>I</kbd> Mark start</span>
          <span><kbd style={{ color: '#888', background: '#222', padding: '2px 6px', borderRadius: 3 }}>O</kbd> Mark end</span>
          <span><kbd style={{ color: '#888', background: '#222', padding: '2px 6px', borderRadius: 3 }}>R</kbd> Redact tool</span>
          <span><kbd style={{ color: '#888', background: '#222', padding: '2px 6px', borderRadius: 3 }}>Del</kbd> Remove selected</span>
          <span><kbd style={{ color: '#888', background: '#222', padding: '2px 6px', borderRadius: 3 }}>←/→</kbd> Seek 5s</span>
          <span><kbd style={{ color: '#888', background: '#222', padding: '2px 6px', borderRadius: 3 }}>J/K/L</kbd> YouTube-style</span>
          <span><kbd style={{ color: '#888', background: '#222', padding: '2px 6px', borderRadius: 3 }}>,/.</kbd> Frame step</span>
        </div>

        {/* AI Chat Panel */}
        <div style={{ marginTop: 12 }}>
          <button
            onClick={() => setChatExpanded(!chatExpanded)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '8px 12px',
              background: chatExpanded ? '#111' : 'transparent',
              border: '1px solid #333',
              borderRadius: 6,
              color: '#888',
              cursor: 'pointer',
              fontSize: 13,
              width: '100%',
              justifyContent: 'space-between'
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              </svg>
              AI Edit Commands
              {!openRouterKey && !apiKey && <span style={{ color: '#f7b955', fontSize: 11 }}>(API key required)</span>}
            </span>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ transform: chatExpanded ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s' }}>
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>

          {chatExpanded && (
            <div style={{ marginTop: 8, background: '#0a0a0a', border: '1px solid #222', borderRadius: 6, overflow: 'hidden' }}>
              {/* Chat messages */}
              <div style={{ maxHeight: 200, overflowY: 'auto', padding: 12 }}>
                {chatMessages.length === 0 ? (
                  <div style={{ color: '#666', fontSize: 12, textAlign: 'center', padding: '16px 0' }}>
                    {video.transcriptSegments ? (
                      <>
                        <p style={{ marginBottom: 8 }}>Try commands like:</p>
                        <p style={{ color: '#888' }}>"Remove the first 10 seconds"</p>
                        <p style={{ color: '#888' }}>"Cut out when I say um"</p>
                        <p style={{ color: '#888' }}>"Trim after I say thank you"</p>
                      </>
                    ) : (
                      <p>Transcribe the video first to enable smart editing commands</p>
                    )}
                  </div>
                ) : (
                  chatMessages.map(msg => (
                    <div
                      key={msg.id}
                      style={{
                        marginBottom: 8,
                        padding: '8px 12px',
                        borderRadius: 6,
                        background: msg.role === 'user' ? '#1a1a1a' : '#111',
                        color: msg.role === 'user' ? '#fff' : '#ccc',
                        fontSize: 13
                      }}
                    >
                      <div style={{ marginBottom: 4, fontSize: 10, color: '#666', fontWeight: 500 }}>
                        {msg.role === 'user' ? 'You' : 'AI'}
                      </div>
                      <div style={{ whiteSpace: 'pre-wrap' }}>{msg.content}</div>
                      {msg.suggestedCuts && msg.suggestedCuts.length > 0 && (
                        <div style={{ marginTop: 8, padding: '8px', background: 'rgba(255, 26, 26, 0.1)', borderRadius: 4, fontSize: 11 }}>
                          <div style={{ color: '#ff6b6b', marginBottom: 4 }}>Added cuts:</div>
                          {msg.suggestedCuts.map((cut, i) => (
                            <div key={i} style={{ color: '#888' }}>
                              • {formatTime(cut.start)} - {formatTime(cut.end)}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}
                {chatProcessing && (
                  <div style={{ padding: '8px 12px', color: '#888', fontSize: 12 }}>
                    <span style={{ display: 'inline-block', animation: 'pulse 1s infinite' }}>Processing...</span>
                  </div>
                )}
              </div>

              {/* Chat input */}
              <div style={{ display: 'flex', gap: 8, padding: 12, borderTop: '1px solid #222' }}>
                <input
                  ref={chatInputRef}
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      handleChatSubmit()
                    }
                  }}
                  placeholder={video.transcriptSegments ? "Type a command... (e.g., 'remove silences')" : "Transcribe video first for smart editing"}
                  disabled={chatProcessing || (!openRouterKey && !apiKey)}
                  style={{
                    flex: 1,
                    padding: '10px 14px',
                    background: '#111',
                    border: '1px solid #333',
                    borderRadius: 6,
                    color: '#fff',
                    fontSize: 13,
                    outline: 'none'
                  }}
                />
                <button
                  onClick={handleChatSubmit}
                  disabled={chatProcessing || !chatInput.trim() || (!openRouterKey && !apiKey)}
                  style={{
                    padding: '10px 16px',
                    background: chatInput.trim() && (openRouterKey || apiKey) ? '#0070f3' : '#333',
                    border: 'none',
                    borderRadius: 6,
                    color: '#fff',
                    cursor: chatInput.trim() && (openRouterKey || apiKey) ? 'pointer' : 'not-allowed',
                    fontSize: 13,
                    fontWeight: 500,
                    opacity: chatProcessing ? 0.5 : 1
                  }}
                >
                  {chatProcessing ? '...' : 'Send'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ============================================================================
// Main App Component
// ============================================================================

export default function App() {
  const [state, setState] = useState<RecordingState>('idle')
  const [seconds, setSeconds] = useState(0)
  const [version] = useState(CHANGELOG[0]?.version || '0.1.102')
  const [view, setView] = useState<View>('main')
  const [mainTab, setMainTab] = useState<'videos' | 'screenshots'>('videos')
  const [viewMode, setViewMode] = useState<'tile' | 'list'>(() => {
    const saved = localStorage.getItem('sc2-view-mode')
    return (saved === 'tile' || saved === 'list') ? saved : 'tile'
  })
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general')
  const [screenshotsExpanded, setScreenshotsExpanded] = useState(false)
  const [videos, setVideos] = useState<VideoInfo[]>([])
  const [screenshots, setScreenshots] = useState<ScreenshotInfo[]>([])
  const [codec, setCodec] = useState<Codec>('av1')
  const [bitrate, setBitrate] = useState<Bitrate>('1000000')
  const [encoder, setEncoder] = useState<Encoder>('auto')
  const [availableEncoders, setAvailableEncoders] = useState<string[]>(['cpu'])
  const [encoderCodecs, setEncoderCodecs] = useState<Record<string, string[]>>({ cpu: ['h264', 'hevc', 'vp9', 'av1'] })
  const [audioQuality, setAudioQuality] = useState<'basic' | 'enhanced' | 'studio'>('enhanced')
  const [saveLocation, setSaveLocation] = useState<string>('')
  const [apiKey, setApiKey] = useState('')
  const [openRouterKey, setOpenRouterKey] = useState('')
  const [ffmpegAvailable, setFfmpegAvailable] = useState(false)
  const [ffmpegInstalling, setFfmpegInstalling] = useState(false)
  const [ffmpegRecording, setFfmpegRecording] = useState(false)
  const [, setFfmpegOutputPath] = useState<string | null>(null)
  const [uploadSecret, setUploadSecret] = useState('')
  const [microphones, setMicrophones] = useState<MediaDeviceInfo[]>([])
  const [selectedMic, setSelectedMic] = useState<string>('default')
  const [availableWebcams, setAvailableWebcams] = useState<string[]>([])
  const [selectedWebcam, setSelectedWebcam] = useState<string>('')  // Empty = no webcam overlay
  const [webcamEnabled, setWebcamEnabled] = useState(false)  // Toggle for webcam overlay
  const [selectedVideo, setSelectedVideo] = useState<VideoInfo | null>(null)
  const [editingFilename, setEditingFilename] = useState(false)
  const [tempFilename, setTempFilename] = useState('')
  const [uploading, setUploading] = useState(false)
  const [importing, setImporting] = useState(false)
  const [importProgress, setImportProgress] = useState('')
  const [debugLogs, setDebugLogs] = useState<string[]>([])
  const [activeTab, setActiveTab] = useState<'summary' | 'transcript' | 'keyframes' | 'edit' | 'chat'>('summary')
  const [videoChatMessages, setVideoChatMessages] = useState<{id: string, role: 'user' | 'assistant', content: string}[]>([])
  const [videoChatInput, setVideoChatInput] = useState('')
  const [videoChatProcessing, setVideoChatProcessing] = useState(false)
  const [trimStart, setTrimStart] = useState<number>(0)
  const [trimEnd, setTrimEnd] = useState<number | null>(null)
  const [trimming, setTrimming] = useState(false)
  // Silence detection state
  const [silenceSegments, setSilenceSegments] = useState<{start: number, end: number, duration: number}[]>([])
  const [detectingSilence, setDetectingSilence] = useState(false)
  const [silenceThreshold, setSilenceThreshold] = useState(-50) // dB
  const [silenceMinDuration, setSilenceMinDuration] = useState(1.0) // seconds
  // Filler word detection state
  const [fillerSegments, setFillerSegments] = useState<{start: number, end: number, text: string, fillers: string[]}[]>([])
  // Transcript-based editing state
  const [selectedTranscriptIndices, setSelectedTranscriptIndices] = useState<Set<number>>(new Set())
  const [processingTranscriptCuts, setProcessingTranscriptCuts] = useState(false)
  const plyrRef = useRef<any>(null)
  const [videoDetailKey, setVideoDetailKey] = useState(0)
  const [editingScreenshot, setEditingScreenshot] = useState<ScreenshotInfo | null>(null)
  const [editingVideo, setEditingVideo] = useState<VideoInfo | null>(null)
  const imageEditorRef = useRef<any>(null)
  const [focusedId, setFocusedId] = useState<string | null>(null) // null means no item focused
  const [regionSelectActive, setRegionSelectActive] = useState(false) // Region selection overlay active
  const [regionSelectMode, setRegionSelectMode] = useState<'save' | 'edit'>('save') // 'save' = Ctrl+Alt+A, 'edit' = Ctrl+Alt+Z (opens editor)
  // Frozen screenshot info for region selection - includes path and monitor offset for coordinate conversion
  const [frozenScreenshotInfo, setFrozenScreenshotInfo] = useState<{ path: string; monitorX: number; monitorY: number } | null>(null)
  const focusedIdRef = useRef<string | null>(null) // Ref to avoid stale closures in event handlers
  const saveLocationRef = useRef<string>(localStorage.getItem('sc2-savelocation') || '') // Initialize from localStorage for instant hotkey access
  const uploadSecretRef = useRef<string>(localStorage.getItem('sc2-upload-secret') || '') // Initialize from localStorage for instant hotkey access
  const screenshotInProgressRef = useRef<boolean>(false) // Lock to prevent concurrent screenshot operations
  const settingsContentRef = useRef<HTMLDivElement>(null) // Ref for settings content area to focus after j/k navigation
  const [selectedScreenshot, setSelectedScreenshot] = useState<ScreenshotInfo | null>(null)
  const [editingScreenshotFilename, setEditingScreenshotFilename] = useState(false)
  const [tempScreenshotFilename, setTempScreenshotFilename] = useState('')

  // Drag-and-drop state
  const [isDraggingFile, setIsDraggingFile] = useState(false)
  const [draggedFileType, setDraggedFileType] = useState<'video' | 'image' | 'mixed' | 'unknown' | null>(null)

  // Theme state - persisted to localStorage
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('sc2-theme')
    return (saved === 'light' || saved === 'dark' || saved === 'system') ? saved : 'system'
  })
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() => getResolvedTheme(
    (localStorage.getItem('sc2-theme') as ThemeMode) || 'system'
  ))
  const theme = themes[resolvedTheme]

  // Listen for system theme changes
  useEffect(() => {
    const updateResolvedTheme = () => {
      setResolvedTheme(getResolvedTheme(themeMode))
    }
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    mediaQuery.addEventListener('change', updateResolvedTheme)
    updateResolvedTheme()
    return () => mediaQuery.removeEventListener('change', updateResolvedTheme)
  }, [themeMode])

  // Persist theme mode
  const changeTheme = (mode: ThemeMode) => {
    setThemeMode(mode)
    localStorage.setItem('sc2-theme', mode)
    setResolvedTheme(getResolvedTheme(mode))
  }

  // Create themed styles
  const styles = createThemedStyles(theme)

  // Force cleanup of Plyr player when leaving video detail
  useEffect(() => {
    if (!selectedVideo) {
      // Destroy Plyr instance when leaving video detail view
      if (plyrRef.current?.plyr) {
        try {
          plyrRef.current.plyr.destroy()
        } catch (e) {
          console.log('Plyr cleanup error (safe to ignore):', e)
        }
        plyrRef.current = null
      }
      // Increment key to force fresh mount next time
      setVideoDetailKey(k => k + 1)
    }
  }, [selectedVideo])

  // Clear video chat when switching videos
  useEffect(() => {
    setVideoChatMessages([])
    setVideoChatInput('')
  }, [selectedVideo?.id])

  const addLog = (message: string) => {
    const timestamp = new Date().toLocaleTimeString()
    setDebugLogs(prev => [`[${timestamp}] ${message}`, ...prev].slice(0, 50))
    console.log(`[SC2] ${message}`)
    // Write to log file
    invoke('write_log', { message }).catch(err => console.error('Log write failed:', err))
  }

  const openLogFile = async () => {
    try {
      const logPath = await invoke<string>('get_log_path_cmd')
      await invoke('open_folder', { path: logPath })
    } catch (err) {
      addLog(`Error opening log file: ${err}`)
    }
  }

  const toggleViewMode = () => {
    const newMode = viewMode === 'tile' ? 'list' : 'tile'
    setViewMode(newMode)
    localStorage.setItem('sc2-view-mode', newMode)
  }

  const recorder = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[] | null>(null)
  const timer = useRef<number | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const recordingStartTime = useRef<number | null>(null)

  // Version is now read from CHANGELOG[0] at init time

  // Check if FFmpeg is available (deferred to improve startup performance)
  useEffect(() => {
    const timer = setTimeout(() => {
      invoke<boolean>('check_ffmpeg').then(available => {
        setFfmpegAvailable(available)
        addLog(`FFmpeg available: ${available}`)
      }).catch(() => setFfmpegAvailable(false))
    }, 1000) // Delay 1 second to allow UI to render first
    return () => clearTimeout(timer)
  }, [])

  // Enumerate microphones (deferred to improve startup performance)
  useEffect(() => {
    const enumerateMics = async () => {
      try {
        // Request permission first to get device labels
        await navigator.mediaDevices.getUserMedia({ audio: true }).then(s => s.getTracks().forEach(t => t.stop()))
        const devices = await navigator.mediaDevices.enumerateDevices()
        const mics = devices.filter(d => d.kind === 'audioinput')
        setMicrophones(mics)
        // Load saved preference
        const savedMic = localStorage.getItem('sc2-microphone')
        if (savedMic && mics.some(m => m.deviceId === savedMic)) {
          setSelectedMic(savedMic)
        }
        addLog(`Found ${mics.length} microphone(s)`)
      } catch (e) {
        addLog(`Could not enumerate microphones: ${e}`)
      }
    }
    // Defer mic enumeration to avoid blocking startup
    const timer = setTimeout(() => {
      enumerateMics()
    }, 1500) // Delay 1.5 seconds - runs after FFmpeg check
    // Re-enumerate when devices change
    navigator.mediaDevices.addEventListener('devicechange', enumerateMics)
    return () => {
      clearTimeout(timer)
      navigator.mediaDevices.removeEventListener('devicechange', enumerateMics)
    }
  }, [])

  // Install FFmpeg via winget
  const installFfmpeg = async () => {
    setFfmpegInstalling(true)
    addLog('Installing FFmpeg via winget...')
    try {
      await invoke('install_ffmpeg')
      addLog('FFmpeg installed successfully!')
      // Re-check availability
      const available = await invoke<boolean>('check_ffmpeg')
      setFfmpegAvailable(available)
      if (available) {
        alert('FFmpeg installed successfully! Ctrl+Alt+R will now record instantly without the picker.')
      }
    } catch (e) {
      addLog(`FFmpeg installation failed: ${e}`)
      alert(`Installation failed: ${e}\n\nYou can install manually: winget install Gyan.FFmpeg`)
    } finally {
      setFfmpegInstalling(false)
    }
  }

  // IndexedDB helpers for persisting keyframes (localStorage has quota limits)
  const openKeyframesDB = (): Promise<IDBDatabase> => {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('screencast2-keyframes', 1)
      request.onupgradeneeded = (e) => {
        const db = (e.target as IDBOpenDBRequest).result
        if (!db.objectStoreNames.contains('keyframes')) {
          db.createObjectStore('keyframes', { keyPath: 'videoId' })
        }
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  }

  const saveKeyframesToDB = async (videoId: string, keyframes: Keyframe[]) => {
    try {
      const db = await openKeyframesDB()
      const tx = db.transaction('keyframes', 'readwrite')
      tx.objectStore('keyframes').put({ videoId, data: keyframes })
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve
        tx.onerror = () => reject(tx.error)
      })
      db.close()
    } catch (e) {
      console.error('Failed to save keyframes to IndexedDB:', e)
    }
  }

  const loadAllKeyframesFromDB = async (): Promise<Map<string, Keyframe[]>> => {
    const keyframesMap = new Map<string, Keyframe[]>()
    try {
      const db = await openKeyframesDB()
      const tx = db.transaction('keyframes', 'readonly')
      const store = tx.objectStore('keyframes')
      const allRecords = await new Promise<{ videoId: string; data: Keyframe[] }[]>((resolve, reject) => {
        const request = store.getAll()
        request.onsuccess = () => resolve(request.result || [])
        request.onerror = () => reject(request.error)
      })
      db.close()
      for (const record of allRecords) {
        keyframesMap.set(record.videoId, record.data)
      }
    } catch (e) {
      console.error('Failed to load all keyframes from IndexedDB:', e)
    }
    return keyframesMap
  }

  const deleteKeyframesFromDB = async (videoId: string) => {
    try {
      const db = await openKeyframesDB()
      const tx = db.transaction('keyframes', 'readwrite')
      tx.objectStore('keyframes').delete(videoId)
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve
        tx.onerror = () => reject(tx.error)
      })
      db.close()
    } catch (e) {
      console.error('Failed to delete keyframes from IndexedDB:', e)
    }
  }

  // Load videos from localStorage, then merge keyframes from IndexedDB
  useEffect(() => {
    const loadVideosAndKeyframes = async () => {
      const stored = localStorage.getItem('sc2-videos')
      if (stored) {
        try {
          const parsedVideos = JSON.parse(stored) as VideoInfo[]
          // Load all keyframes from IndexedDB and merge
          const keyframesMap = await loadAllKeyframesFromDB()
          const videosWithKeyframes = parsedVideos.map(v => {
            const keyframes = keyframesMap.get(v.id)
            return keyframes ? { ...v, keyframes } : v
          })
          setVideos(videosWithKeyframes)
        } catch {}
      }
    }
    loadVideosAndKeyframes()
  }, [])

  // Load screenshots from localStorage
  useEffect(() => {
    const stored = localStorage.getItem('sc2-screenshots')
    if (stored) {
      try {
        setTimeout(() => {
          setScreenshots(JSON.parse(stored))
        }, 0)
      } catch {}
    }
  }, [])

  // Load codec preference
  useEffect(() => {
    const stored = localStorage.getItem('sc2-codec') as Codec | null
    if (stored === 'av1' || stored === 'vp9' || stored === 'mp4') {
      setCodec(stored)
    }
  }, [])

  // Load bitrate preference
  useEffect(() => {
    const stored = localStorage.getItem('sc2-bitrate') as Bitrate | null
    if (stored) {
      setBitrate(stored)
    }
  }, [])

  // Load audio quality preference
  useEffect(() => {
    const stored = localStorage.getItem('sc2-audioquality')
    if (stored === 'basic' || stored === 'enhanced' || stored === 'studio') {
      setAudioQuality(stored)
    }
  }, [])

  // Load encoder preference and detect available encoders (deferred + cached for startup performance)
  useEffect(() => {
    // Load saved preference
    const stored = localStorage.getItem('sc2-encoder') as Encoder | null
    if (stored === 'auto' || stored === 'qsv' || stored === 'nvenc' || stored === 'cpu') {
      setEncoder(stored)
    }

    // Check for cached encoders first (valid for 24 hours)
    const cachedEncoders = localStorage.getItem('sc2-encoders-cache')
    const cachedCodecs = localStorage.getItem('sc2-encoder-codecs-cache')
    const cacheTime = localStorage.getItem('sc2-encoders-cache-time')
    const cacheValid = cacheTime && (Date.now() - parseInt(cacheTime)) < 24 * 60 * 60 * 1000

    if (cachedEncoders && cachedCodecs && cacheValid) {
      const encoders = JSON.parse(cachedEncoders)
      const codecs = JSON.parse(cachedCodecs)
      setAvailableEncoders(encoders)
      setEncoderCodecs(codecs)
      addLog(`Available encoders (cached): ${encoders.join(', ')}`)
      return
    }

    // Defer encoder detection - slowest operation (~2-5 seconds)
    const timer = setTimeout(async () => {
      try {
        const [encoders, codecsMap] = await Promise.all([
          invoke<string[]>('detect_encoders'),
          invoke<Record<string, string[]>>('detect_encoder_codecs')
        ])
        setAvailableEncoders(encoders)
        setEncoderCodecs(codecsMap)
        // Cache the results for faster future startups
        localStorage.setItem('sc2-encoders-cache', JSON.stringify(encoders))
        localStorage.setItem('sc2-encoder-codecs-cache', JSON.stringify(codecsMap))
        localStorage.setItem('sc2-encoders-cache-time', Date.now().toString())
        addLog(`Available encoders: ${encoders.join(', ')}`)
      } catch {
        setAvailableEncoders(['cpu'])
        setEncoderCodecs({ cpu: ['h264', 'hevc', 'vp9', 'av1'] })
      }
    }, 2000) // Delay 2 seconds - runs after FFmpeg check and mic enumeration
    return () => clearTimeout(timer)
  }, [])

  // Load webcam preference and detect available webcams (deferred)
  useEffect(() => {
    // Load saved webcam preference
    const storedEnabled = localStorage.getItem('sc2-webcam-enabled')
    const storedDevice = localStorage.getItem('sc2-webcam-device')
    if (storedEnabled === 'true') {
      setWebcamEnabled(true)
    }
    if (storedDevice) {
      setSelectedWebcam(storedDevice)
    }

    // Detect webcams after 2.5 seconds (runs after encoder detection)
    const timer = setTimeout(async () => {
      try {
        const webcams = await invoke<string[]>('detect_webcams')
        setAvailableWebcams(webcams)
        addLog(`Available webcams: ${webcams.length > 0 ? webcams.join(', ') : 'None detected'}`)
        // Auto-select first webcam if none selected but list available
        if (webcams.length > 0 && !storedDevice) {
          setSelectedWebcam(webcams[0])
          localStorage.setItem('sc2-webcam-device', webcams[0])
        }
      } catch {
        addLog('Webcam detection failed')
        setAvailableWebcams([])
      }
    }, 2500)
    return () => clearTimeout(timer)
  }, [])

  // Load save location
  useEffect(() => {
    const stored = localStorage.getItem('sc2-savelocation')
    if (stored) {
      setSaveLocation(stored)
    } else {
      // Default to Videos/Screencast2 folder
      invoke<string>('get_default_save_dir')
        .then(dir => setSaveLocation(dir))
        .catch(() => {
          // Fallback to Downloads if Videos folder not available
          downloadDir().then(dir => setSaveLocation(dir)).catch(() => {})
        })
    }
  }, [])

  // Save settings to persistent file (survives reinstalls)
  const saveSettings = useCallback(async (updates: Partial<{
    apiKey: string
    openRouterKey: string
    uploadSecret: string
    codec: Codec
    bitrate: Bitrate
    saveLocation: string
  }>) => {
    try {
      const settingsJson = await invoke<string>('read_settings').catch(() => '{}')
      const settings = JSON.parse(settingsJson)
      const newSettings = { ...settings, ...updates }
      await invoke('write_settings', { settings: JSON.stringify(newSettings) })
    } catch (e) {
      console.error('Failed to save settings:', e)
    }
  }, [])

  // Load settings from persistent file (survives reinstalls)
  useEffect(() => {
    const loadSettings = async () => {
      try {
        const settingsJson = await invoke<string>('read_settings')
        const settings = JSON.parse(settingsJson)
        if (settings.apiKey) setApiKey(settings.apiKey)
        if (settings.openRouterKey) setOpenRouterKey(settings.openRouterKey)
        if (settings.uploadSecret) setUploadSecret(settings.uploadSecret)
        if (settings.codec) setCodec(settings.codec)
        if (settings.bitrate) setBitrate(settings.bitrate)
        if (settings.saveLocation) setSaveLocation(settings.saveLocation)
        addLog('Settings loaded from file')
      } catch (e) {
        // Fall back to localStorage for migration
        const stored = localStorage.getItem('sc2-groq-apikey')
        if (stored) {
          setApiKey(stored)
          saveSettings({ apiKey: stored }) // Migrate to persistent file
        }
        const openRouter = localStorage.getItem('sc2-openrouter')
        if (openRouter) {
          setOpenRouterKey(openRouter)
          saveSettings({ openRouterKey: openRouter })
        }
        const secret = localStorage.getItem('sc2-upload-secret')
        if (secret) {
          setUploadSecret(secret)
          saveSettings({ uploadSecret: secret })
        }
      }
    }
    loadSettings()
  }, [])

  // Listen for open-settings event from tray (window already brought to foreground by Rust)
  useEffect(() => {
    const unlisten = listen('open-settings', async () => {
      setView('settings')
    })
    return () => { unlisten.then(fn => fn()) }
  }, [])

  const start = useCallback(async () => {
    try {
      addLog('Starting screen capture...')
      stream.current = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: 30,
          displaySurface: 'monitor'  // Prefer full screen capture
        },
        audio: true,
        // @ts-ignore - experimental API
        preferCurrentTab: false,
        // @ts-ignore - experimental API
        monitorTypeSurfaces: 'include'
      })

      // Handle "Stop sharing" button click - this is CRITICAL for stability
      // When user clicks the browser's "Stop sharing" button, tracks end
      // We must detect this and stop recording properly
      const videoTrack = stream.current.getVideoTracks()[0]
      if (videoTrack) {
        videoTrack.onended = () => {
          addLog('Screen sharing stopped by user (Stop sharing button)')
          if (recorder.current && recorder.current.state !== 'inactive') {
            stopRecording()
          }
        }
      }

      // Try mic (use selected microphone)
      if (selectedMic !== 'none') {
        try {
          const micConstraints = selectedMic === 'default'
            ? { audio: true }
            : { audio: { deviceId: { exact: selectedMic } } }
          const mic = await navigator.mediaDevices.getUserMedia(micConstraints)
          mic.getAudioTracks().forEach(t => stream.current!.addTrack(t))
          const micName = microphones.find(m => m.deviceId === selectedMic)?.label || 'default'
          addLog(`Microphone added: ${micName}`)
        } catch (micErr) {
          addLog(`Microphone not available: ${micErr}`)
        }
      } else {
        addLog('Recording without microphone (muted)')
      }

      chunks.current = []

      // Use selected codec (with fallback)
      let mimeType: string
      let fileExtension = 'webm'
      if (codec === 'mp4' && MediaRecorder.isTypeSupported('video/mp4;codecs=avc1')) {
        mimeType = 'video/mp4;codecs=avc1'
        fileExtension = 'mp4'
      } else if (codec === 'av1' && MediaRecorder.isTypeSupported('video/webm;codecs=av01')) {
        mimeType = 'video/webm;codecs=av01'
      } else {
        mimeType = 'video/webm;codecs=vp9'
      }

      recorder.current = new MediaRecorder(stream.current, {
        mimeType,
        videoBitsPerSecond: parseInt(bitrate)
      })

      recorder.current.ondataavailable = e => {
        if (e.data.size > 0) chunks.current!.push(e.data)
      }

      // Handle recorder errors
      recorder.current.onerror = (event) => {
        addLog(`MediaRecorder error: ${event}`)
        stopRecording()
      }

      recorder.current.onstop = async () => {
        addLog('Recording stopped, processing video...')

        // Calculate actual duration from start time (more accurate than counter)
        const actualDuration = recordingStartTime.current
          ? Math.floor((Date.now() - recordingStartTime.current) / 1000)
          : seconds

        // Validate we have data
        if (!chunks.current || chunks.current.length === 0) {
          addLog('ERROR: No video data recorded!')
          invoke('set_recording_state', { recording: false }).catch(() => {})
          return
        }

        const blobType = fileExtension === 'mp4' ? 'video/mp4' : 'video/webm'
        const blob = new Blob(chunks.current!, { type: blobType })

        // Validate blob size
        if (blob.size < 1000) {
          addLog(`ERROR: Video file too small (${blob.size} bytes), likely corrupted`)
          invoke('set_recording_state', { recording: false }).catch(() => {})
          return
        }

        addLog(`Video blob created: ${(blob.size / 1024 / 1024).toFixed(2)} MB`)
        const url = URL.createObjectURL(blob)
        const timestamp = Date.now()
        const filename = `SC2-${timestamp}.${fileExtension}`

        // Use custom save location or fall back to downloads
        let dir = saveLocation
        if (!dir) {
          try {
            dir = await downloadDir()
          } catch (err) {
            addLog(`Could not get downloads dir: ${err}`)
            dir = ''
          }
        }

        const a = document.createElement('a')
        a.href = url
        a.download = filename
        a.click()
        addLog(`Video saved: ${filename}`)

        // Save video info
        const videoInfo: VideoInfo = {
          id: generateShortId(),
          filename,
          path: dir ? `${dir}\\${filename}` : filename,
          date: new Date().toISOString(),
          duration: actualDuration,
          size: blob.size
        }

        const updatedVideos = [videoInfo, ...videos].slice(0, 50) // Keep last 50
        setVideos(updatedVideos)
        localStorage.setItem('sc2-videos', JSON.stringify(updatedVideos))

        if (dir) {
          const fullPath = `${dir}\\${filename}`
          // Fix video seeking (FFmpeg remux) - runs in background (only for webm)
          setTimeout(async () => {
            if (fileExtension === 'webm') {
              await invoke('fix_video_seeking', { path: fullPath }).catch(() => {})
            }
            // Show app and navigate to video detail instead of opening Explorer
            // Use proper Windows API to bring window to foreground
            await invoke('bring_to_foreground').catch(() => {})
            const win = getCurrentWindow()
            win.maximize().catch(() => {})
            setView('main')
            setSelectedVideo(videoInfo)
          }, 500)

          // Auto-transcribe and generate title (runs in background)
          setTimeout(() => {
            autoProcessVideo(videoInfo)
          }, 1000)
        }

        setTimeout(() => {
          URL.revokeObjectURL(url)
          chunks.current = null
          stream.current?.getTracks().forEach(t => t.stop())
          stream.current = null
          recorder.current = null
        }, 100)

        invoke('set_recording_state', { recording: false }).catch(() => {})
      }

      // Play beep first, then start recording after 300ms to avoid capturing beep
      playSound('start')
      addLog('Recording starting in 300ms...')

      setTimeout(() => {
        recorder.current!.start(1000)
        setState('recording')
        setSeconds(0)
        recordingStartTime.current = Date.now()
        addLog('Recording started')
        invoke('set_recording_state', { recording: true }).catch(() => {})
        getCurrentWindow().minimize().catch(() => {})
        timer.current = window.setInterval(() => setSeconds(s => s + 1), 1000)
      }, 300)
    } catch (e) {
      addLog(`Failed to start recording: ${e}`)
      console.error(e)
      // Cleanup on failure
      stream.current?.getTracks().forEach(t => t.stop())
      stream.current = null
      recorder.current = null
      chunks.current = null
    }
  }, [codec, bitrate, saveLocation, videos, seconds, selectedMic, microphones])

  const stopRecording = useCallback(() => {
    addLog('Stopping recording...')
    playSound('stop')

    // Clear timer immediately
    if (timer.current) {
      clearInterval(timer.current)
      timer.current = null
    }

    // Try to stop recorder gracefully
    try {
      if (recorder.current && recorder.current.state !== 'inactive') {
        recorder.current.stop()
      }
    } catch (e) {
      addLog(`Error stopping recorder: ${e}`)
    }

    // Force stop all tracks (this ensures we release the screen/mic)
    try {
      stream.current?.getTracks().forEach(t => {
        t.stop()
      })
    } catch (e) {
      addLog(`Error stopping tracks: ${e}`)
    }

    // Reset recording start time
    recordingStartTime.current = null

    setState('idle')
  }, [])

  // Alias for backward compatibility
  const stop = stopRecording

  // Pause recording (works for both browser-based and FFmpeg)
  const pauseRecording = useCallback(async () => {
    if (ffmpegRecording) {
      // Pause FFmpeg recording using process suspension
      try {
        await invoke('pause_ffmpeg_recording')
        // Pause timer
        if (timer.current) {
          clearInterval(timer.current)
          timer.current = null
        }
        setState('paused')
        addLog('FFmpeg recording paused')
      } catch (e) {
        addLog(`Failed to pause FFmpeg: ${e}`)
      }
    } else if (recorder.current && recorder.current.state === 'recording') {
      recorder.current.pause()
      // Pause timer
      if (timer.current) {
        clearInterval(timer.current)
        timer.current = null
      }
      setState('paused')
      addLog('Recording paused')
    }
  }, [ffmpegRecording])

  // Resume recording (works for both browser-based and FFmpeg)
  const resumeRecording = useCallback(async () => {
    if (ffmpegRecording) {
      // Resume FFmpeg recording
      try {
        await invoke('resume_ffmpeg_recording')
        // Resume timer
        timer.current = window.setInterval(() => setSeconds(s => s + 1), 1000)
        setState('recording')
        addLog('FFmpeg recording resumed')
      } catch (e) {
        addLog(`Failed to resume FFmpeg: ${e}`)
      }
    } else if (recorder.current && recorder.current.state === 'paused') {
      recorder.current.resume()
      // Resume timer
      timer.current = window.setInterval(() => setSeconds(s => s + 1), 1000)
      setState('recording')
      addLog('Recording resumed')
    }
  }, [ffmpegRecording])

  // Quick record using FFmpeg (full-screen, no picker)
  const startQuickRecord = useCallback(async () => {
    if (!ffmpegAvailable) {
      addLog('FFmpeg not available - falling back to browser recording')
      start()
      return
    }

    addLog('Starting quick record (FFmpeg full-screen)...')

    // Play beep first, then start recording after 300ms to avoid capturing beep
    playSound('start')
    addLog('Recording starting in 300ms...')

    setTimeout(async () => {
      try {
        // Get save location
        let dir = saveLocation
        if (!dir) {
          dir = await downloadDir()
        }

        // Determine codec - use mp4 for FFmpeg as it's more reliable
        const ffmpegCodec = codec === 'mp4' ? 'mp4' : 'webm'

        const outputPath = await invoke<string>('start_ffmpeg_recording', {
          outputDir: dir,
          codec: ffmpegCodec,
          bitrate: bitrate,
          audioQuality: audioQuality,
          encoder: encoder,
          webcam: webcamEnabled && selectedWebcam ? selectedWebcam : null
        })

        setFfmpegRecording(true)
        setFfmpegOutputPath(outputPath)
        setSeconds(0)
        recordingStartTime.current = Date.now()
        timer.current = window.setInterval(() => setSeconds(s => s + 1), 1000)
        addLog(`FFmpeg recording started: ${outputPath}`)
        invoke('set_recording_state', { recording: true }).catch(() => {})
        getCurrentWindow().minimize().catch(() => {})

      } catch (e) {
        addLog(`Failed to start FFmpeg recording: ${e}`)
        // Cleanup any partial FFmpeg process that may have started
        invoke('kill_orphaned_ffmpeg').catch(() => {})
        // Fall back to browser recording
        start()
      }
    }, 300)
  }, [ffmpegAvailable, saveLocation, codec, bitrate, encoder, start, webcamEnabled, selectedWebcam])

  // Quick record active window using FFmpeg (captures only the foreground window)
  const startQuickRecordWindow = useCallback(async () => {
    if (!ffmpegAvailable) {
      addLog('FFmpeg not available - cannot record active window')
      return
    }

    addLog('Starting quick record (FFmpeg active window)...')

    // Play beep first, then start recording after 300ms to avoid capturing beep
    playSound('start')
    addLog('Recording starting in 300ms...')

    setTimeout(async () => {
      try {
        // Get save location
        let dir = saveLocation
        if (!dir) {
          dir = await downloadDir()
        }

        // Determine codec - use mp4 for FFmpeg as it's more reliable
        const ffmpegCodec = codec === 'mp4' ? 'mp4' : 'webm'

        const outputPath = await invoke<string>('start_ffmpeg_window_recording', {
          outputDir: dir,
          codec: ffmpegCodec,
          bitrate: bitrate,
          audioQuality: audioQuality,
          encoder: encoder
        })

        setFfmpegRecording(true)
        setFfmpegOutputPath(outputPath)
        setSeconds(0)
        recordingStartTime.current = Date.now()
        timer.current = window.setInterval(() => setSeconds(s => s + 1), 1000)
        addLog(`FFmpeg window recording started: ${outputPath}`)
        invoke('set_recording_state', { recording: true }).catch(() => {})
        getCurrentWindow().minimize().catch(() => {})

      } catch (e) {
        addLog(`Failed to start FFmpeg window recording: ${e}`)
        // Cleanup any partial FFmpeg process that may have started
        invoke('kill_orphaned_ffmpeg').catch(() => {})
      }
    }, 300)
  }, [ffmpegAvailable, saveLocation, codec, bitrate, encoder])

  const stopQuickRecord = useCallback(async () => {
    addLog('Stopping quick record...')
    playSound('stop')

    // Generate ID immediately and copy share URL to clipboard
    const videoId = generateShortId()
    const shareUrl = `https://screencast2.com/${videoId}`
    navigator.clipboard.writeText(shareUrl).then(() => {
      addLog(`Share URL copied to clipboard: ${shareUrl}`)
    }).catch(() => {
      addLog('Failed to copy share URL to clipboard')
    })

    // Clear timer
    if (timer.current) {
      clearInterval(timer.current)
      timer.current = null
    }

    try {
      const outputPath = await invoke<string>('stop_ffmpeg_recording')
      addLog(`FFmpeg recording saved: ${outputPath}`)

      // Calculate duration
      const actualDuration = recordingStartTime.current
        ? Math.floor((Date.now() - recordingStartTime.current) / 1000)
        : seconds

      // Get file info
      const filename = outputPath.split('\\').pop() || outputPath.split('/').pop() || 'video'

      // Wait for file to be fully written, then get size
      await new Promise(resolve => setTimeout(resolve, 500))
      let fileSize = 0
      try {
        fileSize = await invoke<number>('get_file_size', { path: outputPath })
        addLog(`File size: ${fileSize} bytes`)
      } catch (e) {
        addLog(`Could not get file size: ${e}`)
      }

      // Get current codec/bitrate settings
      const currentCodec = localStorage.getItem('sc2-codec') || 'vp9'
      const currentBitrate = localStorage.getItem('sc2-bitrate') || '2000000'

      // Create video info with pre-generated ID (already copied to clipboard)
      // Mark as compressing - background compression will replace the file
      const videoInfo: VideoInfo = {
        id: videoId,
        filename,
        path: outputPath,
        date: new Date().toISOString(),
        duration: actualDuration,
        size: fileSize,
        codec: currentCodec,
        bitrate: currentBitrate,
        compressing: true,      // Background compression in progress
        tempPath: outputPath    // Store original path for compression
      }

      // Update videos list
      const updatedVideos = [videoInfo, ...videos].slice(0, 50)
      setVideos(updatedVideos)
      localStorage.setItem('sc2-videos', JSON.stringify(updatedVideos))

      // Show app and navigate to video detail instead of opening Explorer
      // Use proper Windows API to bring window to foreground
      await invoke('bring_to_foreground').catch(() => {})
      const win = getCurrentWindow()
      win.maximize().catch(() => {})
      setView('main')
      setSelectedVideo(videoInfo)

      // Auto-transcribe IMMEDIATELY - don't wait for compression
      // AI transcription runs in parallel with compression
      setTimeout(() => {
        autoProcessVideo(videoInfo)
      }, 1000)

      // Start background compression (runs in parallel with transcription)
      // This creates a small file while keeping the original for transcription
      const compressedPath = outputPath.replace(/\.(mp4|webm)$/, '_compressed.$1')
      addLog(`Starting background compression: ${outputPath} -> ${compressedPath}`)

      invoke<boolean>('compress_video', {
        inputPath: outputPath,
        outputPath: compressedPath,
        codec: currentCodec === 'mp4' ? 'mp4' : 'webm',
        encoder: encoder
      }).then(async (success) => {
        if (success) {
          // Get compressed file size
          let compressedSize = 0
          try {
            compressedSize = await invoke<number>('get_file_size', { path: compressedPath })
            addLog(`Compression complete! ${(fileSize / 1024 / 1024).toFixed(2)} MB -> ${(compressedSize / 1024 / 1024).toFixed(2)} MB`)
          } catch {}

          // Delete original uncompressed file and rename compressed file
          try {
            await invoke('delete_file', { path: outputPath })
            await invoke('rename_file', { oldPath: compressedPath, newPath: outputPath })
            addLog(`Replaced original with compressed file`)
          } catch (renameErr) {
            addLog(`Warning: Could not replace original file: ${renameErr}`)
          }

          // Update video info - remove compressing flag, update size
          setVideos(prev => {
            const updated = prev.map(v =>
              v.id === videoId
                ? { ...v, compressing: false, tempPath: undefined, size: compressedSize || v.size }
                : v
            )
            localStorage.setItem('sc2-videos', JSON.stringify(updated))
            return updated
          })
          // Also update selectedVideo if it's the current one
          setSelectedVideo(prev =>
            prev?.id === videoId
              ? { ...prev, compressing: false, tempPath: undefined, size: compressedSize || prev.size }
              : prev
          )
        } else {
          addLog('Background compression failed, keeping original file')
          // Remove compressing flag even on failure
          setVideos(prev => {
            const updated = prev.map(v =>
              v.id === videoId ? { ...v, compressing: false, tempPath: undefined } : v
            )
            localStorage.setItem('sc2-videos', JSON.stringify(updated))
            return updated
          })
        }
      }).catch(err => {
        addLog(`Background compression error: ${err}`)
        // Remove compressing flag on error
        setVideos(prev => {
          const updated = prev.map(v =>
            v.id === videoId ? { ...v, compressing: false, tempPath: undefined } : v
          )
          localStorage.setItem('sc2-videos', JSON.stringify(updated))
          return updated
        })
      })

    } catch (e) {
      addLog(`Failed to stop FFmpeg recording: ${e}`)
      // Safety net: kill any orphaned FFmpeg process
      invoke('kill_orphaned_ffmpeg').catch(() => {})
    }

    setFfmpegRecording(false)
    setFfmpegOutputPath(null)
    recordingStartTime.current = null
    invoke('set_recording_state', { recording: false }).catch(() => {})
    invoke('show_tray_success').catch(() => {})
  }, [videos, seconds])

  // Listen for quick-record event (FFmpeg full-screen, no picker)
  // NOTE: Must be after startQuickRecord/stopQuickRecord definitions to avoid hoisting issues
  useEffect(() => {
    const unlisten = listen('quick-record', () => {
      if (ffmpegRecording) {
        stopQuickRecord()
      } else if (state === 'idle') {
        startQuickRecord()
      }
    })
    return () => { unlisten.then(fn => fn()) }
  }, [state, ffmpegRecording, startQuickRecord, stopQuickRecord])

  // Listen for toggle-recording event from tray menu (FFmpeg recording - primary mode)
  useEffect(() => {
    const unlisten = listen('toggle-recording', () => {
      if (ffmpegRecording) {
        stopQuickRecord()
      } else if (state === 'idle') {
        startQuickRecord()
      }
    })
    return () => { unlisten.then(fn => fn()) }
  }, [state, ffmpegRecording, startQuickRecord, stopQuickRecord])

  // Listen for quick-record-window event (FFmpeg active window only, Ctrl+Alt+Shift+R)
  useEffect(() => {
    const unlisten = listen('quick-record-window', () => {
      if (ffmpegRecording) {
        stopQuickRecord()
      } else if (state === 'idle') {
        startQuickRecordWindow()
      }
    })
    return () => { unlisten.then(fn => fn()) }
  }, [state, ffmpegRecording, startQuickRecordWindow, stopQuickRecord])

  // Listen for drag-and-drop file events (Tauri 2.0 native drag-drop)
  useEffect(() => {
    const VIDEO_EXTENSIONS = ['mp4', 'webm', 'mov', 'avi', 'mkv', 'wmv', 'flv']
    const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp']

    const detectFileType = (paths: string[]): 'video' | 'image' | 'mixed' | 'unknown' => {
      let hasVideo = false
      let hasImage = false
      for (const path of paths) {
        const ext = path.split('.').pop()?.toLowerCase() || ''
        if (VIDEO_EXTENSIONS.includes(ext)) hasVideo = true
        if (IMAGE_EXTENSIONS.includes(ext)) hasImage = true
      }
      if (hasVideo && hasImage) return 'mixed'
      if (hasVideo) return 'video'
      if (hasImage) return 'image'
      return 'unknown'
    }

    const unlistenEnter = listen<{ paths: string[] }>('tauri://drag-enter', (event) => {
      const fileType = detectFileType(event.payload.paths)
      setIsDraggingFile(true)
      setDraggedFileType(fileType)
      addLog(`Drag enter: ${event.payload.paths.length} file(s) - type: ${fileType}`)
    })

    const unlistenLeave = listen('tauri://drag-leave', () => {
      setIsDraggingFile(false)
      setDraggedFileType(null)
    })

    const unlistenDrop = listen<{ paths: string[] }>('tauri://drag-drop', async (event) => {
      setIsDraggingFile(false)
      setDraggedFileType(null)

      const paths = event.payload.paths
      addLog(`Dropped ${paths.length} file(s)`)

      const currentCodec = localStorage.getItem('sc2-codec') || 'vp9'
      const extension = currentCodec === 'mp4' ? 'mp4' : 'webm'
      const currentEncoder = localStorage.getItem('sc2-encoder') || 'auto'

      for (const inputPath of paths) {
        const ext = inputPath.split('.').pop()?.toLowerCase() || ''
        const originalFilename = inputPath.split(/[\\\/]/).pop() || 'file'

        if (VIDEO_EXTENSIONS.includes(ext)) {
          // Import video - same logic as importVideos()
          addLog(`Importing video: ${originalFilename}`)
          try {
            const timestamp = Date.now().toString().slice(-10)
            const newFilename = `SC2-${timestamp}.${extension}`
            const outputPath = `${saveLocation}\\${newFilename}`

            const originalSize = await invoke<number>('get_file_size', { path: inputPath })
            let duration = 0
            try {
              duration = Math.floor(await invoke<number>('get_video_duration', { path: inputPath }))
            } catch (e) {
              addLog(`Could not get duration: ${e}`)
            }

            const tempPath = `${saveLocation}\\${originalFilename.replace(/\.[^.]+$/, '')}_temp_${timestamp}.${originalFilename.split('.').pop()}`
            await invoke('copy_file', { source: inputPath, dest: tempPath })

            const videoId = generateShortId()
            const videoInfo: VideoInfo = {
              id: videoId,
              filename: newFilename,
              path: outputPath,
              tempPath: tempPath,
              date: new Date().toISOString(),
              duration,
              size: originalSize,
              codec: currentCodec,
              compressing: true
            }

            setVideos(prev => {
              const updated = [videoInfo, ...prev].slice(0, 50)
              saveVideosToStorage(updated)
              return updated
            })

            setMainTab('videos')
            addLog(`Added video (compressing): ${newFilename}`)

            // Background compression
            invoke('compress_video', {
              inputPath: tempPath,
              outputPath,
              codec: currentCodec,
              encoder: currentEncoder
            }).then(async () => {
              let compressedSize = originalSize
              try {
                compressedSize = await invoke<number>('get_file_size', { path: outputPath })
              } catch {}

              try {
                await invoke('delete_file', { path: tempPath })
              } catch {}

              setVideos(prev => {
                const updated = prev.map(v =>
                  v.id === videoId
                    ? { ...v, compressing: false, tempPath: undefined, size: compressedSize }
                    : v
                )
                saveVideosToStorage(updated)
                return updated
              })
              setSelectedVideo(prev =>
                prev?.id === videoId
                  ? { ...prev, compressing: false, tempPath: undefined, size: compressedSize }
                  : prev
              )
              autoProcessVideo({ ...videoInfo, compressing: false, path: outputPath })
            }).catch(err => {
              addLog(`Compression error: ${err}`)
            })
          } catch (e) {
            addLog(`Video import failed: ${e}`)
          }
        } else if (IMAGE_EXTENSIONS.includes(ext)) {
          // Import image/screenshot
          addLog(`Importing image: ${originalFilename}`)
          try {
            const screenshotId = generateShortId()
            const timestamp = Date.now().toString().slice(-10)
            const newFilename = `SC2-${timestamp}.png`
            const destPath = `${saveLocation}\\${newFilename}`

            // Copy to save location
            await invoke('copy_file', { source: inputPath, dest: destPath })

            const fileSize = await invoke<number>('get_file_size', { path: destPath })

            const screenshotInfo: ScreenshotInfo = {
              id: screenshotId,
              filename: newFilename,
              path: destPath,
              date: new Date().toISOString(),
              size: fileSize,
              cloudflareUrl: ''
            }

            setScreenshots(prev => {
              const updated = [screenshotInfo, ...prev]
              localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
              return updated
            })

            setMainTab('screenshots')
            setSelectedScreenshot(screenshotInfo)
            addLog(`Added screenshot: ${newFilename}`)

            // Background: upload + AI analysis
            ;(async () => {
              try {
                const screenshotBytes = await invoke<number[]>('read_file_bytes', { path: destPath })
                const screenshotBlob = new Blob([new Uint8Array(screenshotBytes)], { type: 'image/png' })

                let cloudflareUrl = ''
                if (uploadSecret) {
                  try {
                    const formData = new FormData()
                    formData.append('screenshot', screenshotBlob, `${screenshotId}.png`)
                    formData.append('id', screenshotId)

                    const uploadResponse = await tauriFetch('https://screencast2.com/api/upload-screenshot', {
                      method: 'POST',
                      headers: { 'Authorization': `Bearer ${uploadSecret}` },
                      body: formData
                    })

                    if (uploadResponse.ok) {
                      cloudflareUrl = `https://screencast2.com/${screenshotId}.png`
                      addLog(`Screenshot uploaded: ${cloudflareUrl}`)

                      setScreenshots(prev => {
                        const updated = prev.map(s =>
                          s.id === screenshotId ? { ...s, cloudflareUrl } : s
                        )
                        localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
                        return updated
                      })
                    }
                  } catch (uploadError) {
                    addLog(`Upload failed: ${uploadError}`)
                  }
                }

                analyzeScreenshot({ ...screenshotInfo, cloudflareUrl: cloudflareUrl || undefined })
              } catch (e) {
                addLog(`Screenshot processing failed: ${e}`)
              }
            })()
          } catch (e) {
            addLog(`Image import failed: ${e}`)
          }
        } else {
          addLog(`Unsupported file type: ${ext}`)
        }
      }
    })

    return () => {
      unlistenEnter.then(fn => fn())
      unlistenLeave.then(fn => fn())
      unlistenDrop.then(fn => fn())
    }
  }, [saveLocation, uploadSecret])

  // Listen for quick-screenshot event (Ctrl+Alt+S hotkey)
  useEffect(() => {
    const unlisten = listen('quick-screenshot', async () => {
      try {
        // Play sound IMMEDIATELY for instant feedback (before capture)
        playSound('start')
        addLog('Screenshot hotkey triggered')

        // Capture screenshot using native Windows API (instant, no FFmpeg startup delay)
        const screenshotPath = await invoke<string>('capture_screenshot', {
          outputDir: saveLocation
        })

        addLog(`Screenshot captured: ${screenshotPath}`)

        // INSTANT FEEDBACK: Copy file to clipboard immediately after capture
        try {
          await invoke('copy_file_to_clipboard', { path: screenshotPath })
          addLog('Screenshot copied to clipboard!')
        } catch (imgErr) {
          addLog(`Image clipboard failed: ${imgErr}`)
        }

        // Play success sound and show tray confirmation IMMEDIATELY
        playSound('stop')
        invoke('show_tray_success').catch(() => {})

        // Log upload secret status (but don't return - still analyze with AI)
        if (!uploadSecret) {
          addLog('WARNING: No upload secret - screenshot saved locally only (AI analysis will still run)')
        }

        // Generate ID for this screenshot
        const screenshotId = generateShortId()
        const filename = screenshotPath.split(/[\\/]/).pop() || 'screenshot.png'

        // Add to screenshots list IMMEDIATELY (marked as uploading)
        const initialScreenshotInfo: ScreenshotInfo = {
          id: screenshotId,
          filename,
          path: screenshotPath,
          date: new Date().toISOString(),
          size: 0,
          cloudflareUrl: '' // Will be filled after upload
        }
        setScreenshots(prev => {
          const updated = [initialScreenshotInfo, ...prev]
          localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
          return updated
        })

        // Navigate to show the screenshot immediately
        setMainTab('screenshots')
        setSelectedScreenshot(initialScreenshotInfo)

        // BACKGROUND: Upload to Cloudflare + AI analysis
        ;(async () => {
          try {
            // Read file for processing
            const screenshotBytes = await invoke<number[]>('read_file_bytes', { path: screenshotPath })
            const screenshotBlob = new Blob([new Uint8Array(screenshotBytes)], { type: 'image/png' })

            let cloudflareUrl = ''

            // Upload to Cloudflare if upload secret is configured
            if (uploadSecret) {
              try {
                const formData = new FormData()
                formData.append('screenshot', screenshotBlob, `${screenshotId}.png`)
                formData.append('id', screenshotId)

                const apiUrl = 'https://screencast2.com/api/upload-screenshot'
                addLog(`Uploading screenshot to: ${apiUrl}`)

                const uploadResponse = await tauriFetch(apiUrl, {
                  method: 'POST',
                  headers: {
                    'Authorization': `Bearer ${uploadSecret}`
                  },
                  body: formData
                })

                if (uploadResponse.ok) {
                  cloudflareUrl = `https://screencast2.com/${screenshotId}.png`
                  addLog(`Screenshot uploaded: ${cloudflareUrl}`)

                  // Update screenshot with cloudflare URL
                  setScreenshots(prev => {
                    const updated = prev.map(s =>
                      s.id === screenshotId
                        ? { ...s, size: screenshotBlob.size, cloudflareUrl }
                        : s
                    )
                    localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
                    return updated
                  })

                  // Copy URL to clipboard (user can paste the link)
                  try {
                    await invoke('copy_text_to_clipboard', { text: cloudflareUrl })
                    addLog('Screenshot URL copied to clipboard!')
                  } catch (clipboardError) {
                    addLog(`URL clipboard failed: ${clipboardError}`)
                  }
                } else {
                  const errorText = await uploadResponse.text()
                  addLog(`Screenshot upload failed: ${errorText}`)
                }
              } catch (uploadError) {
                addLog(`Upload failed: ${uploadError}`)
              }
            }

            // Always run AI analysis (works with or without Cloudflare URL)
            analyzeScreenshot({
              ...initialScreenshotInfo,
              size: screenshotBlob.size,
              cloudflareUrl: cloudflareUrl || undefined
            })
          } catch (e) {
            addLog(`Background processing failed: ${e}`)
          }
        })()

      } catch (e) {
        addLog(`Screenshot failed: ${e}`)
      }
    })
    return () => { unlisten.then(fn => fn()) }
  }, [saveLocation, uploadSecret])

  // Listen for screenshot-and-edit event (Ctrl+Alt+D hotkey) - take screenshot and open editor
  useEffect(() => {
    const unlisten = listen('screenshot-and-edit', async () => {
      // Prevent concurrent executions
      if (screenshotInProgressRef.current) {
        addLog('Screenshot+Edit: Already in progress, ignoring duplicate hotkey')
        return
      }
      screenshotInProgressRef.current = true

      try {
        // Play sound IMMEDIATELY for instant feedback (before capture)
        playSound('start')
        addLog('Screenshot+Edit hotkey triggered')

        // Get save location from ref (initialized from localStorage at startup)
        let outputDir = saveLocationRef.current
        if (!outputDir) {
          try {
            outputDir = await invoke<string>('get_default_save_dir')
            saveLocationRef.current = outputDir // Cache for next time
          } catch {
            outputDir = await downloadDir()
            saveLocationRef.current = outputDir // Cache for next time
          }
        }

        // Capture screenshot using native Windows API (instant)
        const screenshotPath = await invoke<string>('capture_screenshot', { outputDir })

        addLog(`Screenshot captured: ${screenshotPath}`)

        // Generate ID and metadata IMMEDIATELY (don't read file yet)
        const screenshotId = generateShortId()
        const filename = screenshotPath.split(/[\\/]/).pop() || 'screenshot.png'
        const screenshotInfo: ScreenshotInfo = {
          id: screenshotId,
          filename,
          path: screenshotPath,
          date: new Date().toISOString(),
          size: 0 // Will be filled after upload
        }

        // Add to list IMMEDIATELY
        setScreenshots(prev => {
          const updated = [screenshotInfo, ...prev]
          localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
          return updated
        })

        // Open the custom editor IMMEDIATELY
        setEditingScreenshot(screenshotInfo)
        playSound('stop')

        // Background: upload to Cloudflare + AI analysis (don't block editor)
        const currentUploadSecret = uploadSecretRef.current
        ;(async () => {
          try {
            const screenshotBytes = await invoke<number[]>('read_file_bytes', { path: screenshotPath })
            const screenshotBlob = new Blob([new Uint8Array(screenshotBytes)], { type: 'image/png' })

            let cloudflareUrl = ''

            // Upload to Cloudflare if upload secret is configured
            if (currentUploadSecret) {
              try {
                const formData = new FormData()
                formData.append('screenshot', screenshotBlob, `${screenshotId}.png`)
                formData.append('id', screenshotId)

                const uploadResponse = await tauriFetch('https://screencast2.com/api/upload-screenshot', {
                  method: 'POST',
                  headers: { 'Authorization': `Bearer ${currentUploadSecret}` },
                  body: formData
                })

                if (uploadResponse.ok) {
                  cloudflareUrl = `https://screencast2.com/${screenshotId}.png`
                  addLog(`Screenshot uploaded: ${cloudflareUrl}`)
                  // Update screenshot with cloudflare URL and size
                  setScreenshots(prev => {
                    const updated = prev.map(s =>
                      s.id === screenshotId ? { ...s, size: screenshotBlob.size, cloudflareUrl } : s
                    )
                    localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
                    return updated
                  })
                }
              } catch (uploadError) {
                addLog(`Upload failed: ${uploadError}`)
              }
            }

            // Always run AI analysis (works with or without Cloudflare URL)
            analyzeScreenshot({
              ...screenshotInfo,
              size: screenshotBlob.size,
              cloudflareUrl: cloudflareUrl || undefined
            })
          } catch (e) {
            addLog(`Background processing failed: ${e}`)
          }
        })()
      } catch (e) {
        addLog(`Screenshot+Edit failed: ${e}`)
      } finally {
        screenshotInProgressRef.current = false
      }
    })
    return () => { unlisten.then(fn => fn()) }
  }, []) // Register once, use refs to access current values

  // Listen for screenshot-and-copy-file event (Ctrl+Alt+F hotkey) - take screenshot and copy file to clipboard
  useEffect(() => {
    const unlisten = listen('screenshot-and-copy-file', async () => {
      // Prevent concurrent executions - if already in progress, ignore this press
      if (screenshotInProgressRef.current) {
        addLog('Screenshot+Copy: Already in progress, ignoring duplicate hotkey')
        return
      }
      screenshotInProgressRef.current = true

      try {
        // Play sound IMMEDIATELY for instant feedback (before capture)
        playSound('start')
        addLog('Screenshot+Copy hotkey triggered')

        // Get save location from ref (initialized from localStorage at startup)
        // Only fallback to async call if ref is still empty
        let outputDir = saveLocationRef.current
        if (!outputDir) {
          try {
            outputDir = await invoke<string>('get_default_save_dir')
            saveLocationRef.current = outputDir // Cache for next time
          } catch {
            outputDir = await downloadDir()
            saveLocationRef.current = outputDir // Cache for next time
          }
        }

        // Capture screenshot using native Windows API (instant)
        const screenshotPath = await invoke<string>('capture_screenshot', { outputDir })

        addLog(`Screenshot captured: ${screenshotPath}`)

        // Copy file to clipboard with retry logic (Windows clipboard can be locked by other apps)
        let clipboardSuccess = false
        for (let attempt = 1; attempt <= 3; attempt++) {
          try {
            await invoke('copy_file_to_clipboard', { path: screenshotPath })
            clipboardSuccess = true
            break
          } catch (clipErr) {
            addLog(`Clipboard attempt ${attempt} failed: ${clipErr}`)
            if (attempt < 3) {
              await new Promise(resolve => setTimeout(resolve, 50)) // Small delay before retry
            }
          }
        }

        if (clipboardSuccess) {
          addLog('Screenshot file copied to clipboard!')
          playSound('stop')
          invoke('show_tray_success').catch(() => {})
        } else {
          addLog('Failed to copy to clipboard after 3 attempts')
          playSound('stop')
        }

        // Generate ID and add to list (don't block on file read)
        const screenshotId = generateShortId()
        const filename = screenshotPath.split(/[\\/]/).pop() || 'screenshot.png'
        const screenshotInfo: ScreenshotInfo = {
          id: screenshotId,
          filename,
          path: screenshotPath,
          date: new Date().toISOString(),
          size: 0 // Will be filled after upload
        }

        setScreenshots(prev => {
          const updated = [screenshotInfo, ...prev]
          localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
          return updated
        })

        // Navigate to show the screenshot immediately
        setMainTab('screenshots')
        setSelectedScreenshot(screenshotInfo)

        // Background: upload to Cloudflare + AI analysis
        const currentUploadSecret = uploadSecretRef.current
        ;(async () => {
          try {
            const screenshotBytes = await invoke<number[]>('read_file_bytes', { path: screenshotPath })
            const screenshotBlob = new Blob([new Uint8Array(screenshotBytes)], { type: 'image/png' })

            let cloudflareUrl = ''

            // Upload to Cloudflare if upload secret is configured
            if (currentUploadSecret) {
              try {
                const formData = new FormData()
                formData.append('screenshot', screenshotBlob, `${screenshotId}.png`)
                formData.append('id', screenshotId)

                const uploadResponse = await tauriFetch('https://screencast2.com/api/upload-screenshot', {
                  method: 'POST',
                  headers: { 'Authorization': `Bearer ${currentUploadSecret}` },
                  body: formData
                })

                if (uploadResponse.ok) {
                  cloudflareUrl = `https://screencast2.com/${screenshotId}.png`
                  addLog(`Screenshot uploaded: ${cloudflareUrl}`)
                  setScreenshots(prev => {
                    const updated = prev.map(s =>
                      s.id === screenshotId ? { ...s, size: screenshotBlob.size, cloudflareUrl } : s
                    )
                    localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
                    return updated
                  })
                }
              } catch (uploadError) {
                addLog(`Upload failed: ${uploadError}`)
              }
            }

            // Always run AI analysis (works with or without Cloudflare URL)
            analyzeScreenshot({
              ...screenshotInfo,
              size: screenshotBlob.size,
              cloudflareUrl: cloudflareUrl || undefined
            })
          } catch (e) {
            addLog(`Background processing failed: ${e}`)
          }
        })()
      } catch (e) {
        addLog(`Screenshot+Copy failed: ${e}`)
      } finally {
        // Always release the lock so user can try again
        screenshotInProgressRef.current = false
      }
    })
    return () => { unlisten.then(fn => fn()) }
  }, []) // Register once, use refs to access current values

  // Listen for screenshot-captured event from Rust (Ctrl+Alt+F now handled directly in Rust for instant response)
  // This handles UI updates, upload, and AI analysis after Rust captures the screenshot
  useEffect(() => {
    const unlisten = listen<string>('screenshot-captured', async (event) => {
      const screenshotPath = event.payload

      try {
        addLog(`Screenshot captured (Rust): ${screenshotPath}`)
        playSound('stop') // Success sound

        // Generate ID and add to list
        const screenshotId = generateShortId()
        const filename = screenshotPath.split(/[\\/]/).pop() || 'screenshot.png'
        const screenshotInfo: ScreenshotInfo = {
          id: screenshotId,
          filename,
          path: screenshotPath,
          date: new Date().toISOString(),
          size: 0 // Will be filled after upload
        }

        setScreenshots(prev => {
          const updated = [screenshotInfo, ...prev]
          localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
          return updated
        })

        // Background: upload to Cloudflare + AI analysis
        const currentUploadSecret = uploadSecretRef.current
        ;(async () => {
          try {
            const screenshotBytes = await invoke<number[]>('read_file_bytes', { path: screenshotPath })
            const screenshotBlob = new Blob([new Uint8Array(screenshotBytes)], { type: 'image/png' })

            let cloudflareUrl = ''

            // Upload to Cloudflare if upload secret is configured
            if (currentUploadSecret) {
              try {
                const formData = new FormData()
                formData.append('screenshot', screenshotBlob, `${screenshotId}.png`)
                formData.append('id', screenshotId)

                const uploadResponse = await tauriFetch('https://screencast2.com/api/upload-screenshot', {
                  method: 'POST',
                  headers: { 'Authorization': `Bearer ${currentUploadSecret}` },
                  body: formData
                })

                if (uploadResponse.ok) {
                  cloudflareUrl = `https://screencast2.com/${screenshotId}.png`
                  addLog(`Screenshot uploaded: ${cloudflareUrl}`)
                  setScreenshots(prev => {
                    const updated = prev.map(s =>
                      s.id === screenshotId ? { ...s, size: screenshotBlob.size, cloudflareUrl } : s
                    )
                    localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
                    return updated
                  })
                }
              } catch (uploadError) {
                addLog(`Upload failed: ${uploadError}`)
              }
            }

            // Always run AI analysis (works with or without Cloudflare URL)
            analyzeScreenshot({
              ...screenshotInfo,
              size: screenshotBlob.size,
              cloudflareUrl: cloudflareUrl || undefined
            })
          } catch (e) {
            addLog(`Background processing failed: ${e}`)
          }
        })()
      } catch (e) {
        addLog(`Screenshot UI update failed: ${e}`)
      }
    })
    return () => { unlisten.then(fn => fn()) }
  }, [])

  // Listen for active-window-screenshot-captured event (Ctrl+Alt+W hotkey)
  // Rust captures the screenshot FIRST (before bringing window to foreground) to avoid capturing Screencast2 itself
  // Then emits this event with the screenshot path
  useEffect(() => {
    const unlisten = listen<string>('active-window-screenshot-captured', async (event) => {
      const screenshotPath = event.payload

      // Prevent concurrent executions
      if (screenshotInProgressRef.current) {
        addLog('Active Window Screenshot: Already in progress, ignoring duplicate')
        return
      }
      screenshotInProgressRef.current = true

      try {
        // Play sound for feedback (Rust already captured and copied to clipboard)
        playSound('start')
        addLog(`Active window screenshot received: ${screenshotPath}`)

        // Get current upload secret from ref
        const currentUploadSecret = uploadSecretRef.current

        // Log upload secret status (but don't return - still analyze with AI)
        if (!currentUploadSecret) {
          addLog('WARNING: No upload secret - screenshot saved locally only (AI analysis will still run)')
        }

        // Generate ID and create initial screenshot info
        const screenshotId = generateShortId()
        const filename = screenshotPath.split(/[\\/]/).pop() || 'screenshot.png'
        const initialScreenshotInfo: ScreenshotInfo = {
          id: screenshotId,
          filename,
          path: screenshotPath,
          date: new Date().toISOString(),
          size: 0,
          cloudflareUrl: ''
        }

        // Add to list IMMEDIATELY (will be updated after upload)
        setScreenshots(prev => {
          const updated = [initialScreenshotInfo, ...prev]
          localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
          return updated
        })

        // Open editor IMMEDIATELY
        setEditingScreenshot(initialScreenshotInfo)
        playSound('stop')

        // Background: Upload to Cloudflare + AI analysis
        ;(async () => {
          try {
            const screenshotBytes = await invoke<number[]>('read_file_bytes', { path: screenshotPath })
            const screenshotBlob = new Blob([new Uint8Array(screenshotBytes)], { type: 'image/png' })

            let cloudflareUrl = ''

            // Upload to Cloudflare if upload secret is configured
            if (currentUploadSecret) {
              try {
                const formData = new FormData()
                formData.append('screenshot', screenshotBlob, `${screenshotId}.png`)
                formData.append('id', screenshotId)

                const uploadResponse = await tauriFetch('https://screencast2.com/api/upload-screenshot', {
                  method: 'POST',
                  headers: { 'Authorization': `Bearer ${currentUploadSecret}` },
                  body: formData
                })

                if (uploadResponse.ok) {
                  cloudflareUrl = `https://screencast2.com/${screenshotId}.png`
                  addLog(`Active window screenshot uploaded: ${cloudflareUrl}`)

                  // Copy URL to clipboard (overwrites the file copy)
                  try {
                    await invoke('copy_text_to_clipboard', { text: cloudflareUrl })
                    addLog('Active window screenshot URL copied to clipboard!')
                  } catch (clipErr) {
                    addLog(`URL clipboard failed: ${clipErr}`)
                  }

                  // Update screenshot info with URL
                  setScreenshots(prev => {
                    const updated = prev.map(s =>
                      s.id === screenshotId ? { ...s, size: screenshotBlob.size, cloudflareUrl } : s
                    )
                    localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
                    return updated
                  })
                } else {
                  const errorText = await uploadResponse.text()
                  addLog(`Active window screenshot upload failed: ${errorText}`)
                }
              } catch (uploadError) {
                addLog(`Upload failed: ${uploadError}`)
              }
            }

            // Always run AI analysis (works with or without Cloudflare URL)
            analyzeScreenshot({
              ...initialScreenshotInfo,
              size: screenshotBlob.size,
              cloudflareUrl: cloudflareUrl || undefined
            })
          } catch (e) {
            addLog(`Background processing failed: ${e}`)
          }
        })()

      } catch (e) {
        addLog(`Active Window Screenshot failed: ${e}`)
      } finally {
        screenshotInProgressRef.current = false
      }
    })
    return () => { unlisten.then(fn => fn()) }
  }, []) // Register once, use refs to access current values

  // Listen for active-window-copy event (Ctrl+Alt+E hotkey) - capture active window and copy to clipboard only
  useEffect(() => {
    const unlisten = listen('active-window-copy', async () => {
      // Prevent concurrent executions
      if (screenshotInProgressRef.current) {
        addLog('Active Window Copy: Already in progress, ignoring duplicate hotkey')
        return
      }
      screenshotInProgressRef.current = true

      try {
        // Play sound IMMEDIATELY for instant feedback
        playSound('start')
        addLog('Active Window Copy hotkey triggered (Ctrl+Alt+E)')

        // Get save location from ref (initialized from localStorage at startup)
        let outputDir = saveLocationRef.current
        if (!outputDir) {
          try {
            outputDir = await invoke<string>('get_default_save_dir')
            saveLocationRef.current = outputDir // Cache for next time
          } catch {
            outputDir = await downloadDir()
            saveLocationRef.current = outputDir // Cache for next time
          }
        }

        // Capture active window screenshot using native Windows API
        const screenshotPath = await invoke<string>('capture_active_window', { outputDir })
        addLog(`Active window captured: ${screenshotPath}`)

        // Copy file to clipboard with retry logic
        let clipboardSuccess = false
        for (let attempt = 1; attempt <= 3; attempt++) {
          try {
            await invoke('copy_file_to_clipboard', { path: screenshotPath })
            clipboardSuccess = true
            addLog('Active window file copied to clipboard!')
            break
          } catch (clipErr) {
            addLog(`Clipboard attempt ${attempt} failed: ${clipErr}`)
            if (attempt < 3) {
              await new Promise(resolve => setTimeout(resolve, 50))
            }
          }
        }

        // Play success sound and show tray confirmation
        playSound('stop')
        if (clipboardSuccess) {
          invoke('show_tray_success').catch(() => {})
        }

        // Add to screenshot list (no upload, no AI analysis)
        const screenshotId = generateShortId()
        const filename = screenshotPath.split(/[\\/]/).pop() || 'screenshot.png'
        const screenshotInfo: ScreenshotInfo = {
          id: screenshotId,
          filename,
          path: screenshotPath,
          date: new Date().toISOString(),
          size: 0
        }

        setScreenshots(prev => {
          const updated = [screenshotInfo, ...prev]
          localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
          return updated
        })

        // Navigate to show the screenshot immediately
        setMainTab('screenshots')
        setSelectedScreenshot(screenshotInfo)

      } catch (e) {
        addLog(`Active Window Copy failed: ${e}`)
      } finally {
        screenshotInProgressRef.current = false
      }
    })
    return () => { unlisten.then(fn => fn()) }
  }, []) // Register once, use refs to access current values

  // Listen for active-window-upload event (Ctrl+Alt+Q hotkey)
  // Rust captures the active window FIRST, then emits this event with the path
  // We upload to Cloudflare and copy the URL to clipboard
  useEffect(() => {
    const unlisten = listen<string>('active-window-upload', async (event) => {
      const screenshotPath = event.payload

      // Prevent concurrent executions
      if (screenshotInProgressRef.current) {
        addLog('Active Window Upload: Already in progress, ignoring duplicate')
        return
      }
      screenshotInProgressRef.current = true

      try {
        // Play sound for feedback (Rust already captured and copied file to clipboard)
        playSound('start')
        addLog(`Active window screenshot received for upload: ${screenshotPath}`)

        // Get current upload secret from ref
        const currentUploadSecret = uploadSecretRef.current

        if (!currentUploadSecret) {
          addLog('WARNING: No upload secret - cannot upload to Cloudflare')
          playSound('stop')
          return
        }

        // Generate ID and create screenshot info
        const screenshotId = generateShortId()
        const filename = screenshotPath.split(/[\\/]/).pop() || 'screenshot.png'
        const screenshotInfo: ScreenshotInfo = {
          id: screenshotId,
          filename,
          path: screenshotPath,
          date: new Date().toISOString(),
          size: 0,
          cloudflareUrl: ''
        }

        // Add to list immediately
        setScreenshots(prev => {
          const updated = [screenshotInfo, ...prev]
          localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
          return updated
        })

        // Navigate to show the screenshot immediately
        setMainTab('screenshots')
        setSelectedScreenshot(screenshotInfo)

        // Read file and upload to Cloudflare
        const screenshotBytes = await invoke<number[]>('read_file_bytes', { path: screenshotPath })
        const screenshotBlob = new Blob([new Uint8Array(screenshotBytes)], { type: 'image/png' })

        const formData = new FormData()
        formData.append('screenshot', screenshotBlob, `${screenshotId}.png`)
        formData.append('id', screenshotId)

        const uploadResponse = await tauriFetch('https://screencast2.com/api/upload-screenshot', {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${currentUploadSecret}` },
          body: formData
        })

        if (uploadResponse.ok) {
          const cloudflareUrl = `https://screencast2.com/${screenshotId}.png`
          addLog(`Active window uploaded: ${cloudflareUrl}`)

          // Copy URL to clipboard (overwrites the file that Rust copied)
          try {
            await invoke('copy_text_to_clipboard', { text: cloudflareUrl })
            addLog('Cloudflare URL copied to clipboard!')
          } catch (clipErr) {
            addLog(`URL clipboard failed: ${clipErr}`)
          }

          // Update screenshot info with URL
          setScreenshots(prev => {
            const updated = prev.map(s =>
              s.id === screenshotId ? { ...s, size: screenshotBlob.size, cloudflareUrl } : s
            )
            localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
            return updated
          })

          playSound('stop')

          // Run AI analysis in background
          analyzeScreenshot({ ...screenshotInfo, size: screenshotBlob.size, cloudflareUrl })
        } else {
          const errorText = await uploadResponse.text()
          addLog(`Active window upload failed: ${errorText}`)
          playSound('stop')
        }
      } catch (e) {
        addLog(`Active Window Upload failed: ${e}`)
      } finally {
        screenshotInProgressRef.current = false
      }
    })
    return () => { unlisten.then(fn => fn()) }
  }, []) // Register once, use refs to access current values

  // Listen for region-select-start event (Ctrl+Alt+A hotkey) - show region selection overlay
  // Receives frozen screenshot with path and monitor offset for coordinate conversion
  useEffect(() => {
    interface RegionSelectScreenshot { path: string; monitor_x: number; monitor_y: number }
    const unlisten = listen<RegionSelectScreenshot>('region-select-start', async (event) => {
      const { path, monitor_x, monitor_y } = event.payload
      addLog('Region selection hotkey triggered (Ctrl+Alt+A)')
      addLog(`Frozen screenshot: ${path} (monitor offset: ${monitor_x}, ${monitor_y})`)
      playSound('start')
      setFrozenScreenshotInfo({ path, monitorX: monitor_x, monitorY: monitor_y })
      setRegionSelectMode('save') // Ctrl+Alt+A = save directly
      setRegionSelectActive(true)
    })
    return () => { unlisten.then(fn => fn()) }
  }, [])

  // Listen for region-select-and-edit event (Ctrl+Alt+Z hotkey) - region selection + open editor
  useEffect(() => {
    interface RegionSelectScreenshot { path: string; monitor_x: number; monitor_y: number }
    const unlisten = listen<RegionSelectScreenshot>('region-select-and-edit', async (event) => {
      const { path, monitor_x, monitor_y } = event.payload
      addLog('Region selection + edit hotkey triggered (Ctrl+Alt+Z)')
      addLog(`Frozen screenshot: ${path} (monitor offset: ${monitor_x}, ${monitor_y})`)
      playSound('start')
      setFrozenScreenshotInfo({ path, monitorX: monitor_x, monitorY: monitor_y })
      setRegionSelectMode('edit') // Ctrl+Alt+Z = open editor after capture
      setRegionSelectActive(true)
    })
    return () => { unlisten.then(fn => fn()) }
  }, [])

  // Drag-and-drop file import handler
  useEffect(() => {
    const VIDEO_EXTENSIONS = ['mp4', 'webm', 'mov', 'avi', 'mkv', 'wmv', 'flv']
    const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp']

    const getFileType = (path: string): 'video' | 'image' | 'unknown' => {
      const ext = path.split('.').pop()?.toLowerCase() || ''
      if (VIDEO_EXTENSIONS.includes(ext)) return 'video'
      if (IMAGE_EXTENSIONS.includes(ext)) return 'image'
      return 'unknown'
    }

    const handleDragEnter = listen<{ paths: string[] }>('tauri://drag-enter', (event) => {
      const paths = event.payload.paths || []
      if (paths.length === 0) return

      const types = paths.map(getFileType)
      const hasVideo = types.includes('video')
      const hasImage = types.includes('image')

      if (hasVideo && hasImage) {
        setDraggedFileType('mixed')
      } else if (hasVideo) {
        setDraggedFileType('video')
      } else if (hasImage) {
        setDraggedFileType('image')
      } else {
        setDraggedFileType('unknown')
      }
      setIsDraggingFile(true)
    })

    const handleDragLeave = listen('tauri://drag-leave', () => {
      setIsDraggingFile(false)
      setDraggedFileType(null)
    })

    const handleDrop = listen<{ paths: string[] }>('tauri://drag-drop', async (event) => {
      setIsDraggingFile(false)
      setDraggedFileType(null)

      const paths = event.payload.paths || []
      if (paths.length === 0) return

      const videoPaths: string[] = []
      const imagePaths: string[] = []

      for (const path of paths) {
        const type = getFileType(path)
        if (type === 'video') videoPaths.push(path)
        else if (type === 'image') imagePaths.push(path)
        else addLog(`Skipped unsupported file: ${path}`)
      }

      // Process videos
      if (videoPaths.length > 0) {
        addLog(`Importing ${videoPaths.length} video(s) via drag-and-drop...`)
        setMainTab('videos')
        setImporting(true)

        const currentCodec = localStorage.getItem('sc2-codec') || 'vp9'
        const currentEncoder = localStorage.getItem('sc2-encoder') || 'auto'
        const extension = currentCodec === 'mp4' ? 'mp4' : 'webm'

        for (let i = 0; i < videoPaths.length; i++) {
          const inputPath = videoPaths[i]
          const originalFilename = inputPath.split(/[\\\/]/).pop() || 'video'
          setImportProgress(`Adding ${i + 1}/${videoPaths.length}: ${originalFilename}`)
          addLog(`Adding: ${originalFilename}`)

          try {
            const timestamp = Date.now().toString().slice(-10)
            const newFilename = `SC2-${timestamp}.${extension}`
            const outputPath = `${saveLocationRef.current}\\${newFilename}`

            const originalSize = await invoke<number>('get_file_size', { path: inputPath })
            let duration = 0
            try {
              duration = Math.floor(await invoke<number>('get_video_duration', { path: inputPath }))
            } catch {}

            const tempPath = `${saveLocationRef.current}\\${originalFilename.replace(/\.[^.]+$/, '')}_temp_${timestamp}.${originalFilename.split('.').pop()}`
            await invoke('copy_file', { source: inputPath, dest: tempPath })

            const videoId = generateShortId()
            const videoInfo: VideoInfo = {
              id: videoId,
              filename: newFilename,
              path: outputPath,
              tempPath,
              date: new Date().toISOString(),
              duration,
              size: originalSize,
              codec: currentCodec,
              compressing: true
            }

            setVideos(prev => {
              const updated = [videoInfo, ...prev].slice(0, 50)
              saveVideosToStorage(updated)
              return updated
            })

            // Start background compression
            invoke('compress_video', { inputPath: tempPath, outputPath, codec: currentCodec, encoder: currentEncoder })
              .then(async () => {
                let compressedSize = originalSize
                try {
                  compressedSize = await invoke<number>('get_file_size', { path: outputPath })
                } catch {}

                try { await invoke('delete_file', { path: tempPath }) } catch {}

                setVideos(prev => {
                  const updated = prev.map(v =>
                    v.id === videoId ? { ...v, compressing: false, tempPath: undefined, size: compressedSize } : v
                  )
                  saveVideosToStorage(updated)
                  return updated
                })
                setSelectedVideo(prev =>
                  prev?.id === videoId ? { ...prev, compressing: false, tempPath: undefined, size: compressedSize } : prev
                )
                autoProcessVideo({ ...videoInfo, compressing: false, path: outputPath })
              })
              .catch(err => {
                addLog(`Background compression error: ${err}`)
                setVideos(prev => {
                  const updated = prev.map(v => v.id === videoId ? { ...v, compressing: false, path: tempPath, tempPath: undefined } : v)
                  saveVideosToStorage(updated)
                  return updated
                })
              })
          } catch (e) {
            addLog(`Failed to import video: ${e}`)
          }
        }

        setImporting(false)
        setImportProgress('')
      }

      // Process images
      if (imagePaths.length > 0) {
        addLog(`Importing ${imagePaths.length} screenshot(s) via drag-and-drop...`)
        setMainTab('screenshots')

        for (const inputPath of imagePaths) {
          try {
            const originalFilename = inputPath.split(/[\\\/]/).pop() || 'screenshot.png'
            const screenshotId = generateShortId()
            const ext = originalFilename.split('.').pop() || 'png'
            const newFilename = `SC2-${Date.now()}.${ext}`
            const destPath = `${saveLocationRef.current}\\${newFilename}`

            await invoke('copy_file', { source: inputPath, dest: destPath })

            const screenshotInfo: ScreenshotInfo = {
              id: screenshotId,
              filename: newFilename,
              path: destPath,
              date: new Date().toISOString(),
              size: 0
            }

            setScreenshots(prev => {
              const updated = [screenshotInfo, ...prev]
              localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
              return updated
            })
            setSelectedScreenshot(screenshotInfo)

            // Background: upload to Cloudflare + AI analysis
            const currentUploadSecret = uploadSecretRef.current
            ;(async () => {
              try {
                const screenshotBytes = await invoke<number[]>('read_file_bytes', { path: destPath })
                const screenshotBlob = new Blob([new Uint8Array(screenshotBytes)], { type: `image/${ext}` })

                let cloudflareUrl = ''
                if (currentUploadSecret) {
                  try {
                    const formData = new FormData()
                    formData.append('screenshot', screenshotBlob, `${screenshotId}.${ext}`)
                    formData.append('id', screenshotId)

                    const uploadResponse = await tauriFetch('https://screencast2.com/api/upload-screenshot', {
                      method: 'POST',
                      headers: { 'Authorization': `Bearer ${currentUploadSecret}` },
                      body: formData
                    })

                    if (uploadResponse.ok) {
                      cloudflareUrl = `https://screencast2.com/${screenshotId}.${ext}`
                      addLog(`Screenshot uploaded: ${cloudflareUrl}`)

                      setScreenshots(prev => {
                        const updated = prev.map(s =>
                          s.id === screenshotId ? { ...s, size: screenshotBlob.size, cloudflareUrl } : s
                        )
                        localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
                        return updated
                      })
                    }
                  } catch (uploadError) {
                    addLog(`Upload failed: ${uploadError}`)
                  }
                }

                analyzeScreenshot({ ...screenshotInfo, size: screenshotBlob.size, cloudflareUrl: cloudflareUrl || undefined })
              } catch (e) {
                addLog(`Background processing failed: ${e}`)
              }
            })()
          } catch (e) {
            addLog(`Failed to import screenshot: ${e}`)
          }
        }
      }

      addLog(`Drag-and-drop import complete: ${videoPaths.length} video(s), ${imagePaths.length} image(s)`)
    })

    return () => {
      handleDragEnter.then(fn => fn())
      handleDragLeave.then(fn => fn())
      handleDrop.then(fn => fn())
    }
  }, []) // Register once, use refs to access current values

  // Analyze screenshot with AI vision to generate a descriptive title
  const analyzeScreenshot = async (screenshotInfo: ScreenshotInfo) => {
    // Read API keys from persistent settings file
    let storedOpenRouterKey = ''

    try {
      const settingsJson = await invoke<string>('read_settings')
      addLog(`[AI] Settings loaded: ${settingsJson.slice(0, 100)}...`)
      const settings = JSON.parse(settingsJson)
      storedOpenRouterKey = settings.openRouterKey || ''
      addLog(`[AI] OpenRouter key found: ${storedOpenRouterKey ? 'Yes (' + storedOpenRouterKey.slice(0, 8) + '...)' : 'No'}`)
    } catch (e) {
      addLog(`[AI] Settings load failed: ${e}, trying localStorage`)
      storedOpenRouterKey = localStorage.getItem('sc2-openrouter') || ''
    }

    if (!storedOpenRouterKey) {
      addLog('[AI] Screenshot analysis skipped: No OpenRouter API key configured')
      return
    }

    addLog(`[AI] Analyzing screenshot: ${screenshotInfo.filename}`)

    // Mark as analyzing (with localStorage sync to prevent state loss)
    setScreenshots(prev => {
      const updated = prev.map(s =>
        s.id === screenshotInfo.id ? { ...s, analyzing: true } : s
      )
      localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
      return updated
    })

    try {
      // Determine image source - prefer Cloudflare URL (more efficient), fallback to base64
      let imageUrl = ''

      if (screenshotInfo.cloudflareUrl) {
        // Use Cloudflare URL directly - more efficient, no base64 encoding needed
        imageUrl = screenshotInfo.cloudflareUrl
        addLog(`[AI] Using Cloudflare URL directly: ${imageUrl}`)
      } else if (screenshotInfo.path) {
        // Fallback: Read local file and convert to base64
        addLog(`[AI] Reading screenshot from: ${screenshotInfo.path}`)
        const imageBytes = await invoke<number[]>('read_file_bytes', { path: screenshotInfo.path })
        addLog(`[AI] Screenshot bytes: ${imageBytes.length}`)
        // Convert to base64 in chunks to avoid call stack overflow
        const uint8Array = new Uint8Array(imageBytes)
        const chunkSize = 8192
        let binaryString = ''
        for (let i = 0; i < uint8Array.length; i += chunkSize) {
          const chunk = uint8Array.subarray(i, i + chunkSize)
          binaryString += String.fromCharCode.apply(null, chunk as unknown as number[])
        }
        const imageBase64 = btoa(binaryString)
        imageUrl = `data:image/png;base64,${imageBase64}`
        addLog(`[AI] Base64 length: ${imageBase64.length}`)
      } else {
        throw new Error('No image source available')
      }

      addLog('[AI] Sending screenshot to OpenRouter for analysis...')

      const analysisResponse = await tauriFetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${storedOpenRouterKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://screencast2.app'
        },
        body: JSON.stringify({
          model: 'google/gemini-3-flash-preview',
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: 'Analyze this screenshot and provide a short, descriptive title (5-10 words max). Identify: 1) What website or application is shown (if identifiable), 2) What the main content/action is. Return ONLY the title, no quotes or explanation. Examples: "GitHub Pull Request Review Page", "Slack Team Chat Conversation", "VS Code TypeScript Debugging", "Google Docs Document Editing"'
                },
                {
                  type: 'image_url',
                  image_url: {
                    url: imageUrl
                  }
                }
              ]
            }
          ],
          max_tokens: 50
        })
      })

      addLog(`[AI] Response status: ${analysisResponse.status}`)
      if (analysisResponse.ok) {
        const analysisData = await analysisResponse.json()
        addLog(`[AI] Response data: ${JSON.stringify(analysisData).slice(0, 200)}...`)
        const title = analysisData.choices?.[0]?.message?.content?.trim() || ''
        if (!title) {
          addLog('[AI] Warning: Empty title received from AI')
        }
        addLog(`[AI] Screenshot analyzed: ${title}`)

        // Rename the file on disk with the AI-generated title
        let newPath = screenshotInfo.path
        let newFilename = screenshotInfo.filename
        if (screenshotInfo.path && title) {
          try {
            // Sanitize title for filename: remove special chars, limit length
            const sanitizedTitle = title
              .replace(/[<>:"/\\|?*]/g, '')  // Remove invalid filename chars
              .replace(/\s+/g, ' ')           // Normalize spaces
              .trim()
              .slice(0, 60)                   // Limit length

            // Get directory and extension from original path
            const pathParts = screenshotInfo.path.split(/[\\/]/)
            const dir = pathParts.slice(0, -1).join('\\')
            const ext = screenshotInfo.filename.split('.').pop() || 'png'

            // Create new filename with title
            newFilename = `${sanitizedTitle}.${ext}`
            newPath = `${dir}\\${newFilename}`

            // Rename the file
            const renamedPath = await invoke<string>('rename_file', {
              oldPath: screenshotInfo.path,
              newPath
            })
            addLog(`Screenshot renamed to: ${newFilename}`)
            newPath = renamedPath
          } catch (renameError) {
            addLog(`Failed to rename screenshot: ${renameError}`)
            // Keep original path/filename if rename fails
            newPath = screenshotInfo.path
            newFilename = screenshotInfo.filename
          }
        }

        // Update screenshot with title and new path
        setScreenshots(prev => {
          const updated = prev.map(s =>
            s.id === screenshotInfo.id ? { ...s, title, analyzing: false, path: newPath, filename: newFilename } : s
          )
          localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
          return updated
        })
      } else {
        const errorText = await analysisResponse.text()
        addLog(`[AI] Analysis failed (${analysisResponse.status}): ${errorText}`)
        setScreenshots(prev => {
          const updated = prev.map(s =>
            s.id === screenshotInfo.id ? { ...s, analyzing: false } : s
          )
          localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
          return updated
        })
      }
    } catch (error) {
      addLog(`[AI] Analysis error: ${error}`)
      setScreenshots(prev => {
        const updated = prev.map(s =>
          s.id === screenshotInfo.id ? { ...s, analyzing: false } : s
        )
        localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
        return updated
      })
    }
  }

  // Save edited screenshot from image editor
  // dataUrl parameter allows direct passing from onSave callback (bypasses ref issues)
  const saveEditedScreenshot = async (dataUrl?: string) => {
    if (!editingScreenshot) return

    try {
      addLog('Saving edited screenshot...')

      // Use passed dataUrl or try to get from ref (for backwards compatibility)
      let imageDataUrl = dataUrl
      if (!imageDataUrl && imageEditorRef.current) {
        const editorInstance = imageEditorRef.current.getInstance()
        imageDataUrl = editorInstance.toDataURL()
      }
      if (!imageDataUrl) {
        addLog('Error: No image data available')
        return
      }

      // Validate that we have a proper data URL, not a file path or Tauri URL
      if (!imageDataUrl.startsWith('data:')) {
        addLog(`Error: Invalid image data format - expected data URL but got: ${imageDataUrl.substring(0, 50)}...`)
        alert('Failed to save: Image not ready. Please wait for the image to load and try again.')
        return
      }

      // Convert base64 to bytes
      const base64Data = imageDataUrl.split(',')[1]
      const binaryString = atob(base64Data)
      const bytes = new Uint8Array(binaryString.length)
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i)
      }

      // Determine save path - either overwrite original or create new file
      let savePath = editingScreenshot.path
      if (!savePath) {
        // If no local path (cloud-only), save to saveLocation with new name
        const filename = `edited_${editingScreenshot.id}_${Date.now()}.png`
        savePath = `${saveLocation}\\${filename}`
      }

      // Write the edited file
      await invoke('write_file_bytes', { path: savePath, bytes: Array.from(bytes) })
      addLog(`Edited screenshot saved: ${savePath}`)

      // Update screenshot info if path changed
      const newFilename = savePath.split(/[\\/]/).pop() || 'edited.png'
      const lastModified = Date.now()  // For cache busting thumbnails
      if (savePath !== editingScreenshot.path) {
        setScreenshots(prev => {
          const updated = prev.map(s =>
            s.id === editingScreenshot.id ? { ...s, path: savePath, filename: newFilename, size: bytes.length, lastModified } : s
          )
          localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
          return updated
        })
      } else {
        // Update size since we overwrote
        setScreenshots(prev => {
          const updated = prev.map(s =>
            s.id === editingScreenshot.id ? { ...s, size: bytes.length, lastModified } : s
          )
          localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
          return updated
        })
      }

      // Always upload edited screenshots to Cloudflare if uploadSecret is set
      // This handles both cases:
      // 1. Re-uploading previously uploaded screenshots (overwrites same URL)
      // 2. Uploading screenshots that were edited before initial upload completed (e.g., Ctrl+Alt+D fast edit)
      if (uploadSecret) {
        addLog('Uploading edited screenshot to Cloudflare...')
        try {
          const screenshotBlob = new Blob([bytes], { type: 'image/png' })
          const formData = new FormData()
          formData.append('screenshot', screenshotBlob, `${editingScreenshot.id}.png`)
          formData.append('id', editingScreenshot.id)

          const uploadResponse = await tauriFetch('https://screencast2.com/api/upload-screenshot', {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${uploadSecret}`
            },
            body: formData
          })

          if (uploadResponse.ok) {
            // Update cloudflareUrl with cache-busting version param
            const versionedUrl = `https://screencast2.com/${editingScreenshot.id}.png?v=${Date.now()}`
            addLog(`Edited screenshot uploaded to Cloudflare: ${versionedUrl}`)
            setScreenshots(prev => {
              const updated = prev.map(s =>
                s.id === editingScreenshot.id ? { ...s, cloudflareUrl: versionedUrl } : s
              )
              localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
              return updated
            })
            // Copy the URL to clipboard for convenience
            await navigator.clipboard.writeText(versionedUrl)
            addLog('Cloudflare URL copied to clipboard')
          } else {
            const errorText = await uploadResponse.text()
            addLog(`Cloudflare upload failed: ${errorText}`)
          }
        } catch (uploadError) {
          addLog(`Cloudflare upload error: ${uploadError}`)
        }
      }

      // Navigate to screenshots tab and select the edited screenshot with updated lastModified
      setMainTab('screenshots')
      setSelectedScreenshot({ ...editingScreenshot, lastModified })
      setEditingScreenshot(null)
      addLog('Screenshot edit saved successfully')
    } catch (error) {
      addLog(`Failed to save edited screenshot: ${error}`)
      alert(`Failed to save: ${error}`)
    }
  }

  // Video Q&A Chat handler
  const handleVideoChatSubmit = async () => {
    if (!selectedVideo || !videoChatInput.trim() || videoChatProcessing) return

    const userMessage = videoChatInput.trim()
    setVideoChatInput('')
    setVideoChatMessages(prev => [...prev, { id: `msg-${Date.now()}`, role: 'user', content: userMessage }])
    setVideoChatProcessing(true)

    try {
      const openRouterKey = localStorage.getItem('sc2-openrouter') || ''
      const groqKey = localStorage.getItem('sc2-groq-apikey') || ''

      if (!openRouterKey && !groqKey) {
        setVideoChatMessages(prev => [...prev, { id: `msg-${Date.now()}`, role: 'assistant', content: 'No API key configured. Please add an OpenRouter or Groq API key in Settings.' }])
        return
      }

      const transcriptText = selectedVideo.transcript || 'No transcript available'
      const summaryText = selectedVideo.summary || 'No summary available'
      const duration = selectedVideo.duration ? `${Math.floor(selectedVideo.duration / 60)}:${Math.floor(selectedVideo.duration % 60).toString().padStart(2, '0')}` : 'Unknown'

      const systemPrompt = `You are a helpful assistant answering questions about a video recording.

VIDEO INFO:
- Title: ${selectedVideo.customName || selectedVideo.filename}
- Duration: ${duration}
- Date: ${selectedVideo.date ? new Date(selectedVideo.date).toLocaleDateString() : 'Unknown'}

SUMMARY:
${summaryText}

TRANSCRIPT:
${transcriptText}

Answer questions about the video content based on the transcript and summary above.
Be helpful and concise. When referencing specific parts of the video, include approximate timestamps if they can be inferred from the transcript.
If the user asks about something not mentioned in the transcript, politely explain that you can only answer based on the available content.`

      const apiUrl = openRouterKey
        ? 'https://openrouter.ai/api/v1/chat/completions'
        : 'https://api.groq.com/openai/v1/chat/completions'

      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (openRouterKey) {
        headers['Authorization'] = `Bearer ${openRouterKey}`
        headers['HTTP-Referer'] = 'https://screencast2.com'
        headers['X-Title'] = 'Screencast2'
      } else {
        headers['Authorization'] = `Bearer ${groqKey}`
      }

      // Build conversation history for context
      const conversationHistory = videoChatMessages.map(msg => ({
        role: msg.role,
        content: msg.content
      }))

      const response = await tauriFetch(apiUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: openRouterKey ? 'google/gemini-3-flash-preview' : 'llama-3.1-8b-instant',
          messages: [
            { role: 'system', content: systemPrompt },
            ...conversationHistory,
            { role: 'user', content: userMessage }
          ],
          max_tokens: 1000,
          temperature: 0.3
        })
      })

      const data = await response.json()
      const assistantContent = data.choices?.[0]?.message?.content || 'Sorry, I could not generate a response.'

      setVideoChatMessages(prev => [...prev, { id: `msg-${Date.now()}`, role: 'assistant', content: assistantContent }])
    } catch (error) {
      setVideoChatMessages(prev => [...prev, { id: `msg-${Date.now()}`, role: 'assistant', content: `Error: ${error}` }])
    } finally {
      setVideoChatProcessing(false)
    }
  }

  // Trim video - used by both button and Ctrl+Enter shortcut
  const handleTrimVideo = async () => {
    if (!selectedVideo?.path || trimming) return
    setTrimming(true)
    try {
      const outputPath = await invoke<string>('trim_video', {
        inputPath: selectedVideo.path,
        startSecs: trimStart,
        endSecs: trimEnd ?? selectedVideo.duration ?? 0
      })

      // Get the file info for the new video
      const fileSize = await invoke<number>('get_file_size', { path: outputPath })
      const duration = await invoke<number>('get_video_duration', { path: outputPath })

      // Create new video entry
      const filename = outputPath.split(/[\\/]/).pop() || 'trimmed.mp4'
      const newVideo: VideoInfo = {
        id: generateShortId(),
        filename,
        path: outputPath,
        date: new Date().toISOString(),
        duration,
        size: fileSize
      }

      // Add to video list
      setVideos(prev => [newVideo, ...prev])
      addLog(`Trimmed video saved: ${filename}`)

      // Switch to the new video
      setSelectedVideo(newVideo)
      setActiveTab('summary')
    } catch (e) {
      addLog(`Trim failed: ${e}`)
      alert(`Failed to trim video: ${e}`)
    } finally {
      setTrimming(false)
    }
  }

  // Restart recording - discard current and start fresh
  const restartRecording = useCallback(async () => {
    addLog('Restarting recording (discarding current)...')

    // Clear timer
    if (timer.current) {
      clearInterval(timer.current)
      timer.current = null
    }

    // Discard current recording by not saving chunks
    chunks.current = null

    // Stop all tracks
    try {
      if (recorder.current && recorder.current.state !== 'inactive') {
        // Remove onstop handler to prevent saving
        recorder.current.onstop = null
        recorder.current.stop()
      }
      stream.current?.getTracks().forEach(t => t.stop())
    } catch (e) {
      addLog(`Error during restart cleanup: ${e}`)
    }

    stream.current = null
    recorder.current = null
    recordingStartTime.current = null
    setState('idle')
    setSeconds(0)

    // Small delay then start new recording
    setTimeout(() => {
      start()
    }, 100)
  }, [start])

  // Restart FFmpeg recording
  const restartQuickRecord = useCallback(async () => {
    addLog('Restarting FFmpeg recording (discarding current)...')

    // Clear timer
    if (timer.current) {
      clearInterval(timer.current)
      timer.current = null
    }

    try {
      // Stop FFmpeg and get output path
      const outputPath = await invoke<string>('stop_ffmpeg_recording')

      // Delete the discarded recording
      if (outputPath) {
        await invoke('delete_file', { path: outputPath }).catch(() => {})
        addLog(`Deleted discarded recording: ${outputPath}`)
      }
    } catch (e) {
      addLog(`Error stopping FFmpeg for restart: ${e}`)
    }

    setFfmpegRecording(false)
    setFfmpegOutputPath(null)
    recordingStartTime.current = null
    setSeconds(0)

    // Small delay then start new recording
    setTimeout(() => {
      startQuickRecord()
    }, 100)
  }, [startQuickRecord])

  // Cancel browser recording (stop without saving)
  const cancelRecording = useCallback(async () => {
    addLog('Cancelling recording (discarding)...')

    // Clear timer
    if (timer.current) {
      clearInterval(timer.current)
      timer.current = null
    }

    // Discard current recording by not saving chunks
    chunks.current = null

    // Stop all tracks
    try {
      if (recorder.current && recorder.current.state !== 'inactive') {
        recorder.current.onstop = null
        recorder.current.stop()
      }
      stream.current?.getTracks().forEach(t => t.stop())
    } catch (e) {
      addLog(`Error during cancel cleanup: ${e}`)
    }

    stream.current = null
    recorder.current = null
    recordingStartTime.current = null
    setState('idle')
    setSeconds(0)
    invoke('set_recording_state', { recording: false }).catch(() => {})
    addLog('Recording cancelled')
  }, [])

  // Cancel FFmpeg recording (stop without saving)
  const cancelQuickRecord = useCallback(async () => {
    addLog('Cancelling FFmpeg recording (discarding)...')

    // Clear timer
    if (timer.current) {
      clearInterval(timer.current)
      timer.current = null
    }

    try {
      const outputPath = await invoke<string>('stop_ffmpeg_recording')
      if (outputPath) {
        await invoke('delete_file', { path: outputPath }).catch(() => {})
        addLog(`Deleted cancelled recording: ${outputPath}`)
      }
    } catch (e) {
      addLog(`Error stopping FFmpeg for cancel: ${e}`)
    }

    setFfmpegRecording(false)
    setFfmpegOutputPath(null)
    recordingStartTime.current = null
    setSeconds(0)
    invoke('set_recording_state', { recording: false }).catch(() => {})
    addLog('Recording cancelled')
  }, [])

  // Listen for restart-recording event from tray
  useEffect(() => {
    const unlisten = listen('restart-recording', () => {
      if (ffmpegRecording) {
        restartQuickRecord()
      } else if (state === 'recording' || state === 'paused') {
        restartRecording()
      }
    })
    return () => { unlisten.then(fn => fn()) }
  }, [state, ffmpegRecording, restartRecording, restartQuickRecord])

  // Listen for cancel-recording event from tray
  useEffect(() => {
    const unlisten = listen('cancel-recording', () => {
      if (ffmpegRecording) {
        cancelQuickRecord()
      } else if (state === 'recording' || state === 'paused') {
        cancelRecording()
      }
    })
    return () => { unlisten.then(fn => fn()) }
  }, [state, ffmpegRecording, cancelRecording, cancelQuickRecord])

  // Listen for pause-recording event from tray (toggle pause/resume)
  useEffect(() => {
    const unlisten = listen('pause-recording', () => {
      // Works for both browser and FFmpeg recordings
      if (state === 'recording' || ffmpegRecording) {
        pauseRecording()
      } else if (state === 'paused') {
        resumeRecording()
      }
    })
    return () => { unlisten.then(fn => fn()) }
  }, [state, ffmpegRecording, pauseRecording, resumeRecording])

  const m = Math.floor(seconds / 60)
  const s = seconds % 60

  const formatDuration = (secs: number) => {
    const mins = Math.floor(secs / 60)
    const s = secs % 60
    return `${mins}:${String(s).padStart(2, '0')}`
  }

  const formatTimestamp = (secs: number) => {
    const mins = Math.floor(secs / 60)
    const s = Math.floor(secs % 60)
    return `${mins}:${String(s).padStart(2, '0')}`
  }

  const formatSize = (bytes: number) => {
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  const formatDate = (iso: string) => {
    const d = new Date(iso)
    return d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  }

  // Date clustering helpers
  type DateGroup = 'Today' | 'Yesterday' | 'Last 7 days' | 'Last 30 days' | 'Older'

  const getDateGroup = (iso: string): DateGroup => {
    const date = new Date(iso)
    const now = new Date()

    // Reset times to midnight for date comparison
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    const itemDate = new Date(date.getFullYear(), date.getMonth(), date.getDate())

    const diffDays = Math.floor((today.getTime() - itemDate.getTime()) / (1000 * 60 * 60 * 24))

    if (diffDays === 0) return 'Today'
    if (diffDays === 1) return 'Yesterday'
    if (diffDays < 7) return 'Last 7 days'
    if (diffDays < 30) return 'Last 30 days'
    return 'Older'
  }

  const groupByDate = <T extends { date: string }>(items: T[]): { group: DateGroup; items: T[] }[] => {
    const groups: { [key in DateGroup]?: T[] } = {}
    const order: DateGroup[] = ['Today', 'Yesterday', 'Last 7 days', 'Last 30 days', 'Older']

    items.forEach(item => {
      const group = getDateGroup(item.date)
      if (!groups[group]) groups[group] = []
      groups[group]!.push(item)
    })

    return order
      .filter(group => groups[group] && groups[group]!.length > 0)
      .map(group => ({ group, items: groups[group]! }))
  }

  // Helper to save videos to localStorage without large data (keyframes) to avoid quota errors
  const saveVideosToStorage = (videosToSave: VideoInfo[]) => {
    const safeVideos = videosToSave.map(v => {
      const { keyframes, extractingKeyframes, ...rest } = v
      return rest
    })
    localStorage.setItem('sc2-videos', JSON.stringify(safeVideos))
  }

  const openVideo = (video: VideoInfo) => {
    invoke('open_file', { path: video.path }).catch(() => {
      // Fallback: try opening folder
      invoke('open_folder', { path: video.path }).catch(() => {})
    })
  }

  const deleteVideo = async (video: VideoInfo, deleteFile = false) => {
    if (deleteFile && video.path) {
      try {
        await invoke('delete_file', { path: video.path })
      } catch (e) {
        console.error('Failed to delete file:', e)
      }
    }
    const updated = videos.filter(v => v.id !== video.id)
    setVideos(updated)
    localStorage.setItem('sc2-videos', JSON.stringify(updated))
    // Also delete keyframes from IndexedDB
    deleteKeyframesFromDB(video.id)
    if (selectedVideo?.id === video.id) {
      setSelectedVideo(null)
    }
  }

  // Unified cleanup for both videos and screenshots
  const cleanupUploadedFiles = async () => {
    const uploadedVideos = videos.filter(v => v.cloudflareUrl && v.path)
    const uploadedScreenshots = screenshots.filter(s => s.cloudflareUrl && s.path)

    if (uploadedVideos.length === 0 && uploadedScreenshots.length === 0) {
      addLog('No uploaded files found with local copies to clean up.')
      return
    }

    let videoSuccess = 0
    let videoError = 0
    let screenshotSuccess = 0
    let screenshotError = 0

    // Delete videos
    for (const video of uploadedVideos) {
      try {
        await invoke('delete_file', { path: video.path })
        videoSuccess++
        addLog(`Deleted local file: ${video.filename}`)
      } catch (e) {
        videoError++
        addLog(`Failed to delete ${video.filename}: ${e}`)
      }
    }

    // Delete screenshots
    for (const screenshot of uploadedScreenshots) {
      try {
        await invoke('delete_file', { path: screenshot.path })
        screenshotSuccess++
        addLog(`Deleted local screenshot: ${screenshot.filename}`)
      } catch (e) {
        screenshotError++
        addLog(`Failed to delete ${screenshot.filename}: ${e}`)
      }
    }

    // Update videos to remove path (mark as cloud-only)
    if (uploadedVideos.length > 0) {
      const updatedVideos = videos.map(v =>
        uploadedVideos.find(uv => uv.id === v.id)
          ? { ...v, path: '' }
          : v
      )
      setVideos(updatedVideos)
      saveVideosToStorage(updatedVideos)
    }

    // Update screenshots to remove path (mark as cloud-only)
    // IMPORTANT: Use callback pattern to avoid stale closure overwriting AI-generated titles
    if (uploadedScreenshots.length > 0) {
      setScreenshots(prev => {
        const updated = prev.map(s =>
          uploadedScreenshots.find(us => us.id === s.id)
            ? { ...s, path: '' }
            : s
        )
        localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
        return updated
      })
    }

    // Log result (no popup)
    const totalError = videoError + screenshotError
    const resultParts = []
    if (videoSuccess > 0) resultParts.push(`${videoSuccess} video(s)`)
    if (screenshotSuccess > 0) resultParts.push(`${screenshotSuccess} screenshot(s)`)
    addLog(`Cleanup complete: deleted ${resultParts.join(', ')}${totalError > 0 ? ` (${totalError} failed)` : ''}`)
  }

  const renameVideo = (video: VideoInfo, newName: string) => {
    const updated = videos.map(v =>
      v.id === video.id ? { ...v, customName: newName } : v
    )
    setVideos(updated)
    localStorage.setItem('sc2-videos', JSON.stringify(updated))
    if (selectedVideo?.id === video.id) {
      setSelectedVideo({ ...selectedVideo, customName: newName })
    }
  }

  const renameScreenshot = (screenshot: ScreenshotInfo, newName: string) => {
    const updated = screenshots.map(s =>
      s.id === screenshot.id ? { ...s, title: newName } : s
    )
    setScreenshots(updated)
    localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
    if (selectedScreenshot?.id === screenshot.id) {
      setSelectedScreenshot({ ...selectedScreenshot, title: newName })
    }
  }

  const copyToClipboard = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
    } catch (e) {
      console.error('Failed to copy:', e)
    }
  }

  const uploadToCloudflare = async (video: VideoInfo) => {
    if (!uploadSecret) {
      addLog('ERROR: Missing upload secret')
      alert('Please set your Upload Secret in Settings first')
      setView('settings')
      return
    }

    setUploading(true)
    const videoId = video.id
    addLog(`Starting upload: ${video.filename}`)
    addLog(`Video ID: ${videoId}`)

    const maxRetries = 3
    let lastError: Error | null = null

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        if (attempt > 1) {
          addLog(`Retry attempt ${attempt}/${maxRetries}...`)
          await new Promise(resolve => setTimeout(resolve, 1000 * attempt)) // Exponential backoff
        }

        // Read video file as blob
        addLog('Reading video file...')
        const response = await invoke<number[]>('read_file_bytes', { path: video.path })
        const uint8Array = new Uint8Array(response)
        const mimeType = video.filename.endsWith('.mp4') ? 'video/mp4' : 'video/webm'
        const blob = new Blob([uint8Array], { type: mimeType })
        const fileSizeMB = blob.size / 1024 / 1024
        addLog(`File read: ${fileSizeMB.toFixed(2)} MB, type: ${mimeType}`)

        // Check file size (Cloudflare Pages has 100MB limit)
        if (fileSizeMB > 100) {
          throw new Error(`File too large: ${fileSizeMB.toFixed(1)}MB exceeds 100MB limit. Try reducing quality settings.`)
        }

        // Prepare metadata (strip keyframes from topics to keep payload small)
        const safeTopics = video.topics?.map((t: TopicCluster) => {
          const { keyframes: _, ...restTopic } = t
          return restTopic
        })

        const metadata = JSON.stringify({
          filename: video.customName || video.filename,
          transcript: video.transcript,
          transcriptSegments: video.transcriptSegments,
          summary: video.summary,
          topics: safeTopics,
          keyframes: video.keyframes,
          date: video.date
        })

        // Create form data for R2 upload
        const formData = new FormData()
        formData.append('video', blob, video.filename)
        formData.append('metadata', metadata)
        formData.append('id', videoId)

        // Upload to R2 via Pages function
        const apiUrl = 'https://screencast2.com/api/upload'
        addLog(`Uploading to: ${apiUrl} (attempt ${attempt})`)

        const uploadResponse = await tauriFetch(apiUrl, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${uploadSecret}`
          },
          body: formData
        })

        addLog(`Response status: ${uploadResponse.status}`)
        const responseText = await uploadResponse.text()
        addLog(`Response body: ${responseText.slice(0, 500)}`)

        if (!uploadResponse.ok) {
          let errorMessage = `HTTP ${uploadResponse.status}`
          try {
            const errorData = JSON.parse(responseText)
            errorMessage = errorData.error || errorMessage
          } catch {
            // If response isn't JSON, use the raw text
            if (responseText) {
              errorMessage = `${errorMessage}: ${responseText.slice(0, 200)}`
            }
          }
          addLog(`ERROR (attempt ${attempt}): ${errorMessage}`)

          // Don't retry on auth errors or client errors (4xx)
          if (uploadResponse.status === 401 || uploadResponse.status === 403) {
            throw new Error('Authentication failed. Check your Upload Secret in Settings.')
          }
          if (uploadResponse.status === 400) {
            throw new Error(`Bad request: ${errorMessage}`)
          }

          // Retry on server errors (5xx) or network issues
          lastError = new Error(errorMessage)
          continue
        }

        const data = JSON.parse(responseText)
        const cloudflareUrl = data.url
        addLog(`SUCCESS! URL: ${cloudflareUrl}`)

        // Update video with share URL
        const updated = videos.map(v =>
          v.id === video.id ? { ...v, cloudflareUrl } : v
        )
        setVideos(updated)
        saveVideosToStorage(updated)

        if (selectedVideo?.id === video.id) {
          setSelectedVideo({ ...selectedVideo, cloudflareUrl })
        }

        setUploading(false)
        return // Success, exit the function

      } catch (error) {
        lastError = error instanceof Error ? error : new Error('Unknown error')
        addLog(`Attempt ${attempt} failed: ${lastError.message}`)

        // Check if it's a non-retryable error
        if (lastError.message.includes('Authentication failed') ||
            lastError.message.includes('File too large') ||
            lastError.message.includes('Bad request')) {
          break // Don't retry these errors
        }

        console.error(`Upload attempt ${attempt} failed:`, error)
      }
    }

    // All retries exhausted
    const errMsg = lastError?.message || 'Unknown error after all retries'
    addLog(`FAILED after ${maxRetries} attempts: ${errMsg}`)
    console.error('Upload failed after all retries:', lastError)
    alert(`Upload failed: ${errMsg}`)
    setUploading(false)
  }

  const deleteFromCloudflare = async (video: VideoInfo) => {
    if (!uploadSecret) {
      addLog('ERROR: Missing upload secret')
      alert('Please set your Upload Secret in Settings first')
      setView('settings')
      return
    }

    if (!video.cloudflareUrl) {
      alert('This video is not shared on Cloudflare')
      return
    }

    setUploading(true)
    addLog(`Deleting from Cloudflare: ${video.filename}`)

    try {
      const apiUrl = 'https://screencast2.com/api/delete'
      const deleteResponse = await tauriFetch(apiUrl, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${uploadSecret}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ id: video.id })
      })

      if (!deleteResponse.ok) {
        const errorText = await deleteResponse.text()
        throw new Error(`HTTP ${deleteResponse.status}: ${errorText}`)
      }

      addLog('Successfully deleted from Cloudflare')

      // Remove cloudflareUrl from video info
      const updated = videos.map(v =>
        v.id === video.id ? { ...v, cloudflareUrl: undefined } : v
      )
      setVideos(updated)
      localStorage.setItem('sc2-videos', JSON.stringify(updated))

      if (selectedVideo?.id === video.id) {
        setSelectedVideo({ ...selectedVideo, cloudflareUrl: undefined })
      }

    } catch (error) {
      const errMsg = error instanceof Error ? error.message : 'Unknown error'
      addLog(`Delete failed: ${errMsg}`)
      alert(`Failed to delete from Cloudflare: ${errMsg}`)
    } finally {
      setUploading(false)
    }
  }

  const deleteScreenshotFromCloudflare = async (screenshot: ScreenshotInfo) => {
    if (!uploadSecret) {
      addLog('ERROR: Missing upload secret')
      alert('Please set your Upload Secret in Settings first')
      setView('settings')
      return
    }

    if (!screenshot.cloudflareUrl) {
      alert('This screenshot is not shared on Cloudflare')
      return
    }

    setUploading(true)
    addLog(`Deleting screenshot from Cloudflare: ${screenshot.filename}`)

    try {
      const apiUrl = 'https://screencast2.com/api/delete-screenshots'
      const deleteResponse = await tauriFetch(apiUrl, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${uploadSecret}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ ids: [screenshot.id] })
      })

      if (!deleteResponse.ok) {
        const errorText = await deleteResponse.text()
        throw new Error(`HTTP ${deleteResponse.status}: ${errorText}`)
      }

      addLog('Successfully deleted screenshot from Cloudflare')

      // Remove cloudflareUrl from screenshot info
      const updated = screenshots.map(s =>
        s.id === screenshot.id ? { ...s, cloudflareUrl: undefined } : s
      )
      setScreenshots(updated)
      localStorage.setItem('sc2-screenshots', JSON.stringify(updated))

      if (selectedScreenshot?.id === screenshot.id) {
        setSelectedScreenshot({ ...selectedScreenshot, cloudflareUrl: undefined })
      }

    } catch (error) {
      const errMsg = error instanceof Error ? error.message : 'Unknown error'
      addLog(`Delete failed: ${errMsg}`)
      alert(`Failed to delete screenshot from Cloudflare: ${errMsg}`)
    } finally {
      setUploading(false)
    }
  }

  // Delete video from BOTH Cloudflare and local
  const deleteVideoEverywhere = async (video: VideoInfo) => {
    const hasCloudflare = !!video.cloudflareUrl
    const hasLocal = !!video.path

    if (!hasCloudflare && !hasLocal) {
      // Just remove from list
      deleteVideo(video, false)
      // Clear focusedId if this item was focused
      if (focusedId === video.id) {
        setFocusedId(null)
      }
      return
    }

    setUploading(true)
    addLog(`Deleting video everywhere: ${video.filename}`)

    try {
      // Delete from Cloudflare if uploaded
      if (hasCloudflare && uploadSecret) {
        const apiUrl = 'https://screencast2.com/api/delete'
        const deleteResponse = await tauriFetch(apiUrl, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${uploadSecret}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ id: video.id })
        })
        if (deleteResponse.ok) {
          addLog('Deleted from Cloudflare')
        } else {
          addLog(`Cloudflare delete warning: ${await deleteResponse.text()}`)
        }
      }

      // Delete local file (wrap in try/catch - file may already be deleted)
      if (hasLocal) {
        try {
          await invoke('delete_file', { path: video.path })
          addLog('Deleted local file')
        } catch (e) {
          // File may already be deleted - that's OK, continue with removal
          addLog(`Local file already deleted or not accessible: ${e}`)
        }
      }

      // Find next item to focus before removing
      const currentIndex = videos.findIndex(v => v.id === video.id)
      const nextVideo = videos[currentIndex + 1] || videos[currentIndex - 1]

      // Remove from list (ALWAYS remove, even if file delete failed)
      const updated = videos.filter(v => v.id !== video.id)
      setVideos(updated)
      localStorage.setItem('sc2-videos', JSON.stringify(updated))
      // Also delete keyframes from IndexedDB
      deleteKeyframesFromDB(video.id)

      // Update selection and focus
      if (selectedVideo?.id === video.id) {
        setSelectedVideo(null)
      }
      // Move focus to next item or clear
      if (focusedId === video.id) {
        setFocusedId(nextVideo?.id || null)
      }

      addLog('Video deleted from everywhere')

    } catch (error) {
      const errMsg = error instanceof Error ? error.message : 'Unknown error'
      addLog(`Delete everywhere failed: ${errMsg}`)
      alert(`Failed to fully delete: ${errMsg}`)
    } finally {
      setUploading(false)
    }
  }

  // Delete screenshot from BOTH Cloudflare and local
  const deleteScreenshotEverywhere = async (screenshot: ScreenshotInfo) => {
    const hasCloudflare = !!screenshot.cloudflareUrl
    const hasLocal = !!screenshot.path

    if (!hasCloudflare && !hasLocal) {
      // Just remove from list
      const updated = screenshots.filter(s => s.id !== screenshot.id)
      setScreenshots(updated)
      localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
      if (selectedScreenshot?.id === screenshot.id) {
        setSelectedScreenshot(null)
      }
      // Clear focusedId if this item was focused
      if (focusedId === screenshot.id) {
        setFocusedId(null)
      }
      return
    }

    setUploading(true)
    addLog(`Deleting screenshot everywhere: ${screenshot.filename}`)

    try {
      // Delete from Cloudflare if uploaded
      if (hasCloudflare && uploadSecret) {
        const apiUrl = 'https://screencast2.com/api/delete-screenshots'
        const deleteResponse = await tauriFetch(apiUrl, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${uploadSecret}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ ids: [screenshot.id] })
        })
        if (deleteResponse.ok) {
          addLog('Deleted from Cloudflare')
        } else {
          addLog(`Cloudflare delete warning: ${await deleteResponse.text()}`)
        }
      }

      // Delete local file (wrap in try/catch - file may already be deleted)
      if (hasLocal) {
        try {
          await invoke('delete_file', { path: screenshot.path })
          addLog('Deleted local file')
        } catch (e) {
          // File may already be deleted - that's OK, continue with removal
          addLog(`Local file already deleted or not accessible: ${e}`)
        }
      }

      // Find next item to focus before removing
      const currentIndex = screenshots.findIndex(s => s.id === screenshot.id)
      const nextScreenshot = screenshots[currentIndex + 1] || screenshots[currentIndex - 1]

      // Remove from list (ALWAYS remove, even if file delete failed)
      const updated = screenshots.filter(s => s.id !== screenshot.id)
      setScreenshots(updated)
      localStorage.setItem('sc2-screenshots', JSON.stringify(updated))

      // Update selection and focus
      if (selectedScreenshot?.id === screenshot.id) {
        setSelectedScreenshot(null)
      }
      // Move focus to next item or clear
      if (focusedId === screenshot.id) {
        setFocusedId(nextScreenshot?.id || null)
      }

      addLog('Screenshot deleted from everywhere')

    } catch (error) {
      const errMsg = error instanceof Error ? error.message : 'Unknown error'
      addLog(`Delete everywhere failed: ${errMsg}`)
      alert(`Failed to fully delete: ${errMsg}`)
    } finally {
      setUploading(false)
    }
  }

  const pickSaveLocation = async () => {
    try {
      const selected = await open({
        directory: true,
        multiple: false,
        title: 'Select Save Location'
      })
      if (selected && typeof selected === 'string') {
        setSaveLocation(selected)
        localStorage.setItem('sc2-savelocation', selected)
      }
    } catch (e) {
      console.error('Failed to pick folder:', e)
    }
  }

  // Import local video files for processing
  const importVideos = async () => {
    try {
      // Open file picker for video files
      const selected = await open({
        multiple: true,
        title: 'Select Videos to Import',
        filters: [{
          name: 'Videos',
          extensions: ['mp4', 'webm', 'mov', 'avi', 'mkv', 'wmv', 'flv']
        }]
      })

      if (!selected || (Array.isArray(selected) && selected.length === 0)) {
        return
      }

      const files = Array.isArray(selected) ? selected : [selected]
      setImporting(true)
      addLog(`Importing ${files.length} video(s)...`)

      const currentCodec = localStorage.getItem('sc2-codec') || 'vp9'
      const extension = currentCodec === 'mp4' ? 'mp4' : 'webm'

      // Process files quickly - add to list immediately, compress in background
      const currentEncoder = localStorage.getItem('sc2-encoder') || 'auto'

      for (let i = 0; i < files.length; i++) {
        const inputPath = files[i]
        const originalFilename = inputPath.split(/[\\\/]/).pop() || 'video'
        setImportProgress(`Adding ${i + 1}/${files.length}: ${originalFilename}`)
        addLog(`Adding: ${originalFilename}`)

        try {
          // Generate new filename with SC2 prefix
          const timestamp = Date.now().toString().slice(-10)
          const newFilename = `SC2-${timestamp}.${extension}`
          const outputPath = `${saveLocation}\\${newFilename}`

          // Get original file size and duration BEFORE copying (quick operations)
          const originalSize = await invoke<number>('get_file_size', { path: inputPath })
          addLog(`Original size: ${(originalSize / 1024 / 1024).toFixed(2)} MB`)

          let duration = 0
          try {
            duration = Math.floor(await invoke<number>('get_video_duration', { path: inputPath }))
          } catch (e) {
            addLog(`Could not get duration: ${e}`)
          }

          // Copy file to save location first (quick operation)
          const tempPath = `${saveLocation}\\${originalFilename.replace(/\.[^.]+$/, '')}_temp_${timestamp}.${originalFilename.split('.').pop()}`
          await invoke('copy_file', { source: inputPath, dest: tempPath })
          addLog(`Copied to: ${tempPath}`)

          // Create video info with compressing flag - add to list IMMEDIATELY
          const videoId = generateShortId()
          const videoInfo: VideoInfo = {
            id: videoId,
            filename: newFilename,
            path: outputPath,       // Final path (after compression)
            tempPath: tempPath,     // Temp path (for playback while compressing)
            date: new Date().toISOString(),
            duration,
            size: originalSize,
            codec: currentCodec,
            compressing: true       // Mark as compressing
          }

          // Add to video list immediately
          setVideos(prev => {
            const updated = [videoInfo, ...prev].slice(0, 50)
            saveVideosToStorage(updated)
            return updated
          })
          addLog(`Added to library (compressing in background): ${newFilename}`)

          // Start background compression (non-blocking)
          addLog(`Starting background compression: ${tempPath} -> ${outputPath}`)
          invoke('compress_video', {
            inputPath: tempPath,
            outputPath,
            codec: currentCodec,
            encoder: currentEncoder
          }).then(async () => {
            // Compression complete - get compressed file size
            let compressedSize = originalSize
            try {
              compressedSize = await invoke<number>('get_file_size', { path: outputPath })
              const reduction = ((1 - compressedSize / originalSize) * 100).toFixed(0)
              addLog(`Compression complete: ${newFilename} - ${(compressedSize / 1024 / 1024).toFixed(2)} MB (${reduction}% smaller)`)
            } catch {}

            // Delete temp file
            try {
              await invoke('delete_file', { path: tempPath })
            } catch {}

            // Update video info - remove compressing flag
            setVideos(prev => {
              const updated = prev.map(v =>
                v.id === videoId
                  ? { ...v, compressing: false, tempPath: undefined, size: compressedSize }
                  : v
              )
              saveVideosToStorage(updated)
              return updated
            })
            // Also update selectedVideo if it's the current one
            setSelectedVideo(prev =>
              prev?.id === videoId
                ? { ...prev, compressing: false, tempPath: undefined, size: compressedSize }
                : prev
            )

            // Auto-process AFTER compression (transcription works better on compressed file)
            autoProcessVideo({ ...videoInfo, compressing: false, path: outputPath })
          }).catch(err => {
            addLog(`Background compression error for ${newFilename}: ${err}`)
            // On failure, update the video to use temp file directly
            setVideos(prev => {
              const updated = prev.map(v =>
                v.id === videoId
                  ? { ...v, compressing: false, path: tempPath, tempPath: undefined }
                  : v
              )
              saveVideosToStorage(updated)
              return updated
            })
            // Still try to auto-process with the original file
            autoProcessVideo({ ...videoInfo, compressing: false, path: tempPath })
          })

        } catch (error) {
          const errMsg = error instanceof Error ? error.message : String(error)
          addLog(`Failed to import ${originalFilename}: ${errMsg}`)
        }
      }

      // Import returns immediately - compression continues in background
      addLog(`Import started: ${files.length} video(s) - compression running in background`)
      setImportProgress('')
      setImporting(false)

    } catch (e) {
      console.error('Import failed:', e)
      addLog(`Import error: ${e}`)
      setImporting(false)
      setImportProgress('')
    }
  }

  // Auto-process video: transcribe and generate title
  // This reads from persistent file to avoid stale closures in onstop
  const autoProcessVideo = async (videoInfo: VideoInfo) => {
    // Read API keys from persistent settings file
    let storedApiKey = ''
    let storedOpenRouterKey = ''

    try {
      const settingsJson = await invoke<string>('read_settings')
      const settings = JSON.parse(settingsJson)
      storedApiKey = settings.apiKey || ''
      storedOpenRouterKey = settings.openRouterKey || ''
    } catch (e) {
      // Fall back to localStorage for migration
      storedApiKey = localStorage.getItem('sc2-groq-apikey') || ''
      storedOpenRouterKey = localStorage.getItem('sc2-openrouter') || ''
    }

    if (!storedApiKey) {
      addLog('Auto-transcribe skipped: No API key configured')
      return
    }

    addLog(`Auto-transcribing video: ${videoInfo.filename}`)

    try {
      // Read video file
      const response = await invoke<number[]>('read_file_bytes', { path: videoInfo.path })
      const uint8Array = new Uint8Array(response)
      const mimeType = videoInfo.filename.endsWith('.mp4') ? 'video/mp4' : 'video/webm'
      const blob = new Blob([uint8Array], { type: mimeType })

      // Transcribe with Groq Whisper (with timestamps)
      const formData = new FormData()
      formData.append('file', blob, videoInfo.filename)
      formData.append('model', 'whisper-large-v3')
      formData.append('response_format', 'verbose_json')
      formData.append('timestamp_granularities[]', 'segment')

      const transcriptResponse = await tauriFetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${storedApiKey}`
        },
        body: formData
      })

      if (!transcriptResponse.ok) {
        throw new Error(`Transcription API error: ${transcriptResponse.status}`)
      }

      const transcriptData = await transcriptResponse.json()
      const transcript = transcriptData.text
      const transcriptSegments: TranscriptSegment[] = transcriptData.segments?.map((seg: any) => ({
        start: seg.start,
        end: seg.end,
        text: seg.text
      })) || []
      addLog(`Transcription complete: ${transcript.slice(0, 100)}...`)

      // Generate title from transcript using AI
      let customName = ''
      const titleKey = storedOpenRouterKey || storedApiKey
      if (titleKey && transcript.length > 10) {
        try {
          addLog('Generating title from transcript...')
          // Use appropriate API based on which key is available
          // OpenRouter key -> OpenRouter API
          // Only Groq key -> Groq chat API (NOT OpenAI!)
          const titleApiUrl = storedOpenRouterKey
            ? 'https://openrouter.ai/api/v1/chat/completions'
            : 'https://api.groq.com/openai/v1/chat/completions'

          const titleHeaders: Record<string, string> = {
            'Authorization': `Bearer ${titleKey}`,
            'Content-Type': 'application/json'
          }
          if (storedOpenRouterKey) {
            titleHeaders['HTTP-Referer'] = 'https://screencast2.app'
          }

          const titleResponse = await tauriFetch(titleApiUrl, {
            method: 'POST',
            headers: titleHeaders,
            body: JSON.stringify({
              // OpenRouter: use Claude Haiku, Groq: use fast Llama model
              model: storedOpenRouterKey ? 'anthropic/claude-3.5-haiku' : 'llama-3.1-8b-instant',
              messages: [
                {
                  role: 'system',
                  content: 'Generate a short, descriptive title (3-6 words) for this video based on its transcript. Return ONLY the title, no quotes or explanation.'
                },
                {
                  role: 'user',
                  content: transcript.slice(0, 2000) // Limit context
                }
              ],
              max_tokens: 50 // Increased from 30 to prevent cutoff
            })
          })

          if (titleResponse.ok) {
            const titleData = await titleResponse.json()
            customName = titleData.choices[0].message.content.trim()
            addLog(`Generated title: ${customName}`)
          } else {
            const errorText = await titleResponse.text()
            addLog(`Title generation failed (${titleResponse.status}): ${errorText}`)
          }
        } catch (error) {
          addLog(`Title generation error: ${error}`)
        }
      }

      // Generate summary from transcript using AI
      let summary = ''
      const summaryKey = storedOpenRouterKey || storedApiKey
      if (summaryKey && transcript.length > 10) {
        addLog('Generating summary from transcript...')
        // Use appropriate API based on which key is available
        const summaryApiUrl = storedOpenRouterKey
          ? 'https://openrouter.ai/api/v1/chat/completions'
          : 'https://api.groq.com/openai/v1/chat/completions'

        const summaryHeaders: Record<string, string> = {
          'Authorization': `Bearer ${summaryKey}`,
          'Content-Type': 'application/json'
        }
        if (storedOpenRouterKey) {
          summaryHeaders['HTTP-Referer'] = 'https://screencast2.app'
        }

        const summaryResponse = await tauriFetch(summaryApiUrl, {
          method: 'POST',
          headers: summaryHeaders,
          body: JSON.stringify({
            // OpenRouter: use Claude Haiku, Groq: use fast Llama model
            model: storedOpenRouterKey ? 'anthropic/claude-3.5-haiku' : 'llama-3.1-8b-instant',
            messages: [
              {
                role: 'system',
                content: `Summarize this video transcript following these strict rules:
- Format as HTML (no markdown, no code blocks)
- Maximum 2 sentences per paragraph
- Maximum 20 words per sentence where possible
- Default to bullet points for multi-part content
- Bold key content (terms, actions, problems) not labels
- Cut filler words and redundancy
- Convert lists into bullet format
- No hashtags, asterisks, semicolons
- NEVER use these words: delve, embark, enlightening, esteemed, shed light, craft, imagine, realm, game-changer, unlock, discover, revolutionize, landscape, navigate, utilize, leverage, testament, robust, streamline, enhance, optimize, facilitate, empower, innovative, cutting-edge, state-of-the-art, paradigm, synergy, holistic, comprehensive, dynamic, proactive, strategic
- Keep it brief and scannable
- Preserve the human voice and context`
              },
              {
                role: 'user',
                content: transcript
              }
            ],
            max_tokens: 300
          })
        })

        if (summaryResponse.ok) {
          const summaryData = await summaryResponse.json()
          summary = summaryData.choices[0].message.content.trim()
          addLog(`Generated summary: ${summary.slice(0, 100)}...`)
        }
      }

      // Update video in localStorage
      let storedVideos = JSON.parse(localStorage.getItem('sc2-videos') || '[]')
      let updatedVideos = storedVideos.map((v: VideoInfo) =>
        v.id === videoInfo.id ? { ...v, transcript, transcriptSegments, summary, customName: customName || v.customName } : v
      )
      localStorage.setItem('sc2-videos', JSON.stringify(updatedVideos))
      setVideos(updatedVideos)

      // Auto-upload to Cloudflare if uploadSecret is set
      const storedUploadSecret = localStorage.getItem('sc2-upload-secret')
      if (storedUploadSecret) {
        addLog('Auto-uploading to Cloudflare...')
        const maxRetries = 3
        let uploadSuccess = false

        for (let attempt = 1; attempt <= maxRetries && !uploadSuccess; attempt++) {
          try {
            if (attempt > 1) {
              addLog(`Auto-upload retry ${attempt}/${maxRetries}...`)
              await new Promise(resolve => setTimeout(resolve, 1000 * attempt))
            }

            // Get the updated video info
            const updatedVideoInfo = updatedVideos.find((v: VideoInfo) => v.id === videoInfo.id)
            if (updatedVideoInfo) {
              // Re-read file for upload
              const fileResponse = await invoke<number[]>('read_file_bytes', { path: updatedVideoInfo.path })
              const fileUint8Array = new Uint8Array(fileResponse)
              const fileMimeType = updatedVideoInfo.filename.endsWith('.mp4') ? 'video/mp4' : 'video/webm'
              const fileBlob = new Blob([fileUint8Array], { type: fileMimeType })
              const fileSizeMB = fileBlob.size / 1024 / 1024

              // Check file size limit
              if (fileSizeMB > 100) {
                addLog(`File too large for upload: ${fileSizeMB.toFixed(1)}MB exceeds 100MB limit`)
                break // Don't retry size issues
              }

              // Prepare metadata (strip keyframes from topics)
              const safeTopics = updatedVideoInfo.topics?.map((t: TopicCluster) => {
                const { keyframes: _, ...restTopic } = t
                return restTopic
              })

              const metadata = JSON.stringify({
                filename: updatedVideoInfo.customName || updatedVideoInfo.filename,
                transcript: updatedVideoInfo.transcript,
                transcriptSegments: updatedVideoInfo.transcriptSegments,
                summary: updatedVideoInfo.summary,
                topics: safeTopics,
                date: updatedVideoInfo.date
              })

              // Create form data for R2 upload
              const uploadFormData = new FormData()
              uploadFormData.append('video', fileBlob, updatedVideoInfo.filename)
              uploadFormData.append('metadata', metadata)
              uploadFormData.append('id', updatedVideoInfo.id)

              const apiUrl = 'https://screencast2.com/api/upload'
              addLog(`Uploading ${fileSizeMB.toFixed(1)}MB to Cloudflare (attempt ${attempt})...`)
              const uploadResponse = await tauriFetch(apiUrl, {
                method: 'POST',
                headers: {
                  'Authorization': `Bearer ${storedUploadSecret}`
                },
                body: uploadFormData
              })

              if (uploadResponse.ok) {
                const uploadData = await uploadResponse.json()
                const cloudflareUrl = uploadData.url
                addLog(`Uploaded to Cloudflare: ${cloudflareUrl}`)
                uploadSuccess = true

                // Update video with Cloudflare URL
                storedVideos = JSON.parse(localStorage.getItem('sc2-videos') || '[]')
                updatedVideos = storedVideos.map((v: VideoInfo) =>
                  v.id === videoInfo.id ? { ...v, cloudflareUrl } : v
                )
                localStorage.setItem('sc2-videos', JSON.stringify(updatedVideos))
                setVideos(updatedVideos)

                // Copy link AND transcript to clipboard
                const clipboardContent = `${cloudflareUrl}\n\n${transcript}`
                await navigator.clipboard.writeText(clipboardContent)
                addLog('Share link and transcript copied to clipboard!')

                // Play confirmation sound (ascending chime)
                try {
                  const ctx = new AudioContext()
                  const gainNode = ctx.createGain()
                  gainNode.connect(ctx.destination)
                  gainNode.gain.value = 0.2

                  // Three ascending tones (C5, E5, G5)
                  const frequencies = [523.25, 659.25, 783.99]
                  frequencies.forEach((freq, i) => {
                    const osc = ctx.createOscillator()
                    osc.type = 'sine'
                    osc.frequency.value = freq
                    osc.connect(gainNode)
                    const startTime = ctx.currentTime + (i * 0.1)
                    osc.start(startTime)
                    osc.stop(startTime + 0.15)
                    if (i === frequencies.length - 1) {
                      osc.onended = () => ctx.close()
                    }
                  })
                } catch (e) {
                  console.error('Failed to play confirmation sound:', e)
                }
              } else {
                const errorText = await uploadResponse.text()
                addLog(`Cloudflare upload failed (attempt ${attempt}): ${uploadResponse.status} - ${errorText}`)

                // Don't retry auth errors
                if (uploadResponse.status === 401 || uploadResponse.status === 403) {
                  addLog('Authentication failed. Check Upload Secret in Settings.')
                  break
                }
              }
            }
          } catch (uploadError) {
            addLog(`Cloudflare upload error (attempt ${attempt}): ${uploadError}`)
          }
        }

        if (!uploadSuccess) {
          addLog('Auto-upload failed after all retries. You can retry manually from the video detail page.')
        }
      }

      addLog('Auto-processing complete')

    } catch (error) {
      addLog(`Auto-transcribe error: ${error}`)
    }
  }

  // Extract topics from transcript using AI
  const extractTopics = async (video: VideoInfo) => {
    if (!video.transcript || !video.transcriptSegments) {
      alert('Please transcribe the video first')
      return
    }

    // Update video to show extracting state
    const updatedVideos = videos.map(v =>
      v.id === video.id ? { ...v, extractingTopics: true } : v
    )
    setVideos(updatedVideos)
    if (selectedVideo?.id === video.id) {
      setSelectedVideo({ ...video, extractingTopics: true })
    }

    try {
      // Read API keys from persistent settings file
      let storedOpenRouterKey = ''
      let storedApiKey = ''

      try {
        const settingsJson = await invoke<string>('read_settings')
        const settings = JSON.parse(settingsJson)
        storedOpenRouterKey = settings.openRouterKey || ''
        storedApiKey = settings.apiKey || ''
      } catch (e) {
        storedOpenRouterKey = openRouterKey
        storedApiKey = apiKey
      }

      const topicKey = storedOpenRouterKey || storedApiKey
      if (!topicKey) {
        alert('Please set your OpenRouter or Groq API key in Settings first')
        setView('settings')
        return
      }

      addLog('Extracting topics from transcript...')

      // Use appropriate API based on which key is available
      const apiUrl = storedOpenRouterKey
        ? 'https://openrouter.ai/api/v1/chat/completions'
        : 'https://api.groq.com/openai/v1/chat/completions'

      const headers: Record<string, string> = {
        'Authorization': `Bearer ${topicKey}`,
        'Content-Type': 'application/json'
      }
      if (storedOpenRouterKey) {
        headers['HTTP-Referer'] = 'https://screencast2.app'
      }

      // Build transcript with timestamps
      const transcriptWithTimestamps = video.transcriptSegments
        .map(seg => `[${formatTimestamp(seg.start)}] ${seg.text}`)
        .join('\n')

      const response = await tauriFetch(apiUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          // OpenRouter: use Claude Haiku, Groq: use fast Llama model
          model: storedOpenRouterKey ? 'anthropic/claude-3.5-haiku' : 'llama-3.1-8b-instant',
          messages: [
            {
              role: 'system',
              content: `Analyze this video transcript and identify distinct topics or chapters. For each topic:
- Title: Short, descriptive (3-6 words)
- Description: One clear sentence explaining what happens in this section
- Start time: When the topic begins (in seconds)
- End time: When the topic ends (in seconds)

Return ONLY a valid JSON array with this structure:
[
  {
    "title": "Topic Title",
    "description": "What this section covers",
    "startTime": 0,
    "endTime": 90
  }
]

Keep topics meaningful - don't create too many small segments. Aim for 3-7 topics for most videos.`
            },
            {
              role: 'user',
              content: transcriptWithTimestamps
            }
          ],
          max_tokens: 1000,
          temperature: 0.3
        })
      })

      if (!response.ok) {
        throw new Error(`Topic extraction API error: ${response.status}`)
      }

      const data = await response.json()
      const content = data.choices[0].message.content.trim()

      // Parse JSON response
      let topics: TopicCluster[] = []
      try {
        // Remove markdown code blocks if present
        const jsonContent = content.replace(/```json\n?/g, '').replace(/```\n?/g, '')
        topics = JSON.parse(jsonContent)
      } catch (e) {
        throw new Error('Failed to parse topic extraction response')
      }

      // Cluster keyframes and transcript for each topic
      topics = topics.map(topic => {
        // Find keyframes in this topic's time range (if keyframes exist)
        const topicKeyframes = video.keyframes?.filter(
          kf => kf.timestamp >= topic.startTime && kf.timestamp <= topic.endTime
        )

        // Get transcript text for this topic
        const topicTranscript = video.transcriptSegments
          ?.filter(seg => seg.start >= topic.startTime && seg.start <= topic.endTime)
          .map(seg => seg.text)
          .join(' ')

        return {
          ...topic,
          keyframes: topicKeyframes,
          transcriptText: topicTranscript
        }
      })

      // Update video with topics (in memory only)
      const finalVideos = videos.map(v =>
        v.id === video.id ? { ...v, topics, extractingTopics: false } : v
      )
      setVideos(finalVideos)

      // Save to localStorage WITHOUT keyframes (to avoid quota exceeded error)
      const videosForStorage = finalVideos.map(v => {
        const { keyframes: _, extractingKeyframes: __, topics: topicsToSave, ...rest } = v
        // Save topics but strip keyframes from them
        const safeTopics = topicsToSave?.map((t: TopicCluster) => {
          const { keyframes: _k, ...restTopic } = t
          return restTopic
        })
        return { ...rest, topics: safeTopics }
      })
      localStorage.setItem('sc2-videos', JSON.stringify(videosForStorage))

      // Update selected video
      setSelectedVideo({ ...video, topics, extractingTopics: false })

      // Switch to keyframes tab to show topics
      setActiveTab('keyframes')

      addLog(`Extracted ${topics.length} topics from ${video.filename}`)

    } catch (error) {
      addLog(`Topic extraction error: ${error}`)

      // Reset extracting state
      const resetVideos = videos.map(v =>
        v.id === video.id ? { ...v, extractingTopics: false } : v
      )
      setVideos(resetVideos)
      if (selectedVideo?.id === video.id) {
        setSelectedVideo({ ...video, extractingTopics: false })
      }
    }
  }

  const transcribeVideo = async (video: VideoInfo) => {
    if (!apiKey) {
      alert('Please set your Groq Whisper API key in Settings first')
      setView('settings')
      return
    }

    // Update video to show transcribing state
    const updatedVideos = videos.map(v =>
      v.id === video.id ? { ...v, transcribing: true } : v
    )
    setVideos(updatedVideos)
    localStorage.setItem('sc2-videos', JSON.stringify(updatedVideos))

    try {
      let blob: Blob
      const mimeType = video.filename.endsWith('.mp4') ? 'video/mp4' : 'video/webm'

      // Determine which file to use - prefer tempPath if video is still compressing
      const filePath = video.compressing && video.tempPath ? video.tempPath : video.path

      // Try local file first, fall back to Cloudflare URL
      if (filePath) {
        try {
          addLog(`Reading video file: ${filePath}`)
          const response = await invoke<number[]>('read_file_bytes', { path: filePath })
          const uint8Array = new Uint8Array(response)
          blob = new Blob([uint8Array], { type: mimeType })
          addLog(`File read successful: ${(uint8Array.length / 1024 / 1024).toFixed(2)} MB`)
        } catch (fileError) {
          // Local file not found, try Cloudflare (use tauriFetch to bypass CORS)
          if (video.cloudflareUrl) {
            addLog('Local file not found, downloading from Cloudflare...')
            const cfResponse = await tauriFetch(video.cloudflareUrl)
            if (!cfResponse.ok) throw new Error(`Failed to download from Cloudflare: ${cfResponse.status}`)
            blob = await cfResponse.blob()
          } else {
            throw new Error('Video file not found locally and no Cloudflare URL available')
          }
        }
      } else if (video.cloudflareUrl) {
        // No local path, download from Cloudflare (use tauriFetch to bypass CORS)
        addLog('Downloading from Cloudflare for transcription...')
        const cfResponse = await tauriFetch(video.cloudflareUrl)
        if (!cfResponse.ok) throw new Error(`Failed to download from Cloudflare: ${cfResponse.status}`)
        blob = await cfResponse.blob()
      } else {
        throw new Error('No video source available (no local file or Cloudflare URL)')
      }

      // Create form data for Groq Whisper API
      const formData = new FormData()
      formData.append('file', blob, video.filename)
      formData.append('model', 'whisper-large-v3')
      formData.append('response_format', 'verbose_json')
      formData.append('timestamp_granularities[]', 'segment')

      // Call Groq Whisper API
      const transcriptResponse = await tauriFetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`
        },
        body: formData
      })

      if (!transcriptResponse.ok) {
        const errorBody = await transcriptResponse.text()
        addLog(`Transcription API error: ${transcriptResponse.status} - ${errorBody}`)
        throw new Error(`API error: ${transcriptResponse.status} - ${errorBody.slice(0, 200)}`)
      }

      const transcriptData = await transcriptResponse.json()
      const transcript = transcriptData.text
      const transcriptSegments: TranscriptSegment[] = transcriptData.segments?.map((seg: any) => ({
        start: seg.start,
        end: seg.end,
        text: seg.text
      })) || []

      // Generate summary if API keys available
      let summary = ''
      const summaryKey = openRouterKey || apiKey
      if (summaryKey && transcript.length > 10) {
        // Use appropriate API based on which key is available
        const summaryApiUrl = openRouterKey
          ? 'https://openrouter.ai/api/v1/chat/completions'
          : 'https://api.groq.com/openai/v1/chat/completions'

        const summaryHeaders: Record<string, string> = {
          'Authorization': `Bearer ${summaryKey}`,
          'Content-Type': 'application/json'
        }
        if (openRouterKey) {
          summaryHeaders['HTTP-Referer'] = 'https://screencast2.app'
        }

        const summaryResponse = await tauriFetch(summaryApiUrl, {
          method: 'POST',
          headers: summaryHeaders,
          body: JSON.stringify({
            // OpenRouter: use Claude Haiku, Groq: use fast Llama model
            model: openRouterKey ? 'anthropic/claude-3.5-haiku' : 'llama-3.1-8b-instant',
            messages: [
              {
                role: 'system',
                content: `Summarize this video transcript following these strict rules:
- Format as HTML (no markdown, no code blocks)
- Maximum 2 sentences per paragraph
- Maximum 20 words per sentence where possible
- Default to bullet points for multi-part content
- Bold key content (terms, actions, problems) not labels
- Cut filler words and redundancy
- Convert lists into bullet format
- No hashtags, asterisks, semicolons
- NEVER use these words: delve, embark, enlightening, esteemed, shed light, craft, imagine, realm, game-changer, unlock, discover, revolutionize, landscape, navigate, utilize, leverage, testament, robust, streamline, enhance, optimize, facilitate, empower, innovative, cutting-edge, state-of-the-art, paradigm, synergy, holistic, comprehensive, dynamic, proactive, strategic
- Keep it brief and scannable
- Preserve the human voice and context`
              },
              {
                role: 'user',
                content: transcript
              }
            ],
            max_tokens: 300
          })
        })

        if (summaryResponse.ok) {
          const summaryData = await summaryResponse.json()
          summary = summaryData.choices[0].message.content.trim()
        }
      }

      // Update video with transcript and summary
      const finalVideos = videos.map(v =>
        v.id === video.id ? { ...v, transcript, transcriptSegments, summary, transcribing: false } : v
      )
      setVideos(finalVideos)
      localStorage.setItem('sc2-videos', JSON.stringify(finalVideos))

      // Show the video detail with transcript and summary
      setSelectedVideo({ ...video, transcript, transcriptSegments, summary, transcribing: false })

    } catch (error) {
      console.error('Transcription failed:', error)
      const errorMsg = error instanceof Error ? error.message : 'Unknown error'
      alert(`Transcription failed: ${errorMsg}`)

      // Reset transcribing state
      const resetVideos = videos.map(v =>
        v.id === video.id ? { ...v, transcribing: false } : v
      )
      setVideos(resetVideos)
      localStorage.setItem('sc2-videos', JSON.stringify(resetVideos))
    }
  }

  const extractKeyframes = async (video: VideoInfo) => {
    // Update video to show extracting state
    const updatedVideos = videos.map(v =>
      v.id === video.id ? { ...v, extractingKeyframes: true } : v
    )
    setVideos(updatedVideos)
    // Don't save extractingKeyframes to localStorage (temporary state only)
    setSelectedVideo({ ...video, extractingKeyframes: true })

    try {
      // Load video file as blob to avoid CORS/tainted canvas issues
      const fileBytes = await invoke<number[]>('read_file_bytes', { path: video.path })
      const uint8Array = new Uint8Array(fileBytes)
      const mimeType = video.filename.endsWith('.mp4') ? 'video/mp4' : 'video/webm'
      const blob = new Blob([uint8Array], { type: mimeType })
      const blobUrl = URL.createObjectURL(blob)

      // Create a temporary video element for extraction
      const videoElement = document.createElement('video')
      videoElement.src = blobUrl
      videoElement.preload = 'auto'

      // Wait for video to load
      await new Promise((resolve, reject) => {
        videoElement.onloadedmetadata = resolve
        videoElement.onerror = reject
      })

      const keyframes: Keyframe[] = []
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d')

      if (!ctx) {
        throw new Error('Could not create canvas context')
      }

      // Extract frames every 5 seconds
      const interval = 5 // seconds
      const duration = video.duration
      const frameCount = Math.floor(duration / interval) + 1

      // Set canvas size to video dimensions
      canvas.width = videoElement.videoWidth
      canvas.height = videoElement.videoHeight

      for (let i = 0; i < frameCount; i++) {
        const timestamp = i * interval

        // Seek to timestamp
        videoElement.currentTime = timestamp

        // Wait for seek to complete
        await new Promise((resolve) => {
          videoElement.onseeked = resolve
        })

        // Draw current frame to canvas
        ctx.drawImage(videoElement, 0, 0, canvas.width, canvas.height)

        // Convert to base64 JPEG
        const imageData = canvas.toDataURL('image/jpeg', 0.7)

        // Extract relevant transcript text for this timestamp
        let transcriptText: string | undefined
        if (video.transcript) {
          // Simple approach: split transcript by sentences and take a snippet
          // In future, we can use timestamped transcript data from Groq API
          const words = video.transcript.split(/\s+/)
          const wordsPerSecond = words.length / duration
          const startWord = Math.floor(timestamp * wordsPerSecond)
          const endWord = Math.floor((timestamp + interval) * wordsPerSecond)
          const snippet = words.slice(startWord, endWord).join(' ')
          transcriptText = snippet.length > 150 ? snippet.substring(0, 147) + '...' : snippet
        }

        keyframes.push({
          timestamp,
          imageData,
          transcriptText
        })
      }

      // Clean up blob URL
      URL.revokeObjectURL(blobUrl)

      // Update video with keyframes (in memory only)
      const finalVideos = videos.map(v =>
        v.id === video.id ? { ...v, keyframes, extractingKeyframes: false } : v
      )
      setVideos(finalVideos)

      // Save to localStorage WITHOUT keyframes (to avoid quota exceeded error)
      // Keyframes are kept in React state but not persisted
      const videosForStorage = finalVideos.map(v => {
        const { keyframes: _, extractingKeyframes: __, ...rest } = v
        return rest
      })
      localStorage.setItem('sc2-videos', JSON.stringify(videosForStorage))

      // Persist keyframes to IndexedDB (survives app restarts)
      await saveKeyframesToDB(video.id, keyframes)

      // Update selected video
      setSelectedVideo({ ...video, keyframes, extractingKeyframes: false })

      // Switch to keyframes tab
      setActiveTab('keyframes')

      addLog(`Extracted ${keyframes.length} keyframes from ${video.filename}`)

    } catch (error) {
      console.error('Keyframe extraction failed:', error)
      alert(`Keyframe extraction failed: ${error}`)

      // Reset extracting state (in memory only)
      const resetVideos = videos.map(v =>
        v.id === video.id ? { ...v, extractingKeyframes: false } : v
      )
      setVideos(resetVideos)
      setSelectedVideo({ ...video, extractingKeyframes: false })
    }
  }

  // Video detail view (YouTube-style two-column layout)
  // Plyr configuration
  const plyrOptions = {
    controls: ['play-large', 'play', 'progress', 'current-time', 'mute', 'volume', 'settings', 'fullscreen'],
    settings: ['speed'],
    speed: { selected: 1, options: [0.5, 0.75, 1, 1.25, 1.5, 2] },
    keyboard: { focused: true, global: false }
  }

  // Keyboard shortcuts for video/screenshot detail view
  useEffect(() => {
    // Run when either video or screenshot is selected (for ESC to go back)
    if (!selectedVideo && !selectedScreenshot) return

    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore shortcuts when editing filename
      if (editingFilename || editingScreenshotFilename) return

      // Spacebar, Enter, or K: Play/Pause video (when not typing) - YouTube style
      if ((e.code === 'Space' || e.key === 'Enter' || e.key === 'k') && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
        const target = e.target as HTMLElement
        if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA' && target.tagName !== 'BUTTON') {
          e.preventDefault()
          if (plyrRef.current?.plyr) {
            if (plyrRef.current.plyr.paused) {
              plyrRef.current.plyr.play()
            } else {
              plyrRef.current.plyr.pause()
            }
          }
        }
      }

      // J: Rewind 10 seconds (YouTube style)
      if (e.key === 'j' && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
        const target = e.target as HTMLElement
        if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA') {
          e.preventDefault()
          if (plyrRef.current?.plyr) {
            plyrRef.current.plyr.currentTime = Math.max(0, plyrRef.current.plyr.currentTime - 10)
          }
        }
      }

      // L: Forward 10 seconds (YouTube style)
      if (e.key === 'l' && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
        const target = e.target as HTMLElement
        if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA') {
          e.preventDefault()
          if (plyrRef.current?.plyr) {
            plyrRef.current.plyr.currentTime = Math.min(plyrRef.current.plyr.duration, plyrRef.current.plyr.currentTime + 10)
          }
        }
      }

      // Left arrow: Rewind 5 seconds (YouTube style)
      if (e.key === 'ArrowLeft' && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
        const target = e.target as HTMLElement
        if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA') {
          e.preventDefault()
          if (plyrRef.current?.plyr) {
            plyrRef.current.plyr.currentTime = Math.max(0, plyrRef.current.plyr.currentTime - 5)
          }
        }
      }

      // Right arrow: Forward 5 seconds (YouTube style)
      if (e.key === 'ArrowRight' && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
        const target = e.target as HTMLElement
        if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA') {
          e.preventDefault()
          if (plyrRef.current?.plyr) {
            plyrRef.current.plyr.currentTime = Math.min(plyrRef.current.plyr.duration, plyrRef.current.plyr.currentTime + 5)
          }
        }
      }

      // Up arrow: Volume up 10% (YouTube style)
      if (e.key === 'ArrowUp' && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
        const target = e.target as HTMLElement
        if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA') {
          e.preventDefault()
          if (plyrRef.current?.plyr) {
            plyrRef.current.plyr.volume = Math.min(1, plyrRef.current.plyr.volume + 0.1)
          }
        }
      }

      // Down arrow: Volume down 10% (YouTube style)
      if (e.key === 'ArrowDown' && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
        const target = e.target as HTMLElement
        if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA') {
          e.preventDefault()
          if (plyrRef.current?.plyr) {
            plyrRef.current.plyr.volume = Math.max(0, plyrRef.current.plyr.volume - 0.1)
          }
        }
      }

      // M: Mute/unmute (YouTube style)
      if (e.key === 'm' && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
        const target = e.target as HTMLElement
        if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA') {
          e.preventDefault()
          if (plyrRef.current?.plyr) {
            plyrRef.current.plyr.muted = !plyrRef.current.plyr.muted
          }
        }
      }

      // F: Copy file to clipboard (replaces fullscreen - use player button for fullscreen)
      if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
        const target = e.target as HTMLElement
        if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA') {
          if (selectedVideo?.path) {
            e.preventDefault()
            invoke('copy_file_to_clipboard', { path: selectedVideo.path })
              .then(() => addLog('Video copied to clipboard'))
              .catch((err) => addLog(`Failed to copy: ${err}`))
          }
        }
      }

      // 0-9: Seek to percentage of video (YouTube style)
      if (/^[0-9]$/.test(e.key) && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
        const target = e.target as HTMLElement
        if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA') {
          e.preventDefault()
          if (plyrRef.current?.plyr && plyrRef.current.plyr.duration) {
            const percent = parseInt(e.key) / 10
            plyrRef.current.plyr.currentTime = plyrRef.current.plyr.duration * percent
          }
        }
      }

      // < (Shift+,): Decrease playback speed (YouTube style)
      if (e.key === '<' && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
        const target = e.target as HTMLElement
        if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA') {
          e.preventDefault()
          if (plyrRef.current?.plyr) {
            const speeds = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]
            const currentSpeed = plyrRef.current.plyr.speed
            const currentIndex = speeds.findIndex(s => s >= currentSpeed)
            if (currentIndex > 0) {
              plyrRef.current.plyr.speed = speeds[currentIndex - 1]
            }
          }
        }
      }

      // > (Shift+.): Increase playback speed (YouTube style)
      if (e.key === '>' && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
        const target = e.target as HTMLElement
        if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA') {
          e.preventDefault()
          if (plyrRef.current?.plyr) {
            const speeds = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]
            const currentSpeed = plyrRef.current.plyr.speed
            const currentIndex = speeds.findIndex(s => s >= currentSpeed)
            if (currentIndex < speeds.length - 1) {
              plyrRef.current.plyr.speed = speeds[currentIndex + 1]
            }
          }
        }
      }

      // Video-specific shortcuts (only when video is selected)
      if (selectedVideo) {
        // Ctrl+D: Download video file (only if local file exists)
        if (e.ctrlKey && e.key === 'd' && !e.shiftKey && !e.altKey && !e.metaKey && selectedVideo.path) {
          e.preventDefault()
          openVideo(selectedVideo)
        }

        // Ctrl+Shift+C: Copy transcript to clipboard
        if (e.ctrlKey && e.shiftKey && e.key === 'C' && !e.altKey && !e.metaKey) {
          e.preventDefault()
          if (selectedVideo.transcript) {
            navigator.clipboard.writeText(selectedVideo.transcript).then(() => {
              addLog('Transcript copied to clipboard!')
            }).catch(err => {
              addLog(`Failed to copy transcript: ${err}`)
              alert(`Failed to copy transcript: ${err}`)
            })
          }
        }

        // Ctrl+T: Download transcript as text file
        if (e.ctrlKey && e.key === 't' && !e.shiftKey && !e.altKey && !e.metaKey) {
          e.preventDefault()
          if (selectedVideo.transcript) {
            const blob = new Blob([selectedVideo.transcript], { type: 'text/plain;charset=utf-8' })
            const url = URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url
            a.download = `${selectedVideo.customName || selectedVideo.filename}.txt`
            document.body.appendChild(a)
            a.click()
            document.body.removeChild(a)
            URL.revokeObjectURL(url)
          }
        }

        // Tab: Cycle through Summary/Transcript/Keyframes tabs (when not typing)
        if (e.code === 'Tab' && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
          const target = e.target as HTMLElement
          if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA') {
            e.preventDefault()
            const tabs: Array<'summary' | 'transcript' | 'keyframes' | 'edit' | 'chat'> = ['summary', 'transcript', 'keyframes', 'edit', 'chat']
            const currentIndex = tabs.indexOf(activeTab)
            const nextIndex = (currentIndex + 1) % tabs.length
            setActiveTab(tabs[nextIndex])
          }
        }

        // Ctrl+Enter or Ctrl+S: Save/Trim video (when in edit tab)
        if ((e.ctrlKey || e.metaKey) && (e.key === 'Enter' || e.key === 's') && !e.shiftKey && !e.altKey) {
          if (activeTab === 'edit') {
            e.preventDefault()
            handleTrimVideo()
          }
        }

        // E: Open fullscreen video editor (only when local file exists)
        if ((e.key === 'e' || e.key === 'E') && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
          const target = e.target as HTMLElement
          if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA' && !target.isContentEditable) {
            if (selectedVideo.path) {
              e.preventDefault()
              setEditingVideo(selectedVideo)
            }
          }
        }
      }

      // Escape: Return to previous view
      if (e.key === 'Escape') {
        if (selectedScreenshot) {
          setSelectedScreenshot(null)
          setEditingScreenshotFilename(false)
        } else {
          setSelectedVideo(null)
          setEditingFilename(false)
        }
      }

      // Ctrl+C: Copy file to clipboard (when not in input field)
      if (e.key === 'c' && e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
        const target = e.target as HTMLElement
        if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA') {
          if (selectedScreenshot?.path) {
            e.preventDefault()
            invoke('copy_file_to_clipboard', { path: selectedScreenshot.path })
              .then(() => addLog('Screenshot copied to clipboard'))
              .catch((err) => addLog(`Failed to copy: ${err}`))
          } else if (selectedVideo?.path) {
            e.preventDefault()
            invoke('copy_file_to_clipboard', { path: selectedVideo.path })
              .then(() => addLog('Video copied to clipboard'))
              .catch((err) => addLog(`Failed to copy: ${err}`))
          }
        }
      }

      // F: Copy file to clipboard (screenshots only - videos handled above in if(selectedVideo) block)
      if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
        const target = e.target as HTMLElement
        if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA') {
          if (selectedScreenshot?.path) {
            e.preventDefault()
            invoke('copy_file_to_clipboard', { path: selectedScreenshot.path })
              .then(() => addLog('Screenshot copied to clipboard'))
              .catch((err) => addLog(`Failed to copy: ${err}`))
          }
        }
      }

      // E: Open screenshot editor (when screenshot is selected and local file exists)
      if ((e.key === 'e' || e.key === 'E') && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
        const target = e.target as HTMLElement
        if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA' && !target.isContentEditable) {
          if (selectedScreenshot?.path) {
            e.preventDefault()
            // Focus window BEFORE setting state to ensure editor opens in foreground
            const win = getCurrentWindow()
            win.setFocus().catch(() => {})
            win.maximize().catch(() => {})
            setEditingScreenshot(selectedScreenshot)
          }
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [selectedVideo, editingFilename, activeTab, selectedScreenshot, editingScreenshotFilename, setEditingScreenshot])

  // Settings view Escape key handler
  useEffect(() => {
    if (view !== 'settings') return

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setView('main')
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [view])

  // Screenshots view Escape key handler (must be at top level, not inside conditional)
  useEffect(() => {
    if (view !== 'screenshots') return

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setView('main')
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [view])

  // Image editor: focus window when opened + Escape handler
  useEffect(() => {
    if (!editingScreenshot) return

    // Bring window to foreground and maximize when editor opens
    // This ensures the editor is visible even if window lost focus during async render
    const win = getCurrentWindow()
    win.setFocus().catch(() => {})
    win.maximize().catch(() => {})

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setEditingScreenshot(null)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [editingScreenshot])

  // Main view Alt+1/Alt+2 tab switching
  useEffect(() => {
    if (view !== 'main') return

    const handleKeyDown = (e: KeyboardEvent) => {
      // Alt+1: Switch to Screencasts tab
      if (e.altKey && e.key === '1' && !e.ctrlKey && !e.shiftKey && !e.metaKey) {
        e.preventDefault()
        setMainTab('videos')
      }
      // Alt+2: Switch to Screenshots tab
      if (e.altKey && e.key === '2' && !e.ctrlKey && !e.shiftKey && !e.metaKey) {
        e.preventDefault()
        setMainTab('screenshots')
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [view])

  // Shift+/ (?) to open keyboard shortcuts help - works from anywhere except text inputs
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore if focus is in an input or textarea
      const target = e.target as HTMLElement
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) return

      // Shift+/ is the ? key
      if (e.shiftKey && e.key === '?' && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault()
        setView('settings')
        setSettingsTab('shortcuts')
        // Focus content after navigation - delay to let React render
        setTimeout(() => {
          if (settingsContentRef.current) {
            const firstInteractive = settingsContentRef.current.querySelector<HTMLElement>('select, input, button:not([style*="Back"])')
            if (firstInteractive) firstInteractive.focus()
          }
        }, 50)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  // Ctrl+, to open settings - works from anywhere except text inputs
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) return

      if (e.ctrlKey && e.key === ',' && !e.shiftKey && !e.altKey && !e.metaKey) {
        e.preventDefault()
        setView('settings')
        // Focus first interactive element in settings content
        setTimeout(() => {
          if (settingsContentRef.current) {
            const firstInteractive = settingsContentRef.current.querySelector<HTMLElement>('select, input, button:not([style*="Back"])')
            if (firstInteractive) firstInteractive.focus()
          }
        }, 50)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  // Settings view j/k keyboard navigation for tabs with content focus
  const SETTINGS_TABS: SettingsTab[] = ['general', 'encoding', 'shortcuts', 'whatsnew', 'debug']

  // Focus first interactive element in settings content after tab change
  const focusSettingsContent = useCallback(() => {
    setTimeout(() => {
      if (settingsContentRef.current) {
        const firstInteractive = settingsContentRef.current.querySelector<HTMLElement>(
          'select, input, button:not([style*="Back"])'
        )
        if (firstInteractive) {
          firstInteractive.focus()
        }
      }
    }, 50) // Small delay to let React re-render the new tab content
  }, [])

  useEffect(() => {
    if (view !== 'settings') return

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return

      const currentIndex = SETTINGS_TABS.indexOf(settingsTab)

      // j: Move to next tab
      if (e.key === 'j' && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
        e.preventDefault()
        const nextIndex = (currentIndex + 1) % SETTINGS_TABS.length
        setSettingsTab(SETTINGS_TABS[nextIndex])
        focusSettingsContent()
      }
      // k: Move to previous tab
      if (e.key === 'k' && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
        e.preventDefault()
        const prevIndex = (currentIndex - 1 + SETTINGS_TABS.length) % SETTINGS_TABS.length
        setSettingsTab(SETTINGS_TABS[prevIndex])
        focusSettingsContent()
      }
      // Tab/Shift+Tab: Cycle through content elements
      if (e.key === 'Tab' && settingsContentRef.current) {
        const interactiveElements = Array.from(
          settingsContentRef.current.querySelectorAll<HTMLElement>('select, input, button')
        )
        if (interactiveElements.length === 0) return

        const currentFocusIndex = interactiveElements.findIndex(el => el === document.activeElement)

        if (e.shiftKey) {
          // Shift+Tab: Move to previous element
          if (currentFocusIndex <= 0) {
            e.preventDefault()
            interactiveElements[interactiveElements.length - 1].focus()
          }
        } else {
          // Tab: Move to next element
          if (currentFocusIndex === interactiveElements.length - 1) {
            e.preventDefault()
            interactiveElements[0].focus()
          }
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [view, settingsTab, focusSettingsContent])

  // Main view j/k/Enter/gg/G keyboard navigation for items
  useEffect(() => {
    if (view !== 'main') return
    if (selectedVideo || editingScreenshot) return // Don't navigate when detail view is open

    // Get flat array of items based on current tab
    // For screenshots, respect the 30-item limit unless expanded
    const SCREENSHOT_LIMIT = 30
    const items = mainTab === 'videos'
      ? videos
      : (screenshotsExpanded ? screenshots : screenshots.slice(0, SCREENSHOT_LIMIT))
    const totalItems = items.length

    let pendingG = false // Track if 'g' was pressed for 'gg' combo

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      // Ignore when typing in input/textarea
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return

      // j: Move to next item
      if (e.key === 'j' && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
        e.preventDefault()
        pendingG = false
        if (totalItems === 0) return
        const currentFocusedId = focusedIdRef.current
        const currentIndex = currentFocusedId ? items.findIndex(item => item.id === currentFocusedId) : -1
        const nextIndex = currentIndex < 0 || currentIndex >= totalItems - 1 ? 0 : currentIndex + 1
        setFocusedId(items[nextIndex].id)
        return
      }

      // k: Move to previous item
      if (e.key === 'k' && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
        e.preventDefault()
        pendingG = false
        if (totalItems === 0) return
        const currentFocusedId = focusedIdRef.current
        const currentIndex = currentFocusedId ? items.findIndex(item => item.id === currentFocusedId) : -1
        const prevIndex = currentIndex <= 0 ? totalItems - 1 : currentIndex - 1
        setFocusedId(items[prevIndex].id)
        return
      }

      // G (Shift+g): Jump to last item
      if (e.key === 'G' && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault()
        pendingG = false
        if (totalItems === 0) return
        setFocusedId(items[totalItems - 1].id)
        return
      }

      // gg: Jump to first item (two 'g' presses)
      if (e.key === 'g' && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
        e.preventDefault()
        if (pendingG) {
          // Second 'g' - jump to top
          pendingG = false
          if (totalItems === 0) return
          setFocusedId(items[0].id)
        } else {
          // First 'g' - wait for second
          pendingG = true
          // Reset pendingG after 500ms if no second 'g'
          setTimeout(() => { pendingG = false }, 500)
        }
        return
      }

      // Any other key resets pendingG
      pendingG = false

      // Enter: Open focused item (detail view)
      if (e.key === 'Enter' && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
        const currentFocusedId = focusedIdRef.current
        if (!currentFocusedId) return
        const focusedItem = items.find(item => item.id === currentFocusedId)
        if (!focusedItem) return
        e.preventDefault()
        if (mainTab === 'videos') {
          setSelectedVideo(focusedItem as VideoInfo)
        } else {
          // For screenshots, open detail view (consistent with video behavior)
          setSelectedScreenshot(focusedItem as ScreenshotInfo)
        }
      }

      // F: Copy focused item file to clipboard
      if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
        const currentFocusedId = focusedIdRef.current
        if (!currentFocusedId) return
        const focusedItem = items.find(item => item.id === currentFocusedId)
        if (!focusedItem || !focusedItem.path) return
        e.preventDefault()
        invoke('copy_file_to_clipboard', { path: focusedItem.path })
          .then(() => addLog(`${mainTab === 'videos' ? 'Video' : 'Screenshot'} copied to clipboard`))
          .catch((err) => addLog(`Failed to copy: ${err}`))
      }

      // Ctrl+Tab / Ctrl+Shift+Tab / Shift+Tab: Switch between Screencasts and Screenshots tabs
      if (e.key === 'Tab' && (e.ctrlKey || e.shiftKey) && !e.altKey && !e.metaKey) {
        e.preventDefault()
        setMainTab(mainTab === 'videos' ? 'screenshots' : 'videos')
        setFocusedId(null) // Reset focused item when switching tabs
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [view, mainTab, videos, screenshots, screenshotsExpanded, selectedVideo, editingScreenshot])

  // Keep focusedIdRef in sync with focusedId state
  useEffect(() => {
    focusedIdRef.current = focusedId
  }, [focusedId])

  // Keep saveLocationRef in sync with saveLocation state
  useEffect(() => {
    saveLocationRef.current = saveLocation
  }, [saveLocation])

  // Keep uploadSecretRef in sync with uploadSecret state
  useEffect(() => {
    uploadSecretRef.current = uploadSecret
  }, [uploadSecret])

  // Reset focusedId when switching tabs
  useEffect(() => {
    setFocusedId(null)
  }, [mainTab])

  // Scroll focused item into view
  useEffect(() => {
    if (!focusedId || view !== 'main') return
    // Find the element by data attribute
    const element = document.querySelector(`[data-item-id="${focusedId}"]`)
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [focusedId, view])

  if (selectedVideo) {
    return (
      <>
      <div key={videoDetailKey} style={styles.videoDetailLayout}>
        {/* Left column: Video player */}
        <div style={styles.videoColumn}>
          <button
            style={{...styles.backButton, marginBottom: 16}}
            onClick={() => { setSelectedVideo(null); setEditingFilename(false) }}
            title="Back to Videos (Escape)"
          >
            ← Back
          </button>

          <div style={styles.videoPlayerContainer}>
            {(selectedVideo.tempPath || selectedVideo.path) ? (
              <Plyr
                ref={plyrRef}
                source={{
                  type: 'video',
                  sources: [
                    {
                      src: convertFileSrc(selectedVideo.tempPath || selectedVideo.path),
                      type: 'video/webm'
                    }
                  ]
                }}
                options={plyrOptions}
              />
            ) : selectedVideo.cloudflareUrl ? (
              <Plyr
                ref={plyrRef}
                source={{
                  type: 'video',
                  sources: [
                    {
                      src: selectedVideo.cloudflareUrl.replace('screencast2.com/', 'screencast2.com/video/'),
                      type: 'video/webm'
                    }
                  ]
                }}
                options={plyrOptions}
              />
            ) : (
              <div style={{display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: '#666'}}>
                Video file not available
              </div>
            )}
          </div>

          {/* Title below video */}
          <div style={{marginTop: 16}}>
            {editingFilename ? (
              <input
                type="text"
                style={styles.filenameInput}
                value={tempFilename}
                onChange={(e) => setTempFilename(e.target.value)}
                onBlur={() => {
                  if (tempFilename.trim()) {
                    renameVideo(selectedVideo, tempFilename.trim())
                  }
                  setEditingFilename(false)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    if (tempFilename.trim()) {
                      renameVideo(selectedVideo, tempFilename.trim())
                    }
                    setEditingFilename(false)
                  } else if (e.key === 'Escape') {
                    setEditingFilename(false)
                  }
                }}
                autoFocus
              />
            ) : (
              <h1
                style={{...styles.videoDetailTitle, cursor: 'pointer'}}
                onClick={() => {
                  setTempFilename(selectedVideo.customName || selectedVideo.filename)
                  setEditingFilename(true)
                }}
                title="Click to rename"
              >
                {selectedVideo.customName || selectedVideo.filename}
              </h1>
            )}
          </div>

          <div style={styles.videoDetailMeta}>
            {formatDate(selectedVideo.date)} • {formatSize(selectedVideo.size)} • {formatDuration(selectedVideo.duration)}
            {selectedVideo.codec && ` • ${selectedVideo.codec.toUpperCase()}`}
            {selectedVideo.bitrate && ` @ ${Math.round(parseInt(selectedVideo.bitrate) / 1000)}kbps`}
          </div>

          {/* Cloudflare URL */}
          {selectedVideo.cloudflareUrl && (
            <div style={styles.cloudflareUrlBox}>
              <span style={styles.cloudflareLabel}>Shared URL:</span>
              <a
                href={selectedVideo.cloudflareUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={styles.cloudflareLink}
              >
                {selectedVideo.cloudflareUrl}
              </a>
              <button
                style={styles.copyUrlButton}
                onClick={() => copyToClipboard(selectedVideo.cloudflareUrl!)}
              >
                Copy
              </button>
            </div>
          )}
        </div>

        {/* Right column: Tabs and actions */}
        <div style={styles.sidebarColumn}>
          {/* Tabs */}
          <div style={styles.sidebarTabs}>
            <button
              style={{...styles.sidebarTab, ...(activeTab === 'summary' ? styles.sidebarTabActive : {})}}
              onClick={() => setActiveTab('summary')}
              title="Summary (Tab to cycle)"
            >
              Summary
            </button>
            <button
              style={{...styles.sidebarTab, ...(activeTab === 'transcript' ? styles.sidebarTabActive : {})}}
              onClick={() => setActiveTab('transcript')}
              title="Transcript (Tab to cycle)"
            >
              Transcript
            </button>
            <button
              style={{...styles.sidebarTab, ...(activeTab === 'keyframes' ? styles.sidebarTabActive : {})}}
              onClick={() => setActiveTab('keyframes')}
              title="Keyframes (Tab to cycle)"
            >
              Keyframes
            </button>
            <button
              style={{...styles.sidebarTab, ...(activeTab === 'edit' ? styles.sidebarTabActive : {})}}
              onClick={() => {
                setActiveTab('edit')
                // Reset trim points when switching to edit tab
                setTrimStart(0)
                setTrimEnd(selectedVideo?.duration ?? null)
              }}
              title="Edit/Trim Video"
            >
              Edit
            </button>
            <button
              style={{...styles.sidebarTab, ...(activeTab === 'chat' ? styles.sidebarTabActive : {})}}
              onClick={() => setActiveTab('chat')}
              title="Chat about video content"
            >
              Chat
            </button>
          </div>

          {/* Tab content */}
          <div style={styles.sidebarContent}>
            {activeTab === 'summary' && (
              <div>
                {selectedVideo.summary ? (
                  <div>
                    <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12}}>
                      <h3 style={{fontSize: 14, fontWeight: 600, color: '#fff', margin: 0}}>Summary</h3>
                      <button
                        style={styles.copyButton}
                        onClick={() => copyToClipboard(selectedVideo.summary!)}
                      >
                        Copy
                      </button>
                    </div>
                    <div style={{...styles.transcriptContent, marginBottom: 20}} dangerouslySetInnerHTML={{ __html: selectedVideo.summary }} />
                  </div>
                ) : (
                  <div style={styles.emptyState}>
                    <div style={styles.emptyText}>No summary yet</div>
                    <div style={styles.emptyHint}>Summaries are auto-generated after transcription</div>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'transcript' && (
              <div>
                {selectedVideo.transcript ? (
                  <div>
                    <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12}}>
                      <h3 style={{fontSize: 14, fontWeight: 600, color: '#fff', margin: 0}}>Transcript</h3>
                      <div style={{display: 'flex', gap: 8}}>
                        {selectedTranscriptIndices.size > 0 && (
                          <button
                            style={{
                              padding: '6px 12px',
                              fontSize: 12,
                              backgroundColor: '#666',
                              border: 'none',
                              borderRadius: 6,
                              color: '#fff',
                              cursor: 'pointer'
                            }}
                            onClick={() => setSelectedTranscriptIndices(new Set())}
                          >
                            Clear Selection
                          </button>
                        )}
                        <button
                          style={styles.copyButton}
                          onClick={() => copyToClipboard(selectedVideo.transcript!)}
                        >
                          Copy
                        </button>
                      </div>
                    </div>

                    {/* Selection info and remove button */}
                    {selectedTranscriptIndices.size > 0 && selectedVideo.transcriptSegments && selectedVideo.path && (
                      <div style={{
                        padding: 12,
                        marginBottom: 12,
                        backgroundColor: 'rgba(220, 38, 38, 0.1)',
                        border: '1px solid rgba(220, 38, 38, 0.3)',
                        borderRadius: 6
                      }}>
                        <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
                          <div style={{fontSize: 12, color: '#f87171'}}>
                            {selectedTranscriptIndices.size} segment{selectedTranscriptIndices.size !== 1 ? 's' : ''} selected
                            <span style={{color: '#888', marginLeft: 8}}>
                              ({formatTimestamp(
                                Array.from(selectedTranscriptIndices).reduce((sum, idx) => {
                                  const seg = selectedVideo.transcriptSegments![idx]
                                  return sum + (seg ? seg.end - seg.start : 0)
                                }, 0)
                              )} total)
                            </span>
                          </div>
                          <button
                            style={{
                              padding: '8px 16px',
                              fontSize: 12,
                              fontWeight: 600,
                              backgroundColor: processingTranscriptCuts ? '#333' : '#dc2626',
                              border: 'none',
                              borderRadius: 6,
                              color: '#fff',
                              cursor: processingTranscriptCuts ? 'not-allowed' : 'pointer',
                              opacity: processingTranscriptCuts ? 0.7 : 1
                            }}
                            disabled={processingTranscriptCuts}
                            onClick={async () => {
                              if (!selectedVideo.transcriptSegments || !selectedVideo.path) return
                              setProcessingTranscriptCuts(true)
                              try {
                                // Convert selected indices to cuts
                                const cuts = Array.from(selectedTranscriptIndices)
                                  .sort((a, b) => a - b)
                                  .map(idx => selectedVideo.transcriptSegments![idx])
                                  .filter(Boolean)
                                  .map(seg => ({ start: seg.start, end: seg.end }))

                                if (cuts.length === 0) {
                                  alert('No valid segments selected')
                                  return
                                }

                                addLog(`Removing ${cuts.length} transcript segment(s)...`)
                                const cutsJson = JSON.stringify(cuts)
                                const outputPath = await invoke<string>('multi_cut_video', {
                                  inputPath: selectedVideo.path,
                                  cutsJson
                                })

                                // Get file info for the new video
                                const fileSize = await invoke<number>('get_file_size', { path: outputPath })
                                const duration = await invoke<number>('get_video_duration', { path: outputPath })

                                // Create new video entry
                                const filename = outputPath.split(/[\\/]/).pop() || 'edited.mp4'
                                const newVideo: VideoInfo = {
                                  id: generateShortId(),
                                  filename,
                                  path: outputPath,
                                  date: new Date().toISOString(),
                                  duration,
                                  size: fileSize
                                }

                                // Add to video list
                                setVideos(prev => [newVideo, ...prev])
                                addLog(`Transcript edit complete: ${filename} (${cuts.length} segments removed)`)

                                // Clear selection and switch to new video
                                setSelectedTranscriptIndices(new Set())
                                setSelectedVideo(newVideo)
                                setActiveTab('summary')
                              } catch (e) {
                                console.error('Transcript cut failed:', e)
                                addLog(`Transcript cut failed: ${e}`)
                                alert(`Failed to remove segments: ${e}`)
                              } finally {
                                setProcessingTranscriptCuts(false)
                              }
                            }}
                          >
                            {processingTranscriptCuts ? 'Processing...' : 'Remove Selected Segments'}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Hint about selection */}
                    {selectedVideo.transcriptSegments && selectedVideo.transcriptSegments.length > 0 && selectedVideo.path && (
                      <div style={{
                        fontSize: 11,
                        color: '#666',
                        marginBottom: 12,
                        padding: '8px 12px',
                        backgroundColor: '#0a0a0a',
                        borderRadius: 6,
                        border: '1px solid #222'
                      }}>
                        Click on text to select segments for removal. Selected segments will be cut from the video.
                      </div>
                    )}

                    {selectedVideo.transcriptSegments && selectedVideo.transcriptSegments.length > 0 ? (
                      <div style={styles.transcriptContent}>
                        {selectedVideo.transcriptSegments.map((segment, index) => {
                          const isSelected = selectedTranscriptIndices.has(index)
                          return (
                            <div
                              key={index}
                              style={{
                                marginBottom: 12,
                                display: 'flex',
                                gap: 8,
                                padding: '6px 8px',
                                borderRadius: 4,
                                backgroundColor: isSelected ? 'rgba(220, 38, 38, 0.15)' : 'transparent',
                                border: isSelected ? '1px solid rgba(220, 38, 38, 0.3)' : '1px solid transparent',
                                transition: 'background-color 0.15s, border-color 0.15s'
                              }}
                            >
                              <button
                                onClick={() => {
                                  if (plyrRef.current?.plyr) {
                                    plyrRef.current.plyr.currentTime = segment.start
                                    plyrRef.current.plyr.play()
                                  }
                                }}
                                style={{
                                  backgroundColor: 'transparent',
                                  border: 'none',
                                  color: isSelected ? '#f87171' : '#1e90ff',
                                  fontSize: 12,
                                  fontFamily: 'monospace',
                                  cursor: 'pointer',
                                  padding: 0,
                                  minWidth: 55,
                                  textAlign: 'left',
                                  flexShrink: 0,
                                }}
                                title="Click to jump to this time"
                              >
                                {formatTimestamp(segment.start)}
                              </button>
                              <span
                                onClick={() => {
                                  if (!selectedVideo.path) return // Only allow selection if local file exists
                                  setSelectedTranscriptIndices(prev => {
                                    const newSet = new Set(prev)
                                    if (newSet.has(index)) {
                                      newSet.delete(index)
                                    } else {
                                      newSet.add(index)
                                    }
                                    return newSet
                                  })
                                }}
                                style={{
                                  color: isSelected ? '#f87171' : '#ccc',
                                  fontSize: 13,
                                  lineHeight: 1.6,
                                  textDecoration: isSelected ? 'line-through' : 'none',
                                  cursor: selectedVideo.path ? 'pointer' : 'default',
                                  userSelect: 'none'
                                }}
                                title={selectedVideo.path ? 'Click to toggle selection for removal' : 'Local file required for editing'}
                              >
                                {segment.text}
                              </span>
                            </div>
                          )
                        })}
                      </div>
                    ) : (
                      <div style={styles.transcriptContent}>{selectedVideo.transcript}</div>
                    )}
                  </div>
                ) : selectedVideo.transcribing ? (
                  <div style={styles.emptyState}>
                    <div style={styles.emptyText}>Transcribing...</div>
                  </div>
                ) : (
                  <div style={styles.emptyState}>
                    <div style={styles.emptyText}>No transcript yet</div>
                    <div style={styles.emptyHint}>Click "Transcribe" below to generate</div>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'keyframes' && (
              <div>
                {/* Show topics if they exist */}
                {selectedVideo.topics && selectedVideo.topics.length > 0 ? (
                  <div>
                    <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12}}>
                      <h3 style={{fontSize: 14, fontWeight: 600, color: '#fff', margin: 0}}>
                        Topics ({selectedVideo.topics.length})
                      </h3>
                    </div>
                    <div style={{display: 'flex', flexDirection: 'column', gap: 24}}>
                      {selectedVideo.topics.map((topic, topicIndex) => (
                        <div key={topicIndex} style={{
                          borderRadius: 8,
                          border: '1px solid #333',
                          overflow: 'hidden',
                          backgroundColor: '#0a0a0a'
                        }}>
                          {/* Topic header */}
                          <div
                            style={{
                              padding: 12,
                              backgroundColor: '#111',
                              borderBottom: '1px solid #222',
                              cursor: 'pointer'
                            }}
                            onClick={() => {
                              if (plyrRef.current?.plyr) {
                                plyrRef.current.plyr.currentTime = topic.startTime
                                plyrRef.current.plyr.play()
                              }
                            }}
                          >
                            <div style={{fontSize: 13, fontWeight: 600, color: '#1e90ff', marginBottom: 4}}>
                              {formatTimestamp(topic.startTime)} - {formatTimestamp(topic.endTime)}
                            </div>
                            <div style={{fontSize: 14, fontWeight: 600, color: '#fff', marginBottom: 4}}>
                              {topic.title}
                            </div>
                            <div style={{fontSize: 12, color: '#aaa', lineHeight: 1.4}}>
                              {topic.description}
                            </div>
                          </div>

                          {/* Keyframes for this topic */}
                          {topic.keyframes && topic.keyframes.length > 0 && (
                            <div style={{
                              display: 'grid',
                              gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))',
                              gap: 8,
                              padding: 12
                            }}>
                              {topic.keyframes.map((keyframe, kfIndex) => (
                                <div
                                  key={kfIndex}
                                  onClick={() => {
                                    if (plyrRef.current?.plyr) {
                                      plyrRef.current.plyr.currentTime = keyframe.timestamp
                                      plyrRef.current.plyr.play()
                                    }
                                  }}
                                  style={{
                                    cursor: 'pointer',
                                    borderRadius: 4,
                                    overflow: 'hidden',
                                    border: '1px solid #222',
                                    transition: 'border-color 0.2s',
                                  }}
                                  onMouseEnter={(e) => (e.currentTarget.style.borderColor = '#555')}
                                  onMouseLeave={(e) => (e.currentTarget.style.borderColor = '#222')}
                                >
                                  <img
                                    src={keyframe.imageData}
                                    alt={`${formatTimestamp(keyframe.timestamp)}`}
                                    style={{
                                      width: '100%',
                                      display: 'block',
                                      backgroundColor: '#000',
                                      aspectRatio: '16/9'
                                    }}
                                  />
                                  <div style={{padding: 6, backgroundColor: '#0d0d0d'}}>
                                    <div style={{fontSize: 10, fontWeight: 600, color: '#1e90ff'}}>
                                      {formatTimestamp(keyframe.timestamp)}
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Transcript for this topic */}
                          {topic.transcriptText && (
                            <div style={{
                              padding: 12,
                              borderTop: '1px solid #222',
                              fontSize: 12,
                              color: '#aaa',
                              lineHeight: 1.6
                            }}>
                              {topic.transcriptText}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : selectedVideo.extractingTopics ? (
                  <div style={styles.emptyState}>
                    <div style={styles.emptyText}>Extracting topics...</div>
                  </div>
                ) : selectedVideo.keyframes && selectedVideo.keyframes.length > 0 ? (
                  /* Fallback to flat keyframes view if no topics */
                  <div>
                    <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12}}>
                      <h3 style={{fontSize: 14, fontWeight: 600, color: '#fff', margin: 0}}>
                        Keyframes ({selectedVideo.keyframes.length})
                      </h3>
                    </div>
                    <div style={{display: 'flex', flexDirection: 'column', gap: 16}}>
                      {selectedVideo.keyframes.map((keyframe, index) => (
                        <div
                          key={index}
                          onClick={() => {
                            if (plyrRef.current?.plyr) {
                              plyrRef.current.plyr.currentTime = keyframe.timestamp
                              plyrRef.current.plyr.play()
                            }
                          }}
                          style={{
                            cursor: 'pointer',
                            borderRadius: 8,
                            overflow: 'hidden',
                            border: '1px solid #333',
                            transition: 'border-color 0.2s',
                          }}
                          onMouseEnter={(e) => (e.currentTarget.style.borderColor = '#555')}
                          onMouseLeave={(e) => (e.currentTarget.style.borderColor = '#333')}
                        >
                          <img
                            src={keyframe.imageData}
                            alt={`Keyframe at ${formatTimestamp(keyframe.timestamp)}`}
                            style={{
                              width: '100%',
                              display: 'block',
                              backgroundColor: '#000',
                            }}
                          />
                          <div style={{padding: 12, backgroundColor: '#111'}}>
                            <div style={{fontSize: 12, fontWeight: 600, color: '#1e90ff', marginBottom: 4}}>
                              {formatTimestamp(keyframe.timestamp)}
                            </div>
                            {keyframe.transcriptText && (
                              <div style={{fontSize: 12, color: '#aaa', lineHeight: 1.4}}>
                                {keyframe.transcriptText}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : selectedVideo.extractingKeyframes ? (
                  <div style={styles.emptyState}>
                    <div style={styles.emptyText}>Extracting keyframes...</div>
                  </div>
                ) : (
                  <div style={styles.emptyState}>
                    <div style={styles.emptyText}>No keyframes yet</div>
                    <div style={styles.emptyHint}>Extract keyframes first, then generate topics</div>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'edit' && (
              <div>
                <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16}}>
                  <h3 style={{fontSize: 14, fontWeight: 600, color: '#fff', margin: 0}}>Edit Video</h3>
                  {selectedVideo.path && (
                    <button
                      onClick={() => setEditingVideo(selectedVideo)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '6px 12px',
                        background: '#0070f3',
                        border: 'none',
                        borderRadius: 6,
                        color: '#fff',
                        cursor: 'pointer',
                        fontSize: 12,
                        fontWeight: 500
                      }}
                      title="Open fullscreen editor with multi-cut support (E)"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
                      </svg>
                      Fullscreen Editor
                    </button>
                  )}
                </div>

                {selectedVideo.path ? (
                  <div>
                    {/* Timeline bar */}
                    <div style={{marginBottom: 20}}>
                      <div
                        style={{
                          position: 'relative',
                          height: 32,
                          backgroundColor: '#1a1a1a',
                          borderRadius: 6,
                          cursor: 'pointer',
                          border: '1px solid #333',
                          overflow: 'hidden'
                        }}
                        onClick={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect()
                          const x = e.clientX - rect.left
                          const percent = x / rect.width
                          const time = percent * (selectedVideo.duration || 0)
                          if (plyrRef.current?.plyr) {
                            plyrRef.current.plyr.currentTime = time
                          }
                        }}
                      >
                        {/* Full track */}
                        <div style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          right: 0,
                          bottom: 0,
                          backgroundColor: '#222'
                        }} />

                        {/* Selected region */}
                        <div style={{
                          position: 'absolute',
                          top: 0,
                          bottom: 0,
                          left: `${(trimStart / (selectedVideo.duration || 1)) * 100}%`,
                          width: `${(((trimEnd ?? selectedVideo.duration ?? 0) - trimStart) / (selectedVideo.duration || 1)) * 100}%`,
                          backgroundColor: 'rgba(0, 112, 243, 0.4)',
                          borderLeft: '3px solid #0070f3',
                          borderRight: '3px solid #0070f3'
                        }} />

                        {/* Start handle */}
                        <div
                          style={{
                            position: 'absolute',
                            top: 0,
                            bottom: 0,
                            left: `${(trimStart / (selectedVideo.duration || 1)) * 100}%`,
                            width: 12,
                            marginLeft: -6,
                            backgroundColor: '#0070f3',
                            cursor: 'ew-resize',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            borderRadius: 3
                          }}
                          onMouseDown={(e) => {
                            e.stopPropagation()
                            const startX = e.clientX
                            const startValue = trimStart
                            const duration = selectedVideo.duration || 1
                            const parent = e.currentTarget.parentElement!
                            const parentWidth = parent.getBoundingClientRect().width

                            const handleMove = (moveE: MouseEvent) => {
                              const delta = moveE.clientX - startX
                              const deltaTime = (delta / parentWidth) * duration
                              const newStart = Math.max(0, Math.min(startValue + deltaTime, (trimEnd ?? duration) - 0.1))
                              setTrimStart(newStart)
                            }

                            const handleUp = () => {
                              document.removeEventListener('mousemove', handleMove)
                              document.removeEventListener('mouseup', handleUp)
                            }

                            document.addEventListener('mousemove', handleMove)
                            document.addEventListener('mouseup', handleUp)
                          }}
                        >
                          <div style={{width: 2, height: 12, backgroundColor: 'rgba(255,255,255,0.5)', borderRadius: 1}} />
                        </div>

                        {/* End handle */}
                        <div
                          style={{
                            position: 'absolute',
                            top: 0,
                            bottom: 0,
                            left: `${((trimEnd ?? selectedVideo.duration ?? 0) / (selectedVideo.duration || 1)) * 100}%`,
                            width: 12,
                            marginLeft: -6,
                            backgroundColor: '#0070f3',
                            cursor: 'ew-resize',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            borderRadius: 3
                          }}
                          onMouseDown={(e) => {
                            e.stopPropagation()
                            const startX = e.clientX
                            const startValue = trimEnd ?? selectedVideo.duration ?? 0
                            const duration = selectedVideo.duration || 1
                            const parent = e.currentTarget.parentElement!
                            const parentWidth = parent.getBoundingClientRect().width

                            const handleMove = (moveE: MouseEvent) => {
                              const delta = moveE.clientX - startX
                              const deltaTime = (delta / parentWidth) * duration
                              const newEnd = Math.max(trimStart + 0.1, Math.min(startValue + deltaTime, duration))
                              setTrimEnd(newEnd)
                            }

                            const handleUp = () => {
                              document.removeEventListener('mousemove', handleMove)
                              document.removeEventListener('mouseup', handleUp)
                            }

                            document.addEventListener('mousemove', handleMove)
                            document.addEventListener('mouseup', handleUp)
                          }}
                        >
                          <div style={{width: 2, height: 12, backgroundColor: 'rgba(255,255,255,0.5)', borderRadius: 1}} />
                        </div>
                      </div>
                    </div>

                    {/* Time display */}
                    <div style={{display: 'flex', justifyContent: 'space-between', marginBottom: 16, fontSize: 12}}>
                      <div>
                        <span style={{color: '#666'}}>Start: </span>
                        <span style={{color: '#0070f3', fontFamily: 'monospace'}}>{formatTimestamp(trimStart)}</span>
                      </div>
                      <div>
                        <span style={{color: '#666'}}>End: </span>
                        <span style={{color: '#0070f3', fontFamily: 'monospace'}}>{formatTimestamp(trimEnd ?? selectedVideo.duration ?? 0)}</span>
                      </div>
                    </div>

                    {/* Quick set buttons */}
                    <div style={{display: 'flex', gap: 8, marginBottom: 16}}>
                      <button
                        style={{
                          flex: 1,
                          padding: '8px 12px',
                          fontSize: 12,
                          backgroundColor: '#1a1a1a',
                          border: '1px solid #333',
                          borderRadius: 6,
                          color: '#fff',
                          cursor: 'pointer'
                        }}
                        onClick={() => {
                          if (plyrRef.current?.plyr) {
                            setTrimStart(plyrRef.current.plyr.currentTime)
                          }
                        }}
                      >
                        Set Start
                      </button>
                      <button
                        style={{
                          flex: 1,
                          padding: '8px 12px',
                          fontSize: 12,
                          backgroundColor: '#1a1a1a',
                          border: '1px solid #333',
                          borderRadius: 6,
                          color: '#fff',
                          cursor: 'pointer'
                        }}
                        onClick={() => {
                          if (plyrRef.current?.plyr) {
                            setTrimEnd(plyrRef.current.plyr.currentTime)
                          }
                        }}
                      >
                        Set End
                      </button>
                      <button
                        style={{
                          padding: '8px 12px',
                          fontSize: 12,
                          backgroundColor: '#1a1a1a',
                          border: '1px solid #333',
                          borderRadius: 6,
                          color: '#666',
                          cursor: 'pointer'
                        }}
                        onClick={() => {
                          setTrimStart(0)
                          setTrimEnd(selectedVideo.duration ?? null)
                        }}
                      >
                        Reset
                      </button>
                    </div>

                    {/* Duration info */}
                    <div style={{
                      padding: 12,
                      backgroundColor: '#0a0a0a',
                      borderRadius: 6,
                      marginBottom: 16,
                      border: '1px solid #222'
                    }}>
                      <div style={{fontSize: 12, color: '#666', marginBottom: 4}}>Output duration</div>
                      <div style={{fontSize: 16, fontWeight: 600, color: '#fff'}}>
                        {formatTimestamp((trimEnd ?? selectedVideo.duration ?? 0) - trimStart)}
                        <span style={{color: '#666', fontSize: 12, fontWeight: 400, marginLeft: 8}}>
                          (trimming {formatTimestamp(selectedVideo.duration ? selectedVideo.duration - ((trimEnd ?? selectedVideo.duration) - trimStart) : 0)})
                        </span>
                      </div>
                    </div>

                    {/* Preview button */}
                    <button
                      style={{
                        width: '100%',
                        padding: '10px 14px',
                        fontSize: 13,
                        backgroundColor: '#1a1a1a',
                        border: '1px solid #333',
                        borderRadius: 6,
                        color: '#fff',
                        cursor: 'pointer',
                        marginBottom: 8
                      }}
                      onClick={() => {
                        if (plyrRef.current?.plyr) {
                          plyrRef.current.plyr.currentTime = trimStart
                          plyrRef.current.plyr.play()
                          // Stop at end time (approximate)
                          const checkEnd = setInterval(() => {
                            if (plyrRef.current?.plyr && plyrRef.current.plyr.currentTime >= (trimEnd ?? selectedVideo.duration ?? 0)) {
                              plyrRef.current.plyr.pause()
                              clearInterval(checkEnd)
                            }
                          }, 100)
                          // Clear interval after max duration
                          setTimeout(() => clearInterval(checkEnd), ((trimEnd ?? selectedVideo.duration ?? 0) - trimStart + 1) * 1000)
                        }
                      }}
                    >
                      Preview Selection
                    </button>

                    {/* Trim button */}
                    <button
                      style={{
                        width: '100%',
                        padding: '12px 14px',
                        fontSize: 13,
                        fontWeight: 600,
                        backgroundColor: trimming ? '#333' : '#0070f3',
                        border: 'none',
                        borderRadius: 6,
                        color: '#fff',
                        cursor: trimming ? 'not-allowed' : 'pointer',
                        opacity: trimming ? 0.7 : 1
                      }}
                      disabled={trimming}
                      onClick={handleTrimVideo}
                      title="Trim Video (Ctrl+Enter)"
                    >
                      {trimming ? 'Trimming...' : 'Trim Video'} <span style={{opacity: 0.5, fontSize: 11, marginLeft: 4}}>(Ctrl+Enter)</span>
                    </button>

                    {/* Silence Detection Section */}
                    <div style={{marginTop: 24, paddingTop: 20, borderTop: '1px solid #222'}}>
                      <h4 style={{fontSize: 13, fontWeight: 600, color: '#fff', margin: '0 0 12px 0'}}>Silence Detection</h4>

                      {/* Settings */}
                      <div style={{display: 'flex', gap: 12, marginBottom: 12}}>
                        <div style={{flex: 1}}>
                          <label style={{fontSize: 11, color: '#666', display: 'block', marginBottom: 4}}>Threshold (dB)</label>
                          <input
                            type="number"
                            value={silenceThreshold}
                            onChange={(e) => setSilenceThreshold(parseFloat(e.target.value) || -50)}
                            style={{
                              width: '100%',
                              padding: '6px 8px',
                              fontSize: 12,
                              backgroundColor: '#1a1a1a',
                              border: '1px solid #333',
                              borderRadius: 4,
                              color: '#fff'
                            }}
                            min="-80"
                            max="-10"
                            step="5"
                          />
                        </div>
                        <div style={{flex: 1}}>
                          <label style={{fontSize: 11, color: '#666', display: 'block', marginBottom: 4}}>Min Duration (s)</label>
                          <input
                            type="number"
                            value={silenceMinDuration}
                            onChange={(e) => setSilenceMinDuration(parseFloat(e.target.value) || 0.5)}
                            style={{
                              width: '100%',
                              padding: '6px 8px',
                              fontSize: 12,
                              backgroundColor: '#1a1a1a',
                              border: '1px solid #333',
                              borderRadius: 4,
                              color: '#fff'
                            }}
                            min="0.3"
                            max="10"
                            step="0.1"
                          />
                        </div>
                      </div>

                      {/* Detect button */}
                      <button
                        style={{
                          width: '100%',
                          padding: '10px 14px',
                          fontSize: 13,
                          backgroundColor: detectingSilence ? '#333' : '#1a1a1a',
                          border: '1px solid #333',
                          borderRadius: 6,
                          color: '#fff',
                          cursor: detectingSilence ? 'not-allowed' : 'pointer',
                          marginBottom: 12
                        }}
                        disabled={detectingSilence}
                        onClick={async () => {
                          if (!selectedVideo?.path) return
                          setDetectingSilence(true)
                          setSilenceSegments([])
                          try {
                            addLog(`Detecting silence (threshold: ${silenceThreshold}dB, min: ${silenceMinDuration}s)...`)
                            const result = await invoke<string>('detect_silence', {
                              inputPath: selectedVideo.path,
                              thresholdDb: silenceThreshold,
                              minDuration: silenceMinDuration
                            })
                            const segments = JSON.parse(result)
                            setSilenceSegments(segments)
                            addLog(`Found ${segments.length} silence segment(s)`)
                          } catch (e) {
                            addLog(`Silence detection failed: ${e}`)
                            alert(`Failed to detect silence: ${e}`)
                          } finally {
                            setDetectingSilence(false)
                          }
                        }}
                      >
                        {detectingSilence ? 'Detecting...' : 'Detect Silence'}
                      </button>

                      {/* Results */}
                      {silenceSegments.length > 0 && (
                        <div>
                          <div style={{
                            fontSize: 11,
                            color: '#666',
                            marginBottom: 8
                          }}>
                            Found {silenceSegments.length} silence segment(s) totaling {formatTimestamp(silenceSegments.reduce((sum, s) => sum + s.duration, 0))}
                          </div>

                          {/* Segment list */}
                          <div style={{
                            maxHeight: 150,
                            overflowY: 'auto',
                            backgroundColor: '#0a0a0a',
                            borderRadius: 6,
                            border: '1px solid #222',
                            marginBottom: 12
                          }}>
                            {silenceSegments.map((seg, i) => (
                              <div
                                key={i}
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  padding: '8px 12px',
                                  borderBottom: i < silenceSegments.length - 1 ? '1px solid #222' : 'none',
                                  fontSize: 12,
                                  cursor: 'pointer'
                                }}
                                onClick={() => {
                                  // Jump to silence start
                                  if (plyrRef.current?.plyr) {
                                    plyrRef.current.plyr.currentTime = seg.start
                                  }
                                }}
                                title="Click to jump to this segment"
                              >
                                <span style={{color: '#888'}}>
                                  {formatTimestamp(seg.start)} → {formatTimestamp(seg.end)}
                                </span>
                                <span style={{color: '#666'}}>
                                  {seg.duration.toFixed(1)}s
                                </span>
                              </div>
                            ))}
                          </div>

                          {/* Remove silence button */}
                          <button
                            style={{
                              width: '100%',
                              padding: '12px 14px',
                              fontSize: 13,
                              fontWeight: 600,
                              backgroundColor: trimming ? '#333' : '#dc2626',
                              border: 'none',
                              borderRadius: 6,
                              color: '#fff',
                              cursor: trimming ? 'not-allowed' : 'pointer'
                            }}
                            disabled={trimming}
                            onClick={async () => {
                              if (!selectedVideo?.path) return
                              setTrimming(true)
                              try {
                                addLog(`Removing ${silenceSegments.length} silence segments...`)
                                const cutsJson = JSON.stringify(silenceSegments.map(s => ({
                                  start: s.start,
                                  end: s.end
                                })))
                                const outputPath = await invoke<string>('multi_cut_video', {
                                  inputPath: selectedVideo.path,
                                  cutsJson
                                })
                                addLog(`Silence removed! Output: ${outputPath}`)

                                // Add new video to list
                                const newVideo: VideoInfo = {
                                  id: Date.now().toString(),
                                  filename: outputPath.split(/[/\\]/).pop() || 'edited.mp4',
                                  path: outputPath,
                                  date: new Date().toISOString(),
                                  duration: 0,
                                  size: 0
                                }
                                setVideos(prev => [newVideo, ...prev])
                                setSilenceSegments([])
                                alert(`Silence removed! New file saved as:\n${outputPath}`)
                              } catch (e) {
                                addLog(`Failed to remove silence: ${e}`)
                                alert(`Failed to remove silence: ${e}`)
                              } finally {
                                setTrimming(false)
                              }
                            }}
                          >
                            {trimming ? 'Processing...' : `Remove All Silence (${silenceSegments.length} cuts)`}
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Filler Word Detection Section */}
                    {selectedVideo.transcriptSegments && selectedVideo.transcriptSegments.length > 0 && (
                      <div style={{marginTop: 24, paddingTop: 20, borderTop: '1px solid #222'}}>
                        <h4 style={{fontSize: 13, fontWeight: 600, color: '#fff', margin: '0 0 12px 0'}}>Filler Word Detection</h4>
                        <p style={{fontSize: 11, color: '#666', marginBottom: 12}}>
                          Detect "um", "uh", "like", "you know" and other filler words in your transcript.
                        </p>

                        {/* Detect button */}
                        <button
                          style={{
                            width: '100%',
                            padding: '10px 14px',
                            fontSize: 13,
                            backgroundColor: '#1a1a1a',
                            border: '1px solid #333',
                            borderRadius: 6,
                            color: '#fff',
                            cursor: 'pointer',
                            marginBottom: 12
                          }}
                          onClick={() => {
                            const fillerPattern = /\b(um+|uh+|hmm+|like|you know|basically|actually|literally|so+|right|okay|well|i mean|kind of|sort of)\b/gi
                            const detected: {start: number, end: number, text: string, fillers: string[]}[] = []
                            selectedVideo.transcriptSegments?.forEach(seg => {
                              const matches = seg.text.match(fillerPattern)
                              if (matches && matches.length > 0) {
                                const fillerRatio = matches.join('').length / seg.text.length
                                if (fillerRatio > 0.15 || matches.length >= 2) {
                                  detected.push({
                                    start: seg.start,
                                    end: seg.end,
                                    text: seg.text,
                                    fillers: [...new Set(matches.map(m => m.toLowerCase()))]
                                  })
                                }
                              }
                            })
                            setFillerSegments(detected)
                            addLog(`Found ${detected.length} segments with filler words`)
                          }}
                        >
                          Detect Filler Words
                        </button>

                        {fillerSegments.length > 0 && (
                          <div>
                            <div style={{fontSize: 11, color: '#666', marginBottom: 8}}>
                              Found {fillerSegments.length} segment(s) with filler words
                            </div>
                            <div style={{maxHeight: 150, overflowY: 'auto', backgroundColor: '#0a0a0a', borderRadius: 6, border: '1px solid #222', marginBottom: 12}}>
                              {fillerSegments.map((seg, i) => (
                                <div key={i} style={{padding: '8px 12px', borderBottom: i < fillerSegments.length - 1 ? '1px solid #222' : 'none', fontSize: 12, cursor: 'pointer'}}
                                  onClick={() => { if (plyrRef.current?.plyr) plyrRef.current.plyr.currentTime = seg.start }}
                                  title="Click to jump to this segment">
                                  <div style={{display: 'flex', justifyContent: 'space-between', marginBottom: 4}}>
                                    <span style={{color: '#888'}}>{formatTimestamp(seg.start)} → {formatTimestamp(seg.end)}</span>
                                    <span style={{color: '#f7b955', fontSize: 10}}>{seg.fillers.join(', ')}</span>
                                  </div>
                                  <div style={{color: '#666', fontSize: 11, fontStyle: 'italic'}}>"{seg.text.slice(0, 60)}{seg.text.length > 60 ? '...' : ''}"</div>
                                </div>
                              ))}
                            </div>
                            <button
                              style={{width: '100%', padding: '12px 14px', fontSize: 13, fontWeight: 600, backgroundColor: trimming ? '#333' : '#f7b955', border: 'none', borderRadius: 6, color: '#000', cursor: trimming ? 'not-allowed' : 'pointer'}}
                              disabled={trimming}
                              onClick={async () => {
                                if (!selectedVideo?.path) {
                                  alert('No video file path available')
                                  return
                                }
                                setTrimming(true)
                                try {
                                  const cuts = fillerSegments.map(s => ({ start: s.start, end: s.end }))
                                  addLog(`Removing ${cuts.length} filler segments from video...`)
                                  const cutsJson = JSON.stringify(cuts)
                                  const outputPath = await invoke<string>('multi_cut_video', { inputPath: selectedVideo.path, cutsJson })
                                  addLog(`Filler removal complete: ${outputPath}`)

                                  let duration = 0
                                  let size = 0
                                  try {
                                    duration = await invoke<number>('get_video_duration', { path: outputPath })
                                    size = await invoke<number>('get_file_size', { path: outputPath })
                                  } catch (infoErr) {
                                    addLog(`Warning: Could not get video info: ${infoErr}`)
                                  }

                                  const newVideo: VideoInfo = {
                                    id: generateShortId(),
                                    filename: outputPath.split(/[/\\]/).pop() || 'edited.mp4',
                                    path: outputPath,
                                    date: new Date().toISOString(),
                                    duration,
                                    size
                                  }
                                  setVideos(prev => {
                                    const updated = [newVideo, ...prev]
                                    localStorage.setItem('sc2-videos', JSON.stringify(updated))
                                    return updated
                                  })
                                  setFillerSegments([])
                                  alert(`Filler words removed!\n${outputPath}`)
                                } catch (e) {
                                  addLog(`Filler removal failed: ${e}`)
                                  alert(`Failed to remove filler segments: ${e}`)
                                }
                                finally { setTrimming(false) }
                              }}
                            >
                              {trimming ? 'Processing...' : `Remove Filler Segments (${fillerSegments.length} cuts)`}
                            </button>
                          </div>
                        )}

                        {(silenceSegments.length > 0 || fillerSegments.length > 0) && (
                          <button
                            style={{width: '100%', padding: '12px 14px', fontSize: 13, fontWeight: 600, marginTop: 12, backgroundColor: trimming ? '#333' : '#0070f3', border: 'none', borderRadius: 6, color: '#fff', cursor: trimming ? 'not-allowed' : 'pointer'}}
                            disabled={trimming}
                            onClick={async () => {
                              if (!selectedVideo?.path) {
                                alert('No video file path available')
                                return
                              }
                              setTrimming(true)
                              try {
                                const allCuts = [...silenceSegments.map(s => ({ start: s.start, end: s.end })), ...fillerSegments.map(s => ({ start: s.start, end: s.end }))].sort((a, b) => a.start - b.start)
                                const merged: {start: number, end: number}[] = []
                                for (const cut of allCuts) {
                                  if (merged.length === 0 || cut.start > merged[merged.length - 1].end) merged.push({ ...cut })
                                  else merged[merged.length - 1].end = Math.max(merged[merged.length - 1].end, cut.end)
                                }
                                addLog(`AI Cleanup: removing ${merged.length} merged segments...`)
                                const cutsJson = JSON.stringify(merged)
                                const outputPath = await invoke<string>('multi_cut_video', { inputPath: selectedVideo.path, cutsJson })
                                addLog(`AI Cleanup complete: ${outputPath}`)
                                let duration = 0, size = 0
                                try { duration = await invoke<number>('get_video_duration', { path: outputPath }); size = await invoke<number>('get_file_size', { path: outputPath }) } catch {}
                                const newVideo: VideoInfo = { id: generateShortId(), filename: outputPath.split(/[/\\]/).pop() || 'edited.mp4', path: outputPath, date: new Date().toISOString(), duration, size }
                                setVideos(prev => { const updated = [newVideo, ...prev]; localStorage.setItem('sc2-videos', JSON.stringify(updated)); return updated })
                                setSilenceSegments([])
                                setFillerSegments([])
                                alert(`AI Cleanup complete! Removed ${merged.length} segments.\n${outputPath}`)
                              } catch (e) { addLog(`AI Cleanup failed: ${e}`); alert(`AI Cleanup failed: ${e}`) }
                              finally { setTrimming(false) }
                            }}
                          >
                            {trimming ? 'Processing...' : `AI Cleanup (${silenceSegments.length + fillerSegments.length} total cuts)`}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div style={styles.emptyState}>
                    <div style={styles.emptyText}>Local file not available</div>
                    <div style={styles.emptyHint}>Trimming requires the original video file</div>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'chat' && (
              <div style={{display: 'flex', flexDirection: 'column', height: '100%'}}>
                {selectedVideo.transcript ? (
                  <>
                    {/* Chat messages */}
                    <div style={{flex: 1, overflowY: 'auto', marginBottom: 12, minHeight: 200}}>
                      {videoChatMessages.length === 0 ? (
                        <div style={{padding: 16, textAlign: 'center'}}>
                          <div style={{color: '#666', fontSize: 13, marginBottom: 16}}>Ask questions about this video</div>
                          <div style={{display: 'flex', flexDirection: 'column', gap: 8}}>
                            {['What are the key points?', 'Summarize in bullet points', 'What was mentioned about...'].map((prompt, i) => (
                              <button
                                key={i}
                                style={{
                                  padding: '8px 12px',
                                  background: '#1a1a1a',
                                  border: '1px solid #333',
                                  borderRadius: 6,
                                  color: '#888',
                                  fontSize: 12,
                                  cursor: 'pointer',
                                  textAlign: 'left'
                                }}
                                onClick={() => {
                                  setVideoChatInput(prompt)
                                }}
                              >
                                {prompt}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <div style={{display: 'flex', flexDirection: 'column', gap: 12}}>
                          {videoChatMessages.map((msg) => (
                            <div
                              key={msg.id}
                              style={{
                                padding: '10px 12px',
                                borderRadius: 8,
                                background: msg.role === 'user' ? '#0070f3' : '#1a1a1a',
                                color: msg.role === 'user' ? '#fff' : '#ccc',
                                fontSize: 13,
                                lineHeight: 1.5,
                                alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start',
                                maxWidth: '90%',
                                whiteSpace: 'pre-wrap'
                              }}
                            >
                              {msg.content}
                            </div>
                          ))}
                          {videoChatProcessing && (
                            <div style={{padding: '10px 12px', borderRadius: 8, background: '#1a1a1a', color: '#666', fontSize: 13, alignSelf: 'flex-start'}}>
                              Thinking...
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Chat input */}
                    <div style={{display: 'flex', gap: 8}}>
                      <input
                        type="text"
                        value={videoChatInput}
                        onChange={(e) => setVideoChatInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault()
                            handleVideoChatSubmit()
                          }
                        }}
                        placeholder="Ask about this video..."
                        style={{
                          flex: 1,
                          padding: '10px 12px',
                          background: '#1a1a1a',
                          border: '1px solid #333',
                          borderRadius: 6,
                          color: '#fff',
                          fontSize: 13
                        }}
                        disabled={videoChatProcessing}
                      />
                      <button
                        onClick={handleVideoChatSubmit}
                        disabled={videoChatProcessing || !videoChatInput.trim()}
                        style={{
                          padding: '10px 16px',
                          background: videoChatProcessing || !videoChatInput.trim() ? '#333' : '#0070f3',
                          border: 'none',
                          borderRadius: 6,
                          color: '#fff',
                          fontSize: 13,
                          cursor: videoChatProcessing || !videoChatInput.trim() ? 'not-allowed' : 'pointer'
                        }}
                      >
                        Send
                      </button>
                    </div>
                  </>
                ) : (
                  <div style={styles.emptyState}>
                    <div style={styles.emptyText}>No transcript available</div>
                    <div style={styles.emptyHint}>Transcribe the video first to enable Q&A chat</div>
                  </div>
                )}
              </div>
            )}

            {/* Action buttons in sidebar */}
            <div style={{marginTop: 24, paddingTop: 20, borderTop: '1px solid #222'}}>
              <div style={{display: 'flex', flexDirection: 'column', gap: 8}}>
                {selectedVideo.path ? (
                  <>
                    <button
                      style={styles.sidebarActionButton}
                      onClick={() => openVideo(selectedVideo)}
                      title="Open File (Ctrl+D)"
                    >
                      Open File <span style={{opacity: 0.5, fontSize: 11, marginLeft: 4}}>(Ctrl+D)</span>
                    </button>
                    <button
                      style={styles.sidebarActionButton}
                      onClick={async () => {
                        try {
                          await invoke('copy_file_to_clipboard', { path: selectedVideo.path })
                          addLog('File copied to clipboard!')
                        } catch (e) {
                          addLog(`Failed to copy file: ${e}`)
                          alert(`Failed to copy file: ${e}`)
                        }
                      }}
                      title="Copy Video File to Clipboard (Ctrl+C)"
                    >
                      Copy File <span style={{opacity: 0.5, fontSize: 11, marginLeft: 4}}>(Ctrl+C)</span>
                    </button>
                  </>
                ) : (
                  <div style={{color: '#666', fontSize: 12, padding: '8px 0'}}>
                    Cloud-only (local file cleaned up)
                  </div>
                )}
                {selectedVideo.transcript && (
                  <>
                    <button
                      style={styles.sidebarActionButton}
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(selectedVideo.transcript!);
                          addLog('Transcript copied to clipboard!');
                        } catch (err) {
                          addLog(`Failed to copy transcript: ${err}`);
                          alert(`Failed to copy transcript: ${err}`);
                        }
                      }}
                      title="Copy Transcript to Clipboard (Ctrl+Shift+C)"
                    >
                      Copy Transcript <span style={{opacity: 0.5, fontSize: 11, marginLeft: 4}}>(Ctrl+Shift+C)</span>
                    </button>
                    <button
                      style={styles.sidebarActionButton}
                      onClick={() => {
                        const blob = new Blob([selectedVideo.transcript!], { type: 'text/plain;charset=utf-8' })
                        const url = URL.createObjectURL(blob)
                        const a = document.createElement('a')
                        a.href = url
                        a.download = `${selectedVideo.customName || selectedVideo.filename}.txt`
                        document.body.appendChild(a)
                        a.click()
                        document.body.removeChild(a)
                        URL.revokeObjectURL(url)
                      }}
                      title="Download Transcript (Ctrl+T)"
                    >
                      Download Transcript <span style={{opacity: 0.5, fontSize: 11, marginLeft: 4}}>(Ctrl+T)</span>
                    </button>
                  </>
                )}
                <button
                  style={{...styles.sidebarActionButton, ...(selectedVideo.transcribing ? styles.actionButtonDisabled : {})}}
                  onClick={() => transcribeVideo(selectedVideo)}
                  disabled={selectedVideo.transcribing}
                >
                  {selectedVideo.transcribing ? 'Transcribing…' : selectedVideo.transcript ? 'Re-transcribe' : 'Transcribe'}
                </button>
                <button
                  style={{...styles.sidebarActionButton, ...(selectedVideo.extractingKeyframes ? styles.actionButtonDisabled : {})}}
                  onClick={() => extractKeyframes(selectedVideo)}
                  disabled={selectedVideo.extractingKeyframes}
                >
                  {selectedVideo.extractingKeyframes ? 'Extracting…' : selectedVideo.keyframes ? 'Re-extract Keyframes' : 'Extract Keyframes'}
                </button>
                <button
                  style={{...styles.sidebarActionButton, ...(selectedVideo.extractingTopics || !selectedVideo.transcript ? styles.actionButtonDisabled : {})}}
                  onClick={() => extractTopics(selectedVideo)}
                  disabled={selectedVideo.extractingTopics || !selectedVideo.transcript}
                >
                  {selectedVideo.extractingTopics ? 'Extracting…' : selectedVideo.topics ? 'Re-extract Topics' : 'Extract Topics'}
                </button>
                <button
                  style={{...styles.sidebarActionButton, ...styles.shareButton, ...(uploading ? styles.actionButtonDisabled : {})}}
                  onClick={() => uploadToCloudflare(selectedVideo)}
                  disabled={uploading}
                >
                  {uploading ? 'Uploading…' : selectedVideo.cloudflareUrl ? 'Re-share' : 'Share to Cloudflare'}
                </button>
                {selectedVideo.cloudflareUrl && (
                  <button
                    style={{...styles.sidebarActionButton, color: '#888', ...(uploading ? styles.actionButtonDisabled : {})}}
                    onClick={() => deleteFromCloudflare(selectedVideo)}
                    disabled={uploading}
                  >
                    Delete from Cloudflare
                  </button>
                )}
                <button
                  style={{...styles.sidebarActionButton, color: '#888'}}
                  onClick={() => deleteVideo(selectedVideo, true)}
                >
                  Delete Local File
                </button>
                <button
                  style={{...styles.sidebarActionButton, color: '#e53e3e', marginBottom: 0, ...(uploading ? styles.actionButtonDisabled : {})}}
                  onClick={() => deleteVideoEverywhere(selectedVideo)}
                  disabled={uploading}
                  title="Delete from both Cloudflare and local storage"
                >
                  Delete Everywhere
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Version footer */}
      <div style={styles.versionFooter}>v{version}</div>

      {/* Import Status Bar */}
      {importing && (
        <div style={{
          position: 'fixed',
          bottom: 0,
          left: 0,
          right: 0,
          background: 'linear-gradient(to right, #1e3a5f, #2563eb)',
          padding: '12px 20px',
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          zIndex: 9999,
          boxShadow: '0 -2px 10px rgba(0,0,0,0.3)',
        }}>
          <div style={{ color: '#fff', fontSize: 13 }}>{importProgress || 'Importing…'}</div>
        </div>
      )}
      </>
    )
  }

  // Screenshot detail view
  if (selectedScreenshot) {
    return (
      <div style={styles.videoDetailLayout}>
        {/* Left column: Screenshot image */}
        <div style={styles.videoColumn}>
          <button
            style={{...styles.backButton, marginBottom: 16}}
            onClick={() => { setSelectedScreenshot(null); setEditingScreenshotFilename(false) }}
            title="Back to Screenshots (Escape)"
          >
            ← Back
          </button>

          <div style={{
            ...styles.videoPlayerContainer,
            background: '#000',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'auto'
          }}>
            {selectedScreenshot.path ? (
              <img
                src={`${convertFileSrc(selectedScreenshot.path)}${selectedScreenshot.lastModified ? `?v=${selectedScreenshot.lastModified}` : ''}`}
                alt={selectedScreenshot.title || selectedScreenshot.filename}
                style={{
                  maxWidth: '100%',
                  maxHeight: '100%',
                  objectFit: 'contain'
                }}
              />
            ) : selectedScreenshot.cloudflareUrl ? (
              <img
                src={selectedScreenshot.cloudflareUrl}
                alt={selectedScreenshot.title || selectedScreenshot.filename}
                style={{
                  maxWidth: '100%',
                  maxHeight: '100%',
                  objectFit: 'contain'
                }}
              />
            ) : (
              <div style={{display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: '#666'}}>
                Screenshot file not available
              </div>
            )}
          </div>

          {/* Title below screenshot */}
          <div style={{marginTop: 16}}>
            {editingScreenshotFilename ? (
              <input
                type="text"
                style={styles.filenameInput}
                value={tempScreenshotFilename}
                onChange={(e) => setTempScreenshotFilename(e.target.value)}
                onBlur={() => {
                  if (tempScreenshotFilename.trim()) {
                    renameScreenshot(selectedScreenshot, tempScreenshotFilename.trim())
                  }
                  setEditingScreenshotFilename(false)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    if (tempScreenshotFilename.trim()) {
                      renameScreenshot(selectedScreenshot, tempScreenshotFilename.trim())
                    }
                    setEditingScreenshotFilename(false)
                  } else if (e.key === 'Escape') {
                    setEditingScreenshotFilename(false)
                  }
                }}
                autoFocus
              />
            ) : (
              <div style={{display: 'flex', alignItems: 'center', gap: 8}}>
                <h1
                  style={{...styles.videoDetailTitle, cursor: 'pointer', flex: 1}}
                  onClick={() => {
                    setTempScreenshotFilename(selectedScreenshot.title || selectedScreenshot.filename)
                    setEditingScreenshotFilename(true)
                  }}
                  title="Click to rename"
                >
                  {selectedScreenshot.title || selectedScreenshot.filename}
                </h1>
                {selectedScreenshot.title && (
                  <button
                    style={{
                      background: '#1a1a1a',
                      border: '1px solid #333',
                      borderRadius: 4,
                      color: '#888',
                      padding: '4px 8px',
                      fontSize: 11,
                      cursor: 'pointer',
                      flexShrink: 0
                    }}
                    onClick={(e) => {
                      e.stopPropagation()
                      navigator.clipboard.writeText(selectedScreenshot.title || '').then(() => {
                        const btn = e.currentTarget
                        btn.textContent = 'Copied!'
                        setTimeout(() => btn.textContent = 'Copy', 1500)
                      })
                    }}
                    title="Copy description to clipboard"
                  >
                    Copy
                  </button>
                )}
              </div>
            )}
          </div>

          <div style={styles.videoDetailMeta}>
            {formatDate(selectedScreenshot.date)} • {formatSize(selectedScreenshot.size)}
          </div>

          {/* Cloudflare URL */}
          {selectedScreenshot.cloudflareUrl && (
            <div style={styles.cloudflareUrlBox}>
              <span style={styles.cloudflareLabel}>Shared URL:</span>
              <a
                href={selectedScreenshot.cloudflareUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={styles.cloudflareLink}
              >
                {selectedScreenshot.cloudflareUrl}
              </a>
              <button
                style={styles.copyUrlButton}
                onClick={() => copyToClipboard(selectedScreenshot.cloudflareUrl!)}
              >
                Copy
              </button>
            </div>
          )}
        </div>

        {/* Right column: Actions */}
        <div style={styles.sidebarColumn}>
          <div style={{...styles.sidebarContent, paddingTop: 0}}>
            <h3 style={{fontSize: 14, fontWeight: 600, color: '#fff', marginBottom: 12}}>Actions</h3>

            {selectedScreenshot.path && (
              <>
                <button
                  style={styles.sidebarActionButton}
                  onClick={() => {
                    setEditingScreenshot(selectedScreenshot)
                    setSelectedScreenshot(null)
                  }}
                  title="Open in Image Editor (E)"
                >
                  Edit Screenshot <span style={{opacity: 0.5, fontSize: 11, marginLeft: 4}}>(E)</span>
                </button>
                <button
                  style={styles.sidebarActionButton}
                  onClick={async () => {
                    try {
                      await invoke('open_file', { path: selectedScreenshot.path })
                      addLog('Screenshot opened')
                    } catch (e) {
                      alert(`Failed to open file: ${e}`)
                    }
                  }}
                  title="Open in Default Viewer (O)"
                >
                  Open in Viewer <span style={{opacity: 0.5, fontSize: 11, marginLeft: 4}}>(O)</span>
                </button>
                <button
                  style={styles.sidebarActionButton}
                  onClick={async () => {
                    try {
                      await invoke('copy_file_to_clipboard', { path: selectedScreenshot.path })
                      addLog('Screenshot file copied to clipboard!')
                      playSound('stop')
                    } catch (e) {
                      alert(`Failed to copy file: ${e}`)
                    }
                  }}
                  title="Copy Screenshot File to Clipboard (Ctrl+C)"
                >
                  Copy File <span style={{opacity: 0.5, fontSize: 11, marginLeft: 4}}>(Ctrl+C)</span>
                </button>
              </>
            )}

            {selectedScreenshot.cloudflareUrl && (
              <>
                <button
                  style={styles.sidebarActionButton}
                  onClick={() => {
                    window.open(selectedScreenshot.cloudflareUrl, '_blank')
                  }}
                  title="Open in New Tab (Enter)"
                >
                  Open in Browser <span style={{opacity: 0.5, fontSize: 11, marginLeft: 4}}>(Enter)</span>
                </button>
                <button
                  style={styles.sidebarActionButton}
                  onClick={() => {
                    copyToClipboard(selectedScreenshot.cloudflareUrl!)
                    addLog('URL copied to clipboard!')
                  }}
                  title="Copy URL to Clipboard (C)"
                >
                  Copy URL <span style={{opacity: 0.5, fontSize: 11, marginLeft: 4}}>(C)</span>
                </button>
                <button
                  style={{...styles.sidebarActionButton, color: '#888', ...(uploading ? styles.actionButtonDisabled : {})}}
                  onClick={() => deleteScreenshotFromCloudflare(selectedScreenshot)}
                  disabled={uploading}
                >
                  Delete from Cloudflare
                </button>
              </>
            )}

            <button
              style={{...styles.sidebarActionButton, color: '#888'}}
              onClick={() => {
                const updated = screenshots.filter(s => s.id !== selectedScreenshot.id)
                setScreenshots(updated)
                localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
                setSelectedScreenshot(null)
                addLog('Screenshot removed from list')
              }}
              title="Delete Local File (Del)"
            >
              Delete Local File <span style={{opacity: 0.5, fontSize: 11, marginLeft: 4}}>(Del)</span>
            </button>
            <button
              style={{...styles.sidebarActionButton, color: '#e53e3e', marginBottom: 0, ...(uploading ? styles.actionButtonDisabled : {})}}
              onClick={() => deleteScreenshotEverywhere(selectedScreenshot)}
              disabled={uploading}
              title="Delete from both Cloudflare and local storage"
            >
              Delete Everywhere
            </button>
          </div>
        </div>

        {/* Version footer */}
        <div style={styles.versionFooter}>v{version}</div>
      </div>
    )
  }

  // Screenshots view
  if (view === 'screenshots') {
    return (
      <div style={styles.settingsLayout}>
        <main style={{...styles.content, padding: 24, width: '100%'}}>
          <div style={styles.contentHeader}>
            <button style={styles.backButton} onClick={() => setView('main')}>
              ← Back
            </button>
            <h1 style={styles.pageTitle}>Screenshots</h1>
          </div>

          {screenshots.length === 0 ? (
            <div style={styles.emptyState}>
              <div style={styles.emptyIcon}></div>
              <div style={styles.emptyText}>No screenshots yet</div>
              <div style={styles.emptyHint}>Press Ctrl+Alt+S to capture screenshot</div>
            </div>
          ) : (
            <>
            {screenshots.length > 30 && (
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginTop: 16,
                padding: '12px 16px',
                background: '#0a0a0a',
                border: '1px solid #222',
                borderRadius: 8
              }}>
                <span style={{ color: '#888', fontSize: 13 }}>
                  Showing 30 of {screenshots.length} screenshots
                </span>
                <button
                  style={{
                    background: '#1a1a1a',
                    border: '1px solid #333',
                    color: '#4a9eff',
                    padding: '6px 12px',
                    borderRadius: 4,
                    cursor: 'pointer',
                    fontSize: 12,
                    transition: 'background 0.2s'
                  }}
                  onClick={() => openUrl('https://screencast2.com/admin')}
                  onMouseEnter={(e) => e.currentTarget.style.background = '#222'}
                  onMouseLeave={(e) => e.currentTarget.style.background = '#1a1a1a'}
                >
                  View all in Admin
                </button>
              </div>
            )}
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
              gap: 16,
              marginTop: 24
            }}>
              {screenshots.slice(0, 30).map(screenshot => (
                <div
                  key={screenshot.id}
                  tabIndex={0}
                  style={{
                    background: '#0a0a0a',
                    border: '1px solid #222',
                    borderRadius: 8,
                    overflow: 'hidden',
                    cursor: 'pointer',
                    transition: 'border-color 0.2s, transform 0.2s',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.borderColor = '#444'
                    e.currentTarget.style.transform = 'translateY(-2px)'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.borderColor = '#222'
                    e.currentTarget.style.transform = 'translateY(0)'
                  }}
                  onFocus={(e) => {
                    e.currentTarget.style.borderColor = '#444'
                    e.currentTarget.style.transform = 'translateY(-2px)'
                  }}
                  onBlur={(e) => {
                    e.currentTarget.style.borderColor = '#222'
                    e.currentTarget.style.transform = 'translateY(0)'
                  }}
                  onClick={() => {
                    setSelectedScreenshot(screenshot)
                  }}
                  onKeyDown={async (e) => {
                    // Enter key - open detail view
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      setSelectedScreenshot(screenshot)
                    }
                    // C key - copy URL
                    else if (e.key === 'c' || e.key === 'C') {
                      if (screenshot.cloudflareUrl) {
                        e.preventDefault()
                        try {
                          await navigator.clipboard.writeText(screenshot.cloudflareUrl)
                          addLog('Screenshot URL copied!')
                        } catch (err) {
                          addLog(`Failed to copy URL: ${err}`)
                        }
                      }
                    }
                    // O key - open file (only if local file exists)
                    else if ((e.key === 'o' || e.key === 'O') && screenshot.path) {
                      e.preventDefault()
                      try {
                        await invoke('open_file', { path: screenshot.path })
                        addLog('Screenshot opened')
                      } catch (err) {
                        addLog(`Failed to open screenshot: ${err}`)
                      }
                    }
                    // F key - copy file to clipboard (only if local file exists)
                    else if ((e.key === 'f' || e.key === 'F') && screenshot.path) {
                      e.preventDefault()
                      try {
                        await invoke('copy_file_to_clipboard', { path: screenshot.path })
                        addLog('Screenshot file copied to clipboard!')
                        playSound('stop')
                      } catch (err) {
                        addLog(`Failed to copy file: ${err}`)
                      }
                    }
                    // Delete key - delete everywhere (local + Cloudflare)
                    else if (e.key === 'Delete') {
                      e.preventDefault()
                      deleteScreenshotEverywhere(screenshot)
                    }
                  }}
                >
                  {/* Thumbnail */}
                  <div style={{
                    width: '100%',
                    height: 200,
                    background: '#000',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden',
                    position: 'relative'
                  }}>
                    {screenshot.path ? (
                      <img
                        src={`${convertFileSrc(screenshot.path)}${screenshot.lastModified ? `?v=${screenshot.lastModified}` : ''}`}
                        alt={screenshot.filename}
                        style={{
                          width: '100%',
                          height: '100%',
                          objectFit: 'contain'
                        }}
                      />
                    ) : screenshot.cloudflareUrl ? (
                      <img
                        src={screenshot.cloudflareUrl}
                        alt={screenshot.filename}
                        style={{
                          width: '100%',
                          height: '100%',
                          objectFit: 'contain'
                        }}
                        loading="lazy"
                      />
                    ) : (
                      <span style={{ color: '#666', fontSize: 16 }}>No preview</span>
                    )}
                    {screenshot.cloudflareUrl && (
                      <div style={{
                        position: 'absolute',
                        top: 8,
                        right: 8,
                        background: 'rgba(0,0,0,0.8)',
                        padding: '4px 8px',
                        borderRadius: 4,
                        color: '#4a9eff',
                        fontSize: 11,
                        fontWeight: 500
                      }}>
                        {screenshot.path ? 'Uploaded' : 'Cloud only'}
                      </div>
                    )}
                  </div>

                  {/* Info */}
                  <div style={{ padding: 12 }}>
                    <div style={{
                      color: '#fff',
                      fontSize: 13,
                      fontWeight: 500,
                      marginBottom: 4,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap'
                    }}>
                      {screenshot.analyzing ? 'Analyzing…' : (screenshot.title || screenshot.filename)}
                    </div>
                    <div style={{
                      color: '#888',
                      fontSize: 12,
                      marginBottom: 8
                    }}>
                      {formatDate(screenshot.date)} • {formatSize(screenshot.size)}
                      {screenshot.title && <span style={{ color: '#666' }}> • {screenshot.filename}</span>}
                    </div>

                    {/* Action buttons */}
                    <div style={{ display: 'flex', gap: 8 }}>
                      {screenshot.cloudflareUrl && (
                        <button
                          style={{
                            flex: 1,
                            background: '#1a1a1a',
                            border: '1px solid #333',
                            color: '#fff',
                            padding: '6px 12px',
                            borderRadius: 4,
                            cursor: 'pointer',
                            fontSize: 12,
                            transition: 'background 0.2s'
                          }}
                          onClick={async (e) => {
                            e.stopPropagation()
                            try {
                              await navigator.clipboard.writeText(screenshot.cloudflareUrl!)
                              addLog('Screenshot URL copied!')
                            } catch (err) {
                              addLog(`Failed to copy URL: ${err}`)
                            }
                          }}
                          onMouseEnter={(e) => e.currentTarget.style.background = '#222'}
                          onMouseLeave={(e) => e.currentTarget.style.background = '#1a1a1a'}
                          title="Copy URL (C)"
                        >
                          Copy URL (C)
                        </button>
                      )}
                      {!screenshot.title && !screenshot.analyzing && (
                        <button
                          style={{
                            flex: 1,
                            background: '#2a4a2a',
                            border: '1px solid #4a7a4a',
                            color: '#8f8',
                            padding: '6px 12px',
                            borderRadius: 4,
                            cursor: 'pointer',
                            fontSize: 12,
                            transition: 'background 0.2s'
                          }}
                          onClick={async (e) => {
                            e.stopPropagation()
                            analyzeScreenshot(screenshot)
                          }}
                          onMouseEnter={(e) => e.currentTarget.style.background = '#3a5a3a'}
                          onMouseLeave={(e) => e.currentTarget.style.background = '#2a4a2a'}
                          title="Analyze with AI (A)"
                        >
                          Analyze
                        </button>
                      )}
                      {screenshot.path && (
                        <button
                          style={{
                            flex: 1,
                            background: '#1a1a1a',
                            border: '1px solid #333',
                            color: '#fff',
                            padding: '6px 12px',
                            borderRadius: 4,
                            cursor: 'pointer',
                            fontSize: 12,
                            transition: 'background 0.2s'
                          }}
                          onClick={async (e) => {
                            e.stopPropagation()
                            try {
                              await invoke('open_file', { path: screenshot.path })
                              addLog('Screenshot opened')
                            } catch (err) {
                              addLog(`Failed to open screenshot: ${err}`)
                            }
                          }}
                          onMouseEnter={(e) => e.currentTarget.style.background = '#222'}
                          onMouseLeave={(e) => e.currentTarget.style.background = '#1a1a1a'}
                          title="Open File (O)"
                        >
                          Open File (O)
                        </button>
                      )}
                      {screenshot.path && (
                        <button
                          style={{
                            flex: 1,
                            background: '#1a1a1a',
                            border: '1px solid #333',
                            color: '#fff',
                            padding: '6px 12px',
                            borderRadius: 4,
                            cursor: 'pointer',
                            fontSize: 12,
                            transition: 'background 0.2s'
                          }}
                          onClick={async (e) => {
                            e.stopPropagation()
                            try {
                              await invoke('copy_file_to_clipboard', { path: screenshot.path })
                              addLog('Screenshot file copied to clipboard!')
                              playSound('stop')
                            } catch (err) {
                              addLog(`Failed to copy file: ${err}`)
                            }
                          }}
                          onMouseEnter={(e) => e.currentTarget.style.background = '#222'}
                          onMouseLeave={(e) => e.currentTarget.style.background = '#1a1a1a'}
                          title="Copy File (F)"
                        >
                          Copy File (F)
                        </button>
                      )}
                      <button
                        style={{
                          background: '#1a1a1a',
                          border: '1px solid #333',
                          color: '#ff4444',
                          padding: '6px 12px',
                          borderRadius: 4,
                          cursor: 'pointer',
                          fontSize: 12,
                          transition: 'background 0.2s'
                        }}
                        onClick={(e) => {
                          e.stopPropagation()
                          deleteScreenshotEverywhere(screenshot)
                        }}
                        onMouseEnter={(e) => e.currentTarget.style.background = '#222'}
                        onMouseLeave={(e) => e.currentTarget.style.background = '#1a1a1a'}
                        title="Delete Everywhere (Del)"
                        aria-label="Delete screenshot from local and cloud"
                      >
                        × (Del)
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            </>
          )}
        </main>
      </div>
    )
  }

  if (view === 'settings') {
    return (
      <div style={styles.settingsLayout}>
        {/* Sidebar */}
        <nav style={styles.sidebar}>
          <div style={styles.sidebarHeader}>
            <button style={styles.sidebarBackButton} onClick={() => setView('main')}>
              ← Back
            </button>
            <h2 style={styles.sidebarTitle}>Settings</h2>
          </div>
          <div style={styles.sidebarMenu}>
            <button
              style={{...styles.sidebarItem, ...(settingsTab === 'general' ? styles.sidebarItemActive : {})}}
              onClick={() => setSettingsTab('general')}
            >
              <span style={styles.sidebarIcon}></span> General
            </button>
            <button
              style={{...styles.sidebarItem, ...(settingsTab === 'encoding' ? styles.sidebarItemActive : {})}}
              onClick={() => setSettingsTab('encoding')}
            >
              <span style={styles.sidebarIcon}></span> Encoding
            </button>
            <button
              style={{...styles.sidebarItem, ...(settingsTab === 'shortcuts' ? styles.sidebarItemActive : {})}}
              onClick={() => setSettingsTab('shortcuts')}
            >
              <span style={styles.sidebarIcon}></span> Shortcuts
            </button>
            <button
              style={{...styles.sidebarItem, ...(settingsTab === 'whatsnew' ? styles.sidebarItemActive : {})}}
              onClick={() => setSettingsTab('whatsnew')}
            >
              <span style={styles.sidebarIcon}></span> What's New
            </button>
            <button
              style={{...styles.sidebarItem, ...(settingsTab === 'debug' ? styles.sidebarItemActive : {})}}
              onClick={() => setSettingsTab('debug')}
            >
              <span style={styles.sidebarIcon}></span> Debug Log
            </button>
          </div>
          <div style={styles.sidebarFooter}>
            <span style={styles.versionText}>v{version}</span>
          </div>
        </nav>

        {/* Content */}
        <main ref={settingsContentRef} style={styles.content}>
          <div style={styles.contentHeader}>
            <button style={styles.backButton} onClick={() => setView('main')}>
              ← Back
            </button>
            <h1 style={styles.pageTitle}>
              {settingsTab === 'general' ? 'General' : settingsTab === 'encoding' ? 'Encoding' : settingsTab === 'shortcuts' ? 'Keyboard Shortcuts' : settingsTab === 'whatsnew' ? "What's New" : 'Debug Log'}
            </h1>
          </div>

          {settingsTab === 'general' && (
            <div style={styles.settingsContainer}>
              <div style={styles.settingGroup}>
                <h3 style={styles.groupTitle}>Appearance</h3>
                <div style={styles.settingCard}>
                  <div style={styles.settingInfo}>
                    <div style={styles.settingTitle}>Theme</div>
                    <div style={styles.settingDesc}>Choose light, dark, or match your system preference</div>
                  </div>
                  <select
                    style={styles.settingSelect}
                    value={themeMode}
                    onChange={(e) => changeTheme(e.target.value as ThemeMode)}
                  >
                    <option value="system">System (Auto)</option>
                    <option value="dark">Dark</option>
                    <option value="light">Light</option>
                  </select>
                </div>
              </div>

              <div style={styles.settingGroup}>
                <h3 style={styles.groupTitle}>Recording</h3>
                <p style={{ color: '#888', fontSize: 13, marginBottom: 16 }}>
                  For codec, bitrate, and encoder settings, see the <button
                    style={{ background: 'none', border: 'none', color: '#0070f3', cursor: 'pointer', padding: 0, fontSize: 13, textDecoration: 'underline' }}
                    onClick={() => setSettingsTab('encoding')}
                  >Encoding</button> tab.
                </p>
                <div style={styles.settingCard}>
                  <div style={styles.settingInfo}>
                    <div style={styles.settingTitle}>Recording Hotkey</div>
                    <div style={styles.settingDesc}>Toggle browser-based recording</div>
                  </div>
                  <div style={styles.settingValue}>Ctrl+Shift+R</div>
                </div>
              </div>

              <div style={styles.settingGroup}>
                <h3 style={styles.groupTitle}>Quick Recording (FFmpeg)</h3>
                <div style={styles.settingCard}>
                  <div style={styles.settingInfo}>
                    <div style={styles.settingTitle}>FFmpeg Status</div>
                    <div style={styles.settingDesc}>
                      {ffmpegAvailable
                        ? 'Installed - Ctrl+Alt+R records instantly without picker'
                        : 'Not installed - Required for instant recording'}
                    </div>
                  </div>
                  {ffmpegAvailable ? (
                    <span style={{...styles.settingValue, color: '#4ade80'}}>Installed</span>
                  ) : (
                    <button
                      style={{...styles.browseButton, opacity: ffmpegInstalling ? 0.5 : 1}}
                      onClick={installFfmpeg}
                      disabled={ffmpegInstalling}
                    >
                      {ffmpegInstalling ? 'Installing…' : 'Install FFmpeg'}
                    </button>
                  )}
                </div>
                {ffmpegAvailable && (
                  <div style={styles.settingCard}>
                    <div style={styles.settingInfo}>
                      <div style={styles.settingTitle}>Quick Record Hotkey</div>
                      <div style={styles.settingDesc}>Instant full-screen recording (no picker)</div>
                    </div>
                    <div style={styles.settingValue}>Ctrl+Alt+R</div>
                  </div>
                )}
                {ffmpegAvailable && (
                  <div style={styles.settingCard}>
                    <div style={styles.settingInfo}>
                      <div style={styles.settingTitle}>Window Record Hotkey</div>
                      <div style={styles.settingDesc}>Record active window only (no picker)</div>
                    </div>
                    <div style={styles.settingValue}>Ctrl+Alt+Shift+R</div>
                  </div>
                )}
                {ffmpegAvailable && availableWebcams.length > 0 && (
                  <div style={styles.settingCard}>
                    <div style={styles.settingInfo}>
                      <div style={styles.settingTitle}>Camera Overlay (PiP)</div>
                      <div style={styles.settingDesc}>Show webcam in corner of recordings (Loom-style)</div>
                    </div>
                    <div style={{display: 'flex', alignItems: 'center', gap: 12}}>
                      <label style={{display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer'}}>
                        <input
                          type="checkbox"
                          checked={webcamEnabled}
                          onChange={(e) => {
                            setWebcamEnabled(e.target.checked)
                            localStorage.setItem('sc2-webcam-enabled', e.target.checked.toString())
                          }}
                          style={{width: 16, height: 16, cursor: 'pointer'}}
                        />
                        <span style={{color: webcamEnabled ? '#fff' : '#888', fontSize: 13}}>
                          {webcamEnabled ? 'Enabled' : 'Disabled'}
                        </span>
                      </label>
                    </div>
                  </div>
                )}
                {ffmpegAvailable && webcamEnabled && availableWebcams.length > 0 && (
                  <div style={styles.settingCard}>
                    <div style={styles.settingInfo}>
                      <div style={styles.settingTitle}>Camera Device</div>
                      <div style={styles.settingDesc}>Select webcam for overlay</div>
                    </div>
                    <select
                      value={selectedWebcam}
                      onChange={(e) => {
                        setSelectedWebcam(e.target.value)
                        localStorage.setItem('sc2-webcam-device', e.target.value)
                      }}
                      style={{
                        padding: '8px 12px',
                        fontSize: 13,
                        backgroundColor: '#1a1a1a',
                        border: '1px solid #333',
                        borderRadius: 6,
                        color: '#fff',
                        cursor: 'pointer',
                        minWidth: 200
                      }}
                    >
                      {availableWebcams.map(cam => (
                        <option key={cam} value={cam}>{cam}</option>
                      ))}
                    </select>
                  </div>
                )}
                {ffmpegAvailable && availableWebcams.length === 0 && (
                  <div style={styles.settingCard}>
                    <div style={styles.settingInfo}>
                      <div style={styles.settingTitle}>Camera Overlay (PiP)</div>
                      <div style={styles.settingDesc}>No webcam detected</div>
                    </div>
                    <div style={{color: '#666', fontSize: 13}}>N/A</div>
                  </div>
                )}
              </div>

              <div style={styles.settingGroup}>
                <h3 style={styles.groupTitle}>Behavior</h3>
                <div style={styles.settingCard}>
                  <div style={styles.settingInfo}>
                    <div style={styles.settingTitle}>Close Button</div>
                    <div style={styles.settingDesc}>X button behavior</div>
                  </div>
                  <div style={styles.settingValue}>Minimize to Tray</div>
                </div>
                <div style={styles.settingCard}>
                  <div style={styles.settingInfo}>
                    <div style={styles.settingTitle}>Save Location</div>
                    <div style={styles.settingDesc}>Where recordings are saved</div>
                  </div>
                  <div style={styles.settingWithButton}>
                    <span style={styles.settingPath}>{saveLocation || 'Downloads'}</span>
                    <button
                      style={styles.browseButton}
                      onClick={pickSaveLocation}
                    >
                      Browse
                    </button>
                  </div>
                </div>
              </div>

              <div style={styles.settingGroup}>
                <h3 style={styles.groupTitle}>AI Features</h3>
                <div style={styles.settingCard}>
                  <div style={styles.settingInfo}>
                    <div style={styles.settingTitle}>Groq Whisper API Key</div>
                    <div style={styles.settingDesc}>Required for transcription (Groq Whisper)</div>
                  </div>
                  <input
                    type="password"
                    style={styles.settingInput}
                    value={apiKey}
                    onChange={(e) => {
                      setApiKey(e.target.value)
                      saveSettings({ apiKey: e.target.value })
                    }}
                    placeholder="gsk_..."
                  />
                </div>
                <div style={styles.settingCard}>
                  <div style={styles.settingInfo}>
                    <div style={styles.settingTitle}>OpenRouter API Key</div>
                    <div style={styles.settingDesc}>For summaries (uses Claude, cheaper than OpenAI)</div>
                  </div>
                  <input
                    type="password"
                    style={styles.settingInput}
                    value={openRouterKey}
                    onChange={(e) => {
                      setOpenRouterKey(e.target.value)
                      saveSettings({ openRouterKey: e.target.value })
                    }}
                    placeholder="sk-or-..."
                  />
                </div>
              </div>

              <div style={styles.settingGroup}>
                <h3 style={styles.groupTitle}>Sharing</h3>
                <div style={styles.settingCard}>
                  <div style={styles.settingInfo}>
                    <div style={styles.settingTitle}>Upload Secret</div>
                    <div style={styles.settingDesc}>For sharing videos to screencast2.com</div>
                  </div>
                  <input
                    type="password"
                    style={styles.settingInput}
                    value={uploadSecret}
                    onChange={(e) => {
                      setUploadSecret(e.target.value)
                      saveSettings({ uploadSecret: e.target.value })
                    }}
                    placeholder="sc2-..."
                  />
                </div>
              </div>

            </div>
          )}

          {settingsTab === 'encoding' && (
            <div style={styles.settingsContainer}>
              <div style={styles.settingGroup}>
                <h3 style={styles.groupTitle}>Hardware Acceleration</h3>
                <p style={{ color: '#888', fontSize: 13, marginBottom: 16 }}>
                  Hardware encoders use your GPU for fast encoding with minimal CPU usage.
                  This affects both recording and video imports.
                </p>
                <div style={styles.settingCard}>
                  <div style={styles.settingInfo}>
                    <div style={styles.settingTitle}>Detected Encoders</div>
                    <div style={styles.settingDesc}>
                      {availableEncoders.includes('qsv') && '✓ Intel Quick Sync (QSV) available'}
                      {availableEncoders.includes('qsv') && availableEncoders.includes('nvenc') && ' • '}
                      {availableEncoders.includes('nvenc') && '✓ NVIDIA NVENC available'}
                      {!availableEncoders.includes('qsv') && !availableEncoders.includes('nvenc') && '⚠ No GPU encoders detected - using CPU'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <div style={{ ...styles.settingValue, color: availableEncoders.length > 1 ? '#4ade80' : '#f59e0b' }}>
                      {availableEncoders.length - 1} GPU{availableEncoders.length - 1 !== 1 ? 's' : ''}
                    </div>
                    <button
                      onClick={async () => {
                        // Clear cache and re-detect
                        localStorage.removeItem('sc2-encoders-cache')
                        localStorage.removeItem('sc2-encoder-codecs-cache')
                        localStorage.removeItem('sc2-encoders-cache-time')
                        addLog('Re-detecting encoders...')
                        try {
                          const [encoders, codecsMap] = await Promise.all([
                            invoke<string[]>('detect_encoders'),
                            invoke<Record<string, string[]>>('detect_encoder_codecs')
                          ])
                          setAvailableEncoders(encoders)
                          setEncoderCodecs(codecsMap)
                          localStorage.setItem('sc2-encoders-cache', JSON.stringify(encoders))
                          localStorage.setItem('sc2-encoder-codecs-cache', JSON.stringify(codecsMap))
                          localStorage.setItem('sc2-encoders-cache-time', Date.now().toString())
                          addLog(`Available encoders: ${encoders.join(', ')}`)
                        } catch {
                          setAvailableEncoders(['cpu'])
                          setEncoderCodecs({ cpu: ['h264', 'hevc', 'vp9', 'av1'] })
                        }
                      }}
                      style={{
                        background: 'transparent',
                        border: '1px solid #333',
                        borderRadius: 4,
                        color: '#888',
                        padding: '4px 8px',
                        fontSize: 11,
                        cursor: 'pointer'
                      }}
                      title="Refresh encoder detection (e.g., after installing new GPU)"
                    >
                      ↻ Refresh
                    </button>
                  </div>
                </div>
                <div style={styles.settingCard}>
                  <div style={styles.settingInfo}>
                    <div style={styles.settingTitle}>Video Encoder</div>
                    <div style={styles.settingDesc}>
                      Select which encoder to use. Auto will pick the best available.
                    </div>
                  </div>
                  <select
                    style={styles.settingSelect}
                    value={encoder}
                    onChange={(e) => {
                      const val = e.target.value as Encoder
                      setEncoder(val)
                      localStorage.setItem('sc2-encoder', val)
                    }}
                  >
                    <option value="auto">Auto (Recommended)</option>
                    {availableEncoders.includes('qsv') && <option value="qsv">Intel QSV (GPU)</option>}
                    {availableEncoders.includes('nvenc') && <option value="nvenc">NVIDIA NVENC (GPU)</option>}
                                        <option value="cpu">CPU Only (ultrafast)</option>
                  </select>
                </div>
              </div>

              <div style={styles.settingGroup}>
                <h3 style={styles.groupTitle}>Video Format</h3>
                <div style={styles.settingCard}>
                  <div style={styles.settingInfo}>
                    <div style={styles.settingTitle}>Video Codec</div>
                    <div style={styles.settingDesc}>
                      {encoder === 'cpu' || encoder === 'auto'
                        ? 'AV1 = smallest files, VP9 = good compression, MP4 = universal compatibility'
                        : `Showing codecs supported by ${encoder === 'qsv' ? 'Intel QSV' : 'NVIDIA NVENC'}`
                      }
                    </div>
                  </div>
                  <select
                    style={styles.settingSelect}
                    value={codec}
                    onChange={(e) => {
                      const val = e.target.value as Codec
                      setCodec(val)
                      saveSettings({ codec: val })
                    }}
                  >
                    {/* Show codec options based on selected encoder's capabilities */}
                    {(() => {
                      // Get supported codecs for current encoder
                      const supportedCodecs = encoder === 'auto'
                        ? ['h264', 'hevc', 'vp9', 'av1'] // Auto mode: show all, will fallback to CPU if needed
                        : (encoderCodecs[encoder] || ['h264', 'vp9', 'av1'])

                      const options: React.ReactNode[] = []

                      // AV1 - only show if encoder supports it
                      if (supportedCodecs.includes('av1')) {
                        const isHwAccelerated = encoder !== 'cpu' && encoder !== 'auto'
                        options.push(
                          <option key="av1" value="av1">
                            AV1 {isHwAccelerated ? '(GPU accelerated)' : '(Recommended)'}
                          </option>
                        )
                      }

                      // VP9 - only show if encoder supports it (NVENC does NOT support VP9)
                      if (supportedCodecs.includes('vp9')) {
                        const isHwAccelerated = encoder === 'qsv' && encoderCodecs.qsv?.includes('vp9')
                        options.push(
                          <option key="vp9" value="vp9">
                            VP9 {isHwAccelerated ? '(GPU accelerated)' : ''}
                          </option>
                        )
                      }

                      // H.264/MP4 - always available (all hardware encoders support it)
                      if (supportedCodecs.includes('h264')) {
                        const isHwAccelerated = encoder !== 'cpu' && encoder !== 'auto'
                        options.push(
                          <option key="mp4" value="mp4">
                            MP4 (H.264) {isHwAccelerated ? '- GPU accelerated' : '- Universal'}
                          </option>
                        )
                      }

                      return options
                    })()}
                  </select>
                </div>
                {/* Note when using GPU encoder with codec that falls back to software */}
                {encoder !== 'cpu' && encoder !== 'auto' && (
                  (codec === 'av1' && !encoderCodecs[encoder]?.includes('av1')) ||
                  (codec === 'vp9' && !encoderCodecs[encoder]?.includes('vp9'))
                ) && (
                  <div style={{
                    background: '#1e3a5f',
                    border: '1px solid #3b82f6',
                    borderRadius: 6,
                    padding: '12px 16px',
                    marginTop: 12,
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 10
                  }}>
                    <span style={{ color: '#60a5fa', fontSize: 16 }}>ℹ</span>
                    <div style={{ color: '#dbeafe', fontSize: 13, lineHeight: 1.5 }}>
                      Your GPU doesn't support {codec.toUpperCase()} encoding. Recording will use CPU software encoding for this codec.
                    </div>
                  </div>
                )}
                <div style={styles.settingCard}>
                  <div style={styles.settingInfo}>
                    <div style={styles.settingTitle}>Bitrate</div>
                    <div style={styles.settingDesc}>Higher = better quality but larger files</div>
                  </div>
                  <select
                    style={styles.settingSelect}
                    value={bitrate}
                    onChange={(e) => {
                      const val = e.target.value as Bitrate
                      setBitrate(val)
                      saveSettings({ bitrate: val })
                    }}
                  >
                    <option value="500000">0.5 Mbps (Smallest)</option>
                    <option value="1000000">1 Mbps (Recommended)</option>
                    <option value="2000000">2 Mbps</option>
                    <option value="4000000">4 Mbps</option>
                    <option value="8000000">8 Mbps (Highest)</option>
                  </select>
                </div>
              </div>

              <div style={styles.settingGroup}>
                <h3 style={styles.groupTitle}>Audio</h3>
                <div style={styles.settingCard}>
                  <div style={styles.settingInfo}>
                    <div style={styles.settingTitle}>Audio Quality</div>
                    <div style={styles.settingDesc}>Processing filters for microphone audio (FFmpeg recordings)</div>
                  </div>
                  <select
                    style={styles.settingSelect}
                    value={audioQuality}
                    onChange={(e) => {
                      const val = e.target.value as 'basic' | 'enhanced' | 'studio'
                      setAudioQuality(val)
                      localStorage.setItem('sc2-audioquality', val)
                    }}
                  >
                    <option value="basic">Basic (Light filtering)</option>
                    <option value="enhanced">Enhanced (Recommended - Podcast quality)</option>
                    <option value="studio">Studio (Maximum processing)</option>
                  </select>
                </div>
              </div>

              <div style={styles.settingGroup}>
                <h3 style={styles.groupTitle}>About Hardware Encoding</h3>
                <div style={{ color: '#888', fontSize: 13, lineHeight: 1.6 }}>
                  <p style={{ marginBottom: 12 }}>
                    <strong style={{ color: '#fff' }}>Intel Quick Sync (QSV)</strong> - Built into Intel CPUs with integrated graphics.
                    Fast encoding with good quality. Available on most Intel laptops and desktops.
                  </p>
                  <p style={{ marginBottom: 12 }}>
                    <strong style={{ color: '#fff' }}>NVIDIA NVENC</strong> - Dedicated encoding hardware on NVIDIA GPUs.
                    Very fast encoding with excellent quality. Available on GTX 600 series and newer.
                  </p>
                  <p>
                    <strong style={{ color: '#fff' }}>CPU (ultrafast)</strong> - Software encoding using your processor.
                    Uses more CPU but works on any computer. Best for computers without GPU encoders.
                  </p>
                </div>
              </div>
            </div>
          )}

          {settingsTab === 'shortcuts' && (
            <div style={styles.settingsContainer}>
              <div style={styles.settingGroup}>
                <h3 style={styles.groupTitle}>Global Hotkeys</h3>
                <p style={{ color: '#888', fontSize: 13, marginBottom: 16 }}>
                  These shortcuts work anywhere in Windows, even when the app is minimized.
                </p>

                {/* Screen Recording */}
                <h4 style={{ color: '#fff', fontSize: 13, fontWeight: 600, marginBottom: 12, marginTop: 8 }}>Screen Recording (Full Screen)</h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 24 }}>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>Ctrl + Alt + R</div>
                      <div style={styles.settingDesc}>Start/Stop full-screen recording (FFmpeg)</div>
                    </div>
                    <span style={{ color: '#ff6b6b', fontSize: 12, fontFamily: 'monospace', padding: '2px 8px', background: 'rgba(255,107,107,0.15)', borderRadius: 4 }}>Record</span>
                  </div>
                </div>

                {/* Screen Recording - Active Window */}
                <h4 style={{ color: '#fff', fontSize: 13, fontWeight: 600, marginBottom: 12 }}>Screen Recording (Active Window)</h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 24 }}>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>Ctrl + Alt + Shift + R</div>
                      <div style={styles.settingDesc}>Start/Stop window recording (FFmpeg)</div>
                    </div>
                    <span style={{ color: '#ff6b6b', fontSize: 12, fontFamily: 'monospace', padding: '2px 8px', background: 'rgba(255,107,107,0.15)', borderRadius: 4 }}>Record</span>
                  </div>
                </div>

                {/* Screenshots - Full Screen */}
                <h4 style={{ color: '#fff', fontSize: 13, fontWeight: 600, marginBottom: 12 }}>Screenshots (Full Screen)</h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 24 }}>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>Ctrl + Alt + S</div>
                      <div style={styles.settingDesc}>Capture → Upload → Copy URL to clipboard</div>
                    </div>
                    <span style={{ color: '#4a9eff', fontSize: 12, fontFamily: 'monospace', padding: '2px 8px', background: 'rgba(74,158,255,0.15)', borderRadius: 4 }}>→ URL</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>Ctrl + Alt + D</div>
                      <div style={styles.settingDesc}>Capture → Open in editor</div>
                    </div>
                    <span style={{ color: '#a78bfa', fontSize: 12, fontFamily: 'monospace', padding: '2px 8px', background: 'rgba(167,139,250,0.15)', borderRadius: 4 }}>→ Editor</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>Ctrl + Alt + F</div>
                      <div style={styles.settingDesc}>Capture → Copy image file to clipboard</div>
                    </div>
                    <span style={{ color: '#34d399', fontSize: 12, fontFamily: 'monospace', padding: '2px 8px', background: 'rgba(52,211,153,0.15)', borderRadius: 4 }}>→ File</span>
                  </div>
                </div>

                {/* Screenshots - Region Selection */}
                <h4 style={{ color: '#fff', fontSize: 13, fontWeight: 600, marginBottom: 12 }}>Screenshots (Region Selection)</h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 24 }}>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>Ctrl + Alt + A</div>
                      <div style={styles.settingDesc}>Select area → Capture region → Upload → Copy URL</div>
                    </div>
                    <span style={{ color: '#f59e0b', fontSize: 12, fontFamily: 'monospace', padding: '2px 8px', background: 'rgba(245,158,11,0.15)', borderRadius: 4 }}>→ Region</span>
                  </div>
                </div>

                {/* Screenshots - Active Window */}
                <h4 style={{ color: '#fff', fontSize: 13, fontWeight: 600, marginBottom: 12 }}>Screenshots (Active Window)</h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>Ctrl + Alt + Q</div>
                      <div style={styles.settingDesc}>Capture window → Upload → Copy URL to clipboard</div>
                    </div>
                    <span style={{ color: '#4a9eff', fontSize: 12, fontFamily: 'monospace', padding: '2px 8px', background: 'rgba(74,158,255,0.15)', borderRadius: 4 }}>→ URL</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>Ctrl + Alt + W</div>
                      <div style={styles.settingDesc}>Capture window → Open in editor</div>
                    </div>
                    <span style={{ color: '#a78bfa', fontSize: 12, fontFamily: 'monospace', padding: '2px 8px', background: 'rgba(167,139,250,0.15)', borderRadius: 4 }}>→ Editor</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>Ctrl + Alt + E</div>
                      <div style={styles.settingDesc}>Capture window → Copy image file to clipboard</div>
                    </div>
                    <span style={{ color: '#34d399', fontSize: 12, fontFamily: 'monospace', padding: '2px 8px', background: 'rgba(52,211,153,0.15)', borderRadius: 4 }}>→ File</span>
                  </div>
                </div>
              </div>

              <div style={styles.settingGroup}>
                <h3 style={styles.groupTitle}>Main View</h3>
                <p style={{ color: '#888', fontSize: 13, marginBottom: 16 }}>
                  Keyboard shortcuts for navigating the main screen.
                </p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>? (Shift + /)</div>
                      <div style={styles.settingDesc}>Show this keyboard shortcuts help</div>
                    </div>
                    <span style={{ color: '#4a9eff', fontFamily: 'monospace' }}>HELP</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>Ctrl + ,</div>
                      <div style={styles.settingDesc}>Open Settings</div>
                    </div>
                    <span style={{ color: '#4a9eff', fontFamily: 'monospace' }}>Settings</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>Alt + 1</div>
                      <div style={styles.settingDesc}>Switch to Screencasts tab</div>
                    </div>
                    <span style={{ color: '#888', fontFamily: 'monospace' }}>Switch</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>Alt + 2</div>
                      <div style={styles.settingDesc}>Switch to Screenshots tab</div>
                    </div>
                    <span style={{ color: '#888', fontFamily: 'monospace' }}>Switch</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>j / k</div>
                      <div style={styles.settingDesc}>Navigate to next / previous item</div>
                    </div>
                    <span style={{ color: '#888', fontFamily: 'monospace' }}>Navigate</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>Enter</div>
                      <div style={styles.settingDesc}>Open focused item (video detail or screenshot)</div>
                    </div>
                    <span style={{ color: '#888', fontFamily: 'monospace' }}>Open</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>F</div>
                      <div style={styles.settingDesc}>Copy focused item file to clipboard</div>
                    </div>
                    <span style={{ color: '#4a9eff', fontFamily: 'monospace' }}>Copy File</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>Ctrl + Tab</div>
                      <div style={styles.settingDesc}>Toggle between Screencasts and Screenshots tabs</div>
                    </div>
                    <span style={{ color: '#888', fontFamily: 'monospace' }}>Switch Tab</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>Ctrl + Shift + Tab</div>
                      <div style={styles.settingDesc}>Toggle between Screencasts and Screenshots tabs (reverse)</div>
                    </div>
                    <span style={{ color: '#888', fontFamily: 'monospace' }}>Switch Tab</span>
                  </div>
                </div>
              </div>

              <div style={styles.settingGroup}>
                <h3 style={styles.groupTitle}>Videos Grid View</h3>
                <p style={{ color: '#888', fontSize: 13, marginBottom: 16 }}>
                  Keyboard shortcuts when viewing video cards. Focus a video card first.
                </p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>C</div>
                      <div style={styles.settingDesc}>Copy video URL to clipboard</div>
                    </div>
                    <span style={{ color: '#888', fontFamily: 'monospace' }}>Copy URL</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>F</div>
                      <div style={styles.settingDesc}>Copy video file to clipboard</div>
                    </div>
                    <span style={{ color: '#4a9eff', fontFamily: 'monospace' }}>Copy File</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>O</div>
                      <div style={styles.settingDesc}>Open video file in default player</div>
                    </div>
                    <span style={{ color: '#888', fontFamily: 'monospace' }}>Open File</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>Delete</div>
                      <div style={styles.settingDesc}>Delete video everywhere (local + Cloudflare)</div>
                    </div>
                    <span style={{ color: '#888', fontFamily: 'monospace' }}>Delete</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>Enter</div>
                      <div style={styles.settingDesc}>Open video in detail view</div>
                    </div>
                    <span style={{ color: '#888', fontFamily: 'monospace' }}>Open</span>
                  </div>
                </div>
              </div>

              <div style={styles.settingGroup}>
                <h3 style={styles.groupTitle}>Screenshots View</h3>
                <p style={{ color: '#888', fontSize: 13, marginBottom: 16 }}>
                  Keyboard shortcuts when viewing screenshots. Focus a screenshot card first.
                </p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>C</div>
                      <div style={styles.settingDesc}>Copy screenshot URL to clipboard</div>
                    </div>
                    <span style={{ color: '#888', fontFamily: 'monospace' }}>Copy URL</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>F</div>
                      <div style={styles.settingDesc}>Copy screenshot image file to clipboard</div>
                    </div>
                    <span style={{ color: '#4a9eff', fontFamily: 'monospace' }}>Copy File</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>O</div>
                      <div style={styles.settingDesc}>Open screenshot file in default viewer</div>
                    </div>
                    <span style={{ color: '#888', fontFamily: 'monospace' }}>Open File</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>E</div>
                      <div style={styles.settingDesc}>Open screenshot in editor</div>
                    </div>
                    <span style={{ color: '#888', fontFamily: 'monospace' }}>Edit</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>Delete</div>
                      <div style={styles.settingDesc}>Delete screenshot everywhere (local + Cloudflare)</div>
                    </div>
                    <span style={{ color: '#888', fontFamily: 'monospace' }}>Delete</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>Enter</div>
                      <div style={styles.settingDesc}>Open screenshot URL in browser</div>
                    </div>
                    <span style={{ color: '#888', fontFamily: 'monospace' }}>Open URL</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>Tab</div>
                      <div style={styles.settingDesc}>Navigate between screenshot cards</div>
                    </div>
                    <span style={{ color: '#888', fontFamily: 'monospace' }}>Navigate</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>Escape</div>
                      <div style={styles.settingDesc}>Return to main screen</div>
                    </div>
                    <span style={{ color: '#888', fontFamily: 'monospace' }}>Back</span>
                  </div>
                </div>
              </div>

              <div style={styles.settingGroup}>
                <h3 style={styles.groupTitle}>Settings View</h3>
                <p style={{ color: '#888', fontSize: 13, marginBottom: 16 }}>
                  Keyboard shortcuts when in Settings.
                </p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>j / k</div>
                      <div style={styles.settingDesc}>Navigate to next / previous settings tab</div>
                    </div>
                    <span style={{ color: '#888', fontFamily: 'monospace' }}>Navigate</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>Escape</div>
                      <div style={styles.settingDesc}>Return to main view</div>
                    </div>
                    <span style={{ color: '#888', fontFamily: 'monospace' }}>Back</span>
                  </div>
                </div>
              </div>

              <div style={styles.settingGroup}>
                <h3 style={styles.groupTitle}>Video Detail View (YouTube-style)</h3>
                <p style={{ color: '#888', fontSize: 13, marginBottom: 16 }}>
                  Keyboard shortcuts when viewing a video. Mirrors YouTube's shortcuts.
                </p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>Space / K</div>
                      <div style={styles.settingDesc}>Play/pause video</div>
                    </div>
                    <span style={{ color: '#888', fontFamily: 'monospace' }}>Play</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>J / L</div>
                      <div style={styles.settingDesc}>Rewind / Forward 10 seconds</div>
                    </div>
                    <span style={{ color: '#888', fontFamily: 'monospace' }}>Seek</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>← / →</div>
                      <div style={styles.settingDesc}>Rewind / Forward 5 seconds</div>
                    </div>
                    <span style={{ color: '#888', fontFamily: 'monospace' }}>Seek</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>↑ / ↓</div>
                      <div style={styles.settingDesc}>Volume up / down 10%</div>
                    </div>
                    <span style={{ color: '#888', fontFamily: 'monospace' }}>Volume</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>M</div>
                      <div style={styles.settingDesc}>Mute / unmute</div>
                    </div>
                    <span style={{ color: '#888', fontFamily: 'monospace' }}>Mute</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>F</div>
                      <div style={styles.settingDesc}>Copy video file to clipboard</div>
                    </div>
                    <span style={{ color: '#4a9eff', fontFamily: 'monospace' }}>Copy File</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>0 - 9</div>
                      <div style={styles.settingDesc}>Seek to 0% - 90% of video</div>
                    </div>
                    <span style={{ color: '#888', fontFamily: 'monospace' }}>Seek %</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>&lt; / &gt;</div>
                      <div style={styles.settingDesc}>Decrease / increase playback speed</div>
                    </div>
                    <span style={{ color: '#888', fontFamily: 'monospace' }}>Speed</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>Ctrl + C</div>
                      <div style={styles.settingDesc}>Copy video file to clipboard</div>
                    </div>
                    <span style={{ color: '#888', fontFamily: 'monospace' }}>Copy File</span>
                  </div>
                  <div style={{ ...styles.settingCard, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={styles.settingTitle}>Escape</div>
                      <div style={styles.settingDesc}>Return to video list</div>
                    </div>
                    <span style={{ color: '#888', fontFamily: 'monospace' }}>Back</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {settingsTab === 'whatsnew' && (
            <div style={styles.changelogContainer}>
              {CHANGELOG.map((release) => (
                <div key={release.version} style={styles.releaseSection}>
                  <div style={styles.releaseHeader}>
                    <span style={styles.releaseVersion}>v{release.version}</span>
                    <span style={styles.releaseDate}>{release.date}</span>
                  </div>
                  <div style={styles.changesList}>
                    {release.changes.map((change, i) => (
                      <div key={i} style={styles.changeItem}>
                        <span style={{
                          ...styles.changeType,
                          background: change.type === 'added' ? '#2d5a27' :
                                     change.type === 'fixed' ? '#5a4327' : '#27455a'
                        }}>
                          {change.type}
                        </span>
                        <span style={styles.changeText}>{change.text}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {settingsTab === 'debug' && (
            <div style={styles.debugContainer}>
              <div style={styles.debugHeader}>
                <span>Recent logs (newest first)</span>
                <div style={{display: 'flex', gap: '10px'}}>
                  <button
                    style={styles.clearLogsButton}
                    onClick={openLogFile}
                  >
                    Open File
                  </button>
                  <button
                    style={styles.clearLogsButton}
                    onClick={() => setDebugLogs([])}
                  >
                    Clear
                  </button>
                </div>
              </div>
              <div style={styles.debugLogs}>
                {debugLogs.length === 0 ? (
                  <div style={styles.debugEmpty}>No logs yet. Try uploading to Cloudflare.</div>
                ) : (
                  debugLogs.map((log, i) => (
                    <div key={i} style={styles.debugLogLine}>{log}</div>
                  ))
                )}
              </div>
            </div>
          )}
        </main>
      </div>
    )
  }

  // Main view with recording controls and videos list
  return (
    <div style={styles.mainContainer}>
      {/* Drag-and-drop overlay */}
      {isDraggingFile && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: draggedFileType === 'video' ? 'rgba(0, 112, 243, 0.15)'
            : draggedFileType === 'image' ? 'rgba(16, 185, 129, 0.15)'
            : draggedFileType === 'mixed' ? 'rgba(139, 92, 246, 0.15)'
            : 'rgba(100, 100, 100, 0.15)',
          border: `3px dashed ${
            draggedFileType === 'video' ? '#0070f3'
            : draggedFileType === 'image' ? '#10b981'
            : draggedFileType === 'mixed' ? '#8b5cf6'
            : '#666'
          }`,
          borderRadius: 12,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          pointerEvents: 'none'
        }}>
          <div style={{
            background: theme.bg,
            padding: '24px 48px',
            borderRadius: 12,
            textAlign: 'center',
            boxShadow: '0 8px 32px rgba(0,0,0,0.3)'
          }}>
            <div style={{
              fontSize: 32,
              marginBottom: 8
            }}>
              {draggedFileType === 'video' ? '🎬' : draggedFileType === 'image' ? '🖼️' : draggedFileType === 'mixed' ? '📁' : '❓'}
            </div>
            <div style={{
              fontSize: 16,
              fontWeight: 600,
              color: theme.fg,
              marginBottom: 4
            }}>
              {draggedFileType === 'video' ? 'Drop to import video'
                : draggedFileType === 'image' ? 'Drop to import image'
                : draggedFileType === 'mixed' ? 'Drop to import files'
                : 'Unsupported file type'}
            </div>
            <div style={{
              fontSize: 12,
              color: theme.fgSecondary
            }}>
              {draggedFileType === 'video' ? 'Will compress and add to Videos'
                : draggedFileType === 'image' ? 'Will upload and add to Screenshots'
                : draggedFileType === 'mixed' ? 'Videos → Videos tab, Images → Screenshots tab'
                : 'Only video and image files are supported'}
            </div>
          </div>
        </div>
      )}

      {/* Global styles for animations */}
      <style>{`
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>

      {/* Top bar with recording controls */}
      <div style={styles.topBar}>
        <div style={styles.controlsLeft}>
          {state === 'recording' || state === 'paused' || ffmpegRecording ? (
            <>
              <button
                onClick={ffmpegRecording ? stopQuickRecord : stop}
                style={styles.stopButtonSmall}
              >
                Stop ({String(m).padStart(2,'0')}:{String(s).padStart(2,'0')})
              </button>
              {/* Pause/Resume - works for both browser and FFmpeg recordings */}
              {state === 'paused' ? (
                <button
                  onClick={resumeRecording}
                  style={styles.secondaryButton}
                  title="Resume recording"
                >
                  Resume
                </button>
              ) : (
                <button
                  onClick={pauseRecording}
                  style={styles.secondaryButton}
                  title="Pause recording"
                >
                  Pause
                </button>
              )}
              <button
                onClick={ffmpegRecording ? restartQuickRecord : restartRecording}
                style={styles.secondaryButton}
                title="Discard and start over"
              >
                Restart
              </button>
              <button
                onClick={ffmpegRecording ? cancelQuickRecord : cancelRecording}
                style={styles.cancelButton}
                title="Discard recording"
              >
                Cancel
              </button>
            </>
          ) : (
            <>
              {/* Microphone selector */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginRight: 8 }}>
                <span style={{ fontSize: 13, fontFamily: 'monospace' }}>MIC</span>
                <select
                  value={selectedMic}
                  onChange={(e) => {
                    setSelectedMic(e.target.value)
                    localStorage.setItem('sc2-microphone', e.target.value)
                  }}
                  style={{
                    background: '#1a1a1a',
                    border: '1px solid #333',
                    borderRadius: 6,
                    color: '#fff',
                    padding: '6px 10px',
                    fontSize: 13,
                    minWidth: 150,
                    maxWidth: 200,
                    cursor: 'pointer'
                  }}
                  title="Select microphone for recording"
                >
                  <option value="default">Default Mic</option>
                  <option value="none">No Audio</option>
                  {microphones.filter(m => m.deviceId !== 'default').map(mic => (
                    <option key={mic.deviceId} value={mic.deviceId}>
                      {mic.label || `Microphone ${mic.deviceId.slice(0, 8)}`}
                    </option>
                  ))}
                </select>
              </div>
              <button
                onClick={ffmpegAvailable ? startQuickRecord : start}
                style={styles.recordButtonSmall}
              >
                Record
              </button>
              {ffmpegAvailable && (
                <button onClick={start} style={styles.secondaryButton}>
                  Pick Screen
                </button>
              )}
            </>
          )}
        </div>
        <div style={styles.controlsRight}>
          {mainTab === 'videos' && (
            <>
              {importing && (
                <span style={{ fontSize: 11, color: '#888' }}>
                  {importProgress || 'Importing…'}
                </span>
              )}
              <button
                style={{
                  ...styles.settingsButtonSmall,
                  fontSize: 11,
                  padding: '4px 8px',
                  opacity: importing ? 0.6 : 1,
                  cursor: importing ? 'not-allowed' : 'pointer'
                }}
                onClick={importVideos}
                disabled={importing}
                title="Import and compress existing video files"
              >
                {importing ? 'Importing…' : 'Import'}
              </button>
            </>
          )}
          {(videos.some(v => v.cloudflareUrl && v.path) || screenshots.some(s => s.cloudflareUrl && s.path)) && (
            <button
              style={{...styles.settingsButtonSmall, fontSize: 11, padding: '4px 8px'}}
              onClick={cleanupUploadedFiles}
              title="Delete local files that have been uploaded to Cloudflare (videos + screenshots)"
            >
              Clean Up
            </button>
          )}
          <button
            style={{...styles.settingsButtonSmall, fontSize: 11, padding: '4px 8px'}}
            onClick={() => openUrl('https://screencast2.com/admin')}
            title="Open Screencast2 admin dashboard"
          >
            CF Admin
          </button>
          <button style={{...styles.settingsButtonSmall, fontSize: 11, padding: '4px 8px'}} onClick={() => setView('settings')}>
            Settings
          </button>
        </div>
      </div>

      {/* Tab bar for Videos/Screenshots */}
      <div style={styles.tabBar}>
        <div style={{display: 'flex', alignItems: 'center'}}>
          <div style={styles.tabButtons}>
            <button
              style={{
                ...styles.tabButton,
                ...(mainTab === 'videos' ? styles.tabButtonActive : {})
              }}
              onClick={() => { setMainTab('videos'); setScreenshotsExpanded(false) }}
            >
              Videos
            </button>
            <button
              style={{
                ...styles.tabButton,
                ...(mainTab === 'screenshots' ? styles.tabButtonActive : {})
              }}
              onClick={() => setMainTab('screenshots')}
            >
              Screenshots
            </button>
          </div>
          {/* Inline stats */}
          {(() => {
            const totalSize = videos.reduce((acc, v) => acc + (v.size || 0), 0)
            const formatBytes = (bytes: number) => {
              if (bytes < 1024) return bytes + ' B'
              if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
              if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
              return (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' GB'
            }
            const uploadedVideos = videos.filter(v => v.cloudflareUrl).length
            const uploadedScreenshots = screenshots.filter(s => s.cloudflareUrl).length
            const totalUploaded = uploadedVideos + uploadedScreenshots
            return (
              <span style={{ color: theme.fgTertiary, fontSize: 12, marginLeft: 12 }}>
                {videos.length} vid · {screenshots.length} img · {formatBytes(totalSize)}{totalUploaded > 0 ? ` · ☁ ${totalUploaded}` : ''}
              </span>
            )
          })()}
        </div>
        <button
          style={styles.viewToggleButton}
          onClick={toggleViewMode}
          title={viewMode === 'tile' ? 'Switch to list view' : 'Switch to tile view'}
        >
          {viewMode === 'tile' ? 'List' : 'Grid'}
        </button>
      </div>

      {/* Content area - Videos or Screenshots based on tab */}
      <div style={styles.videosContainer}>
        {mainTab === 'videos' ? (
          // Videos tab content
          videos.length === 0 ? (
            <div style={styles.emptyStateMain}>
              <div style={styles.emptyText}>No recordings yet</div>
              <div style={styles.emptyHint}>
                {ffmpegAvailable
                  ? 'Press Ctrl+Alt+R or click Record to start'
                  : 'Press Ctrl+Shift+R or click Record to start'}
              </div>
            </div>
          ) : viewMode === 'list' ? (
            // List view for videos
            <div style={styles.videoListMain}>
              {groupByDate(videos).map(({ group, items }) => (
                <div key={group}>
                  <div style={styles.dateGroupHeader}>{group}</div>
                  {items.map(video => {
                    const isFocused = video.id === focusedId
                    return (
                    <div
                      key={video.id}
                      data-item-id={video.id}
                      tabIndex={0}
                      style={{
                        ...styles.videoCardMain,
                        ...(isFocused ? { outline: '2px solid #4a9eff', outlineOffset: -2 } : {})
                      }}
                      onClick={() => setSelectedVideo(video)}
                      onKeyDown={async (e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          setSelectedVideo(video)
                        } else if ((e.key === 'f' || e.key === 'F') && video.path) {
                          e.preventDefault()
                          try {
                            await invoke('copy_file_to_clipboard', { path: video.path })
                            addLog('Video file copied to clipboard!')
                            playSound('stop')
                          } catch (err) {
                            addLog(`Failed to copy file: ${err}`)
                          }
                        } else if ((e.key === 'c' || e.key === 'C') && video.cloudflareUrl) {
                          e.preventDefault()
                          try {
                            await navigator.clipboard.writeText(video.cloudflareUrl)
                            addLog('Video URL copied!')
                          } catch (err) {
                            addLog(`Failed to copy URL: ${err}`)
                          }
                        } else if ((e.key === 'o' || e.key === 'O') && video.path) {
                          e.preventDefault()
                          try {
                            await invoke('open_file', { path: video.path })
                            addLog('Video opened')
                          } catch (err) {
                            addLog(`Failed to open video: ${err}`)
                          }
                        } else if ((e.key === 'e' || e.key === 'E') && video.path) {
                          e.preventDefault()
                          setEditingVideo(video)
                        } else if (e.key === 'Delete') {
                          e.preventDefault()
                          deleteVideoEverywhere(video)
                        }
                      }}
                    >
                      <div style={{...styles.videoThumbnailMain, overflow: 'hidden'}}>
                        {video.path || video.tempPath ? (
                          <video
                            src={convertFileSrc(video.tempPath || video.path)}
                            style={{
                              width: '100%',
                              height: '100%',
                              objectFit: 'cover'
                            }}
                            muted
                            preload="metadata"
                          />
                        ) : video.cloudflareUrl ? (
                          <video
                            src={video.cloudflareUrl.replace('screencast2.com/', 'screencast2.com/video/')}
                            style={{
                              width: '100%',
                              height: '100%',
                              objectFit: 'cover'
                            }}
                            muted
                            preload="metadata"
                          />
                        ) : (
                          <span style={{ color: '#444', fontSize: 10 }}>No preview</span>
                        )}
                        <span style={styles.videoDuration}>{formatDuration(video.duration)}</span>
                      </div>
                      <div style={styles.videoInfoMain}>
                        <div style={styles.videoNameMain}>{video.customName || video.filename}</div>
                        <div style={styles.videoMetaMain}>
                          {formatDate(video.date)} • {formatSize(video.size)}
                          {video.transcript && ' • Transcribed'}
                        </div>
                      </div>
                      <div style={styles.videoActionsMain}>
                        {video.compressing && (
                          <span style={{...styles.cloudflaredBadge, background: '#f59e0b', color: '#000'}} title="Compressing video for smaller file size...">
                            Compressing...
                          </span>
                        )}
                        {video.cloudflareUrl && (
                          <span style={styles.cloudflaredBadge} title="Shared to Cloudflare">CF</span>
                        )}
                        {!video.path && video.cloudflareUrl && (
                          <span style={{...styles.cloudflaredBadge, background: '#333', color: '#888'}} title="Local file cleaned up">Cloud only</span>
                        )}
                        {video.path && (
                          <>
                            <button
                              style={styles.actionIconButton}
                              onClick={(e) => { e.stopPropagation(); openVideo(video); }}
                              title="Open File"
                            >
                              Open
                            </button>
                            <button
                              style={styles.actionIconButton}
                              onClick={async (e) => {
                                e.stopPropagation();
                                try {
                                  await invoke('copy_file_to_clipboard', { path: video.path });
                                  addLog('File copied to clipboard!');
                                } catch (err) {
                                  addLog(`Failed to copy file: ${err}`);
                                }
                              }}
                              title="Copy File"
                            >
                              Copy
                            </button>
                            <button
                              style={{...styles.actionIconButton, color: '#4a9eff'}}
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingVideo(video);
                              }}
                              title="Edit Video (E)"
                            >
                              Edit
                            </button>
                          </>
                        )}
                        {video.cloudflareUrl && (
                          <button
                            style={styles.actionIconButton}
                            onClick={async (e) => {
                              e.stopPropagation();
                              try {
                                await navigator.clipboard.writeText(video.cloudflareUrl!);
                                addLog('Link copied to clipboard!');
                              } catch (err) {
                                addLog(`Failed to copy link: ${err}`);
                              }
                            }}
                            title="Copy Link"
                          >
                            Link
                          </button>
                        )}
                        <button
                          style={{...styles.actionIconButton, ...(uploading ? styles.actionIconButtonDisabled : {})}}
                          onClick={(e) => { e.stopPropagation(); uploadToCloudflare(video); }}
                          disabled={uploading}
                          title={video.cloudflareUrl ? 'Re-share to Cloudflare' : 'Share to Cloudflare'}
                        >
                          Cloud
                        </button>
                        <button
                          style={{...styles.actionIconButton, ...styles.actionIconButtonDelete}}
                          onClick={(e) => { e.stopPropagation(); deleteVideoEverywhere(video); }}
                          title="Delete Everywhere (Del)"
                          aria-label="Delete video from local and cloud"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                    )
                  })}
                </div>
              ))}
            </div>
          ) : (
            // Tile view for videos
            <div>
              {groupByDate(videos).map(({ group, items }) => (
                <div key={group} style={{ marginBottom: 24 }}>
                  <div style={styles.dateGroupHeader}>{group}</div>
                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
                    gap: 16,
                  }}>
                    {items.map(video => {
                      const isFocused = video.id === focusedId
                      return (
                      <div
                        key={video.id}
                        data-item-id={video.id}
                        tabIndex={0}
                        style={{
                          background: '#0a0a0a',
                          border: `2px solid ${isFocused ? '#4a9eff' : '#222'}`,
                          borderRadius: 8,
                          overflow: 'hidden',
                          cursor: 'pointer',
                          transition: 'border-color 0.2s, transform 0.2s',
                        }}
                        onMouseEnter={(e) => {
                          if (!isFocused) e.currentTarget.style.borderColor = '#444'
                          e.currentTarget.style.transform = 'translateY(-2px)'
                        }}
                        onMouseLeave={(e) => {
                          if (!isFocused) e.currentTarget.style.borderColor = '#222'
                          e.currentTarget.style.transform = 'translateY(0)'
                        }}
                        onFocus={(e) => {
                          if (!isFocused) e.currentTarget.style.borderColor = '#444'
                          e.currentTarget.style.transform = 'translateY(-2px)'
                        }}
                        onBlur={(e) => {
                          if (!isFocused) e.currentTarget.style.borderColor = '#222'
                          e.currentTarget.style.transform = 'translateY(0)'
                        }}
                        onClick={() => setSelectedVideo(video)}
                        onKeyDown={async (e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            setSelectedVideo(video)
                          } else if ((e.key === 'f' || e.key === 'F') && video.path) {
                            e.preventDefault()
                            try {
                              await invoke('copy_file_to_clipboard', { path: video.path })
                              addLog('Video file copied to clipboard!')
                              playSound('stop')
                            } catch (err) {
                              addLog(`Failed to copy file: ${err}`)
                            }
                          } else if ((e.key === 'c' || e.key === 'C') && video.cloudflareUrl) {
                            e.preventDefault()
                            try {
                              await navigator.clipboard.writeText(video.cloudflareUrl)
                              addLog('Video URL copied!')
                            } catch (err) {
                              addLog(`Failed to copy URL: ${err}`)
                            }
                          } else if ((e.key === 'o' || e.key === 'O') && video.path) {
                            e.preventDefault()
                            try {
                              await invoke('open_file', { path: video.path })
                              addLog('Video opened')
                            } catch (err) {
                              addLog(`Failed to open video: ${err}`)
                            }
                          } else if ((e.key === 'e' || e.key === 'E') && video.path) {
                            e.preventDefault()
                            setEditingVideo(video)
                          } else if (e.key === 'Delete') {
                            e.preventDefault()
                            deleteVideoEverywhere(video)
                          }
                        }}
                      >
                        {/* Thumbnail */}
                        <div style={{
                          width: '100%',
                          height: 160,
                          background: '#111',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          position: 'relative',
                          overflow: 'hidden'
                        }}>
                          {video.path || video.tempPath ? (
                            <video
                              src={convertFileSrc(video.tempPath || video.path)}
                              style={{
                                width: '100%',
                                height: '100%',
                                objectFit: 'cover'
                              }}
                              muted
                              preload="metadata"
                            />
                          ) : video.cloudflareUrl ? (
                            <video
                              src={video.cloudflareUrl.replace('screencast2.com/', 'screencast2.com/video/')}
                              style={{
                                width: '100%',
                                height: '100%',
                                objectFit: 'cover'
                              }}
                              muted
                              preload="metadata"
                            />
                          ) : (
                            <span style={{ color: '#444', fontSize: 16 }}>No preview</span>
                          )}
                          <div style={{
                            position: 'absolute',
                            bottom: 8,
                            right: 8,
                            background: 'rgba(0,0,0,0.8)',
                            padding: '2px 6px',
                            borderRadius: 4,
                            color: '#fff',
                            fontSize: 11,
                            fontWeight: 500
                          }}>
                            {formatDuration(video.duration)}
                          </div>
                          {video.cloudflareUrl && (
                            <div style={{
                              position: 'absolute',
                              top: 8,
                              right: 8,
                              background: 'rgba(0,0,0,0.8)',
                              padding: '4px 8px',
                              borderRadius: 4,
                              color: '#4a9eff',
                              fontSize: 11,
                              fontWeight: 500
                            }}>
                              {video.path ? 'Uploaded' : 'Cloud only'}
                            </div>
                          )}
                          {video.compressing && (
                            <div style={{
                              position: 'absolute',
                              top: 8,
                              left: 8,
                              background: '#f59e0b',
                              padding: '4px 8px',
                              borderRadius: 4,
                              color: '#000',
                              fontSize: 11,
                              fontWeight: 500
                            }}>
                              Compressing...
                            </div>
                          )}
                        </div>

                        {/* Info */}
                        <div style={{ padding: 12 }}>
                          <div style={{
                            color: '#fff',
                            fontSize: 13,
                            fontWeight: 500,
                            marginBottom: 4,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap'
                          }}>
                            {video.customName || video.filename}
                          </div>
                          <div style={{
                            color: '#888',
                            fontSize: 12,
                            marginBottom: 8
                          }}>
                            {formatDate(video.date)} • {formatSize(video.size)}
                            {video.transcript && ' • Transcribed'}
                          </div>

                          {/* Action buttons */}
                          <div style={{ display: 'flex', gap: 8 }}>
                            {video.cloudflareUrl && (
                              <button
                                style={styles.actionIconButton}
                                onClick={async (e) => {
                                  e.stopPropagation()
                                  try {
                                    await navigator.clipboard.writeText(video.cloudflareUrl!)
                                    addLog('Video URL copied!')
                                  } catch (err) {
                                    addLog(`Failed to copy URL: ${err}`)
                                  }
                                }}
                                title="Copy URL (C)"
                              >
                                Link
                              </button>
                            )}
                            {video.cloudflareUrl && (
                              <button
                                style={{...styles.actionIconButton, color: '#F6821F'}}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  window.open(video.cloudflareUrl, '_blank')
                                }}
                                title="Open in Cloudflare"
                              >
                                Cloud
                              </button>
                            )}
                            {video.path && (
                              <button
                                style={{...styles.actionIconButton, color: '#4a9eff'}}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  openVideo(video)
                                }}
                                title="Open in Player (O)"
                              >
                                Play
                              </button>
                            )}
                            {video.path && (
                              <button
                                style={styles.actionIconButton}
                                onClick={async (e) => {
                                  e.stopPropagation()
                                  try {
                                    await invoke('copy_file_to_clipboard', { path: video.path })
                                    addLog('Video file copied to clipboard!')
                                    playSound('stop')
                                  } catch (err) {
                                    addLog(`Failed to copy file: ${err}`)
                                  }
                                }}
                                title="Copy File (F)"
                              >
                                Copy
                              </button>
                            )}
                            {video.path && (
                              <button
                                style={{...styles.actionIconButton, color: '#4a9eff'}}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setEditingVideo(video)
                                }}
                                title="Edit Video (E)"
                              >
                                Edit
                              </button>
                            )}
                            <button
                              style={{...styles.actionIconButton, ...styles.actionIconButtonDelete}}
                              onClick={(e) => {
                                e.stopPropagation()
                                deleteVideoEverywhere(video)
                              }}
                              title="Delete Everywhere (Del)"
                              aria-label="Delete video from local and cloud"
                            >
                              ×
                            </button>
                          </div>
                        </div>
                      </div>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          )
        ) : (
          // Screenshots tab content
          (() => {
            const SCREENSHOT_LIMIT = 30
            const displayedScreenshots = screenshotsExpanded ? screenshots : screenshots.slice(0, SCREENSHOT_LIMIT)
            const hiddenCount = screenshots.length - SCREENSHOT_LIMIT
            const showExpander = !screenshotsExpanded && hiddenCount > 0

            return screenshots.length === 0 ? (
            <div style={styles.emptyStateMain}>
              <div style={styles.emptyText}>No screenshots yet</div>
              <div style={styles.emptyHint}>Press Ctrl+Alt+S to capture screenshot</div>
            </div>
          ) : viewMode === 'list' ? (
            // List view for screenshots
            <div style={styles.videoListMain}>
              {groupByDate(displayedScreenshots).map(({ group, items }) => (
                <div key={group}>
                  <div style={styles.dateGroupHeader}>{group}</div>
                  {items.map(screenshot => {
                    const isFocused = screenshot.id === focusedId
                    return (
                    <div
                      key={screenshot.id}
                      data-item-id={screenshot.id}
                      style={{
                        ...styles.videoCardMain,
                        ...(isFocused ? { outline: '2px solid #4a9eff', outlineOffset: -2 } : {})
                      }}
                      onClick={() => setSelectedScreenshot(screenshot)}
                    >
                      <div style={{
                        width: 72,
                        height: 40,
                        background: '#111',
                        borderRadius: 4,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        overflow: 'hidden',
                        flexShrink: 0,
                      }}>
                        {screenshot.path ? (
                          <img
                            src={`${convertFileSrc(screenshot.path)}${screenshot.lastModified ? `?v=${screenshot.lastModified}` : ''}`}
                            alt={screenshot.filename}
                            style={{
                              width: '100%',
                              height: '100%',
                              objectFit: 'cover'
                            }}
                          />
                        ) : screenshot.cloudflareUrl ? (
                          <img
                            src={screenshot.cloudflareUrl}
                            alt={screenshot.filename}
                            style={{
                              width: '100%',
                              height: '100%',
                              objectFit: 'cover'
                            }}
                            loading="lazy"
                          />
                        ) : (
                          <span style={{ color: '#666', fontSize: 12 }}>IMG</span>
                        )}
                      </div>
                      <div style={styles.videoInfoMain}>
                        <div style={styles.videoNameMain}>
                          {screenshot.analyzing ? 'Analyzing…' : (screenshot.title || screenshot.filename)}
                        </div>
                        <div style={styles.videoMetaMain}>
                          {formatDate(screenshot.date)} • {formatSize(screenshot.size)}
                          {screenshot.title && ` • ${screenshot.filename}`}
                        </div>
                      </div>
                      <div style={styles.videoActionsMain}>
                        {!screenshot.path && screenshot.cloudflareUrl && (
                          <span style={{...styles.cloudflaredBadge, background: '#333', color: '#888'}} title="Local file cleaned up">Cloud only</span>
                        )}
                        {screenshot.cloudflareUrl && (
                          <button
                            style={styles.actionIconButton}
                            onClick={async (e) => {
                              e.stopPropagation()
                              try {
                                await navigator.clipboard.writeText(screenshot.cloudflareUrl!)
                                addLog('Screenshot URL copied!')
                              } catch (err) {
                                addLog(`Failed to copy URL: ${err}`)
                              }
                            }}
                            title="Copy URL (C)"
                          >
                            Link
                          </button>
                        )}
                        {screenshot.cloudflareUrl && (
                          <button
                            style={{...styles.actionIconButton, color: '#F6821F'}}
                            onClick={(e) => {
                              e.stopPropagation()
                              window.open(screenshot.cloudflareUrl, '_blank')
                            }}
                            title="Open in Cloudflare"
                          >
                            Cloud
                          </button>
                        )}
                        {(screenshot.path || screenshot.cloudflareUrl) && (
                          <button
                            style={{...styles.actionIconButton, color: '#4a9eff'}}
                            onClick={(e) => {
                              e.stopPropagation()
                              setEditingScreenshot(screenshot)
                            }}
                            title="Edit Screenshot (E)"
                          >
                            Edit
                          </button>
                        )}
                        {screenshot.path && (
                          <button
                            style={styles.actionIconButton}
                            onClick={async (e) => {
                              e.stopPropagation()
                              try {
                                await invoke('copy_file_to_clipboard', { path: screenshot.path })
                                addLog('Screenshot file copied to clipboard!')
                                playSound('stop')
                              } catch (err) {
                                addLog(`Failed to copy file: ${err}`)
                              }
                            }}
                            title="Copy File (F)"
                          >
                            Copy
                          </button>
                        )}
                        <button
                          style={{...styles.actionIconButton, ...styles.actionIconButtonDelete}}
                          onClick={(e) => {
                            e.stopPropagation()
                            deleteScreenshotEverywhere(screenshot)
                          }}
                          title="Delete Everywhere (Del)"
                          aria-label="Delete screenshot from local and cloud"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                    )
                  })}
                </div>
              ))}
              {/* Show more / Admin link section */}
              {showExpander && (
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 16,
                  padding: '24px 0',
                  borderTop: '1px solid #222',
                  marginTop: 16
                }}>
                  <button
                    style={{
                      background: '#1a1a1a',
                      border: '1px solid #333',
                      borderRadius: 6,
                      padding: '10px 20px',
                      color: '#fff',
                      fontSize: 13,
                      cursor: 'pointer'
                    }}
                    onClick={() => setScreenshotsExpanded(true)}
                  >
                    Show {hiddenCount} more screenshots
                  </button>
                  <span style={{ color: '#666' }}>or</span>
                  <button
                    style={{
                      background: 'transparent',
                      border: '1px solid #333',
                      borderRadius: 6,
                      padding: '10px 20px',
                      color: '#4a9eff',
                      fontSize: 13,
                      cursor: 'pointer'
                    }}
                    onClick={() => openUrl('https://screencast2.com/admin')}
                  >
                    View all in Admin
                  </button>
                </div>
              )}
            </div>
          ) : (
            // Tile view for screenshots
            <div>
              {groupByDate(displayedScreenshots).map(({ group, items }) => (
                <div key={group} style={{ marginBottom: 24 }}>
                  <div style={styles.dateGroupHeader}>{group}</div>
                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
                    gap: 16,
                  }}>
                    {items.map(screenshot => {
                      const isFocused = screenshot.id === focusedId
                      return (
                      <div
                        key={screenshot.id}
                        data-item-id={screenshot.id}
                        tabIndex={0}
                        style={{
                          background: '#0a0a0a',
                          border: `2px solid ${isFocused ? '#4a9eff' : '#222'}`,
                          borderRadius: 8,
                          overflow: 'hidden',
                          cursor: 'pointer',
                          transition: 'border-color 0.2s, transform 0.2s',
                        }}
                        onMouseEnter={(e) => {
                          if (!isFocused) e.currentTarget.style.borderColor = '#444'
                          e.currentTarget.style.transform = 'translateY(-2px)'
                        }}
                        onMouseLeave={(e) => {
                          if (!isFocused) e.currentTarget.style.borderColor = '#222'
                          e.currentTarget.style.transform = 'translateY(0)'
                        }}
                        onFocus={(e) => {
                          if (!isFocused) e.currentTarget.style.borderColor = '#444'
                          e.currentTarget.style.transform = 'translateY(-2px)'
                        }}
                        onBlur={(e) => {
                          if (!isFocused) e.currentTarget.style.borderColor = '#222'
                          e.currentTarget.style.transform = 'translateY(0)'
                        }}
                        onClick={() => setSelectedScreenshot(screenshot)}
                        onKeyDown={async (e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            setSelectedScreenshot(screenshot)
                          } else if ((e.key === 'c' || e.key === 'C') && screenshot.cloudflareUrl) {
                            e.preventDefault()
                            try {
                              await navigator.clipboard.writeText(screenshot.cloudflareUrl)
                              addLog('Screenshot URL copied!')
                            } catch (err) {
                              addLog(`Failed to copy URL: ${err}`)
                            }
                          } else if ((e.key === 'o' || e.key === 'O') && screenshot.path) {
                            e.preventDefault()
                            try {
                              await invoke('open_file', { path: screenshot.path })
                              addLog('Screenshot opened')
                            } catch (err) {
                              addLog(`Failed to open screenshot: ${err}`)
                            }
                          } else if ((e.key === 'f' || e.key === 'F') && screenshot.path) {
                            e.preventDefault()
                            try {
                              await invoke('copy_file_to_clipboard', { path: screenshot.path })
                              addLog('Screenshot file copied to clipboard!')
                              playSound('stop')
                            } catch (err) {
                              addLog(`Failed to copy file: ${err}`)
                            }
                          } else if ((e.key === 'e' || e.key === 'E') && (screenshot.path || screenshot.cloudflareUrl)) {
                            e.preventDefault()
                            setEditingScreenshot(screenshot)
                          } else if (e.key === 'Delete') {
                            e.preventDefault()
                            deleteScreenshotEverywhere(screenshot)
                          }
                        }}
                      >
                        {/* Thumbnail */}
                        <div style={{
                          width: '100%',
                          height: 160,
                          background: '#000',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          overflow: 'hidden',
                          position: 'relative'
                        }}>
                          {screenshot.path ? (
                            <img
                              src={`${convertFileSrc(screenshot.path)}${screenshot.lastModified ? `?v=${screenshot.lastModified}` : ''}`}
                              alt={screenshot.filename}
                              style={{
                                width: '100%',
                                height: '100%',
                                objectFit: 'contain'
                              }}
                            />
                          ) : screenshot.cloudflareUrl ? (
                            <img
                              src={screenshot.cloudflareUrl}
                              alt={screenshot.filename}
                              style={{
                                width: '100%',
                                height: '100%',
                                objectFit: 'contain'
                              }}
                              loading="lazy"
                            />
                          ) : (
                            <span style={{ color: '#666', fontSize: 16 }}>No preview</span>
                          )}
                          {screenshot.cloudflareUrl && (
                            <div style={{
                              position: 'absolute',
                              top: 8,
                              right: 8,
                              background: 'rgba(0,0,0,0.8)',
                              padding: '4px 8px',
                              borderRadius: 4,
                              color: '#4a9eff',
                              fontSize: 11,
                              fontWeight: 500
                            }}>
                              {screenshot.path ? 'Uploaded' : 'Cloud only'}
                            </div>
                          )}
                        </div>

                        {/* Info */}
                        <div style={{ padding: 12 }}>
                          <div style={{
                            color: '#fff',
                            fontSize: 13,
                            fontWeight: 500,
                            marginBottom: 4,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap'
                          }}>
                            {screenshot.analyzing ? 'Analyzing…' : (screenshot.title || screenshot.filename)}
                          </div>
                          <div style={{
                            color: '#888',
                            fontSize: 12,
                            marginBottom: 8
                          }}>
                            {formatDate(screenshot.date)} • {formatSize(screenshot.size)}
                            {screenshot.title && <span style={{ color: '#666' }}> • {screenshot.filename}</span>}
                          </div>

                          {/* Action buttons */}
                          <div style={{ display: 'flex', gap: 8 }}>
                            {screenshot.cloudflareUrl && (
                              <button
                                style={styles.actionIconButton}
                                onClick={async (e) => {
                                  e.stopPropagation()
                                  try {
                                    await navigator.clipboard.writeText(screenshot.cloudflareUrl!)
                                    addLog('Screenshot URL copied!')
                                  } catch (err) {
                                    addLog(`Failed to copy URL: ${err}`)
                                  }
                                }}
                                title="Copy URL (C)"
                              >
                                Link
                              </button>
                            )}
                            {screenshot.cloudflareUrl && (
                              <button
                                style={{...styles.actionIconButton, color: '#F6821F'}}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  window.open(screenshot.cloudflareUrl, '_blank')
                                }}
                                title="Open in Cloudflare"
                              >
                                Cloud
                              </button>
                            )}
                            {(screenshot.path || screenshot.cloudflareUrl) && (
                              <button
                                style={{...styles.actionIconButton, color: '#4a9eff'}}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setEditingScreenshot(screenshot)
                                }}
                                title="Edit Screenshot (E)"
                              >
                                Edit
                              </button>
                            )}
                            {screenshot.path && (
                              <button
                                style={styles.actionIconButton}
                                onClick={async (e) => {
                                  e.stopPropagation()
                                  try {
                                    await invoke('copy_file_to_clipboard', { path: screenshot.path })
                                    addLog('Screenshot file copied to clipboard!')
                                    playSound('stop')
                                  } catch (err) {
                                    addLog(`Failed to copy file: ${err}`)
                                  }
                                }}
                                title="Copy File (F)"
                              >
                                Copy
                              </button>
                            )}
                            <button
                              style={{...styles.actionIconButton, ...styles.actionIconButtonDelete}}
                              onClick={(e) => {
                                e.stopPropagation()
                                deleteScreenshotEverywhere(screenshot)
                              }}
                              title="Delete Everywhere (Del)"
                              aria-label="Delete screenshot from local and cloud"
                            >
                              ×
                            </button>
                          </div>
                        </div>
                      </div>
                      )
                    })}
                  </div>
                </div>
              ))}
              {/* Show more / Admin link section */}
              {showExpander && (
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 16,
                  padding: '24px 0',
                  borderTop: '1px solid #222',
                  marginTop: 16
                }}>
                  <button
                    style={{
                      background: '#1a1a1a',
                      border: '1px solid #333',
                      borderRadius: 6,
                      padding: '10px 20px',
                      color: '#fff',
                      fontSize: 13,
                      cursor: 'pointer'
                    }}
                    onClick={() => setScreenshotsExpanded(true)}
                  >
                    Show {hiddenCount} more screenshots
                  </button>
                  <span style={{ color: '#666' }}>or</span>
                  <button
                    style={{
                      background: 'transparent',
                      border: '1px solid #333',
                      borderRadius: 6,
                      padding: '10px 20px',
                      color: '#4a9eff',
                      fontSize: 13,
                      cursor: 'pointer'
                    }}
                    onClick={() => openUrl('https://screencast2.com/admin')}
                  >
                    View all in Admin
                  </button>
                </div>
              )}
            </div>
          )
          })()
        )}
      </div>

      <div style={styles.versionFooter}>v{version}</div>

      {/* Persistent Import Status Bar - shows when importing videos */}
      {importing && (
        <div style={{
          position: 'fixed',
          bottom: 0,
          left: 0,
          right: 0,
          background: 'linear-gradient(to right, #1e3a5f, #2563eb)',
          padding: '12px 20px',
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          zIndex: 9999,
          boxShadow: '0 -2px 10px rgba(0,0,0,0.3)',
        }}>
          <div style={{
            width: 20,
            height: 20,
            border: '2px solid rgba(255,255,255,0.3)',
            borderTopColor: '#fff',
            borderRadius: '50%',
            animation: 'spin 1s linear infinite',
          }} />
          <div style={{ flex: 1 }}>
            <div style={{ color: '#fff', fontSize: 13, fontWeight: 500 }}>
              Importing Videos...
            </div>
            <div style={{ color: 'rgba(255,255,255,0.7)', fontSize: 12 }}>
              {importProgress || 'Processing…'}
            </div>
          </div>
          <div style={{ color: 'rgba(255,255,255,0.5)', fontSize: 11 }}>
            You can continue using the app
          </div>
        </div>
      )}

      {/* Region Selection Overlay (Ctrl+Alt+A) */}
      {regionSelectActive && (
        <RegionSelectionOverlay
          frozenImagePath={frozenScreenshotInfo?.path || null}
          onCapture={async (x, y, width, height) => {
            setRegionSelectActive(false)
            const capturedInfo = frozenScreenshotInfo // Capture info before clearing
            setFrozenScreenshotInfo(null) // Clear the frozen screenshot info
            addLog(`Region selected: (${x}, ${y}) ${width}x${height}`)

            // Must have a frozen screenshot to crop from
            if (!capturedInfo) {
              addLog('Error: No frozen screenshot available')
              return
            }

            // Use the captured offset value for coordinate conversion
            const offsetX = capturedInfo.monitorX
            const offsetY = capturedInfo.monitorY

            try {
              // Get save location
              let outputDir = saveLocationRef.current
              if (!outputDir) {
                try {
                  outputDir = await invoke<string>('get_default_save_dir')
                  saveLocationRef.current = outputDir
                } catch {
                  outputDir = await downloadDir()
                  saveLocationRef.current = outputDir
                }
              }

              // Crop the frozen screenshot to the selected region
              // Convert screen coordinates to image-relative coordinates by subtracting monitor offset
              const imageX = x - offsetX
              const imageY = y - offsetY
              addLog(`Converting coords: screen(${x}, ${y}) -> image(${imageX}, ${imageY}) [offset: ${offsetX}, ${offsetY}]`)

              const screenshotPath = await invoke<string>('crop_screenshot', {
                sourcePath: capturedInfo.path,
                outputDir,
                x: imageX,
                y: imageY,
                width,
                height
              })

              addLog(`Region captured: ${screenshotPath}`)
              playSound('stop')

              // Copy file to clipboard
              try {
                await invoke('copy_file_to_clipboard', { path: screenshotPath })
                addLog('Region screenshot copied to clipboard!')
              } catch (clipErr) {
                addLog(`Clipboard failed: ${clipErr}`)
              }

              // Generate ID and add to screenshots list
              const screenshotId = generateShortId()
              const filename = screenshotPath.split(/[\\/]/).pop() || 'screenshot.png'

              // Read file to get size and prepare for upload
              let fileSize = 0
              let cloudflareUrl = ''

              try {
                const bytes = await invoke<number[]>('read_file_bytes', { path: screenshotPath })
                fileSize = bytes.length
                const screenshotBlob = new Blob([new Uint8Array(bytes)], { type: 'image/png' })

                // Upload to Cloudflare if secret is configured
                const currentUploadSecret = uploadSecretRef.current
                if (currentUploadSecret) {
                  const formData = new FormData()
                  formData.append('screenshot', screenshotBlob, `${screenshotId}.png`)
                  formData.append('id', screenshotId)

                  const uploadResponse = await tauriFetch('https://screencast2.com/api/upload-screenshot', {
                    method: 'POST',
                    headers: { 'Authorization': `Bearer ${currentUploadSecret}` },
                    body: formData
                  })

                  if (uploadResponse.ok) {
                    cloudflareUrl = `https://screencast2.com/${screenshotId}.png`
                    addLog(`Region screenshot uploaded: ${cloudflareUrl}`)

                    // Copy URL to clipboard (overwrite file)
                    try {
                      await invoke('copy_text_to_clipboard', { text: cloudflareUrl })
                      addLog('Cloudflare URL copied to clipboard!')
                    } catch (urlClipErr) {
                      addLog(`URL clipboard failed: ${urlClipErr}`)
                    }
                  }
                }
              } catch (readErr) {
                addLog(`File read/upload failed: ${readErr}`)
              }

              const screenshotInfo: ScreenshotInfo = {
                id: screenshotId,
                filename,
                path: screenshotPath,
                date: new Date().toISOString(),
                size: fileSize,
                cloudflareUrl: cloudflareUrl || undefined
              }

              // Add to list and show
              setScreenshots(prev => {
                const updated = [screenshotInfo, ...prev]
                localStorage.setItem('sc2-screenshots', JSON.stringify(updated))
                return updated
              })

              // Switch to screenshots tab
              setMainTab('screenshots')

              // If mode is 'edit', open the screenshot editor
              if (regionSelectMode === 'edit') {
                addLog('Opening editor for region screenshot (Ctrl+Alt+Z mode)')
                setEditingScreenshot(screenshotInfo)
              }

              // Show tray success
              invoke('show_tray_success', { handle: null }).catch(() => {})

            } catch (e) {
              addLog(`Region capture failed: ${e}`)
              playSound('start') // Error sound
            }
          }}
          onCancel={() => {
            setRegionSelectActive(false)
            setFrozenScreenshotInfo(null) // Clear the frozen screenshot info
            addLog('Region selection cancelled')
          }}
        />
      )}

      {/* Screenshot Image Editor Modal */}
      {editingScreenshot && (
        <ScreenshotEditor
          ref={imageEditorRef}
          imageSrc={editingScreenshot.path
            ? convertFileSrc(editingScreenshot.path)
            : editingScreenshot.cloudflareUrl || ''}
          onSave={async (dataUrl) => {
            // Pass dataUrl directly to avoid ref issues
            try {
              await saveEditedScreenshot(dataUrl)
            } catch (error) {
              console.error('Save failed:', error)
              alert(`Failed to save: ${error}`)
            }
          }}
          onCancel={() => setEditingScreenshot(null)}
        />
      )}

      {/* Video Editor Modal */}
      {editingVideo && (
        <VideoEditor
          video={editingVideo}
          onSave={async (cuts, overlays) => {
            if (!editingVideo.path) {
              alert('Local file not available for editing')
              return
            }
            try {
              let outputPath: string

              // Determine which operations to perform
              const hasCuts = cuts.length > 0
              const hasOverlays = overlays.length > 0

              if (hasCuts && hasOverlays) {
                // Both cuts and overlays - use export_video_with_edits
                const cutsJson = JSON.stringify(cuts.map(c => ({ start: c.start, end: c.end })))
                const overlaysJson = JSON.stringify(overlays.map(o => ({
                  x: o.x,
                  y: o.y,
                  width: o.width,
                  height: o.height,
                  startTime: o.startTime,
                  endTime: o.endTime,
                  color: o.color
                })))
                outputPath = await invoke<string>('export_video_with_edits', {
                  inputPath: editingVideo.path,
                  cutsJson,
                  overlaysJson
                })
              } else if (hasCuts) {
                // Only cuts - use existing multi_cut_video
                const cutsJson = JSON.stringify(cuts.map(c => ({ start: c.start, end: c.end })))
                outputPath = await invoke<string>('multi_cut_video', {
                  inputPath: editingVideo.path,
                  cutsJson
                })
              } else if (hasOverlays) {
                // Only overlays - use apply_video_overlays
                const overlaysJson = JSON.stringify(overlays.map(o => ({
                  x: o.x,
                  y: o.y,
                  width: o.width,
                  height: o.height,
                  startTime: o.startTime,
                  endTime: o.endTime,
                  color: o.color
                })))
                outputPath = await invoke<string>('apply_video_overlays', {
                  inputPath: editingVideo.path,
                  overlaysJson
                })
              } else {
                // Nothing to do
                setEditingVideo(null)
                return
              }

              // Get file info for the new video
              const fileSize = await invoke<number>('get_file_size', { path: outputPath })
              const duration = await invoke<number>('get_video_duration', { path: outputPath })

              // Create new video entry
              const filename = outputPath.split(/[\\/]/).pop() || 'edited.mp4'
              const newVideo: VideoInfo = {
                id: generateShortId(),
                filename,
                path: outputPath,
                date: new Date().toISOString(),
                duration,
                size: fileSize
              }

              // Add to video list
              setVideos(prev => [newVideo, ...prev])
              const editLog = [
                cuts.length > 0 ? `${cuts.length} cut${cuts.length !== 1 ? 's' : ''}` : '',
                overlays.length > 0 ? `${overlays.length} redaction${overlays.length !== 1 ? 's' : ''}` : ''
              ].filter(Boolean).join(', ')
              addLog(`Video edited: ${filename} (${editLog})`)

              // Close editor and select new video
              setEditingVideo(null)
              setSelectedVideo(newVideo)
              setActiveTab('summary')
            } catch (e) {
              console.error('Video editing failed:', e)
              alert(`Failed to process video: ${e}`)
            }
          }}
          onCancel={() => setEditingVideo(null)}
          openRouterKey={openRouterKey}
          apiKey={apiKey}
        />
      )}
    </div>
  )
}

// Helper to create theme-aware styles
const createThemedStyles = (theme: ThemeTokens): { [key: string]: React.CSSProperties } => ({
  // New combined main view - Geist Design System
  mainContainer: {
    display: 'flex',
    flexDirection: 'column',
    height: '100vh',
    background: theme.bg,
    color: theme.fg,
    fontFamily: 'Geist, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  },
  topBar: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '12px 16px',
    borderBottom: `1px solid ${theme.borderLight}`,
    background: theme.bg,
  },
  controlsLeft: {
    display: 'flex',
    gap: 8,
    alignItems: 'center',
  },
  controlsRight: {
    display: 'flex',
    gap: 8,
  },
  statsBar: {
    display: 'flex',
    gap: 1,
    margin: '2px 16px 4px',
    background: theme.border,
    borderRadius: 3,
    overflow: 'hidden',
  },
  statItem: {
    flex: 1,
    textAlign: 'center' as const,
    padding: '2px 3px',
    background: theme.bgSecondary,
  },
  statValue: {
    fontSize: 10,
    fontWeight: 500,
    color: theme.fgSecondary,
    fontVariantNumeric: 'tabular-nums',
  },
  statLabel: {
    fontSize: 7,
    color: theme.fgTertiary,
    textTransform: 'uppercase' as const,
    letterSpacing: '0.2px',
  },
  tabBar: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '0 16px',
    borderBottom: `1px solid ${theme.borderLight}`,
    background: theme.bg,
  },
  tabButtons: {
    display: 'flex',
    gap: 0,
  },
  viewToggleButton: {
    background: 'transparent',
    border: `1px solid ${theme.border}`,
    borderRadius: 4,
    color: theme.fgSecondary,
    padding: '6px 10px',
    fontSize: 14,
    cursor: 'pointer',
    transition: 'color 0.2s, border-color 0.2s, background-color 0.2s',
  },
  tabButton: {
    background: 'transparent',
    border: 'none',
    borderBottom: '2px solid transparent',
    color: theme.fgTertiary,
    padding: '12px 16px',
    fontSize: 14,
    fontWeight: 400,
    cursor: 'pointer',
    transition: 'color 0.2s, border-color 0.2s',
    opacity: 0.6,
  },
  tabButtonActive: {
    color: theme.fg,
    borderBottomColor: '#fff',
    fontWeight: 500,
    opacity: 1,
  },
  recordButtonSmall: {
    background: '#fff',
    color: '#000',
    border: 'none',
    borderRadius: 6,
    padding: '8px 16px',
    fontSize: 13,
    fontWeight: 500,
    cursor: 'pointer',
  },
  stopButtonSmall: {
    background: '#dc2626',
    color: '#fff',
    border: 'none',
    borderRadius: 6,
    padding: '8px 16px',
    fontSize: 13,
    fontWeight: 500,
    cursor: 'pointer',
    fontFamily: 'monospace',
  },
  secondaryButton: {
    background: 'transparent',
    color: theme.fgSecondary,
    border: `1px solid ${theme.border}`,
    borderRadius: 6,
    padding: '8px 16px',
    fontSize: 13,
    cursor: 'pointer',
  },
  cancelButton: {
    background: 'transparent',
    color: theme.fgSecondary,
    border: `1px solid ${theme.border}`,
    borderRadius: 6,
    padding: '8px 16px',
    fontSize: 13,
    cursor: 'pointer',
  },
  settingsButtonSmall: {
    background: 'transparent',
    border: `1px solid ${theme.border}`,
    color: theme.fgSecondary,
    padding: '8px 12px',
    borderRadius: 6,
    cursor: 'pointer',
    fontSize: 13,
  },
  videosContainer: {
    flex: 1,
    overflowY: 'auto' as const,
    padding: '16px',
  },
  emptyStateMain: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    height: '100%',
    color: theme.fgTertiary,
  },
  videoListMain: {
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
  },
  videoCardMain: {
    display: 'flex',
    alignItems: 'center',
    gap: 14,
    padding: '10px 12px',
    background: 'transparent',
    borderRadius: 8,
    cursor: 'pointer',
    transition: 'background-color 0.15s',
  },
  videoThumbnailMain: {
    width: 56,
    height: 32,
    background: theme.bgTertiary,
    borderRadius: 6,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    flexShrink: 0,
  },
  videoInfoMain: {
    flex: 1,
    minWidth: 0,
  },
  videoNameMain: {
    fontSize: 13,
    fontWeight: 500,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    color: theme.fg,
    lineHeight: 1.3,
  },
  videoMetaMain: {
    fontSize: 12,
    color: theme.fgTertiary,
    marginTop: 2,
  },
  videoActionsMain: {
    display: 'flex',
    gap: 6,
    alignItems: 'center',
  },
  videoDeleteMain: {
    background: 'transparent',
    border: 'none',
    color: theme.fgTertiary,
    fontSize: 16,
    cursor: 'pointer',
    padding: '4px 8px',
  },
  actionIconButton: {
    height: 26,
    padding: '0 8px',
    background: 'transparent',
    border: `1px solid ${theme.border}`,
    borderRadius: 6,
    color: theme.fgSecondary,
    fontSize: 11,
    fontWeight: 500,
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    transition: 'background-color 0.15s, border-color 0.15s, color 0.15s',
    whiteSpace: 'nowrap' as const,
  },
  actionIconButtonDisabled: {
    opacity: 0.4,
    cursor: 'not-allowed',
  },
  actionIconButtonDelete: {
    color: theme.fgTertiary,
  },
  dateGroupHeader: {
    fontSize: 11,
    fontWeight: 500,
    color: theme.fgTertiary,
    padding: '12px 12px 6px 12px',
    marginTop: 4,
    textTransform: 'uppercase' as const,
    letterSpacing: '0.5px',
  },

  // Old main view (keeping for reference, can be removed later)
  mainView: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    height: '100vh',
    background: '#000',
    color: '#eee',
    fontFamily: '"Segoe UI Variable", "Segoe UI", system-ui, sans-serif',
    position: 'relative'
  },
  title: { fontSize: 24, margin: 0, marginBottom: 32, fontWeight: 600 },
  timer: { fontSize: 48, fontFamily: 'monospace', color: '#fff', marginBottom: 24 },
  recordButton: {
    background: '#fff',
    color: '#000',
    border: 'none',
    borderRadius: '50%',
    width: 140,
    height: 140,
    fontSize: 18,
    fontWeight: 600,
    cursor: 'pointer',
    boxShadow: '0 4px 20px rgba(255, 255, 255, 0.1)'
  },
  stopButton: {
    background: '#111',
    color: '#fff',
    border: '2px solid #e94560',
    borderRadius: '50%',
    width: 140,
    height: 140,
    fontSize: 18,
    fontWeight: 600,
    cursor: 'pointer'
  },
  hint: { color: '#666', fontSize: 12, marginTop: 16 },
  recordingLabel: {
    color: '#888',
    fontSize: 12,
    marginTop: 8,
    marginBottom: 8
  },
  recordingButtons: {
    display: 'flex',
    gap: 16,
    alignItems: 'center'
  },
  restartButton: {
    background: 'transparent',
    color: '#888',
    border: '1px solid #333',
    borderRadius: 6,
    padding: '10px 16px',
    fontSize: 13,
    cursor: 'pointer'
  },
  pickScreenButton: {
    background: 'transparent',
    color: '#888',
    border: '1px solid #222',
    borderRadius: 6,
    padding: '8px 16px',
    fontSize: 12,
    cursor: 'pointer',
    marginTop: 12
  },
  topButtons: {
    position: 'absolute',
    top: 16,
    right: 16,
    display: 'flex',
    gap: 8
  },
  videosButton: {
    background: 'transparent',
    border: '1px solid #222',
    color: '#888',
    padding: '8px 16px',
    borderRadius: 6,
    cursor: 'pointer',
    fontSize: 13,
    display: 'flex',
    alignItems: 'center',
    gap: 6
  },
  settingsButton: {
    background: 'transparent',
    border: '1px solid #222',
    color: '#888',
    padding: '8px 16px',
    borderRadius: 6,
    cursor: 'pointer',
    fontSize: 13
  },
  badge: {
    background: '#fff',
    color: '#000',
    borderRadius: 10,
    padding: '2px 6px',
    fontSize: 11,
    fontWeight: 600
  },
  versionFooter: {
    position: 'fixed',
    bottom: 16,
    right: 20,
    fontSize: 16,
    fontWeight: 600,
    color: '#666',
    fontFamily: 'monospace',
    zIndex: 100,
    pointerEvents: 'none'
  },

  // Settings view
  settingsLayout: {
    display: 'flex',
    height: '100vh',
    background: theme.bg,
    fontFamily: 'Geist, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    color: theme.fg
  },
  sidebar: {
    width: 220,
    minWidth: 220,
    background: theme.bgSecondary,
    display: 'flex',
    flexDirection: 'column',
    padding: 8
  },
  sidebarHeader: { padding: '16px 12px 8px' },
  sidebarBackButton: {
    background: 'transparent',
    border: 'none',
    color: theme.fgSecondary,
    fontSize: 13,
    cursor: 'pointer',
    padding: '4px 0',
    marginBottom: 8
  },
  sidebarTitle: { fontSize: 14, fontWeight: 600, color: theme.fg },
  sidebarMenu: { flex: 1 },
  sidebarItem: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    width: '100%',
    padding: '10px 12px',
    background: 'transparent',
    border: 'none',
    borderRadius: 6,
    color: theme.fgSecondary,
    fontSize: 14,
    cursor: 'pointer',
    textAlign: 'left' as const
  },
  sidebarItemActive: {
    background: theme.bgTertiary,
    color: theme.fg
  },
  sidebarIcon: { fontSize: 16 },
  sidebarFooter: {
    padding: '12px',
    borderTop: `1px solid ${theme.borderLight}`
  },
  versionText: { fontSize: 18, fontWeight: 600, color: theme.fgSecondary },

  content: {
    flex: 1,
    padding: 24,
    overflowY: 'auto' as const
  },
  contentHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: 16,
    marginBottom: 24
  },
  backButton: {
    background: theme.bgTertiary,
    border: 'none',
    color: theme.fgSecondary,
    padding: '8px 16px',
    borderRadius: 6,
    cursor: 'pointer',
    fontSize: 13
  },
  pageTitle: { fontSize: 24, fontWeight: 600, margin: 0, color: theme.fg },

  // Settings content
  settingsContainer: {},
  settingGroup: { marginBottom: 32 },
  groupTitle: { fontSize: 14, fontWeight: 600, color: theme.fgSecondary, marginBottom: 12 },
  settingCard: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '16px',
    background: theme.bgSecondary,
    borderRadius: 8,
    marginBottom: 8,
    border: `1px solid ${theme.borderLight}`
  },
  settingInfo: {},
  settingTitle: { fontSize: 14, fontWeight: 500, marginBottom: 4, color: theme.fg },
  settingDesc: { fontSize: 12, color: theme.fgSecondary },
  settingValue: { fontSize: 13, color: theme.fg, fontWeight: 500 },
  settingSelect: {
    background: theme.bgTertiary,
    border: `1px solid ${theme.border}`,
    borderRadius: 6,
    color: theme.fg,
    padding: '8px 12px',
    fontSize: 13,
    cursor: 'pointer',
    minWidth: 140
  },
  settingInput: {
    background: theme.bgTertiary,
    border: `1px solid ${theme.border}`,
    borderRadius: 6,
    color: theme.fg,
    padding: '8px 12px',
    fontSize: 13,
    minWidth: 200
  },

  // Changelog
  changelogContainer: {},
  releaseSection: { marginBottom: 32 },
  releaseHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16
  },
  releaseVersion: {
    fontSize: 18,
    fontWeight: 600,
    color: theme.fg
  },
  releaseDate: { fontSize: 13, color: theme.fgTertiary },
  changesList: {},
  changeItem: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    padding: '10px 0',
    borderBottom: `1px solid ${theme.borderLight}`
  },
  changeType: {
    padding: '2px 8px',
    borderRadius: 4,
    fontSize: 11,
    fontWeight: 600,
    textTransform: 'uppercase' as const,
    color: theme.fg
  },
  changeText: { fontSize: 14, color: theme.fgSecondary },

  // Videos view
  emptyState: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 60,
    color: theme.fgTertiary
  },
  emptyIcon: { fontSize: 48, marginBottom: 16 },
  emptyText: { fontSize: 18, fontWeight: 500, marginBottom: 8, color: theme.fg },
  emptyHint: { fontSize: 13 },

  videoList: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8
  },
  videoCard: {
    background: theme.bgSecondary,
    borderRadius: 8,
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    padding: '10px 12px',
    gap: 14,
    transition: 'background 0.15s',
    border: `1px solid ${theme.borderLight}`
  },
  videoThumbnail: {
    width: 80,
    height: 50,
    minWidth: 80,
    background: 'linear-gradient(135deg, #000 0%, #111 100%)',
    borderRadius: 6,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative'
  },
  videoPlayIcon: {
    fontSize: 18,
    color: 'rgba(255,255,255,0.7)'
  },
  videoDuration: {
    position: 'absolute',
    bottom: 4,
    right: 4,
    background: 'rgba(0,0,0,0.7)',
    padding: '1px 4px',
    borderRadius: 3,
    fontSize: 10,
    color: '#fff'
  },
  videoInfo: {
    flex: 1,
    minWidth: 0
  },
  videoName: {
    fontSize: 13,
    fontWeight: 500,
    color: '#fff',
    marginBottom: 2,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap'
  },
  videoMeta: {
    fontSize: 12,
    color: '#888'
  },
  videoDelete: {
    width: 28,
    height: 28,
    background: '#1a1a1a',
    border: 'none',
    borderRadius: 6,
    color: '#888',
    fontSize: 16,
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  videoActions: {
    display: 'flex',
    alignItems: 'center',
    gap: 8
  },
  transcribingIndicator: {
    color: '#fff',
    fontSize: 14,
    fontWeight: 600
  },
  transcribedBadge: {
    background: '#2d5a27',
    color: '#fff',
    width: 20,
    height: 20,
    borderRadius: 4,
    fontSize: 11,
    fontWeight: 600,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center'
  },
  cloudflaredBadge: {
    background: '#f48120',
    color: '#fff',
    width: 20,
    height: 20,
    borderRadius: 4,
    fontSize: 11,
    fontWeight: 600,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center'
  },

  // Video detail view - YouTube-style two-column layout
  videoDetailLayout: {
    display: 'flex',
    height: '100vh',
    background: '#000',
    overflow: 'hidden'
  },
  videoColumn: {
    flex: 1,
    padding: 24,
    overflowY: 'auto' as const,
    minWidth: 0
  },
  sidebarColumn: {
    width: 400,
    flexShrink: 0,
    background: '#0a0a0a',
    borderLeft: '1px solid #222',
    display: 'flex',
    flexDirection: 'column' as const
  },
  sidebarTabs: {
    display: 'flex',
    borderBottom: '1px solid #222',
    background: '#000'
  },
  sidebarTab: {
    flex: 1,
    padding: '12px 16px',
    fontSize: 11,
    fontWeight: 600,
    color: '#666',
    background: 'none',
    border: 'none',
    cursor: 'pointer',
    textTransform: 'uppercase' as const,
    letterSpacing: 0.5
  },
  sidebarTabActive: {
    color: '#fff',
    borderBottom: '2px solid #fff',
    marginBottom: -1
  },
  sidebarContent: {
    flex: 1,
    overflowY: 'auto' as const,
    padding: 16
  },
  sidebarActionButton: {
    background: theme.bgSecondary,
    border: `1px solid ${theme.border}`,
    borderRadius: 6,
    color: theme.fg,
    padding: '10px 14px',
    fontSize: 13,
    cursor: 'pointer',
    fontWeight: 500,
    width: '100%',
    textAlign: 'left' as const,
    marginBottom: 8,
    transition: 'background 0.15s, border-color 0.15s',
  },
  videoPlayerContainer: {
    width: '100%',
    borderRadius: 8,
    overflow: 'hidden',
    background: '#000'
  },
  videoPlayer: {
    width: '100%',
    maxHeight: '60vh',
    display: 'block'
  },
  videoDetailTitle: {
    fontSize: 18,
    fontWeight: 600,
    color: '#fff',
    margin: 0
  },
  videoDetailMeta: {
    fontSize: 13,
    color: '#888',
    marginTop: 8,
    marginBottom: 20
  },
  videoDetailActions: {
    display: 'flex',
    gap: 10,
    marginBottom: 24
  },
  actionButton: {
    background: '#1a1a1a',
    border: 'none',
    borderRadius: 6,
    color: '#fff',
    padding: '10px 16px',
    fontSize: 13,
    cursor: 'pointer',
    fontWeight: 500
  },
  actionButtonDisabled: {
    opacity: 0.5,
    cursor: 'not-allowed'
  },
  transcriptSection: {
    marginBottom: 24
  },
  transcriptHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12
  },
  transcriptTitle: {
    fontSize: 14,
    fontWeight: 600,
    color: '#888',
    margin: 0
  },
  transcriptContent: {
    background: '#0a0a0a',
    borderRadius: 8,
    padding: 16,
    fontSize: 14,
    lineHeight: 1.6,
    color: '#ccc',
    whiteSpace: 'pre-wrap' as const
  },
  copyButton: {
    background: '#1a1a1a',
    border: 'none',
    borderRadius: 4,
    color: '#888',
    padding: '4px 10px',
    fontSize: 12,
    cursor: 'pointer'
  },
  filenameInput: {
    background: '#1a1a1a',
    border: '1px solid #fff',
    borderRadius: 6,
    color: '#fff',
    padding: '8px 12px',
    fontSize: 20,
    fontWeight: 600,
    flex: 1,
    minWidth: 200
  },
  cloudflareUrlBox: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    background: '#0a0a0a',
    borderRadius: 8,
    padding: '12px 16px',
    marginBottom: 20
  },
  cloudflareLabel: {
    color: '#888',
    fontSize: 13
  },
  cloudflareLink: {
    color: '#fff',
    fontSize: 13,
    flex: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap' as const
  },
  copyUrlButton: {
    background: '#1a1a1a',
    border: 'none',
    borderRadius: 4,
    color: '#fff',
    padding: '6px 12px',
    fontSize: 12,
    cursor: 'pointer'
  },
  shareButton: {
    background: '#f48120'
  },
  deleteButton: {
    background: '#dc3545'
  },
  settingWithButton: {
    display: 'flex',
    alignItems: 'center',
    gap: 10
  },
  settingPath: {
    fontSize: 13,
    color: '#fff',
    maxWidth: 200,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap' as const
  },
  browseButton: {
    background: '#1a1a1a',
    border: 'none',
    borderRadius: 6,
    color: '#fff',
    padding: '8px 16px',
    fontSize: 13,
    cursor: 'pointer'
  },

  // Debug log styles
  debugContainer: {
    background: '#0a0a0a',
    borderRadius: 8,
    padding: 16,
    height: 'calc(100vh - 200px)',
    display: 'flex',
    flexDirection: 'column'
  },
  debugHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    color: '#888',
    fontSize: 13
  },
  clearLogsButton: {
    background: '#1a1a1a',
    border: 'none',
    borderRadius: 4,
    color: '#888',
    padding: '4px 12px',
    fontSize: 12,
    cursor: 'pointer'
  },
  debugLogs: {
    flex: 1,
    overflowY: 'auto' as const,
    fontFamily: 'monospace',
    fontSize: 12,
    lineHeight: 1.6
  },
  debugEmpty: {
    color: '#666',
    textAlign: 'center' as const,
    padding: 40
  },
  debugLogLine: {
    color: '#aaa',
    padding: '2px 0',
    borderBottom: '1px solid #222'
  }
})
