import type { WorkingColorSpace } from './colorspace';
import { MODEL_INPUT_SIZE, type ModelDescriptor } from './config';
import { t } from './i18n';
import type { Inpainter } from './inpainter';
import {
  binarizeMaskCanvas,
  buildModelTensors,
  buildSolidMask,
  composeResult,
  computeRoi,
  createSolidMaskCanvas,
  dilateSolidMask,
  getMaskBounds,
  intersectSolidMasks,
  maskCoverageRatio,
} from './mask';
import type { InpaintOutcome } from './types';

/**
 * Packed LaMa zeroes every repainted pixel, so once the mask fills most of the
 * ROI the model runs without visible context and the output collapses to a
 * dark smear. Measured on the shipped exports: coverage up to ~80% still fills
 * plausibly, ~97% visibly degrades, ~100% turns near-black; real photos decay
 * earlier than the synthetic probe, so the limit is set at 85%. Runs above
 * this ratio are rejected with a hint to switch models.
 */
const MAX_PACKED_MASK_COVERAGE = 0.85;

export interface InpaintOptions {
  bitmap: ImageBitmap;
  maskCanvas: HTMLCanvasElement;
  inpainter: Inpainter;
  model: ModelDescriptor;
  featherPx?: number;
  /** Working color space for the composed result; model tensors stay sRGB. */
  colorSpace?: WorkingColorSpace;
  onStage?: (stage: 'prepare' | 'inference') => void;
}

export async function inpaintImage(options: InpaintOptions): Promise<InpaintOutcome> {
  const { bitmap, maskCanvas, inpainter, model, onStage } = options;
  const size = model.inputSize ?? MODEL_INPUT_SIZE;

  const normalizedMask = binarizeMaskCanvas(maskCanvas);
  const bounds = getMaskBounds(normalizedMask);
  if (!bounds) {
    throw new Error(t('errMaskRequired'));
  }

  const roi = computeRoi(bounds, bitmap.width, bitmap.height);
  onStage?.('prepare');

  const roiCanvas = document.createElement('canvas');
  roiCanvas.width = size;
  roiCanvas.height = size;
  const roiCtx = roiCanvas.getContext('2d', { colorSpace: 'srgb', willReadFrequently: true });
  if (!roiCtx) throw new Error(t('errCanvasContext'));

  roiCtx.imageSmoothingEnabled = true;
  roiCtx.imageSmoothingQuality = 'high';
  roiCtx.drawImage(bitmap, roi.x, roi.y, roi.w, roi.h, 0, 0, size, size);

  const mask512 = document.createElement('canvas');
  mask512.width = size;
  mask512.height = size;
  const maskCtx = mask512.getContext('2d', {
    colorSpace: 'srgb',
    willReadFrequently: true,
  });
  if (!maskCtx) throw new Error(t('errCanvasContext'));
  maskCtx.imageSmoothingEnabled = true;
  maskCtx.drawImage(normalizedMask, roi.x, roi.y, roi.w, roi.h, 0, 0, size, size);

  const roiPixels = roiCtx.getImageData(0, 0, size, size);
  const roiMask = maskCtx.getImageData(0, 0, size, size);
  const solidMask = buildSolidMask(roiMask.data, size);

  // Only the packed layout zeroes masked pixels; the other input kinds keep
  // the image intact under the mask, so they survive full-coverage selections.
  if (model.input === 'lama-packed') {
    const coverage = maskCoverageRatio(solidMask);
    if (coverage > MAX_PACKED_MASK_COVERAGE) {
      throw new Error(t('errMaskTooLarge', { percent: Math.round(coverage * 100) }));
    }
  }

  const tensors = buildModelTensors(roiPixels, solidMask, model.input);

  onStage?.('inference');
  const { data, ms, mask } = await inpainter.run(tensors, size);

  // SLBR restores the background and predicts the watermark itself: only the
  // predicted watermark pixels inside the user's selection are replaced, so
  // untouched pixels of the selection keep their original values.
  let resultMask = solidMask;
  if (model.input === 'slbr-image') {
    if (!mask) throw new Error(t('errWatermarkNotFound'));
    // The worker already thresholds the mask output into a binary Uint8Array.
    // SLBR predictions are conservative; a slight dilation avoids leaving a
    // faint watermark fringe at the mask boundary.
    const dilated = dilateSolidMask(mask, size, 1);
    resultMask = intersectSolidMasks(dilated, solidMask);
    if (!resultMask.some((value) => value === 1)) {
      throw new Error(t('errWatermarkNotFound'));
    }
  }

  const patch512 = document.createElement('canvas');
  patch512.width = size;
  patch512.height = size;
  const patchCtx = patch512.getContext('2d', { colorSpace: 'srgb' });
  if (!patchCtx) throw new Error(t('errCanvasContext'));
  patchCtx.putImageData(new ImageData(data, size, size), 0, 0);

  const feather = options.featherPx ?? Math.max(2, Math.round((roi.w / size) * 3));
  const solidMaskCanvas = createSolidMaskCanvas(resultMask, size);
  const canvas = composeResult(
    bitmap,
    patch512,
    solidMaskCanvas,
    roi,
    bitmap.width,
    bitmap.height,
    feather,
    options.colorSpace ?? 'srgb',
  );

  return { canvas, roi, inferenceMs: ms, original: bitmap };
}
