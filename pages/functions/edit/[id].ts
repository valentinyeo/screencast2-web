import { isAdmin } from '../_access';

interface Env {
  VIDEOS: R2Bucket;
  UPLOAD_SECRET: string;
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const id = context.params.id as string;

  if (!id.endsWith('.png')) {
    return new Response('Not a screenshot', { status: 400 });
  }

  const admin = await isAdmin(context.request);
  const url = new URL(context.request.url);
  if (!admin && !url.searchParams.has('login')) {
    return new Response(null, {
      status: 302,
      headers: {
        'Location': `/admin/edit/${id}`,
        'Cache-Control': 'private, no-store'
      }
    });
  }

  const head = await context.env.VIDEOS.head(id);
  if (!head) {
    return new Response('Screenshot not found', { status: 404 });
  }

  const html = `<!DOCTYPE html>
<html lang="en" style="color-scheme: dark;">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>Edit - ${id} - Screencast2</title>
  <style>
    @font-face {
      font-family: 'Geist';
      src: url('https://cdn.vercel.com/fonts/geist/GeistVF.woff2') format('woff2');
      font-weight: 100 900;
      font-display: swap;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { height: 100%; overflow: hidden; }
    body {
      font-family: 'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #000;
      color: #fff;
    }

    .toolbar {
      height: 48px;
      background: #0a0a0a;
      border-bottom: 1px solid #222;
      display: flex;
      align-items: center;
      padding: 0 12px;
      gap: 8px;
      user-select: none;
    }
    .toolbar-group {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .toolbar-sep {
      width: 1px;
      height: 24px;
      background: #333;
      margin: 0 8px;
    }
    .tool-btn {
      padding: 6px 12px;
      font-size: 13px;
      font-family: inherit;
      background: transparent;
      border: 1px solid transparent;
      color: #888;
      border-radius: 6px;
      cursor: pointer;
      transition: color 0.15s, border-color 0.15s, background 0.15s;
    }
    .tool-btn:hover { color: #fff; background: #111; }
    .tool-btn.active { color: #fff; border-color: #0070f3; background: #0a1628; }
    .tool-btn:focus-visible { outline: 2px solid #0070f3; outline-offset: 2px; }

    .swatch {
      width: 22px;
      height: 22px;
      border-radius: 50%;
      border: 2px solid transparent;
      cursor: pointer;
      transition: border-color 0.15s, transform 0.1s;
    }
    .swatch:hover { transform: scale(1.15); }
    .swatch.active { border-color: #fff; }
    .swatch:focus-visible { outline: 2px solid #0070f3; outline-offset: 2px; }

    .width-btn {
      padding: 4px 10px;
      font-size: 12px;
      font-family: inherit;
      background: transparent;
      border: 1px solid transparent;
      color: #666;
      border-radius: 4px;
      cursor: pointer;
      transition: color 0.15s, border-color 0.15s;
    }
    .width-btn:hover { color: #fff; }
    .width-btn.active { color: #fff; border-color: #444; }

    .action-btn {
      padding: 6px 14px;
      font-size: 13px;
      font-family: inherit;
      background: transparent;
      border: 1px solid #333;
      color: #888;
      border-radius: 6px;
      cursor: pointer;
      transition: color 0.15s, background 0.15s, border-color 0.15s;
    }
    .action-btn:hover { color: #fff; background: #111; border-color: #444; }
    .action-btn:focus-visible { outline: 2px solid #0070f3; outline-offset: 2px; }
    .action-btn.primary {
      background: #0070f3;
      border-color: #0070f3;
      color: #fff;
    }
    .action-btn.primary:hover { background: #005cd1; }
    .action-btn.primary:disabled { opacity: 0.4; cursor: not-allowed; }
    .action-btn.danger { color: #ff4444; border-color: #ff4444; }
    .action-btn.danger:hover { background: #ff4444; color: #fff; border-color: #ff4444; }

    .spacer { flex: 1; }

    .canvas-area {
      height: calc(100vh - 48px - 37px);
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      background: #111;
      position: relative;
    }
    .canvas-wrapper {
      position: relative;
      max-width: 100%;
      max-height: 100%;
    }
    .canvas-wrapper canvas {
      position: absolute;
      top: 0;
      left: 0;
    }
    #bgCanvas { position: relative; }
    #drawCanvas { cursor: crosshair; }

    .status {
      position: absolute;
      bottom: 12px;
      left: 50%;
      transform: translateX(-50%);
      padding: 6px 16px;
      background: rgba(0,0,0,0.8);
      border: 1px solid #333;
      border-radius: 6px;
      font-size: 12px;
      color: #888;
      pointer-events: none;
      transition: opacity 0.3s;
    }
    .status.hidden { opacity: 0; }

    .admin-back {
      font-size: 13px;
      color: var(--fg-secondary, #888);
      text-decoration: none;
      padding: 8px 16px;
      display: inline-block;
      transition: color 0.15s;
    }
    .admin-back:hover { color: #fff; }

    .saving-overlay {
      position: fixed;
      inset: 0;
      background: rgba(0,0,0,0.6);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 100;
    }
    .saving-overlay.hidden { display: none; }
    .saving-box {
      padding: 24px 40px;
      background: #0a0a0a;
      border: 1px solid #333;
      border-radius: 8px;
      font-size: 14px;
      color: #fff;
    }
  </style>
</head>
<body>
  <a href="/admin#screenshots" class="admin-back">&larr; Admin</a>
  <div class="toolbar">
    <div class="toolbar-group">
      <button class="tool-btn active" data-tool="arrow" title="Arrow (1)">Arrow</button>
      <button class="tool-btn" data-tool="rect" title="Rectangle (2)">Rect</button>
      <button class="tool-btn" data-tool="pen" title="Freehand (3)">Pen</button>
    </div>

    <div class="toolbar-sep"></div>

    <div class="toolbar-group">
      <div class="swatch active" data-color="#ff3333" style="background:#ff3333;" title="Red"></div>
      <div class="swatch" data-color="#ffcc00" style="background:#ffcc00;" title="Yellow"></div>
      <div class="swatch" data-color="#22c55e" style="background:#22c55e;" title="Green"></div>
      <div class="swatch" data-color="#3b82f6" style="background:#3b82f6;" title="Blue"></div>
      <div class="swatch" data-color="#ffffff" style="background:#ffffff;" title="White"></div>
    </div>

    <div class="toolbar-sep"></div>

    <div class="toolbar-group">
      <button class="width-btn" data-width="2" title="Thin">Thin</button>
      <button class="width-btn active" data-width="4" title="Medium">Med</button>
      <button class="width-btn" data-width="8" title="Thick">Thick</button>
    </div>

    <div class="toolbar-sep"></div>

    <div class="toolbar-group">
      <button class="action-btn" id="undoBtn" title="Undo (Ctrl+Z)">Undo</button>
      <button class="action-btn" id="clearBtn" title="Clear all">Clear</button>
      <button class="action-btn" id="copyBtn" title="Copy to clipboard (Ctrl+C)">Copy</button>
    </div>

    <div class="spacer"></div>

    <div class="toolbar-group">
      <button class="action-btn danger" id="deleteBtn" title="Delete screenshot permanently">Delete</button>
      <button class="action-btn" id="cancelBtn" title="Cancel (Esc)">Cancel</button>
      <button class="action-btn primary" id="saveBtn" title="Save (Ctrl+S) | Save+copy link (Ctrl+Enter) | Save+copy image (Ctrl+Shift+Enter)">Save</button>
    </div>
  </div>

  <div class="canvas-area">
    <div class="canvas-wrapper" id="canvasWrapper">
      <canvas id="bgCanvas"></canvas>
      <canvas id="drawCanvas"></canvas>
    </div>
    <div class="status" id="status">Loading image...</div>
  </div>

  <div class="saving-overlay hidden" id="savingOverlay">
    <div class="saving-box">Saving...</div>
  </div>

  <script>
    const SCREENSHOT_ID = '${id}';
    const bgCanvas = document.getElementById('bgCanvas');
    const drawCanvas = document.getElementById('drawCanvas');
    const bgCtx = bgCanvas.getContext('2d');
    const drawCtx = drawCanvas.getContext('2d');
    const wrapper = document.getElementById('canvasWrapper');
    const status = document.getElementById('status');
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

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      bgCanvas.width = img.naturalWidth;
      bgCanvas.height = img.naturalHeight;
      drawCanvas.width = img.naturalWidth;
      drawCanvas.height = img.naturalHeight;

      bgCtx.drawImage(img, 0, 0);

      fitCanvasToViewport();
      window.addEventListener('resize', fitCanvasToViewport);

      pushUndo();
      setStatus('Ready - draw with ' + currentTool);
      setTimeout(() => status.classList.add('hidden'), 2000);
    };
    img.onerror = () => setStatus('Failed to load image');
    img.src = '/' + SCREENSHOT_ID + '?v=' + Date.now();

    function fitCanvasToViewport() {
      const area = document.querySelector('.canvas-area');
      const areaW = area.clientWidth - 32;
      const areaH = area.clientHeight - 32;
      const imgW = bgCanvas.width;
      const imgH = bgCanvas.height;
      const scale = Math.min(areaW / imgW, areaH / imgH, 1);
      const cssW = Math.floor(imgW * scale);
      const cssH = Math.floor(imgH * scale);
      wrapper.style.width = cssW + 'px';
      wrapper.style.height = cssH + 'px';
      bgCanvas.style.width = cssW + 'px';
      bgCanvas.style.height = cssH + 'px';
      drawCanvas.style.width = cssW + 'px';
      drawCanvas.style.height = cssH + 'px';
    }

    function setStatus(text) {
      status.textContent = text;
      status.classList.remove('hidden');
    }

    function getCanvasCoords(e) {
      const rect = drawCanvas.getBoundingClientRect();
      const scaleX = drawCanvas.width / rect.width;
      const scaleY = drawCanvas.height / rect.height;
      return {
        x: (e.clientX - rect.left) * scaleX,
        y: (e.clientY - rect.top) * scaleY
      };
    }

    function pushUndo() {
      if (undoStack.length >= MAX_UNDO) undoStack.shift();
      undoStack.push(drawCtx.getImageData(0, 0, drawCanvas.width, drawCanvas.height));
    }

    function undo() {
      if (undoStack.length <= 1) return;
      undoStack.pop();
      drawCtx.putImageData(undoStack[undoStack.length - 1], 0, 0);
    }

    function clearAll() {
      drawCtx.clearRect(0, 0, drawCanvas.width, drawCanvas.height);
      pushUndo();
    }

    async function copyToClipboard() {
      const copyBtn = document.getElementById('copyBtn');
      try {
        const outCanvas = document.createElement('canvas');
        outCanvas.width = bgCanvas.width;
        outCanvas.height = bgCanvas.height;
        const outCtx = outCanvas.getContext('2d');
        outCtx.drawImage(bgCanvas, 0, 0);
        outCtx.drawImage(drawCanvas, 0, 0);

        const blob = await new Promise((resolve, reject) => {
          outCanvas.toBlob(b => b ? resolve(b) : reject(new Error('Failed to create blob')), 'image/png');
        });

        await navigator.clipboard.write([
          new ClipboardItem({ 'image/png': blob })
        ]);

        const origText = copyBtn.textContent;
        copyBtn.textContent = 'Copied!';
        copyBtn.style.color = '#22c55e';
        copyBtn.style.borderColor = '#22c55e';
        setTimeout(() => {
          copyBtn.textContent = origText;
          copyBtn.style.color = '';
          copyBtn.style.borderColor = '';
        }, 2000);
      } catch (err) {
        setStatus('Copy failed: ' + err.message);
        setTimeout(() => status.classList.add('hidden'), 3000);
      }
    }

    function drawArrow(ctx, x1, y1, x2, y2, color, width) {
      const headLen = Math.max(width * 4, 16);
      const angle = Math.atan2(y2 - y1, x2 - x1);
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
      ctx.stroke();
    }

    function drawRect(ctx, x1, y1, x2, y2, color, width) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineJoin = 'round';
      ctx.strokeRect(
        Math.min(x1, x2), Math.min(y1, y2),
        Math.abs(x2 - x1), Math.abs(y2 - y1)
      );
    }

    drawCanvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      isDrawing = true;
      const pos = getCanvasCoords(e);
      startX = pos.x;
      startY = pos.y;

      lastSnapshot = drawCtx.getImageData(0, 0, drawCanvas.width, drawCanvas.height);

      if (currentTool === 'pen') {
        penPoints = [pos];
        drawCtx.strokeStyle = currentColor;
        drawCtx.lineWidth = currentWidth;
        drawCtx.lineCap = 'round';
        drawCtx.lineJoin = 'round';
        drawCtx.beginPath();
        drawCtx.moveTo(pos.x, pos.y);
      }

      drawCanvas.setPointerCapture(e.pointerId);
    });

    drawCanvas.addEventListener('pointermove', (e) => {
      if (!isDrawing) return;
      const pos = getCanvasCoords(e);

      if (currentTool === 'pen') {
        drawCtx.lineTo(pos.x, pos.y);
        drawCtx.stroke();
        drawCtx.beginPath();
        drawCtx.moveTo(pos.x, pos.y);
        penPoints.push(pos);
      } else {
        drawCtx.putImageData(lastSnapshot, 0, 0);
        if (currentTool === 'arrow') {
          drawArrow(drawCtx, startX, startY, pos.x, pos.y, currentColor, currentWidth);
        } else if (currentTool === 'rect') {
          drawRect(drawCtx, startX, startY, pos.x, pos.y, currentColor, currentWidth);
        }
      }
    });

    drawCanvas.addEventListener('pointerup', (e) => {
      if (!isDrawing) return;
      isDrawing = false;
      const pos = getCanvasCoords(e);

      if (currentTool === 'pen') {
        drawCtx.beginPath();
      }

      const dx = pos.x - startX;
      const dy = pos.y - startY;
      if (currentTool !== 'pen' && Math.abs(dx) < 2 && Math.abs(dy) < 2) {
        drawCtx.putImageData(lastSnapshot, 0, 0);
        return;
      }

      pushUndo();
      lastSnapshot = null;
    });

    document.querySelectorAll('.tool-btn[data-tool]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tool-btn[data-tool]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        currentTool = btn.dataset.tool;
      });
    });

    document.querySelectorAll('.swatch').forEach(sw => {
      sw.addEventListener('click', () => {
        document.querySelectorAll('.swatch').forEach(s => s.classList.remove('active'));
        sw.classList.add('active');
        currentColor = sw.dataset.color;
      });
    });

    document.querySelectorAll('.width-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.width-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        currentWidth = parseInt(btn.dataset.width);
      });
    });

    document.getElementById('undoBtn').addEventListener('click', undo);
    document.getElementById('clearBtn').addEventListener('click', () => {
      if (confirm('Clear all annotations?')) clearAll();
    });
    document.getElementById('copyBtn').addEventListener('click', copyToClipboard);
    document.getElementById('cancelBtn').addEventListener('click', () => {
      window.location.href = '/admin';
    });

    document.getElementById('deleteBtn').addEventListener('click', async () => {
      if (!confirm('Delete this screenshot permanently? This cannot be undone.')) return;
      const deleteBtn = document.getElementById('deleteBtn');
      deleteBtn.textContent = 'Deleting...';
      deleteBtn.disabled = true;
      try {
        const res = await fetch('/api/admin/delete-screenshots', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids: [SCREENSHOT_ID] })
        });
        if (res.ok) { window.location.href = '/admin'; }
        else { deleteBtn.textContent = 'Failed'; alert('Delete failed'); }
      } catch (e) { deleteBtn.textContent = 'Error'; alert('Error: ' + e.message); }
    });

    document.getElementById('saveBtn').addEventListener('click', () => save('redirect', false));

    if (!window.location.search.includes('login=1')) {
      fetch('/api/admin/ping', { redirect: 'manual' })
        .then((res) => {
          if (res.type === 'opaqueredirect' || res.status === 401) {
            window.location.replace('/admin/edit/' + SCREENSHOT_ID);
          }
        })
        .catch(() => {});
    }

    function refreshAccessInPopup() {
      return new Promise((resolve, reject) => {
        const popup = window.open('/admin/edit/' + SCREENSHOT_ID + '?popup=1', 'sc2-auth', 'width=520,height=680');
        if (!popup) {
          reject(new Error('Popup blocked. Open screencast2.com/admin in a new tab to sign in, then click Save again.'));
          return;
        }
        let settled = false;
        const cleanup = () => {
          window.removeEventListener('message', onMessage);
          clearInterval(timer);
        };
        const onMessage = (event) => {
          if (event.origin !== window.location.origin) return;
          if (event.data && event.data.type === 'sc2-auth-ok') {
            settled = true;
            cleanup();
            resolve(true);
          }
        };
        window.addEventListener('message', onMessage);
        const timer = setInterval(() => {
          if (popup.closed && !settled) {
            settled = true;
            cleanup();
            resolve(true);
          }
        }, 400);
      });
    }

    async function save(afterSave = 'redirect', retried = false) {
      const saveBtn = document.getElementById('saveBtn');
      saveBtn.disabled = true;
      savingOverlay.classList.remove('hidden');

      try {
        const outCanvas = document.createElement('canvas');
        outCanvas.width = bgCanvas.width;
        outCanvas.height = bgCanvas.height;
        const outCtx = outCanvas.getContext('2d');
        outCtx.drawImage(bgCanvas, 0, 0);
        outCtx.drawImage(drawCanvas, 0, 0);

        const blob = await new Promise(resolve => outCanvas.toBlob(resolve, 'image/png'));

        const formData = new FormData();
        formData.append('screenshot', blob, SCREENSHOT_ID);
        formData.append('id', SCREENSHOT_ID);

        const res = await fetch('/api/admin/save-screenshot', {
          method: 'POST',
          body: formData,
          redirect: 'manual'
        });
        if (res.type === 'opaqueredirect' || res.status === 401) {
          if (!retried) {
            savingOverlay.classList.add('hidden');
            await refreshAccessInPopup();
            return save(afterSave, true);
          }
          throw new Error('Sign in at screencast2.com/admin in another tab, then click Save again.');
        }

        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error || 'Save failed');
        }

        savingOverlay.classList.add('hidden');
        saveBtn.disabled = false;

        if (afterSave === 'copyLink') {
          const link = window.location.origin + '/' + SCREENSHOT_ID;
          await navigator.clipboard.writeText(link);
          setStatus('Saved & link copied!');
          status.classList.remove('hidden');
          setTimeout(() => status.classList.add('hidden'), 2500);
        } else if (afterSave === 'copyImage') {
          await navigator.clipboard.write([
            new ClipboardItem({ 'image/png': blob })
          ]);
          setStatus('Saved & image copied!');
          status.classList.remove('hidden');
          setTimeout(() => status.classList.add('hidden'), 2500);
        } else {
          window.location.href = '/admin?saved=' + Date.now();
        }
      } catch (err) {
        alert('Save failed: ' + err.message);
        savingOverlay.classList.add('hidden');
        saveBtn.disabled = false;
      }
    }

    document.addEventListener('keydown', (e) => {
      if (e.ctrlKey && e.key === 'z') {
        e.preventDefault();
        undo();
      }
      if (e.ctrlKey && e.key === 'c') {
        e.preventDefault();
        copyToClipboard();
      }
      if (e.ctrlKey && e.key === 's') {
        e.preventDefault();
        save();
      }
      if (e.ctrlKey && e.key === 'Enter') {
        e.preventDefault();
        if (e.shiftKey) {
          save('copyImage');
        } else {
          save('copyLink');
        }
      }
      if (e.key === 'Escape') {
        window.location.href = '/admin';
      }
      if (e.key === '1') {
        document.querySelector('.tool-btn[data-tool="arrow"]').click();
      }
      if (e.key === '2') {
        document.querySelector('.tool-btn[data-tool="rect"]').click();
      }
      if (e.key === '3') {
        document.querySelector('.tool-btn[data-tool="pen"]').click();
      }
    });
  </script>
</body>
</html>`;

  return new Response(html, {
    headers: { 'Content-Type': 'text/html;charset=utf-8' }
  });
};
