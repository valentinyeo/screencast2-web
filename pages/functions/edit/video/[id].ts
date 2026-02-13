interface Env {
  VIDEOS: R2Bucket;
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const id = context.params.id as string;

  // Check video exists (try webm then mp4)
  let ext = 'webm';
  let videoHead = await context.env.VIDEOS.head(`${id}.webm`);
  if (!videoHead) {
    videoHead = await context.env.VIDEOS.head(`${id}.mp4`);
    if (videoHead) ext = 'mp4';
  }

  if (!videoHead) {
    return new Response('Video not found', { status: 404 });
  }

  const fileSize = videoHead.size;
  const fileSizeMB = (fileSize / (1024 * 1024)).toFixed(1);

  // Get metadata for filename
  let filename = id;
  try {
    const metaObj = await context.env.VIDEOS.get(`${id}.json`);
    if (metaObj) {
      const meta = await metaObj.json() as { filename?: string };
      if (meta.filename) filename = meta.filename;
    }
  } catch {}

  const html = `<!DOCTYPE html>
<html lang="en" style="color-scheme: dark;">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <meta name="theme-color" content="#000">
  <title>Edit: ${filename} - Screencast2</title>
  <style>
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
      --bg: #1c1c1c;
      --bg-secondary: #161616;
      --bg-tertiary: #262626;
      --border: #383838;
      --border-hover: #505050;
      --fg: #ffffff;
      --fg-secondary: #a1a1a1;
      --fg-tertiary: #777777;
      --accent: #0070f3;
      --accent-hover: #005cc5;
      --success: #22c55e;
      --warning: #f59e0b;
      --danger: #ff4444;
    }
    :root.light {
      --bg: #ffffff; --bg-secondary: #fafafa; --bg-tertiary: #f5f5f5;
      --fg: #000000; --fg-secondary: #666666; --fg-tertiary: #888888;
      --border: #eaeaea; --border-hover: #ccc;
    }
    :root.black {
      --bg: #000000; --bg-secondary: #000000; --bg-tertiary: #111111;
      --fg: #ffffff; --fg-secondary: #a1a1a1; --fg-tertiary: #777777;
      --border: #222222; --border-hover: #444444;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { height: 100%; overflow: hidden; }
    body {
      font-family: 'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: var(--bg);
      color: var(--fg);
      display: flex;
      flex-direction: column;
    }

    /* Toolbar */
    .toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 16px;
      height: 48px;
      background: var(--bg-secondary);
      border-bottom: 1px solid var(--border);
      flex-shrink: 0;
    }
    .toolbar-left, .toolbar-center, .toolbar-right {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .toolbar-center { flex: 1; justify-content: center; }

    .btn {
      padding: 6px 14px;
      font-size: 12px;
      font-family: inherit;
      background: transparent;
      border: 1px solid var(--border);
      color: var(--fg-secondary);
      border-radius: 6px;
      cursor: pointer;
      transition: color 0.15s, border-color 0.15s, background 0.15s;
      white-space: nowrap;
    }
    .btn:hover { color: var(--fg); background: rgba(255,255,255,0.06); border-color: var(--border-hover); }
    .btn.active { color: var(--fg); border-color: var(--accent); background: rgba(0,112,243,0.12); }
    .btn.primary { background: var(--accent); border-color: var(--accent); color: var(--fg); }
    .btn.primary:hover { background: var(--accent-hover); }
    .btn.primary:disabled { opacity: 0.4; cursor: not-allowed; }
    .btn.danger:hover { color: var(--danger); border-color: #550000; background: #1a0505; }
    .btn-icon { padding: 6px 8px; font-size: 14px; min-width: 32px; text-align: center; }
    .label { font-size: 12px; color: var(--fg-tertiary); }
    .time-display {
      font-family: 'Geist Mono', monospace;
      font-size: 13px;
      color: var(--fg-secondary);
      min-width: 100px;
      text-align: center;
    }

    /* Video area */
    .video-area {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--bg);
      min-height: 0;
      position: relative;
    }
    .video-area video {
      max-width: 100%;
      max-height: 100%;
      width: 100%;
    }

    /* Warning overlay for large files */
    .size-warning {
      position: absolute;
      top: 12px;
      right: 12px;
      background: rgba(245, 158, 11, 0.15);
      border: 1px solid rgba(245, 158, 11, 0.3);
      border-radius: 6px;
      padding: 6px 12px;
      font-size: 11px;
      color: var(--warning);
    }

    /* Timeline */
    .timeline-container {
      flex-shrink: 0;
      padding: 12px 16px 16px;
      background: var(--bg-secondary);
      border-top: 1px solid var(--border);
    }

    .timeline-controls {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 8px;
    }

    .timeline-hint {
      flex: 1;
      font-size: 12px;
      color: var(--fg-tertiary);
      text-align: center;
      transition: opacity 0.4s;
    }
    .timeline-hint.hidden { opacity: 0; pointer-events: none; }

    .timeline {
      position: relative;
      height: 72px;
      background: var(--bg-tertiary);
      border-radius: 6px;
      overflow: visible;
      cursor: crosshair;
      user-select: none;
      touch-action: manipulation;
    }

    /* Thumbnail & waveform canvases */
    .timeline-thumbnails, .timeline-waveform {
      position: absolute;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      border-radius: 6px;
      pointer-events: none;
    }
    .timeline-thumbnails { opacity: 0.35; z-index: 1; }
    .timeline-waveform { z-index: 2; }

    /* Progress bar */
    .timeline-progress {
      position: absolute;
      top: 0;
      left: 0;
      height: 100%;
      width: 0;
      background: rgba(255, 255, 255, 0.05);
      pointer-events: none;
      border-radius: 6px 0 0 6px;
      z-index: 3;
    }

    /* Playhead */
    .timeline-playhead {
      position: absolute;
      top: 0;
      width: 12px;
      height: 100%;
      margin-left: -5px;
      background: transparent;
      pointer-events: auto;
      cursor: ew-resize;
      z-index: 10;
      transition: left 0.05s linear;
    }
    .timeline-playhead::after {
      content: '';
      position: absolute;
      top: 0;
      left: 5px;
      width: 2px;
      height: 100%;
      background: var(--fg);
    }
    .timeline-playhead.scrubbing {
      transition: none;
    }

    /* Timeline ruler */
    .timeline-ruler {
      position: relative;
      height: 20px;
      margin-top: 2px;
    }
    .timeline-ruler-tick {
      position: absolute;
      top: 0;
      font-size: 10px;
      font-family: 'Geist Mono', monospace;
      color: var(--fg-tertiary);
      transform: translateX(-50%);
    }
    .timeline-ruler-tick::before {
      content: '';
      position: absolute;
      top: -4px;
      left: 50%;
      width: 1px;
      height: 4px;
      background: var(--fg-tertiary);
    }

    /* Processing log */
    .processing-log {
      margin-top: 16px;
      max-height: 200px;
      overflow-y: auto;
      font-family: 'Geist Mono', monospace;
      font-size: 11px;
      color: var(--fg-tertiary);
      text-align: left;
      padding: 8px 12px;
      background: var(--bg);
      border-radius: 4px;
      border: 1px solid var(--border);
      width: 400px;
    }

    /* Time tooltip */
    .timeline-tooltip {
      position: absolute;
      top: -30px;
      transform: translateX(-50%);
      padding: 3px 8px;
      font-size: 11px;
      font-family: 'Geist Mono', monospace;
      background: var(--bg-tertiary);
      border: 1px solid var(--border);
      border-radius: 4px;
      color: var(--fg-secondary);
      pointer-events: none;
      opacity: 0;
      transition: opacity 0.15s;
      white-space: nowrap;
      z-index: 20;
    }
    .timeline:hover .timeline-tooltip,
    .timeline.dragging .timeline-tooltip { opacity: 1; }

    /* Drag preview */
    .drag-preview {
      position: absolute;
      top: 0;
      height: 100%;
      background: rgba(255, 0, 0, 0.2);
      border-left: 2px solid rgba(255, 0, 0, 0.5);
      border-right: 2px solid rgba(255, 0, 0, 0.5);
      pointer-events: none;
      display: none;
      z-index: 6;
    }

    /* Cut zones */
    .cut-zone {
      position: absolute;
      top: 0;
      height: 100%;
      background: rgba(255, 0, 0, 0.25);
      border-left: 2px solid rgba(255, 0, 0, 0.6);
      border-right: 2px solid rgba(255, 0, 0, 0.6);
      z-index: 5;
      cursor: pointer;
    }
    .cut-zone:hover {
      background: rgba(255, 0, 0, 0.35);
    }
    .cut-zone.selected {
      background: rgba(255, 0, 0, 0.4);
      border-color: rgba(255, 80, 80, 0.9);
      box-shadow: 0 0 0 1px rgba(255, 80, 80, 0.3);
    }
    .cut-zone-label {
      position: absolute;
      top: 2px;
      left: 4px;
      font-size: 9px;
      color: rgba(255, 100, 100, 0.8);
      pointer-events: none;
    }

    /* Resize handles */
    .cut-zone-handle {
      position: absolute;
      top: 0;
      width: 6px;
      height: 100%;
      cursor: ew-resize;
      z-index: 7;
    }
    .cut-zone-handle.left { left: -3px; }
    .cut-zone-handle.right { right: -3px; }

    /* Cut start marker (for I/O fallback) */
    .cut-start-marker {
      position: absolute;
      top: 0;
      width: 2px;
      height: 100%;
      background: var(--danger);
      z-index: 8;
      pointer-events: none;
    }

    /* Cuts list */
    .cuts-list {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 8px;
      min-height: 24px;
    }
    .cut-chip {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 4px 8px;
      font-size: 11px;
      font-family: 'Geist Mono', monospace;
      background: #1a0505;
      border: 1px solid #330000;
      border-radius: 4px;
      color: #ff8888;
      cursor: pointer;
    }
    .cut-chip.selected {
      border-color: #660000;
      background: #2a0808;
    }
    .cut-chip-remove {
      background: none;
      border: none;
      color: var(--danger);
      cursor: pointer;
      font-size: 14px;
      padding: 0 2px;
      line-height: 1;
    }
    .cut-chip-remove:hover { color: #ff6666; }

    /* Onboarding hint */
    .onboarding-hint {
      position: absolute;
      bottom: 160px;
      left: 50%;
      transform: translateX(-50%);
      padding: 8px 16px;
      font-size: 13px;
      color: var(--fg-secondary);
      background: var(--bg-secondary);
      border: 1px solid var(--border);
      border-radius: 8px;
      z-index: 50;
      transition: opacity 0.5s;
      pointer-events: none;
      white-space: nowrap;
    }
    .onboarding-hint.hidden { opacity: 0; }

    /* Shortcuts panel */
    .shortcuts-panel {
      position: fixed;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      padding: 24px;
      background: var(--bg-secondary);
      border: 1px solid var(--border);
      border-radius: 12px;
      z-index: 90;
      display: none;
      min-width: 280px;
    }
    .shortcuts-panel.show { display: block; }
    .shortcuts-panel h3 {
      font-size: 14px;
      font-weight: 600;
      margin-bottom: 12px;
      color: var(--fg);
    }
    .shortcuts-panel table { width: 100%; border-collapse: collapse; }
    .shortcuts-panel td {
      padding: 4px 0;
      font-size: 12px;
      color: var(--fg-secondary);
    }
    .shortcuts-panel td:first-child {
      font-family: 'Geist Mono', monospace;
      color: var(--fg-tertiary);
      padding-right: 16px;
      white-space: nowrap;
    }
    .shortcuts-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0,0,0,0.5);
      z-index: 89;
      display: none;
    }
    .shortcuts-backdrop.show { display: block; }

    /* Processing overlay */
    .overlay {
      position: fixed;
      inset: 0;
      background: rgba(0,0,0,0.85);
      display: none;
      align-items: center;
      justify-content: center;
      z-index: 100;
      flex-direction: column;
      gap: 16px;
    }
    .overlay.show { display: flex; }
    .overlay-box {
      padding: 24px 40px;
      background: var(--bg-secondary);
      border: 1px solid var(--border);
      border-radius: 8px;
      text-align: center;
    }
    .overlay-title { font-size: 16px; font-weight: 600; margin-bottom: 8px; }
    .overlay-status { font-size: 13px; color: var(--fg-secondary); }
    .progress-bar {
      width: 300px;
      height: 4px;
      background: var(--bg-tertiary);
      border-radius: 2px;
      overflow: hidden;
      margin-top: 12px;
    }
    .progress-fill {
      height: 100%;
      background: var(--accent);
      width: 0%;
      transition: width 0.3s;
    }

    /* Back to Admin link */
    .back-to-admin {
      font-size: 13px;
      color: var(--fg-secondary);
      text-decoration: none;
      padding: 8px 16px;
      display: inline-block;
      background: var(--bg-secondary);
      border-bottom: 1px solid var(--border);
      width: 100%;
      transition: color 0.2s;
    }
    .back-to-admin:hover { color: var(--fg); }
    .theme-menu{position:fixed;top:6px;right:16px;z-index:100;display:inline-flex}
    .theme-btn{padding:4px 10px;font-size:13px;background:transparent;border:1px solid var(--border);color:var(--fg-secondary);border-radius:6px;cursor:pointer;line-height:1;transition:color .2s,border-color .2s}.theme-btn:hover{color:var(--fg);border-color:var(--border-hover)}
    .theme-dd{display:none;position:absolute;top:calc(100% + 4px);right:0;background:var(--bg-secondary);border:1px solid var(--border);border-radius:8px;padding:4px;z-index:200;min-width:140px;box-shadow:0 4px 12px rgba(0,0,0,.4)}.theme-dd.open{display:block}
    .theme-opt{display:flex;align-items:center;gap:8px;width:100%;padding:7px 10px;font-size:13px;background:none;border:none;color:var(--fg-secondary);border-radius:4px;cursor:pointer;font-family:inherit;white-space:nowrap}.theme-opt:hover{background:var(--bg-tertiary);color:var(--fg)}.theme-opt.active{color:var(--accent)}
    .theme-dot{width:14px;height:14px;border-radius:50%;border:1px solid rgba(128,128,128,.3);flex-shrink:0}

    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        transition-duration: 0.01ms !important;
        animation-duration: 0.01ms !important;
      }
    }
  </style>
  <script>!function(){var h=document.documentElement,s=localStorage.getItem('sc2-theme');if(s==='light'){h.classList.add('light');h.style.colorScheme='light'}else if(s==='black'){h.classList.add('black')}}()</script>
</head>
<body>
  <!-- Back to Admin -->
  <a href="/admin" class="back-to-admin">\u2190 Admin</a>
  <div class="theme-menu"><button class="theme-btn" onclick="document.getElementById('theme-dd').classList.toggle('open');event.stopPropagation()" title="Theme">&#9681;</button><div class="theme-dd" id="theme-dd"><button class="theme-opt" data-theme="light" onclick="setTheme('light')"><span class="theme-dot" style="background:#fff"></span>Day</button><button class="theme-opt" data-theme="dark" onclick="setTheme('dark')"><span class="theme-dot" style="background:#1c1c1c"></span>Dark</button><button class="theme-opt" data-theme="black" onclick="setTheme('black')"><span class="theme-dot" style="background:#000"></span>Black</button></div></div>

  <!-- Toolbar -->
  <div class="toolbar">
    <div class="toolbar-left">
      <button class="btn" id="cancelBtn" title="Cancel (Esc)">Cancel</button>
      <span class="label">${filename}</span>
    </div>
    <div class="toolbar-center">
      <span class="time-display" id="timeDisplay">0:00 / 0:00</span>
    </div>
    <div class="toolbar-right">
      <button class="btn" id="undoBtn" title="Undo last cut (Ctrl+Z)">Undo</button>
      <button class="btn primary" id="saveBtn" title="Process & Save (Ctrl+S)" disabled>Save</button>
    </div>
  </div>

  <!-- Video -->
  <div class="video-area">
    <video id="video" preload="auto" controls>
      <source src="/video/${id}" type="video/${ext}">
    </video>
    ${parseFloat(fileSizeMB) > 200 ? '<div class="size-warning">Large file (' + fileSizeMB + ' MB) — editing may be slow</div>' : ''}
  </div>

  <!-- Onboarding hint -->
  <div class="onboarding-hint" id="onboardingHint">Drag on timeline to select sections to cut</div>

  <!-- Timeline -->
  <div class="timeline-container">
    <div class="timeline-controls">
      <button class="btn" id="playPauseBtn" title="Play/Pause (Space)">Play</button>
      <button class="btn" id="removeSilencesBtn" title="Auto-detect and cut silent sections">Remove Silences</button>
      <span class="timeline-hint" id="timelineHintText">Drag on timeline to select sections to cut</span>
      <button class="btn danger" id="clearCutsBtn" title="Clear all cuts">Clear All</button>
      <button class="btn btn-icon" id="shortcutsBtn" title="Keyboard shortcuts (?)">?</button>
    </div>
    <div class="timeline" id="timeline">
      <canvas class="timeline-thumbnails" id="thumbnailCanvas"></canvas>
      <canvas class="timeline-waveform" id="waveformCanvas"></canvas>
      <div class="timeline-progress" id="timelineProgress"></div>
      <div class="timeline-playhead" id="playhead" style="left: 0;"></div>
      <div id="cutStartMarker" class="cut-start-marker" style="display: none;"></div>
      <div class="drag-preview" id="dragPreview"></div>
      <div id="cutZonesContainer"></div>
      <div class="timeline-tooltip" id="timelineTooltip">0:00</div>
    </div>
    <div class="timeline-ruler" id="timelineRuler"></div>
    <div class="cuts-list" id="cutsList"></div>
  </div>

  <!-- Shortcuts panel -->
  <div class="shortcuts-backdrop" id="shortcutsBackdrop"></div>
  <div class="shortcuts-panel" id="shortcutsPanel">
    <h3>Keyboard Shortcuts</h3>
    <table>
      <tr><td>Space</td><td>Play / Pause</td></tr>
      <tr><td>I / O</td><td>Mark start / end of cut</td></tr>
      <tr><td>Delete</td><td>Remove selected cut</td></tr>
      <tr><td>Ctrl+Z</td><td>Undo last cut</td></tr>
      <tr><td>Ctrl+S</td><td>Save</td></tr>
      <tr><td>&#x2190; &#x2192;</td><td>Seek 1s (Shift: 5s)</td></tr>
      <tr><td>Esc</td><td>Cancel / Close panel</td></tr>
      <tr><td>?</td><td>Toggle this panel</td></tr>
    </table>
  </div>

  <!-- Processing overlay -->
  <div class="overlay" id="processingOverlay">
    <div class="overlay-box">
      <div class="overlay-title">Processing Video</div>
      <div class="overlay-status" id="processingStatus">Loading ffmpeg...</div>
      <div class="progress-bar">
        <div class="progress-fill" id="progressFill"></div>
      </div>
      <div class="processing-log" id="processingLog"></div>
    </div>
  </div>

  <script type="module">
    const VIDEO_ID = '${id}';
    const VIDEO_EXT = '${ext}';
    const FILE_SIZE_MB = ${fileSizeMB};
    const video = document.getElementById('video');
    const timeline = document.getElementById('timeline');
    const playhead = document.getElementById('playhead');
    const timelineProgress = document.getElementById('timelineProgress');
    const cutZonesContainer = document.getElementById('cutZonesContainer');
    const cutsList = document.getElementById('cutsList');
    const cutStartMarker = document.getElementById('cutStartMarker');
    const timeDisplay = document.getElementById('timeDisplay');
    const playPauseBtn = document.getElementById('playPauseBtn');
    const clearCutsBtn = document.getElementById('clearCutsBtn');
    const undoBtn = document.getElementById('undoBtn');
    const saveBtn = document.getElementById('saveBtn');
    const cancelBtn = document.getElementById('cancelBtn');
    const processingOverlay = document.getElementById('processingOverlay');
    const processingStatus = document.getElementById('processingStatus');
    const progressFill = document.getElementById('progressFill');
    const timelineTooltip = document.getElementById('timelineTooltip');
    const dragPreview = document.getElementById('dragPreview');
    const onboardingHint = document.getElementById('onboardingHint');
    const shortcutsPanel = document.getElementById('shortcutsPanel');
    const shortcutsBackdrop = document.getElementById('shortcutsBackdrop');
    const shortcutsBtn = document.getElementById('shortcutsBtn');
    const thumbnailCanvas = document.getElementById('thumbnailCanvas');
    const waveformCanvas = document.getElementById('waveformCanvas');
    const timelineRuler = document.getElementById('timelineRuler');
    const processingLog = document.getElementById('processingLog');
    const removeSilencesBtn = document.getElementById('removeSilencesBtn');

    let cuts = []; // Array of { start, end } in seconds
    let cutStartTime = null; // Pending cut start (I/O fallback)
    let duration = 0;
    let selectedCutIdx = -1;

    // Scrub state
    let isScrubbing = false;

    // Drag state
    let isDragging = false;
    let dragStartX = 0;
    let dragStartTime = 0;
    let dragCurrentTime = 0;
    const DRAG_THRESHOLD = 5;

    // Resize state
    let isResizing = false;
    let resizeIdx = -1;
    let resizeEdge = null;

    // Onboarding hint auto-dismiss
    let onboardingTimer = setTimeout(() => {
      onboardingHint.classList.add('hidden');
    }, 6000);

    function dismissOnboarding() {
      clearTimeout(onboardingTimer);
      onboardingHint.classList.add('hidden');
    }

    // Format time as M:SS or H:MM:SS
    function fmtTime(s) {
      if (isNaN(s)) return '0:00';
      const h = Math.floor(s / 3600);
      const m = Math.floor((s % 3600) / 60);
      const sec = Math.floor(s % 60);
      if (h > 0) return h + ':' + String(m).padStart(2, '0') + ':' + String(sec).padStart(2, '0');
      return m + ':' + String(sec).padStart(2, '0');
    }

    // Render time ruler below timeline
    function renderRuler() {
      timelineRuler.innerHTML = '';
      if (!duration) return;
      let interval;
      if (duration < 30) interval = 5;
      else if (duration < 120) interval = 10;
      else if (duration < 600) interval = 30;
      else interval = 60;
      for (let t = 0; t <= duration; t += interval) {
        const tick = document.createElement('div');
        tick.className = 'timeline-ruler-tick';
        tick.style.left = ((t / duration) * 100) + '%';
        tick.textContent = fmtTime(t);
        timelineRuler.appendChild(tick);
      }
    }

    // Log a step to the processing log panel
    function logStep(msg) {
      const line = document.createElement('div');
      line.textContent = msg;
      processingLog.appendChild(line);
      processingLog.scrollTop = processingLog.scrollHeight;
      console.log('[save]', msg);
    }

    // Update time display
    function updateTime() {
      timeDisplay.textContent = fmtTime(video.currentTime) + ' / ' + fmtTime(duration);
    }

    // Update playhead position
    function updatePlayhead() {
      if (!duration) return;
      const pct = (video.currentTime / duration) * 100;
      playhead.style.left = pct + '%';
      timelineProgress.style.width = pct + '%';
      updateTime();
    }

    video.addEventListener('loadedmetadata', () => {
      duration = video.duration;
      updateTime();
      renderRuler();
      generateThumbnails();
      generateWaveform();
    });

    video.addEventListener('timeupdate', updatePlayhead);

    video.addEventListener('play', () => { playPauseBtn.textContent = 'Pause'; });
    video.addEventListener('pause', () => { playPauseBtn.textContent = 'Play'; });

    // Play/Pause
    playPauseBtn.addEventListener('click', () => {
      if (video.paused) video.play();
      else video.pause();
    });

    // Helper: get time from mouse position on timeline
    function getTimeFromEvent(e) {
      const rect = timeline.getBoundingClientRect();
      const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      return pct * duration;
    }

    // Timeline hover tooltip
    timeline.addEventListener('mousemove', (e) => {
      if (isResizing) return;
      const t = getTimeFromEvent(e);
      timelineTooltip.textContent = fmtTime(t);
      const rect = timeline.getBoundingClientRect();
      const left = e.clientX - rect.left;
      timelineTooltip.style.left = left + 'px';

      if (isDragging) {
        dragCurrentTime = t;
        updateDragPreview();
      }
    });

    timeline.addEventListener('mouseleave', () => {
      if (!isDragging) {
        timelineTooltip.style.opacity = '0';
      }
    });

    timeline.addEventListener('mouseenter', () => {
      timelineTooltip.style.opacity = '1';
    });

    // Playhead scrubbing
    playhead.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      isScrubbing = true;
      playhead.classList.add('scrubbing');
      video.pause();

      const onScrubMove = (ev) => {
        const t = getTimeFromEvent(ev);
        video.currentTime = t;
        updatePlayhead();
      };

      const onScrubUp = () => {
        document.removeEventListener('mousemove', onScrubMove);
        document.removeEventListener('mouseup', onScrubUp);
        isScrubbing = false;
        playhead.classList.remove('scrubbing');
      };

      document.addEventListener('mousemove', onScrubMove);
      document.addEventListener('mouseup', onScrubUp);
    });

    // Drag-to-select state machine
    timeline.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      if (isResizing) return;
      if (e.target.closest('.cut-zone')) return;

      dragStartX = e.clientX;
      dragStartTime = getTimeFromEvent(e);
      isDragging = false;
      dismissOnboarding();

      const onMouseMove = (ev) => {
        const dx = Math.abs(ev.clientX - dragStartX);
        if (!isDragging && dx >= DRAG_THRESHOLD) {
          isDragging = true;
          timeline.classList.add('dragging');
          dragPreview.style.display = 'block';
        }
        if (isDragging) {
          dragCurrentTime = getTimeFromEvent(ev);
          updateDragPreview();
          timelineTooltip.textContent = fmtTime(dragCurrentTime);
          const rect = timeline.getBoundingClientRect();
          timelineTooltip.style.left = (ev.clientX - rect.left) + 'px';
        }
      };

      const onMouseUp = (ev) => {
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp);

        if (isDragging) {
          isDragging = false;
          timeline.classList.remove('dragging');
          dragPreview.style.display = 'none';

          const endTime = getTimeFromEvent(ev);
          const start = Math.min(dragStartTime, endTime);
          const end = Math.max(dragStartTime, endTime);

          if (end - start >= 0.5) {
            addCut(start, end);
          }
        } else {
          // Short click — seek
          const t = getTimeFromEvent(ev);
          video.currentTime = t;
          updatePlayhead();
        }
      };

      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
    });

    function updateDragPreview() {
      const start = Math.min(dragStartTime, dragCurrentTime);
      const end = Math.max(dragStartTime, dragCurrentTime);
      const leftPct = (start / duration) * 100;
      const widthPct = ((end - start) / duration) * 100;
      dragPreview.style.left = leftPct + '%';
      dragPreview.style.width = widthPct + '%';
    }

    // Cut zone resize
    function startResize(idx, edge, e) {
      e.stopPropagation();
      e.preventDefault();
      isResizing = true;
      resizeIdx = idx;
      resizeEdge = edge;
      selectedCutIdx = idx;

      const onMouseMove = (ev) => {
        const t = getTimeFromEvent(ev);
        const cut = cuts[resizeIdx];
        if (!cut) return;
        if (resizeEdge === 'left') {
          cut.start = Math.max(0, Math.min(t, cut.end - 0.1));
        } else {
          cut.end = Math.min(duration, Math.max(t, cut.start + 0.1));
        }
        renderCuts();
        timelineTooltip.textContent = fmtTime(t);
        const rect = timeline.getBoundingClientRect();
        timelineTooltip.style.left = (ev.clientX - rect.left) + 'px';
        timelineTooltip.style.opacity = '1';
      };

      const onMouseUp = () => {
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp);
        isResizing = false;
        // Re-merge after resize
        cuts.sort((a, b) => a.start - b.start);
        const merged = [cuts[0]];
        for (let i = 1; i < cuts.length; i++) {
          const prev = merged[merged.length - 1];
          if (cuts[i].start <= prev.end) {
            prev.end = Math.max(prev.end, cuts[i].end);
          } else {
            merged.push(cuts[i]);
          }
        }
        cuts = merged;
        renderCuts();
      };

      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
    }

    function addCut(start, end) {
      // Merge overlapping cuts
      cuts.push({ start, end });
      cuts.sort((a, b) => a.start - b.start);

      // Merge overlapping
      const merged = [cuts[0]];
      for (let i = 1; i < cuts.length; i++) {
        const prev = merged[merged.length - 1];
        if (cuts[i].start <= prev.end) {
          prev.end = Math.max(prev.end, cuts[i].end);
        } else {
          merged.push(cuts[i]);
        }
      }
      cuts = merged;
      selectedCutIdx = -1;
      renderCuts();
      saveBtn.disabled = cuts.length === 0;
    }

    function removeCut(idx) {
      cuts.splice(idx, 1);
      if (selectedCutIdx === idx) selectedCutIdx = -1;
      else if (selectedCutIdx > idx) selectedCutIdx--;
      renderCuts();
      saveBtn.disabled = cuts.length === 0;
    }

    function selectCut(idx, e) {
      if (e) e.stopPropagation();
      selectedCutIdx = (selectedCutIdx === idx) ? -1 : idx;
      renderCuts();
    }

    function renderCuts() {
      // Render cut zones on timeline
      cutZonesContainer.innerHTML = '';
      cuts.forEach((cut, idx) => {
        const leftPct = (cut.start / duration) * 100;
        const widthPct = ((cut.end - cut.start) / duration) * 100;
        const zone = document.createElement('div');
        zone.className = 'cut-zone' + (idx === selectedCutIdx ? ' selected' : '');
        zone.style.left = leftPct + '%';
        zone.style.width = widthPct + '%';
        zone.innerHTML = '<span class="cut-zone-label">Cut ' + (idx + 1) + '</span>' +
          '<div class="cut-zone-handle left"></div>' +
          '<div class="cut-zone-handle right"></div>';
        zone.title = fmtTime(cut.start) + ' \\u2013 ' + fmtTime(cut.end);
        zone.addEventListener('click', (e) => selectCut(idx, e));

        zone.querySelector('.cut-zone-handle.left').addEventListener('mousedown', (e) => startResize(idx, 'left', e));
        zone.querySelector('.cut-zone-handle.right').addEventListener('mousedown', (e) => startResize(idx, 'right', e));

        cutZonesContainer.appendChild(zone);
      });

      // Render cuts list chips
      cutsList.innerHTML = '';
      if (cuts.length === 0) {
        cutsList.innerHTML = '<span style="font-size: 11px; color: var(--fg-tertiary);">No cuts yet</span>';
        return;
      }
      cuts.forEach((cut, idx) => {
        const chip = document.createElement('div');
        chip.className = 'cut-chip' + (idx === selectedCutIdx ? ' selected' : '');
        chip.innerHTML = 'Cut ' + (idx + 1) + ': ' + fmtTime(cut.start) + ' \\u2192 ' + fmtTime(cut.end) +
          ' <button class="cut-chip-remove" title="Remove this cut">&times;</button>';
        chip.addEventListener('click', (e) => {
          if (!e.target.classList.contains('cut-chip-remove')) selectCut(idx, e);
        });
        chip.querySelector('.cut-chip-remove').addEventListener('click', (e) => {
          e.stopPropagation();
          removeCut(idx);
        });
        cutsList.appendChild(chip);
      });
    }

    // Clear all cuts
    clearCutsBtn.addEventListener('click', () => {
      if (cuts.length === 0) return;
      if (!confirm('Clear all ' + cuts.length + ' cut(s)?')) return;
      cuts = [];
      cutStartTime = null;
      cutStartMarker.style.display = 'none';
      selectedCutIdx = -1;
      renderCuts();
      saveBtn.disabled = true;
    });

    // Undo last cut
    undoBtn.addEventListener('click', () => {
      if (cuts.length === 0) return;
      cuts.pop();
      selectedCutIdx = -1;
      renderCuts();
      saveBtn.disabled = cuts.length === 0;
    });

    // Cancel
    cancelBtn.addEventListener('click', () => {
      if (cuts.length > 0 && !confirm('Discard all edits?')) return;
      window.location.href = '/' + VIDEO_ID;
    });

    // Shortcuts panel toggle
    function toggleShortcuts() {
      const show = !shortcutsPanel.classList.contains('show');
      shortcutsPanel.classList.toggle('show', show);
      shortcutsBackdrop.classList.toggle('show', show);
    }
    shortcutsBtn.addEventListener('click', toggleShortcuts);
    shortcutsBackdrop.addEventListener('click', toggleShortcuts);

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (shortcutsPanel.classList.contains('show')) {
          toggleShortcuts();
          return;
        }
        cancelBtn.click();
        return;
      }
      if (e.key === '?') {
        toggleShortcuts();
        return;
      }
      if (e.code === 'Space' && !e.ctrlKey) {
        e.preventDefault();
        playPauseBtn.click();
      }
      // I/O power-user fallback
      if (e.key === 'i' || e.key === 'I') {
        cutStartTime = video.currentTime;
        const pct = (cutStartTime / duration) * 100;
        cutStartMarker.style.left = pct + '%';
        cutStartMarker.style.display = 'block';
        dismissOnboarding();
      }
      if (e.key === 'o' || e.key === 'O') {
        if (cutStartTime === null) return;
        const endTime = video.currentTime;
        if (endTime <= cutStartTime) return;
        addCut(cutStartTime, endTime);
        cutStartTime = null;
        cutStartMarker.style.display = 'none';
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedCutIdx >= 0 && selectedCutIdx < cuts.length) {
          e.preventDefault();
          removeCut(selectedCutIdx);
        }
      }
      if (e.ctrlKey && e.key === 'z') {
        e.preventDefault();
        undoBtn.click();
      }
      if (e.ctrlKey && e.key === 's') {
        e.preventDefault();
        if (!saveBtn.disabled) saveBtn.click();
      }
      // Arrow keys for fine seeking
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        video.currentTime = Math.max(0, video.currentTime - (e.shiftKey ? 5 : 1));
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        video.currentTime = Math.min(duration, video.currentTime + (e.shiftKey ? 5 : 1));
      }
    });

    // Skip cut zones during playback
    video.addEventListener('timeupdate', () => {
      for (const cut of cuts) {
        if (video.currentTime >= cut.start && video.currentTime < cut.end) {
          video.currentTime = cut.end;
          break;
        }
      }
    });

    // --- Thumbnail generation ---
    async function generateThumbnails() {
      if (!duration || duration < 1) return;
      const rect = timeline.getBoundingClientRect();
      const width = Math.floor(rect.width) || 800;
      const height = Math.floor(rect.height) || 72;
      thumbnailCanvas.width = width;
      thumbnailCanvas.height = height;
      const ctx = thumbnailCanvas.getContext('2d');

      try {
        // Use a hidden video element for seeking without interrupting playback
        const thumbVideo = document.createElement('video');
        thumbVideo.preload = 'auto';
        thumbVideo.muted = true;
        thumbVideo.src = '/video/' + VIDEO_ID;

        await new Promise((resolve, reject) => {
          thumbVideo.addEventListener('loadeddata', resolve, { once: true });
          thumbVideo.addEventListener('error', reject, { once: true });
        });

        const thumbAspect = thumbVideo.videoWidth / thumbVideo.videoHeight;
        const thumbHeight = height;
        const thumbWidth = Math.max(1, Math.floor(thumbHeight * thumbAspect));
        const numThumbs = Math.min(Math.ceil(width / thumbWidth), 60);
        const step = duration / numThumbs;

        for (let i = 0; i < numThumbs; i++) {
          const t = step * i + step / 2;
          thumbVideo.currentTime = t;
          await new Promise(r => thumbVideo.addEventListener('seeked', r, { once: true }));
          const x = (t / duration) * width;
          ctx.drawImage(thumbVideo, x, 0, thumbWidth, thumbHeight);
        }

        thumbVideo.src = '';
        thumbVideo.load();
      } catch (err) {
        console.warn('Thumbnail generation failed:', err);
      }
    }

    // --- Waveform generation ---
    async function generateWaveform() {
      if (!duration || duration < 1) return;
      // Skip waveform for very large files (>150 MB) to avoid excessive download
      if (FILE_SIZE_MB > 150) {
        console.info('Skipping waveform: file too large (' + FILE_SIZE_MB + ' MB)');
        return;
      }
      const rect = timeline.getBoundingClientRect();
      const width = Math.floor(rect.width) || 800;
      const height = Math.floor(rect.height) || 72;
      waveformCanvas.width = width;
      waveformCanvas.height = height;
      const ctx = waveformCanvas.getContext('2d');

      try {
        const response = await fetch('/video/' + VIDEO_ID);
        const arrayBuffer = await response.arrayBuffer();
        const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);

        const channelData = audioBuffer.getChannelData(0);
        const samplesPerPixel = Math.floor(channelData.length / width);

        ctx.fillStyle = 'rgba(0, 112, 243, 0.7)';

        for (let x = 0; x < width; x++) {
          const offset = x * samplesPerPixel;
          let max = 0;
          // Sample a subset for performance
          const sampleStep = Math.max(1, Math.floor(samplesPerPixel / 100));
          for (let j = 0; j < samplesPerPixel; j += sampleStep) {
            const abs = Math.abs(channelData[offset + j] || 0);
            if (abs > max) max = abs;
          }
          const barHeight = max * height * 0.85;
          const y = height - barHeight;
          ctx.fillRect(x, y, 1, barHeight);
        }

        audioCtx.close();
      } catch (err) {
        console.warn('Waveform generation failed:', err);
      }
    }

    // --- Remove silences ---
    async function detectSilences() {
      if (!duration || duration < 1) return;
      removeSilencesBtn.disabled = true;
      removeSilencesBtn.textContent = 'Analyzing...';

      try {
        // Fetch and decode audio
        const response = await fetch('/video/' + VIDEO_ID);
        const arrayBuffer = await response.arrayBuffer();
        const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
        const channelData = audioBuffer.getChannelData(0);
        const sampleRate = audioBuffer.sampleRate;

        // Parameters
        const windowSec = 0.05; // 50ms analysis windows
        const silenceThreshold = 0.01; // amplitude threshold (~ -40dB)
        const minSilenceDuration = 0.5; // minimum silence to cut (seconds)
        const padding = 0.15; // keep 150ms padding around speech

        const windowSamples = Math.floor(sampleRate * windowSec);
        const numWindows = Math.floor(channelData.length / windowSamples);

        // Calculate RMS energy per window
        const silentWindows = [];
        for (let i = 0; i < numWindows; i++) {
          const offset = i * windowSamples;
          let sumSq = 0;
          for (let j = 0; j < windowSamples; j++) {
            const s = channelData[offset + j] || 0;
            sumSq += s * s;
          }
          const rms = Math.sqrt(sumSq / windowSamples);
          silentWindows.push(rms < silenceThreshold);
        }

        // Group consecutive silent windows into regions
        const silentRegions = [];
        let regionStart = null;
        for (let i = 0; i < numWindows; i++) {
          if (silentWindows[i]) {
            if (regionStart === null) regionStart = i * windowSec;
          } else {
            if (regionStart !== null) {
              const regionEnd = i * windowSec;
              if (regionEnd - regionStart >= minSilenceDuration) {
                silentRegions.push({
                  start: Math.max(0, regionStart + padding),
                  end: Math.min(duration, regionEnd - padding)
                });
              }
              regionStart = null;
            }
          }
        }
        // Handle trailing silence
        if (regionStart !== null) {
          const regionEnd = numWindows * windowSec;
          if (regionEnd - regionStart >= minSilenceDuration) {
            silentRegions.push({
              start: Math.max(0, regionStart + padding),
              end: Math.min(duration, regionEnd - padding)
            });
          }
        }

        audioCtx.close();

        // Filter out regions that became too short after padding
        const validRegions = silentRegions.filter(r => r.end - r.start >= 0.3);

        if (validRegions.length === 0) {
          alert('No significant silences detected.');
          return;
        }

        // Add each silence as a cut
        for (const region of validRegions) {
          addCut(region.start, region.end);
        }

        saveBtn.disabled = cuts.length === 0;

      } catch (err) {
        console.error('Silence detection failed:', err);
        alert('Silence detection failed: ' + err.message);
      } finally {
        removeSilencesBtn.disabled = false;
        removeSilencesBtn.textContent = 'Remove Silences';
      }
    }

    removeSilencesBtn.addEventListener('click', () => {
      if (FILE_SIZE_MB > 150) {
        alert('File too large for audio analysis (' + FILE_SIZE_MB + ' MB). Maximum is 150 MB.');
        return;
      }
      detectSilences();
    });

    // Save: process with ffmpeg.wasm
    saveBtn.addEventListener('click', async () => {
      if (cuts.length === 0) return;
      saveBtn.disabled = true;
      processingLog.innerHTML = '';
      processingOverlay.classList.add('show');
      processingStatus.textContent = 'Loading ffmpeg.wasm...';
      progressFill.style.width = '5%';

      logStep('Cuts: ' + JSON.stringify(cuts.map(c => ({start: +c.start.toFixed(2), end: +c.end.toFixed(2)}))));

      try {
        // Dynamic import of ffmpeg.wasm
        const { fetchFile, toBlobURL } = await import('https://esm.sh/@ffmpeg/util@0.12.1');

        // Self-contained worker blob (no relative imports that break in blob context)
        const workerCode = \`
const CORE_URL = "https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm/ffmpeg-core.js";
const FFMessageType = { LOAD:"LOAD",EXEC:"EXEC",WRITE_FILE:"WRITE_FILE",READ_FILE:"READ_FILE",DELETE_FILE:"DELETE_FILE",RENAME:"RENAME",CREATE_DIR:"CREATE_DIR",LIST_DIR:"LIST_DIR",DELETE_DIR:"DELETE_DIR",ERROR:"ERROR",DOWNLOAD:"DOWNLOAD",PROGRESS:"PROGRESS",LOG:"LOG",MOUNT:"MOUNT",UNMOUNT:"UNMOUNT" };
let ffmpeg;
const load = async ({coreURL:_coreURL,wasmURL:_wasmURL,workerURL:_workerURL})=>{
  const first=!ffmpeg;
  try{if(!_coreURL)_coreURL=CORE_URL;importScripts(_coreURL);}catch{
    if(!_coreURL)_coreURL=CORE_URL.replace("/umd/","/esm/");
    self.createFFmpegCore=(await import(_coreURL)).default;
    if(!self.createFFmpegCore)throw new Error("failed to import ffmpeg-core.js");
  }
  const coreURL=_coreURL;
  const wasmURL=_wasmURL?_wasmURL:_coreURL.replace(/.js$/g,".wasm");
  const workerURL=_workerURL?_workerURL:_coreURL.replace(/.js$/g,".worker.js");
  ffmpeg=await self.createFFmpegCore({mainScriptUrlOrBlob:coreURL+"#"+btoa(JSON.stringify({wasmURL,workerURL}))});
  ffmpeg.setLogger((data)=>self.postMessage({type:FFMessageType.LOG,data}));
  ffmpeg.setProgress((data)=>self.postMessage({type:FFMessageType.PROGRESS,data}));
  return first;
};
const exec=({args,timeout=-1})=>{ffmpeg.setTimeout(timeout);ffmpeg.exec(...args);const ret=ffmpeg.ret;ffmpeg.reset();return ret;};
const writeFile=({path,data})=>{ffmpeg.FS.writeFile(path,data);return true;};
const readFile=({path,encoding})=>ffmpeg.FS.readFile(path,{encoding});
const deleteFile=({path})=>{ffmpeg.FS.unlink(path);return true;};
const rename=({oldPath,newPath})=>{ffmpeg.FS.rename(oldPath,newPath);return true;};
const createDir=({path})=>{ffmpeg.FS.mkdir(path);return true;};
const listDir=({path})=>{const names=ffmpeg.FS.readdir(path);const nodes=[];for(const name of names){const stat=ffmpeg.FS.stat(path+"/"+name);const isDir=ffmpeg.FS.isDir(stat.mode);nodes.push({name,isDir});}return nodes;};
const deleteDir=({path})=>{ffmpeg.FS.rmdir(path);return true;};
const mount=({fsType,options,mountPoint})=>{const fs=ffmpeg.FS.filesystems[fsType];if(!fs)return false;ffmpeg.FS.mount(fs,options,mountPoint);return true;};
const unmount=({mountPoint})=>{ffmpeg.FS.unmount(mountPoint);return true;};
self.onmessage=async({data:{id,type,data:_data}})=>{
  const trans=[];let data;
  try{
    if(type!==FFMessageType.LOAD&&!ffmpeg)throw new Error("ffmpeg is not loaded");
    switch(type){
      case FFMessageType.LOAD:data=await load(_data);break;
      case FFMessageType.EXEC:data=exec(_data);break;
      case FFMessageType.WRITE_FILE:data=writeFile(_data);break;
      case FFMessageType.READ_FILE:data=readFile(_data);break;
      case FFMessageType.DELETE_FILE:data=deleteFile(_data);break;
      case FFMessageType.RENAME:data=rename(_data);break;
      case FFMessageType.CREATE_DIR:data=createDir(_data);break;
      case FFMessageType.LIST_DIR:data=listDir(_data);break;
      case FFMessageType.DELETE_DIR:data=deleteDir(_data);break;
      case FFMessageType.MOUNT:data=mount(_data);break;
      case FFMessageType.UNMOUNT:data=unmount(_data);break;
      default:throw new Error("unknown message type");
    }
  }catch(e){self.postMessage({id,type:FFMessageType.ERROR,data:e.toString()});return;}
  if(data instanceof Uint8Array)trans.push(data.buffer);
  self.postMessage({id,type,data},trans);
};
\`;
        const workerBlob = new Blob([workerCode], { type: 'text/javascript' });
        const workerBlobURL = URL.createObjectURL(workerBlob);

        // Override Worker constructor — FFmpeg creates a cross-origin Worker
        const _W = Worker;
        Worker = class extends _W {
          constructor(u, o) { super(workerBlobURL, o); }
        };

        const { FFmpeg } = await import('https://esm.sh/@ffmpeg/ffmpeg@0.12.10');
        const ffmpeg = new FFmpeg();

        ffmpeg.on('progress', ({ progress }) => {
          const pct = Math.min(90, 20 + progress * 70);
          progressFill.style.width = pct + '%';
        });

        processingStatus.textContent = 'Loading ffmpeg core...';
        progressFill.style.width = '10%';

        const baseURL = 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm';
        await ffmpeg.load({
          coreURL: await toBlobURL(baseURL + '/ffmpeg-core.js', 'text/javascript'),
          wasmURL: await toBlobURL(baseURL + '/ffmpeg-core.wasm', 'application/wasm'),
        });
        Worker = _W;

        processingStatus.textContent = 'Downloading video...';
        progressFill.style.width = '15%';

        // Download video
        const videoUrl = '/video/' + VIDEO_ID;
        const videoData = await fetchFile(videoUrl);
        logStep('Input file: ' + videoData.byteLength + ' bytes');
        const inputName = 'input.' + VIDEO_EXT;
        await ffmpeg.writeFile(inputName, videoData);

        processingStatus.textContent = 'Processing cuts...';
        progressFill.style.width = '20%';

        // Calculate kept segments (inverse of cuts)
        const keptSegments = [];
        let lastEnd = 0;
        for (const cut of cuts) {
          if (cut.start > lastEnd) {
            keptSegments.push({ start: lastEnd, end: cut.start });
          }
          lastEnd = cut.end;
        }
        if (lastEnd < duration) {
          keptSegments.push({ start: lastEnd, end: duration });
        }

        logStep('Kept segments: ' + JSON.stringify(keptSegments.map(s => ({start: +s.start.toFixed(2), end: +s.end.toFixed(2)}))));

        if (keptSegments.length === 0) {
          alert('Cannot remove the entire video!');
          processingOverlay.classList.remove('show');
          saveBtn.disabled = false;
          return;
        }

        // Build trim+concat filter for precise cutting with re-encoding
        // (stream copy can't cut between keyframes, causing larger output)
        const outputName = 'output.' + VIDEO_EXT;
        const trimFilters = [];
        const concatInputs = [];

        keptSegments.forEach((seg, i) => {
          trimFilters.push('[0:v]trim=' + seg.start.toFixed(4) + ':' + seg.end.toFixed(4) + ',setpts=PTS-STARTPTS[v' + i + ']');
          trimFilters.push('[0:a]atrim=' + seg.start.toFixed(4) + ':' + seg.end.toFixed(4) + ',asetpts=PTS-STARTPTS[a' + i + ']');
          concatInputs.push('[v' + i + '][a' + i + ']');
        });

        const n = keptSegments.length;
        trimFilters.push(concatInputs.join('') + 'concat=n=' + n + ':v=1:a=1[outv][outa]');
        const filterComplex = trimFilters.join(';');

        logStep('Filter: ' + keptSegments.length + ' segments, re-encoding for precise cuts');

        // Codec settings: libx264 for MP4, libvpx (VP8) for WebM
        const encArgs = VIDEO_EXT === 'mp4'
          ? ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23', '-c:a', 'aac']
          : ['-c:v', 'libvpx', '-cpu-used', '16', '-deadline', 'realtime', '-crf', '10', '-b:v', '1M', '-c:a', 'libvorbis'];

        processingStatus.textContent = 'Encoding (' + keptSegments.length + ' segments)...';

        const ffmpegArgs = ['-i', inputName, '-filter_complex', filterComplex, '-map', '[outv]', '-map', '[outa]', ...encArgs, outputName];
        logStep('ffmpeg args: ' + ffmpegArgs.join(' '));
        let ret = await ffmpeg.exec(ffmpegArgs);
        logStep('ffmpeg returned: ' + ret);

        // If failed (e.g. no audio track), retry video-only
        if (ret !== 0) {
          logStep('Retrying without audio...');
          const vFilters = [];
          const vConcat = [];
          keptSegments.forEach((seg, i) => {
            vFilters.push('[0:v]trim=' + seg.start.toFixed(4) + ':' + seg.end.toFixed(4) + ',setpts=PTS-STARTPTS[v' + i + ']');
            vConcat.push('[v' + i + ']');
          });
          vFilters.push(vConcat.join('') + 'concat=n=' + n + ':v=1:a=0[outv]');
          const vEncArgs = VIDEO_EXT === 'mp4'
            ? ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23']
            : ['-c:v', 'libvpx', '-cpu-used', '16', '-deadline', 'realtime', '-crf', '10', '-b:v', '1M'];
          ret = await ffmpeg.exec(['-i', inputName, '-filter_complex', vFilters.join(';'), '-map', '[outv]', ...vEncArgs, '-an', outputName]);
          logStep('Video-only returned: ' + ret);
        }

        processingStatus.textContent = 'Reading result...';
        progressFill.style.width = '85%';

        const outputData = await ffmpeg.readFile(outputName);
        logStep('Output: ' + outputData.byteLength + ' bytes');
        const ratio = ((1 - outputData.byteLength / videoData.byteLength) * 100).toFixed(1);
        logStep('Size reduction: ' + ratio + '% (input was ' + videoData.byteLength + ' bytes)');
        if (outputData.byteLength >= videoData.byteLength) {
          logStep('WARNING: Output >= input! Cutting may not have worked.');
        }
        const mimeType = VIDEO_EXT === 'mp4' ? 'video/mp4' : 'video/webm';
        const blob = new Blob([outputData.buffer], { type: mimeType });

        logStep('Uploading ' + (blob.size / 1024 / 1024).toFixed(1) + ' MB to server...');
        processingStatus.textContent = 'Uploading to server... 0%';
        progressFill.style.width = '90%';

        // Upload edited video with progress tracking via XHR
        const formData = new FormData();
        formData.append('video', blob, 'edited.' + VIDEO_EXT);
        formData.append('id', VIDEO_ID);
        formData.append('ext', VIDEO_EXT);

        const uploadResult = await new Promise((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open('POST', '/api/admin/save-video');
          let lastLoggedPct = -10;
          xhr.upload.onprogress = (e) => {
            if (e.lengthComputable) {
              const pct = Math.round((e.loaded / e.total) * 100);
              processingStatus.textContent = 'Uploading to server... ' + pct + '%';
              progressFill.style.width = (90 + pct * 0.1) + '%';
              if (pct - lastLoggedPct >= 10) {
                logStep('Upload: ' + pct + '% (' + (e.loaded / 1024 / 1024).toFixed(1) + ' / ' + (e.total / 1024 / 1024).toFixed(1) + ' MB)');
                lastLoggedPct = pct;
              }
            }
          };
          xhr.onload = () => resolve({ status: xhr.status, response: xhr.responseText });
          xhr.onerror = () => reject(new Error('Upload network error'));
          xhr.ontimeout = () => reject(new Error('Upload timed out'));
          xhr.timeout = 300000; // 5 min timeout
          xhr.send(formData);
        });

        logStep('Upload response: ' + uploadResult.status);
        if (uploadResult.status < 200 || uploadResult.status >= 300) {
          let errMsg = 'Upload failed (' + uploadResult.status + ')';
          try { errMsg = JSON.parse(uploadResult.response).error || errMsg; } catch {}
          throw new Error(errMsg);
        }

        progressFill.style.width = '100%';
        processingStatus.textContent = 'Done! Redirecting...';

        setTimeout(() => {
          window.location.href = '/' + VIDEO_ID;
        }, 1000);

      } catch (err) {
        console.error('Processing error:', err);
        processingStatus.textContent = 'Error: ' + err.message;
        progressFill.style.width = '0%';
        progressFill.style.background = '#ff4444';
        setTimeout(() => {
          processingOverlay.classList.remove('show');
          saveBtn.disabled = false;
          progressFill.style.background = '#0070f3';
        }, 3000);
      }
    });

    // Initial render
    renderCuts();

    // Theme switcher
    (function(){var h=document.documentElement;function g(){var s=localStorage.getItem('sc2-theme');return(s==='light'||s==='dark'||s==='black')?s:'dark'}function a(t){h.classList.remove('light','black');if(t==='light'){h.classList.add('light');h.style.colorScheme='light'}else{if(t==='black')h.classList.add('black');h.style.colorScheme='dark'}document.querySelectorAll('.theme-opt').forEach(function(o){o.classList.toggle('active',o.dataset.theme===t)})}window.setTheme=function(t){localStorage.setItem('sc2-theme',t);a(t);var d=document.getElementById('theme-dd');if(d)d.classList.remove('open')};document.addEventListener('click',function(e){if(!e.target.closest('.theme-menu')){var d=document.getElementById('theme-dd');if(d)d.classList.remove('open')}});a(g())})();
  </script>
</body>
</html>`;

  return new Response(html, {
    headers: { 'Content-Type': 'text/html;charset=utf-8' }
  });
};
