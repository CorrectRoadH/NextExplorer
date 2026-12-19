import { parseFragment, type DefaultTreeAdapterMap } from 'parse5';

export type Block = { text: string; heading?: boolean; image?: string };
// Parse without a browser document. No HTML, styles, links or external media enter the view.
export function chapterBlocks(html: string, origin: string) {
  if (html.length > 4 * 1024 * 1024) throw Error('Large chapter');
  const blocks: Block[] = [];
  let text = '';
  const flush = (heading = false) => {
    if (text.trim()) blocks.push({ text: text.trim().replace(/\s+/g, ' '), heading });
    text = '';
    if (blocks.length > 20000) throw Error('Large chapter');
  };
  function walk(node: DefaultTreeAdapterMap['node'], depth: number) {
    if (depth > 128) return;
    if ('value' in node) {
      text += node.value;
      return;
    }
    if (!('childNodes' in node)) return;
    const tag = node.nodeName;
    if (['script', 'style', 'iframe', 'object', 'template', 'noscript', 'title'].includes(tag))
      return;
    const heading = /^h[1-6]$/.test(tag);
    const boundary =
      heading ||
      ['p', 'br', 'hr', 'div', 'li', 'blockquote', 'tr', 'section', 'pre', 'img', 'image'].includes(
        tag
      );
    if (boundary) flush();
    if ((tag === 'img' || tag === 'image') && 'attrs' in node) {
      const src = node.attrs.find((a) => a.name === 'src' || a.name === 'href')?.value;
      if (
        src?.startsWith('blob:' + origin + '/') &&
        /^[a-f0-9-]{36}$/i.test(src.slice(src.lastIndexOf('/') + 1))
      )
        blocks.push({ image: src, text: node.attrs.find((a) => a.name === 'alt')?.value ?? '' });
    }
    for (const child of node.childNodes) walk(child, depth + 1);
    if (boundary) flush(heading);
  }
  walk(parseFragment(html), 0);
  flush();
  return blocks;
}
