# Architecture

## Pattern

**Hybrid Desktop Application**
- Frontend: React SPA (single component)
- Backend: Rust/Tauri system integration
- Cloud: Cloudflare Pages serverless functions

## Layers

```
┌─────────────────────────────────────────────────────┐
│                    React Frontend                    │
│                   (src/App.tsx)                      │
│  ┌─────────┐ ┌──────────┐ ┌────────┐ ┌──────────┐  │
│  │ Record  │ │ Library  │ │ Detail │ │ Settings │  │
│  │  View   │ │   View   │ │  View  │ │   View   │  │
│  └─────────┘ └──────────┘ └────────┘ └──────────┘  │
└─────────────────────────────────────────────────────┘
         │                    │
         │ Tauri IPC          │ HTTP (plugin)
         ▼                    ▼
┌─────────────────┐  ┌─────────────────────────────────┐
│   Rust Backend  │  │        External APIs            │
│ (src-tauri/     │  │  ┌─────────┐  ┌────────────┐   │
│   src/lib.rs)   │  │  │ OpenAI  │  │ OpenRouter │   │
│                 │  │  └─────────┘  └────────────┘   │
│ - Tray icon     │  │  ┌────────────────────────┐   │
│ - Hotkeys       │  │  │   Cloudflare Pages     │   │
│ - File system   │  │  │   R2 Storage           │   │
│ - FFmpeg remux  │  │  └────────────────────────┘   │
└─────────────────┘  └─────────────────────────────────┘
```

## Data Flow

### Recording Flow
1. User clicks Record or presses Ctrl+Shift+R
2. `getDisplayMedia()` captures screen + audio
3. MediaRecorder encodes to WebM (AV1/VP9) or MP4 (H.264)
4. On stop: save to Downloads folder
5. Optional: FFmpeg remux for VLC seeking compatibility
6. Open containing folder

### Transcription Flow
1. User clicks "Transcribe" on video
2. Video file read via Tauri FS plugin
3. File sent to OpenAI/OpenRouter Whisper API
4. Transcript stored in video metadata (localStorage)
5. Optional: Summarize transcript via AI

### Upload/Share Flow
1. User clicks "Share" on transcribed video
2. Video + metadata sent to `screencast2.pages.dev/api/upload`
3. R2 stores video file and JSON metadata
4. User gets shareable URL: `screencast2.pages.dev/{id}`

## Abstractions

### State Management
- React `useState` hooks
- `localStorage` for persistence
- No external state library

### Video List
- Stored in `localStorage` as `sc2-videos` JSON array
- Each entry: `{ path, timestamp, duration, title, transcript?, summary?, cfUrl? }`

### Settings
- Individual localStorage keys per setting
- Loaded on app start, saved on change

## Entry Points

### Desktop App
- `src-tauri/src/main.rs` - Rust entry, calls `lib.rs`
- `src-tauri/src/lib.rs` - Tauri setup, commands, tray
- `src/App.tsx` - React root component

### Cloud Functions
- `pages/functions/api/upload.ts` - Upload endpoint
- `pages/functions/[id].ts` - Video page
- `pages/functions/video/[id].ts` - Video file server

## Key Files

| File | Purpose |
|------|---------|
| `src/App.tsx` | All UI logic (1756 lines, monolithic) |
| `src-tauri/src/lib.rs` | Tauri commands, tray, hotkeys |
| `src-tauri/tauri.conf.json` | App configuration |
| `src-tauri/capabilities/default.json` | Plugin permissions |
| `pages/wrangler.toml` | Cloudflare config |
