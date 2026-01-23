# Structure

## Directory Layout

```
screencast2-tauri/
├── .claude/                    # Claude Code configuration
│   └── commands/
│       └── swap.md             # Hot-swap build command
├── .planning/                  # GSD planning documents
│   └── codebase/               # This folder
├── dist/                       # Vite build output
├── node_modules/               # npm dependencies
├── pages/                      # Cloudflare Pages backend
│   ├── functions/
│   │   ├── api/
│   │   │   └── upload.ts       # Video upload endpoint
│   │   ├── video/
│   │   │   └── [id].ts         # Video file server
│   │   └── [id].ts             # Video page renderer
│   ├── public/
│   │   └── index.html          # Landing page
│   └── wrangler.toml           # Cloudflare config
├── src/                        # React frontend
│   ├── App.tsx                 # Main component (ALL UI)
│   ├── main.tsx                # React entry
│   ├── styles.css              # Global styles
│   └── vite-env.d.ts           # Vite types
├── src-tauri/                  # Rust backend
│   ├── capabilities/
│   │   └── default.json        # Plugin permissions
│   ├── icons/                  # App icons
│   ├── src/
│   │   ├── lib.rs              # Tauri commands & setup
│   │   └── main.rs             # Rust entry
│   ├── build.rs                # Tauri build script
│   ├── Cargo.toml              # Rust dependencies
│   └── tauri.conf.json         # Tauri configuration
├── CHANGELOG.md                # Version history
├── CLAUDE.md                   # Development instructions
├── package.json                # npm config
├── package-lock.json           # npm lockfile
├── tsconfig.json               # TypeScript config
└── vite.config.ts              # Vite config
```

## Key Locations

### Frontend
- **All UI code**: `src/App.tsx` (monolithic, ~1756 lines)
- **Entry point**: `src/main.tsx`
- **Build output**: `dist/`

### Backend
- **Tauri commands**: `src-tauri/src/lib.rs`
- **App config**: `src-tauri/tauri.conf.json`
- **Permissions**: `src-tauri/capabilities/default.json`
- **Dependencies**: `src-tauri/Cargo.toml`

### Cloud
- **Functions**: `pages/functions/`
- **R2 config**: `pages/wrangler.toml`

### Configuration
- **TypeScript**: `tsconfig.json`
- **Vite**: `vite.config.ts`
- **Tauri**: `src-tauri/tauri.conf.json`
- **npm**: `package.json`
- **Rust**: `src-tauri/Cargo.toml`

## Naming Conventions

### Files
- React components: PascalCase (but only `App.tsx` exists)
- Config files: lowercase with dots (`tauri.conf.json`)
- Rust: snake_case (`lib.rs`)
- TypeScript: camelCase functions, PascalCase types

### Code
- React state: `camelCase` with `set` prefix (`count`, `setCount`)
- CSS-in-JS: `styles` object with camelCase keys
- Tauri commands: snake_case in Rust, camelCase in TS
- Constants: SCREAMING_SNAKE_CASE (`CHANGELOG`)

### Versions
- Format: `0.1.X` (patch version increments per change)
- Synced across: `package.json`, `Cargo.toml`, `tauri.conf.json`
