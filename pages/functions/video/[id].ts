interface Env {
  VIDEOS: R2Bucket;
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const id = context.params.id as string;
  const url = new URL(context.request.url);
  const downloadFilename = url.searchParams.get('download');
  const versionParam = url.searchParams.get('version');

  // Determine the base extension (webm or mp4)
  let ext = 'webm';
  let baseExists = await context.env.VIDEOS.head(`${id}.webm`);
  if (!baseExists) {
    baseExists = await context.env.VIDEOS.head(`${id}.mp4`);
    ext = 'mp4';
  }
  if (!baseExists) {
    return new Response('Video not found', { status: 404 });
  }

  // Determine which key to serve
  let serveKey = `${id}.${ext}`;

  if (versionParam === 'original') {
    // Explicitly requested original
    serveKey = `${id}.${ext}`;
  } else if (versionParam) {
    // Explicitly requested a specific version
    serveKey = `${id}_${versionParam}.${ext}`;
  } else {
    // No version param — check metadata for activeVersion
    try {
      const metaObj = await context.env.VIDEOS.get(`${id}.json`);
      if (metaObj) {
        const meta = await metaObj.json() as { activeVersion?: string };
        if (meta.activeVersion) {
          serveKey = `${id}_${meta.activeVersion}.${ext}`;
        }
      }
    } catch {}
  }

  // Fetch the video
  let video = await context.env.VIDEOS.get(serveKey);

  // Fallback to original if versioned file doesn't exist
  if (!video && serveKey !== `${id}.${ext}`) {
    serveKey = `${id}.${ext}`;
    video = await context.env.VIDEOS.get(serveKey);
  }

  if (!video) {
    return new Response('Video not found', { status: 404 });
  }

  const contentType = ext === 'mp4' ? 'video/mp4' : 'video/webm';

  const headers = new Headers();
  headers.set('Content-Type', contentType);
  headers.set('Accept-Ranges', 'bytes');

  // If download param is set, force download with Content-Disposition
  if (downloadFilename) {
    const filename = downloadFilename.endsWith(`.${ext}`) ? downloadFilename : `${downloadFilename}.${ext}`;
    headers.set('Content-Disposition', `attachment; filename="${filename}"`);
  }

  if (video.size) {
    headers.set('Content-Length', video.size.toString());
  }

  // Handle range requests for video seeking
  const range = context.request.headers.get('Range');
  if (range && video.size) {
    const [start, end] = range.replace('bytes=', '').split('-').map(Number);
    const chunkEnd = end || video.size - 1;
    const chunkSize = chunkEnd - start + 1;

    headers.set('Content-Range', `bytes ${start}-${chunkEnd}/${video.size}`);
    headers.set('Content-Length', chunkSize.toString());

    // R2 supports range requests natively
    const rangedVideo = await context.env.VIDEOS.get(serveKey, {
      range: { offset: start, length: chunkSize }
    });

    if (rangedVideo) {
      return new Response(rangedVideo.body, { status: 206, headers });
    }
  }

  return new Response(video.body, { headers });
};;
