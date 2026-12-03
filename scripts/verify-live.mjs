import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { securityHeaders } from '../security/headers.mjs';

const origin = new URL(process.argv[2] ?? 'https://pdf.lzezelj.com');
assert(
  origin.protocol === 'https:' ||
    ['localhost', '127.0.0.1'].includes(origin.hostname),
  'Use HTTPS for the public site.',
);
const manifest = JSON.parse(
  readFileSync(new URL('../release/manifest.json', import.meta.url), 'utf8'),
);
const worker = manifest.files.find(({ path }) =>
  /assets\/pdf\.worker.*\.mjs$/.test(path),
);
for (const path of [
  '/',
  '/impressum/',
  '/privacy/',
  '/licenses/',
  '/THIRD_PARTY_NOTICES.txt',
  `/${worker.path}`,
]) {
  const response = await fetch(new URL(path, origin), {
    signal: AbortSignal.timeout(10000),
    redirect: 'follow',
  });
  assert.equal(response.status, 200, `Unexpected HTTP status for ${path}`);
  assert.equal(
    new URL(response.url).origin,
    origin.origin,
    `Unexpected cross-origin redirect for ${path}`,
  );
  for (const [name, value] of Object.entries(securityHeaders)) {
    if (name === 'Strict-Transport-Security') continue;
    assert.equal(
      response.headers.get(name),
      value,
      `Missing/changed ${name} on ${path}`,
    );
  }
  if (origin.protocol === 'https:')
    assert(
      /max-age=[1-9]\d*/.test(
        response.headers.get('strict-transport-security') ?? '',
      ),
      `Missing HSTS on ${path}`,
    );
  if (path.endsWith('.mjs'))
    assert(
      /(?:java|ecma)script/i.test(response.headers.get('content-type') ?? ''),
      'Worker must have a JavaScript MIME type.',
    );
  else if (!path.endsWith('.txt')) {
    const body = await response.text();
    assert(
      !/\[Configure|PLACEHOLDER/.test(body),
      `Unresolved legal values on ${path}`,
    );
  }
  process.stdout.write(
    `${path}: HTTP 200, expected headers${response.headers.has('set-cookie') ? '; hosting sent Set-Cookie: review before claiming cookie-free hosting' : ''}\n`,
  );
}
process.stdout.write(
  'Live HTTP checks passed. Also run the browser workflow tests against the live origin to verify host-added scripts, cookies, and network behavior.\n',
);
