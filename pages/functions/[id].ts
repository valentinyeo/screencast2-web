interface Env {
  VIDEOS: R2Bucket;
  OPENROUTER_KEY?: string;
  UPLOAD_SECRET?: string;
}

function isAdmin(request: Request): boolean {
  try {
    const cookie = request.headers.get('cookie') || '';
    const match = cookie.match(/CF_Authorization=([^;]+)/);
    if (!match) return false;
    const payload = JSON.parse(atob(match[1].split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (!payload.email) return false;
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return false;
    return true;
  } catch { return false; }
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const id = context.params.id as string;
  const admin = isAdmin(context.request);

  // Check if requesting a screenshot (direct PNG file)
  if (id.endsWith('.png')) {
    const screenshotKey = id;
    const url = new URL(context.request.url);

    // Content negotiation:
    // - Browser navigation (Sec-Fetch-Dest: document) → lightweight HTML viewer
    // - Everything else (curl, <img> tags, AI tools, bots) → raw PNG
    // - ?edit → annotation editor
    // - ?raw → force raw PNG (bypass content negotiation)
    const fetchDest = context.request.headers.get('sec-fetch-dest');
    const ua = (context.request.headers.get('user-agent') || '').toLowerCase();
    const isBot = /bot|crawl|spider|claude|anthropic|openai|gpt|chatgpt|perplexity|cohere|ai2|wget|curl|httpie|python|node|go-http|java\/|ruby|perl|php/i.test(ua);
    const isBrowserNav = fetchDest === 'document' && !isBot;

    if (!url.searchParams.has('edit') && !isBrowserNav || url.searchParams.has('raw')) {
      const screenshot = await context.env.VIDEOS.get(screenshotKey);
      if (!screenshot) {
        return new Response('Screenshot not found', { status: 404 });
      }
      return new Response(screenshot.body, {
        headers: {
          'Content-Type': 'image/png',
          'Cache-Control': 'public, max-age=604800, s-maxage=2592000, stale-while-revalidate=86400'
        }
      });
    }

    // Browser navigation → serve lightweight HTML viewer (instant paint, image loads progressively)
    if (isBrowserNav && !url.searchParams.has('edit')) {
      const head = await context.env.VIDEOS.head(screenshotKey);
      if (!head) {
        return new Response('Screenshot not found', { status: 404 });
      }
      const fileSize = head.size < 1024 * 1024
        ? `${(head.size / 1024).toFixed(0)} KB`
        : `${(head.size / (1024 * 1024)).toFixed(1)} MB`;

      const viewerHtml = `<!DOCTYPE html>
<html lang="en" style="color-scheme:dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<meta name="theme-color" content="#111">
<title>${id} - Screencast2</title>
<style>
:root{--bg:#2a2a2a;--bg2:#222222;--bg3:#333333;--fg:#fff;--fg2:#888;--bd:#444444;--bdh:#666666}
:root.light{--bg:#fff;--bg2:#fafafa;--bg3:#f5f5f5;--fg:#000;--fg2:#666;--bd:#eaeaea;--bdh:#ccc}
:root.black{--bg:#000;--bg2:#000;--bg3:#111;--fg:#fff;--fg2:#888;--bd:#222;--bdh:#444}
*{box-sizing:border-box;margin:0;padding:0}
html,body{height:100%;overflow:hidden;background:var(--bg)}
body{display:flex;align-items:center;justify-content:center;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif}
img{max-width:100vw;max-height:100vh;display:block;opacity:0;transition:opacity .3s}
img.loaded{opacity:1}
.spinner{position:absolute;width:24px;height:24px;border:2px solid var(--bd);border-top-color:var(--fg2);border-radius:50%;animation:spin .8s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.meta{position:fixed;bottom:12px;right:16px;font-size:11px;color:var(--fg2);pointer-events:none}
${admin ? `.admin-bar{position:fixed;top:0;left:0;right:0;display:flex;align-items:center;justify-content:space-between;padding:8px 16px;z-index:10}
.admin-bar a{font-size:13px;color:var(--fg2);text-decoration:none}.admin-bar a:hover{color:var(--fg)}
.admin-bar .actions{display:flex;gap:8px;align-items:center}
.admin-bar button{padding:4px 12px;font-size:12px;background:transparent;border:1px solid var(--bd);color:var(--fg2);border-radius:6px;cursor:pointer}
.admin-bar button:hover{color:var(--fg);border-color:var(--bdh)}
.admin-bar .del:hover{color:#f44;border-color:#f44}
.theme-menu{position:relative;display:inline-flex}.theme-btn{padding:4px 10px;font-size:13px;background:transparent;border:1px solid var(--bd);color:var(--fg2);border-radius:6px;cursor:pointer;line-height:1}.theme-btn:hover{color:var(--fg);border-color:var(--bdh)}
.theme-dd{display:none;position:absolute;top:calc(100% + 4px);right:0;background:var(--bg2);border:1px solid var(--bd);border-radius:8px;padding:4px;z-index:200;min-width:140px;box-shadow:0 4px 12px rgba(0,0,0,.4)}.theme-dd.open{display:block}
.theme-opt{display:flex;align-items:center;gap:8px;width:100%;padding:7px 10px;font-size:13px;background:none;border:none;color:var(--fg2);border-radius:4px;cursor:pointer;font-family:inherit;white-space:nowrap}.theme-opt:hover{background:var(--bg3);color:var(--fg)}.theme-opt.active{color:#0070f3}
.theme-dot{width:14px;height:14px;border-radius:50%;border:1px solid rgba(128,128,128,.3);flex-shrink:0}` : ''}
</style>
<script>!function(){var h=document.documentElement,s=localStorage.getItem('sc2-theme');if(s==='light'){h.classList.add('light');h.style.colorScheme='light'}else if(s==='black'){h.classList.add('black')}}()</script>
</head>
<body>
${admin ? `<div class="admin-bar"><a href="/admin#screenshots">\u2190 Admin</a><div class="actions"><div class="theme-menu"><button class="theme-btn" onclick="document.getElementById('theme-dd').classList.toggle('open');event.stopPropagation()" title="Theme">&#9681;</button><div class="theme-dd" id="theme-dd"><button class="theme-opt" data-theme="light" onclick="setTheme('light')"><span class="theme-dot" style="background:#fff"></span>Day</button><button class="theme-opt" data-theme="dark" onclick="setTheme('dark')"><span class="theme-dot" style="background:#2a2a2a"></span>Dark</button><button class="theme-opt" data-theme="black" onclick="setTheme('black')"><span class="theme-dot" style="background:#000"></span>Black</button></div></div><a href="/${id}?edit"><button>Edit</button></a><button class="del" onclick="if(confirm('Delete?'))fetch('/api/admin/delete-screenshots',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids:['${id}']})}).then(r=>r.ok?location.href='/admin':alert('Failed'))">Delete</button></div></div>
<script>(function(){var h=document.documentElement;function g(){var s=localStorage.getItem('sc2-theme');return(s==='light'||s==='dark'||s==='black')?s:'dark'}function a(t){h.classList.remove('light','black');if(t==='light'){h.classList.add('light');h.style.colorScheme='light'}else{if(t==='black')h.classList.add('black');h.style.colorScheme='dark'}document.querySelectorAll('.theme-opt').forEach(function(o){o.classList.toggle('active',o.dataset.theme===t)})}window.setTheme=function(t){localStorage.setItem('sc2-theme',t);a(t);var d=document.getElementById('theme-dd');if(d)d.classList.remove('open')};document.addEventListener('click',function(e){if(!e.target.closest('.theme-menu')){var d=document.getElementById('theme-dd');if(d)d.classList.remove('open')}});a(g())})()</script>` : ''}
<div class="spinner" id="sp"></div>
<img src="/${id}?raw${admin ? '&v=' + Date.now() : ''}" alt="Screenshot" fetchpriority="high" decoding="async" onload="this.classList.add('loaded');document.getElementById('sp').remove()">
<div class="meta">${fileSize}</div>
</body>
</html>`;

      return new Response(viewerHtml, {
        headers: {
          'Content-Type': 'text/html;charset=utf-8',
          'Cache-Control': admin ? 'private, no-store' : 'public, s-maxage=86400, stale-while-revalidate=604800'
        }
      });
    }

    // ?edit → Serve HTML editor page
    const head = await context.env.VIDEOS.head(screenshotKey);
    if (!head) {
      return new Response('Screenshot not found', { status: 404 });
    }

    // Serve HTML page with annotation widget
    const screenshotHtml = `<!DOCTYPE html>
<html lang="en" style="color-scheme: dark;">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <meta name="theme-color" content="#000">
  <title>${id} - Screencast2</title>
  <style>
    @font-face {
      font-family: 'Geist';
      src: url('https://cdn.vercel.com/fonts/geist/GeistVF.woff2') format('woff2');
      font-weight: 100 900;
      font-display: swap;
    }
    :root { --bg:#2a2a2a;--bg2:#222222;--bg3:#333333;--fg:#fff;--fg2:#888;--bd:#444444;--bdh:#666666 }
    :root.light { --bg:#fff;--bg2:#fafafa;--bg3:#f5f5f5;--fg:#000;--fg2:#666;--bd:#eaeaea;--bdh:#ccc }
    :root.black { --bg:#000;--bg2:#000;--bg3:#111;--fg:#fff;--fg2:#888;--bd:#222;--bdh:#444 }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { height: 100%; overflow: hidden; }
    body {
      font-family: 'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: var(--bg2);
      color: var(--fg);
      display: flex;
      align-items: center;
      justify-content: center;
    }

    /* Image container */
    .img-wrap {
      position: relative;
      max-width: 100vw;
      max-height: 100vh;
      line-height: 0;
    }
    .img-wrap img {
      max-width: 100vw;
      max-height: 100vh;
      display: block;
      user-select: none;
      -webkit-user-drag: none;
    }

    /* Drawing canvas overlays the image exactly */
    #drawCanvas {
      position: absolute;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      cursor: crosshair;
      pointer-events: none;
    }
    #drawCanvas.active {
      pointer-events: auto;
    }

    /* Floating pen widget */
    .widget {
      position: fixed;
      bottom: 20px;
      right: 20px;
      z-index: 100;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 8px;
    }

    /* Expanded toolbar */
    .widget-toolbar {
      display: none;
      flex-direction: column;
      gap: 6px;
      padding: 10px;
      background: rgba(10, 10, 10, 0.95);
      border: 1px solid #333;
      border-radius: 10px;
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
    }
    .widget-toolbar.open { display: flex; }

    .widget-row {
      display: flex;
      align-items: center;
      gap: 4px;
    }

    .w-btn {
      padding: 6px 10px;
      font-size: 12px;
      font-family: inherit;
      background: transparent;
      border: 1px solid transparent;
      color: #888;
      border-radius: 6px;
      cursor: pointer;
      transition: color 0.15s, border-color 0.15s, background 0.15s;
      white-space: nowrap;
    }
    .w-btn:hover { color: #fff; background: rgba(255,255,255,0.06); }
    .w-btn.active { color: #fff; border-color: #0070f3; background: rgba(0,112,243,0.12); }

    .w-swatch {
      width: 20px;
      height: 20px;
      border-radius: 50%;
      border: 2px solid transparent;
      cursor: pointer;
      transition: border-color 0.15s, transform 0.1s;
    }
    .w-swatch:hover { transform: scale(1.15); }
    .w-swatch.active { border-color: #fff; }

    .w-save {
      padding: 6px 14px;
      font-size: 12px;
      font-family: inherit;
      background: #0070f3;
      border: none;
      color: #fff;
      border-radius: 6px;
      cursor: pointer;
      transition: background 0.15s;
      width: 100%;
    }
    .w-save:hover { background: #005cd1; }
    .w-save:disabled { opacity: 0.4; cursor: not-allowed; }

    .w-secondary {
      padding: 6px 14px;
      font-size: 12px;
      font-family: inherit;
      background: transparent;
      border: 1px solid #333;
      color: #888;
      border-radius: 6px;
      cursor: pointer;
      transition: color 0.15s, background 0.15s;
      width: 100%;
    }
    .w-secondary:hover { color: #fff; background: rgba(255,255,255,0.06); }

    /* Pen toggle button */
    .pen-toggle {
      width: 44px;
      height: 44px;
      border-radius: 50%;
      background: rgba(10, 10, 10, 0.9);
      border: 1px solid #333;
      color: #888;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: color 0.15s, border-color 0.15s, background 0.15s;
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
    }
    .pen-toggle:hover { color: #fff; border-color: #555; }
    .pen-toggle.has-edits { color: #0070f3; border-color: #0070f3; }
    .pen-toggle svg { width: 20px; height: 20px; }

    .widget-circle {
      width: 44px;
      height: 44px;
      border-radius: 50%;
      background: rgba(10, 10, 10, 0.9);
      border: 1px solid #333;
      color: #888;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: color 0.15s, border-color 0.15s, background 0.15s;
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
    }
    .widget-circle:hover { color: #fff; border-color: #555; }
    .widget-circle svg { width: 20px; height: 20px; }
    .widget-circle.copied { color: #22c55e; border-color: #22c55e; }

    /* Color picker tooltip */
    .pick-tooltip {
      position: fixed;
      pointer-events: none;
      z-index: 300;
      display: none;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      font-family: 'Geist', monospace;
    }
    .pick-tooltip.show { display: flex; }
    .pick-loupe {
      width: 80px;
      height: 80px;
      border-radius: 50%;
      border: 2px solid #fff;
      box-shadow: 0 2px 12px rgba(0,0,0,0.6);
      image-rendering: pixelated;
      overflow: hidden;
    }
    .pick-loupe canvas {
      width: 80px;
      height: 80px;
      display: block;
    }
    .pick-label {
      padding: 3px 8px;
      background: rgba(10,10,10,0.92);
      border: 1px solid #333;
      border-radius: 4px;
      font-size: 12px;
      color: #fff;
      white-space: nowrap;
      backdrop-filter: blur(6px);
    }
    .pick-label .swatch {
      display: inline-block;
      width: 10px;
      height: 10px;
      border-radius: 2px;
      border: 1px solid rgba(255,255,255,0.3);
      vertical-align: middle;
      margin-right: 4px;
    }

    /* Measure tooltip */
    .measure-tooltip {
      position: fixed;
      pointer-events: none;
      z-index: 300;
      display: none;
      padding: 4px 10px;
      background: rgba(10,10,10,0.92);
      border: 1px solid #333;
      border-radius: 4px;
      font-size: 12px;
      font-family: 'Geist', monospace;
      color: #fff;
      white-space: nowrap;
      backdrop-filter: blur(6px);
    }
    .measure-tooltip.show { display: block; }

    /* Saving overlay */
    .saving-overlay {
      position: fixed;
      inset: 0;
      background: rgba(0,0,0,0.6);
      display: none;
      align-items: center;
      justify-content: center;
      z-index: 200;
    }
    .saving-overlay.show { display: flex; }
    .saving-box {
      padding: 20px 36px;
      background: var(--bg2);
      border: 1px solid var(--bd);
      border-radius: 8px;
      font-size: 14px;
      color: var(--fg);
      font-family: 'Geist', sans-serif;
    }
    .admin-back-link {
      position: fixed;
      top: 16px;
      left: 20px;
      z-index: 100;
      font-size: 13px;
      color: var(--fg2);
      text-decoration: none;
      padding: 8px 0;
      font-family: inherit;
      transition: color 0.15s;
    }
    .admin-back-link:hover { color: var(--fg); }
    .admin-delete-btn {
      position: fixed;
      top: 16px;
      right: 20px;
      z-index: 100;
      padding: 6px 14px;
      font-size: 12px;
      font-family: inherit;
      background: transparent;
      border: 1px solid var(--bd);
      color: var(--fg2);
      border-radius: 6px;
      cursor: pointer;
      transition: color 0.15s, background 0.15s, border-color 0.15s;
    }
    .admin-delete-btn:hover { color: #ff4444; border-color: #ff4444; background: rgba(255,68,68,0.08); }
    .theme-menu{position:fixed;top:12px;left:90px;z-index:100;display:inline-flex}
    .theme-btn{padding:4px 10px;font-size:13px;background:transparent;border:1px solid var(--bd);color:var(--fg2);border-radius:6px;cursor:pointer;line-height:1}.theme-btn:hover{color:var(--fg);border-color:var(--bdh)}
    .theme-dd{display:none;position:absolute;top:calc(100% + 4px);left:0;background:var(--bg2);border:1px solid var(--bd);border-radius:8px;padding:4px;z-index:200;min-width:140px;box-shadow:0 4px 12px rgba(0,0,0,.4)}.theme-dd.open{display:block}
    .theme-opt{display:flex;align-items:center;gap:8px;width:100%;padding:7px 10px;font-size:13px;background:none;border:none;color:var(--fg2);border-radius:4px;cursor:pointer;font-family:inherit;white-space:nowrap}.theme-opt:hover{background:var(--bg3);color:var(--fg)}.theme-opt.active{color:#0070f3}
    .theme-dot{width:14px;height:14px;border-radius:50%;border:1px solid rgba(128,128,128,.3);flex-shrink:0}
  </style>
  <script>!function(){var h=document.documentElement,s=localStorage.getItem('sc2-theme');if(s==='light'){h.classList.add('light');h.style.colorScheme='light'}else if(s==='black'){h.classList.add('black')}}()</script>
</head>
<body>
  ${admin ? '<a href="/admin#screenshots" class="admin-back-link">\u2190 Admin</a><div class="theme-menu"><button class="theme-btn" onclick="document.getElementById(\'theme-dd\').classList.toggle(\'open\');event.stopPropagation()" title="Theme">&#9681;</button><div class="theme-dd" id="theme-dd"><button class="theme-opt" data-theme="light" onclick="setTheme(\'light\')"><span class="theme-dot" style="background:#fff"></span>Day</button><button class="theme-opt" data-theme="dark" onclick="setTheme(\'dark\')"><span class="theme-dot" style="background:#2a2a2a"></span>Dark</button><button class="theme-opt" data-theme="black" onclick="setTheme(\'black\')"><span class="theme-dot" style="background:#000"></span>Black</button></div></div>' : ''}
  <div class="img-wrap" id="imgWrap">
    <img id="screenshot" src="/${id}?raw&t=${Date.now()}" crossorigin="anonymous" alt="Screenshot" />
    <canvas id="drawCanvas"></canvas>
  </div>

  <div class="widget">
    <div class="widget-toolbar" id="toolbar">
      <!-- Tools -->
      <div class="widget-row">
        <button class="w-btn active" data-tool="arrow">Arrow</button>
        <button class="w-btn" data-tool="rect">Rect</button>
        <button class="w-btn" data-tool="pen">Pen</button>
        <button class="w-btn" data-tool="crop">Crop</button>
        <button class="w-btn" data-tool="pick">Pick</button>
        <button class="w-btn" data-tool="measure">Measure</button>
      </div>
      <!-- Colors -->
      <div class="widget-row">
        <div class="w-swatch active" data-color="#ff3333" style="background:#ff3333;" title="Red"></div>
        <div class="w-swatch" data-color="#ffcc00" style="background:#ffcc00;" title="Yellow"></div>
        <div class="w-swatch" data-color="#22c55e" style="background:#22c55e;" title="Green"></div>
        <div class="w-swatch" data-color="#3b82f6" style="background:#3b82f6;" title="Blue"></div>
        <div class="w-swatch" data-color="#ffffff" style="background:#ffffff;" title="White"></div>
      </div>
      <!-- Widths -->
      <div class="widget-row">
        <button class="w-btn" data-width="2">Thin</button>
        <button class="w-btn active" data-width="4">Med</button>
        <button class="w-btn" data-width="8">Thick</button>
      </div>
      <!-- Actions -->
      <div class="widget-row" style="gap: 6px;">
        <button class="w-secondary" id="undoBtn" style="flex:1;">Undo</button>
        <button class="w-secondary" id="clearBtn" style="flex:1;">Clear</button>
      </div>
      <button class="w-save" id="applyCropBtn" style="display:none; background:#22c55e;">Apply Crop</button>
      <button class="w-save" id="saveBtn" title="Save + copy link (Ctrl+S) | Save + copy image (Ctrl+Shift+S)">Save</button>
      <button class="w-secondary" id="deleteBtn" style="color:#ff4444;border-color:#ff4444;" title="Delete screenshot (Del)">Delete</button>
    </div>
    <div class="widget-row" style="gap: 8px; align-items: center;">
      <button class="w-save floating-save" id="floatingSave" style="display:none; width:auto; padding:8px 18px; font-size:13px; border-radius:22px;">Save</button>
      <button class="widget-circle" id="copyImageBtn" title="Copy image to clipboard">
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
          <path stroke-linecap="round" stroke-linejoin="round" d="M8 5H6a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2v-1M8 5a2 2 0 002 2h2a2 2 0 002-2M8 5a2 2 0 012-2h2a2 2 0 012 2m0 0h2a2 2 0 012 2v3m2 4H10m0 0l3-3m-3 3l3 3" />
        </svg>
      </button>
      <button class="pen-toggle" id="penToggle" title="Annotation tools">
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
          <path stroke-linecap="round" stroke-linejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
        </svg>
      </button>
      <button class="widget-circle" id="closeEditBtn" title="Close editor">
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
          <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
    </div>
  </div>

  ${admin ? `<button class="admin-delete-btn" id="adminDeleteBtn" title="Delete screenshot permanently">Delete</button>` : ''}

  <div class="measure-tooltip" id="measureTooltip"></div>

  <div class="pick-tooltip" id="pickTooltip">
    <div class="pick-loupe"><canvas id="loupeCanvas" width="9" height="9"></canvas></div>
    <div class="pick-label" id="pickLabel"><span class="swatch" id="pickSwatch"></span><span id="pickHex">#000000</span></div>
  </div>

  <div class="saving-overlay" id="savingOverlay">
    <div class="saving-box">Saving...</div>
  </div>

  <script>
    const SCREENSHOT_ID = '${id}';
    const SAVE_TOKEN = '${context.env.UPLOAD_SECRET || ''}';
    ${admin ? `
    // Admin: Delete screenshot
    document.getElementById('adminDeleteBtn').addEventListener('click', async function() {
      if (!confirm('Delete this screenshot permanently? This cannot be undone.')) return;
      this.textContent = 'Deleting...';
      this.disabled = true;
      try {
        const res = await fetch('/api/admin/delete-screenshots', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids: [SCREENSHOT_ID] })
        });
        if (res.ok) { window.location.href = '/admin'; }
        else { this.textContent = 'Failed'; alert('Delete failed'); }
      } catch(e) { this.textContent = 'Error'; alert('Error: ' + e.message); }
    });
    ` : ''}
    const img = document.getElementById('screenshot');
    const canvas = document.getElementById('drawCanvas');
    const ctx = canvas.getContext('2d');
    const toolbar = document.getElementById('toolbar');
    const penToggle = document.getElementById('penToggle');
    const savingOverlay = document.getElementById('savingOverlay');

    let currentTool = 'arrow';
    let currentColor = '#ff3333';
    let currentWidth = 4;
    let undoStack = [];
    const MAX_UNDO = 20;
    let isDrawing = false;
    let startX = 0, startY = 0;
    let lastSnapshot = null;
    let penPoints = [];
    let hasEdits = false;
    let cropRect = null; // {x, y, w, h} in canvas coords

    // Size canvas to match image native resolution
    function sizeCanvas() {
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      // Restore last state if we had one
      if (undoStack.length > 0) {
        ctx.putImageData(undoStack[undoStack.length - 1], 0, 0);
      }
    }

    img.addEventListener('load', () => {
      sizeCanvas();
      pushUndo();
      // Auto-open toolbar with arrow tool ready
      toolbar.classList.add('open');
      canvas.classList.add('active');
    });

    // Coordinate mapping: CSS pixel → canvas pixel
    function getCoords(e) {
      const rect = canvas.getBoundingClientRect();
      return {
        x: (e.clientX - rect.left) * (canvas.width / rect.width),
        y: (e.clientY - rect.top) * (canvas.height / rect.height)
      };
    }

    // Undo stack
    function pushUndo() {
      if (undoStack.length >= MAX_UNDO) undoStack.shift();
      undoStack.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
    }

    function undo() {
      if (undoStack.length <= 1) return;
      undoStack.pop();
      ctx.putImageData(undoStack[undoStack.length - 1], 0, 0);
      hasEdits = undoStack.length > 1;
      penToggle.classList.toggle('has-edits', hasEdits);
      document.getElementById('floatingSave').style.display = hasEdits ? 'block' : 'none';
    }

    function clearAll() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      pushUndo();
      hasEdits = false;
      penToggle.classList.remove('has-edits');
      document.getElementById('floatingSave').style.display = 'none';
    }

    // Drawing functions
    function drawArrow(cx, x1, y1, x2, y2, color, width) {
      const headLen = Math.max(width * 4, 16);
      const angle = Math.atan2(y2 - y1, x2 - x1);
      cx.strokeStyle = color;
      cx.lineWidth = width;
      cx.lineCap = 'round';
      cx.lineJoin = 'round';
      cx.beginPath();
      cx.moveTo(x1, y1);
      cx.lineTo(x2, y2);
      cx.stroke();
      cx.beginPath();
      cx.moveTo(x2, y2);
      cx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
      cx.moveTo(x2, y2);
      cx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
      cx.stroke();
    }

    function drawRect(cx, x1, y1, x2, y2, color, width) {
      cx.strokeStyle = color;
      cx.lineWidth = width;
      cx.lineJoin = 'round';
      cx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
    }

    // Pointer events — drawing works immediately
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      isDrawing = true;
      const pos = getCoords(e);
      startX = pos.x;
      startY = pos.y;
      lastSnapshot = ctx.getImageData(0, 0, canvas.width, canvas.height);

      if (currentTool === 'pen') {
        penPoints = [pos];
        ctx.strokeStyle = currentColor;
        ctx.lineWidth = currentWidth;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(pos.x, pos.y);
      }
      if (currentTool === 'crop') {
        cropRect = null;
        document.getElementById('applyCropBtn').style.display = 'none';
      }
      canvas.setPointerCapture(e.pointerId);
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!isDrawing) return;
      const pos = getCoords(e);
      if (currentTool === 'pen') {
        ctx.lineTo(pos.x, pos.y);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(pos.x, pos.y);
        penPoints.push(pos);
      } else if (currentTool === 'measure') {
        ctx.putImageData(lastSnapshot, 0, 0);
        const dx = pos.x - startX, dy = pos.y - startY;
        const dist = Math.round(Math.sqrt(dx * dx + dy * dy));
        const dxAbs = Math.round(Math.abs(dx)), dyAbs = Math.round(Math.abs(dy));
        // Draw dashed line
        ctx.strokeStyle = '#0070f3';
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 4]);
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(pos.x, pos.y);
        ctx.stroke();
        ctx.setLineDash([]);
        // Draw endpoint dots
        ctx.fillStyle = '#0070f3';
        for (const p of [{x: startX, y: startY}, {x: pos.x, y: pos.y}]) {
          ctx.beginPath(); ctx.arc(p.x, p.y, 4, 0, Math.PI * 2); ctx.fill();
        }
        // Draw label at midpoint on canvas
        const mx = (startX + pos.x) / 2, my = (startY + pos.y) / 2;
        const label = dist + 'px' + (dxAbs > 5 && dyAbs > 5 ? '  (' + dxAbs + ' x ' + dyAbs + ')' : '');
        ctx.font = '600 ' + Math.max(14, Math.round(canvas.width / 80)) + 'px Geist, sans-serif';
        const tm = ctx.measureText(label);
        const pad = 6, lh = 20;
        ctx.fillStyle = 'rgba(10,10,10,0.85)';
        ctx.beginPath();
        ctx.roundRect(mx - tm.width / 2 - pad, my - lh / 2 - pad, tm.width + pad * 2, lh + pad * 2, 4);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, mx, my);
        // Update floating tooltip near cursor
        const measureTip = document.getElementById('measureTooltip');
        measureTip.textContent = label;
        measureTip.style.left = Math.min(e.clientX + 16, window.innerWidth - 140) + 'px';
        measureTip.style.top = (e.clientY - 36) + 'px';
        measureTip.classList.add('show');
      } else if (currentTool === 'crop') {
        // Draw crop overlay
        ctx.putImageData(lastSnapshot, 0, 0);
        const cx = Math.min(startX, pos.x), cy = Math.min(startY, pos.y);
        const cw = Math.abs(pos.x - startX), ch = Math.abs(pos.y - startY);
        // Dim everything outside crop
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        // Clear the crop area to show original
        ctx.clearRect(cx, cy, cw, ch);
        // Restore annotations inside crop area
        if (lastSnapshot) {
          const tempCanvas = document.createElement('canvas');
          tempCanvas.width = canvas.width;
          tempCanvas.height = canvas.height;
          const tempCtx = tempCanvas.getContext('2d');
          tempCtx.putImageData(lastSnapshot, 0, 0);
          ctx.drawImage(tempCanvas, cx, cy, cw, ch, cx, cy, cw, ch);
        }
        // Draw crop border
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(cx, cy, cw, ch);
        ctx.setLineDash([]);
      } else {
        ctx.putImageData(lastSnapshot, 0, 0);
        if (currentTool === 'arrow') drawArrow(ctx, startX, startY, pos.x, pos.y, currentColor, currentWidth);
        else if (currentTool === 'rect') drawRect(ctx, startX, startY, pos.x, pos.y, currentColor, currentWidth);
      }
    });

    canvas.addEventListener('pointerup', (e) => {
      if (!isDrawing) return;
      isDrawing = false;
      const pos = getCoords(e);
      const dx = pos.x - startX, dy = pos.y - startY;

      if (currentTool === 'measure') {
        // Non-destructive: restore canvas, copy measurement
        ctx.putImageData(lastSnapshot, 0, 0);
        const dist = Math.round(Math.sqrt(dx * dx + dy * dy));
        const measureTip = document.getElementById('measureTooltip');
        if (dist > 3) {
          const dxAbs = Math.round(Math.abs(dx)), dyAbs = Math.round(Math.abs(dy));
          const text = dist + 'px' + (dxAbs > 5 && dyAbs > 5 ? ' (' + dxAbs + ' x ' + dyAbs + ')' : '');
          navigator.clipboard.writeText(text).then(() => {
            measureTip.textContent = text + ' — copied!';
            setTimeout(() => measureTip.classList.remove('show'), 1500);
          });
        } else {
          measureTip.classList.remove('show');
        }
        return;
      }

      if (currentTool === 'crop') {
        if (Math.abs(dx) > 10 && Math.abs(dy) > 10) {
          cropRect = {
            x: Math.min(startX, pos.x),
            y: Math.min(startY, pos.y),
            w: Math.abs(dx),
            h: Math.abs(dy)
          };
          // Show apply button and open toolbar
          document.getElementById('applyCropBtn').style.display = 'block';
          toolbar.classList.add('open');
        } else {
          // Too small, cancel
          ctx.putImageData(lastSnapshot, 0, 0);
        }
        return;
      }

      if (currentTool === 'pen') {
        ctx.beginPath();
      }
      if (currentTool !== 'pen' && Math.abs(dx) < 2 && Math.abs(dy) < 2) {
        ctx.putImageData(lastSnapshot, 0, 0);
        return;
      }
      pushUndo();
      hasEdits = true;
      penToggle.classList.add('has-edits');
      document.getElementById('floatingSave').style.display = 'block';
      lastSnapshot = null;
    });

    // Toggle toolbar
    penToggle.addEventListener('click', () => {
      toolbar.classList.toggle('open');
      canvas.classList.toggle('active', toolbar.classList.contains('open'));
      // Ensure arrow tool is visually selected on first open
      if (toolbar.classList.contains('open') && !document.querySelector('.w-btn[data-tool].active')) {
        document.querySelector('.w-btn[data-tool="arrow"]').classList.add('active');
        currentTool = 'arrow';
      }
    });

    // Tool selection
    document.querySelectorAll('.w-btn[data-tool]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.w-btn[data-tool]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        currentTool = btn.dataset.tool;
        // Hide pick tooltip when switching tools
        if (currentTool !== 'pick') document.getElementById('pickTooltip').classList.remove('show');
        if (currentTool !== 'measure') document.getElementById('measureTooltip').classList.remove('show');
      });
    });

    // Color selection
    document.querySelectorAll('.w-swatch').forEach(sw => {
      sw.addEventListener('click', () => {
        document.querySelectorAll('.w-swatch').forEach(s => s.classList.remove('active'));
        sw.classList.add('active');
        currentColor = sw.dataset.color;
      });
    });

    // Width selection
    document.querySelectorAll('.w-btn[data-width]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.w-btn[data-width]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        currentWidth = parseInt(btn.dataset.width);
      });
    });

    // Undo / Clear / Delete
    document.getElementById('undoBtn').addEventListener('click', undo);
    document.getElementById('clearBtn').addEventListener('click', () => {
      if (confirm('Clear all annotations?')) clearAll();
    });
    document.getElementById('deleteBtn').addEventListener('click', deleteScreenshot);

    // Apply Crop
    document.getElementById('applyCropBtn').addEventListener('click', () => {
      if (!cropRect) return;
      // Composite original image + annotations
      const comp = document.createElement('canvas');
      comp.width = img.naturalWidth;
      comp.height = img.naturalHeight;
      const compCtx = comp.getContext('2d');
      compCtx.drawImage(img, 0, 0);
      // Draw annotations (restore pre-crop snapshot, which has the real annotations)
      if (lastSnapshot) {
        const annot = document.createElement('canvas');
        annot.width = canvas.width;
        annot.height = canvas.height;
        annot.getContext('2d').putImageData(lastSnapshot, 0, 0);
        compCtx.drawImage(annot, 0, 0);
      }
      // Crop
      const cropped = document.createElement('canvas');
      cropped.width = Math.round(cropRect.w);
      cropped.height = Math.round(cropRect.h);
      const croppedCtx = cropped.getContext('2d');
      croppedCtx.drawImage(comp, cropRect.x, cropRect.y, cropRect.w, cropRect.h, 0, 0, cropRect.w, cropRect.h);
      // Update image to cropped version — wait for load before enabling save
      document.getElementById('saveBtn').disabled = true;
      document.getElementById('floatingSave').disabled = true;
      img.onload = function() {
        img.onload = null;
        // Reset canvas to match cropped dimensions
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        undoStack = [];
        pushUndo();
        // Mark as edited
        hasEdits = true;
        penToggle.classList.add('has-edits');
        document.getElementById('floatingSave').style.display = 'block';
        document.getElementById('saveBtn').disabled = false;
        document.getElementById('floatingSave').disabled = false;
      };
      img.src = cropped.toDataURL('image/png');
      cropRect = null;
      document.getElementById('applyCropBtn').style.display = 'none';
      lastSnapshot = null;
      // Switch back to arrow tool
      document.querySelector('.w-btn[data-tool="arrow"]').click();
    });

    // Save — copyImage: false (default, copies link) or true (copies image)
    document.getElementById('saveBtn').addEventListener('click', () => save());
    document.getElementById('floatingSave').addEventListener('click', () => save());

    async function save(copyImage) {
      const saveBtn = document.getElementById('saveBtn');
      const floatBtn = document.getElementById('floatingSave');
      saveBtn.disabled = true;
      floatBtn.disabled = true;
      savingOverlay.classList.add('show');
      try {
        const out = document.createElement('canvas');
        out.width = img.naturalWidth;
        out.height = img.naturalHeight;
        const outCtx = out.getContext('2d');
        outCtx.drawImage(img, 0, 0);
        outCtx.drawImage(canvas, 0, 0);
        const blob = await new Promise((resolve, reject) => {
          try {
            out.toBlob((b) => {
              if (b) resolve(b);
              else reject(new Error('Canvas export failed (cross-origin?)'));
            }, 'image/png');
          } catch(e) { reject(e); }
        });
        const fd = new FormData();
        fd.append('screenshot', blob, SCREENSHOT_ID);
        fd.append('id', SCREENSHOT_ID);
        const res = await fetch('/api/save-screenshot', { method: 'POST', body: fd, headers: { 'x-save-token': SAVE_TOKEN } });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Save failed (' + res.status + ')');

        savingOverlay.classList.remove('show');
        saveBtn.disabled = false;
        floatBtn.disabled = false;

        if (copyImage) {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          saveBtn.textContent = 'Image copied!';
        } else {
          const link = window.location.origin + '/' + SCREENSHOT_ID;
          await navigator.clipboard.writeText(link);
          saveBtn.textContent = 'Link copied!';
        }
        saveBtn.style.background = '#22c55e';
        setTimeout(() => { saveBtn.textContent = 'Save'; saveBtn.style.background = ''; }, 2000);

        // Reload editor image with cache bust
        img.src = '/' + SCREENSHOT_ID + '?raw&t=' + Date.now();
        // Reset drawing canvas
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        undoStack = [];
        pushUndo();
        hasEdits = false;
        penToggle.classList.remove('has-edits');
        document.getElementById('floatingSave').style.display = 'none';
      } catch (err) {
        alert('Save failed: ' + err.message);
        savingOverlay.classList.remove('show');
        document.getElementById('saveBtn').disabled = false;
        document.getElementById('floatingSave').disabled = false;
      }
    }

    // Delete screenshot
    async function deleteScreenshot() {
      if (!confirm('Delete this screenshot permanently? This cannot be undone.')) return;
      try {
        const res = await fetch('/api/delete-screenshots', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids: [SCREENSHOT_ID] })
        });
        if (res.ok) { window.location.href = '/admin'; }
        else { alert('Delete failed'); }
      } catch (e) { alert('Error: ' + e.message); }
    }

    // Copy image to clipboard (without saving)
    document.getElementById('copyImageBtn').addEventListener('click', async () => {
      const btn = document.getElementById('copyImageBtn');
      try {
        const out = document.createElement('canvas');
        out.width = img.naturalWidth;
        out.height = img.naturalHeight;
        const outCtx = out.getContext('2d');
        outCtx.drawImage(img, 0, 0);
        outCtx.drawImage(canvas, 0, 0);
        const blob = await new Promise((resolve, reject) => {
          out.toBlob(b => b ? resolve(b) : reject(new Error('Export failed')), 'image/png');
        });
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        btn.classList.add('copied');
        setTimeout(() => btn.classList.remove('copied'), 1500);
      } catch (err) {
        alert('Copy failed: ' + err.message);
      }
    });

    // Close editor → back to viewer
    document.getElementById('closeEditBtn').addEventListener('click', () => {
      if (hasEdits && !confirm('You have unsaved changes. Leave anyway?')) return;
      window.location.href = '/' + SCREENSHOT_ID;
    });

    // Color picker tool
    const pickTooltip = document.getElementById('pickTooltip');
    const loupeCanvas = document.getElementById('loupeCanvas');
    const loupeCtx = loupeCanvas.getContext('2d');
    const pickHex = document.getElementById('pickHex');
    const pickSwatch = document.getElementById('pickSwatch');

    // Hidden canvas to sample pixel colors from the original image
    const sampleCanvas = document.createElement('canvas');
    const sampleCtx = sampleCanvas.getContext('2d');
    let sampleReady = false;
    function prepareSampleCanvas() {
      sampleCanvas.width = img.naturalWidth;
      sampleCanvas.height = img.naturalHeight;
      sampleCtx.drawImage(img, 0, 0);
      sampleReady = true;
    }
    img.addEventListener('load', prepareSampleCanvas);
    if (img.complete && img.naturalWidth) prepareSampleCanvas();

    function rgbToHex(r, g, b) {
      return '#' + [r, g, b].map(c => c.toString(16).padStart(2, '0')).join('');
    }

    canvas.addEventListener('pointermove', (e) => {
      if (currentTool !== 'pick' || !sampleReady) { pickTooltip.classList.remove('show'); return; }
      if (isDrawing) return; // don't interfere with other tools
      const pos = getCoords(e);
      const px = Math.round(pos.x), py = Math.round(pos.y);
      if (px < 0 || py < 0 || px >= sampleCanvas.width || py >= sampleCanvas.height) { pickTooltip.classList.remove('show'); return; }

      // Sample color
      const pixel = sampleCtx.getImageData(px, py, 1, 1).data;
      const hex = rgbToHex(pixel[0], pixel[1], pixel[2]);

      // Update loupe — draw 9x9 pixel region magnified
      const radius = 4;
      const srcX = Math.max(0, px - radius), srcY = Math.max(0, py - radius);
      const srcW = Math.min(9, sampleCanvas.width - srcX), srcH = Math.min(9, sampleCanvas.height - srcY);
      loupeCtx.clearRect(0, 0, 9, 9);
      loupeCtx.drawImage(sampleCanvas, srcX, srcY, srcW, srcH, 0, 0, srcW, srcH);
      // Draw crosshair on center pixel
      loupeCtx.strokeStyle = 'rgba(255,255,255,0.8)';
      loupeCtx.lineWidth = 0.15;
      loupeCtx.strokeRect(px - srcX - 0.5, py - srcY - 0.5, 1, 1);

      // Update label
      pickHex.textContent = hex.toUpperCase();
      pickSwatch.style.background = hex;

      // Position tooltip near cursor
      const tipX = e.clientX + 20, tipY = e.clientY - 60;
      pickTooltip.style.left = Math.min(tipX, window.innerWidth - 110) + 'px';
      pickTooltip.style.top = Math.max(tipY, 8) + 'px';
      pickTooltip.classList.add('show');
    });

    // Hide tooltip when pointer leaves canvas
    canvas.addEventListener('pointerleave', () => {
      if (currentTool === 'pick') pickTooltip.classList.remove('show');
    });

    // Click to copy hex
    canvas.addEventListener('pointerdown', (e) => {
      if (currentTool !== 'pick' || !sampleReady) return;
      e.stopImmediatePropagation(); // Prevent drawing
      const pos = getCoords(e);
      const px = Math.round(pos.x), py = Math.round(pos.y);
      if (px < 0 || py < 0 || px >= sampleCanvas.width || py >= sampleCanvas.height) return;
      const pixel = sampleCtx.getImageData(px, py, 1, 1).data;
      const hex = rgbToHex(pixel[0], pixel[1], pixel[2]).toUpperCase();
      navigator.clipboard.writeText(hex).then(() => {
        pickHex.textContent = hex + ' copied!';
        setTimeout(() => { pickHex.textContent = hex; }, 1200);
      });
    }, true); // capture phase to run before drawing handler

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      if (e.ctrlKey && e.key === 'z') { e.preventDefault(); undo(); }
      if (e.ctrlKey && e.key === 's') { e.preventDefault(); save(e.shiftKey); }
      if (e.key === 'Delete') { e.preventDefault(); deleteScreenshot(); }
      if (e.key === '1') document.querySelector('.w-btn[data-tool="arrow"]')?.click();
      if (e.key === '2') document.querySelector('.w-btn[data-tool="rect"]')?.click();
      if (e.key === '3') document.querySelector('.w-btn[data-tool="pen"]')?.click();
      if (e.key === '4') document.querySelector('.w-btn[data-tool="crop"]')?.click();
      if (e.key === '5') document.querySelector('.w-btn[data-tool="pick"]')?.click();
      if (e.key === '6') document.querySelector('.w-btn[data-tool="measure"]')?.click();
      if (e.key === 'Escape') document.getElementById('closeEditBtn').click();
    });
    // Theme switcher
    (function(){var h=document.documentElement;function g(){var s=localStorage.getItem('sc2-theme');return(s==='light'||s==='dark'||s==='black')?s:'dark'}function a(t){h.classList.remove('light','black');if(t==='light'){h.classList.add('light');h.style.colorScheme='light'}else{if(t==='black')h.classList.add('black');h.style.colorScheme='dark'}document.querySelectorAll('.theme-opt').forEach(function(o){o.classList.toggle('active',o.dataset.theme===t)})}window.setTheme=function(t){localStorage.setItem('sc2-theme',t);a(t);var d=document.getElementById('theme-dd');if(d)d.classList.remove('open')};document.addEventListener('click',function(e){if(!e.target.closest('.theme-menu')){var d=document.getElementById('theme-dd');if(d)d.classList.remove('open')}});a(g())})();
  </script>
</body>
</html>`;

    return new Response(screenshotHtml, {
      headers: {
        'Content-Type': 'text/html;charset=utf-8',
        'Cache-Control': admin ? 'private, no-store' : 'no-store'
      }
    });
  }

  interface TranscriptSegment {
    start: number;
    end: number;
    text: string;
  }

  interface Keyframe {
    timestamp: number;
    imageData: string;
    transcriptText?: string;
  }

  interface Scene {
    title: string;
    summary: string;
    startTime: number;
    endTime: number;
    transcriptText?: string;
  }

  // Check if video exists first (don't require JSON metadata)
  const videoKey = `${id}.webm`;
  let videoHead = await context.env.VIDEOS.head(videoKey);

  // Try mp4 if webm doesn't exist
  let actualVideoKey = videoKey;
  if (!videoHead) {
    const mp4Head = await context.env.VIDEOS.head(`${id}.mp4`);
    if (mp4Head) {
      actualVideoKey = `${id}.mp4`;
      videoHead = mp4Head;
    }
  }

  if (!videoHead) {
    return new Response('Video not found', { status: 404 });
  }

  // Fetch metadata (optional — video still works without it)
  const metaObj = await context.env.VIDEOS.get(`${id}.json`);

  const meta = metaObj
    ? await metaObj.json() as {
        filename: string;
        transcript?: string;
        summary?: string;
        date: string;
        transcriptSegments?: TranscriptSegment[];
        keyframes?: Keyframe[];
        scenes?: Scene[];
        activeVersion?: string | null;
        versions?: { key: string; date: string; size: number }[];
        processingNote?: string;
      }
    : {
        filename: id,
        date: videoHead.uploaded?.toISOString() || new Date().toISOString(),
      } as any;

  // Format file size for display
  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024 * 1024) {
      return `${(bytes / 1024).toFixed(1)} KB`;
    } else if (bytes < 1024 * 1024 * 1024) {
      return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    } else {
      return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    }
  };

  const fileSize = videoHead?.size ? formatFileSize(videoHead.size) : null;

  // Escape for HTML
  const escapeHtml = (str: string) => str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

  // Escape transcript for safe embedding in JS
  const escapeForJS = (str: string) => str
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r');

  const transcriptJS = meta.transcript ? escapeForJS(meta.transcript) : '';

  const html = `<!DOCTYPE html>
<html lang="en" style="color-scheme: dark;">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <meta name="theme-color" content="#000">
  <title>${meta.filename || id} - Screencast2</title>
  <link rel="stylesheet" href="https://cdn.plyr.io/3.7.8/plyr.css" />
  <style>
    /* Geist Font */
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

    /* Theme CSS Variables — default is dark (gray) */
    :root {
      --bg: #2a2a2a;
      --bg-secondary: #222222;
      --bg-tertiary: #333333;
      --fg: #ffffff;
      --fg-secondary: #888888;
      --fg-tertiary: #666666;
      --border: #444444;
      --border-light: #2a2a2a;
      --accent: #0070f3;
      --accent-light: #3291ff;
    }

    :root.light {
      --bg: #ffffff;
      --bg-secondary: #fafafa;
      --bg-tertiary: #f5f5f5;
      --fg: #000000;
      --fg-secondary: #666666;
      --fg-tertiary: #888888;
      --border: #eaeaea;
      --border-light: #f5f5f5;
    }

    :root.black {
      --bg: #000000;
      --bg-secondary: #000000;
      --bg-tertiary: #111111;
      --fg: #ffffff;
      --fg-secondary: #888888;
      --fg-tertiary: #666666;
      --border: #222222;
      --border-light: #111111;
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }

    html, body {
      height: 100%;
      overflow: hidden;
    }

    body {
      font-family: 'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: var(--bg);
      color: var(--fg);
      line-height: 1.5;
    }

    .layout {
      display: flex;
      height: 100vh;
      gap: 0;
    }

    /* Left: Video area */
    .video-section {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      background: var(--bg);
    }

    .video-wrapper {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--bg);
      min-height: 0;
    }

    video {
      max-width: 100%;
      max-height: 100%;
      width: 100%;
      height: auto;
    }

    /* Plyr theme overrides */
    .plyr--video {
      background: var(--bg);
    }

    .plyr__control--overlaid {
      background: rgba(255, 255, 255, 0.9);
    }

    .plyr__control--overlaid:hover {
      background: rgba(255, 255, 255, 1);
    }

    /* Keyframe hover effect */
    .keyframe-item:hover {
      background: var(--bg-tertiary) !important;
    }

    /* Scene card hover */
    .scene-card:hover {
      border-color: var(--border) !important;
    }

    /* Timestamp button hover */
    .timestamp-btn:hover {
      text-decoration: underline;
    }

    .video-info {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 12px 16px;
      background: var(--bg-secondary);
      border-top: 1px solid var(--border-light);
    }

    .video-info-left {
      min-width: 0;
      flex: 1;
    }

    .video-title {
      font-size: 1.25rem;
      font-weight: 700;
      line-height: 1.75rem;
      color: var(--fg);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .video-meta {
      font-size: 0.75rem;
      color: var(--fg-tertiary);
    }

    .video-actions {
      display: flex;
      gap: 6px;
      flex-shrink: 0;
    }

    .download-btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 6px 10px;
      font-size: 0.75rem;
      font-weight: 400;
      color: var(--fg-secondary);
      background: transparent;
      border: 1px solid var(--border);
      border-radius: 4px;
      cursor: pointer;
      text-decoration: none;
      transition: background 0.1s, border-color 0.1s, color 0.1s;
    }

    .download-btn:hover {
      background: var(--bg-tertiary);
      border-color: var(--border);
      color: var(--fg);
    }

    .download-btn:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }

    .download-btn svg {
      width: 14px;
      height: 14px;
      flex-shrink: 0;
    }

    /* Theme dropdown */
    .theme-menu{position:relative;display:inline-flex}
    .theme-btn{display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;padding:0;background:transparent;border:1px solid var(--border);border-radius:4px;color:var(--fg-secondary);cursor:pointer;transition:background .1s,color .1s;font-size:16px;line-height:1}
    .theme-btn:hover{background:var(--bg-tertiary);color:var(--fg)}
    .theme-dd{display:none;position:absolute;bottom:calc(100% + 4px);right:0;background:var(--bg-secondary);border:1px solid var(--border);border-radius:8px;padding:4px;z-index:200;min-width:140px;box-shadow:0 4px 12px rgba(0,0,0,.4)}.theme-dd.open{display:block}
    .theme-opt{display:flex;align-items:center;gap:8px;width:100%;padding:7px 10px;font-size:13px;background:none;border:none;color:var(--fg-secondary);border-radius:4px;cursor:pointer;font-family:inherit;white-space:nowrap}
    .theme-opt:hover{background:var(--bg-tertiary);color:var(--fg)}
    .theme-opt.active{color:var(--accent)}
    .theme-dot{width:14px;height:14px;border-radius:50%;border:1px solid rgba(128,128,128,.3);flex-shrink:0}

    /* Right: Transcript panel */
    .transcript-panel {
      width: 380px;
      flex-shrink: 0;
      display: flex;
      flex-direction: column;
      background: var(--bg-secondary);
      border-left: 1px solid var(--border-light);
    }

    .panel-tabs {
      display: flex;
      border-bottom: 1px solid var(--border-light);
      background: var(--bg);
    }

    .panel-tab {
      flex: 1;
      padding: 12px 16px;
      font-size: 0.6875rem;
      font-weight: 500;
      color: var(--fg-tertiary);
      background: none;
      border: none;
      cursor: pointer;
      transition: color 0.1s;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }

    .panel-tab:hover {
      color: var(--fg-secondary);
    }

    .panel-tab:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: -2px;
    }

    .panel-tab.active {
      color: var(--fg);
      border-bottom: 1px solid var(--fg);
      margin-bottom: -1px;
    }

    .panel-content {
      flex: 1;
      overflow-y: auto;
      overscroll-behavior: contain;
    }

    .tab-pane {
      display: none;
      height: 100%;
    }

    .tab-pane.active {
      display: flex;
      flex-direction: column;
    }

    /* Transcript tab */
    .transcript-text {
      padding: 16px;
      font-size: 0.8125rem;
      color: var(--fg-secondary);
      white-space: pre-wrap;
      word-wrap: break-word;
    }

    .empty-state {
      padding: 40px 20px;
      text-align: center;
      color: var(--fg-tertiary);
      font-size: 0.875rem;
    }

    /* Chat tab */
    .chat-container {
      display: flex;
      flex-direction: column;
      height: 100%;
    }

    .chat-messages {
      flex: 1;
      overflow-y: auto;
      padding: 16px;
      overscroll-behavior: contain;
    }

    .chat-message {
      margin-bottom: 16px;
      animation: fadeIn 0.15s ease-out;
    }

    @media (prefers-reduced-motion: reduce) {
      .chat-message { animation: none; }
    }

    @keyframes fadeIn {
      from { opacity: 0; transform: translateY(4px); }
      to { opacity: 1; transform: translateY(0); }
    }

    .chat-message.user {
      text-align: right;
    }

    .chat-message.user .message-bubble {
      background: var(--accent);
      color: #fff;
      margin-left: 40px;
    }

    .chat-message.assistant .message-bubble {
      background: var(--bg-tertiary);
      color: var(--fg);
      margin-right: 40px;
    }

    .message-bubble {
      display: inline-block;
      padding: 10px 14px;
      border-radius: 8px;
      font-size: 0.8125rem;
      line-height: 1.5;
      max-width: 100%;
      text-align: left;
      word-wrap: break-word;
    }

    .chat-input-area {
      padding: 12px 16px;
      border-top: 1px solid var(--border-light);
      background: var(--bg);
    }

    .chat-form {
      display: flex;
      gap: 8px;
    }

    .chat-input {
      flex: 1;
      padding: 10px 14px;
      font-size: 0.8125rem;
      font-family: 'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      color: var(--fg);
      background: var(--bg-secondary);
      border: 1px solid var(--border);
      border-radius: 6px;
      outline: none;
      transition: border-color 0.1s;
      resize: vertical;
      min-height: 42px;
    }

    .chat-input::placeholder {
      color: var(--fg-tertiary);
    }

    .chat-input:focus-visible {
      border-color: var(--accent);
    }

    .chat-submit {
      padding: 10px 16px;
      font-size: 0.8125rem;
      font-weight: 500;
      color: #fff;
      background: var(--accent);
      border: none;
      border-radius: 6px;
      cursor: pointer;
      transition: opacity 0.1s;
    }

    .chat-submit:hover {
      opacity: 0.9;
    }

    .chat-submit:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }

    .chat-submit:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }

    .typing-indicator {
      display: inline-flex;
      gap: 4px;
      padding: 12px 14px;
    }

    .typing-dot {
      width: 5px;
      height: 5px;
      background: var(--fg-tertiary);
      border-radius: 50%;
      animation: typing 1.4s infinite;
    }

    @media (prefers-reduced-motion: reduce) {
      .typing-dot { animation: none; opacity: 0.5; }
    }

    .typing-dot:nth-child(2) { animation-delay: 0.2s; }
    .typing-dot:nth-child(3) { animation-delay: 0.4s; }

    @keyframes typing {
      0%, 60%, 100% { transform: translateY(0); opacity: 0.4; }
      30% { transform: translateY(-4px); opacity: 1; }
    }

    /* Mobile responsive */
    @media (max-width: 768px) {
      .layout {
        flex-direction: column;
      }

      .video-section {
        flex: none;
        height: 45vh;
      }

      .transcript-panel {
        width: 100%;
        flex: 1;
        border-left: none;
        border-top: 1px solid var(--border-light);
      }
    }

    /* Footer */
    .footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 8px 16px;
      font-size: 0.6875rem;
      color: var(--fg-tertiary);
      background: var(--bg);
      border-top: 1px solid var(--border-light);
    }

    .footer a {
      color: var(--fg-secondary);
      text-decoration: none;
    }

    .footer a:hover {
      color: var(--fg);
    }

    .footer a:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }

    .admin-btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 6px 10px;
      font-size: 0.75rem;
      font-weight: 400;
      color: var(--fg-secondary);
      background: transparent;
      border: 1px solid var(--border);
      border-radius: 4px;
      cursor: pointer;
      text-decoration: none;
      transition: background 0.1s, border-color 0.1s, color 0.1s;
    }
    .admin-btn:hover {
      background: var(--bg-tertiary);
      border-color: var(--border);
      color: var(--fg);
    }
    .admin-btn:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }
    .admin-btn svg {
      width: 14px;
      height: 14px;
      flex-shrink: 0;
    }
    .admin-btn-delete:hover {
      color: #ff4444;
      border-color: #ff4444;
      background: rgba(255,68,68,0.08);
    }
    .admin-separator {
      width: 1px;
      height: 20px;
      background: var(--border);
      margin: 0 2px;
    }
    .admin-back-link {
      position: fixed;
      top: 12px;
      left: 16px;
      z-index: 100;
      font-size: 13px;
      color: var(--fg-secondary);
      text-decoration: none;
      padding: 8px 0;
      font-family: inherit;
      transition: color 0.15s;
    }
    .admin-back-link:hover {
      color: var(--fg);
    }
    .admin-theme-menu{position:fixed;top:12px;left:80px;z-index:100;display:inline-flex}
    .admin-theme-btn{padding:4px 10px;font-size:13px;background:transparent;border:1px solid var(--border);color:var(--fg-secondary);border-radius:6px;cursor:pointer;line-height:1;transition:color .15s,border-color .15s}.admin-theme-btn:hover{color:var(--fg);border-color:var(--border)}
    .admin-theme-dd{display:none;position:absolute;top:calc(100% + 4px);left:0;background:var(--bg-secondary);border:1px solid var(--border);border-radius:8px;padding:4px;z-index:200;min-width:140px;box-shadow:0 4px 12px rgba(0,0,0,.4)}.admin-theme-dd.open{display:block}
  </style>
  <script>!function(){var h=document.documentElement,s=localStorage.getItem('sc2-theme');if(s==='light'){h.classList.add('light');h.style.colorScheme='light'}else if(s==='black'){h.classList.add('black')}}()</script>
</head>
<body>
  ${admin ? '<a href="/admin" class="admin-back-link">\u2190 Admin</a><div class="admin-theme-menu"><button class="admin-theme-btn" onclick="document.getElementById(\'theme-dd2\').classList.toggle(\'open\');event.stopPropagation()" title="Theme">&#9681;</button><div class="admin-theme-dd" id="theme-dd2"><button class="theme-opt" data-theme="light" onclick="setTheme(\'light\')"><span class="theme-dot" style="background:#fff"></span>Day</button><button class="theme-opt" data-theme="dark" onclick="setTheme(\'dark\')"><span class="theme-dot" style="background:#2a2a2a"></span>Dark</button><button class="theme-opt" data-theme="black" onclick="setTheme(\'black\')"><span class="theme-dot" style="background:#000"></span>Black</button></div></div>' : ''}
  <div class="layout">
    <main class="video-section">
      <div class="video-wrapper">
        <video id="player" controls playsinline title="Video player (Spacebar to play/pause)">
          <source src="/video/${id}" type="video/${actualVideoKey.endsWith('.mp4') ? 'mp4' : 'webm'}">
          Your browser does not support the video tag.
        </video>
      </div>
      <div class="video-info">
        <div class="video-info-left">
          <h1 class="video-title">${meta.filename || id}</h1>
          <div class="video-meta">${new Date(meta.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}${fileSize ? ` • ${fileSize}` : ''}</div>
        </div>
        <div class="video-actions">
          <a href="/video/${id}?download=${encodeURIComponent(meta.filename || id)}" class="download-btn" aria-label="Download video (Ctrl+D)" title="Download Video (Ctrl+D)">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V3"/></svg>
            Video <span style="opacity: 0.5; font-size: 0.65rem;">(Ctrl+D)</span>
          </a>
          ${meta.transcript ? `
          <button type="button" class="download-btn" id="download-transcript" aria-label="Download transcript as text file (Ctrl+T)" title="Download Transcript (Ctrl+T)">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V3"/></svg>
            Transcript <span style="opacity: 0.5; font-size: 0.65rem;">(Ctrl+T)</span>
          </button>
          ` : ''}
          <a href="/edit/video/${id}" class="download-btn" aria-label="Edit video" title="Edit Video" style="background: transparent; border-color: #333;">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
            Edit
          </a>
          ${admin ? `
          <div class="admin-separator"></div>
          ${meta.versions && meta.versions.length > 1 ? `
          <button type="button" class="admin-btn" id="versions-btn" title="Show version history">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
            Versions (${meta.versions.length})
          </button>
          ` : ''}
          <button type="button" class="admin-btn" id="process-btn" title="Process video with AI">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/></svg>
            ${meta.transcript ? 'Reprocess' : 'Process'}
          </button>
          <button type="button" class="admin-btn admin-btn-delete" id="delete-btn" title="Delete video permanently">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
            Delete
          </button>
          ` : ''}
        </div>
      </div>
      ${admin && meta.versions && meta.versions.length > 1 ? `
      <div id="versions-panel" style="display: none; background: var(--bg-secondary); border-top: 1px solid var(--border-light); padding: 12px 16px; max-height: 200px; overflow-y: auto;">
        <div style="font-size: 0.6875rem; font-weight: 600; color: var(--fg-tertiary); text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 8px;">Version History</div>
        ${meta.versions.map((ver, idx) => {
          const isActive = ver.key === 'original' ? !meta.activeVersion : meta.activeVersion === ver.key;
          const label = ver.key === 'original' ? 'Original' : `Edit ${idx}`;
          const date = new Date(ver.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
          const size = ver.size ? (ver.size < 1024 * 1024 ? (ver.size / 1024).toFixed(1) + ' KB' : (ver.size / (1024 * 1024)).toFixed(1) + ' MB') : '';
          return `<div style="display: flex; align-items: center; justify-content: space-between; padding: 6px 8px; border-radius: 4px; ${isActive ? 'background: rgba(0,112,243,0.08); border: 1px solid rgba(0,112,243,0.2);' : 'border: 1px solid transparent;'} margin-bottom: 4px;">
            <div style="display: flex; align-items: center; gap: 8px; min-width: 0;">
              ${isActive ? '<span style="font-size: 0.65rem; font-weight: 600; color: var(--accent); background: rgba(0,112,243,0.15); padding: 1px 5px; border-radius: 3px;">Active</span>' : ''}
              <span style="font-size: 0.8125rem; color: var(--fg); font-weight: 500;">${label}</span>
              <span style="font-size: 0.75rem; color: var(--fg-tertiary);">${date}</span>
              ${size ? `<span style="font-size: 0.75rem; color: var(--fg-tertiary);">${size}</span>` : ''}
            </div>
            ${!isActive ? `<button class="admin-btn revert-btn" data-version="${ver.key}" style="padding: 3px 8px; font-size: 0.65rem;">Use this</button>` : ''}
          </div>`;
        }).join('')}
      </div>
      ` : ''}
    </main>

    <aside class="transcript-panel">
      <nav class="panel-tabs" role="tablist">
        <button class="panel-tab active" role="tab" aria-selected="true" aria-controls="summary-pane" id="summary-tab" title="Summary (Tab to cycle)">Summary</button>
        <button class="panel-tab" role="tab" aria-selected="false" aria-controls="transcript-pane" id="transcript-tab" title="Transcript (Tab to cycle)">Transcript</button>
        <button class="panel-tab" role="tab" aria-selected="false" aria-controls="keyframes-pane" id="keyframes-tab" title="Scenes (Tab to cycle)">Scenes</button>
        <button class="panel-tab" role="tab" aria-selected="false" aria-controls="chat-pane" id="chat-tab" title="Chat (Tab to cycle, Ctrl+Shift+O to toggle)">Chat</button>
      </nav>

      <div class="panel-content">
        <div class="tab-pane active" id="summary-pane" role="tabpanel" aria-labelledby="summary-tab">
          ${meta.summary
            ? `<div class="transcript-text" style="line-height: 1.6;">${meta.summary}</div>`
            : `<div class="empty-state">${meta.processingNote || 'No summary available for this video.'}</div>`
          }
        </div>

        <div class="tab-pane" id="transcript-pane" role="tabpanel" aria-labelledby="transcript-tab">
          ${meta.transcript
            ? `<div style="position: sticky; top: 0; background: #0a0a0a; padding: 12px 16px; border-bottom: 1px solid #222; display: flex; justify-content: space-between; align-items: center; z-index: 10;">
                <h3 style="font-size: 0.75rem; font-weight: 600; color: #fff; margin: 0; text-transform: uppercase; letter-spacing: 0.5px;">Transcript</h3>
                <button id="copy-transcript-btn" class="download-btn" style="padding: 5px 10px; font-size: 0.7rem;" title="Copy Transcript to Clipboard (Ctrl+Shift+C)">
                  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" style="width: 12px; height: 12px;"><path stroke-linecap="round" stroke-linejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"/></svg>
                  <span id="copy-transcript-text">Copy</span> <span style="opacity: 0.5; font-size: 0.6rem;">(Ctrl+Shift+C)</span>
                </button>
              </div>`
            : ''
          }
          ${meta.transcriptSegments && meta.transcriptSegments.length > 0
            ? `<div class="transcript-text">${meta.transcriptSegments.map((seg, idx) => {
                const minutes = Math.floor(seg.start / 60);
                const seconds = Math.floor(seg.start % 60);
                const timestamp = `${minutes}:${seconds.toString().padStart(2, '0')}`;
                return `<div style="margin-bottom: 12px; display: flex; gap: 8px;">
                  <button class="timestamp-btn" data-time="${seg.start}" style="background: transparent; border: none; color: #1e90ff; cursor: pointer; font-size: 0.8125rem; padding: 0; text-decoration: none; flex-shrink: 0;">${timestamp}</button>
                  <span style="color: #999;">${escapeHtml(seg.text)}</span>
                </div>`;
              }).join('')}</div>`
            : meta.transcript
              ? `<div class="transcript-text">${escapeHtml(meta.transcript)}</div>`
              : `<div class="empty-state">${meta.processingNote || 'No transcript available for this video.'}</div>`
          }
        </div>

        <div class="tab-pane" id="keyframes-pane" role="tabpanel" aria-labelledby="keyframes-tab">
          ${meta.scenes && meta.scenes.length > 0
            ? `<div style="position: sticky; top: 0; background: var(--bg-secondary); padding: 12px 16px; border-bottom: 1px solid var(--border-light); display: flex; justify-content: space-between; align-items: center; z-index: 10;">
                <h3 style="font-size: 0.75rem; font-weight: 600; color: var(--fg); margin: 0; text-transform: uppercase; letter-spacing: 0.5px;">Scenes (${meta.scenes.length})</h3>
                <div style="display: flex; gap: 6px;">
                  <button class="download-btn" id="capture-scenes-btn" style="padding: 5px 10px; font-size: 0.7rem;" title="Capture screenshots for each scene">
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" style="width: 12px; height: 12px;"><path stroke-linecap="round" stroke-linejoin="round" d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"/><path stroke-linecap="round" stroke-linejoin="round" d="M15 13a3 3 0 11-6 0 3 3 0 016 0z"/></svg>
                    <span id="capture-scenes-text">Capture</span>
                  </button>
                  <button class="download-btn" id="copy-all-scenes-btn" style="padding: 5px 10px; font-size: 0.7rem;" title="Copy all scenes to clipboard">
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" style="width: 12px; height: 12px;"><path stroke-linecap="round" stroke-linejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"/></svg>
                    <span id="copy-all-scenes-text">Copy All</span>
                  </button>
                </div>
              </div>
              <div style="padding: 16px; display: flex; flex-direction: column; gap: 16px;">
                ${meta.scenes.map((scene, idx) => {
                  const startMin = Math.floor(scene.startTime / 60);
                  const startSec = Math.floor(scene.startTime % 60);
                  const endMin = Math.floor(scene.endTime / 60);
                  const endSec = Math.floor(scene.endTime % 60);
                  const startTs = `${startMin}:${startSec.toString().padStart(2, '0')}`;
                  const endTs = `${endMin}:${endSec.toString().padStart(2, '0')}`;
                  return `<div class="scene-card" data-scene-idx="${idx}" data-start="${scene.startTime}" data-end="${scene.endTime}" style="border-radius: 8px; overflow: hidden; background: var(--bg-tertiary); border: 1px solid var(--border-light); transition: border-color 0.2s;">
                    <div class="scene-screenshots" data-scene-idx="${idx}" style="display: flex; gap: 2px; background: var(--bg); min-height: 60px; align-items: center; justify-content: center;">
                      <span style="font-size: 0.7rem; color: var(--fg-tertiary);" class="scene-placeholder" data-scene-idx="${idx}">Click Capture to generate screenshots</span>
                    </div>
                    <div style="padding: 12px;">
                      <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px;">
                        <div style="display: flex; align-items: center; gap: 8px;">
                          <span style="font-size: 0.65rem; font-weight: 600; color: var(--accent); background: rgba(0,112,243,0.1); padding: 2px 6px; border-radius: 3px;">Scene ${idx + 1}</span>
                          <button class="timestamp-btn" data-time="${scene.startTime}" style="background: transparent; border: none; color: #1e90ff; cursor: pointer; font-size: 0.75rem; padding: 0;">${startTs} - ${endTs}</button>
                        </div>
                        <button class="download-btn copy-scene-btn" data-scene-idx="${idx}" style="padding: 3px 8px; font-size: 0.65rem;" title="Copy this scene">
                          <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" style="width: 10px; height: 10px;"><path stroke-linecap="round" stroke-linejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"/></svg>
                          Copy
                        </button>
                      </div>
                      <div style="font-size: 0.8125rem; font-weight: 500; color: var(--fg); margin-bottom: 4px;">${escapeHtml(scene.title)}</div>
                      <div style="font-size: 0.75rem; color: var(--fg-secondary); margin-bottom: 8px;">${escapeHtml(scene.summary)}</div>
                      ${scene.transcriptText ? `<details style="font-size: 0.7rem; color: var(--fg-tertiary);">
                        <summary style="cursor: pointer; color: var(--fg-secondary); user-select: none;">Transcript</summary>
                        <div style="margin-top: 6px; line-height: 1.5; white-space: pre-wrap;">${escapeHtml(scene.transcriptText)}</div>
                      </details>` : ''}
                    </div>
                  </div>`;
                }).join('')}
              </div>`
            : meta.keyframes && meta.keyframes.length > 0
              ? `<div style="padding: 16px; display: flex; flex-direction: column; gap: 16px;">
                  ${meta.keyframes.map((kf, idx) => {
                    const minutes = Math.floor(kf.timestamp / 60);
                    const seconds = Math.floor(kf.timestamp % 60);
                    const timestamp = `${minutes}:${seconds.toString().padStart(2, '0')}`;
                    return `<div class="keyframe-item" data-time="${kf.timestamp}" style="cursor: pointer; border-radius: 8px; overflow: hidden; background: #1a1a1a; transition: background 0.1s;">
                      <img src="${kf.imageData}" alt="Keyframe at ${timestamp}" style="width: 100%; display: block; border-bottom: 1px solid #222;">
                      <div style="padding: 10px;">
                        <div style="font-size: 0.75rem; color: #1e90ff; margin-bottom: 4px;">${timestamp}</div>
                        ${kf.transcriptText ? `<div style="font-size: 0.75rem; color: #999; line-height: 1.4;">${escapeHtml(kf.transcriptText)}</div>` : ''}
                      </div>
                    </div>`;
                  }).join('')}
                </div>`
              : `<div class="empty-state">No scenes detected yet. Process the video to generate scene detection.</div>`
          }
        </div>

        <div class="tab-pane" id="chat-pane" role="tabpanel" aria-labelledby="chat-tab">
          <div class="chat-container">
            <div class="chat-messages" id="chat-messages" aria-live="polite">
              <div class="chat-message assistant">
                <div class="message-bubble">Ask me anything about this video. I have access to the transcript and can help you understand the content.</div>
              </div>
            </div>
            <div class="chat-input-area">
              <form class="chat-form" id="chat-form">
                <label for="chat-input" class="visually-hidden" style="position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0,0,0,0);">Ask about the video</label>
                <textarea class="chat-input" id="chat-input" name="message" placeholder="Ask about the video..." autocomplete="off" rows="1" title="Type message (Enter to send, Shift+Enter for new line, Ctrl+Q to focus)"></textarea>
                <button type="submit" class="chat-submit" id="chat-submit" title="Send message (Enter)">Send</button>
              </form>
            </div>
          </div>
        </div>
      </div>

      <footer class="footer">
        <span>Recorded with <a href="https://github.com/valentinyeo/screencast2-tauri">Screencast2</a></span>
        <div class="theme-menu"><button class="theme-btn" onclick="document.getElementById('theme-dd').classList.toggle('open');event.stopPropagation()" title="Theme">&#9681;</button><div class="theme-dd" id="theme-dd"><button class="theme-opt" data-theme="light" onclick="setTheme('light')"><span class="theme-dot" style="background:#fff"></span>Day</button><button class="theme-opt" data-theme="dark" onclick="setTheme('dark')"><span class="theme-dot" style="background:#2a2a2a"></span>Dark</button><button class="theme-opt" data-theme="black" onclick="setTheme('black')"><span class="theme-dot" style="background:#000"></span>Black</button></div></div>
      </footer>
    </aside>
  </div>

  <script src="https://cdn.plyr.io/3.7.8/plyr.js"></script>
  <script>
    ${admin ? `
    const VIDEO_ID = '${id}';
    const VIDEO_EXT = '${actualVideoKey.endsWith('.mp4') ? 'mp4' : 'webm'}';
    const UPLOAD_SECRET = '${context.env.UPLOAD_SECRET || ''}';

    async function processVideo() {
      if (!confirm('Process this video with AI?')) return;
      const btn = document.getElementById('process-btn');
      btn.textContent = 'Processing...';
      btn.disabled = true;
      try {
        const res = await fetch('/api/process', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + UPLOAD_SECRET },
          body: JSON.stringify({ id: VIDEO_ID, force: true })
        });
        const data = await res.json();
        if (data.success) { btn.textContent = 'Done!'; setTimeout(() => location.reload(), 1500); }
        else { btn.textContent = 'Failed'; alert(data.error || 'Processing failed'); }
      } catch(e) { btn.textContent = 'Error'; alert(e.message); }
    }

    // Versions panel toggle
    const versionsBtn = document.getElementById('versions-btn');
    const versionsPanel = document.getElementById('versions-panel');
    if (versionsBtn && versionsPanel) {
      versionsBtn.addEventListener('click', () => {
        versionsPanel.style.display = versionsPanel.style.display === 'none' ? 'block' : 'none';
      });
    }

    // Revert to version
    document.querySelectorAll('.revert-btn').forEach(btn => {
      btn.addEventListener('click', async function() {
        const version = this.getAttribute('data-version');
        if (!confirm('Switch active version to ' + (version === 'original' ? 'Original' : version) + '? AI metadata will be reprocessed.')) return;
        this.textContent = 'Switching...';
        this.disabled = true;
        try {
          const res = await fetch('/api/admin/revert-video', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: VIDEO_ID, version })
          });
          const data = await res.json();
          if (data.success) { location.reload(); }
          else { this.textContent = 'Failed'; alert(data.error || 'Revert failed'); }
        } catch(e) { this.textContent = 'Error'; alert(e.message); }
      });
    });

    async function deleteVideo() {
      if (!confirm('Delete this video permanently? This cannot be undone.')) return;
      const btn = document.getElementById('delete-btn');
      btn.textContent = 'Deleting...';
      btn.disabled = true;
      try {
        const res = await fetch('/api/admin/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: VIDEO_ID, ext: VIDEO_EXT })
        });
        if (res.ok) { window.location.href = '/admin'; }
        else { btn.textContent = 'Failed'; alert('Delete failed'); }
      } catch(e) { btn.textContent = 'Error'; alert('Error: ' + e.message); }
    }
    ` : ''}

    // Initialize Plyr
    const player = new Plyr('#player', {
      controls: ['play-large', 'play', 'progress', 'current-time', 'mute', 'volume', 'settings', 'fullscreen'],
      settings: ['speed'],
      speed: { selected: 1.3, options: [0.5, 0.75, 1, 1.25, 1.3, 1.5, 2] },
      keyboard: { focused: true, global: false }
    });

    // Tab switching
    const tabs = document.querySelectorAll('.panel-tab');
    const panes = document.querySelectorAll('.tab-pane');

    function switchToTab(tabElement) {
      tabs.forEach(t => {
        t.classList.remove('active');
        t.setAttribute('aria-selected', 'false');
      });
      panes.forEach(p => p.classList.remove('active'));

      tabElement.classList.add('active');
      tabElement.setAttribute('aria-selected', 'true');
      const paneId = tabElement.getAttribute('aria-controls');
      document.getElementById(paneId).classList.add('active');

      // Auto-focus chat input when switching to chat tab
      if (paneId === 'chat-pane') {
        setTimeout(() => {
          const chatInput = document.getElementById('chat-input');
          if (chatInput) chatInput.focus();
        }, 100);
      }
    }

    tabs.forEach(tab => {
      tab.addEventListener('click', () => {
        switchToTab(tab);
      });
    });

    // Timestamp click handlers
    document.querySelectorAll('.timestamp-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const time = parseFloat(btn.getAttribute('data-time'));
        if (player && !isNaN(time)) {
          player.currentTime = time;
          player.play();
        }
      });
    });

    // Keyframe click handlers
    document.querySelectorAll('.keyframe-item').forEach(item => {
      item.addEventListener('click', () => {
        const time = parseFloat(item.getAttribute('data-time'));
        if (player && !isNaN(time)) {
          player.currentTime = time;
          player.play();
        }
      });
    });

    // Chat functionality
    const transcript = '${transcriptJS}';
    const chatMessages = document.getElementById('chat-messages');
    const chatForm = document.getElementById('chat-form');
    const chatInput = document.getElementById('chat-input');
    const chatSubmit = document.getElementById('chat-submit');

    let conversationHistory = [];

    function addMessage(role, content) {
      const msgDiv = document.createElement('div');
      msgDiv.className = 'chat-message ' + role;
      msgDiv.innerHTML = '<div class="message-bubble">' + escapeHtml(content) + '</div>';
      chatMessages.appendChild(msgDiv);
      chatMessages.scrollTop = chatMessages.scrollHeight;
    }

    function addTypingIndicator() {
      const indicator = document.createElement('div');
      indicator.className = 'chat-message assistant';
      indicator.id = 'typing-indicator';
      indicator.innerHTML = '<div class="message-bubble typing-indicator"><span class="typing-dot"></span><span class="typing-dot"></span><span class="typing-dot"></span></div>';
      chatMessages.appendChild(indicator);
      chatMessages.scrollTop = chatMessages.scrollHeight;
    }

    function removeTypingIndicator() {
      const indicator = document.getElementById('typing-indicator');
      if (indicator) indicator.remove();
    }

    function escapeHtml(text) {
      const div = document.createElement('div');
      div.textContent = text;
      return div.innerHTML;
    }

    // Chat input: Enter to send, Shift+Enter for newline
    chatInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        chatForm.dispatchEvent(new Event('submit'));
      }
    });

    chatForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const message = chatInput.value.trim();
      if (!message) return;

      addMessage('user', message);
      chatInput.value = '';
      chatInput.style.height = 'auto'; // Reset height after send
      chatSubmit.disabled = true;
      addTypingIndicator();

      conversationHistory.push({ role: 'user', content: message });

      try {
        const response = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            transcript: transcript,
            messages: conversationHistory
          })
        });

        removeTypingIndicator();

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          addMessage('assistant', errorData.error || 'Sorry, there was an error. Please try again.');
          conversationHistory.pop();
          return;
        }

        const data = await response.json();
        const reply = data.reply || 'Sorry, I could not generate a response.';

        conversationHistory.push({ role: 'assistant', content: reply });
        addMessage('assistant', reply);

      } catch (err) {
        removeTypingIndicator();
        addMessage('assistant', 'Network error. Please check your connection and try again.');
        conversationHistory.pop();
      } finally {
        chatSubmit.disabled = false;
        chatInput.focus();
      }
    });

    // Auto-resize textarea as user types
    chatInput.addEventListener('input', () => {
      chatInput.style.height = 'auto';
      chatInput.style.height = chatInput.scrollHeight + 'px';
    });

    // Global keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      // Ignore shortcuts when typing in chat input (except Ctrl+ shortcuts)
      const isTypingInChat = e.target === chatInput;

      // Spacebar: Play/Pause (Task #41)
      if (e.code === 'Space' && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey && !isTypingInChat) {
        e.preventDefault();
        if (player.paused) {
          player.play();
        } else {
          player.pause();
        }
      }

      // Tab: Cycle through tabs (Task #43)
      if (e.code === 'Tab' && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey && !isTypingInChat) {
        e.preventDefault();
        const tabsArray = Array.from(tabs);
        const currentIndex = tabsArray.findIndex(t => t.classList.contains('active'));
        const nextIndex = (currentIndex + 1) % tabsArray.length;
        switchToTab(tabsArray[nextIndex]);
      }

      // Ctrl+D: Download video (Task #42)
      if (e.ctrlKey && e.key === 'd' && !e.shiftKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        const videoDownloadBtn = document.querySelector('.download-btn[href^="/video/"]');
        if (videoDownloadBtn) {
          videoDownloadBtn.click();
        }
      }

      // Ctrl+Shift+C: Copy transcript to clipboard
      if (e.ctrlKey && e.shiftKey && e.key === 'C' && !e.altKey && !e.metaKey) {
        e.preventDefault();
        const copyTranscriptBtn = document.getElementById('copy-transcript-btn');
        if (copyTranscriptBtn) {
          copyTranscriptBtn.click();
        }
      }

      // Ctrl+T: Download transcript (Task #42)
      if (e.ctrlKey && e.key === 't' && !e.shiftKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        const downloadTranscriptBtn = document.getElementById('download-transcript');
        if (downloadTranscriptBtn) {
          downloadTranscriptBtn.click();
        }
      }

      // Ctrl+Q: Refocus chat input
      if (e.ctrlKey && e.key === 'q') {
        e.preventDefault();
        const chatTab = document.getElementById('chat-tab');
        const chatPane = document.getElementById('chat-pane');

        // Switch to chat tab if not already active
        if (!chatPane.classList.contains('active')) {
          switchToTab(chatTab);
        } else {
          // Already on chat tab, just focus input
          chatInput.focus();
        }
      }

      // Ctrl+Shift+O: Toggle AI chat panel (open/close)
      if (e.ctrlKey && e.shiftKey && e.key === 'O') {
        e.preventDefault();
        const chatTab = document.getElementById('chat-tab');
        const chatPane = document.getElementById('chat-pane');

        if (chatPane.classList.contains('active')) {
          // Chat is open, switch to summary tab
          const summaryTab = document.getElementById('summary-tab');
          switchToTab(summaryTab);
        } else {
          // Chat is closed, open it
          switchToTab(chatTab);
        }
      }
    });

    // Copy transcript to clipboard
    const copyTranscriptBtn = document.getElementById('copy-transcript-btn');
    if (copyTranscriptBtn && transcript) {
      copyTranscriptBtn.addEventListener('click', () => {
        navigator.clipboard.writeText(transcript).then(() => {
          const textSpan = document.getElementById('copy-transcript-text');
          if (textSpan) {
            const originalText = textSpan.textContent;
            textSpan.textContent = 'Copied!';
            setTimeout(() => {
              textSpan.textContent = originalText;
            }, 2000);
          }
        }).catch(err => {
          console.error('Failed to copy transcript:', err);
          alert('Failed to copy transcript to clipboard');
        });
      });
    }

    // Transcript download
    const downloadTranscriptBtn = document.getElementById('download-transcript');
    if (downloadTranscriptBtn && transcript) {
      downloadTranscriptBtn.addEventListener('click', () => {
        const blob = new Blob([transcript], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = '${(meta.filename || id).replace(/'/g, "\\'")}.txt';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      });
    }

    // Scene data and interactions
    const scenes = ${meta.scenes ? JSON.stringify(meta.scenes) : '[]'};

    // Scene card click handlers — seek to scene start
    document.querySelectorAll('.scene-card').forEach(card => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('button') || e.target.closest('a') || e.target.closest('details')) return;
        const startTime = parseFloat(card.getAttribute('data-start'));
        if (player && !isNaN(startTime)) {
          player.currentTime = startTime;
          player.play();
        }
      });
      card.style.cursor = 'pointer';
    });

    // Copy single scene
    document.querySelectorAll('.copy-scene-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.getAttribute('data-scene-idx'));
        const scene = scenes[idx];
        if (!scene) return;

        const fmtTime = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
        const timeRange = fmtTime(scene.startTime) + ' - ' + fmtTime(scene.endTime);

        let text = '## Scene ' + (idx + 1) + ': ' + scene.title + ' (' + timeRange + ')\\n';
        text += 'Summary: ' + scene.summary + '\\n';
        if (scene.transcriptText) text += 'Transcript: "' + scene.transcriptText + '"\\n';
        text += 'Video: https://screencast2.com/${id}';

        navigator.clipboard.writeText(text).then(() => {
          const orig = btn.innerHTML;
          btn.innerHTML = '<span style="color: #22c55e;">Copied!</span>';
          setTimeout(() => { btn.innerHTML = orig; }, 1500);
        });
      });
    });

    // Copy all scenes
    const copyAllBtn = document.getElementById('copy-all-scenes-btn');
    if (copyAllBtn && scenes.length > 0) {
      copyAllBtn.addEventListener('click', () => {
        const fmtTime = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
        let text = '# ' + ${JSON.stringify(meta.filename || id)} + '\\n';
        text += 'Video: https://screencast2.com/${id}\\n\\n';

        scenes.forEach((scene, idx) => {
          const timeRange = fmtTime(scene.startTime) + ' - ' + fmtTime(scene.endTime);
          text += '## Scene ' + (idx + 1) + ': ' + scene.title + ' (' + timeRange + ')\\n';
          text += 'Summary: ' + scene.summary + '\\n';
          if (scene.transcriptText) text += 'Transcript: "' + scene.transcriptText + '"\\n';
          text += '\\n';
        });

        navigator.clipboard.writeText(text).then(() => {
          const textSpan = document.getElementById('copy-all-scenes-text');
          if (textSpan) {
            textSpan.textContent = 'Copied!';
            setTimeout(() => { textSpan.textContent = 'Copy All'; }, 1500);
          }
        });
      });
    }

    // Capture screenshots at scene timestamps using video + canvas
    const captureBtn = document.getElementById('capture-scenes-btn');
    if (captureBtn && scenes.length > 0) {
      captureBtn.addEventListener('click', async () => {
        const textSpan = document.getElementById('capture-scenes-text');
        captureBtn.disabled = true;
        textSpan.textContent = 'Capturing...';

        const videoEl = document.querySelector('video');
        if (!videoEl) { captureBtn.disabled = false; textSpan.textContent = 'Capture'; return; }

        // Wait for video to be loaded enough to seek
        if (videoEl.readyState < 2) {
          await new Promise(resolve => {
            videoEl.addEventListener('loadeddata', resolve, { once: true });
            videoEl.load();
          });
        }

        const wasPlaying = !videoEl.paused;
        if (wasPlaying) videoEl.pause();
        const origTime = videoEl.currentTime;

        for (let i = 0; i < scenes.length; i++) {
          const scene = scenes[i];
          textSpan.textContent = 'Scene ' + (i + 1) + '/' + scenes.length;

          // Capture 2 frames at 25% and 75% through the scene
          const duration = scene.endTime - scene.startTime;
          const times = [
            scene.startTime + duration * 0.25,
            scene.startTime + duration * 0.75
          ];

          const container = document.querySelector('.scene-screenshots[data-scene-idx="' + i + '"]');
          const placeholder = container.querySelector('.scene-placeholder');
          if (placeholder) placeholder.remove();
          container.innerHTML = '';

          for (const t of times) {
            try {
              videoEl.currentTime = t;
              await new Promise(resolve => {
                videoEl.addEventListener('seeked', resolve, { once: true });
              });
              await new Promise(r => setTimeout(r, 50));

              const cvs = document.createElement('canvas');
              cvs.width = videoEl.videoWidth;
              cvs.height = videoEl.videoHeight;
              const cctx = cvs.getContext('2d');
              cctx.drawImage(videoEl, 0, 0);
              const dataUrl = cvs.toDataURL('image/jpeg', 0.7);

              const img = document.createElement('img');
              img.src = dataUrl;
              img.style.cssText = 'flex: 1; height: 80px; object-fit: cover; cursor: pointer;';
              img.title = 'Click to seek to ' + Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
              img.addEventListener('click', (e) => {
                e.stopPropagation();
                player.currentTime = t;
                player.play();
              });
              container.appendChild(img);
            } catch (err) {
              console.error('Failed to capture frame at ' + t + ':', err);
            }
          }
        }

        videoEl.currentTime = origTime;
        if (wasPlaying) videoEl.play();

        captureBtn.disabled = false;
        textSpan.textContent = 'Captured!';
        setTimeout(() => { textSpan.textContent = 'Capture'; }, 2000);
      });
    }

    ${admin ? `
    // Admin button event listeners
    document.getElementById('process-btn').addEventListener('click', processVideo);
    document.getElementById('delete-btn').addEventListener('click', deleteVideo);
    ` : ''}

    // Theme switcher
    (function(){var h=document.documentElement;function g(){var s=localStorage.getItem('sc2-theme');return(s==='light'||s==='dark'||s==='black')?s:'dark'}function a(t){h.classList.remove('light','black');if(t==='light'){h.classList.add('light');h.style.colorScheme='light'}else{if(t==='black')h.classList.add('black');h.style.colorScheme='dark'}document.querySelectorAll('.theme-opt').forEach(function(o){o.classList.toggle('active',o.dataset.theme===t)})}window.setTheme=function(t){localStorage.setItem('sc2-theme',t);a(t);document.querySelectorAll('.theme-dd,.admin-theme-dd').forEach(function(d){d.classList.remove('open')})};document.addEventListener('click',function(e){if(!e.target.closest('.theme-menu')&&!e.target.closest('.admin-theme-menu')){document.querySelectorAll('.theme-dd,.admin-theme-dd').forEach(function(d){d.classList.remove('open')})}});a(g())})();
  </script>
</body>
</html>`;

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html;charset=utf-8',
      'X-Robots-Tag': 'noindex, nofollow',
      'Cache-Control': admin ? 'private, no-store' : 'public, s-maxage=60, stale-while-revalidate=300'
    }
  });
};
