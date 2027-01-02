<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useEventListener, useResizeObserver } from '@vueuse/core';
import Slider from '@/components/ui/Slider.vue';
import { preferredDisplayColorSpace } from '@/lib/colorspace';
import { t } from '@/lib/i18n';
import { hasMaskContent } from '@/lib/mask';
import type { EditMode, TextBox, ToolMode } from '@/lib/types';

const MAX_HISTORY = 40;
const MIN_ZOOM = 0.02;
const MAX_ZOOM = 32;

const props = withDefaults(
  defineProps<{
    image: ImageBitmap | null;
    tool: ToolMode;
    brushSize: number;
    maskVisible: boolean;
    /** Interaction mode; 'region' detects image regions by click to enhance the mask. */
    mode?: EditMode;
    /**
     * AI region detection callback (MobileSAM): resolves the binary mask
     * (1 = foreground) of the clicked region at the image's original size.
     */
    detectRegion?: (point: { x: number; y: number }) => Promise<Uint8Array | null>;
    /** OCR-detected text instances shown and interacted with in text mode. */
    textBoxes?: TextBox[];
    busy?: boolean;
  }>(),
  { mode: 'paint', detectRegion: undefined, textBoxes: undefined },
);

const emit = defineEmits<{
  'mask-change': [value: boolean];
  'history-change': [value: { canUndo: boolean; canRedo: boolean }];
  'mask-branch': [];
  'view-change': [value: { zoom: number }];
  'update:brushSize': [value: number];
  'select-box': [id: number];
  'move-box': [payload: { id: number; dx: number; dy: number }];
}>();

const containerRef = ref<HTMLDivElement | null>(null);
const canvasRef = ref<HTMLCanvasElement | null>(null);
const isPanning = ref(false);

let ctx: CanvasRenderingContext2D | null = null;
let maskCanvas: HTMLCanvasElement | null = null;
let maskCtx: CanvasRenderingContext2D | null = null;
let tintCanvas: HTMLCanvasElement | null = null;
let tintCtx: CanvasRenderingContext2D | null = null;

const zoom = ref(1);
const panX = ref(0);
const panY = ref(0);
const hasMask = ref(false);
const history = ref<Blob[]>([]);
const cursorIndex = ref(-1);
const brushMenu = ref<{ x: number; y: number } | null>(null);

let cursor: { x: number; y: number } | null = null;
let rafId = 0;

type Interaction = 'idle' | 'paint' | 'pan' | 'pinch' | 'region' | 'text';
let interaction: Interaction = 'idle';
let activePointer: number | null = null;
let panStart = { x: 0, y: 0, panX: 0, panY: 0 };
const activePointers = new Map<number, { x: number; y: number }>();
let pinchStart = { dist: 1, midX: 0, midY: 0, zoom: 1, panX: 0, panY: 0 };
let lastPoint: { x: number; y: number } | null = null;
let rectStart: { x: number; y: number } | null = null;
let rectEnd: { x: number; y: number } | null = null;
let strokeDirty = false;
let restoreToken = 0;
let longPressTimer = 0;
let longPressPoint: { x: number; y: number } | null = null;
// Pending region-mode click: screen anchor for drag detection and the image
// point the recognition would run from.
let regionStart: { x: number; y: number } | null = null;
let regionPoint: { x: number; y: number } | null = null;
// Text-mode box drag: id plus the accumulated image-space delta since the
// pointer went down (used for the click-vs-drag threshold and incremental moves).
let textBoxDrag: { id: number; dx: number; dy: number; start: { x: number; y: number } } | null = null;
// True while an AI region detection is in flight; blocks re-entrant clicks.
const detecting = ref(false);

const regionSelecting = computed(() => props.mode === 'region' && props.tool !== 'erase');

const wrapperClass = computed(() => [
  'checkerboard relative h-full w-full touch-none overflow-hidden select-none',
  props.tool === 'pan'
    ? 'cursor-grab'
    : regionSelecting.value || props.tool === 'rect'
      ? 'cursor-crosshair'
      : 'cursor-none',
]);

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function scheduleRender() {
  if (rafId) return;
  rafId = requestAnimationFrame(() => {
    rafId = 0;
    render();
  });
}

function emitHistory() {
  emit('history-change', {
    canUndo: cursorIndex.value >= 0,
    canRedo: cursorIndex.value < history.value.length - 1,
  });
}

function emitView() {
  emit('view-change', { zoom: zoom.value });
}

