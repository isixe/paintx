/**
 * Model registry data. Download links, names, sizes only —
 * types, descriptions (i18n) and helpers live in `src/lib/config.ts`.
 *
 * Models are nested under `MODEL_CONFIG` by category: `inpaint` (LaMa, MI-GAN,
 * …), `segment` (SAM-family region detection), `ocr` (text detection +
 * recognition) and `watermark` (SLBR visible watermark removal). Inpainting
 * groups and the single SAM/OCR/watermark groups surface as section headings
 * in the model pickers; the flat `MODELS` list is derived from these groups in
 * `src/lib/config.ts`.
 */
import type { ModelCategoryId, ModelGroupDescriptor } from '../lib/config';

export const MODEL_CONFIG = {
  inpaint: [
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
          mirrors: [
            'https://www.modelscope.cn/models/Rokaa111/agit-lama-inpainting/resolve/master/lama_fp16w.onnx',
          ],
        },
      ],
    },
  ],

  /**
   * Region segmentation models (click-to-detect), grouped under one SAM heading.
   * Their `input` field is a placeholder to satisfy `ModelDescriptor`; the SAM
   * worker has its own tensor protocol keyed by each region model's `kind`
   * (see `src/workers/sam.worker.ts`).
   */
  segment: [
    {
      id: 'sam',
      label: 'SAM',
      models: [],
      regions: [
        {
          id: 'edgesam',
          label: 'EdgeSAM 3×',
          kind: 'edgesam',
          descKey: 'modelDescEdgeSam',
          models: [
            {
              id: 'edgesam-encoder',
              label: 'EdgeSAM 3× · Encoder',
              name: 'edge_sam_3x_encoder.onnx',
              inputSize: 1024,
              expectedBytes: 22_098_300,
              input: 'image-mask-f32',
              descKey: 'modelDescSamEncoder',
              sources: 'https://huggingface.co/tonyyang2000/EdgeSAM/resolve/main/edge_sam_3x_encoder.onnx',
              mirrors: [
                'https://www.modelscope.cn/models/Rokaa111/EdgeSAM/resolve/master/edge_sam_3x_encoder.onnx',
              ],
            },
            {
              id: 'edgesam-decoder',
              label: 'EdgeSAM 3× · Decoder',
              name: 'edge_sam_3x_decoder.onnx',
              inputSize: 1024,
              expectedBytes: 15_937_006,
              input: 'image-mask-f32',
              descKey: 'modelDescSamDecoder',
              sources: 'https://huggingface.co/tonyyang2000/EdgeSAM/resolve/main/edge_sam_3x_decoder.onnx',
              mirrors: [
                'https://www.modelscope.cn/models/Rokaa111/EdgeSAM/resolve/master/edge_sam_3x_decoder.onnx',
              ],
            },
          ],
        },
        {
          id: 'slimsam',
          label: 'SlimSAM-77',
          kind: 'slimsam',
          descKey: 'modelDescSlimSam',
          models: [
            {
              id: 'slimsam-encoder',
              label: 'SlimSAM-77 · Encoder',
              name: 'slimsam_vision_encoder.onnx',
              inputSize: 1024,
              expectedBytes: 23_276_014,
              input: 'image-mask-f32',
              descKey: 'modelDescSamEncoder',
              sources:
                'https://huggingface.co/Xenova/slimsam-77-uniform/resolve/main/onnx/vision_encoder.onnx',
              mirrors: [
                'https://www.modelscope.cn/models/Rokaa111/slimsam-77-uniform/resolve/master/onnx/vision_encoder.onnx',
              ],
            },
            {
              id: 'slimsam-decoder',
              label: 'SlimSAM-77 · Decoder',
              name: 'slimsam_prompt_encoder_mask_decoder.onnx',
              inputSize: 1024,
              expectedBytes: 16_557_892,
              input: 'image-mask-f32',
              descKey: 'modelDescSamDecoder',
              sources:
                'https://huggingface.co/Xenova/slimsam-77-uniform/resolve/main/onnx/prompt_encoder_mask_decoder.onnx',
              mirrors: [
                'https://www.modelscope.cn/models/Rokaa111/slimsam-77-uniform/resolve/master/onnx/prompt_encoder_mask_decoder.onnx',
              ],
            },
          ],
        },
        {
          id: 'efficientsam-ti',
          label: 'EfficientSAM-Ti',
          kind: 'efficientsam',
          descKey: 'modelDescEfficientSamTi',
          models: [
            {
              id: 'efficientsam-ti-encoder',
              label: 'EfficientSAM-Ti · Encoder',
              name: 'efficientsam_ti_encoder.onnx',
              inputSize: 1024,
              expectedBytes: 24_799_761,
              input: 'image-mask-f32',
              descKey: 'modelDescSamEncoder',
              sources:
                'https://huggingface.co/yunyangx/EfficientSAM/resolve/main/efficientsam_ti_encoder.onnx',
              mirrors: [
                'https://www.modelscope.cn/models/Rokaa111/EfficientSAM/resolve/master/efficientsam_ti_encoder.onnx',
              ],
            },
            {
              id: 'efficientsam-ti-decoder',
              label: 'EfficientSAM-Ti · Decoder',
              name: 'efficientsam_ti_decoder.onnx',
              inputSize: 1024,
              expectedBytes: 16_565_728,
              input: 'image-mask-f32',
              descKey: 'modelDescSamDecoder',
              sources:
                'https://huggingface.co/yunyangx/EfficientSAM/resolve/main/efficientsam_ti_decoder.onnx',
              mirrors: [
                'https://www.modelscope.cn/models/Rokaa111/EfficientSAM/resolve/master/efficientsam_ti_decoder.onnx',
              ],
            },
          ],
        },
        {
          id: 'efficientsam-s',
          label: 'EfficientSAM-S',
          kind: 'efficientsam',
          descKey: 'modelDescEfficientSamS',
          models: [
            {
              id: 'efficientsam-s-encoder',
              label: 'EfficientSAM-S · Encoder',
              name: 'efficientsam_s_encoder.onnx',
              inputSize: 1024,
              expectedBytes: 89_558_337,
              input: 'image-mask-f32',
              descKey: 'modelDescSamEncoder',
              sources:
                'https://huggingface.co/yunyangx/EfficientSAM/resolve/main/efficientsam_s_encoder.onnx',
              mirrors: [
                'https://www.modelscope.cn/models/Rokaa111/EfficientSAM/resolve/master/efficientsam_s_encoder.onnx',
              ],
            },
            {
              id: 'efficientsam-s-decoder',
              label: 'EfficientSAM-S · Decoder',
              name: 'efficientsam_s_decoder.onnx',
              inputSize: 1024,
              expectedBytes: 16_565_728,
              input: 'image-mask-f32',
              descKey: 'modelDescSamDecoder',
              sources:
                'https://huggingface.co/yunyangx/EfficientSAM/resolve/main/efficientsam_s_decoder.onnx',
              mirrors: [
                'https://www.modelscope.cn/models/Rokaa111/EfficientSAM/resolve/master/efficientsam_s_decoder.onnx',
              ],
            },
          ],
        },
        {
          id: 'mobilesam',
          label: 'MobileSAM',
          kind: 'mobilesam',
          descKey: 'modelDescSamRegion',
          models: [
            {
              id: 'sam-encoder',
              label: 'MobileSAM · Encoder',
              name: 'mobile_sam_encoder.onnx',
              inputSize: 1024,
              expectedBytes: 28_016_162,
              input: 'image-mask-f32',
              descKey: 'modelDescSamEncoder',
              sources: 'https://huggingface.co/hkn1304/mobilesam-onnx/resolve/main/mobile_sam_encoder.onnx',
              mirrors: [
                'https://www.modelscope.cn/models/Rokaa111/mobilesam-onnx/resolve/master/mobile_sam_encoder.onnx',
              ],
            },
            {
              id: 'sam-decoder',
              label: 'MobileSAM · Decoder',
              name: 'mobile_sam_decoder.onnx',
              inputSize: 1024,
              expectedBytes: 16_500_644,
              input: 'image-mask-f32',
              descKey: 'modelDescSamDecoder',
              sources: 'https://huggingface.co/hkn1304/mobilesam-onnx/resolve/main/mobile_sam_decoder.onnx',
              mirrors: [
                'https://www.modelscope.cn/models/Rokaa111/mobilesam-onnx/resolve/master/mobile_sam_decoder.onnx',
              ],
            },
          ],
        },
        {
          id: 'repvit-sam',
          label: 'RepViT-SAM',
          kind: 'repvit',
          descKey: 'modelDescRepvitSam',
          models: [
            {
              id: 'repvit-sam-encoder',
              label: 'RepViT-SAM · Encoder',
              name: 'repvit_sam_image_encoder.onnx',
              inputSize: 1024,
              expectedBytes: 92_812_500,
              input: 'image-mask-f32',
              descKey: 'modelDescSamEncoder',
              sources: 'https://huggingface.co/sbchoi/repvit-sam/resolve/main/repvit_sam_image_encoder.onnx',
              mirrors: [
                'https://www.modelscope.cn/models/Rokaa111/repvit-sam/resolve/master/repvit_sam_image_encoder.onnx',
              ],
            },
            {
              id: 'repvit-sam-decoder',
              label: 'RepViT-SAM · Decoder',
              name: 'repvit_sam_image_decoder.onnx',
              inputSize: 1024,
              expectedBytes: 16_518_537,
              input: 'image-mask-f32',
              descKey: 'modelDescSamDecoder',
              sources: 'https://huggingface.co/sbchoi/repvit-sam/resolve/main/repvit_sam_image_decoder.onnx',
              mirrors: [
                'https://www.modelscope.cn/models/Rokaa111/repvit-sam/resolve/master/repvit_sam_image_decoder.onnx',
              ],
            },
          ],
        },
        {
          id: 'efficientvit-sam-l0',
          label: 'EfficientViT-SAM L0',
          kind: 'efficientvit',
          descKey: 'modelDescEfficientVitSam',
          models: [
            {
              id: 'efficientvit-sam-l0-encoder',
              label: 'EfficientViT-SAM L0 · Encoder',
              name: 'efficientvit_l0_encoder.onnx',
              inputSize: 512,
              expectedBytes: 123_112_917,
              input: 'image-mask-f32',
              descKey: 'modelDescSamEncoder',
              sources:
                'https://huggingface.co/mit-han-lab/efficientvit-sam/resolve/main/onnx/l0_encoder.onnx',
              mirrors: [
                'https://www.modelscope.cn/models/Rokaa111/efficientvit-sam/resolve/master/onnx/l0_encoder.onnx',
              ],
            },
            {
              id: 'efficientvit-sam-l0-decoder',
              label: 'EfficientViT-SAM L0 · Decoder',
              name: 'efficientvit_l0_decoder.onnx',
              inputSize: 512,
              expectedBytes: 16_470_362,
              input: 'image-mask-f32',
              descKey: 'modelDescSamDecoder',
              sources:
                'https://huggingface.co/mit-han-lab/efficientvit-sam/resolve/main/onnx/l0_decoder.onnx',
              mirrors: [
                'https://www.modelscope.cn/models/Rokaa111/efficientvit-sam/resolve/master/onnx/l0_decoder.onnx',
              ],
            },
          ],
        },
        {
          id: 'sam2-tiny',
          label: 'SAM 2.1 Tiny',
          kind: 'sam2',
          descKey: 'modelDescSam2Tiny',
          models: [
            {
              id: 'sam2-tiny-encoder',
              label: 'SAM 2.1 Tiny · Encoder',
              name: 'sam2_hiera_tiny_encoder.onnx',
              inputSize: 1024,
              expectedBytes: 134_261_339,
              input: 'image-mask-f32',
              descKey: 'modelDescSamEncoder',
              // The upstream export carries two malformed intermediate value_info
              // entries that current onnxruntime-web rejects; they are stripped
              // in memory after download (weights unchanged).
              sources:
                'https://huggingface.co/onnx-community/sam2-hiera-tiny/resolve/main/onnx/vision_encoder.onnx',
              mirrors: [
                'https://www.modelscope.cn/models/Rokaa111/sam2-hiera-tiny/resolve/master/onnx/vision_encoder.onnx',
              ],
            },
            {
              id: 'sam2-tiny-decoder',
              label: 'SAM 2.1 Tiny · Decoder',
              name: 'sam2_hiera_tiny_prompt_encoder_mask_decoder.onnx',
              inputSize: 1024,
              expectedBytes: 20_657_357,
              input: 'image-mask-f32',
              descKey: 'modelDescSamDecoder',
              sources:
                'https://huggingface.co/onnx-community/sam2-hiera-tiny/resolve/main/onnx/prompt_encoder_mask_decoder.onnx',
              mirrors: [
                'https://www.modelscope.cn/models/Rokaa111/sam2-hiera-tiny/resolve/master/onnx/prompt_encoder_mask_decoder.onnx',
              ],
            },
          ],
        },
      ],
    },
  ],
  ocr: [
    {
      id: 'pp-ocr',
      label: 'PP-OCR',
      models: [],
      ocrs: [
        {
          id: 'pp-ocrv4-mobile',
          label: 'PP-OCRv4 Mobile',
          descKey: 'modelDescPpOcrDet',
          models: [
            {
              id: 'pp-ocrv4-det-mobile',
              label: 'PP-OCRv4 Mobile · Det',
              name: 'ch_PP-OCRv4_det_mobile.onnx',
              inputSize: 960,
              expectedBytes: 4_745_517,
              input: 'image-mask-f32',
              descKey: 'modelDescPpOcrDet',
              sources:
                'https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/master/onnx/PP-OCRv4/det/ch_PP-OCRv4_det_mobile.onnx',
              mirrors: [
                'https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.4.0/onnx/PP-OCRv4/det/ch_PP-OCRv4_det_infer.onnx',
              ],
            },
            {
              id: 'pp-ocrv4-rec-mobile',
              label: 'PP-OCRv4 Mobile · Rec',
              name: 'ch_PP-OCRv4_rec_mobile.onnx',
              inputSize: 48,
              expectedBytes: 10_857_958,
              input: 'image-mask-f32',
              descKey: 'modelDescPpOcrRec',
              sources:
                'https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/master/onnx/PP-OCRv4/rec/ch_PP-OCRv4_rec_mobile.onnx',
              mirrors: [
                'https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.4.0/onnx/PP-OCRv4/rec/ch_PP-OCRv4_rec_infer.onnx',
              ],
            },
            {
              id: 'pp-ocrv4-dict',
              label: 'PP-OCRv4 · Dict',
              name: 'ppocr_keys_v1.txt',
              inputSize: 0,
              expectedBytes: 26_249,
              input: 'image-mask-f32',
              descKey: 'modelDescPpOcrDict',
              sources:
                'https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/master/paddle/PP-OCRv4/rec/ch_PP-OCRv4_rec_mobile/ppocr_keys_v1.txt',
              mirrors: [
                'https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.4.0/paddle/PP-OCRv4/rec/ch_PP-OCRv4_rec_infer/ppocr_keys_v1.txt',
              ],
            },
          ],
        },
        {
          id: 'pp-ocrv5-mobile',
          label: 'PP-OCRv5 Mobile',
          descKey: 'modelDescPpOcrDet',
          models: [
            {
              id: 'pp-ocrv5-det-mobile',
              label: 'PP-OCRv5 Mobile · Det',
              name: 'ch_PP-OCRv5_det_mobile.onnx',
              inputSize: 960,
              expectedBytes: 4_819_576,
              // DBNet text detector; tensor packing is handled by the OCR
              // worker, the input kind is only a placeholder for the registry.
              input: 'image-mask-f32',
              descKey: 'modelDescPpOcrDet',
              sources:
                'https://huggingface.co/m92/rapidocr-pp-ocrv5-mobile-onnx/resolve/main/ch_PP-OCRv5_det_mobile.onnx',
              mirrors: [
                'https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/master/onnx/PP-OCRv5/det/ch_PP-OCRv5_det_mobile.onnx',
              ],
            },
            {
              id: 'pp-ocrv5-rec-mobile',
              label: 'PP-OCRv5 Mobile · Rec',
              name: 'ch_PP-OCRv5_rec_mobile.onnx',
              inputSize: 48,
              expectedBytes: 16_631_306,
              input: 'image-mask-f32',
              descKey: 'modelDescPpOcrRec',
              sources:
                'https://huggingface.co/m92/rapidocr-pp-ocrv5-mobile-onnx/resolve/main/ch_PP-OCRv5_rec_mobile.onnx',
              mirrors: [
                'https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/master/onnx/PP-OCRv5/rec/ch_PP-OCRv5_rec_mobile.onnx',
              ],
            },
            {
              id: 'pp-ocrv5-dict',
              label: 'PP-OCRv5 · Dict',
              name: 'ppocrv5_dict.txt',
              inputSize: 0,
              expectedBytes: 92_395,
              input: 'image-mask-f32',
              descKey: 'modelDescPpOcrDict',
              sources:
                'https://huggingface.co/opticsWolf/rapidocr-ppocrv5-onnx/resolve/main/ppocrv5_dict.txt',
              mirrors: [
                'https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/master/onnx/PP-OCRv5/rec/ppocrv5_dict.txt',
              ],
            },
          ],
        },
      ],
    },
  ],

  /**
   * Visible watermark removal (SLBR: Self-calibrated Localization and
   * Background Refinement, ACM MM 2021). The model takes the image alone —
   * no mask input — predicts the watermark mask itself and restores the
   * background, which suits semi-transparent watermarks inside a painted
   * selection.
   *
   * The ONNX export is produced from the official PyTorch checkpoint with
   * `scripts/export_slbr_onnx.py` (see the script header for the one-time
   * setup). Primary source is the local `public/models/` folder, which is
   * gitignored; drop the exported `slbr_512.onnx` there for local runs and
   * desktop builds. Add hosted mirror URLs once the file is uploaded.
   */
  watermark: [
    {
      id: 'slbr',
      label: 'SLBR',
      models: [
        {
          id: 'slbr-256',
          label: 'SLBR 256',
          name: 'slbr_256.onnx',
          inputSize: 256,
          // Official protocol resolution (scripts/test.sh INPUT_SIZE=256).
          // Actual fp32 export size printed by `scripts/export_slbr_onnx.py`.
          expectedBytes: 86_612_294,
          // SLBR takes the image tensor only (no mask) and returns the
          // restored background plus the watermark mask.
          input: 'slbr-image',
          descKey: 'modelDescSlbr',
          sources: `${import.meta.env.BASE_URL}models/slbr_256.onnx`,
          mirrors: [],
        },
      ],
    },
  ],
} satisfies Record<ModelCategoryId, ModelGroupDescriptor[]>;
