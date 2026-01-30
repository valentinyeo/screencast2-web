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
  <title>Admin - Screencast 2</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #000;
      color: #ededed;
      line-height: 1.5;
    }
    .container { max-width: 900px; margin: 0 auto; padding: 20px; }

    /* Header */
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 0;
      margin-bottom: 16px;
    }
    .header h1 { font-size: 15px; font-weight: 500; }

    /* Stats bar - matching app style */
    .stats {
      display: flex;
      gap: 1px;
      margin-bottom: 20px;
      background: #333;
      border-radius: 8px;
      overflow: hidden;
    }
    .stat {
      flex: 1;
      text-align: center;
      padding: 14px 8px;
      background: #0a0a0a;
    }
    .stat-value { font-size: 18px; font-weight: 500; color: #fff; font-variant-numeric: tabular-nums; }
    .stat-label { font-size: 10px; color: #666; text-transform: uppercase; letter-spacing: 0.5px; margin-top: 2px; }

    /* Tabs */
    .tabs {
      display: flex;
      gap: 4px;
      margin-bottom: 16px;
      background: #111;
      padding: 4px;
      border-radius: 8px;
      width: fit-content;
    }
    .tab {
      padding: 8px 16px;
      background: transparent;
      border: none;
      color: #888;
      font-size: 13px;
      cursor: pointer;
      border-radius: 6px;
      transition: all 0.15s;
    }
    .tab:hover { color: #fff; }
    .tab.active { background: #222; color: #fff; }

    /* List view - matching app style */
    .list { display: flex; flex-direction: column; gap: 2px; }
    .item {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 12px;
      border-radius: 6px;
      transition: background 0.1s;
      text-decoration: none;
      color: inherit;
    }
    .item:hover { background: #111; }

    /* Thumbnail */
    .thumb {
      width: 72px;
      height: 40px;
      background: #111;
      border-radius: 4px;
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
    .thumb-icon { color: #444; font-size: 14px; }

    /* Info */
    .info { flex: 1; min-width: 0; }
    .name {
      font-size: 13px;
      font-weight: 500;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      color: #fff;
    }
    .meta {
      font-size: 11px;
      color: #666;
      margin-top: 2px;
    }

    /* Actions */
    .actions { display: flex; gap: 6px; align-items: center; }
    .badge {
      padding: 3px 8px;
      font-size: 10px;
      border-radius: 4px;
      background: #1a1a1a;
      color: #888;
      border: 1px solid #333;
    }
    .badge.transcript { background: #0f2a1d; color: #22c55e; border-color: #166534; }
    .badge.ext { text-transform: uppercase; }

    .btn {
      padding: 6px 10px;
      font-size: 11px;
      background: #1a1a1a;
      border: 1px solid #333;
      color: #888;
      border-radius: 4px;
      cursor: pointer;
      transition: all 0.15s;
    }
    .btn:hover { background: #222; color: #fff; border-color: #444; }
    .btn.delete:hover { background: #441111; color: #ff4444; border-color: #661111; }

    /* Batch controls */
    .batch-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px;
      background: #0a0a0a;
      border: 1px solid #222;
      border-radius: 8px;
      margin-bottom: 12px;
    }
    .batch-bar span { font-size: 12px; color: #888; }
    .batch-actions { display: flex; gap: 8px; }

    .checkbox { width: 16px; height: 16px; cursor: pointer; flex-shrink: 0; }

    .empty { text-align: center; padding: 48px; color: #444; font-size: 14px; }

    .section-title {
      font-size: 12px;
      font-weight: 500;
      color: #888;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      margin: 24px 0 12px 0;
    }

    /* Hide sections based on active tab */
    .section { display: none; }
    .section.active { display: block; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>Screencast 2</h1>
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

    <div class="tabs">
      <button class="tab active" onclick="switchTab('videos')">Screencasts (${videos.length})</button>
      <button class="tab" onclick="switchTab('screenshots')">Screenshots (${screenshots.length})</button>
    </div>

    <!-- Videos Section -->
    <div id="videos-section" class="section active">
      ${videos.length === 0 ? '<div class="empty">No videos uploaded yet</div>' : `
      <div class="list">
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
            <button class="btn" onclick="copyUrl('${v.id}')">Copy URL</button>
            <button class="btn delete" onclick="deleteVideo('${v.id}', '${v.ext}')">Delete</button>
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
      <div class="list">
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
            <button class="btn" onclick="copyUrl('${s.id}')">Copy URL</button>
            <button class="btn delete" onclick="deleteScreenshot('${s.id}')">Delete</button>
          </div>
        </div>
        `).join('')}
      </div>
      `}
    </div>
  </div>

  <script>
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
        setTimeout(() => btn.textContent = 'Copy URL', 1500);
      });
    }

    async function deleteVideo(id, ext) {
      if (!confirm('Delete this video? This cannot be undone.')) return;

      const btn = event.target;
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

    async function deleteScreenshot(id) {
      if (!confirm('Delete this screenshot? This cannot be undone.')) return;

      const btn = event.target;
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
  </script>
</body>
</html>`;

  return new Response(html, {
    headers: { 'Content-Type': 'text/html;charset=utf-8' }
  });
};
