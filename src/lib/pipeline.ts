import { MODEL_INPUT_SIZE, type ModelDescriptor } from './config';
import { t } from './i18n';
import type { Inpainter } from './inpainter';
import { buildModelTensors, composeResult, computeRoi, getMaskBounds } from './mask';
import type { InpaintOutcome } from './types';

export interface InpaintOptions {
  bitmap: ImageBitmap;
  maskCanvas: HTMLCanvasElement;
  inpainter: Inpainter;
  model: ModelDescriptor;
  featherPx?: number;
  onStage?: (stage: 'prepare' | 'inference') => void;
}

export async function inpaintImage(options: InpaintOptions): Promise<InpaintOutcome> {
  const { bitmap, maskCanvas, inpainter, model, onStage } = options;
  const size = model.inputSize ?? MODEL_INPUT_SIZE;

  const bounds = getMaskBounds(maskCanvas);
  if (!bounds) {
    throw new Error(t('errMaskRequired'));
  }

  const roi = computeRoi(bounds, bitmap.width, bitmap.height);
  onStage?.('prepare');

  const roiCanvas = document.createElement('canvas');
  roiCanvas.width = size;
  roiCanvas.height = size;
  const roiCtx = roiCanvas.getContext('2d', { willReadFrequently: true });
  if (!roiCtx) throw new Error(t('errCanvasContext'));

  roiCtx.imageSmoothingEnabled = true;
  roiCtx.imageSmoothingQuality = 'high';
  roiCtx.drawImage(bitmap, roi.x, roi.y, roi.w, roi.h, 0, 0, size, size);

  const mask512 = document.createElement('canvas');
  mask512.width = size;
  mask512.height = size;
  const maskCtx = mask512.getContext('2d', { willReadFrequently: true });
  if (!maskCtx) throw new Error(t('errCanvasContext'));
  maskCtx.imageSmoothingEnabled = true;
  maskCtx.drawImage(maskCanvas, roi.x, roi.y, roi.w, roi.h, 0, 0, size, size);

  const roiPixels = roiCtx.getImageData(0, 0, size, size);
  const roiMask = maskCtx.getImageData(0, 0, size, size);
  const tensors = buildModelTensors(roiPixels, roiMask, size, model.input);

  onStage?.('inference');
  const { data, ms } = await inpainter.run(tensors, size);

  const patch512 = document.createElement('canvas');
  patch512.width = size;
  patch512.height = size;
  const patchCtx = patch512.getContext('2d');
  if (!patchCtx) throw new Error(t('errCanvasContext'));
  patchCtx.putImageData(new ImageData(data, size, size), 0, 0);

  const feather = options.featherPx ?? Math.max(2, Math.round((roi.w / size) * 3));
  const canvas = composeResult(bitmap, patch512, maskCanvas, roi, bitmap.width, bitmap.height, feather);

  return { canvas, roi, inferenceMs: ms, original: bitmap };
}
