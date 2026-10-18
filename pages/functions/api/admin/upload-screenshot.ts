import { onRequestPost as upload } from '../upload-screenshot';

export const onRequestPost: typeof upload = (ctx) => {
  const headers = new Headers(ctx.request.headers);
  headers.set('Authorization', `Bearer ${ctx.env.UPLOAD_SECRET}`);
  return upload({ ...ctx, request: new Request(ctx.request, { headers }) });
};
