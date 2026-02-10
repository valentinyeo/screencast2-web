import { readTopicsIndex } from './_topics-utils';

interface Env {
  VIDEOS: R2Bucket;
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const topicsIndex = await readTopicsIndex(context.env.VIDEOS);

  // Sort topics by item count (most populated first)
  const sortedTopics = Object.values(topicsIndex.topics)
    .sort((a, b) => b.count - a.count);

  const totalItems = sortedTopics.reduce((sum, t) => sum + t.count, 0);

  const html = `<!DOCTYPE html>
<html lang="en" style="color-scheme: dark;">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>Topic Hubs - Screencast2</title>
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
    .header h1 { font-size: 18px; font-weight: 600; }
    .header-nav { display: flex; gap: 16px; align-items: center; }
    .header-nav a {
      font-size: 13px;
      color: var(--fg-secondary);
      text-decoration: none;
      transition: color 0.2s;
    }
    .header-nav a:hover { color: var(--fg); }

    .stats {
      display: flex;
      gap: 32px;
      margin-bottom: 24px;
      padding: 20px 24px;
      background: var(--bg-secondary);
      border: 1px solid var(--border);
      border-radius: 8px;
    }
    .stat { display: flex; flex-direction: column; gap: 4px; }
    .stat-value {
      font-size: 28px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      letter-spacing: -0.5px;
      line-height: 1.1;
    }
    .stat-label { font-size: 12px; color: var(--fg-tertiary); text-transform: uppercase; letter-spacing: 0.5px; }

    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, 280px);
      gap: 20px 16px;
    }
    .topic-card {
      background: var(--bg-secondary);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 20px;
      cursor: pointer;
      transition: border-color 0.2s, transform 0.15s;
      text-decoration: none;
      color: inherit;
      display: block;
    }
    .topic-card:hover {
      border-color: var(--border-hover);
      transform: translateY(-2px);
    }
    .topic-label {
      font-size: 16px;
      font-weight: 600;
      margin-bottom: 4px;
    }
    .topic-count {
      font-size: 28px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      color: var(--accent);
      margin-bottom: 12px;
      line-height: 1.1;
    }
    .topic-count-label {
      font-size: 12px;
      color: var(--fg-tertiary);
      text-transform: uppercase;
      letter-spacing: 0.5px;
      margin-left: 4px;
      font-weight: 400;
    }
    .topic-items {
      list-style: none;
      font-size: 13px;
      color: var(--fg-secondary);
    }
    .topic-items li {
      padding: 3px 0;
      display: -webkit-box;
      -webkit-line-clamp: 1;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .topic-items li::before {
      content: '';
      display: inline-block;
      width: 4px;
      height: 4px;
      background: var(--fg-tertiary);
      border-radius: 50%;
      margin-right: 8px;
      vertical-align: middle;
    }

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
      <h1>Topic Hubs</h1>
      <div class="header-nav">
        <a href="/admin">Admin</a>
      </div>
    </div>

    <div class="stats">
      <div class="stat">
        <div class="stat-value">${sortedTopics.length}</div>
        <div class="stat-label">Topics</div>
      </div>
      <div class="stat">
        <div class="stat-value">${totalItems}</div>
        <div class="stat-label">Classified Items</div>
      </div>
    </div>

    <div class="grid">
      ${sortedTopics.length === 0 ? '<div class="empty">No topics yet. Process some screencasts to generate topic classifications.</div>' :
        sortedTopics.map(topic => {
          const recentItems = topic.items
            .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
            .slice(0, 3);
          const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
          return `<a class="topic-card" href="/hubs/${esc(topic.slug)}">
            <div class="topic-label">${esc(topic.label)}</div>
            <div class="topic-count">${topic.count}<span class="topic-count-label">item${topic.count !== 1 ? 's' : ''}</span></div>
            <ul class="topic-items">
              ${recentItems.map(item => `<li>${esc(item.title)}</li>`).join('')}
            </ul>
          </a>`;
        }).join('')
      }
    </div>
  </div>
</body>
</html>`;

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html;charset=utf-8',
      'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=60',
    }
  });
};
