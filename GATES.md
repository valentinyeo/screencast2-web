# Gates: IGSH-629 compiler-free correction contracts

OWNS: tools/correction-source.mjs, tools/editor-contract.mjs, tools/check-admin-auth.mjs, tools/check-editor-workers.mjs, tools/check-video-cuts.mjs, GATES.md

Scope: replace compiler API queries with source-text scanning, without dependencies or code comments, preserving messages, rules, historical controls, real VM callbacks and existing CI commands.

Executable proof is the GitHub Actions run on the pushed branch ceo/IGSH-629. No local builds, tests, test copies, gate checker or gate linter may run in CODEX mode. This session must not commit, push, open a PR or write to HyperTask. Source inspection is not executable proof; every runtime gate remains pending until the operator publishes and GitHub Actions passes on these changes.

- [ ] G1: admin auth rejects all historical controls and keeps the current functions clean
  CHECK: node tools/check-admin-auth.mjs
  EXPECT: Admin auth: current contract and all historical controls passed
  EVIDENCE: pending

  Historical rejection controls: cb46575^:pages/functions/[id].ts (unsigned-cookie); 97452e3:pages/functions/[id].ts (browser-credential); 8308e53^:pages/functions/api/admin/delete-screenshots.ts (browser-bearer); 7e850cf^:pages/functions/edit/[id].ts (browser-credential); 76eb075^:pages/functions/admin.ts (browser-credential); 8e5a2df^:pages/functions/[id].ts (missing editor login hop). Current pages/functions/**/*.ts must have no rule violations; current pages/functions/[id].ts and pages/functions/edit/[id].ts must redirect logged-out editors with the login-loop guard, and pages/functions/api/admin/_middleware.ts must retain its Access guard.

- [ ] G2: editor worker contract rejects every broken historical bootstrap and keeps the current video editor clean
  CHECK: node tools/check-editor-workers.mjs
  EXPECT: Editor workers: current contract and all historical controls passed
  EVIDENCE: pending

  Historical rejection controls: 4a6c53d^, b99e48c^, 0ab8b70^, d3b979d^ and 39ffbe6^, each for pages/functions/edit/video/[id].ts. The current version of that file must keep a self-contained blob Worker override across FFmpeg construction and load and restore the browser Worker afterward. The real save callback must execute through node:vm with the existing offline FFmpeg/Worker doubles.

- [ ] G3: video cutting contract rejects every broken historical pipeline and keeps the current video editor clean
  CHECK: node tools/check-video-cuts.mjs
  EXPECT: Video cuts: current contract and all historical controls passed
  EVIDENCE: pending

  Historical rejection controls: 19b6874^, 2921370^, d7e2e98^ and 9c44bdf^, each for pages/functions/edit/video/[id].ts. The current version of that file must preserve exact kept intervals with trim/concat re-encoding for WebM and MP4, both with audio and with the video-only retry. The real save callback must execute through node:vm with the existing offline FFmpeg/Worker doubles.

## Required handoff

The operator must publish the branch through an authorized process and provide its successful GitHub Actions run before G1–G3 can be marked met. No existing run can prove uncommitted changes. Local source review may be recorded below, but cannot replace those runtime gates.

## Exact source patterns

Admin rules in tools/check-admin-auth.mjs:7–14:

- unsigned-cookie: `file !== 'pages/functions/_access.ts' && text.includes('CF_Authorization')`.
- Shared credential read: `/(?:\.\s*(?:UPLOAD_SECRET|GEMINI_API_KEY)\b|\[\s*(['"])(?:UPLOAD_SECRET|GEMINI_API_KEY)\1\s*\])/`.
- browser-credential: `/<!doctype\b|<html\b/i` together with the shared credential-read pattern.
- browser-bearer: `/\/api\/admin\/(?:save-screenshot|delete-screenshots|rebuild-topics)\.ts$/` together with the shared credential-read pattern and `/\.\s*headers\s*\.\s*get\s*\(\s*(['"])Authorization\1\s*\)/`.

Blob Worker relative-import detection in tools/editor-contract.mjs:28–29:

- Static import/export: `/\b(?:import|export)\s+(?:[^;]*?\bfrom\s*)?(['"])\.[^'"]*\1/`.
- Dynamic import/importScripts argument scan: `/\b(?:import|importScripts)\s*\(([^)]*)\)/g`, then `/(['"])\.[^'"]*\1/` within each captured argument list.

Save extraction in tools/correction-source.mjs:33–40:

- HTML declaration: `` /\bconst\s+html\s*=\s*`/ ``.
- Script bodies: `/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi`.
- Callback: `/^([ \t]*)saveBtn\.addEventListener\(\s*['"]click['"]\s*,\s*([\s\S]*?^\1\})\s*\);/gm`. The closing callback brace must have the listener's indentation; nested callbacks and the escaped Worker template remain inside the capture.
- Dynamic FFmpeg imports: `/^(\s*const\s+\{[^}\n]*\}\s*=\s*await\s+)import(?=\s*\()/gm`, replaced with `$1importModule`. This leaves imports inside the Worker string untouched.

The captured callback is cooked as its original enclosing template literal through node:vm, preserving escaped backticks and backslashes before the actual callback is executed by saveContract. The handler loader strips named imports/exports, interface blocks, PagesFunction annotations, the string/VideoPageMeta assertions and the typed parameters/return values present in the actual editor handlers; its VM execution and mocked imports remain intact.

## Source review only

- G1: inspected all five named historical source snapshots. The old browser pages have doctype/html plus context.env.UPLOAD_SECRET reads; the old delete action combines that property read with request.headers.get('Authorization'); cb46575^ mentions CF_Authorization outside _access.ts. Current HTML handlers only retain credential names in Env declarations, not property reads; the three guarded action files do not read credentials. Current CF_Authorization use is confined to _access.ts. Editor redirect and middleware assertions, historical revision arrays and console lines are unchanged.
- G2/G3: inspected the current save callback and all nine historical callback snapshots. Every snapshot has the same script/listener indentation boundaries; callbacks contain escaped backticks/backslashes but no server-side template interpolation. The existing FFmpeg module imports use destructuring const declarations with await import, so the replacement pattern covers both. Worker doubles, FFmpeg doubles, current format/audio combinations, historical control arrays, verification assertions and console output are unchanged apart from the Worker source scanner.
- Source search found no typescript package reference, compiler API use, parse or nodes reference in the five scoped tools. tools/check-editor-workers.mjs and tools/check-video-cuts.mjs required no edits: they already consume the shared helpers without importing the compiler directly. No dependencies, production handlers, workflow files or code comments were added. git diff --check passed. No local executable contract, build, test or test copy was run.

ABANDON: G1 Runtime proof cannot be obtained in this authorized session: local tests and publishing are forbidden. Operator must publish the branch and collect the GitHub Actions admin-auth result.
ABANDON: G2 Runtime proof cannot be obtained in this authorized session: local tests and publishing are forbidden. Operator must publish the branch and collect the GitHub Actions editor-workers result.
ABANDON: G3 Runtime proof cannot be obtained in this authorized session: local tests and publishing are forbidden. Operator must publish the branch and collect the GitHub Actions video-cuts result.
