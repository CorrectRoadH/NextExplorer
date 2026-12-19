import { it, expect } from 'vitest';
import { chapterBlocks } from './content';
it('keeps text and local pictures without loading markup or external resources', () => {
  const local = 'blob:https://example.org/12345678-1234-1234-1234-123456789012';
  const blocks = chapterBlocks(
    `<h2>Title</h2><script>alert(1)</script><p>Hello <a href="https://example.net">there</a></p>
 <img onerror="alert(1)" src="https://example.net/a"><iframe src="https://example.net"></iframe><img src="${local}">`,
    'https://example.org'
  );
  expect(blocks).toEqual([
    { text: 'Title', heading: true },
    { text: 'Hello there', heading: false },
    { text: '', image: local },
  ]);
});
