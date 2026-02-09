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
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { height: 100%; overflow: hidden; }
    body {
      font-family: 'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #000;
      color: #fff;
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
      background: #0a0a0a;
      border-bottom: 1px solid #222;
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
      border: 1px solid #333;
      color: #888;
      border-radius: 6px;
      cursor: pointer;
      transition: color 0.15s, border-color 0.15s, background 0.15s;
      white-space: nowrap;
    }
    .btn:hover { color: #fff; background: rgba(255,255,255,0.06); border-color: #555; }
    .btn.active { color: #fff; border-color: #0070f3; background: rgba(0,112,243,0.12); }
    .btn.primary { background: #0070f3; border-color: #0070f3; color: #fff; }
    .btn.primary:hover { background: #005cd1; }
    .btn.primary:disabled { opacity: 0.4; cursor: not-allowed; }
    .btn.danger:hover { color: #ff4444; border-color: #550000; background: #1a0505; }
    .btn-icon { padding: 6px 8px; }
    .label { font-size: 12px; color: #666; }
    .time-display {
      font-family: 'Geist Mono', monospace;
      font-size: 13px;
      color: #888;
      min-width: 100px;
      text-align: center;
    }

    /* Video area */
    .video-area {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #000;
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
      color: #f59e0b;
    }

    /* Timeline */
    .timeline-container {
      flex-shrink: 0;
      padding: 12px 16px 16px;
      background: #0a0a0a;
      border-top: 1px solid #222;
    }

    .timeline-controls {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 8px;
    }

    .timeline {
      position: relative;
      height: 48px;
      background: #111;
      border-radius: 6px;
      overflow: hidden;
      cursor: pointer;
      user-select: none;
    }

    /* Progress bar */
    .timeline-progress {
      position: absolute;
      top: 0;
      left: 0;
      height: 100%;
      width: 0;
      background: rgba(255, 255, 255, 0.05);
      pointer-events: none;
    }

    /* Playhead */
    .timeline-playhead {
      position: absolute;
      top: 0;
      width: 2px;
      height: 100%;
      background: #fff;
      pointer-events: none;
      z-index: 10;
      transition: left 0.05s linear;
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
    .cut-zone-label {
      position: absolute;
      top: 2px;
      left: 4px;
      font-size: 9px;
      color: rgba(255, 100, 100, 0.8);
      pointer-events: none;
    }

    /* Cut start marker */
    .cut-start-marker {
      position: absolute;
      top: 0;
      width: 2px;
      height: 100%;
      background: #ff4444;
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
    }
    .cut-chip-remove {
      background: none;
      border: none;
      color: #ff4444;
      cursor: pointer;
      font-size: 14px;
      padding: 0 2px;
      line-height: 1;
    }
    .cut-chip-remove:hover { color: #ff6666; }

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
      background: #0a0a0a;
      border: 1px solid #333;
      border-radius: 8px;
      text-align: center;
    }
    .overlay-title { font-size: 16px; font-weight: 600; margin-bottom: 8px; }
    .overlay-status { font-size: 13px; color: #888; }
    .progress-bar {
      width: 300px;
      height: 4px;
      background: #222;
      border-radius: 2px;
      overflow: hidden;
      margin-top: 12px;
    }
    .progress-fill {
      height: 100%;
      background: #0070f3;
      width: 0%;
      transition: width 0.3s;
    }
  </style>
</head>
<body>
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
    <video id="video" preload="auto">
      <source src="/video/${id}" type="video/${ext}">
    </video>
    ${parseFloat(fileSizeMB) > 200 ? '<div class="size-warning">Large file (' + fileSizeMB + ' MB) — editing may be slow</div>' : ''}
  </div>

  <!-- Timeline -->
  <div class="timeline-container">
    <div class="timeline-controls">
      <button class="btn" id="playPauseBtn" title="Play/Pause (Space)">Play</button>
      <button class="btn" id="markStartBtn" title="Mark cut start (I)">Set Start</button>
      <button class="btn" id="markEndBtn" title="Mark cut end (O)" disabled>Set End</button>
      <button class="btn danger" id="clearCutsBtn" title="Clear all cuts">Clear All</button>
    </div>
    <div class="timeline" id="timeline">
      <div class="timeline-progress" id="timelineProgress"></div>
      <div class="timeline-playhead" id="playhead" style="left: 0;"></div>
      <div id="cutStartMarker" class="cut-start-marker" style="display: none;"></div>
      <div id="cutZonesContainer"></div>
    </div>
    <div class="cuts-list" id="cutsList"></div>
  </div>

  <!-- Processing overlay -->
  <div class="overlay" id="processingOverlay">
    <div class="overlay-box">
      <div class="overlay-title">Processing Video</div>
      <div class="overlay-status" id="processingStatus">Loading ffmpeg...</div>
      <div class="progress-bar">
        <div class="progress-fill" id="progressFill"></div>
      </div>
    </div>
  </div>

  <script type="module">
    const VIDEO_ID = '${id}';
    const VIDEO_EXT = '${ext}';
    const video = document.getElementById('video');
    const timeline = document.getElementById('timeline');
    const playhead = document.getElementById('playhead');
    const timelineProgress = document.getElementById('timelineProgress');
    const cutZonesContainer = document.getElementById('cutZonesContainer');
    const cutsList = document.getElementById('cutsList');
    const cutStartMarker = document.getElementById('cutStartMarker');
    const timeDisplay = document.getElementById('timeDisplay');
    const playPauseBtn = document.getElementById('playPauseBtn');
    const markStartBtn = document.getElementById('markStartBtn');
    const markEndBtn = document.getElementById('markEndBtn');
    const clearCutsBtn = document.getElementById('clearCutsBtn');
    const undoBtn = document.getElementById('undoBtn');
    const saveBtn = document.getElementById('saveBtn');
    const cancelBtn = document.getElementById('cancelBtn');
    const processingOverlay = document.getElementById('processingOverlay');
    const processingStatus = document.getElementById('processingStatus');
    const progressFill = document.getElementById('progressFill');

    let cuts = []; // Array of { start, end } in seconds
    let cutStartTime = null; // Pending cut start
    let duration = 0;

    // Format time as M:SS or H:MM:SS
    function fmtTime(s) {
      if (isNaN(s)) return '0:00';
      const h = Math.floor(s / 3600);
      const m = Math.floor((s % 3600) / 60);
      const sec = Math.floor(s % 60);
      if (h > 0) return h + ':' + String(m).padStart(2, '0') + ':' + String(sec).padStart(2, '0');
      return m + ':' + String(sec).padStart(2, '0');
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
    });

    video.addEventListener('timeupdate', updatePlayhead);

    video.addEventListener('play', () => { playPauseBtn.textContent = 'Pause'; });
    video.addEventListener('pause', () => { playPauseBtn.textContent = 'Play'; });

    // Play/Pause
    playPauseBtn.addEventListener('click', () => {
      if (video.paused) video.play();
      else video.pause();
    });

    // Timeline click to seek
    timeline.addEventListener('click', (e) => {
      const rect = timeline.getBoundingClientRect();
      const pct = (e.clientX - rect.left) / rect.width;
      video.currentTime = pct * duration;
      updatePlayhead();
    });

    // Mark cut start
    markStartBtn.addEventListener('click', () => {
      cutStartTime = video.currentTime;
      markEndBtn.disabled = false;
      markStartBtn.classList.add('active');
      // Show cut start marker on timeline
      const pct = (cutStartTime / duration) * 100;
      cutStartMarker.style.left = pct + '%';
      cutStartMarker.style.display = 'block';
    });

    // Mark cut end
    markEndBtn.addEventListener('click', () => {
      if (cutStartTime === null) return;
      const endTime = video.currentTime;
      if (endTime <= cutStartTime) {
        alert('Cut end must be after cut start');
        return;
      }
      addCut(cutStartTime, endTime);
      cutStartTime = null;
      markEndBtn.disabled = true;
      markStartBtn.classList.remove('active');
      cutStartMarker.style.display = 'none';
    });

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
      renderCuts();
      saveBtn.disabled = cuts.length === 0;
    }

    function removeCut(idx) {
      cuts.splice(idx, 1);
      renderCuts();
      saveBtn.disabled = cuts.length === 0;
    }

    function renderCuts() {
      // Render cut zones on timeline
      cutZonesContainer.innerHTML = '';
      cuts.forEach((cut, idx) => {
        const leftPct = (cut.start / duration) * 100;
        const widthPct = ((cut.end - cut.start) / duration) * 100;
        const zone = document.createElement('div');
        zone.className = 'cut-zone';
        zone.style.left = leftPct + '%';
        zone.style.width = widthPct + '%';
        zone.innerHTML = '<span class="cut-zone-label">Cut ' + (idx + 1) + '</span>';
        zone.title = 'Cut: ' + fmtTime(cut.start) + ' - ' + fmtTime(cut.end) + ' (click to remove)';
        zone.addEventListener('click', (e) => {
          e.stopPropagation();
          removeCut(idx);
        });
        cutZonesContainer.appendChild(zone);
      });

      // Render cuts list chips
      cutsList.innerHTML = '';
      if (cuts.length === 0) {
        cutsList.innerHTML = '<span style="font-size: 11px; color: #444;">No cuts — use Set Start / Set End to mark sections to remove</span>';
        return;
      }
      cuts.forEach((cut, idx) => {
        const chip = document.createElement('div');
        chip.className = 'cut-chip';
        chip.innerHTML = 'Cut ' + (idx + 1) + ': ' + fmtTime(cut.start) + ' → ' + fmtTime(cut.end) +
          ' <button class="cut-chip-remove" title="Remove this cut">&times;</button>';
        chip.querySelector('.cut-chip-remove').addEventListener('click', () => removeCut(idx));
        cutsList.appendChild(chip);
      });
    }

    // Clear all cuts
    clearCutsBtn.addEventListener('click', () => {
      if (cuts.length === 0) return;
      if (!confirm('Clear all ' + cuts.length + ' cut(s)?')) return;
      cuts = [];
      cutStartTime = null;
      markEndBtn.disabled = true;
      markStartBtn.classList.remove('active');
      cutStartMarker.style.display = 'none';
      renderCuts();
      saveBtn.disabled = true;
    });

    // Undo last cut
    undoBtn.addEventListener('click', () => {
      if (cuts.length === 0) return;
      cuts.pop();
      renderCuts();
      saveBtn.disabled = cuts.length === 0;
    });

    // Cancel
    cancelBtn.addEventListener('click', () => {
      if (cuts.length > 0 && !confirm('Discard all edits?')) return;
      window.location.href = '/' + VIDEO_ID;
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        cancelBtn.click();
      }
      if (e.code === 'Space' && !e.ctrlKey) {
        e.preventDefault();
        playPauseBtn.click();
      }
      if (e.key === 'i' || e.key === 'I') {
        markStartBtn.click();
      }
      if (e.key === 'o' || e.key === 'O') {
        if (!markEndBtn.disabled) markEndBtn.click();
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

    // Save: process with ffmpeg.wasm
    saveBtn.addEventListener('click', async () => {
      if (cuts.length === 0) return;
      saveBtn.disabled = true;
      processingOverlay.classList.add('show');
      processingStatus.textContent = 'Loading ffmpeg.wasm...';
      progressFill.style.width = '5%';

      try {
        // Dynamic import of ffmpeg.wasm
        const { FFmpeg } = await import('https://esm.sh/@ffmpeg/ffmpeg@0.12.10');
        const { fetchFile, toBlobURL } = await import('https://esm.sh/@ffmpeg/util@0.12.1');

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

        processingStatus.textContent = 'Downloading video...';
        progressFill.style.width = '15%';

        // Download video
        const videoUrl = '/video/' + VIDEO_ID;
        const videoData = await fetchFile(videoUrl);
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

        if (keptSegments.length === 0) {
          alert('Cannot remove the entire video!');
          processingOverlay.classList.remove('show');
          saveBtn.disabled = false;
          return;
        }

        // Extract each segment
        const segmentFiles = [];
        for (let i = 0; i < keptSegments.length; i++) {
          const seg = keptSegments[i];
          const segName = 'seg_' + i + '.' + VIDEO_EXT;
          processingStatus.textContent = 'Extracting segment ' + (i + 1) + '/' + keptSegments.length + '...';

          await ffmpeg.exec([
            '-ss', String(seg.start),
            '-to', String(seg.end),
            '-i', inputName,
            '-c', 'copy',
            '-avoid_negative_ts', 'make_zero',
            segName
          ]);
          segmentFiles.push(segName);
        }

        // Concatenate segments
        let outputName = 'output.' + VIDEO_EXT;
        if (segmentFiles.length === 1) {
          // Only one segment, just rename it
          outputName = segmentFiles[0];
        } else {
          processingStatus.textContent = 'Combining segments...';
          const concatList = segmentFiles.map(f => "file '" + f + "'").join('\\n');
          await ffmpeg.writeFile('concat.txt', concatList);
          await ffmpeg.exec([
            '-f', 'concat',
            '-safe', '0',
            '-i', 'concat.txt',
            '-c', 'copy',
            outputName
          ]);
        }

        processingStatus.textContent = 'Reading result...';
        progressFill.style.width = '85%';

        const outputData = await ffmpeg.readFile(outputName);
        const mimeType = VIDEO_EXT === 'mp4' ? 'video/mp4' : 'video/webm';
        const blob = new Blob([outputData.buffer], { type: mimeType });

        processingStatus.textContent = 'Uploading to server...';
        progressFill.style.width = '90%';

        // Upload edited video
        const formData = new FormData();
        formData.append('video', blob, 'edited.' + VIDEO_EXT);
        formData.append('id', VIDEO_ID);
        formData.append('ext', VIDEO_EXT);

        const res = await fetch('/api/admin/save-video', {
          method: 'POST',
          body: formData
        });

        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'Upload failed (' + res.status + ')');
        }

        progressFill.style.width = '100%';
        processingStatus.textContent = 'Done! Redirecting...';

        setTimeout(() => {
          window.location.href = '/' + VIDEO_ID + '?v=' + Date.now();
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
  </script>
</body>
</html>`;

  return new Response(html, {
    headers: { 'Content-Type': 'text/html;charset=utf-8' }
  });
};