function toImagePoint(clientX: number, clientY: number) {
  const canvas = canvasRef.value;
  if (!canvas) return null;
  const rect = canvas.getBoundingClientRect();
  return {
    x: (clientX - rect.left - panX.value) / zoom.value,
    y: (clientY - rect.top - panY.value) / zoom.value,
  };
}

function clampToImage(point: { x: number; y: number }) {
  const img = props.image;
  if (!img) return point;
  return { x: clamp(point.x, 0, img.width), y: clamp(point.y, 0, img.height) };
}

/** Topmost text box containing the image-space point, if any. */
function hitTestBox(point: { x: number; y: number }): TextBox | null {
  const boxes = props.textBoxes;
  if (!boxes) return null;
  for (let i = boxes.length - 1; i >= 0; i -= 1) {
    const box = boxes[i];
    if (point.x >= box.x && point.x <= box.x + box.w && point.y >= box.y && point.y <= box.y + box.h) {
      return box;
    }
  }
  return null;
}

function render() {
  const canvas = canvasRef.value;
  const container = containerRef.value;
  if (!canvas || !container) return;

  const cw = container.clientWidth;
  const ch = container.clientHeight;
  if (!cw || !ch) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const pixelW = Math.round(cw * dpr);
  const pixelH = Math.round(ch * dpr);
  if (canvas.width !== pixelW || canvas.height !== pixelH) {
    canvas.width = pixelW;
    canvas.height = pixelH;
  }
  if (!ctx) ctx = canvas.getContext('2d', { colorSpace: preferredDisplayColorSpace() });
  if (!ctx) return;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cw, ch);

  const img = props.image;
  if (!img) return;

  ctx.save();
  ctx.translate(panX.value, panY.value);
  ctx.scale(zoom.value, zoom.value);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, img.width, img.height);

  if (props.maskVisible && tintCanvas && (hasMask.value || interaction === 'paint')) {
    ctx.globalAlpha = 0.5;
    ctx.drawImage(tintCanvas, 0, 0);
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  if (rectStart && rectEnd) {
    const x = Math.min(rectStart.x, rectEnd.x) * zoom.value + panX.value;
    const y = Math.min(rectStart.y, rectEnd.y) * zoom.value + panY.value;
    const w = Math.abs(rectEnd.x - rectStart.x) * zoom.value;
    const h = Math.abs(rectEnd.y - rectStart.y) * zoom.value;
    ctx.save();
    ctx.fillStyle = props.tool === 'erase' ? 'rgba(255,255,255,0.12)' : 'rgba(239,68,68,0.32)';
    ctx.strokeStyle = props.tool === 'erase' ? 'rgba(255,255,255,0.9)' : '#fca5a5';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }

  // Text-mode overlays live in screen space so boxes and labels keep a crisp
  // constant outline width at any zoom level.
  if (props.mode === 'text' && props.textBoxes && props.textBoxes.length > 0) {
    ctx.save();
    ctx.font = '12px ui-sans-serif, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < props.textBoxes.length; i += 1) {
      const box = props.textBoxes[i];
      const sx = box.x * zoom.value + panX.value;
      const sy = box.y * zoom.value + panY.value;
      const sw = box.w * zoom.value;
      const sh = box.h * zoom.value;
      if (sw < 2 || sh < 2) continue;

      if (box.selected) {
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(239,68,68,0.08)';
        ctx.fillRect(sx, sy, sw, sh);
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#ef4444';
      } else {
        ctx.setLineDash([5, 4]);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      }
      ctx.strokeRect(sx, sy, sw, sh);

      const label = box.text ? box.text : `#${i + 1}`;
      const padX = 4;
      const labelH = 16;
      const labelW = ctx.measureText(label).width + padX * 2;
      let labelY = sy - labelH - 2;
      if (labelY < 2) labelY = sy + sh + 2;
      ctx.setLineDash([]);
      ctx.fillStyle = box.selected ? 'rgba(239,68,68,0.92)' : 'rgba(0,0,0,0.62)';
      ctx.fillRect(sx, labelY, labelW, labelH);
      ctx.fillStyle = box.selected ? '#ffffff' : 'rgba(255,255,255,0.92)';
      ctx.fillText(label, sx + padX, labelY + labelH / 2 + 0.5);
    }
    ctx.restore();
  }

  const showBrushRing =
    !props.busy &&
    cursor &&
    (props.mode === 'paint' || props.mode === 'watermark' || props.tool === 'erase') &&
    (props.tool === 'brush' || props.tool === 'erase') &&
    interaction !== 'pan' &&
    interaction !== 'pinch';
  if (showBrushRing && cursor) {
    const radius = Math.max(2.5, (props.brushSize * zoom.value) / 2);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cursor.x, cursor.y, radius, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(0,0,0,0.65)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 1.25;
    ctx.stroke();
    ctx.restore();
  }
}

