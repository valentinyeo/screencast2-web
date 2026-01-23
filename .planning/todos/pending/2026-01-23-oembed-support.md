---
created: 2026-01-23T23:25
title: Add oEmbed support for Notion/Slack/Discord embeds
area: api
files:
  - pages/functions/oembed.ts
  - pages/functions/embed/[id].ts
  - pages/functions/[id].ts
---

## Problem

When pasting a screencast2.pages.dev URL into Notion, Slack, Discord, or Twitter, it doesn't expand into a rich embed with video player. Users want their shared videos to embed nicely in these platforms.

## Solution

### 1. Create oEmbed endpoint
`pages/functions/oembed.ts` - returns JSON metadata:
```json
{
  "version": "1.0",
  "type": "video",
  "provider_name": "Screencast 2",
  "provider_url": "https://screencast2.pages.dev",
  "title": "Video title",
  "html": "<iframe src=\".../embed/id\" ...></iframe>",
  "width": 640,
  "height": 360,
  "thumbnail_url": "https://screencast2.pages.dev/thumbnail/id.jpg"
}
```

### 2. Create embed player page
`pages/functions/embed/[id].ts` - lightweight page with just video player, no chrome

### 3. Add oEmbed discovery to video pages
Update `pages/functions/[id].ts` to include:
```html
<link rel="alternate" type="application/json+oembed" href="...">
```

### 4. Enhance Open Graph tags
Add video-specific OG tags for fallback:
```html
<meta property="og:type" content="video.other" />
<meta property="og:video" content="..." />
<meta property="og:video:type" content="video/webm" />
```

### 5. Generate thumbnails
Store a thumbnail image when uploading (first frame or at 1 second)

### 6. Submit to providers
- Submit to iframely.com for indexing
- Test with Twitter Card Validator
- Document manual embed instructions for Notion
