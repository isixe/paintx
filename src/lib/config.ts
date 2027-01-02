/**
 * Model registry. Each entry is an ONNX inpainting export runnable on
 * onnxruntime-web's WASM/WebGPU backends.
 *
 * Raw model data (links, names, sizes, descriptions) lives in `src/config/models.ts`.
 */

/**
 * How the pipeline packs the painted ROI into ONNX input tensors.
 * Mask conventions differ per export and are called out explicitly:
 * - `lama-packed`: one [1, 4, size, size] float32 tensor — RGB with masked
 *   pixels zeroed + binary mask channel (1 = repaint). LaMa-only layout.
 * - `image-mask-f32`: image [1, 3, size, size] float32 in [0, 1] (RGB kept
 *   intact) + mask [1, 1, size, size] float32 where 1 = repaint.
 * - `image-mask-u8`: image [1, 3, size, size] uint8 raw RGB + INVERTED mask
 *   [1, 1, size, size] uint8 where 255 = keep and 0 = repaint (MI-GAN).
 * - `slbr-image`: image [1, 3, size, size] float32 in [0, 1] with no mask
 *   input; the model predicts the watermark itself and returns the restored
 *   background plus the watermark mask (SLBR).
 */
export type ModelInputKind = 'lama-packed' | 'image-mask-f32' | 'image-mask-u8' | 'slbr-image';

/** i18n message keys allowed as a model description. */
export type ModelDescKey =
  | 'modelDescLamaInt8'
  | 'modelDescLamaFp16'
  | 'modelDescLamaDynamic'
  | 'modelDescMigan'
  | 'modelDescSamEncoder'
  | 'modelDescSamDecoder'
  | 'modelDescSamRegion'
  | 'modelDescEdgeSam'
  | 'modelDescSlimSam'
  | 'modelDescEfficientSamTi'
  | 'modelDescEfficientSamS'
  | 'modelDescSam2Tiny'
  | 'modelDescRepvitSam'
  | 'modelDescEfficientVitSam'
  | 'modelDescPpOcrDet'
  | 'modelDescPpOcrRec'
  | 'modelDescPpOcrDict'
  | 'modelDescSlbr';

/** Tensor protocol implemented by the region detection worker. */
export type RegionModelKind =
  'mobilesam' | 'edgesam' | 'slimsam' | 'efficientsam' | 'sam2' | 'repvit' | 'efficientvit';

export interface ModelDescriptor {
  id: string;
  label: string;
  name: string;
  inputSize: number;
  expectedBytes: number;
  input: ModelInputKind;
  /** i18n key of the one-line description shown in settings. */
  descKey: ModelDescKey;
  /** Primary download URL. */
  sources: string;
  /** Fallback download URLs tried after `sources`. */
  mirrors: string[];
}

/**
 * Tensor payload handed from the pipeline to the inference worker. `size` is
 * the square edge shared by all tensors of one run.
 */
export type ModelTensors =
  | { kind: 'lama-packed'; input: Float32Array }
  | { kind: 'image-mask-f32'; image: Float32Array; mask: Float32Array }
  | { kind: 'image-mask-u8'; image: Uint8Array; mask: Uint8Array }
  | { kind: 'slbr-image'; image: Float32Array };

import { MODEL_CONFIG } from '../config/models';

/** One region detection model bundle inside the SAM model group. */
export interface RegionModelConfig {
  id: string;
  /** Brand/name, intentionally not translated. */
  label: string;
  /** Worker tensor protocol for this model. */
  kind: RegionModelKind;
  /** Description shown in the model picker/card. */
  descKey: ModelDescKey;
  /** Model files that make up the model; downloaded and cached together. */
  models: ModelDescriptor[];
}

/** One OCR model bundle inside the OCR model group (detector + recognizer + dict). */
export interface OcrModelConfig {
  id: string;
  /** Brand/name, intentionally not translated. */
  label: string;
  /** Description shown in the model picker/card. */
  descKey: ModelDescKey;
  /** Model files that make up the model; downloaded and cached together. */
  models: ModelDescriptor[];
}

/** A model family (e.g. LaMa, MI-GAN, SAM) shown as a section heading in pickers. */
export interface ModelGroupDescriptor {
  id: string;
  /** Group heading; a brand name, intentionally not translated. */
  label: string;
  models: ModelDescriptor[];
  /** Segment groups only: region model bundles grouped under this heading. */
  regions?: RegionModelConfig[];
  /** OCR groups only: OCR model bundles grouped under this heading. */
  ocrs?: OcrModelConfig[];
}

export type ModelCategoryId = 'inpaint' | 'segment' | 'ocr' | 'watermark';

/** A task category (tab in settings) holding one or more model groups. */
export interface ModelCategoryDescriptor {
  id: ModelCategoryId;
  groups: ModelGroupDescriptor[];
}

/** Inpainting model groups (MI-GAN, LaMa, …). */
export const MODEL_GROUPS: ModelGroupDescriptor[] = MODEL_CONFIG.inpaint;

/** Region segmentation model group (SAM-family click detection). */
export const SAM_MODEL_GROUP: ModelGroupDescriptor = MODEL_CONFIG.segment[0];

/** OCR model group (text detection + recognition bundles). */
export const OCR_MODEL_GROUP: ModelGroupDescriptor = MODEL_CONFIG.ocr[0];

/** Watermark removal model group (SLBR localization + background refinement). */
export const WATERMARK_MODEL_GROUP: ModelGroupDescriptor = MODEL_CONFIG.watermark[0];

