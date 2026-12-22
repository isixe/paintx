/**
 * Model registry. Each entry is an ONNX export of LaMa (Large-Mask
 * inpainting) with a fixed square input and FFTs rewritten as matmuls,
 * which makes it practical to run on onnxruntime-web's WASM backend.
 *
 * Input : [1, 4, size, size] float32 — RGB (masked pixels zeroed) + binary mask
 * Output: [1, 3, size, size] float32 — RGB in [0, 1]
 *
 * Raw model data (links, names, sizes, descriptions) lives in `src/config/models.ts`.
 */
export interface ModelSource {
  label: string;
  url: string;
}

export interface ModelDescriptor {
  id: string;
  label: string;
  name: string;
  inputSize: number;
  expectedBytes: number;
  sources: ModelSource[];
  /** Fallback download URLs tried after `sources`. */
  mirrors: string[];
}

import { MODELS as MODEL_DATA } from '../config/models';

export const MODELS: ModelDescriptor[] = MODEL_DATA;

export const DEFAULT_MODEL_ID = MODELS[0].id;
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
