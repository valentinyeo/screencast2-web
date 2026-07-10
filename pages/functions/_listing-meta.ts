// Title/summary duplicated into an object's R2 custom metadata so list views
// (admin dashboard) can read them from list() with zero per-item GETs.
// ponytail: values capped well under R2's 8KB custom-metadata limit; if a title
// or summary ever needs to exceed these caps, store a separate index file instead.
export function listingMeta(meta: { filename?: string; summary?: string }): Record<string, string> {
  const clip = (s: string, n: number) => s.replace(/\s+/g, ' ').trim().slice(0, n);
  const cm: Record<string, string> = {};
  if (meta.filename) cm.title = clip(meta.filename, 512);
  if (meta.summary) cm.summary = clip(meta.summary, 1024);
  return cm;
}
