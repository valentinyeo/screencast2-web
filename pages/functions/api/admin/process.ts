import { handleProcess } from '../process';

export const onRequestPost: PagesFunction = (context) => handleProcess(context as Parameters<typeof handleProcess>[0]);