function fitView() {
  const container = containerRef.value;
  const img = props.image;
  if (!container || !img) return;

  const cw = container.clientWidth;
  const ch = container.clientHeight;
  if (!cw || !ch) return;

  const pad = 36;
  const scale = Math.min((cw - pad * 2) / img.width, (ch - pad * 2) / img.height, 1);
  zoom.value = Math.max(MIN_ZOOM, scale);
  panX.value = Math.round((cw - img.width * zoom.value) / 2);
  panY.value = Math.round((ch - img.height * zoom.value) / 2);
  emitView();
  scheduleRender();
}

function zoomAround(nextZoom: number, screenX: number, screenY: number) {
  const next = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM);
  const imgX = (screenX - panX.value) / zoom.value;
  const imgY = (screenY - panY.value) / zoom.value;
  zoom.value = next;
  panX.value = screenX - imgX * next;
  panY.value = screenY - imgY * next;
  emitView();
  scheduleRender();
}

function zoomBy(factor: number) {
  const container = containerRef.value;
  if (!container) return;
  zoomAround(zoom.value * factor, container.clientWidth / 2, container.clientHeight / 2);
}

/** Begin a two-finger pinch anchored at the current midpoint. */
function startPinch() {
  const [a, b] = [...activePointers.values()];
  if (!a || !b) return;
  const rect = canvasRef.value?.getBoundingClientRect();
  const offsetX = rect?.left ?? 0;
  const offsetY = rect?.top ?? 0;
  interaction = 'pinch';
  isPanning.value = false;
  activePointer = null;
  rectStart = null;
  rectEnd = null;
  lastPoint = null;
  regionStart = null;
  regionPoint = null;
  textBoxDrag = null;
  pinchStart = {
    dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
    midX: (a.x + b.x) / 2 - offsetX,
    midY: (a.y + b.y) / 2 - offsetY,
    zoom: zoom.value,
    panX: panX.value,
    panY: panY.value,
  };
  scheduleRender();
}

/** Zoom and pan so the pinched content stays anchored under the moving midpoint. */
function applyPinch() {
  const [a, b] = [...activePointers.values()];
  const rect = canvasRef.value?.getBoundingClientRect();
  if (!a || !b || !rect) return;
  const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
  const midX = (a.x + b.x) / 2 - rect.left;
  const midY = (a.y + b.y) / 2 - rect.top;
  const next = clamp((pinchStart.zoom * dist) / pinchStart.dist, MIN_ZOOM, MAX_ZOOM);
  const contentX = (pinchStart.midX - pinchStart.panX) / pinchStart.zoom;
  const contentY = (pinchStart.midY - pinchStart.panY) / pinchStart.zoom;
  zoom.value = next;
  panX.value = midX - contentX * next;
  panY.value = midY - contentY * next;
  emitView();
  scheduleRender();
}

/** Revert an in-progress stroke that was interrupted by a second finger or a touch long-press. */
function cancelStroke() {
  rectStart = null;
  rectEnd = null;
  lastPoint = null;
  strokeDirty = false;
  void restoreFromHistory(cursorIndex.value);
}

/** Forget a pending touch long-press timer and its anchor point. */
function clearLongPress() {
  if (longPressTimer) {
    window.clearTimeout(longPressTimer);
    longPressTimer = 0;
  }
  longPressPoint = null;
}

/** A held-still touch opens the brush menu instead of leaving a painted dot. */
function onLongPress() {
  longPressTimer = 0;
  const point = longPressPoint;
  longPressPoint = null;
  if (interaction !== 'paint') return;
  cancelStroke();
  interaction = 'idle';
  activePointer = null;
  scheduleRender();
  if (point) openBrushMenuAt(point.x, point.y);
}

function clearMaskInternal() {
  if (maskCtx && maskCanvas) {
    maskCtx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
  }
  if (tintCtx && tintCanvas) {
    tintCtx.clearRect(0, 0, tintCanvas.width, tintCanvas.height);
  }
}

