import { readTopicsIndex } from '../_topics-utils';

interface Env {
  VIDEOS: R2Bucket;
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const slug = context.params.topic as string;
  const topicsIndex = await readTopicsIndex(context.env.VIDEOS);
  const topic = topicsIndex.topics[slug];

  if (!topic) {
    return new Response('Topic not found', { status: 404 });
  }

  // Sort items by date (newest first)
  const sortedItems = [...topic.items].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  );

  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const html = `<!DOCTYPE html>
<html lang="en" style="color-scheme: dark;">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>${esc(topic.label)} - Topic Hubs - Screencast2</title>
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
      --accent-hover: #005cc5;
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: var(--bg);
      color: var(--fg);
      line-height: 1.5;
    }
    .container { max-width: none; margin: 0; padding: 24px 32px; }

    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 0;
      margin-bottom: 24px;
      border-bottom: 1px solid var(--border);
    }
    .header-left { display: flex; align-items: center; gap: 12px; }
    .header h1 { font-size: 18px; font-weight: 600; }
    .header-count {
      font-size: 13px;
      color: var(--fg-tertiary);
      background: var(--bg-tertiary);
      padding: 2px 10px;
      border-radius: 12px;
    }
    .header-nav { display: flex; gap: 16px; align-items: center; }
    .header-nav a {
      font-size: 13px;
      color: var(--fg-secondary);
      text-decoration: none;
      transition: color 0.2s;
    }
    .header-nav a:hover { color: var(--fg); }

    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, 280px);
      gap: 20px 16px;
    }
    .card {
      cursor: pointer;
      border-radius: 8px;
      transition: transform 0.15s;
      text-decoration: none;
      color: inherit;
      display: block;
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
    .card-thumb img, .card-thumb video {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .card-type {
      position: absolute;
      top: 6px;
      left: 6px;
      background: rgba(0,0,0,0.8);
      padding: 2px 6px;
      border-radius: 4px;
      font-size: 10px;
      text-transform: uppercase;
      color: var(--fg-tertiary);
    }
    .card-confidence {
      position: absolute;
      bottom: 6px;
      right: 6px;
      background: rgba(0,0,0,0.8);
      padding: 2px 6px;
      border-radius: 4px;
      font-size: 10px;
      color: var(--fg-tertiary);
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
    }

    .load-more {
      display: flex;
      justify-content: center;
      padding: 32px 0;
    }
    .btn {
      padding: 8px 16px;
      font-size: 13px;
      background: transparent;
      border: 1px solid #333;
      color: var(--fg-secondary);
      border-radius: 6px;
      cursor: pointer;
      transition: color 0.2s, background 0.2s, border-color 0.2s;
    }
    .btn:hover { background: var(--bg-tertiary); color: var(--fg); border-color: var(--border-hover); }

    .empty {
      text-align: center;
      padding: 60px;
      color: var(--fg-tertiary);
      font-size: 14px;
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div class="header-left">
        <h1>${esc(topic.label)}</h1>
        <span class="header-count">${topic.count} item${topic.count !== 1 ? 's' : ''}</span>
      </div>
      <div class="header-nav">
        <a href="/hubs">All Topics</a>
        <a href="/admin">Admin</a>
      </div>
    </div>

    <div class="grid" id="items-grid"></div>
    <div class="load-more" id="load-more" style="display:none">
      <button class="btn" onclick="loadMore()">Load More</button>
    </div>
  </div>

  <script>
    const PAGE_SIZE = 12;
    const allItems = ${JSON.stringify(sortedItems)};
    let shown = 0;

    function formatDate(dateStr) {
      if (!dateStr) return '';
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

    function esc(s) {
      const d = document.createElement('div');
      d.textContent = s;
      return d.innerHTML;
    }

    function renderCard(item) {
      const isScreenshot = item.type === 'screenshot';
      const thumb = isScreenshot
        ? '<img src="/' + esc(item.id) + '.png" alt="' + esc(item.title) + '" loading="lazy">'
        : '<video src="/video/' + esc(item.id) + '" muted preload="metadata"></video>';

      return '<a class="card" href="/' + esc(item.id) + (isScreenshot ? '.png' : '') + '">' +
        '<div class="card-thumb">' +
          thumb +
          '<span class="card-type">' + esc(item.type) + '</span>' +
          '<span class="card-confidence">' + Math.round(item.confidence * 100) + '%</span>' +
        '</div>' +
        '<div class="card-info">' +
          '<div class="card-title">' + esc(item.title) + '</div>' +
          '<div class="card-meta">' + formatDate(item.date) + '</div>' +
        '</div>' +
      '</a>';
    }

    function loadMore() {
      const grid = document.getElementById('items-grid');
      const batch = allItems.slice(shown, shown + PAGE_SIZE);
      batch.forEach(item => {
        grid.insertAdjacentHTML('beforeend', renderCard(item));
      });
      shown += batch.length;

      // Setup hover-to-play for videos
      grid.querySelectorAll('video:not([data-hover-bound])').forEach(video => {
        video.setAttribute('data-hover-bound', '1');
        video.playbackRate = 1.3;
        video.parentElement.addEventListener('mouseenter', () => { video.playbackRate = 1.3; video.play().catch(() => {}); });
        video.parentElement.addEventListener('mouseleave', () => { video.pause(); video.currentTime = 0; });
      });

      document.getElementById('load-more').style.display = shown < allItems.length ? '' : 'none';
    }

    if (allItems.length > 0) loadMore();
    else document.getElementById('items-grid').innerHTML = '<div class="empty">No items in this topic yet.</div>';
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
