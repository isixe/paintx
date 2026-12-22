/**
 * Model registry. Each entry is an ONNX export of LaMa (Large-Mask
 * inpainting) with a fixed square input and FFTs rewritten as matmuls,
 * which makes it practical to run on onnxruntime-web's WASM backend.
 *
 * Input : [1, 4, size, size] float32 — RGB (masked pixels zeroed) + binary mask
 * Output: [1, 3, size, size] float32 — RGB in [0, 1]
 */
export interface ModelSource {
  label: string;
  url: string;
}

export interface ModelDescriptor {
  id: string;
  label: string;
  description: string;
  file: string;
  inputSize: number;
  expectedBytes: number;
  sources: ModelSource[];
}

const LAMA_SOURCE_BASES: { label: string; base: string }[] = [
  { label: 'Hugging Face', base: 'https://huggingface.co/g-ronimo/lama/resolve/main/' },
  { label: 'HF Mirror', base: 'https://hf-mirror.com/g-ronimo/lama/resolve/main/' },
];

function sourcesFor(file: string): ModelSource[] {
  return LAMA_SOURCE_BASES.map((source) => ({ label: source.label, url: `${source.base}${file}` }));
}

export const MODELS: ModelDescriptor[] = [
  {
    id: 'lama-512-int8',
    label: 'LaMa 512 · INT8',
    description: '速度快，推荐日常使用',
    file: 'lama_512_int8.onnx',
    inputSize: 512,
    expectedBytes: 62_074_990,
    sources: sourcesFor('lama_512_int8.onnx'),
  },
  {
    id: 'lama-512-fp16',
    label: 'LaMa 512 · FP16',
    description: '精度更高，下载体积更大',
    file: 'lama_512_fp16.onnx',
    inputSize: 512,
    expectedBytes: 106_559_381,
    sources: sourcesFor('lama_512_fp16.onnx'),
  },
];

export const DEFAULT_MODEL_ID = MODELS[0].id;
export const MODEL_ID_STORAGE_KEY = 'paintx.model';
export const FAVORITE_MODEL_IDS_STORAGE_KEY = 'paintx.favorite-models';

export const MODEL_EXPECTED_BYTES = MODELS[0].expectedBytes;
export const MODEL_FILE = MODELS[0].file;
export const MODEL_SOURCES = MODELS[0].sources;

export function getModelById(id: string | null | undefined): ModelDescriptor {
  return MODELS.find((model) => model.id === id) ?? MODELS[0];
}

export function localModelUrl(model: ModelDescriptor): string {
  return `${import.meta.env.BASE_URL}models/${model.file}`;
}

export function modelCacheKey(model: ModelDescriptor): string {
  return `${import.meta.env.BASE_URL}__paintx_cache__/${model.file}`;
}

export const MODEL_INPUT_SIZE = 512;

export const ORT_ASSET_BASE = `${import.meta.env.BASE_URL}ort/`;

export const MODEL_CACHE_NAME = 'paintx-model-v1';

export const MIN_BRUSH = 4;
export const MAX_BRUSH = 240;

export const ACCEPTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/avif'];

export const DEFAULT_OUTPUT_FORMAT = 'image/png';
export const DEFAULT_JPEG_QUALITY = 0.92;
