interface Env {
  VIDEOS: R2Bucket;
  OPENROUTER_KEY?: string;
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const id = context.params.id as string;

  // Fetch metadata
  const metaObj = await context.env.VIDEOS.get(`${id}.json`);
  if (!metaObj) {
    return new Response('Video not found', { status: 404 });
  }

  const meta = await metaObj.json() as {
    filename: string;
    transcript?: string;
    summary?: string;
    date: string;
  };

  // Check if video exists
  const videoKey = `${id}.webm`;
  const videoHead = await context.env.VIDEOS.head(videoKey);

  // Try mp4 if webm doesn't exist
  let actualVideoKey = videoKey;
  if (!videoHead) {
    const mp4Head = await context.env.VIDEOS.head(`${id}.mp4`);
    if (mp4Head) {
      actualVideoKey = `${id}.mp4`;
    }
  }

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
  <meta name="theme-color" content="#0f0f1a">
  <title>${meta.filename} - Screencast 2</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }

    html, body {
      height: 100%;
      overflow: hidden;
    }

    body {
      font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
      background: #0f0f1a;
      color: #e0e0e0;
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
      background: #000;
    }

    .video-wrapper {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #000;
      min-height: 0;
    }

    video {
      max-width: 100%;
      max-height: 100%;
      width: 100%;
      height: auto;
    }

    .video-info {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 10px 16px;
      background: #1a1a2e;
      border-top: 1px solid #2a2a3e;
    }

    .video-info-left {
      min-width: 0;
      flex: 1;
    }

    .video-title {
      font-size: 0.9375rem;
      font-weight: 600;
      color: #fff;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .video-meta {
      font-size: 0.75rem;
      color: #666;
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
      font-weight: 500;
      color: #aaa;
      background: transparent;
      border: 1px solid #3a3a4e;
      border-radius: 4px;
      cursor: pointer;
      text-decoration: none;
      transition: background 0.15s, border-color 0.15s, color 0.15s;
    }

    .download-btn:hover {
      background: #2a2a3e;
      border-color: #4a4a5e;
      color: #fff;
    }

    .download-btn:focus-visible {
      outline: 2px solid #6366f1;
      outline-offset: 2px;
    }

    .download-btn svg {
      width: 14px;
      height: 14px;
      flex-shrink: 0;
    }

    /* Right: Transcript panel */
    .transcript-panel {
      width: 380px;
      flex-shrink: 0;
      display: flex;
      flex-direction: column;
      background: #1a1a2e;
      border-left: 1px solid #2a2a3e;
    }

    .panel-tabs {
      display: flex;
      border-bottom: 1px solid #2a2a3e;
      background: #151525;
    }

    .panel-tab {
      flex: 1;
      padding: 12px 16px;
      font-size: 0.8125rem;
      font-weight: 500;
      color: #888;
      background: none;
      border: none;
      cursor: pointer;
      transition: color 0.15s, background 0.15s;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }

    .panel-tab:hover {
      color: #bbb;
      background: #1a1a2e;
    }

    .panel-tab:focus-visible {
      outline: 2px solid #6366f1;
      outline-offset: -2px;
    }

    .panel-tab.active {
      color: #fff;
      background: #1a1a2e;
      border-bottom: 2px solid #6366f1;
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
      font-size: 0.875rem;
      color: #ccc;
      white-space: pre-wrap;
      word-wrap: break-word;
    }

    .empty-state {
      padding: 40px 20px;
      text-align: center;
      color: #666;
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
      animation: fadeIn 0.2s ease-out;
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
      background: #4f46e5;
      color: #fff;
      margin-left: 40px;
    }

    .chat-message.assistant .message-bubble {
      background: #2a2a3e;
      color: #e0e0e0;
      margin-right: 40px;
    }

    .message-bubble {
      display: inline-block;
      padding: 10px 14px;
      border-radius: 12px;
      font-size: 0.875rem;
      line-height: 1.5;
      max-width: 100%;
      text-align: left;
      word-wrap: break-word;
    }

    .chat-input-area {
      padding: 12px 16px;
      border-top: 1px solid #2a2a3e;
      background: #151525;
    }

    .chat-form {
      display: flex;
      gap: 8px;
    }

    .chat-input {
      flex: 1;
      padding: 10px 14px;
      font-size: 0.875rem;
      color: #fff;
      background: #2a2a3e;
      border: 1px solid #3a3a4e;
      border-radius: 8px;
      outline: none;
      transition: border-color 0.15s;
    }

    .chat-input::placeholder {
      color: #666;
    }

    .chat-input:focus-visible {
      border-color: #6366f1;
      box-shadow: 0 0 0 2px rgba(99, 102, 241, 0.2);
    }

    .chat-submit {
      padding: 10px 16px;
      font-size: 0.875rem;
      font-weight: 500;
      color: #fff;
      background: #4f46e5;
      border: none;
      border-radius: 8px;
      cursor: pointer;
      transition: background 0.15s;
    }

    .chat-submit:hover {
      background: #4338ca;
    }

    .chat-submit:focus-visible {
      outline: 2px solid #6366f1;
      outline-offset: 2px;
    }

    .chat-submit:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    .api-key-prompt {
      padding: 20px;
      text-align: center;
    }

    .api-key-prompt p {
      font-size: 0.875rem;
      color: #888;
      margin-bottom: 12px;
    }

    .api-key-input {
      width: 100%;
      padding: 10px 14px;
      font-size: 0.875rem;
      color: #fff;
      background: #2a2a3e;
      border: 1px solid #3a3a4e;
      border-radius: 8px;
      margin-bottom: 8px;
      outline: none;
    }

    .api-key-input:focus-visible {
      border-color: #6366f1;
      box-shadow: 0 0 0 2px rgba(99, 102, 241, 0.2);
    }

    .api-key-save {
      width: 100%;
      padding: 10px;
      font-size: 0.875rem;
      font-weight: 500;
      color: #fff;
      background: #4f46e5;
      border: none;
      border-radius: 8px;
      cursor: pointer;
    }

    .api-key-save:hover {
      background: #4338ca;
    }

    .api-key-save:focus-visible {
      outline: 2px solid #6366f1;
      outline-offset: 2px;
    }

    .typing-indicator {
      display: inline-flex;
      gap: 4px;
      padding: 12px 14px;
    }

    .typing-dot {
      width: 6px;
      height: 6px;
      background: #666;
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
        border-top: 1px solid #2a2a3e;
      }
    }

    /* Footer */
    .footer {
      padding: 8px 16px;
      text-align: center;
      font-size: 0.75rem;
      color: #555;
      background: #151525;
      border-top: 1px solid #2a2a3e;
    }

    .footer a {
      color: #888;
      text-decoration: none;
    }

    .footer a:hover {
      text-decoration: underline;
    }

    .footer a:focus-visible {
      outline: 2px solid #6366f1;
      outline-offset: 2px;
    }
  </style>
