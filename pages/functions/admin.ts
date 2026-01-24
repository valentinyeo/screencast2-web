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
      padding: 24px;
      line-height: 1.5;
    }
    .container { max-width: 1000px; margin: 0 auto; }
    h1 { font-size: 1.25rem; font-weight: 500; margin-bottom: 4px; }
    .subtitle { color: #666; font-size: 0.875rem; margin-bottom: 24px; }
    .stats {
      display: flex;
      gap: 1px;
      margin-bottom: 24px;
      background: #333;
      border-radius: 6px;
      overflow: hidden;
    }
    .stat {
      flex: 1;
      text-align: center;
      padding: 16px;
      background: #0a0a0a;
    }
    .stat-value { font-size: 1.25rem; font-weight: 500; color: #fff; font-variant-numeric: tabular-nums; }
    .stat-label { font-size: 0.6875rem; color: #666; text-transform: uppercase; letter-spacing: 0.5px; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { padding: 12px 16px; text-align: left; border-bottom: 1px solid #222; }
    th { font-size: 0.6875rem; color: #666; text-transform: uppercase; font-weight: 500; letter-spacing: 0.5px; }
    tbody tr { transition: background 0.1s; }
    tbody tr:hover { background: #111; }
    .video-link { color: #fff; text-decoration: none; }
    .video-link:hover { text-decoration: underline; }
    .badge {
      display: inline-block;
      padding: 2px 6px;
      font-size: 0.625rem;
      border-radius: 4px;
      background: #222;
      color: #888;
      margin-left: 8px;
    }
    .badge.transcript { background: #0f2a1d; color: #22c55e; }
    .delete-btn {
      padding: 6px 12px;
      font-size: 0.75rem;
      color: #888;
      background: transparent;
      border: 1px solid #333;
      border-radius: 4px;
      cursor: pointer;
      transition: all 0.15s;
    }
    .delete-btn:hover { background: #ff4444; border-color: #ff4444; color: #fff; }
    .delete-btn:disabled { opacity: 0.5; cursor: not-allowed; }
    .empty { text-align: center; padding: 48px; color: #444; }
    .size { font-variant-numeric: tabular-nums; color: #888; }
    .date { color: #888; }
    .section-title {
      font-size: 1rem;
      font-weight: 500;
      margin-top: 32px;
      margin-bottom: 16px;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .batch-controls {
      display: flex;
      gap: 8px;
      align-items: center;
    }
    .batch-btn {
      padding: 6px 12px;
      font-size: 0.75rem;
      color: #888;
      background: transparent;
      border: 1px solid #333;
      border-radius: 4px;
      cursor: pointer;
      transition: all 0.15s;
    }
    .batch-btn:hover { background: #222; border-color: #444; color: #fff; }
    .batch-btn.delete:hover { background: #ff4444; border-color: #ff4444; color: #fff; }
    .batch-btn:disabled { opacity: 0.5; cursor: not-allowed; }
    .checkbox-cell { width: 40px; text-align: center; }
    .screenshot-checkbox { cursor: pointer; width: 16px; height: 16px; }
    .screenshot-preview { width: 80px; height: auto; border-radius: 4px; }
  </style>
</head>
<body>
  <div class="container">
    <h1>Screencast 2</h1>
    <p class="subtitle">Video Management</p>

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
        <div class="stat-label">Total Storage</div>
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

    ${videos.length === 0 ? '<div class="empty">No videos uploaded yet.</div>' : `
    <h2 class="section-title">Videos</h2>
    <table>
      <thead>
        <tr>
          <th>Video</th>
          <th>Date</th>
          <th>Size</th>
          <th>Type</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        ${videos.map(v => `
        <tr data-id="${v.id}">
          <td>
            <a href="/${v.id}" target="_blank" class="video-link">${v.filename}</a>${v.hasTranscript ? '<span class="badge transcript">Transcript</span>' : ''}
          </td>
          <td class="date">${new Date(v.date).toLocaleDateString()}</td>
          <td class="size">${formatSize(v.size)}</td>
          <td><span class="badge">${v.ext.toUpperCase()}</span></td>
          <td style="text-align: right;">
            <button class="delete-btn" onclick="deleteVideo('${v.id}', '${v.ext}')">Delete</button>
          </td>
        </tr>
        `).join('')}
      </tbody>
    </table>
    `}

    <h2 class="section-title">
      Screenshots
      <div class="batch-controls">
        <button class="batch-btn" onclick="selectAllScreenshots()">Select All</button>
        <button class="batch-btn" onclick="deselectAllScreenshots()">Deselect All</button>
        <button class="batch-btn delete" onclick="deleteSelectedScreenshots()" id="delete-selected-btn" disabled>Delete Selected</button>
      </div>
    </h2>

    ${screenshots.length === 0 ? '<div class="empty">No screenshots uploaded yet.</div>' : `
    <table id="screenshots-table">
      <thead>
        <tr>
          <th class="checkbox-cell">
            <input type="checkbox" id="select-all-checkbox" onchange="toggleAllScreenshots(this.checked)">
          </th>
          <th>Preview</th>
          <th>Filename</th>
          <th>Date</th>
          <th>Size</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        ${screenshots.map(s => `
        <tr data-screenshot-id="${s.id}">
          <td class="checkbox-cell">
            <input type="checkbox" class="screenshot-checkbox" value="${s.id}" onchange="updateDeleteButton()">
          </td>
          <td>
            <a href="/${s.id}" target="_blank">
              <img src="/${s.id}" alt="${s.filename}" class="screenshot-preview">
            </a>
          </td>
          <td>
            <a href="/${s.id}" target="_blank" class="video-link">${s.filename}</a>
          </td>
          <td class="date">${new Date(s.date).toLocaleDateString()}</td>
          <td class="size">${formatSize(s.size)}</td>
          <td style="text-align: right;">
            <button class="delete-btn" onclick="deleteScreenshot('${s.id}')">Delete</button>
          </td>
        </tr>
        `).join('')}
      </tbody>
    </table>
    `}
  </div>

  <script>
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
          document.querySelector(\`tr[data-id="\${id}"]\`).remove();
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
          document.querySelector(\`tr[data-screenshot-id="\${id}"]\`).remove();
          updateDeleteButton();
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

    function updateDeleteButton() {
      const selected = getSelectedScreenshots();
      const btn = document.getElementById('delete-selected-btn');
      if (btn) {
        btn.disabled = selected.length === 0;
        btn.textContent = selected.length > 0 ? \`Delete Selected (\${selected.length})\` : 'Delete Selected';
      }
    }

    function toggleAllScreenshots(checked) {
      document.querySelectorAll('.screenshot-checkbox').forEach(cb => cb.checked = checked);
      updateDeleteButton();
    }

    function selectAllScreenshots() {
      document.getElementById('select-all-checkbox').checked = true;
      toggleAllScreenshots(true);
    }

    function deselectAllScreenshots() {
      document.getElementById('select-all-checkbox').checked = false;
      toggleAllScreenshots(false);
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
            const row = document.querySelector(\`tr[data-screenshot-id="\${id}"]\`);
            if (row) row.remove();
          });
          updateDeleteButton();
          deselectAllScreenshots();
        } else {
          alert('Failed to delete screenshots');
          btn.disabled = false;
          updateDeleteButton();
        }
      } catch (e) {
        alert('Error: ' + e.message);
        btn.disabled = false;
        updateDeleteButton();
      }
    }
  </script>
</body>
</html>`;

  return new Response(html, {
    headers: { 'Content-Type': 'text/html;charset=utf-8' }
  });
};
