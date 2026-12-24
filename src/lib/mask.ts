import type { ModelInputKind, ModelTensors } from './config';
import type { Rect } from './types';

const ALPHA_THRESHOLD = 8;

/**
 * Finds the bounding box of painted mask pixels. The mask is sampled at a
 * reduced resolution first so 4K canvases do not stall the UI thread.
 */
export function getMaskBounds(mask: HTMLCanvasElement): Rect | null {
  if (!mask.width || !mask.height) return null;

  const maxDim = 768;
  const scale = Math.min(1, maxDim / Math.max(mask.width, mask.height));
  const w = Math.max(1, Math.round(mask.width * scale));
  const h = Math.max(1, Math.round(mask.height * scale));

  const probe = document.createElement('canvas');
  probe.width = w;
  probe.height = h;
  const ctx = probe.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(mask, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    for (let x = 0; x < w; x += 1) {
      if (data[(row + x) * 4 + 3] > ALPHA_THRESHOLD) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < 0) return null;

  const inv = 1 / scale;
  return {
    x: Math.floor(minX * inv),
    y: Math.floor(minY * inv),
    w: Math.ceil((maxX - minX + 1) * inv),
    h: Math.ceil((maxY - minY + 1) * inv),
  };
}

export function hasMaskContent(mask: HTMLCanvasElement): boolean {
  return getMaskBounds(mask) !== null;
}

/**
 * Expands the mask bounds into a square region of interest with enough
 * surrounding context for LaMa to hallucinate a plausible fill.
 */
export function computeRoi(bounds: Rect, imageWidth: number, imageHeight: number): Rect {
  const shortest = Math.min(imageWidth, imageHeight);
  const pad = Math.max(32, Math.round(Math.max(bounds.w, bounds.h) * 0.35));
  let side = Math.round(Math.max(bounds.w, bounds.h) + pad * 2);

  side = Math.max(1, Math.min(side, shortest));

  const cx = bounds.x + bounds.w / 2;
  const cy = bounds.y + bounds.h / 2;

  let x = Math.round(cx - side / 2);
  let y = Math.round(cy - side / 2);
  x = Math.min(Math.max(0, x), Math.max(0, imageWidth - side));
  y = Math.min(Math.max(0, y), Math.max(0, imageHeight - side));

  return { x, y, w: side, h: side };
}

/**
 * Soft alpha ramp derived from the painted mask. It is used as a
 * destination-in clip so the inpainted patch fades into the original.
 */
export function createFeatherMask(mask: HTMLCanvasElement, roi: Rect, featherPx: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, roi.w);
  canvas.height = Math.max(1, roi.h);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  if (featherPx > 0) {
    ctx.filter = `blur(${featherPx}px)`;
  }
  ctx.drawImage(mask, roi.x, roi.y, roi.w, roi.h, 0, 0, roi.w, roi.h);
  ctx.filter = 'none';
  return canvas;
}

/**
 * Converts the inpainted 512x512 RGBA output into a feathered patch and
 * composites it onto a copy of the original image.
 */
export function composeResult(
  original: ImageBitmap | HTMLCanvasElement,
  patch512: HTMLCanvasElement,
  mask: HTMLCanvasElement,
  roi: Rect,
  imageWidth: number,
  imageHeight: number,
  featherPx: number,
): HTMLCanvasElement {
  const patch = document.createElement('canvas');
  patch.width = roi.w;
  patch.height = roi.h;
  const patchCtx = patch.getContext('2d');
  if (patchCtx) {
    patchCtx.imageSmoothingEnabled = true;
    patchCtx.imageSmoothingQuality = 'high';
    patchCtx.drawImage(patch512, 0, 0, 512, 512, 0, 0, roi.w, roi.h);
    const feather = createFeatherMask(mask, roi, featherPx);
    patchCtx.globalCompositeOperation = 'destination-in';
    patchCtx.drawImage(feather, 0, 0);
    patchCtx.globalCompositeOperation = 'source-over';
  }

  const result = document.createElement('canvas');
  result.width = imageWidth;
  result.height = imageHeight;
  const ctx = result.getContext('2d');
  if (ctx) {
    ctx.drawImage(original, 0, 0, imageWidth, imageHeight);
    ctx.drawImage(patch, roi.x, roi.y);
  }
  return result;
}

/**
 * Converts the painted mask into a strictly binary mask and fills enclosed
 * holes. LaMa is sensitive to semi-transparent edges and gaps: the model
 * expects a pure 0/1 mask whose interior is solid.
 */
