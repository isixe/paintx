import type { WorkingColorSpace } from './colorspace';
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
 * Returns a full-resolution copy of the mask where every pixel above the
 * alpha threshold is opaque white. This normalizes the binary region masks
 * and antialiased brush strokes to the same mask representation before ROI
 * and bounds are derived, so the same effective selection behaves identically
 * in both edit modes.
 */
export function binarizeMaskCanvas(mask: HTMLCanvasElement): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, mask.width);
  canvas.height = Math.max(1, mask.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;

  ctx.drawImage(mask, 0, 0);
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] > ALPHA_THRESHOLD) {
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
      data[i + 3] = 255;
    } else {
      data[i] = 0;
      data[i + 1] = 0;
      data[i + 2] = 0;
      data[i + 3] = 0;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/**
 * Fraction of masked pixels in the final solid ROI mask. Used to reject
 * oversized selections: once the mask fills the packed LaMa input, the zeroed
 * pixels leave the model no visible context and the output collapses into a
 * dark smear instead of a plausible fill.
 */
export function maskCoverageRatio(solidMask: Uint8Array): number {
  if (!solidMask.length) return 0;
  let masked = 0;
  for (let i = 0; i < solidMask.length; i += 1) {
    if (solidMask[i] === 1) masked += 1;
  }
  return masked / solidMask.length;
}

/** Draws the 1-pixel repaint mask as an opaque white canvas for compositing. */
export function createSolidMaskCanvas(solidMask: Uint8Array, size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const image = new ImageData(size, size);
  const data = image.data;
  for (let i = 0; i < solidMask.length && i < size * size; i += 1) {
    if (solidMask[i] !== 1) continue;
    const base = i * 4;
    data[base] = 255;
    data[base + 1] = 255;
    data[base + 2] = 255;
    data[base + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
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
 * Soft alpha ramp derived from the final solid ROI mask. It is used as a
 * destination-in clip so the inpainted patch fades into the original.
 */
export function createFeatherMask(
  solidMask: HTMLCanvasElement,
  width: number,
  height: number,
  featherPx: number,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  if (featherPx > 0) {
    ctx.filter = `blur(${featherPx}px)`;
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(solidMask, 0, 0, solidMask.width, solidMask.height, 0, 0, canvas.width, canvas.height);
  ctx.filter = 'none';
  return canvas;
}

/**
 * Converts the inpainted 512x512 RGBA output into a feathered patch and
 * composites it onto a copy of the original image. The same solid mask used
 * for inference also clips the output, so region and brush selections with
 * the same resulting mask composite identically.
 */
export function composeResult(
  original: ImageBitmap | HTMLCanvasElement,
  patch512: HTMLCanvasElement,
  solidMask: HTMLCanvasElement,
  roi: Rect,
  imageWidth: number,
  imageHeight: number,
  featherPx: number,
  colorSpace: WorkingColorSpace = 'srgb',
): HTMLCanvasElement {
  const patch = document.createElement('canvas');
  patch.width = roi.w;
  patch.height = roi.h;
  const patchCtx = patch.getContext('2d', { colorSpace: 'srgb' });
  if (patchCtx) {
    patchCtx.imageSmoothingEnabled = true;
    patchCtx.imageSmoothingQuality = 'high';
    patchCtx.drawImage(patch512, 0, 0, 512, 512, 0, 0, roi.w, roi.h);
    const feather = createFeatherMask(solidMask, roi.w, roi.h, featherPx);
    patchCtx.globalCompositeOperation = 'destination-in';
    patchCtx.drawImage(feather, 0, 0);
    patchCtx.globalCompositeOperation = 'source-over';
  }

  const result = document.createElement('canvas');
  result.width = imageWidth;
  result.height = imageHeight;
  const ctx = result.getContext('2d', { colorSpace });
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
 * - `slbr-image`: image [1, 3, size, size] float32 in [0, 1] with the RGB
 *   kept intact and no mask tensor — SLBR predicts the watermark itself.
 */
export function buildModelTensors(
  roiPixels: ImageData,
  solidMask: Uint8Array,
  kind: ModelInputKind,
): ModelTensors {
  const area = solidMask.length;
  const rgb = roiPixels.data;

  if (kind === 'slbr-image') {
    const image = new Float32Array(3 * area);
    for (let i = 0; i < area; i += 1) {
      const base = i * 4;
      image[i] = rgb[base] / 255;
      image[area + i] = rgb[base + 1] / 255;
      image[area * 2 + i] = rgb[base + 2] / 255;
    }
    return { kind, image };
  }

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

/**
 * Grows a solid mask by `radius` pixels (4-neighborhood per pass). SLBR
 * predictions are conservative and can leave a faint watermark fringe at the
 * mask boundary, so the composited region is slightly dilated first.
 */
export function dilateSolidMask(solid: Uint8Array, size: number, radius = 1): Uint8Array {
  let current = solid;
  for (let pass = 0; pass < radius; pass += 1) {
    const next = new Uint8Array(current.length);
    for (let y = 0; y < size; y += 1) {
      const row = y * size;
      for (let x = 0; x < size; x += 1) {
        const i = row + x;
        if (
          current[i] === 1 ||
          (x > 0 && current[i - 1] === 1) ||
          (x < size - 1 && current[i + 1] === 1) ||
          (y > 0 && current[i - size] === 1) ||
          (y < size - 1 && current[i + size] === 1)
        ) {
          next[i] = 1;
        }
      }
    }
    current = next;
  }
  return current;
}

/** Intersection of two solid masks (1 only where both are 1). */
export function intersectSolidMasks(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(Math.min(a.length, b.length));
  for (let i = 0; i < out.length; i += 1) {
    out[i] = a[i] === 1 && b[i] === 1 ? 1 : 0;
  }
  return out;
}
