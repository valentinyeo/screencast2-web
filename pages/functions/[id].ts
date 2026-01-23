interface Env {
  VIDEOS: R2Bucket;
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
      padding: 16px 20px;
      background: #1a1a2e;
      border-top: 1px solid #2a2a3e;
    }

    .video-title {
      font-size: 1.125rem;
      font-weight: 600;
      color: #fff;
      margin-bottom: 4px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .video-meta {
      font-size: 0.8125rem;
      color: #888;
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
        <h1 class="video-title">${meta.filename}</h1>
        <div class="video-meta">${new Date(meta.date).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })} at ${new Date(meta.date).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</div>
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
              <div id="api-key-section" style="display: none;">
                <div class="api-key-prompt">
                  <p>Enter your OpenAI API key to enable chat:</p>
                  <input type="password" class="api-key-input" id="api-key-input" placeholder="sk-..." autocomplete="off">
                  <button class="api-key-save" id="save-api-key">Save Key</button>
                </div>
              </div>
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
    const apiKeySection = document.getElementById('api-key-section');
    const apiKeyInput = document.getElementById('api-key-input');
    const saveApiKeyBtn = document.getElementById('save-api-key');

    let apiKey = localStorage.getItem('sc2-viewer-apikey') || '';
    let conversationHistory = [];

    function checkApiKey() {
      if (!apiKey) {
        apiKeySection.style.display = 'block';
        chatForm.style.display = 'none';
      } else {
        apiKeySection.style.display = 'none';
        chatForm.style.display = 'flex';
      }
    }

    checkApiKey();

    saveApiKeyBtn.addEventListener('click', () => {
      const key = apiKeyInput.value.trim();
      if (key) {
        apiKey = key;
        localStorage.setItem('sc2-viewer-apikey', key);
        checkApiKey();
      }
    });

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
      if (!message || !apiKey) return;

      addMessage('user', message);
      chatInput.value = '';
      chatSubmit.disabled = true;
      addTypingIndicator();

      conversationHistory.push({ role: 'user', content: message });

      try {
        const response = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + apiKey
          },
          body: JSON.stringify({
            model: 'gpt-4o-mini',
            messages: [
              {
                role: 'system',
                content: 'You are a helpful assistant that answers questions about a video based on its transcript. Be concise and helpful. Here is the transcript:\\n\\n' + transcript
              },
              ...conversationHistory
            ],
            max_tokens: 500
          })
        });

        removeTypingIndicator();

        if (!response.ok) {
          if (response.status === 401) {
            localStorage.removeItem('sc2-viewer-apikey');
            apiKey = '';
            checkApiKey();
            addMessage('assistant', 'Invalid API key. Please enter a valid OpenAI API key.');
          } else {
            addMessage('assistant', 'Sorry, there was an error. Please try again.');
          }
          conversationHistory.pop();
          return;
        }

        const data = await response.json();
        const reply = data.choices[0]?.message?.content || 'Sorry, I could not generate a response.';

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
