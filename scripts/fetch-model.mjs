import { createWriteStream, existsSync, mkdirSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const modelDir = join(root, 'public', 'models');
const modelName = 'lama_512_int8.onnx';
const target = join(modelDir, modelName);
const minBytes = 1_000_000;

const sources = process.env.MODEL_URL
  ? [process.env.MODEL_URL]
  : [
      'https://huggingface.co/g-ronimo/lama/resolve/main/lama_512_int8.onnx',
      'https://hf-mirror.com/g-ronimo/lama/resolve/main/lama_512_int8.onnx',
    ];

if (existsSync(target) && statSync(target).size > minBytes) {
  console.log(`Model already present: ${target}`);
  process.exit(0);
}

mkdirSync(modelDir, { recursive: true });

for (const url of sources) {
  const temp = `${target}.part`;
  try {
    console.log(`Downloading ${url}`);
    const response = await fetch(url, { redirect: 'follow' });
    if (!response.ok || !response.body) {
      throw new Error(`HTTP ${response.status}`);
    }
    await pipeline(Readable.fromWeb(response.body), createWriteStream(temp));
    if (statSync(temp).size <= minBytes) {
      throw new Error('Downloaded file is unexpectedly small');
    }
    renameSync(temp, target);
    console.log(`Saved ${target} (${(statSync(target).size / 1024 / 1024).toFixed(1)} MB)`);
    process.exit(0);
  } catch (error) {
    console.warn(`Failed: ${error instanceof Error ? error.message : String(error)}`);
    if (existsSync(temp)) unlinkSync(temp);
  }
}

console.error('All model sources failed. Set MODEL_URL to a reachable mirror and retry.');
process.exit(1);
