import { requireAccess } from '../../_access';

export const onRequest: PagesFunction = async (ctx) => (await requireAccess(ctx.request)) ?? ctx.next();
