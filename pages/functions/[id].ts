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
  const videoUrl = videoHead ? `/video/${id}` : null;

  // Try mp4 if webm doesn't exist
  let actualVideoKey = videoKey;
  if (!videoHead) {
    const mp4Head = await context.env.VIDEOS.head(`${id}.mp4`);
    if (mp4Head) {
      actualVideoKey = `${id}.mp4`;
    }
  }

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>${meta.filename} - Screencast 2</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: 'Segoe UI', system-ui, sans-serif;
      background: #1a1a2e;
      color: #e0e0e0;
      margin: 0;
      padding: 20px;
      line-height: 1.6;
    }
    .container {
      max-width: 900px;
      margin: 0 auto;
    }
    h1 {
      font-size: 1.5rem;
      margin: 0 0 20px 0;
      color: #fff;
    }
    .video-container {
      background: #000;
      border-radius: 12px;
      overflow: hidden;
      margin-bottom: 24px;
    }
    video {
      width: 100%;
      display: block;
    }
    .meta {
      color: #888;
      font-size: 0.875rem;
      margin-bottom: 24px;
    }
    .section {
      background: #2c2c2c;
      border-radius: 12px;
      padding: 20px;
      margin-bottom: 16px;
    }
    .section-title {
      font-size: 0.875rem;
      font-weight: 600;
      color: #888;
      margin: 0 0 12px 0;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    .section-content {
      color: #ccc;
      white-space: pre-wrap;
    }
    .footer {
      text-align: center;
      color: #666;
      font-size: 0.75rem;
      margin-top: 40px;
    }
    .footer a {
      color: #888;
    }
  </style>
</head>
<body>
  <div class="container">
    <h1>${meta.filename}</h1>

    <div class="video-container">
      <video controls>
        <source src="/video/${id}" type="video/${actualVideoKey.endsWith('.mp4') ? 'mp4' : 'webm'}">
        Your browser does not support the video tag.
      </video>
    </div>

    <div class="meta">
      ${new Date(meta.date).toLocaleDateString()} ${new Date(meta.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
    </div>

    ${meta.summary ? `
    <div class="section">
      <h2 class="section-title">Summary</h2>
      <div class="section-content">${meta.summary}</div>
    </div>
    ` : ''}

    ${meta.transcript ? `
    <div class="section">
      <h2 class="section-title">Transcript</h2>
      <div class="section-content">${meta.transcript}</div>
    </div>
    ` : ''}

    <div class="footer">
      Recorded with <a href="https://github.com/valentinyeo/screencast2-tauri">Screencast 2</a>
    </div>
  </div>
</body>
</html>`;

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html;charset=utf-8',
      'X-Robots-Tag': 'noindex, nofollow'
    }
  });
};
