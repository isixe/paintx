import type { WorkingColorSpace } from './colorspace';

export type ToolMode = 'brush' | 'rect' | 'erase' | 'pan';

/**
 * Canvas interaction mode: manual mask painting, region recognition
 * (auto-detected regions used to enhance the existing mask), text
 * selection (OCR-detected text boxes used to build the mask) or SLBR
 * selection (painted selection processed by the SLBR watermark removal
 * model, which localizes the watermark itself and restores the background).
 */
export type EditMode = 'paint' | 'region' | 'text' | 'watermark';

/**
 * One OCR-detected text instance. `x/y/w/h` is the full text box at the
 * image's original resolution (already includes the unclip expansion). When
 * the user drags the box, `x/y` shift with it.
 */
export interface TextBox {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Mean detector confidence of the text component, 0..1. */
  score: number;
  /** Recognized content; null until the recognizer has run. */
  text: string | null;
  /** True once `text` has been filled by the recognizer. */
  recognized: boolean;
  selected: boolean;
}

export type OutputFormat = 'image/png' | 'image/jpeg' | 'image/webp';

export interface ImageSource {
  bitmap: ImageBitmap;
  width: number;
  height: number;
  name: string;
  fileSize: number;
  /** Working color space used for result composition and export. */
  colorSpace: WorkingColorSpace;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LoadProgress {
  stage: 'model' | 'inference' | 'prepare';
  loaded: number;
  total: number;
  label?: string;
}

export interface InpaintOutcome {
  canvas: HTMLCanvasElement;
  roi: Rect;
  inferenceMs: number;
  original: ImageBitmap;
}

export interface ModelStatus {
  state: 'idle' | 'loading' | 'ready' | 'error';
  source: string | null;
  bytes: number;
  error: string | null;
  cached: boolean;
}
