import { readTopicsIndex } from './_topics-utils';

interface Env {
  VIDEOS: R2Bucket;
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const listed = await context.env.VIDEOS.list({ limit: 1000 });

  const screenshots: Array<{ id: string; key: string; date: string; size: number }> = [];

  for (const obj of listed.objects) {
    if (obj.key.endsWith('.png')) {
      screenshots.push({
        id: obj.key.replace('.png', ''),
        key: obj.key,
        date: obj.uploaded.toISOString(),
        size: obj.size,
      });
    }
  }

  screenshots.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  // Read metadata for titles
  const jsonKeys = listed.objects
    .filter(obj => obj.key.endsWith('.json') && !obj.key.startsWith('_'))
    .map(obj => obj.key);

  const metadataMap = new Map<string, { title: string; description: string }>();

  const metaResults = await Promise.all(
    jsonKeys.map(async (key) => {
      try {
        const obj = await context.env.VIDEOS.get(key);
        if (!obj) return null;
        const meta = await obj.json() as any;
        const id = key.replace(/\.json$/, '');
        return { id, title: meta.filename || '', description: meta.description || '' };
      } catch { return null; }
    })
  );

  for (const result of metaResults) {
    if (result) metadataMap.set(result.id, { title: result.title, description: result.description });
  }

  const enriched = screenshots.map(s => ({
    ...s,
    title: metadataMap.get(s.id)?.title || '',
    description: metadataMap.get(s.id)?.description || '',
  }));

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
    return (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
  };

  const html = `<!DOCTYPE html>
<html lang="en" style="color-scheme: dark;">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Screenshots - Screencast2</title>
  <style>
    :root {
      --bg: #000000;
      --bg-secondary: #0a0a0a;
      --bg-tertiary: #111111;
      --border: #222222;
      --border-hover: #444444;
      --fg: #ffffff;
      --fg-secondary: #888888;
      --fg-tertiary: #666666;
      --accent: #0070f3;
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: var(--bg);
      color: var(--fg);
      line-height: 1.5;
    }
    .container { max-width: 1400px; margin: 0 auto; padding: 24px 32px; }

    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 0;
      margin-bottom: 24px;
      border-bottom: 1px solid var(--border);
    }
    .header h1 { font-size: 18px; font-weight: 600; }
    .header h1 a { color: var(--fg); text-decoration: none; }
    .header h1 a:hover { color: var(--fg-secondary); }
    .header h1 span { color: var(--fg-tertiary); font-weight: 400; margin: 0 8px; }

    .stats-line {
      font-size: 13px;
      color: var(--fg-tertiary);
      margin-bottom: 24px;
    }

    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
      gap: 20px 16px;
    }
    .card {
      cursor: pointer;
      border-radius: 8px;
      transition: transform 0.15s;
    }
    .card:hover { transform: translateY(-2px); }
    .card-thumb {
      width: 100%;
      aspect-ratio: 16/9;
      background: var(--bg-tertiary);
      border-radius: 8px;
      overflow: hidden;
      position: relative;
    }
    .card-thumb img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .card-size {
      position: absolute;
      bottom: 6px;
      right: 6px;
      background: rgba(0,0,0,0.8);
      padding: 2px 6px;
      border-radius: 4px;
      font-size: 11px;
      font-weight: 500;
    }
    .card-info { padding: 8px 0 0; }
    .card-title {
      font-size: 14px;
      font-weight: 500;
      color: var(--fg);
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
      line-height: 1.3;
      margin-bottom: 4px;
    }
    .card-meta {
      font-size: 12px;
      color: var(--fg-tertiary);
      display: flex;
      gap: 6px;
    }
    .card-meta span::after { content: '\\00b7'; margin-left: 6px; }
    .card-meta span:last-child::after { content: ''; margin: 0; }

    .load-more {
      display: flex;
      justify-content: center;
      padding: 32px 0;
    }
    .btn {
      padding: 10px 32px;
      font-size: 13px;
      background: transparent;
      border: 1px solid #333;
      color: var(--fg-secondary);
      border-radius: 6px;
      cursor: pointer;
      transition: color 0.2s, background 0.2s, border-color 0.2s;
    }
    .btn:hover { background: var(--bg-tertiary); color: var(--fg); border-color: var(--border-hover); }

    .empty { text-align: center; padding: 60px; color: var(--fg-tertiary); font-size: 14px; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1><a href="/">Screencast2</a><span>/</span>Screenshots</h1>
    </div>
    <div class="stats-line">${enriched.length} screenshot${enriched.length !== 1 ? 's' : ''} &middot; ${formatSize(enriched.reduce((sum, s) => sum + s.size, 0))} total</div>
    <div class="grid" id="grid"></div>
    <div class="load-more" id="load-more" style="display:none">
      <button class="btn" onclick="loadMore()">Load More</button>
    </div>
    <div class="empty" id="empty" style="display:none">No screenshots yet.</div>
  </div>

  <script>
    const PAGE_SIZE = 24;
    const allScreenshots = ${JSON.stringify(enriched)};
    let shown = 0;

    function formatDate(dateStr) {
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
    }

    function formatSize(bytes) {
      if (bytes < 1024) return bytes + ' B';
      if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
      return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
    }

    function esc(s) {
      const d = document.createElement('div');
      d.textContent = s;
      return d.innerHTML;
    }

    function loadMore() {
      const grid = document.getElementById('grid');
      const batch = allScreenshots.slice(shown, shown + PAGE_SIZE);
      batch.forEach(s => {
        grid.insertAdjacentHTML('beforeend',
          '<div class="card" onclick="window.location.href=\\'/' + esc(s.key) + '\\'">' +
            '<div class="card-thumb">' +
              '<img src="/' + esc(s.key) + '?v=' + encodeURIComponent(s.date) + '" alt="' + (s.title ? esc(s.title) : esc(s.id)) + '" loading="lazy">' +
              '<span class="card-size">' + formatSize(s.size) + '</span>' +
            '</div>' +
            '<div class="card-info">' +
              '<div class="card-title">' + (s.title ? esc(s.title) : esc(s.id)) + '</div>' +
              '<div class="card-meta"><span>' + formatDate(s.date) + '</span></div>' +
            '</div>' +
          '</div>'
        );
      });
      shown += batch.length;
      document.getElementById('load-more').style.display = shown < allScreenshots.length ? '' : 'none';
    }

    if (allScreenshots.length > 0) {
      loadMore();
    } else {
      document.getElementById('empty').style.display = '';
    }
  </script>
</body>
</html>`;

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html;charset=utf-8',
      'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=60',
    }
  });
};
