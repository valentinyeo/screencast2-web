interface Env {
  OPENROUTER: string;
  VIDEOS: R2Bucket;
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  let body: { id?: unknown; messages?: unknown } | null;
  try {
    body = await context.request.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid request' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  if (!body || typeof body.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(body.id)
    || !Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > 20
    || !body.messages.every(message => message && (message.role === 'user' || message.role === 'assistant')
      && typeof message.content === 'string' && message.content.length >= 1 && message.content.length <= 2000)
    || body.messages[body.messages.length - 1].role !== 'user') {
    return new Response(JSON.stringify({ error: 'Invalid request' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  const apiKey = context.env.OPENROUTER;
  if (!apiKey) {
    return new Response(JSON.stringify({ error: 'Chat not configured' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  try {
    const recording = await context.env.VIDEOS.get(`${body.id}.json`);
    const meta = recording ? await recording.json() as { transcript?: unknown } | null : null;
    if (!meta || typeof meta.transcript !== 'string' || !meta.transcript.trim()) {
      return new Response(JSON.stringify({ error: 'Transcript not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        'HTTP-Referer': 'https://screencast2.com',
        'X-Title': 'Screencast 2'
      },
      body: JSON.stringify({
        model: 'google/gemini-3-flash-preview',
        messages: [
          {
            role: 'system',
            content: `You are a helpful assistant that answers questions about a video based on its transcript. Be concise and helpful. Here is the transcript:\n\n${meta.transcript.slice(0, 60000)}`
          },
          ...body.messages.map(({ role, content }) => ({ role, content }))
        ],
        max_tokens: 500
      })
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('OpenRouter error:', errorText);
      return new Response(JSON.stringify({ error: 'AI service error' }), {
        status: 502,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const data = await response.json() as {
      choices: Array<{ message: { content: string } }>;
    };

    const reply = data.choices[0]?.message?.content || 'Sorry, I could not generate a response.';

    return new Response(JSON.stringify({ reply }), {
      headers: { 'Content-Type': 'application/json' }
    });

  } catch (error) {
    console.error('Chat error:', error);
    return new Response(JSON.stringify({ error: 'Server error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
};
