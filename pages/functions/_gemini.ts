export const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
export const GEMINI_MODELS = ['gemini-3-flash-preview', 'gemini-3.5-flash', 'gemini-3.5-flash-lite'];
export const GEMINI_MODEL = GEMINI_MODELS[0];

export async function geminiChat(apiKey: string, body: { messages: unknown[]; max_tokens?: number }): Promise<Response> {
  let response: Response;
  let index = 0;
  do {
    response = await fetch(GEMINI_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({ model: GEMINI_MODELS[index++], reasoning_effort: 'minimal', ...body })
    });
  } while ((response.status === 429 || response.status === 404) && index < GEMINI_MODELS.length);
  return response;
}
