interface Env {
  VIDEOS: R2Bucket;
}

export const onRequestGet: PagesFunction<Env> = async () => {
  const html = `<!DOCTYPE html>
<html lang="en" style="color-scheme: dark;">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Keyboard Shortcuts - Screencast2</title>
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
    .container { max-width: 720px; margin: 0 auto; padding: 24px 32px 64px; }

    .header {
      display: flex;
      align-items: center;
      padding: 12px 0;
      margin-bottom: 32px;
      border-bottom: 1px solid var(--border);
    }
    .header h1 { font-size: 18px; font-weight: 600; }
    .header h1 a { color: var(--fg); text-decoration: none; }
    .header h1 a:hover { color: var(--fg-secondary); }
    .header h1 span { color: var(--fg-tertiary); font-weight: 400; margin: 0 8px; }

    .section { margin-bottom: 40px; }
    .section-title {
      font-size: 13px;
      font-weight: 500;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      color: var(--fg-tertiary);
      margin-bottom: 12px;
      padding-bottom: 8px;
      border-bottom: 1px solid var(--border);
    }

    .shortcut-table { width: 100%; border-collapse: collapse; }
    .shortcut-table tr { border-bottom: 1px solid var(--border); }
    .shortcut-table tr:last-child { border-bottom: none; }
    .shortcut-table td { padding: 8px 0; vertical-align: middle; }
    .shortcut-table td:first-child { width: 180px; }
    .shortcut-table td:last-child { color: var(--fg-secondary); font-size: 14px; }

    kbd {
      display: inline-block;
      padding: 2px 7px;
      font-family: 'Geist Mono', 'SF Mono', monospace;
      font-size: 12px;
      color: var(--fg);
      background: var(--bg-tertiary);
      border: 1px solid var(--border);
      border-radius: 4px;
      line-height: 1.6;
    }
    .key-combo { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
    .key-plus { color: var(--fg-tertiary); font-size: 11px; }

    .page-badge {
      display: inline-block;
      font-size: 11px;
      padding: 1px 6px;
      border-radius: 3px;
      background: var(--bg-tertiary);
      color: var(--fg-tertiary);
      border: 1px solid var(--border);
      margin-left: 8px;
      vertical-align: middle;
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1><a href="/">Screencast2</a><span>/</span>Shortcuts</h1>
    </div>

    <div class="section">
      <div class="section-title">Desktop App (Global Hotkeys)</div>
      <table class="shortcut-table">
        <tr>
          <td><div class="key-combo"><kbd>Ctrl</kbd><span class="key-plus">+</span><kbd>Alt</kbd><span class="key-plus">+</span><kbd>S</kbd></div></td>
          <td>Full screen screenshot &rarr; upload &rarr; open in browser</td>
        </tr>
        <tr>
          <td><div class="key-combo"><kbd>Ctrl</kbd><span class="key-plus">+</span><kbd>Alt</kbd><span class="key-plus">+</span><kbd>W</kbd></div></td>
          <td>Active window screenshot &rarr; upload &rarr; open in browser</td>
        </tr>
        <tr>
          <td><div class="key-combo"><kbd>Ctrl</kbd><span class="key-plus">+</span><kbd>Alt</kbd><span class="key-plus">+</span><kbd>F</kbd></div></td>
          <td>Full screen screenshot &rarr; copy to clipboard</td>
        </tr>
        <tr>
          <td><div class="key-combo"><kbd>Ctrl</kbd><span class="key-plus">+</span><kbd>Alt</kbd><span class="key-plus">+</span><kbd>R</kbd></div></td>
          <td>Start / Stop screen recording</td>
        </tr>
      </table>
    </div>

    <div class="section">
      <div class="section-title">Video Page</div>
      <table class="shortcut-table">
        <tr>
          <td><kbd>Space</kbd></td>
          <td>Play / Pause</td>
        </tr>
        <tr>
          <td><kbd>Tab</kbd></td>
          <td>Cycle through tabs</td>
        </tr>
        <tr>
          <td><div class="key-combo"><kbd>Ctrl</kbd><span class="key-plus">+</span><kbd>D</kbd></div></td>
          <td>Download video</td>
        </tr>
        <tr>
          <td><div class="key-combo"><kbd>Ctrl</kbd><span class="key-plus">+</span><kbd>T</kbd></div></td>
          <td>Download transcript</td>
        </tr>
        <tr>
          <td><div class="key-combo"><kbd>Ctrl</kbd><span class="key-plus">+</span><kbd>Shift</kbd><span class="key-plus">+</span><kbd>C</kbd></div></td>
          <td>Copy transcript to clipboard</td>
        </tr>
        <tr>
          <td><div class="key-combo"><kbd>Ctrl</kbd><span class="key-plus">+</span><kbd>Q</kbd></div></td>
          <td>Focus AI chat input</td>
        </tr>
        <tr>
          <td><div class="key-combo"><kbd>Ctrl</kbd><span class="key-plus">+</span><kbd>Shift</kbd><span class="key-plus">+</span><kbd>O</kbd></div></td>
          <td>Toggle AI chat panel</td>
        </tr>
        <tr>
          <td><kbd>Enter</kbd></td>
          <td>Send chat message</td>
        </tr>
        <tr>
          <td><div class="key-combo"><kbd>Shift</kbd><span class="key-plus">+</span><kbd>Enter</kbd></div></td>
          <td>New line in chat</td>
        </tr>
      </table>
    </div>

    <div class="section">
      <div class="section-title">Video Editor</div>
      <table class="shortcut-table">
        <tr>
          <td><kbd>Space</kbd></td>
          <td>Play / Pause</td>
        </tr>
        <tr>
          <td><kbd>I</kbd></td>
          <td>Set cut start point</td>
        </tr>
        <tr>
          <td><kbd>O</kbd></td>
          <td>Set cut end point</td>
        </tr>
        <tr>
          <td><kbd>Delete</kbd></td>
          <td>Remove selected cut</td>
        </tr>
        <tr>
          <td><kbd>&larr;</kbd></td>
          <td>Seek back 1 second</td>
        </tr>
        <tr>
          <td><kbd>&rarr;</kbd></td>
          <td>Seek forward 1 second</td>
        </tr>
        <tr>
          <td><div class="key-combo"><kbd>Shift</kbd><span class="key-plus">+</span><kbd>&larr;</kbd></div></td>
          <td>Seek back 5 seconds</td>
        </tr>
        <tr>
          <td><div class="key-combo"><kbd>Shift</kbd><span class="key-plus">+</span><kbd>&rarr;</kbd></div></td>
          <td>Seek forward 5 seconds</td>
        </tr>
        <tr>
          <td><div class="key-combo"><kbd>Ctrl</kbd><span class="key-plus">+</span><kbd>Z</kbd></div></td>
          <td>Undo last cut</td>
        </tr>
        <tr>
          <td><div class="key-combo"><kbd>Ctrl</kbd><span class="key-plus">+</span><kbd>S</kbd></div></td>
          <td>Export / save video</td>
        </tr>
        <tr>
          <td><kbd>?</kbd></td>
          <td>Toggle shortcuts help panel</td>
        </tr>
        <tr>
          <td><kbd>Esc</kbd></td>
          <td>Close panel / cancel</td>
        </tr>
      </table>
    </div>

    <div class="section">
      <div class="section-title">Screenshot Editor</div>
      <table class="shortcut-table">
        <tr>
          <td><kbd>1</kbd></td>
          <td>Arrow tool</td>
        </tr>
        <tr>
          <td><kbd>2</kbd></td>
          <td>Rectangle tool</td>
        </tr>
        <tr>
          <td><kbd>3</kbd></td>
          <td>Pen tool</td>
        </tr>
        <tr>
          <td><div class="key-combo"><kbd>Ctrl</kbd><span class="key-plus">+</span><kbd>Z</kbd></div></td>
          <td>Undo</td>
        </tr>
        <tr>
          <td><div class="key-combo"><kbd>Ctrl</kbd><span class="key-plus">+</span><kbd>C</kbd></div></td>
          <td>Copy to clipboard</td>
        </tr>
        <tr>
          <td><div class="key-combo"><kbd>Ctrl</kbd><span class="key-plus">+</span><kbd>S</kbd></div></td>
          <td>Save</td>
        </tr>
        <tr>
          <td><kbd>Esc</kbd></td>
          <td>Exit editor</td>
        </tr>
      </table>
    </div>

    <div class="section">
      <div class="section-title">Video Page &mdash; Annotation Tools</div>
      <table class="shortcut-table">
        <tr>
          <td><kbd>1</kbd></td>
          <td>Arrow tool</td>
        </tr>
        <tr>
          <td><kbd>2</kbd></td>
          <td>Rectangle tool</td>
        </tr>
        <tr>
          <td><kbd>3</kbd></td>
          <td>Pen tool</td>
        </tr>
        <tr>
          <td><kbd>4</kbd></td>
          <td>Crop tool</td>
        </tr>
        <tr>
          <td><div class="key-combo"><kbd>Ctrl</kbd><span class="key-plus">+</span><kbd>Z</kbd></div></td>
          <td>Undo annotation</td>
        </tr>
        <tr>
          <td><div class="key-combo"><kbd>Ctrl</kbd><span class="key-plus">+</span><kbd>S</kbd></div></td>
          <td>Save annotation</td>
        </tr>
      </table>
    </div>
  </div>
</body>
</html>`;

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html;charset=utf-8',
      'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
    }
  });
};
