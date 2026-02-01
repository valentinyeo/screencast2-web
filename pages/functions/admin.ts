interface Env {
  VIDEOS: R2Bucket;
}

interface VideoMeta {
  filename: string;
  transcript?: string;
  summary?: string;
  date: string;
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  // List all objects in the bucket
  const listed = await context.env.VIDEOS.list({ limit: 1000 });

  // Group by video ID and calculate stats
  const videos: Array<{
    id: string;
    filename: string;
    date: string;
    size: number;
    hasTranscript: boolean;
    ext: string;
  }> = [];

  const screenshots: Array<{
    id: string;
    filename: string;
    date: string;
    size: number;
  }> = [];

  let totalSize = 0;
  const seenIds = new Set<string>();

  for (const obj of listed.objects) {
    totalSize += obj.size;

    // Check if this is a screenshot
    if (obj.key.endsWith('.png')) {
      screenshots.push({
        id: obj.key,
        filename: obj.key,
        date: obj.uploaded.toISOString(),
        size: obj.size
      });
      continue;
    }

    // Extract ID from filename (e.g., "abc12.webm" -> "abc12")
    const match = obj.key.match(/^([^.]+)\.(webm|mp4|json)$/);
    if (!match) continue;

    const [, id, ext] = match;

    if (ext === 'json') {
      // This is metadata, try to get video info
      if (!seenIds.has(id)) {
        try {
          const metaObj = await context.env.VIDEOS.get(obj.key);
          if (metaObj) {
            const meta = await metaObj.json() as VideoMeta;
            videos.push({
              id,
              filename: meta.filename || id,
              date: meta.date || obj.uploaded.toISOString(),
              size: 0, // Will be updated when we see the video file
              hasTranscript: !!meta.transcript,
              ext: 'unknown'
            });
            seenIds.add(id);
          }
        } catch {}
      }
    } else {
      // This is a video file
      const existing = videos.find(v => v.id === id);
      if (existing) {
        existing.size = obj.size;
        existing.ext = ext;
      } else if (!seenIds.has(id)) {
        videos.push({
          id,
          filename: id,
          date: obj.uploaded.toISOString(),
          size: obj.size,
          hasTranscript: false,
          ext
        });
        seenIds.add(id);
      }
    }
  }

