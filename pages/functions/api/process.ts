import { TopicAssignment, slugify, readTopicsIndex, updateTopicsIndex } from '../_topics-utils';
import { listingMeta } from '../_listing-meta';

interface Env {
  VIDEOS: R2Bucket;
  UPLOAD_SECRET: string;
  GROQ_API_KEY: string;
  OPENROUTER: string;
}

interface Scene {
  title: string;
  summary: string;
  startTime: number;
  endTime: number;
  transcriptText?: string;
}

interface VideoMeta {
  filename?: string;
  transcript?: string;
  transcriptSegments?: Array<{ start: number; end: number; text: string }>;
  summary?: string;
  scenes?: Scene[];
  topics?: TopicAssignment[];
  date?: string;
}

// Process a video or screenshot: transcribe, generate title, generate summary
async function processMedia(env: Env, id: string, options?: { classifyOnly?: boolean }): Promise<{ success: boolean; error?: string; updates?: Record<string, any> }> {
  // Find the media file in R2 (respecting active version for videos)
  let mediaObj: R2ObjectBody | null = null;
  let ext = '';
  let isScreenshot = false;

  // Check metadata for active version
  let activeVersion: string | null = null;
  try {
    const metaCheck = await env.VIDEOS.get(`${id}.json`);
    if (metaCheck) {
      const metaData = await metaCheck.json() as { activeVersion?: string | null };
      activeVersion = metaData.activeVersion || null;
    }
  } catch {}

  for (const tryExt of ['webm', 'mp4', 'png']) {
    // Try active version first for video files
    if (activeVersion && tryExt !== 'png') {
      mediaObj = await env.VIDEOS.get(`${id}_${activeVersion}.${tryExt}`);
      if (mediaObj) {
        ext = tryExt;
        break;
      }
    }
    // Fall back to original
    mediaObj = await env.VIDEOS.get(`${id}.${tryExt}`);
    if (mediaObj) {
      ext = tryExt;
      isScreenshot = tryExt === 'png';
      break;
    }
  }

  if (!mediaObj && !options?.classifyOnly) {
    return { success: false, error: 'Media file not found in R2' };
  }

  // Read existing metadata
  let meta: VideoMeta = {};
  try {
    const metaObj = await env.VIDEOS.get(`${id}.json`);
    if (metaObj) {
      meta = await metaObj.json() as VideoMeta;
    }
  } catch {}

  const updates: Record<string, any> = {};

  // If classifyOnly, skip to topic classification
  if (!options?.classifyOnly) {
    if (isScreenshot) {
      // Screenshot: use vision model to generate title and description
      if (!env.OPENROUTER) {
        return { success: false, error: 'OPENROUTER API key not configured' };
      }

      try {
        const imageBytes = await mediaObj!.arrayBuffer();
        const base64 = arrayBufferToBase64(imageBytes);

        const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${env.OPENROUTER}`,
            'HTTP-Referer': 'https://screencast2.com',
            'X-Title': 'Screencast 2'
          },
          body: JSON.stringify({
            model: 'google/gemini-3-flash-preview',
            messages: [
              {
                role: 'user',
                content: [
                  {
                    type: 'image_url',
                    image_url: { url: `data:image/png;base64,${base64}` }
                  },
                  {
                    type: 'text',
                    text: 'Generate a JSON object with two fields: "title" (3-6 word descriptive title for this screenshot) and "description" (1-2 sentence description of what the screenshot shows). Return ONLY valid JSON, no markdown.'
                  }
                ]
              }
            ],
            max_tokens: 200
          })
        });

        if (response.ok) {
          const data = await response.json() as any;
          const content = data.choices[0]?.message?.content?.trim() || '';
          try {
            // Try to parse JSON from the response (handle markdown code blocks)
            const jsonStr = content.replace(/```json?\n?/g, '').replace(/```/g, '').trim();
            const parsed = JSON.parse(jsonStr);
            updates.filename = parsed.title || meta.filename;
            updates.summary = parsed.description ? `<p>${parsed.description}</p>` : meta.summary;
          } catch {
            // If JSON parsing fails, use the raw content as title
            updates.filename = content.slice(0, 100);
          }
        }
      } catch (e) {
        console.error('Screenshot processing error:', e);
        return { success: false, error: `Screenshot processing failed: ${e}` };
      }
    } else {
      // Video: transcribe → title → summary

      // Step 1: Transcription via Groq Whisper
      let transcript = meta.transcript || '';
      let transcriptSegments = meta.transcriptSegments || [];

      if (!transcript && env.GROQ_API_KEY) {
        try {
          const videoBytes = await mediaObj!.arrayBuffer();
          const videoSizeMB = videoBytes.byteLength / (1024 * 1024);

          if (videoSizeMB > 25) {
            console.log(`Video ${id} is ${videoSizeMB.toFixed(1)}MB, exceeds Groq 25MB limit — skipping transcription`);
            updates.transcript = '';
            updates.processingNote = `Video is ${videoSizeMB.toFixed(0)}MB — exceeds 25MB transcription limit. Use the Process button to retry after trimming.`;
            // Skip transcription entirely — Groq will reject files over 25MB
            transcript = '';
            transcriptSegments = [];
          } else {
            const mimeType = ext === 'mp4' ? 'video/mp4' : 'video/webm';
            const file = new File([videoBytes], `video.${ext}`, { type: mimeType });

            const formData = new FormData();
            formData.append('file', file);
            formData.append('model', 'whisper-large-v3');
            formData.append('response_format', 'verbose_json');
            formData.append('timestamp_granularities[]', 'segment');

            const transcriptResponse = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
              method: 'POST',
              headers: {
                'Authorization': `Bearer ${env.GROQ_API_KEY}`
              },
              body: formData
            });

            if (transcriptResponse.ok) {
              const transcriptData = await transcriptResponse.json() as any;
              transcript = transcriptData.text || '';
              transcriptSegments = (transcriptData.segments || []).map((seg: any) => ({
                start: seg.start,
                end: seg.end,
                text: seg.text
              }));
              updates.transcript = transcript;
              updates.transcriptSegments = transcriptSegments;
            } else {
              const errText = await transcriptResponse.text();
              console.error(`Groq Whisper error for ${id}: ${transcriptResponse.status} - ${errText}`);
            }
          }
        } catch (e) {
          console.error(`Transcription error for ${id}:`, e);
        }
      } else if (transcript) {
        console.log(`Video ${id} already has transcript, skipping transcription`);
      } else if (!env.GROQ_API_KEY) {
        console.error('GROQ_API_KEY not configured, cannot transcribe');
      }

      // Step 2: Generate title from transcript
      // Skip if filename already looks like an AI-generated title (contains spaces = human-readable)
      const hasGoodTitle = meta.filename && meta.filename.includes(' ') && !meta.filename.startsWith('SC2-');
      if (transcript.length > 10 && !hasGoodTitle && env.OPENROUTER) {
        try {
          const titleResponse = await fetch('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${env.OPENROUTER}`,
              'HTTP-Referer': 'https://screencast2.com',
              'X-Title': 'Screencast 2'
            },
            body: JSON.stringify({
              model: 'google/gemini-3-flash-preview',
              messages: [
                {
                  role: 'system',
                  content: 'Generate a short, descriptive title (3-6 words) for this video based on its transcript. Return ONLY the title, no quotes or explanation.'
                },
                {
                  role: 'user',
                  content: transcript.slice(0, 2000)
                }
              ],
              max_tokens: 50
            })
          });

          if (titleResponse.ok) {
            const titleData = await titleResponse.json() as any;
            const title = titleData.choices[0]?.message?.content?.trim();
            if (title) {
              updates.filename = title;
            }
          }
        } catch (e) {
          console.error(`Title generation error for ${id}:`, e);
        }
      }

      // Step 3: Generate summary from transcript
      if (transcript.length > 10 && !meta.summary && env.OPENROUTER) {
        try {
          const summaryResponse = await fetch('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${env.OPENROUTER}`,
              'HTTP-Referer': 'https://screencast2.com',
              'X-Title': 'Screencast 2'
            },
            body: JSON.stringify({
              model: 'google/gemini-3-flash-preview',
              messages: [
                {
                  role: 'system',
                  content: `Summarize this video transcript following these strict rules:
- Format as HTML (no markdown, no code blocks)
- Maximum 2 sentences per paragraph
- Maximum 20 words per sentence where possible
- Default to bullet points for multi-part content
- Bold key content (terms, actions, problems) not labels
- Cut filler words and redundancy
- Convert lists into bullet format
- No hashtags, asterisks, semicolons
- NEVER use these words: delve, embark, enlightening, esteemed, shed light, craft, imagine, realm, game-changer, unlock, discover, revolutionize, landscape, navigate, utilize, leverage, testament, robust, streamline, enhance, optimize, facilitate, empower, innovative, cutting-edge, state-of-the-art, paradigm, synergy, holistic, comprehensive, dynamic, proactive, strategic
- Keep it brief and scannable
- Preserve the human voice and context`
                },
                {
                  role: 'user',
                  content: transcript
                }
              ],
              max_tokens: 300
            })
          });

          if (summaryResponse.ok) {
            const summaryData = await summaryResponse.json() as any;
            const summary = summaryData.choices[0]?.message?.content?.trim();
            if (summary) {
              updates.summary = summary;
            }
          }
        } catch (e) {
          console.error(`Summary generation error for ${id}:`, e);
        }
      }

      // Step 4: Scene detection from transcript segments
      if (transcriptSegments.length > 1 && !meta.scenes && env.OPENROUTER) {
        try {
          const segmentsForAI = transcriptSegments.map(seg => ({
            start: seg.start,
            end: seg.end,
            text: seg.text
          }));

          const sceneResponse = await fetch('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${env.OPENROUTER}`,
              'HTTP-Referer': 'https://screencast2.com',
              'X-Title': 'Screencast 2'
            },
            body: JSON.stringify({
              model: 'google/gemini-3-flash-preview',
              messages: [
                {
                  role: 'system',
                  content: `You are a video scene analyzer. Given timestamped transcript segments, identify distinct scenes where the topic, activity, or visual context changes.

Rules:
- Return a JSON array of scenes
- Each scene has: title (3-6 words), summary (1-2 sentences), startTime (seconds), endTime (seconds)
- Aim for 3-10 scenes depending on video length
- Very short videos (< 1 min) should have 1-2 scenes
- Medium videos (1-5 min) should have 3-5 scenes
- Long videos (5+ min) should have 5-10 scenes
- Scene boundaries should align with natural topic shifts
- Return ONLY valid JSON array, no markdown or explanation

Example output:
[{"title":"Setting Up the Project","summary":"Creating a new React project with TypeScript configuration.","startTime":0,"endTime":45},{"title":"Adding Components","summary":"Building the header and navigation components.","startTime":45,"endTime":120}]`
                },
                {
                  role: 'user',
                  content: JSON.stringify(segmentsForAI)
                }
              ],
              max_tokens: 1000
            })
          });

          if (sceneResponse.ok) {
            const sceneData = await sceneResponse.json() as any;
            const content = sceneData.choices[0]?.message?.content?.trim() || '';
            try {
              const jsonStr = content.replace(/```json?\n?/g, '').replace(/```/g, '').trim();
              const scenes = JSON.parse(jsonStr);
              if (Array.isArray(scenes) && scenes.length > 0) {
                // Add transcript text from segments for each scene
                const enrichedScenes = scenes.map((scene: any) => {
                  const sceneSegments = transcriptSegments.filter(
                    seg => seg.start >= scene.startTime && seg.start < scene.endTime
                  );
                  return {
                    ...scene,
                    transcriptText: sceneSegments.map(s => s.text).join(' ').trim()
                  };
                });
                updates.scenes = enrichedScenes;
              }
            } catch {
              console.error(`Scene detection JSON parse error for ${id}`);
            }
          }
        } catch (e) {
          console.error(`Scene detection error for ${id}:`, e);
        }
      }
    }
  }

  // Fallback: if classifyOnly but not enough content to classify, generate content for screenshots
  if (options?.classifyOnly && isScreenshot && env.OPENROUTER) {
    const title = updates.filename || meta.filename || '';
    const summary = (updates.summary || meta.summary || '').replace(/<[^>]+>/g, '');
    let fallbackContent = '';
    if (title) fallbackContent += title;
    if (summary) fallbackContent += summary;
    if (fallbackContent.length < 20) {
      // Not enough content to classify — run quick screenshot vision analysis
      try {
        const imageBytes = await mediaObj!.arrayBuffer();
        const base64 = arrayBufferToBase64(imageBytes);

        const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${env.OPENROUTER}`,
            'HTTP-Referer': 'https://screencast2.com',
            'X-Title': 'Screencast 2'
          },
          body: JSON.stringify({
            model: 'google/gemini-3-flash-preview',
            messages: [
              {
                role: 'user',
                content: [
                  {
                    type: 'image_url',
                    image_url: { url: `data:image/png;base64,${base64}` }
                  },
                  {
                    type: 'text',
                    text: 'Generate a JSON object with two fields: "title" (3-6 word descriptive title for this screenshot) and "description" (1-2 sentence description of what the screenshot shows). Return ONLY valid JSON, no markdown.'
                  }
                ]
              }
            ],
            max_tokens: 200
          })
        });

        if (response.ok) {
          const data = await response.json() as any;
          const content = data.choices[0]?.message?.content?.trim() || '';
          try {
            const jsonStr = content.replace(/```json?\n?/g, '').replace(/```/g, '').trim();
            const parsed = JSON.parse(jsonStr);
            updates.filename = parsed.title || meta.filename;
            updates.summary = parsed.description ? `<p>${parsed.description}</p>` : meta.summary;
          } catch {
            updates.filename = content.slice(0, 100);
          }
        }
      } catch (e) {
        console.error('Screenshot fallback processing error:', e);
      }
    }
  }

  // Step 5: Topic classification
  if ((!meta.topics || options?.classifyOnly) && env.OPENROUTER) {
    try {
      // Get existing topic labels for reuse
      const topicsIndex = await readTopicsIndex(env.VIDEOS);
      const existingLabels = Object.values(topicsIndex.topics).map(t => t.label);

      // Build content summary for classification
      const title = updates.filename || meta.filename || '';
      const summary = (updates.summary || meta.summary || '').replace(/<[^>]+>/g, '');
      const transcript = meta.transcript || updates.transcript || '';

      let contentForClassification = '';
      if (title) contentForClassification += `Title: ${title}\n`;
      if (summary) contentForClassification += `Summary: ${summary}\n`;
      if (isScreenshot) {
        contentForClassification += `Type: Screenshot\n`;
      } else if (transcript) {
        contentForClassification += `Transcript excerpt: ${transcript.slice(0, 1000)}\n`;
      }

      if (contentForClassification.length > 20) {
        const existingLabelsStr = existingLabels.length > 0
          ? `\n\nExisting topics (REUSE these when applicable, using the exact same label): ${existingLabels.join(', ')}`
          : '';

        const classifyResponse = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${env.OPENROUTER}`,
            'HTTP-Referer': 'https://screencast2.com',
            'X-Title': 'Screencast 2'
          },
          body: JSON.stringify({
            model: 'google/gemini-3-flash-preview',
            messages: [
              {
                role: 'system',
                content: `Identify 1-5 specific projects, products, tools, or services mentioned in or shown in this screencast/screenshot. Return a JSON array of objects with "label" (Title Case proper noun) and "confidence" (0.0-1.0).

What to extract:
- Project names (e.g., "Hypertask", "Screencast2", "inne", "Tiny Dictation")
- Product/app names (e.g., "Figma", "VS Code", "Chrome DevTools", "Vercel")
- Specific technologies/frameworks (e.g., "React", "Cloudflare Workers", "TypeScript", "D1 Database")
- Service names (e.g., "GitHub Actions", "OpenRouter", "Groq", "R2 Storage")
- Website/platform names visible in the content

What to NEVER return:
- Generic categories like "Web Development", "Software Testing", "User Experience", "Programming", "UI Design", "DevOps", "API Development", "Code Review", "Frontend", "Backend"
- Vague descriptors — every topic must be a specific identifiable entity/proper noun

Rules:
- ALWAYS reuse existing topics when they fit, using the EXACT same label
- Only add a new topic if nothing existing fits
- Confidence must be >= 0.6 to include
- Return ONLY valid JSON array, no markdown${existingLabelsStr}`
              },
              {
                role: 'user',
                content: contentForClassification
              }
            ],
            max_tokens: 300
          })
        });

        if (classifyResponse.ok) {
          const classifyData = await classifyResponse.json() as any;
          const content = classifyData.choices[0]?.message?.content?.trim() || '';
          try {
            const jsonStr = content.replace(/```json?\n?/g, '').replace(/```/g, '').trim();
            const parsed = JSON.parse(jsonStr);
            if (Array.isArray(parsed)) {
              const validTopics: TopicAssignment[] = parsed
                .filter((t: any) => t.label && t.confidence >= 0.6)
                .slice(0, 5)
                .map((t: any) => ({
                  slug: slugify(t.label),
                  label: t.label.trim(),
                  confidence: Math.round(t.confidence * 100) / 100,
                }));
              if (validTopics.length > 0) {
                updates.topics = validTopics;
              }
            }
          } catch {
            console.error(`Topic classification JSON parse error for ${id}`);
          }
        }
      }
    } catch (e) {
      console.error(`Topic classification error for ${id}:`, e);
    }
  }

  // Ensure date is always present in metadata
  if (!meta.date) {
    updates.date = new Date().toISOString();
  }

  // Step 6: Write updated metadata back to R2
  if (Object.keys(updates).length > 0) {
    const updatedMeta = { ...meta, ...updates };
    await env.VIDEOS.put(`${id}.json`, JSON.stringify(updatedMeta), {
      httpMetadata: { contentType: 'application/json' },
      customMetadata: listingMeta(updatedMeta),
    });

    // Update topics index if topics were classified
    if (updates.topics && updates.topics.length > 0) {
      const title = updates.filename || meta.filename || id;
      const type: 'video' | 'screenshot' = isScreenshot ? 'screenshot' : 'video';
      const date = meta.date || new Date().toISOString();
      await updateTopicsIndex(env.VIDEOS, id, updates.topics, title, type, date);
    }
  }

  return { success: true, updates };
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

