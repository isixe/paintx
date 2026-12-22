/**
 * Model registry data. Download links, names, sizes only —
 * types, descriptions (i18n) and helpers live in `src/lib/config.ts`.
 */

const LAMA_SOURCE_BASE: { label: string; base: string } = {
  label: 'Hugging Face',
  base: 'https://huggingface.co/g-ronimo/lama/resolve/main/',
};

const LAMA_MIRROR_BASES = ['https://hf-mirror.com/g-ronimo/lama/resolve/main/'];

function sourcesFor(file: string) {
  return [{ label: LAMA_SOURCE_BASE.label, url: `${LAMA_SOURCE_BASE.base}${file}` }];
}

function mirrorsFor(file: string) {
  return LAMA_MIRROR_BASES.map((base) => `${base}${file}`);
}

export const MODELS = [
  {
    id: 'lama-512-int8',
    label: 'LaMa 512 · INT8',
    name: 'lama_512_int8.onnx',
    inputSize: 512,
    expectedBytes: 62_074_990,
    sources: sourcesFor('lama_512_int8.onnx'),
    mirrors: mirrorsFor('lama_512_int8.onnx'),
  },
  {
    id: 'lama-512-fp16',
    label: 'LaMa 512 · FP16',
    name: 'lama_512_fp16.onnx',
    inputSize: 512,
    expectedBytes: 106_559_381,
    sources: sourcesFor('lama_512_fp16.onnx'),
    mirrors: mirrorsFor('lama_512_fp16.onnx'),
  },
];
