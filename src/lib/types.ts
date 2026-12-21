export type ToolMode = 'brush' | 'rect' | 'erase' | 'pan';

export type OutputFormat = 'image/png' | 'image/jpeg' | 'image/webp';

export interface ImageSource {
  bitmap: ImageBitmap;
  width: number;
  height: number;
  name: string;
  fileSize: number;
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
