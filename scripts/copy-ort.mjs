import { copyFileSync, existsSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs';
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

// The plain WASM build loads ort-wasm-simd-threaded.{mjs,wasm}; the WebGPU
// build (onnxruntime-web/webgpu) loads the .asyncify variants instead.
// Both must be present in public/ort.
const wanted = readdirSync(distDir).filter((file) =>
  /^ort-wasm-simd-threaded(\.asyncify)?\.(mjs|wasm)$/.test(file),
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

// Drop stale artifacts from previous runs (e.g. variant renames after an ORT upgrade).
let removed = 0;
for (const file of readdirSync(target)) {
  if (/^ort-wasm-simd-threaded/.test(file) && !wanted.includes(file)) {
    unlinkSync(join(target, file));
    removed += 1;
  }
}

console.log(`Copied ${total} onnxruntime-web WASM asset(s) to public/ort`);
if (removed > 0) console.log(`Removed ${removed} stale asset(s) from public/ort`);
