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
      --bg: #111111;
      --bg-secondary: #0a0a0a;
      --bg-tertiary: #1a1a1a;
      --fg: #ffffff;
      --fg-secondary: #888888;
      --fg-tertiary: #666666;
      --border: #333333;
      --border-hover: #444444;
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
        <div class="theme-swatch" style="background:#111111;"></div>
        <div class="theme-name">Dark</div>
        <div class="theme-desc">Dark gray</div>
      </div>
      <div class="theme-card" data-theme="black" onclick="setTheme('black')">
        <div class="theme-swatch" style="background:#000000;"></div>
        <div class="theme-name">AMOLED Black</div>
        <div class="theme-desc">Pure black</div>
      </div>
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
