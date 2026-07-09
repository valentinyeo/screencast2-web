import { TopicsIndex, writeTopicsIndex } from '../../_topics-utils';
import { listAllR2Objects } from '../../_r2-list';

interface Env {
  VIDEOS: R2Bucket;
  UPLOAD_SECRET: string;
}

// POST /api/admin/rebuild-topics - Rebuild the topics index from all metadata files
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const authHeader = context.request.headers.get('Authorization');
  const expectedAuth = `Bearer ${context.env.UPLOAD_SECRET}`;

  if (authHeader !== expectedAuth) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  try {
    const objects = await listAllR2Objects(context.env.VIDEOS);

    // Find all .json metadata files (exclude the index itself)
    const jsonKeys = objects
      .filter(obj => obj.key.endsWith('.json') && obj.key !== '_topics-index.json')
      .map(obj => obj.key);

    // Build a set of existing media files for type detection
    const mediaFiles = new Set<string>();
    for (const obj of objects) {
      if (obj.key.endsWith('.png') || obj.key.endsWith('.webm') || obj.key.endsWith('.mp4')) {
        mediaFiles.add(obj.key);
      }
    }

    const newIndex: TopicsIndex = {
      version: 1,
      updatedAt: new Date().toISOString(),
      topics: {},
    };

    let processed = 0;
    let withTopics = 0;

    for (const key of jsonKeys) {
      const id = key.replace(/\.json$/, '');
      try {
        const obj = await context.env.VIDEOS.get(key);
        if (!obj) continue;

        const meta = await obj.json() as any;
        processed++;

        if (!meta.topics || !Array.isArray(meta.topics) || meta.topics.length === 0) continue;
        withTopics++;

        const isScreenshot = mediaFiles.has(`${id}.png`);
        const type: 'video' | 'screenshot' = isScreenshot ? 'screenshot' : 'video';
        const title = meta.filename || id;
        const date = meta.date || '';

        for (const topic of meta.topics) {
          if (!topic.slug || !topic.label) continue;

          if (!newIndex.topics[topic.slug]) {
            newIndex.topics[topic.slug] = {
              slug: topic.slug,
              label: topic.label,
              items: [],
              count: 0,
            };
          }

          newIndex.topics[topic.slug].items.push({
            id,
            title,
            type,
            date,
            confidence: topic.confidence || 0,
          });
          newIndex.topics[topic.slug].count = newIndex.topics[topic.slug].items.length;
        }
      } catch (e) {
        console.error(`Error reading metadata for ${key}:`, e);
      }
    }

    await writeTopicsIndex(context.env.VIDEOS, newIndex);

    const topicCount = Object.keys(newIndex.topics).length;

    return new Response(JSON.stringify({
      success: true,
      processed,
      withTopics,
      topicCount,
    }), {
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  } catch (error) {
    console.error('Rebuild topics error:', error);
    return new Response(JSON.stringify({ error: String(error) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization'
    }
  });
};
