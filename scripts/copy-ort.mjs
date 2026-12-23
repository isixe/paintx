import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const distDir = join(root, 'node_modules', 'onnxruntime-web', 'dist');
const target = join(root, 'public', 'ort');

if (!existsSync(distDir)) {
  console.error('onnxruntime-web is not installed. Run `npm install` first.');
  process.exit(1);
}

mkdirSync(target, { recursive: true });

// Both the plain WASM build and the JSEP build (required for the WebGPU
// execution provider) must be present in public/ort.
const wanted = readdirSync(distDir).filter((file) =>
  /^ort-wasm-simd-threaded(\.jsep)?\.(mjs|wasm)$/.test(file),
);
if (wanted.length === 0) {
  console.error('Could not find ort-wasm-simd-threaded.{mjs,wasm} in node_modules.');
  process.exit(1);
}

let total = 0;
for (const file of wanted) {
  copyFileSync(join(distDir, file), join(target, file));
  total += 1;
}

console.log(`Copied ${total} onnxruntime-web WASM asset(s) to public/ort`);