export function buildSolidMask(maskData: Uint8ClampedArray, size: number): Uint8Array {
  const area = size * size;
  const solid = new Uint8Array(area);

  for (let i = 0; i < area; i += 1) {
    solid[i] = maskData[i * 4 + 3] > ALPHA_THRESHOLD ? 1 : 0;
  }

  // Flood fill the exterior from the border. Any unpainted pixel that the
  // flood fill cannot reach is an enclosed hole, so it becomes part of the mask.
  const exterior = new Uint8Array(area);
  const queue = new Int32Array(area);
  let head = 0;
  let tail = 0;

  const enqueue = (index: number) => {
    if (solid[index] || exterior[index]) return;
    exterior[index] = 1;
    queue[tail] = index;
    tail += 1;
  };

  for (let x = 0; x < size; x += 1) {
    enqueue(x);
    enqueue((size - 1) * size + x);
  }
  for (let y = 0; y < size; y += 1) {
    enqueue(y * size);
    enqueue(y * size + size - 1);
  }

  while (head < tail) {
    const index = queue[head];
    head += 1;
    const x = index % size;
    const y = (index - x) / size;
    if (x > 0) enqueue(index - 1);
    if (x < size - 1) enqueue(index + 1);
    if (y > 0) enqueue(index - size);
    if (y < size - 1) enqueue(index + size);
  }

  for (let i = 0; i < area; i += 1) {
    if (!solid[i] && !exterior[i]) solid[i] = 1;
  }

  return solid;
}

/**
 * Packs the painted ROI into the tensor set expected by the model's ONNX
 * export. Every variant starts from the same solid binary mask (1 = repaint);
 * only the tensor layout and mask polarity differ:
 * - `lama-packed`: one [1, 4, size, size] float32 — RGB with masked pixels
 *   zeroed + binary mask channel. LaMa-only packed layout.
 * - `image-mask-f32`: image [1, 3, size, size] float32 in [0, 1] with RGB
 *   kept intact + mask [1, 1, size, size] float32, 1 = repaint.
 * - `image-mask-u8`: image [1, 3, size, size] uint8 raw RGB + INVERTED mask
 *   [1, 1, size, size] uint8, 255 = keep and 0 = repaint (MI-GAN).
 */
export function buildModelTensors(
  roiPixels: ImageData,
  roiMask: ImageData,
  size: number,
  kind: ModelInputKind,
): ModelTensors {
  const area = size * size;
  const rgb = roiPixels.data;
  const solidMask = buildSolidMask(roiMask.data, size);

  if (kind === 'image-mask-u8') {
    const image = new Uint8Array(3 * area);
    const mask = new Uint8Array(area);
    for (let i = 0; i < area; i += 1) {
      const base = i * 4;
      image[i] = rgb[base];
      image[area + i] = rgb[base + 1];
      image[area * 2 + i] = rgb[base + 2];
      // MI-GAN polarity: 255 = keep, 0 = repaint.
      mask[i] = solidMask[i] === 1 ? 0 : 255;
    }
    return { kind, image, mask };
  }

  if (kind === 'image-mask-f32') {
    const image = new Float32Array(3 * area);
    const mask = new Float32Array(area);
    for (let i = 0; i < area; i += 1) {
      const base = i * 4;
      image[i] = rgb[base] / 255;
      image[area + i] = rgb[base + 1] / 255;
      image[area * 2 + i] = rgb[base + 2] / 255;
      mask[i] = solidMask[i] === 1 ? 1 : 0;
    }
    return { kind, image, mask };
  }

  const out = new Float32Array(4 * area);
  for (let i = 0; i < area; i += 1) {
    const masked = solidMask[i] === 1;
    const base = i * 4;
    out[i] = masked ? 0 : rgb[base] / 255;
    out[area + i] = masked ? 0 : rgb[base + 1] / 255;
    out[area * 2 + i] = masked ? 0 : rgb[base + 2] / 255;
    out[area * 3 + i] = masked ? 1 : 0;
  }
  return { kind: 'lama-packed', input: out };
}

/** Converts a uint8 [1, 3, size, size] NCHW output into a visible RGBA buffer. */
export function uint8OutputToRgba(values: Uint8Array, size: number): Uint8ClampedArray {
  const area = size * size;
  const out = new Uint8ClampedArray(area * 4);

  for (let i = 0; i < area; i += 1) {
    out[i * 4] = values[i];
    out[i * 4 + 1] = values[area + i];
    out[i * 4 + 2] = values[area * 2 + i];
    out[i * 4 + 3] = 255;
  }

  return out;
}

/** Scales any float model output back into a visible RGBA buffer. */
export function floatOutputToRgba(values: Float32Array, size: number): Uint8ClampedArray {
  const area = size * size;
  const out = new Uint8ClampedArray(area * 4);

  let peak = 0;
  for (let i = 0; i < area * 3; i += 1) {
    const v = values[i];
    if (v > peak) peak = v;
  }
  const scale = peak > 2 ? 1 : 255;

  for (let i = 0; i < area; i += 1) {
    out[i * 4] = values[i] * scale;
    out[i * 4 + 1] = values[area + i] * scale;
    out[i * 4 + 2] = values[area * 2 + i] * scale;
    out[i * 4 + 3] = 255;
  }

  return out;
}