/** Flat view over all inpainting models, preserving group order. */
export const MODELS: ModelDescriptor[] = MODEL_GROUPS.flatMap((group) => group.models);

/** Settings tabs: inpainting models vs. region segmentation vs. OCR models. */
export const MODEL_CATEGORIES: ModelCategoryDescriptor[] = [
  { id: 'inpaint', groups: MODEL_CONFIG.inpaint },
  { id: 'segment', groups: MODEL_CONFIG.segment },
  { id: 'ocr', groups: MODEL_CONFIG.ocr },
  { id: 'watermark', groups: MODEL_CONFIG.watermark },
];

/** Flat view over every model listed in settings (all categories). */
export const ALL_MODELS: ModelDescriptor[] = MODEL_CATEGORIES.flatMap((category) =>
  category.groups.flatMap((group) => [
    ...group.models,
    ...(group.regions ?? []).flatMap((region) => region.models),
    ...(group.ocrs ?? []).flatMap((ocr) => ocr.models),
  ]),
);

/** One selectable region detection model (a bundled encoder/decoder pair). */
export interface RegionModelDescriptor {
  id: string;
  /** Brand/name, intentionally not translated. */
  label: string;
  kind: RegionModelKind;
  descKey: ModelDescKey;
  /** Model files that make up the model; downloaded and cached together. */
  models: ModelDescriptor[];
  encoder: ModelDescriptor;
  decoder: ModelDescriptor;
  expectedBytes: number;
}

/** Region detection models offered in the editor's model picker. */
export const REGION_MODELS: RegionModelDescriptor[] = (SAM_MODEL_GROUP.regions ?? []).map((region) => ({
  id: region.id,
  label: region.label,
  kind: region.kind,
  descKey: region.descKey,
  models: region.models,
  encoder: region.models[0],
  decoder: region.models[1],
  expectedBytes: region.models.reduce((sum, model) => sum + model.expectedBytes, 0),
}));

export function getRegionModelById(id: string | null | undefined): RegionModelDescriptor {
  return REGION_MODELS.find((model) => model.id === id) ?? REGION_MODELS[0];
}

export const DEFAULT_REGION_MODEL_ID = REGION_MODELS[0].id;
export const REGION_MODEL_ID_STORAGE_KEY = 'inpaintx.region-model';
export const DEFAULT_REGION_MODEL_ID_STORAGE_KEY = 'inpaintx.default-region-model';

/** One selectable OCR model (detector + recognizer + dictionary bundle). */
export interface OcrModelDescriptor {
  id: string;
  /** Brand/name, intentionally not translated. */
  label: string;
  descKey: ModelDescKey;
  /** Model files that make up the model; downloaded and cached together. */
  models: ModelDescriptor[];
  detector: ModelDescriptor;
  recognizer: ModelDescriptor;
  /** Plain-text character dictionary for the recognizer's CTC output. */
  dictionary: ModelDescriptor;
  expectedBytes: number;
}

/** OCR models offered in the editor's text mode. */
export const OCR_MODELS: OcrModelDescriptor[] = (OCR_MODEL_GROUP.ocrs ?? []).map((ocr) => ({
  id: ocr.id,
  label: ocr.label,
  descKey: ocr.descKey,
  models: ocr.models,
  detector: ocr.models[0],
  recognizer: ocr.models[1],
  dictionary: ocr.models[2],
  expectedBytes: ocr.models.reduce((sum, model) => sum + model.expectedBytes, 0),
}));

export function getOcrModelById(id: string | null | undefined): OcrModelDescriptor {
  return OCR_MODELS.find((model) => model.id === id) ?? OCR_MODELS[0];
}

export const DEFAULT_OCR_MODEL_ID = OCR_MODELS[0].id;
export const OCR_MODEL_ID_STORAGE_KEY = 'inpaintx.ocr-model';
export const DEFAULT_OCR_MODEL_ID_STORAGE_KEY = 'inpaintx.default-ocr-model';

/** Flat view over all watermark removal models (SLBR family). */
export const WATERMARK_MODELS: ModelDescriptor[] = MODEL_CATEGORIES.flatMap((category) =>
  category.id === 'watermark' ? category.groups.flatMap((group) => group.models) : [],
);

export function getWatermarkModelById(id: string | null | undefined): ModelDescriptor {
  return WATERMARK_MODELS.find((model) => model.id === id) ?? WATERMARK_MODELS[0];
}

export const DEFAULT_WATERMARK_MODEL_ID = WATERMARK_MODELS[0].id;
export const WATERMARK_MODEL_ID_STORAGE_KEY = 'inpaintx.watermark-model';
export const DEFAULT_WATERMARK_MODEL_ID_STORAGE_KEY = 'inpaintx.default-watermark-model';

/** Initial selection when the user has not picked a model yet. */
export const DEFAULT_MODEL_ID = MODELS.find((model) => model.id === 'migan-512')?.id ?? MODELS[0].id;
export const MODEL_ID_STORAGE_KEY = 'inpaintx.model';
export const DEFAULT_MODEL_ID_STORAGE_KEY = 'inpaintx.default-model';

export function getModelById(id: string | null | undefined): ModelDescriptor {
  return MODELS.find((model) => model.id === id) ?? MODELS[0];
}

export const MODEL_INPUT_SIZE = MODELS[0].inputSize;

export const ORT_ASSET_BASE = `${import.meta.env.BASE_URL}ort/`;

export const MIN_BRUSH = 4;
export const MAX_BRUSH = 240;

export const ACCEPTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/avif'];

export const DEFAULT_OUTPUT_FORMAT = 'image/png';
export const DEFAULT_JPEG_QUALITY = 0.92;
