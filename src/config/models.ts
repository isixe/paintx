/**
 * Model registry data. Download links, names, sizes only —
 * types, descriptions (i18n) and helpers live in `src/lib/config.ts`.
 */

export const MODELS = [
  {
    id: 'lama-512-int8',
    label: 'LaMa 512 · INT8',
    name: 'lama_512_int8.onnx',
    inputSize: 512,
    expectedBytes: 62_074_990,
    sources: 'https://huggingface.co/g-ronimo/lama/resolve/main/lama_512_int8.onnx',
    mirrors: ['https://www.modelscope.cn/models/Rokaa111/lama/resolve/master/lama_512_int8.onnx'],
  },
  {
    id: 'lama-512-fp16',
    label: 'LaMa 512 · FP16',
    name: 'lama_512_fp16.onnx',
    inputSize: 512,
    expectedBytes: 106_559_381,
    sources: 'https://huggingface.co/g-ronimo/lama/resolve/main/lama_512_fp16.onnx',
    mirrors: ['https://www.modelscope.cn/models/Rokaa111/lama/resolve/master/lama_512_fp16.onnx'],
  },
];