  // Sort by date (newest first)
  videos.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  screenshots.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
    return (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
  };

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return diffMins + 'm ago';
    if (diffHours < 24) return diffHours + 'h ago';
    if (diffDays < 7) return diffDays + 'd ago';
    return date.toLocaleDateString();
  };

  const html = `<!DOCTYPE html>
<html lang="en" style="color-scheme: dark;">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>Admin - Screencast2</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #000000;
      color: #ffffff;
      line-height: 1.5;
    }
    .container { max-width: none; margin: 0; padding: 24px 32px; }

    /* Header */
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 0;
      margin-bottom: 24px;
      border-bottom: 1px solid #222;
    }
    .header h1 { font-size: 18px; font-weight: 600; color: #ffffff; }

    /* Stats bar - compact inline style */
    .stats {
      display: flex;
      gap: 24px;
      margin-bottom: 24px;
      padding: 16px;
      background: #0a0a0a;
      border: 1px solid #222;
      border-radius: 8px;
    }
    .stat {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .stat-value { font-size: 14px; font-weight: 600; color: #ffffff; font-variant-numeric: tabular-nums; }
    .stat-label { font-size: 12px; color: #666; }

    /* Tabs - underline style like the app */
    .tabs {
      display: flex;
      gap: 0;
      border-bottom: 1px solid #222;
    }
    .tab {
      padding: 12px 16px;
      background: transparent;
      border: none;
      border-bottom: 2px solid transparent;
      color: #666;
      font-size: 14px;
      font-weight: 400;
      cursor: pointer;
      transition: color 0.2s, border-color 0.2s;
      margin-bottom: -1px;
    }
    .tab:hover { color: #fff; }
    .tab.active { color: #fff; border-bottom-color: #fff; font-weight: 500; }

    /* List view */
    .list { display: flex; flex-direction: column; gap: 1px; background: #222; border-radius: 8px; overflow: hidden; }
    .item {
      display: flex;
      align-items: center;
      gap: 16px;
      padding: 12px 16px;
      transition: background 0.2s;
      text-decoration: none;
      color: inherit;
      background: #0a0a0a;
    }
    .item:hover { background: #111; }

    /* Thumbnail */
    .thumb {
      width: 80px;
      height: 45px;
      background: #111;
      border-radius: 6px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      overflow: hidden;
      position: relative;
    }
    .thumb img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .thumb-icon { color: #444; font-size: 16px; }

    /* Info */
    .info { flex: 1; min-width: 0; }
    .name {
      font-size: 14px;
      font-weight: 500;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      color: #fff;
      text-decoration: none;
    }
    .name:hover { color: #0070f3; }
    .meta {
      font-size: 12px;
      color: #666;
      margin-top: 4px;
    }

    /* Actions */
    .actions { display: flex; gap: 8px; align-items: center; }
    .badge {
      padding: 4px 8px;
      font-size: 11px;
      border-radius: 4px;
      background: #111;
      color: #888;
      border: 1px solid #333;
    }
    .badge.transcript { background: #0f2a1d; color: #22c55e; border-color: #166534; }
    .badge.ext { text-transform: uppercase; color: #666; }

    .btn {
      padding: 8px 16px;
      font-size: 13px;
      background: transparent;
      border: 1px solid #333;
      color: #888;
      border-radius: 6px;
      cursor: pointer;
      transition: color 0.2s, background 0.2s, border-color 0.2s;
    }
    .btn:hover { background: #111; color: #fff; border-color: #444; }
    .btn.delete:hover { background: #1a0505; color: #ff4444; border-color: #550000; }

    /* Batch controls */
    .batch-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 16px;
      background: #0a0a0a;
      border: 1px solid #222;
      border-radius: 8px;
      margin-bottom: 16px;
    }
    .batch-bar span { font-size: 13px; color: #888; }
    .batch-actions { display: flex; gap: 8px; }

    .checkbox { width: 18px; height: 18px; cursor: pointer; flex-shrink: 0; accent-color: #0070f3; }

    .empty { text-align: center; padding: 60px; color: #666; font-size: 14px; }

    /* Hide sections based on active tab */
    .section { display: none; padding-top: 24px; }
    .section.active { display: block; }

    /* Tab bar with view toggle */
    .tab-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 0;
    }

    /* Tile view grid */
    .tile-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
      gap: 16px;
    }
    .tile {
      background: #0a0a0a;
      border: 1px solid #222;
      border-radius: 8px;
      overflow: hidden;
      cursor: pointer;
      transition: border-color 0.2s;
    }
    .tile:hover {
      border-color: #444;
    }
    .tile-thumb {
      width: 100%;
      aspect-ratio: 16/9;
      background: #111;
      display: flex;
      align-items: center;
      justify-content: center;
      position: relative;
      overflow: hidden;
    }
    .tile-thumb img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .tile-thumb video {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .tile-thumb-icon { color: #444; font-size: 24px; }
    .tile-badge {
      position: absolute;
      bottom: 8px;
      right: 8px;
      background: rgba(0,0,0,0.8);
      padding: 4px 8px;
      border-radius: 4px;
      color: #fff;
      font-size: 11px;
      font-weight: 500;
    }
    .tile-ext-badge {
      position: absolute;
      top: 8px;
      right: 8px;
      background: rgba(0,0,0,0.8);
      padding: 4px 8px;
      border-radius: 4px;
      color: #666;
      font-size: 11px;
      font-weight: 500;
      text-transform: uppercase;
    }
    .tile-info {
      padding: 12px 16px 16px;
    }
    .tile-name {
      font-size: 14px;
      font-weight: 500;
      color: #fff;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      text-decoration: none;
      display: block;
    }
    .tile-name:hover { color: #0070f3; }
    .tile-meta {
      font-size: 12px;
      color: #666;
      margin-top: 4px;
    }
    .tile-actions {
      display: flex;
      gap: 8px;
      margin-top: 12px;
    }
    .tile-actions .btn {
      flex: 1;
      text-align: center;
      padding: 6px 12px;
      font-size: 12px;
    }

    /* View mode toggle */
    .view-list { display: block; }
    .view-tile { display: none; }
    body.tile-mode .view-list { display: none; }
    body.tile-mode .view-tile { display: block; }

    /* Focus states for accessibility */
    .btn:focus-visible, .tab:focus-visible, .tile:focus-visible {
      outline: 2px solid #0070f3;
      outline-offset: 2px;
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>Screencast2</h1>
    </div>

    <div class="stats">
      <div class="stat">
        <div class="stat-value">${videos.length}</div>
        <div class="stat-label">Videos</div>
      </div>
      <div class="stat">
        <div class="stat-value">${screenshots.length}</div>
        <div class="stat-label">Screenshots</div>
      </div>
      <div class="stat">
        <div class="stat-value">${formatSize(totalSize)}</div>
        <div class="stat-label">Storage Used</div>
      </div>
      <div class="stat">
        <div class="stat-value">10 GB</div>
        <div class="stat-label">R2 Free Tier</div>
      </div>
      <div class="stat">
        <div class="stat-value">${((totalSize / (10 * 1024 * 1024 * 1024)) * 100).toFixed(1)}%</div>
        <div class="stat-label">Used</div>
      </div>
    </div>

    <div class="tab-bar">
      <div class="tabs">
        <button class="tab active" onclick="switchTab('videos')">Screencasts (${videos.length})</button>
        <button class="tab" onclick="switchTab('screenshots')">Screenshots (${screenshots.length})</button>
      </div>
      <button class="btn" id="view-toggle" onclick="toggleView()">Grid</button>
    </div>

    <!-- Videos Section -->
    <div id="videos-section" class="section active">
      ${videos.length === 0 ? '<div class="empty">No videos uploaded yet</div>' : `
      <!-- List View -->
      <div class="list view-list">
        ${videos.map(v => `
        <div class="item" data-id="${v.id}">
          <div class="thumb">
            <span class="thumb-icon">▶</span>
          </div>
          <div class="info">
            <a href="/${v.id}" target="_blank" class="name">${v.filename}</a>
            <div class="meta">${formatDate(v.date)} · ${formatSize(v.size)}</div>
          </div>
          <div class="actions">
            ${v.hasTranscript ? '<span class="badge transcript">Transcript</span>' : ''}
            <span class="badge ext">${v.ext}</span>
            <button class="btn" onclick="window.open('/${v.id}', '_blank'); event.stopPropagation()">Open</button>
            <button class="btn" onclick="copyUrl('${v.id}')">Link</button>
            <button class="btn delete" onclick="deleteVideo('${v.id}', '${v.ext}', event)">Delete</button>
          </div>
        </div>
        `).join('')}
      </div>
      <!-- Tile View -->
      <div class="tile-grid view-tile">
        ${videos.map(v => `
        <div class="tile" data-id="${v.id}" onclick="window.open('/${v.id}', '_blank')">
          <div class="tile-thumb">
            <video src="/video/${v.id}" muted preload="metadata"></video>
            <span class="tile-badge">${formatSize(v.size)}</span>
            <span class="tile-ext-badge">${v.ext}</span>
          </div>
          <div class="tile-info">
            <a href="/${v.id}" target="_blank" class="tile-name" onclick="event.stopPropagation()">${v.filename}</a>
            <div class="tile-meta">${formatDate(v.date)}${v.hasTranscript ? ' · Transcribed' : ''}</div>
            <div class="tile-actions">
              <button class="btn" onclick="event.stopPropagation(); window.open('/${v.id}', '_blank')">Open</button>
              <button class="btn" onclick="event.stopPropagation(); copyUrl('${v.id}')">Link</button>
              <button class="btn delete" onclick="event.stopPropagation(); deleteVideo('${v.id}', '${v.ext}', event)">Delete</button>
            </div>
          </div>
        </div>
        `).join('')}
      </div>
      `}
    </div>

    <!-- Screenshots Section -->
    <div id="screenshots-section" class="section">
      ${screenshots.length === 0 ? '<div class="empty">No screenshots uploaded yet</div>' : `
      <div class="batch-bar">
        <span id="selection-count">0 selected</span>
        <div class="batch-actions">
          <button class="btn" onclick="selectAllScreenshots()">Select All</button>
          <button class="btn" onclick="deselectAllScreenshots()">Deselect All</button>
          <button class="btn delete" id="delete-selected-btn" onclick="deleteSelectedScreenshots()" disabled>Delete Selected</button>
        </div>
      </div>
      <!-- List View -->
      <div class="list view-list">
        ${screenshots.map(s => `
        <div class="item" data-screenshot-id="${s.id}">
          <input type="checkbox" class="checkbox screenshot-checkbox" value="${s.id}" onchange="updateSelection()">
          <div class="thumb">
            <img src="/${s.id}" alt="${s.filename}" loading="lazy">
          </div>
          <div class="info">
            <a href="/${s.id}" target="_blank" class="name">${s.filename}</a>
            <div class="meta">${formatDate(s.date)} · ${formatSize(s.size)}</div>
          </div>
          <div class="actions">
            <button class="btn" onclick="window.open('/${s.id}', '_blank'); event.stopPropagation()">Open</button>
            <button class="btn" onclick="copyUrl('${s.id}')">Link</button>
            <button class="btn delete" onclick="deleteScreenshot('${s.id}', event)">Delete</button>
          </div>
        </div>
        `).join('')}
      </div>
      <!-- Tile View -->
      <div class="tile-grid view-tile">
        ${screenshots.map(s => `
        <div class="tile" data-screenshot-id="${s.id}" onclick="window.open('/${s.id}', '_blank')">
          <div class="tile-thumb">
            <img src="/${s.id}" alt="${s.filename}" loading="lazy">
          </div>
          <div class="tile-info">
            <a href="/${s.id}" target="_blank" class="tile-name" onclick="event.stopPropagation()">${s.filename}</a>
            <div class="tile-meta">${formatDate(s.date)} · ${formatSize(s.size)}</div>
            <div class="tile-actions">
              <button class="btn" onclick="event.stopPropagation(); window.open('/${s.id}', '_blank')">Open</button>
              <button class="btn" onclick="event.stopPropagation(); copyUrl('${s.id}')">Link</button>
              <button class="btn delete" onclick="event.stopPropagation(); deleteScreenshot('${s.id}', event)">Delete</button>
            </div>
          </div>
        </div>
        `).join('')}
      </div>
      `}
    </div>
  </div>

  <script>
    // Load saved view mode from localStorage
    const savedViewMode = localStorage.getItem('admin-view-mode');
    if (savedViewMode === 'tile') {
      document.body.classList.add('tile-mode');
      document.getElementById('view-toggle').textContent = 'List';
    }

    function toggleView() {
      const btn = document.getElementById('view-toggle');
      const isTile = document.body.classList.toggle('tile-mode');
      btn.textContent = isTile ? 'List' : 'Grid';
      localStorage.setItem('admin-view-mode', isTile ? 'tile' : 'list');
    }

    function switchTab(tab) {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
      event.target.classList.add('active');
      document.getElementById(tab + '-section').classList.add('active');
    }

    function copyUrl(id) {
      const url = window.location.origin + '/' + id;
      navigator.clipboard.writeText(url).then(() => {
        const btn = event.target;
        btn.textContent = 'Copied!';
        setTimeout(() => btn.textContent = 'Link', 1500);
      });
    }

    async function deleteVideo(id, ext, e) {
      if (!confirm('Delete this video? This cannot be undone.')) return;

      const btn = e ? e.target : document.activeElement;
      btn.disabled = true;
      btn.textContent = 'Deleting...';

      try {
        const res = await fetch('/api/admin/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, ext })
        });

        if (res.ok) {
          document.querySelector(\`[data-id="\${id}"]\`).remove();
        } else {
          alert('Failed to delete');
          btn.disabled = false;
          btn.textContent = 'Delete';
        }
      } catch (e) {
        alert('Error: ' + e.message);
        btn.disabled = false;
        btn.textContent = 'Delete';
      }
    }

    async function deleteScreenshot(id, e) {
      if (!confirm('Delete this screenshot? This cannot be undone.')) return;

      const btn = e ? e.target : document.activeElement;
      btn.disabled = true;
      btn.textContent = 'Deleting...';

      try {
        const res = await fetch('/api/admin/delete-screenshots', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids: [id] })
        });

        if (res.ok) {
          document.querySelector(\`[data-screenshot-id="\${id}"]\`).remove();
          updateSelection();
        } else {
          alert('Failed to delete');
          btn.disabled = false;
          btn.textContent = 'Delete';
        }
      } catch (e) {
        alert('Error: ' + e.message);
        btn.disabled = false;
        btn.textContent = 'Delete';
      }
    }

    function getSelectedScreenshots() {
      return Array.from(document.querySelectorAll('.screenshot-checkbox:checked')).map(cb => cb.value);
    }

    function updateSelection() {
      const selected = getSelectedScreenshots();
      document.getElementById('selection-count').textContent = selected.length + ' selected';
      const btn = document.getElementById('delete-selected-btn');
      if (btn) {
        btn.disabled = selected.length === 0;
        btn.textContent = selected.length > 0 ? \`Delete Selected (\${selected.length})\` : 'Delete Selected';
      }
    }

    function selectAllScreenshots() {
      document.querySelectorAll('.screenshot-checkbox').forEach(cb => cb.checked = true);
      updateSelection();
    }

    function deselectAllScreenshots() {
      document.querySelectorAll('.screenshot-checkbox').forEach(cb => cb.checked = false);
      updateSelection();
    }

    async function deleteSelectedScreenshots() {
      const selected = getSelectedScreenshots();
      if (selected.length === 0) return;

      if (!confirm(\`Delete \${selected.length} screenshot(s)? This cannot be undone.\`)) return;

      const btn = document.getElementById('delete-selected-btn');
      btn.disabled = true;
      btn.textContent = 'Deleting...';

      try {
        const res = await fetch('/api/admin/delete-screenshots', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids: selected })
        });

        if (res.ok) {
          selected.forEach(id => {
            const row = document.querySelector(\`[data-screenshot-id="\${id}"]\`);
            if (row) row.remove();
          });
          updateSelection();
        } else {
          alert('Failed to delete screenshots');
          btn.disabled = false;
          updateSelection();
        }
      } catch (e) {
        alert('Error: ' + e.message);
        btn.disabled = false;
        updateSelection();
      }
    }

    // Video thumbnail hover-to-play with 1.3x speed
    document.querySelectorAll('.tile-thumb video, .item-thumb video').forEach(video => {
      video.playbackRate = 1.3;
      video.addEventListener('mouseenter', () => {
        video.playbackRate = 1.3;
        video.play().catch(() => {});
      });
      video.addEventListener('mouseleave', () => {
        video.pause();
        video.currentTime = 0;
      });
    });
  </script>
</body>
</html>`;

  return new Response(html, {
    headers: { 'Content-Type': 'text/html;charset=utf-8' }
  });
};