function rebuildTint() {
  if (!tintCtx || !tintCanvas || !maskCanvas) return;
  const w = tintCanvas.width;
  const h = tintCanvas.height;
  tintCtx.globalCompositeOperation = 'source-over';
  tintCtx.clearRect(0, 0, w, h);
  tintCtx.drawImage(maskCanvas, 0, 0);
  tintCtx.globalCompositeOperation = 'source-in';
  tintCtx.fillStyle = '#ef4444';
  tintCtx.fillRect(0, 0, w, h);
  tintCtx.globalCompositeOperation = 'source-over';
}

function refreshHasMask() {
  const next = maskCanvas ? hasMaskContent(maskCanvas) : false;
  if (next !== hasMask.value) {
    hasMask.value = next;
    emit('mask-change', next);
  }
  return next;
}

function snapshotMask(): Promise<Blob | null> {
  if (!maskCanvas) return Promise.resolve(null);
  return new Promise((resolve) => {
    maskCanvas!.toBlob((blob) => resolve(blob), 'image/png');
  });
}

async function commitStroke() {
  const blob = await snapshotMask();
  if (!blob) return;
  const next = history.value.slice(0, cursorIndex.value + 1);
  next.push(blob);
  if (next.length > MAX_HISTORY) next.splice(0, next.length - MAX_HISTORY);
  history.value = next;
  cursorIndex.value = next.length - 1;
  emit('mask-branch');
  emitHistory();
  refreshHasMask();
  scheduleRender();
}

async function restoreFromHistory(index: number) {
  if (!maskCanvas || !maskCtx || !tintCanvas) return;
  const token = ++restoreToken;

  if (index < 0) {
    clearMaskInternal();
  } else {
    const blob = history.value[index];
    if (!blob) return;
    try {
      const bitmap = await createImageBitmap(blob);
      if (token !== restoreToken) {
        bitmap.close();
        return;
      }
      maskCtx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
      maskCtx.drawImage(bitmap, 0, 0);
      bitmap.close();
      rebuildTint();
    } catch {
      return;
    }
  }

  if (token !== restoreToken) return;
  cursorIndex.value = index;
  emitHistory();
  refreshHasMask();
  scheduleRender();
}

function undo() {
  if (cursorIndex.value >= 0) void restoreFromHistory(cursorIndex.value - 1);
}

function redo() {
  if (cursorIndex.value < history.value.length - 1) {
    void restoreFromHistory(cursorIndex.value + 1);
  }
}

function clearMask() {
  restoreToken += 1;
  interaction = 'idle';
  activePointer = null;
  activePointers.clear();
  clearLongPress();
  rectStart = null;
  rectEnd = null;
  lastPoint = null;
  regionStart = null;
  regionPoint = null;
  strokeDirty = false;
  clearMaskInternal();
  history.value = [];
  cursorIndex.value = -1;
  hasMask.value = false;
  emit('mask-change', false);
  emitHistory();
  scheduleRender();
}

async function importMask(blob: Blob) {
  if (!maskCanvas || !maskCtx || !tintCanvas) return;
  const token = ++restoreToken;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    return;
  }
  if (token !== restoreToken || !maskCanvas || !maskCtx || !tintCanvas) {
    bitmap.close();
    return;
  }
  maskCtx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
  maskCtx.imageSmoothingEnabled = true;
  maskCtx.imageSmoothingQuality = 'high';
  maskCtx.drawImage(bitmap, 0, 0, maskCanvas.width, maskCanvas.height);
  bitmap.close();
  if (token !== restoreToken) return;
  rebuildTint();
  history.value = [blob];
  cursorIndex.value = 0;
  emitHistory();
  refreshHasMask();
  scheduleRender();
}

function paintDot(point: { x: number; y: number }) {
  if (!maskCtx || !tintCtx) return;
  const radius = props.brushSize / 2;
  const erase = props.tool === 'erase';

  maskCtx.save();
  maskCtx.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
  maskCtx.fillStyle = '#ffffff';
  maskCtx.beginPath();
  maskCtx.arc(point.x, point.y, radius, 0, Math.PI * 2);
  maskCtx.fill();
  maskCtx.restore();

  tintCtx.save();
  tintCtx.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
  tintCtx.fillStyle = '#ef4444';
  tintCtx.beginPath();
  tintCtx.arc(point.x, point.y, radius, 0, Math.PI * 2);
  tintCtx.fill();
  tintCtx.restore();

  strokeDirty = true;
}

