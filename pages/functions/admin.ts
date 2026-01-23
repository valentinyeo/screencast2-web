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

  let totalSize = 0;
  const seenIds = new Set<string>();

  for (const obj of listed.objects) {
    totalSize += obj.size;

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
      font-family: 'Segoe UI', system-ui, sans-serif;
      background: #0f0f1a;
      color: #e0e0e0;
      padding: 24px;
      line-height: 1.5;
    }
    .container { max-width: 1000px; margin: 0 auto; }
    h1 { font-size: 1.5rem; margin-bottom: 8px; }
    .stats {
      display: flex;
      gap: 24px;
      margin-bottom: 24px;
      padding: 16px;
      background: #1a1a2e;
      border-radius: 8px;
    }
    .stat { text-align: center; }
    .stat-value { font-size: 1.5rem; font-weight: 600; color: #fff; }
    .stat-label { font-size: 0.75rem; color: #888; text-transform: uppercase; }
    table { width: 100%; border-collapse: collapse; }
    th, td { padding: 12px; text-align: left; border-bottom: 1px solid #2a2a3e; }
    th { font-size: 0.75rem; color: #888; text-transform: uppercase; font-weight: 500; }
    tr:hover { background: #1a1a2e; }
    .video-link { color: #6366f1; text-decoration: none; }
    .video-link:hover { text-decoration: underline; }
    .badge {
      display: inline-block;
      padding: 2px 6px;
      font-size: 0.625rem;
      border-radius: 4px;
      background: #2a2a3e;
      color: #888;
    }
    .badge.transcript { background: #1e3a2f; color: #4ade80; }
    .delete-btn {
      padding: 6px 12px;
      font-size: 0.75rem;
      color: #f87171;
      background: transparent;
      border: 1px solid #7f1d1d;
      border-radius: 4px;
      cursor: pointer;
    }
    .delete-btn:hover { background: #7f1d1d; color: #fff; }
    .delete-btn:disabled { opacity: 0.5; cursor: not-allowed; }
    .empty { text-align: center; padding: 48px; color: #666; }
    .size { font-variant-numeric: tabular-nums; }
  </style>
</head>
<body>
  <div class="container">
    <h1>Screencast 2 Admin</h1>
    <p style="color: #666; margin-bottom: 24px;">Manage your uploaded videos</p>

    <div class="stats">
      <div class="stat">
        <div class="stat-value">${videos.length}</div>
        <div class="stat-label">Videos</div>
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
            <a href="/${v.id}" target="_blank" class="video-link">${v.filename}</a>
            ${v.hasTranscript ? '<span class="badge transcript">Transcript</span>' : ''}
          </td>
          <td>${new Date(v.date).toLocaleDateString()}</td>
          <td class="size">${formatSize(v.size)}</td>
          <td><span class="badge">${v.ext.toUpperCase()}</span></td>
          <td>
            <button class="delete-btn" onclick="deleteVideo('${v.id}', '${v.ext}')">Delete</button>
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
  </script>
</body>
</html>`;

  return new Response(html, {
    headers: { 'Content-Type': 'text/html;charset=utf-8' }
  });
};
