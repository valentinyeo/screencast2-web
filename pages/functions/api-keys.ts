// Manage API keys via a web UI at /api-keys
// Auth: Cloudflare Access (CF_Authorization cookie with valid email)
// - GET:  renders the key management page
// - POST: creates or revokes keys (action = create | revoke, project = name)

import { createApiKey, revokeApiKey, listApiKeys } from './_api-keys';

interface Env {
  VIDEOS: R2Bucket;
  UPLOAD_SECRET: string;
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

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
}

function renderPage(keys: Array<{ project: string; created: string; revoked?: boolean; lastUsed?: string }>, flash?: { type: string; message: string }): string {
  const flashHtml = flash
    ? `<div class="flash flash-${flash.type}">${esc(flash.message)}</div>`
    : '';

  const keysHtml = keys.length === 0
    ? '<div class="empty">No API keys configured yet.</div>'
    : keys.map(k => {
        const status = k.revoked
          ? '<span class="badge badge-revoked">Revoked</span>'
          : '<span class="badge badge-active">Active</span>';
        const lastUsed = k.lastUsed
          ? `Last used: ${k.lastUsed.slice(0, 10)}`
          : 'Never used';
        return `
          <div class="key-row ${k.revoked ? 'revoked' : ''}">
            <div class="key-info">
              <div class="key-name">${esc(k.project)}</div>
              <div class="key-meta">Created ${k.created.slice(0, 10)} &middot; ${lastUsed}</div>
            </div>
            <div class="key-actions">
              ${status}
              ${k.revoked ? '' : `<form method="POST" style="display:inline" onsubmit="return confirm('Revoke key for &quot;${esc(k.project)}&quot;? This cannot be undone.')">
                <input type="hidden" name="action" value="revoke">
                <input type="hidden" name="project" value="${esc(k.project)}">
                <button class="btn btn-danger btn-sm" type="submit">Revoke</button>
              </form>`}
            </div>
          </div>
        `;
      }).join('\n');

  return `<!DOCTYPE html>
<html lang="en" style="color-scheme: dark;">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>API Keys - Screencast2</title>
  <style>
    @font-face {
      font-family: 'Geist';
      src: url('https://cdn.vercel.com/fonts/geist/GeistVF.woff2') format('woff2');
      font-weight: 100 900;
      font-display: swap;
    }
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
      --success: #22c55e;
      --warning: #f59e0b;
      --danger: #ff4444;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: var(--bg);
      color: var(--fg);
      line-height: 1.5;
      font-size: 14px;
    }
    .container { max-width: 720px; margin: 0 auto; padding: 32px; }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-bottom: 16px;
      margin-bottom: 32px;
      border-bottom: 1px solid var(--border);
    }
    .header h1 { font-size: 20px; font-weight: 600; }
    .header a { font-size: 13px; color: var(--fg-secondary); text-decoration: none; }
    .header a:hover { color: var(--fg); }

    .flash {
      padding: 12px 16px;
      border-radius: 6px;
      margin-bottom: 24px;
      font-size: 13px;
    }
    .flash-success { background: rgba(34, 197, 94, 0.1); border: 1px solid var(--success); color: var(--success); }
    .flash-error { background: rgba(255, 68, 68, 0.1); border: 1px solid var(--danger); color: var(--danger); }

    .new-key-box {
      background: var(--bg-secondary);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 20px;
      margin-bottom: 24px;
    }
    .new-key-box h2 { font-size: 15px; font-weight: 600; margin-bottom: 12px; }

    .form-row {
      display: flex;
      gap: 8px;
      align-items: center;
    }
    .form-row input[type="text"] {
      flex: 1;
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 8px 12px;
      color: var(--fg);
      font-size: 13px;
      font-family: inherit;
      outline: none;
      transition: border-color 200ms;
    }
    .form-row input[type="text"]:focus { border-color: var(--accent); }

    .btn {
      background: var(--border);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 8px 16px;
      font-size: 13px;
      color: var(--fg);
      cursor: pointer;
      font-family: inherit;
      transition: all 200ms;
      white-space: nowrap;
    }
    .btn:hover { background: var(--border-hover); border-color: var(--border-hover); }
    .btn-primary {
      background: #ffffff;
      color: #000000;
      border-color: #ffffff;
    }
    .btn-primary:hover { background: #eaeaea; border-color: #eaeaea; }
    .btn-danger {
      background: transparent;
      border-color: var(--danger);
      color: var(--danger);
    }
    .btn-danger:hover { background: rgba(255, 68, 68, 0.1); }
    .btn-sm { padding: 4px 12px; font-size: 12px; }

    .key-list { margin-top: 24px; }
    .key-list h2 { font-size: 15px; font-weight: 600; margin-bottom: 12px; }

    .key-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 16px;
      background: var(--bg-secondary);
      border: 1px solid var(--border);
      border-radius: 6px;
      margin-bottom: 8px;
      transition: border-color 200ms;
    }
    .key-row:hover { border-color: var(--border-hover); }
    .key-row.revoked { opacity: 0.5; }
    .key-info { flex: 1; min-width: 0; }
    .key-name { font-size: 14px; font-weight: 500; }
    .key-meta { font-size: 12px; color: var(--fg-tertiary); margin-top: 2px; }
    .key-actions { display: flex; gap: 8px; align-items: center; margin-left: 16px; }

    .badge {
      font-size: 11px;
      font-weight: 500;
      padding: 2px 8px;
      border-radius: 4px;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    .badge-active { background: rgba(34, 197, 94, 0.15); color: var(--success); }
    .badge-revoked { background: rgba(255, 68, 68, 0.1); color: var(--danger); }

    .empty {
      text-align: center;
      padding: 48px 16px;
      color: var(--fg-tertiary);
      background: var(--bg-secondary);
      border: 1px dashed var(--border);
      border-radius: 8px;
      font-size: 13px;
    }

    .key-reveal {
      background: var(--bg-tertiary);
      border: 1px solid var(--accent);
      border-radius: 8px;
      padding: 16px;
      margin-bottom: 24px;
    }
    .key-reveal .key-label { font-size: 12px; color: var(--fg-secondary); margin-bottom: 8px; }
    .key-reveal .key-value {
      font-family: 'SF Mono', 'Fira Code', 'Consolas', monospace;
      font-size: 14px;
      color: var(--accent);
      word-break: break-all;
      user-select: all;
      background: var(--bg);
      padding: 10px 12px;
      border-radius: 4px;
      border: 1px solid var(--border);
    }
    .key-reveal .key-warning {
      font-size: 12px;
      color: var(--warning);
      margin-top: 8px;
    }
    .key-reveal .copy-btn {
      margin-top: 8px;
      font-size: 12px;
      padding: 6px 14px;
    }

    @media (max-width: 600px) {
      .container { padding: 16px; }
      .form-row { flex-direction: column; }
      .form-row input[type="text"] { width: 100%; }
      .form-row .btn { width: 100%; }
      .key-row { flex-direction: column; align-items: flex-start; gap: 8px; }
      .key-actions { margin-left: 0; width: 100%; }
      .key-actions form { width: 100%; }
      .key-actions .btn { width: 100%; }
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>API Keys</h1>
      <a href="/admin">&larr; Admin</a>
    </div>

    ${flashHtml}

    <div class="new-key-box">
      <h2>Create New Key</h2>
      <form method="POST" class="form-row" id="create-form">
        <input type="hidden" name="action" value="create">
        <input type="text" name="project" placeholder="Project name (e.g., my-app, docs-site)" required autocomplete="off">
        <button class="btn btn-primary" type="submit">Generate Key</button>
      </form>
    </div>

    <div class="key-list">
      <h2>${keys.length} Key${keys.length !== 1 ? 's' : ''}</h2>
      ${keysHtml}
    </div>
  </div>
</body>
</html>`;
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  if (!isAdmin(context.request)) {
    return new Response('Forbidden', { status: 403 });
  }

  try {
    const keys = await listApiKeys(context.env);
    // Sort: active first, then by created date
    keys.sort((a, b) => {
      if (a.revoked !== b.revoked) return a.revoked ? 1 : -1;
      return new Date(b.created).getTime() - new Date(a.created).getTime();
    });
    return new Response(renderPage(keys), {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' }
    });
  } catch (error) {
    return new Response(renderPage([], { type: 'error', message: String(error) }), {
      status: 500,
      headers: { 'Content-Type': 'text/html; charset=utf-8' }
    });
  }
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  if (!isAdmin(context.request)) {
    return new Response('Forbidden', { status: 403 });
  }

  try {
    const formData = await context.request.formData();
    const action = formData.get('action') as string;
    const project = (formData.get('project') as string || '').trim();

    if (!project) {
      const keys = await listApiKeys(context.env);
      return new Response(renderPage(keys, { type: 'error', message: 'Project name is required.' }), {
        status: 400,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' }
      });
    }

    if (action === 'create') {
      const key = await createApiKey(context.env, project);
      const keys = await listApiKeys(context.env);
      keys.sort((a, b) => {
        if (a.revoked !== b.revoked) return a.revoked ? 1 : -1;
        return new Date(b.created).getTime() - new Date(a.created).getTime();
      });

      // Render with the new key revealed prominently
      const page = renderPage(keys, { type: 'success', message: `Key created for "${project}".` });
      const keyReveal = `
    <div class="key-reveal" id="key-reveal">
      <div class="key-label">API Key for <strong>${esc(project)}</strong> — save this now, it will never be shown again:</div>
      <div class="key-value" id="key-value">${esc(key)}</div>
      <div class="key-warning">⚠️ This key grants upload access to screencast2.com. Treat it like a password.</div>
      <button class="btn btn-primary copy-btn" onclick="navigator.clipboard.writeText('${esc(key)}').then(()=>{this.textContent='Copied!'}).catch(()=>{this.textContent='Failed to copy'})">Copy to Clipboard</button>
    </div>`;

      const bodyEnd = page.lastIndexOf('</body>');
      const finalPage = page.slice(0, bodyEnd) + keyReveal + page.slice(bodyEnd);

      return new Response(finalPage, {
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' }
      });
    }

    if (action === 'revoke') {
      const revoked = await revokeApiKey(context.env, project);
      const keys = await listApiKeys(context.env);
      keys.sort((a, b) => {
        if (a.revoked !== b.revoked) return a.revoked ? 1 : -1;
        return new Date(b.created).getTime() - new Date(a.created).getTime();
      });
      const msg = revoked > 0
        ? `Revoked ${revoked} key(s) for "${project}".`
        : `No active keys found for "${project}".`;
      return new Response(renderPage(keys, { type: 'success', message: msg }), {
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' }
      });
    }

    const keys = await listApiKeys(context.env);
    return new Response(renderPage(keys, { type: 'error', message: 'Invalid action.' }), {
      status: 400,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' }
    });
  } catch (error) {
    const keys = await listApiKeys(context.env);
    return new Response(renderPage(keys, { type: 'error', message: String(error) }), {
      status: 500,
      headers: { 'Content-Type': 'text/html; charset=utf-8' }
    });
  }
};