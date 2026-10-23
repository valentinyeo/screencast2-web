export function listingMeta(meta: { filename?: string; summary?: string }): Record<string, string> {
  const clip = (s: string, n: number) => s.replace(/\s+/g, ' ').trim().slice(0, n);
  const cm: Record<string, string> = {};
  if (meta.filename) cm.title = clip(meta.filename, 512);
  if (meta.summary) cm.summary = clip(meta.summary, 1024);
  return cm;
}
