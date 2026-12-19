import { initEpubFile } from '@lingo-reader/epub-parser';
import { initMobiFile } from '@lingo-reader/mobi-parser';
import { chapterBlocks } from './content';

// path-browserify resolves relative EPUB paths against the root of the archive.
Object.assign(self, { process: { cwd: () => '/' } });
type Book = Awaited<ReturnType<typeof initEpubFile | typeof initMobiFile>>;
type Link = { label: string; href: string; children?: Link[] };
let book: Book;
self.onmessage = async ({ data }: { data: { file?: File; format: string; index: number } }) => {
  try {
    let chapters;
    if (data.file) {
      book = await (data.format === 'epub' ? initEpubFile : initMobiFile)(data.file);
      const labels = new Map<string, string>();
      function collect(links: Link[]) {
        for (const link of links) {
          const id = book.resolveHref(link.href)?.id;
          if (id && !labels.has(id)) labels.set(id, link.label);
          if (link.children) collect(link.children);
        }
      }
      try {
        collect(book.getToc());
      } catch {
        /* The reading order works without navigation metadata. */
      }
      chapters = book.getSpine().map((entry, i) => labels.get(entry.id) || String(i + 1));
    }
    const chapter = await book.loadChapter(book.getSpine()[data.index].id);
    if (!chapter) throw Error('Missing chapter');
    self.postMessage({
      chapters,
      index: data.index,
      blocks: chapterBlocks(chapter.html, self.location.origin),
    });
  } catch {
    self.postMessage({ error: true });
  }
};
