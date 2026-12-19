import type { PreviewPlugin } from '../contracts';
export default {
  id: 'mobi-reader',
  label: 'MOBI',
  priority: 10,
  match: ({ extension }) => extension === 'mobi',
  component: () => import('../ebook/BookReader.vue'),
} satisfies PreviewPlugin;
