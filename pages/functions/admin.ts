import { requireAccess } from './_access';
import { readTopicsIndex } from './_topics-utils';
import { listAllR2Objects } from './_r2-list';

interface Env {
  VIDEOS: R2Bucket;
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const denied = await requireAccess(context.request);
  if (denied) return denied;

  const objects = await listAllR2Objects(context.env.VIDEOS);

  const videoMap = new Map<string, { id: string; date: string; size: number; ext: string; hasJson: boolean }>();
  const screenshots: Array<{ id: string; date: string; size: number }> = [];
  const metadataMap = new Map<string, { title: string; summary: string }>();
  let totalSize = 0;

  for (const obj of objects) {
    totalSize += obj.size;

    if (obj.key.endsWith('.png')) {
      screenshots.push({ id: obj.key, date: obj.uploaded.toISOString(), size: obj.size });
      continue;
    }

    if (obj.key.startsWith('_')) continue;

    const match = obj.key.match(/^([^.]+)\.(webm|mp4|json)$/);
    if (!match) continue;
    const [, id, ext] = match;

    const existing = videoMap.get(id);
    if (ext === 'json') {
      const cm = obj.customMetadata;
      if (cm && (cm.title || cm.summary)) {
        metadataMap.set(id, { title: cm.title || '', summary: cm.summary || '' });
      }
      if (existing) existing.hasJson = true;
      else videoMap.set(id, { id, date: obj.uploaded.toISOString(), size: 0, ext: 'unknown', hasJson: true });
    } else {
      if (existing) { existing.size = obj.size; existing.ext = ext; existing.date = obj.uploaded.toISOString(); }
      else videoMap.set(id, { id, date: obj.uploaded.toISOString(), size: obj.size, ext, hasJson: false });
    }
  }

  const videos = [...videoMap.values()].filter(v => v.ext !== 'unknown').sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  screenshots.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const jsonIds = new Set(objects
    .filter(obj => obj.key.endsWith('.json') && obj.key !== '_topics-index.json')
    .map(obj => obj.key.replace(/\.json$/, '')));

  const enrichedVideos = videos.map(v => ({
    ...v,
    title: metadataMap.get(v.id)?.title || '',
    summary: metadataMap.get(v.id)?.summary || '',
  }));

  const enrichedScreenshots = screenshots.map(s => {
    const baseId = s.id.replace(/\.png$/, '');
    return {
      ...s,
      title: metadataMap.get(baseId)?.title || '',
      summary: metadataMap.get(baseId)?.summary || '',
      hasJson: jsonIds.has(baseId),
    };
  });

  const topicsIndex = await readTopicsIndex(context.env.VIDEOS);
  const topicsList = Object.values(topicsIndex.topics)
    .sort((a, b) => b.count - a.count);

  const classifiedIds = new Set<string>();
  for (const topic of topicsList) {
    for (const item of topic.items) {
      classifiedIds.add(item.id);
    }
  }

