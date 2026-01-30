interface Env {
  VIDEOS: R2Bucket;
  OPENROUTER_KEY?: string;
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const id = context.params.id as string;

  // Check if requesting a screenshot (direct PNG file)
  if (id.endsWith('.png')) {
    // Strip .png suffix to get the base ID for R2 lookup
    const screenshotKey = id;
    const screenshot = await context.env.VIDEOS.get(screenshotKey);
    if (!screenshot) {
      return new Response('Screenshot not found', { status: 404 });
    }
    // Use shorter cache + stale-while-revalidate to support edited screenshots
    // CDN caches for 1 hour, but serves stale content while revalidating
    // Browser respects ?v= query param for cache busting on edits
    return new Response(screenshot.body, {
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400'
      }
    });
  }

  // Fetch metadata
  const metaObj = await context.env.VIDEOS.get(`${id}.json`);
  if (!metaObj) {
    return new Response('Video not found', { status: 404 });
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

  const meta = await metaObj.json() as {
    filename: string;
    transcript?: string;
    summary?: string;
    date: string;
    transcriptSegments?: TranscriptSegment[];
    keyframes?: Keyframe[];
  };

  // Check if video exists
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
  <title>${meta.filename} - Screencast2</title>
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

    /* Theme CSS Variables */
    :root {
      --bg: #000000;
      --bg-secondary: #0a0a0a;
      --bg-tertiary: #111111;
      --fg: #ffffff;
      --fg-secondary: #888888;
      --fg-tertiary: #666666;
      --border: #333333;
      --border-light: #222222;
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

    /* Timestamp button hover */
    .timestamp-btn:hover {
      text-decoration: underline;
    }

    .video-info {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 10px 16px;
      background: var(--bg-secondary);
      border-top: 1px solid var(--border-light);
    }

    .video-info-left {
      min-width: 0;
      flex: 1;
    }

    .video-title {
      font-size: 0.875rem;
      font-weight: 500;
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

    /* Theme toggle button */
    .theme-toggle {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      padding: 0;
      background: transparent;
      border: 1px solid var(--border);
      border-radius: 4px;
      color: var(--fg-secondary);
      cursor: pointer;
      transition: background 0.1s, color 0.1s;
    }

    .theme-toggle:hover {
      background: var(--bg-tertiary);
      color: var(--fg);
    }

    .theme-toggle svg {
      width: 16px;
      height: 16px;
    }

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
  </style>
</head>
<body>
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
          <h1 class="video-title">${meta.filename}</h1>
          <div class="video-meta">${new Date(meta.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}${fileSize ? ` • ${fileSize}` : ''}</div>
        </div>
        <div class="video-actions">
          <a href="/video/${id}?download=${encodeURIComponent(meta.filename)}" class="download-btn" aria-label="Download video (Ctrl+D)" title="Download Video (Ctrl+D)">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V3"/></svg>
            Video <span style="opacity: 0.5; font-size: 0.65rem;">(Ctrl+D)</span>
          </a>
          ${meta.transcript ? `
          <button type="button" class="download-btn" id="download-transcript" aria-label="Download transcript as text file (Ctrl+T)" title="Download Transcript (Ctrl+T)">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V3"/></svg>
            Transcript <span style="opacity: 0.5; font-size: 0.65rem;">(Ctrl+T)</span>
          </button>
          ` : ''}
        </div>
      </div>
    </main>

    <aside class="transcript-panel">
      <nav class="panel-tabs" role="tablist">
        <button class="panel-tab active" role="tab" aria-selected="true" aria-controls="summary-pane" id="summary-tab" title="Summary (Tab to cycle)">Summary</button>
        <button class="panel-tab" role="tab" aria-selected="false" aria-controls="transcript-pane" id="transcript-tab" title="Transcript (Tab to cycle)">Transcript</button>
        <button class="panel-tab" role="tab" aria-selected="false" aria-controls="keyframes-pane" id="keyframes-tab" title="Keyframes (Tab to cycle)">Keyframes</button>
        <button class="panel-tab" role="tab" aria-selected="false" aria-controls="chat-pane" id="chat-tab" title="Chat (Tab to cycle, Ctrl+Shift+O to toggle)">Chat</button>
      </nav>

      <div class="panel-content">
        <div class="tab-pane active" id="summary-pane" role="tabpanel" aria-labelledby="summary-tab">
          ${meta.summary
            ? `<div class="transcript-text" style="line-height: 1.6;">${meta.summary}</div>`
            : `<div class="empty-state">No summary available for this video.</div>`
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
              : `<div class="empty-state">No transcript available for this video.</div>`
          }
        </div>

        <div class="tab-pane" id="keyframes-pane" role="tabpanel" aria-labelledby="keyframes-tab">
          ${meta.keyframes && meta.keyframes.length > 0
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
            : `<div class="empty-state">No keyframes available for this video.</div>`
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
        <button type="button" class="theme-toggle" id="theme-toggle" aria-label="Toggle theme" title="Toggle theme">
          <svg id="theme-icon-sun" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" style="display: none;">
            <circle cx="12" cy="12" r="5"></circle>
            <path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"></path>
          </svg>
          <svg id="theme-icon-moon" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
            <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
          </svg>
        </button>
      </footer>
    </aside>
  </div>

  <script src="https://cdn.plyr.io/3.7.8/plyr.js"></script>
  <script>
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
        a.download = '${meta.filename.replace(/'/g, "\\'")}.txt';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      });
    }

    // Theme toggle functionality
    const themeToggle = document.getElementById('theme-toggle');
    const sunIcon = document.getElementById('theme-icon-sun');
    const moonIcon = document.getElementById('theme-icon-moon');
    const html = document.documentElement;

    // Get saved theme or check system preference
    function getInitialTheme() {
      const saved = localStorage.getItem('sc2-theme');
      if (saved === 'light' || saved === 'dark') return saved;
      return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    }

    // Apply theme
    function applyTheme(theme) {
      if (theme === 'light') {
        html.classList.add('light');
        html.style.colorScheme = 'light';
        sunIcon.style.display = 'none';
        moonIcon.style.display = 'block';
      } else {
        html.classList.remove('light');
        html.style.colorScheme = 'dark';
        sunIcon.style.display = 'block';
        moonIcon.style.display = 'none';
      }
    }

    // Initialize theme
    applyTheme(getInitialTheme());

    // Toggle theme on click
    themeToggle.addEventListener('click', () => {
      const currentTheme = html.classList.contains('light') ? 'light' : 'dark';
      const newTheme = currentTheme === 'light' ? 'dark' : 'light';
      localStorage.setItem('sc2-theme', newTheme);
      applyTheme(newTheme);
    });
  </script>
</body>
</html>`;

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html;charset=utf-8',
      'X-Robots-Tag': 'noindex, nofollow'
    }
  });
};