function paintSegment(from: { x: number; y: number }, to: { x: number; y: number }) {
  if (!maskCtx || !tintCtx) return;
  const erase = props.tool === 'erase';

  for (const [target, color] of [
    [maskCtx, '#ffffff'],
    [tintCtx, '#ef4444'],
  ] as const) {
    target.save();
    target.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
    target.strokeStyle = color;
    target.fillStyle = color;
    target.lineWidth = props.brushSize;
    target.lineCap = 'round';
    target.lineJoin = 'round';
    target.beginPath();
    target.moveTo(from.x, from.y);
    target.lineTo(to.x, to.y);
    target.stroke();
    target.restore();
  }

  if (from.x !== to.x || from.y !== to.y) strokeDirty = true;
}

function fillRectMask(start: { x: number; y: number }, end: { x: number; y: number }) {
  if (!maskCtx || !tintCtx) return;
  const x = Math.min(start.x, end.x);
  const y = Math.min(start.y, end.y);
  const w = Math.abs(end.x - start.x);
  const h = Math.abs(end.y - start.y);
  if (w < 1 || h < 1) return;

  const erase = props.tool === 'erase';

  maskCtx.save();
  maskCtx.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
  maskCtx.fillStyle = '#ffffff';
  maskCtx.fillRect(x, y, w, h);
  maskCtx.restore();

  tintCtx.save();
  tintCtx.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
  tintCtx.fillStyle = '#ef4444';
  tintCtx.fillRect(x, y, w, h);
  tintCtx.restore();

  strokeDirty = true;
}

/**
 * Re-paints a recognized region as horizontal round brush strokes using the
 * current brush size. This gives region masks the same stroke geometry and
 * softened edge as manual brush strokes instead of a hard pixel outline.
 */
