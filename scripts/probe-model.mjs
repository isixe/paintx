import { readFileSync } from 'node:fs';
import * as ort from 'onnxruntime-web';

ort.env.wasm.wasmPaths = new URL('../node_modules/onnxruntime-web/dist/', import.meta.url).href;
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;

const buf = readFileSync(new URL('../public/models/lama_512_int8.onnx', import.meta.url));
const session = await ort.InferenceSession.create(buf, { executionProviders: ['wasm'] });
console.log('inputs', session.inputNames, 'outputs', session.outputNames);

const size = 512;
const probe = new Float32Array(4 * size * size);
for (let i = 0; i < size * size; i += 1) {
  probe[i] = 0.5;
  probe[size * size + i] = 0.5;
  probe[2 * size * size + i] = 0.5;
  probe[3 * size * size + i] = i % 3 === 0 ? 1 : 0;
}
const t0 = performance.now();
const out = await session.run({
  [session.inputNames[0]]: new ort.Tensor('float32', probe, [1, 4, size, size]),
});
const ms = performance.now() - t0;
const data = out[session.outputNames[0]].data;
let min = Infinity;
let max = -Infinity;
for (const v of data) {
  if (v < min) min = v;
  if (v > max) max = v;
}
console.log('dims', JSON.stringify(out[session.outputNames[0]].dims));
console.log('ms', ms.toFixed(0), 'min', min.toFixed(3), 'max', max.toFixed(3));
