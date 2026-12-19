import type { PreviewPlugin } from '../contracts';
export default {
  id: 'epub-reader',
  label: 'EPUB',
  priority: 10,
  match: ({ extension }) => extension === 'epub',
  component: () => import('../ebook/BookReader.vue'),
} satisfies PreviewPlugin;
