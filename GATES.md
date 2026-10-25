# Gates: IGSH-629

OWNS: tools/check-admin-auth.mjs, tools/check-editor-workers.mjs, tools/check-video-cuts.mjs, tools/correction-source.mjs, tools/editor-contract.mjs, .github/workflows/checks.yml, CLAUDE.md, GATES.md, PR_BODY.md

Scope: enforce three repeated web mistake groups with offline PR contracts and real historical rejection controls, preserve existing checks and required runner labels, and document evidence. CODEX mode forbids local builds, tests and test copies; the operator also forbids publishing changes. No executable gate has been run, and source inspection is not runtime proof.

- [ ] G1: Access/browser authentication regressions are rejected while current code passes
  CHECK: node tools/check-admin-auth.mjs
  EXPECT: 8e5a2df^: rejected missing editor login hop
  EVIDENCE: pending

- [ ] G2: broken FFmpeg worker bootstrap regressions are rejected while current code passes
  CHECK: node tools/check-editor-workers.mjs
  EXPECT: 39ffbe6^: rejected broken worker bootstrap
  EVIDENCE: pending

- [ ] G3: broken stream-copy video cutting regressions are rejected while current code passes
  CHECK: node tools/check-video-cuts.mjs
  EXPECT: 9c44bdf^: rejected broken cutting pipeline
  EVIDENCE: pending

- [x] G4: runner labels, existing checks, deploy workflow and short CLAUDE.md are preserved
  EVIDENCE: manual source review: checks.yml:13 and gitleaks.yml:16 both say [self-hosted, contabo, screencast], inherited from concurrent commit 2e71d5f. checks.yml retains typecheck-and-test, npm ci, the code-comment step, typecheck, npm test and build; the three added commands follow dependency installation with fetch-depth 0 for historical controls. git diff 23ec084 -- .github/workflows/deploy.yml is empty. CLAUDE.md is 4039 bytes against the 5000-byte cap; its three new rows reference existing mjs files and introduce no npm script, board link, bucket or setting name. git diff --check exited zero. No production handler, dependency, existing test or baseline was edited by this session.

- [x] G5: evidence counts, historical snapshots and external-reference limitations are recorded accurately
  EVIDENCE: manual source review: PR_BODY.md lists the six auth incidents, five worker incidents and four cut incidents, with exact source snapshots used by the guards. Branch/squash duplicate f5abc90 is not counted again as 8e5a2df. Archived desktop code and already-enforced classes are distinguished; four R2 listing incidents are disclosed as a tie with cutting. Complete all-ref oneline history was read (381 commits initially, 384 after concurrent maintenance); matching raw git log -p was retrieved with credential redaction, and the selected source diffs were inspected directly. endless-testing PR 50 body/diff and screencast2-go PR 16 body/diff were read. The ticket URL returned only the sign-in page, not authenticated ticket content. No board write, commit, push or PR was performed by this session.

## Historical source review, not execution evidence

- G1: cb46575^ contains local cookie decoding outside _access.ts; 97452e3 and 7e850cf^ contain page credential reads; 8308e53^ combines the screenshot-delete Authorization header check with an upload-secret read; 76eb075^ embeds that credential in admin HTML. These satisfy the corresponding violation predicates. 8e5a2df^ returns editor HTML to a logged-out request where editorRedirects requires 302. Current middleware and both editor handlers were inspected. Six controls are wired into the command.
- G2: 4a6c53d^ uses the remote worker directly; b99e48c^ restores Worker before load; 0ab8b70^ downloads a worker bootstrap; d3b979d^ lacks an override across construction/load; 39ffbe6^ downloads the worker with unresolved relative imports. The harness records cross-origin worker construction and downloaded bootstraps, and the guard requires neither. Five controls are wired into the command; worker bundles and media are never fetched.
- G3: all four pre-fix snapshots use per-segment stream-copy commands and concat rather than the single re-encoding trim graph required by verify. Current MP4/WebM commands were traced against kept intervals 0–2.25, 3.5–6 and 7–10 seconds; audio failure invokes a second video-only graph. Four historical controls and four current format/audio combinations are wired into the command. No media encoding is claimed.

## Required handoff

Publish only through the operator's authorized process, then let the existing PR workflow run the three CHECK commands and all retained checks. Successful GitHub Actions logs are needed before any runtime gate may be marked met. The skill's executable gate-linter/checker was also not run: it must not become a back door for prohibited local tests. These abandonments record an authorization blocker, not successful completion or removal of the gates.

ABANDON: G1 Local test execution and publishing are forbidden; GitHub Actions runtime proof requires operator handoff.
ABANDON: G2 Local test execution and publishing are forbidden; GitHub Actions runtime proof requires operator handoff.
ABANDON: G3 Local test execution and publishing are forbidden; GitHub Actions runtime proof requires operator handoff.
