/**
 * Model registry data. Download links, names, sizes only —
 * types, descriptions (i18n) and helpers live in `src/lib/config.ts`.
 *
 * Models are organized into family groups (LaMa, MI-GAN, …) that surface as
 * section headings in the model pickers. The flat `MODELS` list is derived
 * from these groups in `src/lib/config.ts`.
 */
import type { ModelGroupDescriptor } from '../lib/config';

export const MODEL_GROUPS: ModelGroupDescriptor[] = [
  {
    id: 'migan',
    label: 'MI-GAN',
    models: [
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
        mirrors: ['https://www.modelscope.cn/models/Rokaa111/migan/resolve/master/migan.onnx'],
      },
    ],
  },
  {
    id: 'lama',
    label: 'LaMa',
    models: [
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
        mirrors: ['https://www.modelscope.cn/models/Rokaa111/lama-dynamic/resolve/master/lama_fp16w.onnx'],
      },
    ],
  },
  {
    id: 'deepfillv2',
    label: 'DeepFill v2',
    models: [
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
    ],
  },
];
