
export interface TopicAssignment {
  slug: string;
  label: string;
  confidence: number;
}

export interface TopicsIndexItem {
  id: string;
  title: string;
  type: 'video' | 'screenshot';
  date: string;
  confidence: number;
}

export interface TopicsIndex {
  version: number;
  updatedAt: string;
  topics: Record<string, {
    slug: string;
    label: string;
    items: TopicsIndexItem[];
    count: number;
  }>;
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export async function readTopicsIndex(bucket: R2Bucket): Promise<TopicsIndex> {
  try {
    const obj = await bucket.get('_topics-index.json');
    if (obj) {
      return await obj.json() as TopicsIndex;
    }
  } catch {}
  return { version: 1, updatedAt: new Date().toISOString(), topics: {} };
}

export async function writeTopicsIndex(bucket: R2Bucket, index: TopicsIndex): Promise<void> {
  index.updatedAt = new Date().toISOString();
  await bucket.put('_topics-index.json', JSON.stringify(index), {
    httpMetadata: { contentType: 'application/json' }
  });
}

export async function removeFromTopicsIndex(bucket: R2Bucket, id: string): Promise<void> {
  return removeManyFromTopicsIndex(bucket, [id]);
}

export async function removeManyFromTopicsIndex(bucket: R2Bucket, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const idSet = new Set(ids);
  const index = await readTopicsIndex(bucket);
  let changed = false;

  for (const slug of Object.keys(index.topics)) {
    const topic = index.topics[slug];
    const before = topic.items.length;
    topic.items = topic.items.filter(item => !idSet.has(item.id));
    topic.count = topic.items.length;

    if (topic.items.length !== before) changed = true;

    if (topic.items.length === 0) {
      delete index.topics[slug];
    }
  }

  if (changed) {
    await writeTopicsIndex(bucket, index);
  }
}

export async function updateTopicsIndex(
  bucket: R2Bucket,
  id: string,
  topics: TopicAssignment[],
  title: string,
  type: 'video' | 'screenshot',
  date: string
): Promise<void> {
  const index = await readTopicsIndex(bucket);

  for (const slug of Object.keys(index.topics)) {
    const topic = index.topics[slug];
    topic.items = topic.items.filter(item => item.id !== id);
    topic.count = topic.items.length;
    if (topic.items.length === 0) {
      delete index.topics[slug];
    }
  }

  for (const assignment of topics) {
    if (!index.topics[assignment.slug]) {
      index.topics[assignment.slug] = {
        slug: assignment.slug,
        label: assignment.label,
        items: [],
        count: 0,
      };
    }

    index.topics[assignment.slug].items.push({
      id,
      title,
      type,
      date,
      confidence: assignment.confidence,
    });
    index.topics[assignment.slug].count = index.topics[assignment.slug].items.length;
  }

  await writeTopicsIndex(bucket, index);
}
