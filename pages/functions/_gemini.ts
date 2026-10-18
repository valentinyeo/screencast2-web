export const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
export const GEMINI_MODEL = 'gemini-3-flash-preview';

export function geminiChat(apiKey: string, body: { messages: unknown[]; max_tokens?: number }): Promise<Response> {
  return fetch(GEMINI_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({ model: GEMINI_MODEL, reasoning_effort: 'minimal', ...body })
  });
}
