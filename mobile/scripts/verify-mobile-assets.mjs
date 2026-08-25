import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const EXPECTED_FORMAT_VERSION = 2;

export async function verifyMobileAssets(modelsDirectory) {
  const manifestPath = path.join(modelsDirectory, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const problems = [];

  if (manifest.formatVersion !== EXPECTED_FORMAT_VERSION) {
    problems.push(
      `manifest formatVersion must be ${EXPECTED_FORMAT_VERSION}, got ${String(manifest.formatVersion)}`,
    );
  }
  if (!Number.isInteger(manifest.embeddingDimensions) || manifest.embeddingDimensions <= 0) {
    problems.push('manifest embeddingDimensions must be a positive integer');
  }

  const files = [
    ['image_encoder.onnx', manifest.modelFiles?.imageEncoder],
    ['text_encoder.onnx', manifest.modelFiles?.textEncoder],
  ];
  for (const [filename, expected] of files) {
    if (!expected || !Number.isInteger(expected.bytes) || !isSha256(expected.sha256)) {
      problems.push(`${filename} is missing valid byte-size or SHA-256 metadata`);
      continue;
    }
    const filePath = path.join(modelsDirectory, filename);
    try {
      const [details, digest] = await Promise.all([stat(filePath), sha256(filePath)]);
      if (details.size !== expected.bytes) {
        problems.push(`${filename} size is ${details.size}, expected ${expected.bytes}`);
      }
      if (digest !== expected.sha256.toLowerCase()) {
        problems.push(`${filename} SHA-256 does not match the validated manifest`);
      }
    } catch (error) {
      problems.push(`${filename} is unavailable: ${safeError(error)}`);
    }
  }

  for (const filename of ['tokenizer.json']) {
    try {
      const details = await stat(path.join(modelsDirectory, filename));
      if (details.size === 0) problems.push(`${filename} is empty`);
    } catch (error) {
      problems.push(`${filename} is unavailable: ${safeError(error)}`);
    }
  }

  return {
    ok: problems.length === 0,
    problems,
    modelId: typeof manifest.modelId === 'string' ? manifest.modelId : 'unknown',
  };
}

async function sha256(filePath) {
  const contents = await readFile(filePath);
  return createHash('sha256').update(contents).digest('hex');
}

function isSha256(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/iu.test(value);
}

function safeError(error) {
  return error instanceof Error ? error.message : String(error);
}

async function main() {
  const modelsDirectory = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../assets/models',
  );
  const result = await verifyMobileAssets(modelsDirectory);
  if (!result.ok) {
    process.stderr.write(`Mobile model assets failed verification:\n- ${result.problems.join('\n- ')}\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write(`Mobile model assets verified: ${result.modelId}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}
