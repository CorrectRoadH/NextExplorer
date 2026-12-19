import type { PreviewPlugin } from '../contracts';
const modules = import.meta.glob<PreviewPlugin>('./*.plugin.ts', {
  eager: true,
  import: 'default',
});
export const bundledPreviews = Object.values(modules);
