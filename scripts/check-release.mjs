import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { securityHeaders } from '../security/headers.mjs';

const root = fileURLToPath(new URL('../dist/', import.meta.url));
function files(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? files(join(directory, entry.name))
      : [join(directory, entry.name)],
  );
}
const entries = files(root);
const names = entries.map((entry) =>
  relative(root, entry).replaceAll('\\', '/'),
);
for (const required of [
  'index.html',
  '_headers',
  'impressum/index.html',
  'privacy/index.html',
  'licenses/index.html',
  'THIRD_PARTY_NOTICES.txt',
  'legal.css',
  '404.html',
  'robots.txt',
  'sitemap.xml',
])
  assert(names.includes(required), `Missing release file: ${required}`);
for (const name of names) {
  assert(
    !/(^|\/)\.(?:env|git|wrangler)(?:[./]|$)/i.test(name),
    `Private file in release: ${name}`,
  );
  assert(
    !/\.(?:map|pem|key|pfx)$/i.test(name),
    `Unexpected source map or key file: ${name}`,
  );
}
const headers = readFileSync(join(root, '_headers'), 'utf8');
for (const [name, value] of Object.entries(securityHeaders))
  assert(
    headers.includes(`${name}: ${value}`),
    `Missing security header: ${name}`,
  );
for (const route of ['impressum', 'privacy', 'licenses']) {
  const html = readFileSync(join(root, route, 'index.html'), 'utf8');
  assert(
    !/\[Configure|TODO|PLACEHOLDER/.test(html),
    `Unresolved legal content in ${route}`,
  );
  assert(
    html.includes('https://pdf.lzezelj.com'),
    `Missing canonical hostname in ${route}`,
  );
}
assert(
  names.some((name) => /assets\/pdf\.worker.*\.mjs$/.test(name)),
  'Missing local PDF.js worker',
);
assert(
  names.some((name) => name.startsWith('pdfjs/standard_fonts/')),
  'Missing local fonts',
);
assert(
  names.some((name) => name.startsWith('pdfjs/wasm/')),
  'Missing decoder assets',
);
assert(
  entries.every((entry) => readFileSync(entry).byteLength < 25 * 1024 * 1024),
  'An asset exceeds the Pages 25 MiB per-file limit',
);
const manifest = {
  site: 'https://pdf.lzezelj.com',
  fileCount: entries.length,
  files: entries.map((entry, index) => {
    const bytes = readFileSync(entry);
    return {
      path: names[index],
      bytes: bytes.byteLength,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    };
  }),
};
mkdirSync(new URL('../release/', import.meta.url), { recursive: true });
writeFileSync(
  new URL('../release/manifest.json', import.meta.url),
  `${JSON.stringify(manifest, null, 2)}\n`,
);
process.stdout.write(
  `Release checks passed: ${entries.length} static files, local assets, legal pages, and security headers.\n`,
);
