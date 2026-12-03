import assert from 'node:assert/strict';
import test from 'node:test';
import { detectFileType } from '../src/files/fileType.ts';

test('detects supported contents independently of filename and MIME', async () => {
  for (const [kind, signature] of [
    ['pdf', [37, 80, 68, 70, 45]],
    ['png', [137, 80, 78, 71, 13, 10, 26, 10]],
    ['jpg', [255, 216, 255, 224]],
  ]) {
    assert.equal(
      await detectFileType(
        new File([new Uint8Array(signature)], 'wrong.bin', {
          type: 'text/plain',
        }),
      ),
      kind,
    );
  }
});
test('rejects empty, unsupported and truncated image headers', async () => {
  await assert.rejects(
    () => detectFileType(new File([], 'empty.png')),
    /empty/,
  );
  await assert.rejects(
    () => detectFileType(new File(['GIF89a'], 'fake.jpg')),
    /Unsupported or unreadable/,
  );
  await assert.rejects(
    () =>
      detectFileType(
        new File([new Uint8Array([137, 80, 78, 71])], 'short.png'),
      ),
    /Unsupported or unreadable/,
  );
});
