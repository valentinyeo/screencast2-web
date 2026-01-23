# Stack

## Languages

| Language   | Version | Usage                                    |
|------------|---------|------------------------------------------|
| Rust       | 2021 ed | Tauri backend, system integration        |
| TypeScript | ^5.9.3  | React frontend, Cloudflare Workers       |
| TOML       | -       | Cargo, Wrangler configuration            |
| JSON       | -       | Tauri, Vite, TypeScript config           |

## Frameworks

| Framework      | Version   | Purpose                        |
|----------------|-----------|--------------------------------|
| Tauri          | 2.x       | Desktop app framework          |
| React          | ^19.2.3   | UI components                  |
| Vite           | ^7.3.1    | Build tool / dev server        |
| Cloudflare Pages | -       | Serverless backend             |

## Runtime

- **Desktop**: Tauri webview (Windows)
- **Cloud**: Cloudflare Workers runtime

## Dependencies

### Frontend (package.json)

**Production:**
- `@tauri-apps/api: ^2.9.1` - Tauri IPC
- `@tauri-apps/plugin-dialog: ^2` - File dialogs
- `@tauri-apps/plugin-http: ^2.5.6` - HTTP requests
- `react: ^19.2.3` - UI framework
- `react-dom: ^19.2.3` - React DOM bindings

**Development:**
- `@tauri-apps/cli: ^2.9.6` - Tauri CLI
- `@vitejs/plugin-react: ^5.1.2` - Vite React plugin
- `typescript: ^5.9.3` - TypeScript compiler
- `vite: ^7.3.1` - Build tool

### Backend (Cargo.toml)

**Core:**
- `tauri: 2` (with tray-icon feature)
- `serde: 1` (with derive)
- `serde_json: 1`
- `chrono: 0.4`

**Tauri Plugins:**
- `tauri-plugin-single-instance: 2` - Single app enforcement
- `tauri-plugin-global-shortcut: 2` - Hotkey registration
- `tauri-plugin-shell: 2` - Shell commands
- `tauri-plugin-dialog: 2` - File/folder dialogs
- `tauri-plugin-fs: 2` - File system access
- `tauri-plugin-process: 2` - Process management
- `tauri-plugin-http: 2` - HTTP requests

## Configuration

### Build (vite.config.ts)
- Port: 5173 (strict)
- Target: esnext
- Minification: esbuild (release)
- Environment prefix: VITE_, TAURI_

### Tauri (tauri.conf.json)
- Window: 950x650px, resizable, centered
- Min dimensions: 500x400px
- Security: Asset protocol enabled, CSP: null
- Bundling: NSIS installer for Windows

### TypeScript (tsconfig.json)
- Target: ES2020
- Module: ESNext
- Strict mode enabled
- JSX: react-jsx

## Release Optimizations (Cargo.toml)
```toml
[profile.release]
opt-level = "z"      # Size optimization
lto = true           # Link Time Optimization
strip = true         # Symbol stripping
codegen-units = 1    # Single-threaded
panic = "abort"      # Minimal panic overhead
```