// POST /api/process - Trigger AI processing for a media ID
export const onRequestPost: PagesFunction<Env> = async (context) => {
  // Auth check
  const authHeader = context.request.headers.get('Authorization');
  const expectedAuth = `Bearer ${context.env.UPLOAD_SECRET}`;

  if (authHeader !== expectedAuth) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  return handleProcess(context);
};

export async function handleProcess(context: EventContext<Env, any, Record<string, unknown>>): Promise<Response> {
  try {
    const body = await context.request.json() as { id: string; force?: boolean; classifyOnly?: boolean };

    if (!body.id) {
      return new Response(JSON.stringify({ error: 'Missing id' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
      });
    }

    // If force=true, clear existing metadata first so processing runs fresh
    if (body.force) {
      try {
        const metaObj = await context.env.VIDEOS.get(`${body.id}.json`);
        if (metaObj) {
          const meta = await metaObj.json() as VideoMeta;
          // Keep date but clear AI-generated fields
          const cleaned: VideoMeta = { date: meta.date };
          await context.env.VIDEOS.put(`${body.id}.json`, JSON.stringify(cleaned), {
            httpMetadata: { contentType: 'application/json' }
          });
        }
      } catch {}
    }

    const result = await processMedia(context.env, body.id, { classifyOnly: body.classifyOnly });

    return new Response(JSON.stringify(result), {
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  } catch (error) {
    console.error('Process error:', error);
    return new Response(JSON.stringify({ error: String(error) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }
}

// Export processMedia for use by upload.ts via waitUntil
export { processMedia };

// Handle CORS preflight
export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization'
    }
  });
};
