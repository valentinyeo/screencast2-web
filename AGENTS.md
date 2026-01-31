# AGENTS.md - Screencast2

This file provides comprehensive guidelines for AI coding agents working on the Screencast2 repository.

## Project Overview

**Screencast2** is a lightweight desktop screen recorder built as a Tauri application. It prioritizes speed, minimal file sizes, and low latency over high-quality video encoding.

**Current Version:** 0.1.163

### Core Philosophy

**SPEED > LATENCY > SMALL FILE SIZES > QUALITY**

- Instant recording start (no loading dialogs)
- Aggressive compression for minimal file sizes
- Voice intelligibility over audio fidelity
- Readable screencasts over pristine video quality

### Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                     DESKTOP APP (Tauri)                     │
├─────────────────────────────────────────────────────────────┤
│  Frontend (React 19 + TypeScript)                           │
│  ├── src/App.tsx (~13K lines) - Main UI component          │
│  ├── src/main.tsx - React entry point                       │
│  └── Plyr video player, Geist Design System                 │
├─────────────────────────────────────────────────────────────┤
│  Backend (Rust)                                             │
│  ├── src-tauri/src/lib.rs (~3K lines) - Main logic         │
│  ├── src-tauri/src/main.rs - Entry point                    │
│  └── FFmpeg integration, system tray, hotkeys               │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│                 CLOUD INFRASTRUCTURE                        │
├─────────────────────────────────────────────────────────────┤
│  Cloudflare Pages (screencast2.com)                         │
│  ├── pages/functions/ - API endpoints                       │
│  ├── pages/public/ - Static assets                          │
│  └── wrangler.toml - Configuration                          │
├─────────────────────────────────────────────────────────────┤
│  Cloudflare R2 - Video/screenshot storage                   │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│                   AI INTEGRATION                            │
├─────────────────────────────────────────────────────────────┤
│  MCP Server (mcp-server/src/index.ts)                       │
│  └── Claude Code screenshot upload tools                    │
└─────────────────────────────────────────────────────────────┘
```

## Technology Stack

### Frontend
- **React 19** with TypeScript
- **Vite** for build tooling
- **Plyr** for video playback
- **Geist Design System** (Vercel's design tokens)
- **Tauri API** for native integration

### Backend (Rust)
- **Tauri 2.x** framework
- **screenshots** crate - Native screen capture
- **image** crate - Image processing
- **serde** - Serialization
- **chrono** - Date/time handling
- **FFmpeg** - External dependency for recording

### Cloud
- **Cloudflare Pages** - Hosting
- **Cloudflare R2** - Object storage
- **Cloudflare Functions** - Serverless API endpoints
- **Groq API** - Audio transcription (Whisper)
- **OpenRouter** - AI model access (Gemini)

### Development Tools
- **GitHub Actions** - CI/CD (Windows builds)
- **Bun** - MCP server runtime
- **wrangler** - Cloudflare deployment

## Project Structure

```
/
├── src/                        # React frontend
│   ├── App.tsx                # Main application (single-file architecture)
│   ├── main.tsx               # React entry point
│   └── App.css                # Component styles
├── src-tauri/                 # Rust backend
│   ├── src/
│   │   ├── lib.rs            # Main Rust code (~3K lines)
│   │   └── main.rs           # Entry point
│   ├── Cargo.toml            # Rust dependencies
│   ├── tauri.conf.json       # App configuration
│   └── icons/                # App icons
├── pages/                     # Cloudflare Pages
│   ├── functions/            # API endpoints
│   │   ├── api/upload.ts     # Video upload
│   │   ├── api/upload-screenshot.ts
│   │   ├── api/delete.ts
│   │   ├── video/[id].ts     # Video streaming
│   │   └── ...
│   ├── public/               # Static assets
│   └── wrangler.toml         # Cloudflare config
├── mcp-server/               # MCP server for Claude Code
│   ├── src/index.ts          # Server implementation
│   └── package.json
├── .github/workflows/        # CI/CD
│   ├── build.yml             # PR/build workflow
│   └── release.yml           # Release workflow
├── AGENTS.md                 # This file
├── CLAUDE.md                 # Claude-specific guidance
├── STYLEGUIDE.md             # Vercel/Geist design system
└── CHANGELOG.md              # Version history
```

## Build Commands

### Development
```bash
# Frontend only (hot reload)
npm run dev