  const usedPct = ((totalSize / (10 * 1024 * 1024 * 1024)) * 100).toFixed(1);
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
  <title>Admin - Screencast2</title>
  <style>
    :root {
      --bg: #2a2a2a;
      --bg-secondary: #222222;
      --bg-tertiary: #333333;
      --border: #444444;
      --border-hover: #666666;
      --fg: #ffffff;
      --fg-secondary: #888888;
      --fg-tertiary: #666666;
      --accent: #0070f3;
      --accent-hover: #005cc5;
      --success: #22c55e;
      --success-bg: #0f2a1d;
      --success-border: #166534;
      --warning: #f59e0b;
      --warning-bg: #2a1a0f;
      --warning-border: #92400e;
      --danger: #ff4444;
      --danger-bg: #1a0505;
      --danger-border: #550000;
    }
    :root.light {
      --bg: #ffffff; --bg-secondary: #fafafa; --bg-tertiary: #f5f5f5;
      --fg: #000000; --fg-secondary: #666666; --fg-tertiary: #888888;
      --border: #eaeaea; --border-hover: #ccc;
      --success-bg: #ecfdf5; --success-border: #6ee7b7;
      --warning-bg: #fffbeb; --warning-border: #fcd34d;
      --danger-bg: #fef2f2; --danger-border: #fca5a5;
    }
    :root.black {
      --bg: #000000; --bg-secondary: #000000; --bg-tertiary: #111111;
      --fg: #ffffff; --fg-secondary: #888888; --fg-tertiary: #666666;
      --border: #222222; --border-hover: #444444;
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
    .header-actions { display: flex; gap: 8px; align-items: center; }
    .header-nav {
      font-size: 13px;
      color: var(--fg-secondary);
      text-decoration: none;
      transition: color 0.2s;
      padding: 8px 16px;
      border: 1px solid #333;
      border-radius: 6px;
    }
    .header-nav:hover { color: var(--fg); border-color: var(--border-hover); }

    .btn-primary {
      padding: 8px 20px;
      font-size: 13px;
      font-weight: 500;
      background: var(--fg);
      border: 1px solid var(--fg);
      color: var(--bg);
      border-radius: 6px;
      cursor: pointer;
      transition: opacity 0.2s;
    }
    .btn-primary:hover { opacity: 0.85; }
    .btn-primary:disabled { opacity: 0.5; cursor: wait; }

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
    .btn.delete:hover { background: var(--danger-bg); color: var(--danger); border-color: var(--danger-border); }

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
    .stat-bar { width: 120px; height: 4px; background: var(--border); border-radius: 2px; margin-top: 4px; overflow: hidden; }
    .stat-bar-fill { height: 100%; background: var(--accent); border-radius: 2px; }

    .tab-bar { display: flex; align-items: center; justify-content: space-between; margin-bottom: 0; }
    .tabs { display: flex; gap: 0; border-bottom: 1px solid var(--border); }
    .tab {
      padding: 12px 16px;
      background: transparent;
      border: none;
      border-bottom: 2px solid transparent;
      color: var(--fg-tertiary);
      font-size: 14px;
      font-weight: 400;
      cursor: pointer;
      transition: color 0.2s, border-color 0.2s;
      margin-bottom: -1px;
    }
    .tab:hover { color: var(--fg); }
    .tab.active { color: var(--fg); border-bottom-color: var(--fg); font-weight: 500; }

    .section { display: none; padding-top: 24px; }
    .section.active { display: block; }

    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(360px, 1fr));
      gap: 24px 16px;
    }
    .card {
      cursor: pointer;
      border-radius: 8px;
      transition: transform 0.15s;
      position: relative;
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
    .card-duration {
      position: absolute;
      bottom: 6px;
      right: 6px;
      background: rgba(0,0,0,0.8);
      padding: 2px 6px;
      border-radius: 4px;
      font-size: 11px;
      font-weight: 500;
    }
    .card-ext {
      position: absolute;
      top: 6px;
      left: 34px;
      background: rgba(0,0,0,0.8);
      padding: 2px 6px;
      border-radius: 4px;
      font-size: 10px;
      text-transform: uppercase;
      color: var(--fg-tertiary);
    }
    .card-ai {
      position: absolute;
      top: 6px;
      right: 6px;
      padding: 2px 6px;
      border-radius: 4px;
      font-size: 10px;
      font-weight: 500;
    }
    .card-ai.yes { background: var(--success-bg); color: var(--success); }
    .card-ai.no { background: var(--warning-bg); color: var(--warning); }
    .card-info { padding: 8px 0 0; }
    .card-title {
      font-size: 15px;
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
    .card-summary {
      font-size: 12px;
      color: var(--fg-tertiary);
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
      line-height: 1.4;
      margin-top: 2px;
    }

    .card-actions {
      position: absolute;
      top: 0;
      right: 0;
      display: none;
      gap: 4px;
      padding: 6px;
      z-index: 2;
    }
    .card:hover .card-actions { display: flex; }
    .card-action {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: rgba(0,0,0,0.7);
      border: none;
      color: #fff;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 13px;
      transition: background 0.15s;
    }
    .card-action:hover { background: rgba(60,60,60,0.9); }
    .card-action.danger:hover { background: rgba(180,30,30,0.9); }

    .load-more {
      display: flex;
      justify-content: center;
      padding: 32px 0;
    }
    .load-more .btn { padding: 10px 32px; }

    .batch-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 16px;
      background: var(--bg-secondary);
      border: 1px solid var(--border);
      border-radius: 8px;
      margin-bottom: 16px;
    }
    .batch-bar span { font-size: 13px; color: var(--fg-secondary); }
    .batch-actions { display: flex; gap: 8px; }
    .card-select {
      position: absolute;
      top: 8px;
      left: 8px;
      z-index: 3;
      width: 18px;
      height: 18px;
      accent-color: var(--accent);
      cursor: pointer;
    }

    .empty { text-align: center; padding: 60px; color: var(--fg-tertiary); font-size: 14px; }

    .log-drawer {
      position: fixed;
      bottom: 0;
      left: 0;
      right: 0;
      background: var(--bg-secondary);
      border-top: 1px solid var(--border);
      transform: translateY(100%);
      transition: transform 0.3s ease;
      z-index: 100;
      max-height: 300px;
      display: flex;
      flex-direction: column;
    }
    .log-drawer.open { transform: translateY(0); }
    .log-drawer-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 10px 16px;
      border-bottom: 1px solid var(--border);
      flex-shrink: 0;
    }
    .log-drawer-title {
      font-size: 13px;
      font-weight: 500;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .log-drawer-title .dot {
      width: 6px; height: 6px; border-radius: 50%;
      background: var(--warning);
      animation: pulse 1.5s infinite;
    }
    .log-drawer-title .dot.done { background: var(--success); animation: none; }
    .log-drawer-close {
      background: none; border: none; color: var(--fg-tertiary);
      cursor: pointer; font-size: 18px; padding: 4px; line-height: 1;
    }
    .log-drawer-close:hover { color: var(--fg); }
    .log-drawer-body {
      padding: 12px 16px;
      overflow-y: auto;
      flex: 1;
      font-family: 'Geist Mono', 'SF Mono', monospace;
      font-size: 12px;
      line-height: 1.6;
      color: var(--fg-secondary);
    }
    .log-entry { padding: 2px 0; }
    .log-entry.success { color: var(--success); }
    .log-entry.error { color: var(--danger); }
    .log-entry.info { color: var(--fg-tertiary); }
    @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.3; } }

    .btn:focus-visible, .btn-primary:focus-visible, .tab:focus-visible, .card:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }

    .topics-toolbar {
      display: flex;
      gap: 8px;
      margin-bottom: 16px;
    }
    .topics-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(360px, 1fr));
      gap: 16px;
    }
    .topic-card {
      background: var(--bg-secondary);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 16px;
      cursor: pointer;
      transition: border-color 0.2s;
      text-decoration: none;
      color: inherit;
      display: block;
    }
    .topic-card:hover { border-color: var(--border-hover); }
    .topic-label { font-size: 15px; font-weight: 600; margin-bottom: 2px; }
    .topic-count { font-size: 24px; font-weight: 600; color: var(--accent); margin-bottom: 8px; }
    .topic-count small { font-size: 11px; color: var(--fg-tertiary); font-weight: 400; text-transform: uppercase; letter-spacing: 0.5px; margin-left: 4px; }
    .topic-items-list { list-style: none; font-size: 12px; color: var(--fg-tertiary); }
    .topic-items-list li { padding: 2px 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

    .drop-overlay {
      position: fixed;
      inset: 0;
      background: rgba(0, 112, 243, 0.1);
      border: 3px dashed var(--accent);
      z-index: 200;
      display: none;
      align-items: center;
      justify-content: center;
      pointer-events: none;
    }
    .drop-overlay.active { display: flex; }
    .drop-overlay-text {
      font-size: 20px;
      font-weight: 600;
      color: var(--accent);
      background: var(--bg);
      padding: 16px 32px;
      border-radius: 8px;
    }
    .theme-menu{position:relative;display:inline-flex}
    .theme-btn{padding:8px 12px;font-size:13px;background:transparent;border:1px solid #333;color:var(--fg-secondary);border-radius:6px;cursor:pointer;transition:color .2s,border-color .2s;line-height:1}
    .theme-btn:hover{color:var(--fg);border-color:var(--border-hover)}
    .theme-dd{display:none;position:absolute;top:calc(100% + 4px);right:0;background:var(--bg-secondary);border:1px solid var(--border);border-radius:8px;padding:4px;z-index:200;min-width:140px;box-shadow:0 4px 12px rgba(0,0,0,.4)}.theme-dd.open{display:block}
    .theme-opt{display:flex;align-items:center;gap:8px;width:100%;padding:7px 10px;font-size:13px;background:none;border:none;color:var(--fg-secondary);border-radius:4px;cursor:pointer;font-family:inherit;white-space:nowrap}
    .theme-opt:hover{background:var(--bg-tertiary);color:var(--fg)}
    .theme-opt.active{color:var(--accent)}
    .theme-dot{width:14px;height:14px;border-radius:50%;border:1px solid rgba(128,128,128,.3);flex-shrink:0}
  </style>
  <script>!function(){var h=document.documentElement,s=localStorage.getItem('sc2-theme');if(s==='light'){h.classList.add('light');h.style.colorScheme='light'}else if(s==='black'){h.classList.add('black')}}()</script>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>Screencast2</h1>
      <div class="header-actions">
        <button class="btn-primary" onclick="document.getElementById('file-input').click()">Upload</button>
        <input type="file" id="file-input" multiple accept="video/webm,video/mp4,.webm,.mp4,image/png,.png,image/jpeg,.jpg,.jpeg" style="display:none" onchange="handleFiles(this.files)">
        <a href="/hubs" class="header-nav">Topics</a>
        <a href="/api-keys" class="header-nav" title="API Keys" style="padding:8px 12px">&#128273;</a>
        <a href="/settings" class="header-nav" title="Settings" style="padding:8px 12px">&#9881;</a>
        <div class="theme-menu"><button class="theme-btn" onclick="document.getElementById('theme-dd').classList.toggle('open');event.stopPropagation()" title="Theme">&#9681;</button><div class="theme-dd" id="theme-dd"><button class="theme-opt" data-theme="light" onclick="setTheme('light')"><span class="theme-dot" style="background:#fff"></span>Day</button><button class="theme-opt" data-theme="dark" onclick="setTheme('dark')"><span class="theme-dot" style="background:#2a2a2a"></span>Dark</button><button class="theme-opt" data-theme="black" onclick="setTheme('black')"><span class="theme-dot" style="background:#000"></span>Black</button></div></div>
        <a href="/cdn-cgi/access/logout" class="header-nav" title="Log out">Log out</a>
      </div>
    </div>

    <div class="stats">
      <div class="stat">
        <div class="stat-value" id="stat-videos">${videos.length}</div>
        <div class="stat-label">Videos</div>
      </div>
      <div class="stat">
        <div class="stat-value" id="stat-screenshots">${screenshots.length}</div>
        <div class="stat-label">Screenshots</div>
      </div>
      <div class="stat">
        <div class="stat-value">${topicsList.length}</div>
        <div class="stat-label">Topics</div>
      </div>
      <div class="stat">
        <div class="stat-value" id="stat-storage">${formatSize(totalSize)}</div>
        <div class="stat-label">Storage Used</div>
      </div>
      <div class="stat">
        <div class="stat-value">10 GB</div>
        <div class="stat-label">R2 Free Tier</div>
      </div>
      <div class="stat">
        <div class="stat-value" id="stat-used-pct">${usedPct}%</div>
        <div class="stat-label">Used</div>
        <div class="stat-bar"><div class="stat-bar-fill" id="stat-used-bar" style="width: ${usedPct}%"></div></div>
      </div>
    </div>

    <div class="tab-bar">
      <div class="tabs">
        <button class="tab active" id="tab-videos" onclick="switchTab('videos', this)">Screencasts (${videos.length})</button>
        <button class="tab" id="tab-screenshots" onclick="switchTab('screenshots', this)">Screenshots (${screenshots.length})</button>
        <button class="tab" id="tab-topics" onclick="switchTab('topics', this)">Topics (${topicsList.length})</button>
      </div>
    </div>

    <div id="videos-section" class="section active">
      <div class="batch-bar">
        <span id="video-selection-count">0 selected</span>
        <div class="batch-actions">
          <button class="btn" onclick="selectVideosInView()">Select in View</button>
          <button class="btn" id="select-all-videos-btn" onclick="selectAllVideos()">Select All (${videos.length})</button>
          <button class="btn" onclick="deselectAllVideos()">Deselect</button>
          <button class="btn delete" id="delete-selected-videos-btn" onclick="deleteSelectedVideos()" disabled>Delete Selected</button>
        </div>
      </div>
      <div class="grid" id="videos-grid"></div>
      <div class="load-more" id="videos-load-more" style="display:none;gap:8px">
        <button class="btn" onclick="loadMoreVideos(12)">Load 12 More</button>
        <button class="btn" onclick="loadMoreVideos(100)">Load 100 More</button>
      </div>
    </div>

    <div id="screenshots-section" class="section">
      <div class="batch-bar">
        <span id="selection-count">0 selected</span>
        <div class="batch-actions">
          <button class="btn" id="process-screenshots-btn" onclick="processUnprocessedScreenshots()">Process Unprocessed</button>
          <button class="btn" onclick="selectScreenshotsInView()">Select in View</button>
          <button class="btn" id="select-all-screenshots-btn" onclick="selectAllScreenshots()">Select All (${screenshots.length})</button>
          <button class="btn" onclick="deselectAllScreenshots()">Deselect</button>
          <button class="btn delete" id="delete-selected-btn" onclick="deleteSelectedScreenshots()" disabled>Delete Selected</button>
        </div>
      </div>
      <div class="grid" id="screenshots-grid"></div>
      <div class="load-more" id="screenshots-load-more" style="display:none;gap:8px">
        <button class="btn" onclick="loadMoreScreenshots(12)">Load 12 More</button>
        <button class="btn" onclick="loadMoreScreenshots(100)">Load 100 More</button>
      </div>
    </div>

    <div id="topics-section" class="section">
      <div class="topics-toolbar">
        <button class="btn" id="rebuild-topics-btn" onclick="rebuildTopicsIndex()">Rebuild Topics Index</button>
        <button class="btn" id="classify-all-btn" onclick="classifyAllUnclassified()">Classify All</button>
      </div>
      <div class="topics-grid" id="topics-grid"></div>
    </div>
  </div>

  <div class="drop-overlay" id="drop-overlay">
    <div class="drop-overlay-text">Drop files to upload</div>
  </div>

  <div class="log-drawer" id="log-drawer">
    <div class="log-drawer-header">
      <div class="log-drawer-title">
        <span class="dot" id="log-dot"></span>
        <span id="log-title">Processing...</span>
      </div>
      <button class="log-drawer-close" onclick="closeLogDrawer()">&times;</button>
    </div>
    <div class="log-drawer-body" id="log-body"></div>
  </div>

  <script>
    const PAGE_SIZE = 12;

    let allVideos = ${JSON.stringify(enrichedVideos)};
    let allScreenshots = ${JSON.stringify(enrichedScreenshots)};
    const allTopics = ${JSON.stringify(topicsList)};
    const classifiedIds = ${JSON.stringify([...classifiedIds])};
    let totalStorageBytes = ${totalSize};

    let videosShown = 0;
    let screenshotsShown = 0;
    const selectedVideoIds = new Set();
    const selectedScreenshotIds = new Set();
    let lastCheckedVideoIndex = -1;
    let lastCheckedScreenshotIndex = -1;

    function formatSize(bytes) {
      if (bytes < 1024) return bytes + ' B';
      if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
      if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
      return (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
    }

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

    function esc(s) {
      return String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function stripHtml(s) {
      var d = document.createElement('div');
      d.innerHTML = s;
      return d.textContent || '';
    }

    function renderVideoCard(v, idx) {
      const checked = selectedVideoIds.has(v.id) ? ' checked' : '';
      return '<div class="card" data-video-id="'+esc(v.id)+'" onclick="window.location.href=\\'/'+esc(v.id)+'\\'">' +
        '<input type="checkbox" class="card-select video-checkbox" data-idx="'+idx+'" value="'+esc(v.id)+'"'+checked+' onclick="handleVideoCheck(this, event)">' +
        '<div class="card-thumb">' +
          '<video src="/video/'+esc(v.id)+'" muted preload="metadata"></video>' +
          '<span class="card-ext">'+esc(v.ext)+'</span>' +
          '<span class="card-duration">'+formatSize(v.size)+'</span>' +
          (v.hasJson ? '<span class="card-ai yes">AI</span>' : '<span class="card-ai no">No AI</span>') +
          '<div class="card-actions" onclick="event.stopPropagation()">' +
            '<button class="card-action" onclick="processVideo(\\''+esc(v.id)+'\\', '+v.hasJson+', event)" title="'+(v.hasJson ? 'Reprocess' : 'Process')+'">&#9881;</button>' +
            '<button class="card-action" onclick="window.location.href=\\'/edit/video/'+esc(v.id)+'\\'" title="Edit">&#9998;</button>' +
            '<button class="card-action" onclick="copyUrl(\\''+esc(v.id)+'\\')" title="Copy link">&#128279;</button>' +
            '<button class="card-action danger" onclick="deleteVideo(\\''+esc(v.id)+'\\', \\''+esc(v.ext)+'\\', event)" title="Delete">&#128465;</button>' +
          '</div>' +
        '</div>' +
        '<div class="card-info">' +
          '<div class="card-title">'+(v.title ? esc(v.title) : (v.hasJson ? esc(v.id) : '<span style="color:var(--warning);animation:pulse 1.5s infinite">Generating...</span>'))+'</div>' +
          (v.summary ? '<div class="card-summary">'+esc(stripHtml(v.summary))+'</div>' : '') +
          '<div class="card-meta"><span>'+formatDate(v.date)+'</span><span>'+formatSize(v.size)+'</span></div>' +
        '</div>' +
      '</div>';
    }

    function renderScreenshotCard(s, idx) {
      const checked = selectedScreenshotIds.has(s.id) ? ' checked' : '';
      return '<div class="card" data-screenshot-id="'+esc(s.id)+'" onclick="window.location.href=\\'/'+esc(s.id)+'\\'">' +
        '<input type="checkbox" class="card-select screenshot-checkbox" data-idx="'+idx+'" value="'+esc(s.id)+'"'+checked+' onclick="handleScreenshotCheck(this, event)">' +
        '<div class="card-thumb">' +
          '<img src="/'+esc(s.id)+'?v='+encodeURIComponent(s.date)+'" alt="'+(s.title ? esc(s.title) : esc(s.id))+'" loading="lazy">' +
          '<span class="card-duration">'+formatSize(s.size)+'</span>' +
          '<div class="card-actions" onclick="event.stopPropagation()">' +
            '<button class="card-action" onclick="window.location.href=\\'/edit/'+esc(s.id)+'\\'" title="Edit">&#9998;</button>' +
            '<button class="card-action" onclick="copyUrl(\\''+esc(s.id)+'\\')" title="Copy link">&#128279;</button>' +
            '<button class="card-action danger" onclick="deleteScreenshot(\\''+esc(s.id)+'\\', event)" title="Delete">&#128465;</button>' +
          '</div>' +
        '</div>' +
        '<div class="card-info">' +
          '<div class="card-title">'+(s.title ? esc(s.title) : esc(s.id))+'</div>' +
          (s.summary ? '<div class="card-summary">'+esc(stripHtml(s.summary))+'</div>' : '') +
          '<div class="card-meta"><span>'+formatDate(s.date)+'</span><span>'+formatSize(s.size)+'</span></div>' +
        '</div>' +
      '</div>';
    }

    function loadMoreVideos(count) {
      const step = count || PAGE_SIZE;
      const grid = document.getElementById('videos-grid');
      const start = videosShown;
      const batch = allVideos.slice(start, start + step);
      batch.forEach((v, offset) => {
        grid.insertAdjacentHTML('beforeend', renderVideoCard(v, start + offset));
      });
      videosShown += batch.length;
      grid.querySelectorAll('video:not([data-hover-bound])').forEach(video => {
        video.setAttribute('data-hover-bound', '1');
        video.playbackRate = 1.3;
        video.parentElement.addEventListener('mouseenter', () => { video.playbackRate = 1.3; video.play().catch(() => {}); });
        video.parentElement.addEventListener('mouseleave', () => { video.pause(); video.currentTime = 0; });
      });
      document.getElementById('videos-load-more').style.display = videosShown < allVideos.length ? 'flex' : 'none';
    }

    function loadMoreScreenshots(count) {
      const step = count || PAGE_SIZE;
      const grid = document.getElementById('screenshots-grid');
      const start = screenshotsShown;
      const batch = allScreenshots.slice(start, start + step);
      batch.forEach((s, offset) => {
        grid.insertAdjacentHTML('beforeend', renderScreenshotCard(s, start + offset));
      });
      screenshotsShown += batch.length;
      document.getElementById('screenshots-load-more').style.display = screenshotsShown < allScreenshots.length ? 'flex' : 'none';
    }

    function renderTopics() {
      const grid = document.getElementById('topics-grid');
      if (allTopics.length === 0) {
        grid.innerHTML = '<div class="empty">No topics yet. Process some screencasts to generate topic classifications.</div>';
        return;
      }
      grid.innerHTML = allTopics.map(topic => {
        const recent = topic.items.slice(0, 3);
        return '<a class="topic-card" href="/hubs/' + esc(topic.slug) + '">' +
          '<div class="topic-label">' + esc(topic.label) + '</div>' +
          '<div class="topic-count">' + topic.count + '<small>item' + (topic.count !== 1 ? 's' : '') + '</small></div>' +
          '<ul class="topic-items-list">' +
            recent.map(item => '<li>' + esc(item.title) + '</li>').join('') +
          '</ul>' +
        '</a>';
      }).join('');
    }

    if (allVideos.length > 0) loadMoreVideos();
    else document.getElementById('videos-grid').innerHTML = '<div class="empty">No videos uploaded yet</div>';
    if (allScreenshots.length > 0) loadMoreScreenshots();
    else document.getElementById('screenshots-grid').innerHTML = '<div class="empty">No screenshots uploaded yet</div>';
    renderTopics();

    if (location.hash === '#screenshots') {
      const screenshotsTab = document.querySelector('.tab:nth-child(2)');
      if (screenshotsTab) switchTab('screenshots', screenshotsTab);
    } else if (location.hash === '#topics') {
      const topicsTab = document.querySelector('.tab:nth-child(3)');
      if (topicsTab) switchTab('topics', topicsTab);
    }

    function switchTab(tab, el) {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
      el.classList.add('active');
      document.getElementById(tab + '-section').classList.add('active');
      location.hash = tab === 'videos' ? '' : '#' + tab;
    }

    function copyUrl(id) {
      navigator.clipboard.writeText(window.location.origin + '/' + id).then(() => {
      });
    }

    async function deleteVideo(id, ext, e) {
      e.stopPropagation();
      if (!confirm('Delete this video? This cannot be undone.')) return;
      try {
        const res = await fetch('/api/admin/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, ext })
        });
        if (res.ok) {
          const target = allVideos.find(v => v.id === id);
          allVideos = allVideos.filter(v => v.id !== id);
          selectedVideoIds.delete(id);
          const card = e.target.closest('.card');
          if (card) card.remove();
          videosShown = document.querySelectorAll('#videos-grid .card').length;
          lastCheckedVideoIndex = -1;
          refreshStorageStats(target ? target.size : 0);
          updateVideoSelection();
        } else alert('Failed to delete');
      } catch (err) { alert('Error: ' + err.message); }
    }

    async function deleteScreenshot(id, e) {
      e.stopPropagation();
      if (!confirm('Delete this screenshot? This cannot be undone.')) return;
      try {
        const res = await fetch('/api/admin/delete-screenshots', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids: [id] })
        });
        if (res.ok) {
          const target = allScreenshots.find(s => s.id === id);
          allScreenshots = allScreenshots.filter(s => s.id !== id);
          selectedScreenshotIds.delete(id);
          const card = e.target.closest('.card');
          if (card) card.remove();
          screenshotsShown = document.querySelectorAll('#screenshots-grid .card').length;
          lastCheckedScreenshotIndex = -1;
          refreshStorageStats(target ? target.size : 0);
          updateSelection();
        } else alert('Failed to delete');
      } catch (err) { alert('Error: ' + err.message); }
    }

    function refreshStorageStats(freedBytes) {
      totalStorageBytes = Math.max(0, totalStorageBytes - (freedBytes || 0));
      const pct = ((totalStorageBytes / (10 * 1024 * 1024 * 1024)) * 100).toFixed(1);
      const sv = document.getElementById('stat-videos');
      const ss = document.getElementById('stat-screenshots');
      const st = document.getElementById('stat-storage');
      const sp = document.getElementById('stat-used-pct');
      const sb = document.getElementById('stat-used-bar');
      const tv = document.getElementById('tab-videos');
      const ts = document.getElementById('tab-screenshots');
      const sav = document.getElementById('select-all-videos-btn');
      const sas = document.getElementById('select-all-screenshots-btn');
      if (sv) sv.textContent = String(allVideos.length);
      if (ss) ss.textContent = String(allScreenshots.length);
      if (st) st.textContent = formatSize(totalStorageBytes);
      if (sp) sp.textContent = pct + '%';
      if (sb) sb.style.width = pct + '%';
      if (tv) tv.textContent = 'Screencasts (' + allVideos.length + ')';
      if (ts) ts.textContent = 'Screenshots (' + allScreenshots.length + ')';
      if (sav) sav.textContent = 'Select All (' + allVideos.length + ')';
      if (sas) sas.textContent = 'Select All (' + allScreenshots.length + ')';
    }

    function handleVideoCheck(cb, e) {
      e.stopPropagation();
      const idx = allVideos.findIndex(v => v.id === cb.value);
      if (e.shiftKey && lastCheckedVideoIndex >= 0 && idx >= 0) {
        const lo = Math.min(lastCheckedVideoIndex, idx);
        const hi = Math.max(lastCheckedVideoIndex, idx);
        for (let i = lo; i <= hi; i++) {
          const item = allVideos[i];
          if (!item) continue;
          if (cb.checked) selectedVideoIds.add(item.id);
          else selectedVideoIds.delete(item.id);
        }
        document.querySelectorAll('.video-checkbox').forEach(el => {
          el.checked = selectedVideoIds.has(el.value);
        });
      } else {
        if (cb.checked) selectedVideoIds.add(cb.value);
        else selectedVideoIds.delete(cb.value);
      }
      lastCheckedVideoIndex = idx;
      updateVideoSelection();
    }

    function updateVideoSelection() {
      let bytes = 0;
      for (const v of allVideos) {
        if (selectedVideoIds.has(v.id)) bytes += v.size;
      }
      const count = selectedVideoIds.size;
      const el = document.getElementById('video-selection-count');
      if (el) el.textContent = count > 0 ? count + ' selected (' + formatSize(bytes) + ')' : '0 selected';
      const btn = document.getElementById('delete-selected-videos-btn');
      if (btn) {
        btn.disabled = count === 0;
        btn.textContent = count > 0 ? 'Delete Selected (' + count + ')' : 'Delete Selected';
      }
    }

    function selectVideosInView() {
      document.querySelectorAll('.video-checkbox').forEach(cb => {
        cb.checked = true;
        selectedVideoIds.add(cb.value);
      });
      updateVideoSelection();
    }

    function selectAllVideos() {
      allVideos.forEach(v => selectedVideoIds.add(v.id));
      document.querySelectorAll('.video-checkbox').forEach(cb => { cb.checked = true; });
      updateVideoSelection();
    }

    function deselectAllVideos() {
      selectedVideoIds.clear();
      document.querySelectorAll('.video-checkbox').forEach(cb => { cb.checked = false; });
      updateVideoSelection();
    }

    async function deleteSelectedVideos() {
      const items = allVideos.filter(v => selectedVideoIds.has(v.id));
      if (items.length === 0) return;
      const bytesToFree = items.reduce((sum, v) => sum + v.size, 0);
      if (!confirm('Permanently delete ' + items.length + ' video(s) and free ' + formatSize(bytesToFree) + '? This cannot be undone.')) return;
      const btn = document.getElementById('delete-selected-videos-btn');
      btn.disabled = true;
      btn.textContent = 'Deleting...';
      openLogDrawer('Deleting ' + items.length + ' video(s)');
      const batchSize = 20;
      const deletedSet = new Set();
      let freedBytes = 0;
      for (let i = 0; i < items.length; i += batchSize) {
        const chunk = items.slice(i, i + batchSize);
        addLog('Deleting batch ' + (Math.floor(i / batchSize) + 1) + ' (' + chunk.length + ' videos)...', 'info');
        try {
          const res = await fetch('/api/admin/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: chunk.map(v => ({ id: v.id, ext: v.ext })) })
          });
          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            addLog('Batch failed: ' + (errData.error || res.status), 'error');
            continue;
          }
          chunk.forEach(v => {
            deletedSet.add(v.id);
            selectedVideoIds.delete(v.id);
            freedBytes += v.size;
            const card = document.querySelector('[data-video-id="' + v.id + '"]');
            if (card) card.remove();
          });
          addLog('Deleted ' + deletedSet.size + ' / ' + items.length + ' (' + formatSize(freedBytes) + ' freed)', 'success');
        } catch (err) {
          addLog('Batch error: ' + err.message, 'error');
        }
      }
      if (deletedSet.size > 0) {
        allVideos = allVideos.filter(v => !deletedSet.has(v.id));
        lastCheckedVideoIndex = -1;
        videosShown = document.querySelectorAll('#videos-grid .card').length;
        document.getElementById('videos-load-more').style.display = videosShown < allVideos.length ? 'flex' : 'none';
        if (allVideos.length === 0) document.getElementById('videos-grid').innerHTML = '<div class="empty">No videos uploaded yet</div>';
        else if (videosShown === 0) loadMoreVideos(12);
        refreshStorageStats(freedBytes);
      }
      finishLog();
      updateVideoSelection();
    }

    function handleScreenshotCheck(cb, e) {
      e.stopPropagation();
      const idx = allScreenshots.findIndex(s => s.id === cb.value);
      if (e.shiftKey && lastCheckedScreenshotIndex >= 0 && idx >= 0) {
        const lo = Math.min(lastCheckedScreenshotIndex, idx);
        const hi = Math.max(lastCheckedScreenshotIndex, idx);
        for (let i = lo; i <= hi; i++) {
          const item = allScreenshots[i];
          if (!item) continue;
          if (cb.checked) selectedScreenshotIds.add(item.id);
          else selectedScreenshotIds.delete(item.id);
        }
        document.querySelectorAll('.screenshot-checkbox').forEach(el => {
          el.checked = selectedScreenshotIds.has(el.value);
        });
      } else {
        if (cb.checked) selectedScreenshotIds.add(cb.value);
        else selectedScreenshotIds.delete(cb.value);
      }
      lastCheckedScreenshotIndex = idx;
      updateSelection();
    }

    function updateSelection() {
      let bytes = 0;
      for (const s of allScreenshots) {
        if (selectedScreenshotIds.has(s.id)) bytes += s.size;
      }
      const count = selectedScreenshotIds.size;
      document.getElementById('selection-count').textContent = count > 0 ? count + ' selected (' + formatSize(bytes) + ')' : '0 selected';
      const btn = document.getElementById('delete-selected-btn');
      if (btn) {
        btn.disabled = count === 0;
        btn.textContent = count > 0 ? 'Delete Selected (' + count + ')' : 'Delete Selected';
      }
    }

    function selectScreenshotsInView() {
      document.querySelectorAll('.screenshot-checkbox').forEach(cb => {
        cb.checked = true;
        selectedScreenshotIds.add(cb.value);
      });
      updateSelection();
    }

    function selectAllScreenshots() {
      allScreenshots.forEach(s => selectedScreenshotIds.add(s.id));
      document.querySelectorAll('.screenshot-checkbox').forEach(cb => { cb.checked = true; });
      updateSelection();
    }

    function deselectAllScreenshots() {
      selectedScreenshotIds.clear();
      document.querySelectorAll('.screenshot-checkbox').forEach(cb => { cb.checked = false; });
      updateSelection();
    }

    async function deleteSelectedScreenshots() {
      const items = allScreenshots.filter(s => selectedScreenshotIds.has(s.id));
      if (items.length === 0) return;
      const bytesToFree = items.reduce((sum, s) => sum + s.size, 0);
      if (!confirm('Permanently delete ' + items.length + ' screenshot(s) and free ' + formatSize(bytesToFree) + '? This cannot be undone.')) return;
      const btn = document.getElementById('delete-selected-btn');
      btn.disabled = true;
      btn.textContent = 'Deleting...';
      openLogDrawer('Deleting ' + items.length + ' screenshot(s)');
      const batchSize = 100;
      const deletedSet = new Set();
      let freedBytes = 0;
      for (let i = 0; i < items.length; i += batchSize) {
        const chunk = items.slice(i, i + batchSize);
        addLog('Deleting batch ' + (Math.floor(i / batchSize) + 1) + ' (' + chunk.length + ' screenshots)...', 'info');
        try {
          const res = await fetch('/api/admin/delete-screenshots', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: chunk.map(s => s.id) })
          });
          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            addLog('Batch failed: ' + (errData.error || res.status), 'error');
            continue;
          }
          chunk.forEach(s => {
            deletedSet.add(s.id);
            selectedScreenshotIds.delete(s.id);
            freedBytes += s.size;
            const card = document.querySelector('[data-screenshot-id="' + s.id + '"]');
            if (card) card.remove();
          });
          addLog('Deleted ' + deletedSet.size + ' / ' + items.length + ' (' + formatSize(freedBytes) + ' freed)', 'success');
        } catch (err) {
          addLog('Batch error: ' + err.message, 'error');
        }
      }
      if (deletedSet.size > 0) {
        allScreenshots = allScreenshots.filter(s => !deletedSet.has(s.id));
        lastCheckedScreenshotIndex = -1;
        screenshotsShown = document.querySelectorAll('#screenshots-grid .card').length;
        document.getElementById('screenshots-load-more').style.display = screenshotsShown < allScreenshots.length ? 'flex' : 'none';
        if (allScreenshots.length === 0) document.getElementById('screenshots-grid').innerHTML = '<div class="empty">No screenshots uploaded yet</div>';
        else if (screenshotsShown === 0) loadMoreScreenshots(12);
        refreshStorageStats(freedBytes);
      }
      finishLog();
      updateSelection();
    }

    function openLogDrawer(title) {
      document.getElementById('log-body').innerHTML = '';
      document.getElementById('log-title').textContent = title || 'Processing...';
      document.getElementById('log-dot').className = 'dot';
      document.getElementById('log-drawer').classList.add('open');
    }
    function addLog(msg, type) {
      const body = document.getElementById('log-body');
      const entry = document.createElement('div');
      entry.className = 'log-entry' + (type ? ' ' + type : '');
      entry.textContent = msg;
      body.appendChild(entry);
      body.scrollTop = body.scrollHeight;
    }
    function finishLog() {
      document.getElementById('log-dot').classList.add('done');
      document.getElementById('log-title').textContent = 'Complete';
    }
    function closeLogDrawer() {
      document.getElementById('log-drawer').classList.remove('open');
    }

    async function processVideo(id, hasJson, e) {
      e.stopPropagation();
      const btn = e.target;
      btn.style.opacity = '0.5';

      openLogDrawer('Processing ' + id);
      addLog('Starting AI processing for ' + id + '...', 'info');

      try {
        const res = await fetch('/api/admin/process', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, force: hasJson })
        });
        const data = await res.json();
        if (res.ok && data.success) {
          addLog('Done: ' + id, 'success');
          if (data.updates) {
            if (data.updates.transcript) addLog('  Transcript generated', 'success');
            if (data.updates.title) addLog('  Title: ' + data.updates.title, 'success');
            if (data.updates.summary) addLog('  Summary generated', 'success');
            if (data.updates.topics) addLog('  Topics: ' + data.updates.topics.map(t => t.label).join(', '), 'success');
          }
          finishLog();
          const card = btn.closest('.card');
          if (card) {
            const badge = card.querySelector('.card-ai');
            if (badge) { badge.className = 'card-ai yes'; badge.textContent = 'AI'; }
            const titleEl = card.querySelector('.card-title');
            if (titleEl && data.updates.title) titleEl.textContent = data.updates.title;
          }
        } else {
          addLog('Failed: ' + (data.error || 'Unknown error'), 'error');
          finishLog();
        }
      } catch (err) {
        addLog('Error: ' + err.message, 'error');
        finishLog();
      }
      btn.style.opacity = '';
    }

    async function rebuildTopicsIndex() {
      const btn = document.getElementById('rebuild-topics-btn');
      btn.disabled = true;
      btn.textContent = 'Rebuilding...';

      openLogDrawer('Rebuilding Topics Index');
      addLog('Scanning all metadata files...', 'info');

      try {
        const res = await fetch('/api/admin/rebuild-topics', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' }
        });
        const data = await res.json();
        if (res.ok && data.success) {
          addLog('Processed ' + data.processed + ' metadata files', 'success');
          addLog(data.withTopics + ' items had topics', 'success');
          addLog('Index rebuilt with ' + data.topicCount + ' topics', 'success');
          finishLog();
          setTimeout(() => location.reload(), 1500);
        } else {
          addLog('Failed: ' + (data.error || 'Unknown error'), 'error');
          finishLog();
        }
      } catch (err) {
        addLog('Error: ' + err.message, 'error');
        finishLog();
      }
      btn.disabled = false;
      btn.textContent = 'Rebuild Topics Index';
    }

    async function classifyAllUnclassified() {
      const btn = document.getElementById('classify-all-btn');
      btn.disabled = true;
      btn.textContent = 'Classifying...';

      const classifiedSet = new Set(classifiedIds);
      const unclassifiedVideos = allVideos.filter(v => v.hasJson && !classifiedSet.has(v.id));
      const unclassifiedScreenshots = allScreenshots.filter(s => {
        const baseId = s.id.replace(/\\.png$/, '');
        return s.title && !classifiedSet.has(baseId);
      });

      const allUnclassified = [
        ...unclassifiedVideos.map(v => ({ id: v.id, type: 'video' })),
        ...unclassifiedScreenshots.map(s => ({ id: s.id.replace(/\\.png$/, ''), type: 'screenshot' }))
      ];

      if (allUnclassified.length === 0) {
        btn.textContent = 'All classified!';
        setTimeout(() => { btn.textContent = 'Classify All'; btn.disabled = false; }, 2000);
        return;
      }

      openLogDrawer('Classifying ' + allUnclassified.length + ' items');
      addLog('Found ' + allUnclassified.length + ' unclassified items', 'info');

      let processed = 0, failed = 0;
      for (const item of allUnclassified) {
        btn.textContent = (processed + failed + 1) + ' / ' + allUnclassified.length;
        addLog('Classifying ' + item.id + ' (' + item.type + ')...', 'info');
        try {
          const res = await fetch('/api/admin/process', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: item.id, classifyOnly: true })
          });
          const data = await res.json();
          if (res.ok && data.success) {
            processed++;
            if (data.updates && data.updates.topics) {
              addLog('  Topics: ' + data.updates.topics.map(t => t.label).join(', '), 'success');
            } else {
              addLog('  No topics assigned (insufficient content)', 'info');
            }
          } else {
            failed++;
            addLog('  Failed: ' + (data.error || 'Unknown error'), 'error');
          }
        } catch (err) {
          failed++;
          addLog('  Error: ' + err.message, 'error');
        }
      }

      addLog('Completed: ' + processed + ' succeeded, ' + failed + ' failed', processed > 0 ? 'success' : 'error');
      finishLog();
      btn.textContent = processed + '/' + allUnclassified.length + ' done';
      setTimeout(() => location.reload(), 2000);
    }

    async function processUnprocessedScreenshots() {
      const btn = document.getElementById('process-screenshots-btn');
      btn.disabled = true;
      btn.textContent = 'Processing...';

      const unprocessed = allScreenshots.filter(s => !s.hasJson);

      if (unprocessed.length === 0) {
        btn.textContent = 'All processed!';
        setTimeout(() => { btn.textContent = 'Process Unprocessed'; btn.disabled = false; }, 2000);
        return;
      }

      openLogDrawer('Processing ' + unprocessed.length + ' screenshots');
      addLog('Found ' + unprocessed.length + ' unprocessed screenshots', 'info');

      let processed = 0, failed = 0;
      for (const s of unprocessed) {
        const baseId = s.id.replace(/\\.png$/, '');
        btn.textContent = (processed + failed + 1) + ' / ' + unprocessed.length;
        addLog('Processing ' + baseId + '...', 'info');
        try {
          const res = await fetch('/api/admin/process', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: baseId })
          });
          const data = await res.json();
          if (res.ok && data.success) {
            processed++;
            if (data.updates && data.updates.title) {
              addLog('  Title: ' + data.updates.title, 'success');
            } else {
              addLog('  Done', 'success');
            }
          } else {
            failed++;
            addLog('  Failed: ' + (data.error || 'Unknown error'), 'error');
          }
        } catch (err) {
          failed++;
          addLog('  Error: ' + err.message, 'error');
        }
      }

      addLog('Completed: ' + processed + ' succeeded, ' + failed + ' failed', processed > 0 ? 'success' : 'error');
      finishLog();
      btn.textContent = processed + '/' + unprocessed.length + ' done';
      setTimeout(() => location.reload(), 2000);
    }

    function generateId() {
      const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
      const arr = crypto.getRandomValues(new Uint8Array(5));
      return Array.from(arr, b => chars[b % chars.length]).join('');
    }

    async function handleFiles(fileList) {
      if (!fileList || fileList.length === 0) return;
      const files = Array.from(fileList);
      document.getElementById('file-input').value = '';

      openLogDrawer('Uploading ' + files.length + ' file' + (files.length > 1 ? 's' : ''));
      let succeeded = 0, failed = 0;

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const ext = file.name.split('.').pop().toLowerCase();
        const isScreenshot = ['png', 'jpg', 'jpeg'].includes(ext);
        const isVideo = ['webm', 'mp4'].includes(ext);

        if (!isScreenshot && !isVideo) {
          addLog('Skipped ' + file.name + ' (unsupported type)', 'error');
          failed++;
          continue;
        }

        const id = generateId();
        const endpoint = isVideo ? '/api/admin/upload' : '/api/admin/upload-screenshot';
        const fieldName = isVideo ? 'video' : 'screenshot';

        addLog('[' + (i + 1) + '/' + files.length + '] ' + file.name + ' (' + formatSize(file.size) + ') → ' + id, 'info');

        try {
          await uploadFile(file, id, endpoint, fieldName);
          addLog('  Uploaded ' + id + ' successfully', 'success');
          succeeded++;

          if (isScreenshot) {
            addLog('  Processing ' + id + '...', 'info');
            try {
              const res = await fetch('/api/admin/process', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id })
              });
              const data = await res.json();
              if (res.ok && data.success && data.updates && data.updates.title) {
                addLog('  AI: ' + data.updates.title, 'success');
              } else {
                addLog('  AI processing queued', 'info');
              }
            } catch (e) {
              addLog('  AI processing failed: ' + e.message, 'error');
            }
          }
        } catch (err) {
          addLog('  Upload failed: ' + err.message, 'error');
          failed++;
        }
      }

      addLog(succeeded + ' uploaded, ' + failed + ' failed', succeeded > 0 ? 'success' : 'error');
      finishLog();
      if (succeeded > 0) {
        addLog('Reloading page...', 'info');
        setTimeout(() => location.reload(), 2000);
      }
    }

    function uploadFile(file, id, endpoint, fieldName) {
      return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        const formData = new FormData();
        formData.append(fieldName, file);
        formData.append('id', id);

        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable) {
            const pct = Math.round((e.loaded / e.total) * 100);
            const logBody = document.getElementById('log-body');
            const last = logBody.lastElementChild;
            if (last && last.dataset.progress) {
              last.textContent = '  Progress: ' + pct + '% (' + formatSize(e.loaded) + ' / ' + formatSize(e.total) + ')';
            } else {
              const entry = document.createElement('div');
              entry.className = 'log-entry info';
              entry.dataset.progress = '1';
              entry.textContent = '  Progress: ' + pct + '%';
              logBody.appendChild(entry);
            }
            logBody.scrollTop = logBody.scrollHeight;
          }
        };

        xhr.onload = () => {
          const logBody = document.getElementById('log-body');
          const progEntry = logBody.querySelector('[data-progress]');
          if (progEntry) progEntry.remove();

          if (xhr.status >= 200 && xhr.status < 300) {
            resolve();
          } else {
            reject(new Error('HTTP ' + xhr.status));
          }
        };

        xhr.onerror = () => reject(new Error('Network error'));
        xhr.open('POST', endpoint);
        xhr.send(formData);
      });
    }

    let dragCounter = 0;
    document.addEventListener('dragenter', (e) => {
      e.preventDefault();
      dragCounter++;
      document.getElementById('drop-overlay').classList.add('active');
    });
    document.addEventListener('dragover', (e) => {
      e.preventDefault();
    });
    document.addEventListener('dragleave', (e) => {
      e.preventDefault();
      dragCounter--;
      if (dragCounter <= 0) {
        dragCounter = 0;
        document.getElementById('drop-overlay').classList.remove('active');
      }
    });
    document.addEventListener('drop', (e) => {
      e.preventDefault();
      dragCounter = 0;
      document.getElementById('drop-overlay').classList.remove('active');
      if (e.dataTransfer.files.length > 0) {
        handleFiles(e.dataTransfer.files);
      }
    });

    (function(){var h=document.documentElement;function g(){var s=localStorage.getItem('sc2-theme');return(s==='light'||s==='dark'||s==='black')?s:'dark'}function a(t){h.classList.remove('light','black');if(t==='light'){h.classList.add('light');h.style.colorScheme='light'}else{if(t==='black')h.classList.add('black');h.style.colorScheme='dark'}document.querySelectorAll('.theme-opt').forEach(function(o){o.classList.toggle('active',o.dataset.theme===t)})}window.setTheme=function(t){localStorage.setItem('sc2-theme',t);a(t);var d=document.getElementById('theme-dd');if(d)d.classList.remove('open')};document.addEventListener('click',function(e){if(!e.target.closest('.theme-menu')){var d=document.getElementById('theme-dd');if(d)d.classList.remove('open')}});a(g())})();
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
