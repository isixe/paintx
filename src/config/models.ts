/**
 * Model registry data. Download links, names, sizes only —
 * types, descriptions (i18n) and helpers live in `src/lib/config.ts`.
 */
import type { ModelDescriptor } from '../lib/config';

export const MODELS: ModelDescriptor[] = [
  {
    id: 'migan-512',
    label: 'MI-GAN 512',
    name: 'migan.onnx',
    inputSize: 512,
    expectedBytes: 29_546_882,
    // MI-GAN takes raw uint8 RGB plus an INVERTED mask (255 = keep, 0 = repaint).
    input: 'image-mask-u8',
    descKey: 'modelDescMigan',
    sources: 'https://huggingface.co/andraniksargsyan/migan/resolve/main/migan.onnx',
    mirrors: ['https://hf-mirror.com/andraniksargsyan/migan/resolve/main/migan.onnx'],
  },
  {
    id: 'lama-512-int8',
    label: 'LaMa 512 · INT8',
    name: 'lama_512_int8.onnx',
    inputSize: 512,
    expectedBytes: 62_074_990,
    input: 'lama-packed',
    descKey: 'modelDescLamaInt8',
    sources: 'https://huggingface.co/g-ronimo/lama/resolve/main/lama_512_int8.onnx',
    mirrors: ['https://www.modelscope.cn/models/Rokaa111/lama/resolve/master/lama_512_int8.onnx'],
  },
  {
    id: 'lama-512-fp16',
    label: 'LaMa 512 · FP16',
    name: 'lama_512_fp16.onnx',
    inputSize: 512,
    expectedBytes: 106_559_381,
    input: 'lama-packed',
    descKey: 'modelDescLamaFp16',
    sources: 'https://huggingface.co/g-ronimo/lama/resolve/main/lama_512_fp16.onnx',
    mirrors: ['https://www.modelscope.cn/models/Rokaa111/lama/resolve/master/lama_512_fp16.onnx'],
  },
  {
    id: 'lama-dynamic-512',
    label: 'LaMa Dynamic · FP16',
    name: 'lama_fp16w.onnx',
    inputSize: 512,
    expectedBytes: 102_527_873,
    // Dynamic-shape LaMa export: intact f32 RGB in [0,1] plus a mask channel
    // (1 = repaint); the output comes back in [0, 255].
    input: 'image-mask-f32',
    descKey: 'modelDescLamaDynamic',
    sources: 'https://huggingface.co/AUXOUT-TEAM/agit-lama-inpainting/resolve/main/lama_fp16w.onnx',
    mirrors: ['https://hf-mirror.com/AUXOUT-TEAM/agit-lama-inpainting/resolve/main/lama_fp16w.onnx'],
  },
  {
    id: 'deepfillv2-512',
    label: 'DeepFill v2 512',
    name: 'deepfillv2_places2_512.onnx',
    inputSize: 512,
    expectedBytes: 17_348_318,
    // Gated-convolution inpainting (Places2): intact f32 RGB in [0,1] plus a
    // mask channel (1 = repaint); output is composited in [0, 1].
    input: 'image-mask-f32',
    descKey: 'modelDescDeepfill',
    sources: 'https://huggingface.co/Libroka/deepfillv2/resolve/main/deepfillv2_places2_512.onnx',
    mirrors: [
      'https://www.modelscope.cn/models/Rokaa111/deepfillv2/resolve/master/deepfillv2_places2_512.onnx',
    ],
  },
  {
    id: 'hayai-nano-512',
    label: 'Hayai Nano 512',
    name: 'hayai_inpaint_nano_512.onnx',
    inputSize: 512,
    expectedBytes: 9_198_267,
    // Manga text inpainting: intact f32 RGB in [0,1] plus a mask channel
    // (1 = repaint); output comes back in [0, 1].
    input: 'image-mask-f32',
    descKey: 'modelDescHayai',
    sources:
      'https://huggingface.co/JustANormalTinkerer/hayai-inpaint-nano/resolve/main/hayai_inpaint_nano_512.onnx',
    mirrors: [
      'https://hf-mirror.com/JustANormalTinkerer/hayai-inpaint-nano/resolve/main/hayai_inpaint_nano_512.onnx',
    ],
  },
];