# Full app with Rust backend
npm run tauri dev
```

### Production Build
```bash
# Build frontend
npm run build

# Build Tauri app (DO NOT run locally - use CI)
npm run tauri build
```

### Cloudflare Pages
```bash
# Deploy functions (from pages/ directory)
cd pages && wrangler deploy
```

### MCP Server
```bash
cd mcp-server
bun install
bun run src/index.ts
```

## Code Style Guidelines

### Frontend (React/TypeScript)

#### Imports
```typescript
// External libraries first
import { useState, useEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';

// Third-party components
import Plyr from 'plyr-react';

// Local files last
import './App.css';
```

#### Component Structure
```typescript
export default function Component() {
  // State hooks at top
  const [state, setState] = useState(initialValue);

  // useEffect for side effects
  useEffect(() => { /* ... */ }, [deps]);

  // Event handlers
  const handleClick = async () => {
    const result = await invoke('command_name');
  };

  // Render (JSX at bottom)
  return <div className="component">{/* JSX */}</div>;
}
```

#### Naming Conventions
- **Components**: PascalCase (`VideoPlayer`, `SettingsPanel`)
- **Functions/Variables**: camelCase (`videoUrl`, `isRecording`)
- **CSS classes**: kebab-case in JSX (`video-tile`)
- **localStorage**: Use `sc2-` prefix (`sc2-videos`, `sc2-codec`)
- **Tauri calls**: `await invoke('command_name', { args })`

#### Design System (MANDATORY)
All UI must follow the **Vercel/Geist Design System** documented in `STYLEGUIDE.md`:

- **Dark theme default**: Pure black (#000) background
- **Theme tokens**: Always use from `createThemedStyles()`, never hardcode
- **Spacing**: Multiples of 4px (4, 8, 12, 16, 24, 32)
- **Border radius**: 6px buttons, 8px cards
- **Font**: Geist (loaded from CDN)
- **Active tabs**: White underline, NOT blue background

### Backend (Rust)

#### Command Structure
```rust
#[tauri::command]
async fn command_name(arg: String) -> Result<String, String> {
    // Implementation
    Ok("success".to_string())
}
```

#### Key Rust Modules in lib.rs
- **FFmpeg recording**: `start_ffmpeg_recording`, `stop_ffmpeg_recording`
- **Screenshots**: `capture_screenshot`, `capture_active_window`
- **Video editing**: `trim_video`, `multi_cut_video`, `apply_video_overlays`
- **System tray**: `update_tray`, `build_tray_menu`
- **Global shortcuts**: Registered in `run()` function
- **File operations**: `copy_file_to_clipboard`, `read_settings`

#### Windows-Specific Code
Most backend features are Windows-specific using `#[cfg(target_os = "windows")]`:
- Window focus management (`force_window_foreground`)
- Clipboard operations
- FFmpeg process management
- DirectX screen capture

## Testing Strategy

**No automated tests** - this project relies on manual testing:

1. **Frontend**: `npm run dev` + browser testing
2. **Full App**: `npm run tauri dev` + feature testing
3. **Recording Tests**:
   - Ctrl+Alt+R: Full screen FFmpeg recording
   - Ctrl+Alt+S: Screenshot capture
   - Ctrl+Alt+D: Screenshot + edit
   - Ctrl+Alt+W: Active window screenshot
4. **Verify**: Upload videos, generate transcripts, check settings persistence

## Version Management

### Update Process (MANDATORY)

```bash
# Bump version in ALL files:
package.json          # "version": "0.1.X"
src-tauri/Cargo.toml  # version = "0.1.X"
src-tauri/tauri.conf.json  # "version": "0.1.X"
CHANGELOG.md          # Add entry
CLAUDE.md             # Update "Current Version"

# Deploy
git add . && git commit -m "v0.1.X: description" && git push
```

- Use `0.1.X` versioning
- **CRITICAL**: Bump version BEFORE every push

## Deployment Process

### Desktop App
1. Push with version bump triggers GitHub Actions
2. Builds for Windows x64 and ARM64
3. Releases published to GitHub Releases

**NEVER run local Rust release builds** - always use GitHub Actions

### Cloudflare Pages
1. Cloudflare auto-deploys from main branch
2. Functions deployed via `wrangler deploy`
3. R2 bucket stores videos/screenshots

### MCP Server
- Configure in `~/.mcp.json`
- Requires `SC2_UPLOAD_SECRET` environment variable

## Key Features

### Recording
- **Browser-based**: Ctrl+Shift+R (MediaRecorder API)
- **FFmpeg-based**: Ctrl+Alt+R (hardware acceleration support)
- **Active window**: Ctrl+Alt+Shift+R (disabled in v0.1.163)
- **Pause/Resume**: Supported via FFmpeg process suspension

### Screenshots
- **Full screen**: Ctrl+Alt+S
- **Active window**: Ctrl+Alt+W
- **Screenshot + edit**: Ctrl+Alt+D
- **Screenshot + copy file**: Ctrl+Alt+F
- **Screenshot + upload**: Ctrl+Alt+Q
- **Active window + copy**: Ctrl+Alt+E

### Video Editing
- **Trimming**: Visual timeline with FFmpeg
- **Multi-cut**: Remove multiple segments
- **Overlays**: Redaction boxes (blur/pixelate regions)
- **Export**: Combined edits in single operation

### AI Features
- **Transcription**: Groq Whisper API
- **Topic clustering**: Gemini via OpenRouter
- **Screenshot naming**: Gemini vision models
- **Filler word removal**: Automatic silence detection

## Configuration Files

### Critical Files
| File | Purpose |
|------|---------|
| `package.json` | NPM dependencies, scripts, version |
| `src-tauri/Cargo.toml` | Rust dependencies, version |
| `src-tauri/tauri.conf.json` | App metadata, window config, bundle settings |
| `vite.config.ts` | Frontend build config |
| `tsconfig.json` | TypeScript compiler options |
| `pages/wrangler.toml` | Cloudflare Pages config |

### Environment Variables (Cloudflare)
- `UPLOAD_SECRET` - Authentication for uploads (set in dashboard)
- `VIDEOS` - R2 bucket binding
- `GROQ_API_KEY` - For transcription
- `OPENROUTER_API_KEY` - For AI features

## Security Considerations

- **Never commit API keys** to repository
- **UPLOAD_SECRET** protects R2 uploads
- **Single instance enforcement** via file lock
- **CSP disabled** in Tauri for local asset loading
- **Asset protocol** enabled for video file access

## Troubleshooting

### Common Issues

**FFmpeg not found**
- App checks on startup, prompts to install via winget

**Recording won't stop**
- Use "Kill Stuck FFmpeg" from tray menu
- Auto-cleanup on startup kills orphaned processes

**Window won't come to foreground**
- Uses Windows API `SetForegroundWindow` with `AttachThreadInput`
- Emits `window-brought-to-foreground` event

**Upload fails**
- Check `UPLOAD_SECRET` is set in Cloudflare dashboard
- Verify R2 bucket permissions

## External Dependencies

### Required for Users
- **FFmpeg** - Screen recording (auto-installable via winget)
- **Windows 10/11** - Primary supported platform

### Optional for Development
- **Bun** - For MCP server
- **wrangler** - For Cloudflare deployments
- **Rust toolchain** - For local Tauri dev (not for release builds)

## MCP Server Integration

The MCP server exposes tools for Claude Code:

- `upload_screenshot` - Upload image file to R2
- `upload_screenshot_base64` - Upload from base64 data
- `list_screenshots` - List all screenshots
- `delete_screenshot` - Delete by ID
- `get_screenshot_url` - Get public URL for ID

Configure in `~/.mcp.json` with `SC2_UPLOAD_SECRET`.

## Resources

- **Hypertask Board**: https://app.hypertask.ai/share/project?id=29e74e8f-8820-4f19-89e9-6ecd3d7bfd48
- **Style Guide**: See `STYLEGUIDE.md`
- **Changelog**: See `CHANGELOG.md`
- **Claude Guidance**: See `CLAUDE.md`
