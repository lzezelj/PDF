import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import fontkit from '@pdf-lib/fontkit';
import { fontCoverage } from '../src/fonts/coverage.ts';
import { wrapText } from '../src/pdf/textLayout.ts';

test('editor font is the unmodified licensed release and coverage matches its actual glyphs', () => {
  const bytes = readFileSync(
    new URL('../public/fonts/LiberationSans-Regular.ttf', import.meta.url),
  );
  const provenance = JSON.parse(
    readFileSync(
      new URL('../public/fonts/SOURCE.json', import.meta.url),
      'utf8',
    ),
  );
  assert.equal(
    createHash('sha256').update(bytes).digest('hex'),
    provenance.sha256,
  );
  const font = fontkit.create(bytes);
  assert.equal(font.familyName, 'Liberation Sans');
  assert.deepEqual(fontCoverage, new Set(font.characterSet));
  assert.match(
    readFileSync(
      new URL('../public/fonts/LICENSE-Liberation.txt', import.meta.url),
      'utf8',
    ),
    /SIL OPEN FONT LICENSE/,
  );
  const notices = readFileSync(
    new URL('../public/THIRD_PARTY_NOTICES.txt', import.meta.url),
    'utf8',
  );
  assert.match(notices, /Liberation Sans Regular 2.1.5/);
  assert.match(notices, /@pdf-lib\/fontkit 1.1.1/);
  assert.match(notices, /Copyright 2013 Google/);
});
test('text boxes wrap words and long strings and preserve explicit blank lines', () => {
  const measure = (text) => Array.from(text).length * 10;
  assert.deepEqual(wrapText('hello world', 50, measure), ['hello', 'world']);
  assert.deepEqual(wrapText('abcdefg', 30, measure), ['abc', 'def', 'g']);
  assert.deepEqual(wrapText('a\n\nb', 50, measure), ['a', '', 'b']);
  assert.deepEqual(wrapText('', 50, measure), ['']);
});

test('all added font styles match the original release and support the editor character set', () => {
  const provenance = JSON.parse(
    readFileSync(
      new URL('../public/fonts/SOURCE.json', import.meta.url),
      'utf8',
    ),
  );
  for (const variant of Object.values(provenance.variants)) {
    const bytes = readFileSync(
      new URL(`../public/fonts/${variant.file}`, import.meta.url),
    );
    assert.equal(
      createHash('sha256').update(bytes).digest('hex'),
      variant.sha256,
    );
    const font = fontkit.create(bytes);
    assert.equal(font.familyName, 'Liberation Sans');
    for (const point of fontCoverage)
      assert.ok(font.characterSet.includes(point), `Missing glyph ${point}`);
  }
});
