import { createHash } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { verifyMobileAssets } from '../scripts/verify-mobile-assets.mjs';

describe('verifyMobileAssets', () => {
  it('accepts files that match their validated manifest', async () => {
    const directory = await fixtureDirectory();

    const result = await verifyMobileAssets(directory);

    expect(result.ok).toBe(true);
    expect(result.problems).toEqual([]);
  });

  it('rejects a model whose contents changed', async () => {
    const directory = await fixtureDirectory();
    await writeFile(path.join(directory, 'text_encoder.onnx'), 'changed');

    const result = await verifyMobileAssets(directory);

    expect(result.ok).toBe(false);
    expect(result.problems.join(' ')).toMatch(/text_encoder\.onnx/u);
  });
});

async function fixtureDirectory() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'clip-assets-'));
  const image = Buffer.from('image model');
  const text = Buffer.from('text model');
  await Promise.all([
    writeFile(path.join(directory, 'image_encoder.onnx'), image),
    writeFile(path.join(directory, 'text_encoder.onnx'), text),
    writeFile(path.join(directory, 'tokenizer.json'), '{}'),
  ]);
  await writeFile(
    path.join(directory, 'manifest.json'),
    JSON.stringify({
      formatVersion: 2,
      modelId: 'fixture',
      embeddingDimensions: 512,
      modelFiles: {
        imageEncoder: { bytes: image.length, sha256: digest(image) },
        textEncoder: { bytes: text.length, sha256: digest(text) },
      },
    }),
  );
  return directory;
}

function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}