</head>
<body>
  <div class="layout">
    <main class="video-section">
      <div class="video-wrapper">
        <video controls>
          <source src="/video/${id}" type="video/${actualVideoKey.endsWith('.mp4') ? 'mp4' : 'webm'}">
          Your browser does not support the video tag.
        </video>
      </div>
      <div class="video-info">
        <div class="video-info-left">
          <h1 class="video-title">${meta.filename}</h1>
          <div class="video-meta">${new Date(meta.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</div>
        </div>
        <div class="video-actions">
          <a href="/video/${id}?download=${encodeURIComponent(meta.filename)}" class="download-btn" aria-label="Download video">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V3"/></svg>
            Video
          </a>
          ${meta.transcript ? `
          <button type="button" class="download-btn" id="download-transcript" aria-label="Download transcript as text file">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V3"/></svg>
            Transcript
          </button>
          ` : ''}
        </div>
      </div>
    </main>

    <aside class="transcript-panel">
      <nav class="panel-tabs" role="tablist">
        <button class="panel-tab active" role="tab" aria-selected="true" aria-controls="transcript-pane" id="transcript-tab">Transcript</button>
        <button class="panel-tab" role="tab" aria-selected="false" aria-controls="chat-pane" id="chat-tab">Chat</button>
      </nav>

      <div class="panel-content">
        <div class="tab-pane active" id="transcript-pane" role="tabpanel" aria-labelledby="transcript-tab">
          ${meta.transcript
            ? `<div class="transcript-text">${meta.transcript}</div>`
            : `<div class="empty-state">No transcript available for this video.</div>`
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
                <input type="text" class="chat-input" id="chat-input" name="message" placeholder="Ask about the video..." autocomplete="off">
                <button type="submit" class="chat-submit" id="chat-submit">Send</button>
              </form>
            </div>
          </div>
        </div>
      </div>

      <footer class="footer">
        Recorded with <a href="https://github.com/valentinyeo/screencast2-tauri">Screencast 2</a>
      </footer>
    </aside>
  </div>

  <script>
    // Tab switching
    const tabs = document.querySelectorAll('.panel-tab');
    const panes = document.querySelectorAll('.tab-pane');

    tabs.forEach(tab => {
      tab.addEventListener('click', () => {
        tabs.forEach(t => {
          t.classList.remove('active');
          t.setAttribute('aria-selected', 'false');
        });
        panes.forEach(p => p.classList.remove('active'));

        tab.classList.add('active');
        tab.setAttribute('aria-selected', 'true');
        const paneId = tab.getAttribute('aria-controls');
        document.getElementById(paneId).classList.add('active');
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

    chatForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const message = chatInput.value.trim();
      if (!message) return;

      addMessage('user', message);
      chatInput.value = '';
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
