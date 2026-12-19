import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const base = process.env.DOCS_BASE || '/';
const dist = '.vitepress/dist';
const pages = readdirSync(dist, { recursive: true }).filter((name) => name.endsWith('.html'));
const failures = new Set();
for (const page of pages) {
  const html = readFileSync(join(dist, page), 'utf8');
  for (const [, link] of html.matchAll(/\s(?:src|href)="(\/(?!\/)[^"]*)"/g)) {
    const path = decodeURIComponent(link.split(/[?#]/)[0]);
    if (
      !path.startsWith(base) ||
      !existsSync(join(dist, path.slice(base.length) || 'index.html'))
    ) {
      failures.add(page + ' → ' + link);
    }
  }
}
for (const file of ['index.html', 'openapi.json', 'experience/plugin-sources.html']) {
  if (!existsSync(join(dist, file))) failures.add(file);
}
if (failures.size) throw new Error('Broken Pages links\n' + [...failures].join('\n'));
console.log('Verified', pages.length, 'pages under', base);
