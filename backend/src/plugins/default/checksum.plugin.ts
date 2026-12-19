const { createHash } = require('node:crypto');
const { createReadStream } = require('node:fs');

module.exports = {
  id: 'checksum',
  label: 'SHA-256',
  kind: 'file',
  async run({ paths }: { paths: string[] }) {
    const hash = createHash('sha256');
    const stream = createReadStream(paths[0], { signal: AbortSignal.timeout(120000) });
    for await (const chunk of stream) hash.update(chunk);
    return { text: hash.digest('hex') };
  },
};
