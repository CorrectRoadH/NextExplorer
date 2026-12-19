import type { PreviewPlugin } from '../contracts';
export const pdfPreviewPlugin = (): PreviewPlugin => ({
  id: 'pdf-preview',
  label: 'PDF Preview',
  priority: 25,

  match: (context) => {
    return context.extension === 'pdf';
  },

  component: () => import('./PdfPreview.vue'),

  actions: (context) => [
    {
      id: 'download',
      label: 'Download',
      run: () => context.api.download(),
    },
  ],
});
