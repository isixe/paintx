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
 */
export type ModelInputKind = 'lama-packed' | 'image-mask-f32' | 'image-mask-u8';

/** i18n message keys allowed as a model description. */
export type ModelDescKey =
  'modelDescLamaInt8' | 'modelDescLamaFp16' | 'modelDescLamaDynamic' | 'modelDescDeepfill' | 'modelDescMigan';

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
  | { kind: 'image-mask-u8'; image: Uint8Array; mask: Uint8Array };

import { MODEL_GROUPS as MODEL_DATA } from '../config/models';

/** A model family (e.g. LaMa, MI-GAN) shown as a section heading in pickers. */
export interface ModelGroupDescriptor {
  id: string;
  /** Group heading; a brand name, intentionally not translated. */
  label: string;
  models: ModelDescriptor[];
}

export const MODEL_GROUPS: ModelGroupDescriptor[] = MODEL_DATA;

/** Flat view over all grouped models, preserving group order. */
export const MODELS: ModelDescriptor[] = MODEL_GROUPS.flatMap((group) => group.models);

/** Initial selection when the user has not picked a model yet. */
export const DEFAULT_MODEL_ID = MODELS.find((model) => model.id === 'migan-512')?.id ?? MODELS[0].id;
export const MODEL_ID_STORAGE_KEY = 'paintx.model';
export const DEFAULT_MODEL_ID_STORAGE_KEY = 'paintx.default-model';

export function getModelById(id: string | null | undefined): ModelDescriptor {
  return MODELS.find((model) => model.id === id) ?? MODELS[0];
}

export function modelCacheKey(model: ModelDescriptor): string {
  return `${import.meta.env.BASE_URL}__paintx_cache__/${model.name}`;
}

export const MODEL_INPUT_SIZE = MODELS[0].inputSize;

/** Legacy Cache API bucket, kept only to migrate old entries into IndexedDB. */
export const MODEL_CACHE_NAME = 'paintx-model-v1';

export const ORT_ASSET_BASE = `${import.meta.env.BASE_URL}ort/`;

export const MIN_BRUSH = 4;
export const MAX_BRUSH = 240;

export const ACCEPTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/avif'];

export const DEFAULT_OUTPUT_FORMAT = 'image/png';
export const DEFAULT_JPEG_QUALITY = 0.92;
