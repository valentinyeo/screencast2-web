interface Env {
  VIDEOS: R2Bucket;
}

function isAdmin(request: Request): boolean {
  try {
    const cookie = request.headers.get('cookie') || '';
    const match = cookie.match(/CF_Authorization=([^;]+)/);
    if (!match) return false;
    const payload = JSON.parse(atob(match[1].split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return !!payload.email;
  } catch { return false; }
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  if (!isAdmin(context.request)) {
    return new Response('Forbidden', { status: 403 });
  }

  const html = `<!DOCTYPE html>
<html lang="en" style="color-scheme: dark;">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>Settings - Screencast2</title>
  <style>
    @font-face {
      font-family: 'Geist';
      src: url('https://cdn.vercel.com/fonts/geist/GeistVF.woff2') format('woff2');
      font-weight: 100 900;
      font-display: swap;
    }
    :root {
      --bg: #1c1c1c;
      --bg-secondary: #161616;
      --bg-tertiary: #262626;
      --fg: #ffffff;
      --fg-secondary: #888888;
      --fg-tertiary: #666666;
      --border: #383838;
      --border-hover: #505050;
      --accent: #0070f3;
    }
    :root.light {
      --bg: #ffffff;
      --bg-secondary: #fafafa;
      --bg-tertiary: #f5f5f5;
      --fg: #000000;
      --fg-secondary: #666666;
      --fg-tertiary: #888888;
      --border: #eaeaea;
      --border-hover: #ccc;
    }
    :root.black {
      --bg: #000000;
      --bg-secondary: #000000;
      --bg-tertiary: #111111;
      --fg: #ffffff;
      --fg-secondary: #888888;
      --fg-tertiary: #666666;
      --border: #222222;
      --border-hover: #444444;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: var(--bg);
      color: var(--fg);
      line-height: 1.5;
    }
    .container { max-width: 600px; margin: 0 auto; padding: 24px 32px; }
    .header {
      display: flex;
      align-items: center;
      gap: 16px;
      padding: 12px 0;
      margin-bottom: 32px;
      border-bottom: 1px solid var(--border);
    }
    .header a {
      font-size: 13px;
      color: var(--fg-secondary);
      text-decoration: none;
      transition: color 0.2s;
    }
    .header a:hover { color: var(--fg); }
    .header h1 { font-size: 18px; font-weight: 600; }
    .section-label {
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      color: var(--fg-tertiary);
      margin-bottom: 12px;
    }
    .theme-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 12px;
    }
    .theme-card {
      border: 2px solid var(--border);
      border-radius: 8px;
      padding: 16px;
      cursor: pointer;
      transition: border-color 0.2s;
      text-align: center;
    }
    .theme-card:hover { border-color: var(--border-hover); }
    .theme-card.active { border-color: var(--accent); }
    .theme-swatch {
      width: 100%;
      height: 48px;
      border-radius: 6px;
      margin-bottom: 10px;
      border: 1px solid rgba(128,128,128,0.2);
    }
    .theme-name {
      font-size: 14px;
      font-weight: 500;
      margin-bottom: 2px;
    }
    .theme-desc {
      font-size: 11px;
      color: var(--fg-tertiary);
    }

    .divider { height: 1px; background: var(--border); margin: 32px 0; }

    .shortcuts-group { margin-bottom: 28px; }
    .shortcuts-group:last-child { margin-bottom: 0; }
    .shortcuts-group-title {
      font-size: 14px;
      font-weight: 500;
      margin-bottom: 8px;
    }
    .shortcut-table { width: 100%; border-collapse: collapse; }
    .shortcut-table tr { border-bottom: 1px solid var(--border); }
    .shortcut-table tr:last-child { border-bottom: none; }
    .shortcut-table td { padding: 7px 0; vertical-align: middle; font-size: 14px; }
    .shortcut-table td:first-child { width: 180px; }
    .shortcut-table td:last-child { color: var(--fg-secondary); }

    kbd {
      display: inline-block;
      padding: 2px 6px;
      font-family: 'Geist Mono', 'SF Mono', monospace;
      font-size: 12px;
      color: var(--fg);
      background: var(--bg-tertiary);
      border: 1px solid var(--border);
      border-radius: 4px;
      line-height: 1.6;
    }
    .kc { display: inline-flex; align-items: center; gap: 3px; }
    .kp { color: var(--fg-tertiary); font-size: 11px; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <a href="/admin">&larr; Admin</a>
      <h1>Settings</h1>
    </div>
    <div class="section-label">Theme</div>
    <div class="theme-grid">
      <div class="theme-card" data-theme="light" onclick="setTheme('light')">
        <div class="theme-swatch" style="background:#ffffff;"></div>
        <div class="theme-name">Day</div>
        <div class="theme-desc">Light background</div>
      </div>
      <div class="theme-card" data-theme="dark" onclick="setTheme('dark')">
        <div class="theme-swatch" style="background:#1c1c1c;"></div>
        <div class="theme-name">Dark</div>
        <div class="theme-desc">Dark gray</div>
      </div>
      <div class="theme-card" data-theme="black" onclick="setTheme('black')">
        <div class="theme-swatch" style="background:#000000;"></div>
        <div class="theme-name">AMOLED Black</div>
        <div class="theme-desc">Pure black</div>
      </div>
    </div>

    <div class="divider"></div>
    <div class="section-label">Keyboard Shortcuts</div>

    <div class="shortcuts-group">
      <div class="shortcuts-group-title">Desktop App</div>
      <table class="shortcut-table">
        <tr><td><div class="kc"><kbd>Ctrl</kbd><span class="kp">+</span><kbd>Alt</kbd><span class="kp">+</span><kbd>S</kbd></div></td><td>Full screen screenshot</td></tr>
        <tr><td><div class="kc"><kbd>Ctrl</kbd><span class="kp">+</span><kbd>Alt</kbd><span class="kp">+</span><kbd>W</kbd></div></td><td>Active window screenshot</td></tr>
        <tr><td><div class="kc"><kbd>Ctrl</kbd><span class="kp">+</span><kbd>Alt</kbd><span class="kp">+</span><kbd>F</kbd></div></td><td>Screenshot to clipboard</td></tr>
        <tr><td><div class="kc"><kbd>Ctrl</kbd><span class="kp">+</span><kbd>Alt</kbd><span class="kp">+</span><kbd>R</kbd></div></td><td>Start / Stop recording</td></tr>
      </table>
    </div>

    <div class="shortcuts-group">
      <div class="shortcuts-group-title">Video Page</div>
      <table class="shortcut-table">
        <tr><td><kbd>Space</kbd></td><td>Play / Pause</td></tr>
        <tr><td><kbd>Tab</kbd></td><td>Cycle tabs</td></tr>
        <tr><td><div class="kc"><kbd>Ctrl</kbd><span class="kp">+</span><kbd>D</kbd></div></td><td>Download video</td></tr>
        <tr><td><div class="kc"><kbd>Ctrl</kbd><span class="kp">+</span><kbd>T</kbd></div></td><td>Download transcript</td></tr>
        <tr><td><div class="kc"><kbd>Ctrl</kbd><span class="kp">+</span><kbd>Shift</kbd><span class="kp">+</span><kbd>C</kbd></div></td><td>Copy transcript</td></tr>
        <tr><td><div class="kc"><kbd>Ctrl</kbd><span class="kp">+</span><kbd>Q</kbd></div></td><td>Focus chat input</td></tr>
        <tr><td><div class="kc"><kbd>Ctrl</kbd><span class="kp">+</span><kbd>Shift</kbd><span class="kp">+</span><kbd>O</kbd></div></td><td>Toggle AI chat panel</td></tr>
      </table>
    </div>

    <div class="shortcuts-group">
      <div class="shortcuts-group-title">Video Editor</div>
      <table class="shortcut-table">
        <tr><td><kbd>Space</kbd></td><td>Play / Pause</td></tr>
        <tr><td><kbd>I</kbd></td><td>Set cut start</td></tr>
        <tr><td><kbd>O</kbd></td><td>Set cut end</td></tr>
        <tr><td><kbd>Delete</kbd></td><td>Remove selected cut</td></tr>
        <tr><td><kbd>&larr;</kbd> / <kbd>&rarr;</kbd></td><td>Seek &plusmn;1s</td></tr>
        <tr><td><div class="kc"><kbd>Shift</kbd><span class="kp">+</span><kbd>&larr;</kbd> / <kbd>&rarr;</kbd></div></td><td>Seek &plusmn;5s</td></tr>
        <tr><td><div class="kc"><kbd>Ctrl</kbd><span class="kp">+</span><kbd>Z</kbd></div></td><td>Undo cut</td></tr>
        <tr><td><div class="kc"><kbd>Ctrl</kbd><span class="kp">+</span><kbd>S</kbd></div></td><td>Export video</td></tr>
        <tr><td><kbd>?</kbd></td><td>Toggle help panel</td></tr>
      </table>
    </div>

    <div class="shortcuts-group">
      <div class="shortcuts-group-title">Screenshot Editor</div>
      <table class="shortcut-table">
        <tr><td><kbd>1</kbd> / <kbd>2</kbd> / <kbd>3</kbd></td><td>Arrow / Rectangle / Pen tool</td></tr>
        <tr><td><div class="kc"><kbd>Ctrl</kbd><span class="kp">+</span><kbd>Z</kbd></div></td><td>Undo</td></tr>
        <tr><td><div class="kc"><kbd>Ctrl</kbd><span class="kp">+</span><kbd>C</kbd></div></td><td>Copy to clipboard</td></tr>
        <tr><td><div class="kc"><kbd>Ctrl</kbd><span class="kp">+</span><kbd>S</kbd></div></td><td>Save</td></tr>
        <tr><td><kbd>Esc</kbd></td><td>Exit editor</td></tr>
      </table>
    </div>
  </div>
  <script>
    const html = document.documentElement;

    function getTheme() {
      const saved = localStorage.getItem('sc2-theme');
      if (saved === 'light' || saved === 'dark' || saved === 'black') return saved;
      return 'dark';
    }

    function applyTheme(theme) {
      html.classList.remove('light', 'dark', 'black');
      if (theme === 'light') {
        html.classList.add('light');
        html.style.colorScheme = 'light';
      } else if (theme === 'black') {
        html.classList.add('black');
        html.style.colorScheme = 'dark';
      } else {
        html.style.colorScheme = 'dark';
      }
      document.querySelectorAll('.theme-card').forEach(c => {
        c.classList.toggle('active', c.dataset.theme === theme);
      });
    }

    function setTheme(theme) {
      localStorage.setItem('sc2-theme', theme);
      applyTheme(theme);
    }

    applyTheme(getTheme());
  </script>
</body>
</html>`;

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html;charset=utf-8',
      'Cache-Control': 'private, no-store',
    }
  });
};