function paintRegionWithBrush(mask: Uint8Array, width: number, height: number) {
  if (!maskCtx || !tintCtx) return;
  const diameter = Math.max(1, props.brushSize);
  const radius = diameter / 2;

  const strokeRuns = (ctx: CanvasRenderingContext2D, color: string) => {
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = diameter;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();

    const dots: number[] = [];
    for (let y = 0; y < height; y += 1) {
      const row = y * width;
      let x = 0;
      while (x < width) {
        while (x < width && mask[row + x] === 0) x += 1;
        if (x >= width) break;
        const start = x;
        while (x < width && mask[row + x] !== 0) x += 1;
        const end = x - 1;
        if (start === end) {
          dots.push(start + 0.5, y + 0.5);
        } else {
          ctx.moveTo(start + 0.5, y + 0.5);
          ctx.lineTo(end + 0.5, y + 0.5);
        }
      }
    }
    ctx.stroke();
    for (let i = 0; i < dots.length; i += 2) {
      ctx.beginPath();
      ctx.arc(dots[i], dots[i + 1], radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  strokeRuns(maskCtx, '#ffffff');
  strokeRuns(tintCtx, '#ef4444');
}

/**
 * Fills the full rectangles of selected OCR text boxes directly into the
 * existing mask, unioning them with any previous strokes.
 */
async function applyTextMasks(boxes: TextBox[]) {
  const img = props.image;
  if (!img || !maskCtx || !tintCtx || !boxes.length) return;
  const ctx = maskCtx;
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#ffffff';
  for (const box of boxes) {
    if (box.w <= 0 || box.h <= 0) continue;
    ctx.fillRect(box.x, box.y, box.w, box.h);
  }
  ctx.restore();
  rebuildTint();
  await commitStroke();
}

/** Detect the AI-segmented region under a click and union it into the mask. */
async function runRegionDetection(point: { x: number; y: number }) {
  if (!maskCtx || !tintCtx || !props.detectRegion || detecting.value) return;
  const img = props.image;
  if (!img) return;

  detecting.value = true;
  try {
    const seedX = clamp(Math.floor(point.x), 0, img.width - 1);
    const seedY = clamp(Math.floor(point.y), 0, img.height - 1);
    const mask = await props.detectRegion({ x: seedX, y: seedY });
    if (!mask || mask.length !== img.width * img.height) return;

    // Paint the segmented region with brush strokes so it unions with the
    // existing mask using the same round-capped geometry as manual painting.
    paintRegionWithBrush(mask, img.width, img.height);

    await commitStroke();
  } finally {
    detecting.value = false;
  }
}

function onPointerDown(event: PointerEvent) {
  if (event.button === 0) brushMenu.value = null;
  const canvas = canvasRef.value;
  if (!canvas || !props.image) return;
  if (event.button !== 0 && event.button !== 1) return;

  activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

  // A second finger always starts a pinch, interrupting any stroke or pan.
  if (activePointers.size >= 2) {
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
    if (interaction === 'paint') cancelStroke();
    clearLongPress();
    startPinch();
    return;
  }

  const wantPan = event.button === 1 || props.tool === 'pan';
  if (!wantPan && (props.busy || detecting.value)) return;

  canvas.setPointerCapture(event.pointerId);
  activePointer = event.pointerId;

  // Text mode: pressing a detected box starts a drag (a still release later
  // toggles its selection); presses on the background fall through to panning.
  if (props.mode === 'text' && props.textBoxes && props.textBoxes.length > 0) {
    const raw = toImagePoint(event.clientX, event.clientY);
    const hit = raw ? hitTestBox(raw) : null;
    if (hit && raw) {
      interaction = 'text';
      textBoxDrag = { id: hit.id, dx: 0, dy: 0, start: raw };
      return;
    }
  }

  // Region mode turns a still click into AI region detection; panning requires
  // the pan tool. The eraser tool paints mask subtraction like it does in paint
  // mode.
  if (!wantPan && regionSelecting.value) {
    const raw = toImagePoint(event.clientX, event.clientY);
    if (!raw) return;
    interaction = 'region';
    regionStart = { x: event.clientX, y: event.clientY };
    regionPoint = clampToImage(raw);
    return;
  }

  if (wantPan) {
    interaction = 'pan';
    isPanning.value = true;
    panStart = { x: event.clientX, y: event.clientY, panX: panX.value, panY: panY.value };
    cursor = {
      x: event.clientX - canvas.getBoundingClientRect().left,
      y: event.clientY - canvas.getBoundingClientRect().top,
    };
    scheduleRender();
    return;
  }

  const raw = toImagePoint(event.clientX, event.clientY);
  if (!raw) return;
  const point = clampToImage(raw);

  interaction = 'paint';
  strokeDirty = false;
  lastPoint = point;

  if (props.tool === 'rect') {
    rectStart = point;
    rectEnd = point;
  } else {
    paintDot(point);
    // A held-still touch long-press opens the brush menu and reverts the dot.
    if (event.pointerType === 'touch') {
      longPressPoint = { x: event.clientX, y: event.clientY };
      longPressTimer = window.setTimeout(onLongPress, 550);
    }
  }
  scheduleRender();
}

function onPointerMove(event: PointerEvent) {
  const canvas = canvasRef.value;
  if (!canvas) return;

  if (activePointers.has(event.pointerId)) {
    activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }

  if (interaction === 'pinch') {
    applyPinch();
    return;
  }

  // Movement beyond a few pixels counts as drawing intent, not a long-press.
  if (longPressTimer && longPressPoint) {
    const dx = event.clientX - longPressPoint.x;
    const dy = event.clientY - longPressPoint.y;
    if (Math.hypot(dx, dy) > 6) clearLongPress();
  }

  const rect = canvas.getBoundingClientRect();
  cursor = { x: event.clientX - rect.left, y: event.clientY - rect.top };
  const raw = toImagePoint(event.clientX, event.clientY);
  emitView();

  // A region-mode drag past a few pixels cancels the pending click, so only a
  // still click runs detection; panning is reserved for the pan tool.
  if (interaction === 'region' && regionStart) {
    if (Math.hypot(event.clientX - regionStart.x, event.clientY - regionStart.y) > 6) {
      regionStart = null;
      regionPoint = null;
    }
  }

  if (interaction === 'pan') {
    panX.value = panStart.panX + (event.clientX - panStart.x);
    panY.value = panStart.panY + (event.clientY - panStart.y);
    scheduleRender();
    return;
  }

  // Text-mode drag: stream incremental image-space deltas; the parent moves
  // the box, and this component re-renders from the reactive prop.
  if (interaction === 'text' && textBoxDrag && raw) {
    const dx = raw.x - textBoxDrag.start.x;
    const dy = raw.y - textBoxDrag.start.y;
    const stepX = dx - textBoxDrag.dx;
    const stepY = dy - textBoxDrag.dy;
    if (stepX !== 0 || stepY !== 0) {
      emit('move-box', { id: textBoxDrag.id, dx: stepX, dy: stepY });
      textBoxDrag.dx = dx;
      textBoxDrag.dy = dy;
    }
    scheduleRender();
    return;
  }

  if (interaction === 'paint' && raw) {
    const point = clampToImage(raw);
    if (props.tool === 'rect') {
      rectEnd = point;
    } else if (lastPoint) {
      // Coalesced events recover intermediate positions the browser merged while
      // the main thread was busy (e.g. a model load), keeping strokes continuous
      // instead of reducing them to isolated dots.
      const coalesced = typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : [];
      const moves = coalesced.length > 0 ? coalesced : [event];
      for (const move of moves) {
        const moveRaw = toImagePoint(move.clientX, move.clientY);
        if (!moveRaw) continue;
        const next = clampToImage(moveRaw);
        if (lastPoint.x !== next.x || lastPoint.y !== next.y) {
          paintSegment(lastPoint, next);
          lastPoint = next;
        }
      }
    }
  }

  scheduleRender();
}

function finishInteraction(event?: PointerEvent) {
  if (interaction === 'paint') {
    if (props.tool === 'rect') {
      if (rectStart && rectEnd) fillRectMask(rectStart, rectEnd);
    } else if (lastPoint && event?.type === 'pointerup') {
      // Pointer moves are frame-aligned and can be dropped entirely when the
      // main thread stalls (e.g. during a model switch); extend the stroke to
      // the release point so a drag never collapses into a lone dot.
      const raw = toImagePoint(event.clientX, event.clientY);
      if (raw) {
        const end = clampToImage(raw);
        if (end.x !== lastPoint.x || end.y !== lastPoint.y) {
          paintSegment(lastPoint, end);
          lastPoint = end;
        }
      }
    }
    rectStart = null;
    rectEnd = null;
    lastPoint = null;
    if (strokeDirty) {
      strokeDirty = false;
      void commitStroke();
    }
  }

  if (interaction === 'region') {
    regionStart = null;
    const point = regionPoint;
    regionPoint = null;
    // Only a still click recognizes; drags cleared the pending point.
    if (point && event?.type === 'pointerup') void runRegionDetection(point);
  }

  if (interaction === 'text') {
    const drag = textBoxDrag;
    textBoxDrag = null;
    // A still click toggles the box's selection; drags only moved it.
    if (drag && event?.type === 'pointerup' && Math.hypot(drag.dx, drag.dy) < 4) {
      emit('select-box', drag.id);
    }
  }

  interaction = 'idle';
  isPanning.value = false;
  activePointer = null;
  scheduleRender();
}

function onPointerUp(event: PointerEvent) {
  const canvas = canvasRef.value;
  if (!canvas) return;
  activePointers.delete(event.pointerId);
  try {
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
  } catch {
    /* ignore */
  }
  clearLongPress();

  if (interaction === 'pinch') {
    // Lifted one finger: re-anchor or settle. The remaining finger never paints.
    if (activePointers.size >= 2) {
      startPinch();
    } else {
      interaction = 'idle';
      isPanning.value = false;
      scheduleRender();
    }
    return;
  }

  if (activePointer !== null && event.pointerId !== activePointer) return;
  finishInteraction(event);
}

function onPointerLeave() {
  if (interaction === 'idle') {
    cursor = null;
    emitView();
    scheduleRender();
  }
}

/** Open the brush menu, clamped inside the canvas container. */
function openBrushMenuAt(clientX: number, clientY: number) {
  const container = containerRef.value;
  if (!container) return;
  const rect = container.getBoundingClientRect();
  const menuWidth = 224;
  const menuHeight = 92;
  brushMenu.value = {
    x: clamp(clientX - rect.left, 8, Math.max(8, rect.width - menuWidth - 8)),
    y: clamp(clientY - rect.top, 8, Math.max(8, rect.height - menuHeight - 8)),
  };
}

function onContextMenu(event: MouseEvent) {
  event.preventDefault();
  if (!props.image || props.busy) return;
  if (props.mode === 'region' && props.tool !== 'erase') return;
  if (props.tool !== 'brush' && props.tool !== 'erase') return;
  // A touch long-press opens the menu from onLongPress after reverting the stroke.
  if (interaction === 'paint') return;
  openBrushMenuAt(event.clientX, event.clientY);
}

function setBrushSize(value: number) {
  emit('update:brushSize', value);
}

function onWheel(event: WheelEvent) {
  if (!props.image) return;
  brushMenu.value = null;
  event.preventDefault();
  const canvas = canvasRef.value;
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const factor = Math.exp(-event.deltaY * 0.0015);
  zoomAround(zoom.value * factor, event.clientX - rect.left, event.clientY - rect.top);
}

function onKeyDown(event: KeyboardEvent) {
  if (event.key === 'Escape') brushMenu.value = null;
}

function setupMask(image: ImageBitmap | null, fit = true) {
  restoreToken += 1;
  interaction = 'idle';
  activePointer = null;
  activePointers.clear();
  clearLongPress();
  rectStart = null;
  rectEnd = null;
  lastPoint = null;
  regionStart = null;
  regionPoint = null;
  strokeDirty = false;
  isPanning.value = false;

  if (!image) {
    maskCanvas = null;
    maskCtx = null;
    tintCanvas = null;
    tintCtx = null;
    hasMask.value = false;
    history.value = [];
    cursorIndex.value = -1;
    emit('mask-change', false);
    emitHistory();
    scheduleRender();
    return;
  }

  maskCanvas = document.createElement('canvas');
  maskCanvas.width = image.width;
  maskCanvas.height = image.height;
  maskCtx = maskCanvas.getContext('2d');

  tintCanvas = document.createElement('canvas');
  tintCanvas.width = image.width;
  tintCanvas.height = image.height;
  tintCtx = tintCanvas.getContext('2d');

  hasMask.value = false;
  history.value = [];
  cursorIndex.value = -1;
  emit('mask-change', false);
  emitHistory();

  if (fit) {
    requestAnimationFrame(() => {
      fitView();
      scheduleRender();
    });
  } else {
    scheduleRender();
  }
}

watch(
  () => props.image,
  (image, previous) => {
    if (image === previous) return;
    brushMenu.value = null;
    // Same-size swaps (undo/redo of inpaint results) keep the current zoom and pan.
    const sameSize =
      image !== null &&
      previous !== null &&
      image.width === previous.width &&
      image.height === previous.height;
    setupMask(image, !sameSize);
  },
);

watch(
  () => props.tool,
  (tool) => {
    if (tool !== 'brush' && tool !== 'erase') brushMenu.value = null;
  },
);

watch(
  () => props.mode,
  (mode) => {
    // Mode switches never touch the mask; only the pending brush menu is dropped.
    if (mode === 'region') brushMenu.value = null;
    textBoxDrag = null;
    scheduleRender();
  },
);

// Box mutations (selection toggles, drag moves) arrive through the reactive
// prop; re-render the overlay whenever any of them changes.
watch(
  () => props.textBoxes,
  () => scheduleRender(),
  { deep: true },
);

// Reactive viewport resizing, wheel zoom and keyboard shortcuts; disposed with the scope.
useResizeObserver(containerRef, () => scheduleRender());
useEventListener(containerRef, 'wheel', onWheel, { passive: false });
useEventListener(window, 'keydown', onKeyDown);

onMounted(() => {
  ctx = canvasRef.value?.getContext('2d', { colorSpace: preferredDisplayColorSpace() }) ?? null;
  if (props.image) setupMask(props.image);
  scheduleRender();
});

onBeforeUnmount(() => {
  if (rafId) cancelAnimationFrame(rafId);
  clearLongPress();
});

defineExpose({
  fitView,
  zoomBy,
  undo,
  redo,
  clearMask,
  getMaskCanvas: () => maskCanvas,
  exportMask: async (): Promise<Blob | null> => {
    if (!hasMask.value) return null;
    return snapshotMask();
  },
  importMask,
  applyTextMasks,
});
</script>

<template>
  <div ref="containerRef" :class="wrapperClass">
    <canvas
      ref="canvasRef"
      class="block h-full w-full"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @pointerleave="onPointerLeave"
      @contextmenu="onContextMenu"
    />
    <div
      v-if="brushMenu"
      class="absolute z-30 w-56 cursor-default rounded-xl border border-border bg-card/95 p-3 shadow-2xl backdrop-blur-xl"
      :style="{ left: `${brushMenu.x}px`, top: `${brushMenu.y}px` }"
      role="dialog"
      :aria-label="t('brushSize')"
      @pointerdown.stop
      @contextmenu.prevent
    >
      <div class="flex items-center justify-between text-xs">
        <span class="text-muted-foreground">{{ t('brushSize') }}</span>
        <span class="tabular text-foreground/85">{{ props.brushSize }} px</span>
      </div>
      <Slider
        class="mt-1"
        :model-value="props.brushSize"
        :min="4"
        :max="240"
        :step="1"
        @update:model-value="setBrushSize"
      />
    </div>
    <slot />
  </div>
</template>
