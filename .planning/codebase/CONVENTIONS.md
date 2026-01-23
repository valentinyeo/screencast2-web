# Conventions

## Code Style

### TypeScript/React
- Single monolithic component (`App.tsx`)
- Inline styles via `styles` object (CSS-in-JS)
- Functional components with hooks
- No external UI library

```typescript
// Style pattern
const styles: Record<string, React.CSSProperties> = {
  container: { padding: '20px', background: '#1a1a1a' },
  button: { borderRadius: '8px', cursor: 'pointer' }
}

// State pattern
const [videos, setVideos] = useState<VideoInfo[]>([])
const [view, setView] = useState<'record' | 'library' | 'detail' | 'settings'>('record')
```

### Rust
- Standard Tauri patterns
- Commands return `Result<T, String>` for error handling
- Async commands where needed

```rust
#[tauri::command]
fn get_log_path() -> Result<String, String> {
    // ...
}

#[tauri::command]
async fn remux_video(input_path: String) -> Result<String, String> {
    // ...
}
```

## Naming

### Variables
- React state: `camelCase` (`selectedVideo`, `isRecording`)
- Constants: `SCREAMING_SNAKE_CASE` (`CHANGELOG`, `APP_VERSION`)
- Styles: `camelCase` keys in `styles` object

### Functions
- React handlers: `handle*` or `on*` (`handleRecord`, `onVideoSelect`)
- Tauri commands: snake_case in Rust (`get_log_path`), camelCase in TS call

### Files
- Components: `PascalCase.tsx` (only `App.tsx` used)
- Config: `lowercase.config.ts/json`
- Rust: `snake_case.rs`

## Patterns

### View Navigation
```typescript
type View = 'record' | 'library' | 'detail' | 'settings'
const [view, setView] = useState<View>('record')
```

### LocalStorage
```typescript
// Load on mount
useEffect(() => {
  const stored = localStorage.getItem('sc2-videos')
  if (stored) setVideos(JSON.parse(stored))
}, [])

// Save on change
useEffect(() => {
  localStorage.setItem('sc2-videos', JSON.stringify(videos))
}, [videos])
```

### Async Operations with Logging
```typescript
const addLog = (msg: string) => {
  setLogs(prev => [...prev, `[${new Date().toISOString()}] ${msg}`])
}

try {
  addLog('Starting operation...')
  await someAsyncOperation()
  addLog('Operation complete')
} catch (err) {
  addLog(`ERROR: ${err}`)
}
```

## Error Handling

### Frontend
- Try/catch with user-facing alerts
- Debug logging to in-app log viewer
- Graceful degradation (e.g., FFmpeg optional)

### Backend (Rust)
- Return `Result<T, String>` from commands
- Error strings bubble up to frontend

### Cloud Functions
- HTTP status codes (401, 404, 500)
- JSON error responses

## Version Management

**CRITICAL**: All version numbers must stay in sync:
1. `package.json` - `"version": "x.y.z"`
2. `src-tauri/Cargo.toml` - `version = "x.y.z"`
3. `src-tauri/tauri.conf.json` - `"version": "x.y.z"`
4. `CLAUDE.md` - "Current Version: x.y.z"
5. `CHANGELOG.md` - New entry at top

Semantic versioning: `0.1.X` where X increments per change.
