const { createHash } = require('node:crypto');
const { createReadStream } = require('node:fs');
const { basename } = require('node:path');
const { stat } = require('node:fs/promises');

type Context = {
  paths: string[];
  signal: AbortSignal;
  report?(event: { currentName: string; completedItems: number; percent: number }): void;
};

module.exports = {
  id: 'checksum',
  label: 'SHA-256',
  kind: 'file',
  background(_input: string, sizes: number[]) {
    return sizes[0] >= 16 * 1024 * 1024;
  },
  async run({ paths, signal, report }: Context) {
    const hash = createHash('sha256');
    const file = paths[0];
    const currentName = basename(file);
    const { size } = await stat(file);
    const stream = createReadStream(file, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(30 * 60 * 1000)]),
    });
    let last = -1;
    for await (const chunk of stream) {
      hash.update(chunk);
      const percent = Math.min(99, Math.floor((100 * stream.bytesRead) / size));
      if (percent !== last) {
        last = percent;
        report?.({ currentName, completedItems: 0, percent });
      }
    }
    report?.({ currentName, completedItems: 1, percent: 100 });
    return { text: hash.digest('hex') };
  },
};
