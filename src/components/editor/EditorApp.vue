<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { refAutoReset, useEventListener } from '@vueuse/core';
import {
  Check,
  ChevronDown,
  ChevronUp,
  CircleExclamationPoint,
  CloudUpload,
  Cpu,
  Download,
  Info,
  LayoutGrid,
  List,
  LoaderCircle,
  MonitorDown,
  Settings2,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from '@lucide/vue';
import AppHeader from '@/components/AppHeader.vue';
import EmptyState from '@/components/editor/EmptyState.vue';
import ModeToggle from '@/components/editor/ModeToggle.vue';
import SidePanel from '@/components/editor/SidePanel.vue';
import ToolRail from '@/components/editor/ToolRail.vue';
import CanvasStage from '@/components/editor/CanvasStage.vue';
import { cn } from '@/lib/cn';
import {
  ACCEPTED_IMAGE_TYPES,
  DEFAULT_MODEL_ID,
  MODELS,
  getModelById,
  getOcrModelById,
  getRegionModelById,
  getWatermarkModelById,
  type ModelDescriptor,
} from '@/lib/config';
import { gpuAcceleration, initGpuAcceleration, setGpuAcceleration } from '@/lib/acceleration';
import type { WorkingColorSpace } from '@/lib/colorspace';
import { batchConcurrency, clampBatchConcurrency, initBatchConcurrency } from '@/lib/concurrency';
import { editMode, setEditMode } from '@/lib/edit-mode';
import { errorMessage } from '@/lib/error-log';
import { initLocale, t } from '@/lib/i18n';
import {
  canvasToBlob,
  createThumbnailUrl,
  downloadBlob,
  extensionFor,
  formatBytes,
  loadImageFile,
} from '@/lib/image';
import { Inpainter, detectThreads, type InferenceProvider } from '@/lib/inpainter';
import {
  initialModelId,
  initialOcrModelId,
  initialRegionModelId,
  initialWatermarkModelId,
  loadModelBuffer,
  persistSelectedModelId,
  persistSelectedOcrModelId,
  persistSelectedRegionModelId,
  persistSelectedWatermarkModelId,
} from '@/lib/model';
import { inpaintImage } from '@/lib/pipeline';
import { OcrDetector } from '@/lib/ocr';
import { SamDetector } from '@/lib/sam';
import { initTheme } from '@/lib/theme';
import type { EditMode, ImageSource, ModelStatus, OutputFormat, TextBox, ToolMode } from '@/lib/types';
import { isDesktopApp } from '@/lib/update-check';

interface Props {
  // Whether the editor is the visible app view; window-level listeners are skipped otherwise.
  active?: boolean;
}

interface BatchItem {
  id: number;
  source: ImageSource;
  result: ImageBitmap | null;
  undoResults: Array<ImageBitmap | null>;
  redoResults: Array<ImageBitmap | null>;
  /** Mask snapshot scaled to the item's image dimensions. */
  maskBlob: Blob | null;
  hasMask: boolean;
  /** Detected text boxes for text mode; per-item, selection builds the mask. */
  textBoxes: TextBox[];
  status: 'idle' | 'processing' | 'done' | 'error';
  stage: 'prepare' | 'inference' | null;
  inferenceMs: number | null;
  error: string | null;
  previewUrl: string;
}

const MAX_RESULT_HISTORY = 20;
type ItemRunResult = { ok: true; ms: number } | { ok: false; error: unknown };

const props = defineProps<Props>();
const isDesktop = isDesktopApp();

const rootRef = ref<HTMLDivElement | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);
const canvasStage = ref<InstanceType<typeof CanvasStage> | null>(null);
const switcherEl = ref<HTMLDivElement | null>(null);

const items = ref<BatchItem[]>([]);
const activeIndex = ref(0);
let nextItemId = 1;
let switchToken = 0;
const switching = ref(false);

/** Image area view: 'canvas' edits the active image, 'list' shows the batch list overlay. */
const viewMode = ref<'canvas' | 'list'>('canvas');
const selectedIds = ref(new Set<number>());
// The canvas/list switcher is hidden for a single image; never stay in list view then.
watch(
  () => items.value.length,
  (count) => {
    if (count <= 1 && viewMode.value === 'list') viewMode.value = 'canvas';
  },
);

const activeItem = computed<BatchItem | null>(() => items.value[activeIndex.value] ?? null);
const source = computed(() => activeItem.value?.source ?? null);
const resultBitmap = computed(() => activeItem.value?.result ?? null);
const displayImage = computed(() => {
  const item = activeItem.value;
  return item ? (item.result ?? item.source.bitmap) : null;
});
const hasMask = computed(() => activeItem.value?.hasMask ?? false);
const processing = computed(() => activeItem.value?.status === 'processing');
const stage = computed(() => activeItem.value?.stage ?? null);
const lastInferenceMs = computed(() => activeItem.value?.inferenceMs ?? null);

const selectedItems = computed(() => items.value.filter((item) => selectedIds.value.has(item.id)));
const selectedCount = computed(() => selectedItems.value.length);
const allSelected = computed(() => items.value.length > 0 && selectedCount.value === items.value.length);
const someSelected = computed(() => selectedCount.value > 0 && !allSelected.value);
const downloadableSelectedCount = computed(() => selectedItems.value.filter((item) => item.result).length);

const tool = ref<ToolMode>('brush');
// Canvas interaction mode (manual painting vs. region recognition) lives in a
// shared persisted ref so settings can switch the editor into region mode.
// Switching modes never touches the mask.
// AI region detection (SAM-family). The encoder embedding is cached per image,
// so repeated clicks only run the lightweight decoder.
let samDetector = new SamDetector(getRegionModelById(initialRegionModelId()));
let samEncodedKey: string | null = null;
let samEncodedBitmap: ImageBitmap | null = null;
let samKeyCounter = 0;
let regionLoadDetector: SamDetector | null = null;
let regionLoadPromise: Promise<boolean> | null = null;
let regionProgressUpdatedAt = 0;

const regionProgress = reactive({
  loading: false,
  modelId: '',
  loaded: 0,
  total: 0,
  cached: false,
  label: t('progressPrepare'),
});
const modelCacheVersion = ref(0);

function resetRegionProgress() {
  regionProgress.loading = false;
  regionProgress.modelId = '';
  regionProgress.loaded = 0;
  regionProgress.total = 0;
  regionProgress.cached = false;
  regionProgress.label = t('progressPrepare');
  regionProgressUpdatedAt = 0;
}

function resetSamDetector() {
  samDetector.dispose();
  samDetector = new SamDetector(getRegionModelById(selectedRegionModelId.value));
  samEncodedKey = null;
  samEncodedBitmap = null;
  regionLoadDetector = null;
  regionLoadPromise = null;
  resetRegionProgress();
}

// OCR text detection (PP-OCR). Detector + dictionary load when text mode
// starts; the recognizer downloads lazily on the first exact match.
let ocrDetector = new OcrDetector(getOcrModelById(initialOcrModelId()));
let ocrLoadPromise: Promise<boolean> | null = null;
let ocrRecLoadPromise: Promise<boolean> | null = null;
let ocrProgressUpdatedAt = 0;

const ocrProgress = reactive({
  loading: false,
  loaded: 0,
  total: 0,
  cached: false,
  label: t('progressPrepare'),
});

function resetOcrProgress() {
  ocrProgress.loading = false;
  ocrProgress.loaded = 0;
  ocrProgress.total = 0;
  ocrProgress.cached = false;
  ocrProgress.label = t('progressPrepare');
  ocrProgressUpdatedAt = 0;
}
// Mobile viewports switch at the lg breakpoint; touch screens need a larger brush.
const brushSize = ref(window.matchMedia('(max-width: 1023.98px)').matches ? 100 : 40);
const featherPx = ref(0);
const outputFormat = ref<string>('image/png');
const quality = ref(92);

const historyState = reactive({ canUndo: false, canRedo: false });
const canUndo = computed(() => historyState.canUndo || (activeItem.value?.undoResults.length ?? 0) > 0);
const canRedo = computed(() => historyState.canRedo || (activeItem.value?.redoResults.length ?? 0) > 0);
const viewInfo = reactive({
  zoom: 1,
});

const modelStatus = reactive<ModelStatus>({
  state: 'idle',
  source: null,
  bytes: 0,
  error: null,
  cached: false,
});
const modelProgress = reactive({
  loaded: 0,
  total: MODELS[0].expectedBytes,
  label: t('progressPrepare'),
});
const selectedModelId = ref(DEFAULT_MODEL_ID);
const selectedRegionModelId = ref(initialRegionModelId());
const selectedOcrModelId = ref(initialOcrModelId());
const selectedWatermarkModelId = ref(initialWatermarkModelId());
// The model driving inference follows the edit mode: SLBR mode runs the
// watermark removal model, every other mode runs the selected inpainting one.
const activeModel = computed(() =>
  editMode.value === 'watermark'
    ? getWatermarkModelById(selectedWatermarkModelId.value)
    : getModelById(selectedModelId.value),
);
/** Model the loading progress / download notice refer to. */
const loadingModel = ref<ModelDescriptor>(MODELS[0]);
/** Model id held by the live inference session; null until the first load finishes. */
const loadedModelId = ref<string | null>(null);
const threadCount = ref(detectThreads());
const isolated = ref(typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated);
const provider = ref<InferenceProvider>('wasm');

const batchRunning = ref(false);
const batchTotal = ref(0);
const batchFinished = ref(0);
const anyProcessing = computed(
  () => batchRunning.value || items.value.some((item) => item.status === 'processing'),
);

const dragActive = ref(false);
const loadingImage = ref(false);

const toast = refAutoReset<{ message: string; kind: 'info' | 'success' | 'error' } | null>(null, 4200);
let modelPromise: Promise<void> | null = null;
let modelAbort: AbortController | null = null;
let modelToken = 0;
let inpainter = new Inpainter();

// Extra inference workers used to process a batch of images in parallel.
const extraInpainters: Inpainter[] = [];
const busyWorkers = new Set<Inpainter>();
let workerWaiters: Array<() => void> = [];
let creatingWorker: Promise<Inpainter> | null = null;
let extraWorkerFailed = false;
let modelBackup: ArrayBuffer | null = null;

type ProgressFn = (loaded: number, total: number) => void;
type ModelLoader = (
  onProgress: ProgressFn,
  signal?: AbortSignal,
) => Promise<{ buffer: ArrayBuffer; source: string; cached: boolean }>;

interface DownloadNotice {
  key: string;
  title: string;
  detail: string;
  progress: number;
}

const acceptAttr = ACCEPTED_IMAGE_TYPES.join(',');
const bgUrl = `${import.meta.env.BASE_URL}images/page/bg.jpg`;
const bgDecorationUrl = `${import.meta.env.BASE_URL}images/page/bg_decoration.png`;

function showToast(message: string, kind: 'info' | 'success' | 'error' = 'info') {
  toast.value = { message, kind };
}

function progressLabelFor(loaded: number, total: number): string {
  const safeTotal = total || loadingModel.value.expectedBytes;
  if (loaded >= safeTotal) return t('progressCaching');
  return t('progressDownloading', {
    loaded: formatBytes(loaded),
    total: formatBytes(safeTotal),
  });
}

function regionProgressLabelFor(loaded: number, total: number): string {
  if (loaded >= total) return t('progressInitializingModel');
  return t('progressDownloading', {
    loaded: formatBytes(loaded),
    total: formatBytes(total),
  });
}

/**
 * Start loading the selected region model, or reuse the in-flight load. The
 * dropdown calls this as soon as a model is selected; canvas clicks await the
 * same promise so progress and errors are only reported once.
 */
function ensureRegionModelLoaded(): Promise<boolean> {
  if (regionLoadDetector === samDetector && regionLoadPromise) {
    return regionLoadPromise;
  }

  const detector = samDetector;
  const model = getRegionModelById(selectedRegionModelId.value);
  regionProgress.loading = true;
  regionProgress.modelId = model.id;
  regionProgress.loaded = 0;
  regionProgress.total = model.expectedBytes;
  regionProgress.cached = false;
  regionProgress.label = t('progressPrepare');
  regionProgressUpdatedAt = 0;
  regionLoadDetector = detector;

  let promise: Promise<boolean> | null = null;
  promise = detector
    .ensureModels((status) => {
      if (detector !== samDetector) return;
      if (status.state === 'ready') {
        regionProgress.loading = false;
        return;
      }
      const total = status.total || model.expectedBytes;
      const loaded = Math.min(status.loaded ?? 0, total);
      const initializing = status.state === 'initializing' || loaded >= total || Boolean(status.cached);
      const now = performance.now();
      if (!initializing && now - regionProgressUpdatedAt < 80) return;
      regionProgressUpdatedAt = now;
      regionProgress.loaded = loaded;
      regionProgress.total = total;
      regionProgress.cached = Boolean(status.cached);
      regionProgress.label = initializing
        ? t('progressInitializingModel')
        : regionProgressLabelFor(loaded, total);
    })
    .then(() => {
      if (detector !== samDetector) return false;
      regionProgress.loading = false;
      regionProgress.loaded = regionProgress.total;
      modelCacheVersion.value += 1;
      return true;
    })
    .catch((error) => {
      if (detector !== samDetector) return false;
      regionProgress.loading = false;
      if (regionLoadPromise === promise) {
        regionLoadPromise = null;
        regionLoadDetector = null;
      }
      const aborted =
        error instanceof Error && (error.name === 'AbortError' || error.message === 'sam detector disposed');
      if (!aborted) {
        showToast(t('toastSamDownloadFailed'), 'error');
        console.error('[sam] model load failed', error);
      }
      return false;
    });
  regionLoadPromise = promise;
  return promise;
}

/**
 * Start loading the OCR detector + dictionary, or reuse the in-flight load.
 * Mirrors ensureRegionModelLoaded so progress and errors report only once.
 */
function ensureOcrModelLoaded(): Promise<boolean> {
  if (ocrLoadPromise) return ocrLoadPromise;

  const detector = ocrDetector;
  const model = getOcrModelById(selectedOcrModelId.value);
  const defaultTotal = model.detector.expectedBytes + model.dictionary.expectedBytes;
  ocrProgress.loading = true;
  ocrProgress.loaded = 0;
  ocrProgress.total = defaultTotal;
  ocrProgress.cached = false;
  ocrProgress.label = t('progressPrepare');
  ocrProgressUpdatedAt = 0;

  let promise: Promise<boolean> | null = null;
  promise = detector
    .ensureModels((status) => {
      if (detector !== ocrDetector) return;
      if (status.state === 'ready') {
        ocrProgress.loading = false;
        return;
      }
      const total = status.total || defaultTotal;
      const loaded = Math.min(status.loaded ?? 0, total);
      const initializing =
        status.state === 'initializing' || (total > 0 && loaded >= total) || Boolean(status.cached);
      const now = performance.now();
      if (!initializing && now - ocrProgressUpdatedAt < 80) return;
      ocrProgressUpdatedAt = now;
      ocrProgress.loaded = loaded;
      ocrProgress.total = total;
      ocrProgress.cached = Boolean(status.cached);
      ocrProgress.label = initializing
        ? t('progressInitializingModel')
        : regionProgressLabelFor(loaded, total);
      // Cached assets come straight from IndexedDB; keep the task label
      // instead of flashing a model-loading status.
      if (textBusy.value && !status.cached) textBusyLabel.value = ocrProgress.label;
    })
    .then(() => {
      if (detector !== ocrDetector) return false;
      ocrProgress.loading = false;
      ocrProgress.loaded = ocrProgress.total;
      modelCacheVersion.value += 1;
      return true;
    })
    .catch((error) => {
      if (detector !== ocrDetector) return false;
      ocrProgress.loading = false;
      if (ocrLoadPromise === promise) ocrLoadPromise = null;
      const aborted =
        error instanceof Error && (error.name === 'AbortError' || error.message === 'ocr detector disposed');
      if (!aborted) {
        showToast(t('toastOcrDownloadFailed'), 'error');
        console.error('[ocr] model load failed', error);
      }
      return false;
    });
  ocrLoadPromise = promise;
  return promise;
}

/**
 * Loads the recognizer on demand (exact text matching). It is the biggest
 * file, so text mode stays cheap when only box selection is needed.
 */
function ensureOcrRecognizerLoaded(): Promise<boolean> {
  if (ocrRecLoadPromise) return ocrRecLoadPromise;

  const detector = ocrDetector;
  const model = getOcrModelById(selectedOcrModelId.value);
  const defaultTotal = model.recognizer.expectedBytes;
  let promise: Promise<boolean> | null = null;
  promise = ensureOcrModelLoaded()
    .then((ok) => {
      if (!ok || detector !== ocrDetector) return false;
      return detector
        .ensureRecognizer((status) => {
          if (detector !== ocrDetector) return;
          if (status.state === 'ready') {
            ocrProgress.loading = false;
            return;
          }
          const total = status.total || defaultTotal;
          const loaded = Math.min(status.loaded ?? 0, total);
          const initializing =
            status.state === 'initializing' || (total > 0 && loaded >= total) || Boolean(status.cached);
          const now = performance.now();
          if (!initializing && now - ocrProgressUpdatedAt < 80) return;
          ocrProgressUpdatedAt = now;
          ocrProgress.loading = true;
          ocrProgress.loaded = loaded;
          ocrProgress.total = total;
          ocrProgress.cached = Boolean(status.cached);
          ocrProgress.label = initializing
            ? t('progressInitializingModel')
            : regionProgressLabelFor(loaded, total);
          // Cached assets come straight from IndexedDB; keep the task label
          // instead of flashing a model-loading status.
          if (textBusy.value && !status.cached) textBusyLabel.value = ocrProgress.label;
        })
        .then(() => {
          if (detector !== ocrDetector) return false;
          modelCacheVersion.value += 1;
          return true;
        });
    })
    .catch((error) => {
      if (detector !== ocrDetector) return false;
      ocrProgress.loading = false;
      if (ocrRecLoadPromise === promise) ocrRecLoadPromise = null;
      const aborted =
        error instanceof Error && (error.name === 'AbortError' || error.message === 'ocr detector disposed');
      if (!aborted) {
        showToast(t('toastOcrDownloadFailed'), 'error');
        console.error('[ocr] recognizer load failed', error);
      }
      return false;
    });
  ocrRecLoadPromise = promise;
  return promise;
}

function batchPoolSize(): number {
  return clampBatchConcurrency(batchConcurrency.value);
}

function waitForWorkerRelease(): Promise<void> {
  return new Promise((resolve) => workerWaiters.push(resolve));
}

function disposeExtraWorkers() {
  for (const worker of extraInpainters) worker.dispose();
  extraInpainters.length = 0;
  busyWorkers.clear();
  creatingWorker = null;
  extraWorkerFailed = false;
  modelBackup = null;
  const waiters = workerWaiters;
  workerWaiters = [];
  for (const wake of waiters) wake();
}

async function createExtraWorker(): Promise<Inpainter> {
  if (!modelBackup) throw new Error(t('errInferenceNotReady'));
  const worker = new Inpainter();
  const limit = batchPoolSize();
  const threads = Math.max(1, Math.floor(detectThreads() / limit));
  try {
    await worker.init(modelBackup.slice(0), {
      gpu: gpuAcceleration.value && provider.value === 'webgpu',
      threads,
    });
    return worker;
  } catch (error) {
    worker.dispose();
    throw error;
  }
}

async function acquireWorker(): Promise<Inpainter> {
  for (;;) {
    const workers = [inpainter, ...extraInpainters];
    const free = workers.find((worker) => worker.isReady && !busyWorkers.has(worker));
    if (free) {
      busyWorkers.add(free);
      return free;
    }
    const limit = batchPoolSize();
    if (!extraWorkerFailed && workers.length < limit && modelBackup && modelStatus.state === 'ready') {
      if (!creatingWorker) {
        creatingWorker = createExtraWorker().finally(() => {
          creatingWorker = null;
        });
      }
      try {
        const created = await creatingWorker;
        if (!extraInpainters.includes(created)) extraInpainters.push(created);
        continue;
      } catch {
        extraWorkerFailed = true;
        await waitForWorkerRelease();
        continue;
      }
    }
    await waitForWorkerRelease();
  }
}

function releaseWorker(worker: Inpainter) {
  busyWorkers.delete(worker);
  const next = workerWaiters.shift();
  next?.();
}

function syncProvider() {
  if (!inpainter.isReady) return;
  if (provider.value === 'webgpu' && inpainter.provider === 'wasm') {
    provider.value = 'wasm';
    showToast(t('toastGpuFallback'), 'info');
  }
}

async function runModelLoad(loader: ModelLoader): Promise<void> {
  const token = ++modelToken;
  modelAbort?.abort();
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  modelAbort = controller;

  disposeExtraWorkers();
  inpainter.dispose();
  inpainter = new Inpainter();

  modelStatus.state = 'loading';
  modelStatus.error = null;
  modelStatus.source = null;
  modelStatus.bytes = 0;
  modelStatus.cached = false;
  modelProgress.loaded = 0;
  modelProgress.total = loadingModel.value.expectedBytes;
  modelProgress.label = t('progressPrepare');

  try {
    let lastProgressAt = 0;
    const result = await loader((loaded, total) => {
      if (token !== modelToken) return;
      const expected = total || loadingModel.value.expectedBytes;
      // Download progress can fire dozens of times per second; committing every
      // event re-renders the side panel and steals main-thread time from canvas
      // strokes while a model switch is in flight.
      if (loaded < expected && performance.now() - lastProgressAt < 100) return;
      lastProgressAt = performance.now();
      modelProgress.loaded = loaded;
      modelProgress.total = expected;
      modelProgress.label = progressLabelFor(loaded, expected);
    }, controller?.signal);

    if (token !== modelToken) return;

    modelStatus.bytes = result.buffer.byteLength;
    modelStatus.source = result.source;
    modelStatus.cached = result.cached;
    modelProgress.loaded = modelProgress.total;
    modelProgress.label = t('progressInitWasm');

    modelBackup = result.buffer.slice(0);
    await inpainter.init(result.buffer, { gpu: gpuAcceleration.value });
    if (token !== modelToken) return;

    modelStatus.state = 'ready';
    loadedModelId.value = loadingModel.value.id;
    provider.value = inpainter.provider;
    threadCount.value = inpainter.threadCount;
    isolated.value = inpainter.isolated;
    if (gpuAcceleration.value && inpainter.provider === 'wasm') {
      showToast(t('toastGpuFallback'), 'info');
    }
  } catch (error) {
    modelBackup = null;
    if (token !== modelToken) return;
    modelStatus.state = 'error';
    modelStatus.error = errorMessage(error);
    throw error;
  } finally {
    if (token === modelToken) modelAbort = null;
  }
}

function trackModelLoad(loader: ModelLoader): Promise<void> {
  const promise = runModelLoad(loader).finally(() => {
    if (modelPromise === promise) modelPromise = null;
  });
  modelPromise = promise;
  return promise;
}

/** Loads the model for the current edit mode (SLBR model in watermark mode). */
function loadActiveModel(): Promise<void> {
  const target = activeModel.value;
  loadingModel.value = target;
  return trackModelLoad((onProgress, signal) => loadModelBuffer({ model: target, onProgress, signal }));
}

function ensureModel(force = false): Promise<void> {
  if (force) return loadActiveModel();
  if (modelStatus.state === 'ready' && inpainter.isReady && loadedModelId.value === activeModel.value.id) {
    return Promise.resolve();
  }
  if (modelPromise) return modelPromise;
  return loadActiveModel();
}

async function handleReloadModel() {
  if (anyProcessing.value) {
    showToast(t('toastProcessingModelChange'), 'error');
    return;
  }
  try {
    await ensureModel(true);
    showToast(t('toastModelReady'), 'success');
  } catch (error) {
    showToast(t('toastModelLoadFailed', { error: errorMessage(error) }), 'error');
  }
}

async function handleSelectModel(id: string) {
  if (anyProcessing.value) {
    showToast(t('toastProcessingModelSwitch'), 'error');
    return;
  }
  if (id === selectedModelId.value) return;
  selectedModelId.value = id;
  persistSelectedModelId(id);
  try {
    await loadActiveModel();
    showToast(t('toastModelSwitched', { label: activeModel.value.label }), 'success');
  } catch (error) {
    showToast(t('toastModelLoadFailed', { error: errorMessage(error) }), 'error');
  }
}

function handleSelectWatermarkModel(id: string) {
  if (id === selectedWatermarkModelId.value) return;
  selectedWatermarkModelId.value = id;
  persistSelectedWatermarkModelId(id);
  // Outside watermark mode the selector only records the preference; the
  // model loads when the mode is entered.
  if (editMode.value !== 'watermark' || anyProcessing.value) return;
  loadActiveModel()
    .then(() => showToast(t('toastModelSwitched', { label: activeModel.value.label }), 'success'))
    .catch((error) => showToast(t('toastModelLoadFailed', { error: errorMessage(error) }), 'error'));
}

function handleSelectRegionModel(id: string) {
  if (id === selectedRegionModelId.value) {
    if (!samDetector.isReady && !regionProgress.loading) void ensureRegionModelLoaded();
    return;
  }
  selectedRegionModelId.value = id;
  persistSelectedRegionModelId(id);
  resetSamDetector();
  void ensureRegionModelLoaded();
}

/** Re-create the inference session so a manual GPU toggle takes effect. */
async function handleToggleGpu(enabled: boolean) {
  if (anyProcessing.value) {
    showToast(t('toastProcessingWait'), 'error');
    return;
  }
  if (enabled === gpuAcceleration.value) return;
  setGpuAcceleration(enabled);
  resetSamDetector();
  try {
    await ensureModel(true);
  } catch {
    return; // load errors are already reported by runModelLoad
  }
  if (enabled && provider.value === 'webgpu') {
    showToast(t('toastGpuOn'), 'success');
  } else if (!enabled) {
    showToast(t('toastCpuOn'), 'success');
  }
  // When enabled but provider stayed 'wasm', runModelLoad already showed the fallback toast.
}

function openFilePicker() {
  fileInput.value?.click();
}

function cleanupItem(item: BatchItem) {
  if (item.result) item.result.close();
  for (const bitmap of item.undoResults) bitmap?.close();
  for (const bitmap of item.redoResults) bitmap?.close();
  item.source.bitmap.close();
  URL.revokeObjectURL(item.previewUrl);
}

function createMaskCanvas(blob: Blob, width: number, height: number): Promise<HTMLCanvasElement> {
  return createImageBitmap(blob).then((bitmap) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      throw new Error(t('errCanvasContext'));
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    return canvas;
  });
}

async function handleFiles(files: File[]) {
  const images = files.filter((file) => file.type.startsWith('image/'));
  if (!images.length) {
    if (files.length) showToast(t('toastInvalidImageType'), 'error');
    return;
  }
  if (anyProcessing.value) {
    showToast(t('toastProcessingWait'), 'error');
    return;
  }
  loadingImage.value = true;
  try {
    const created: BatchItem[] = [];
    for (const file of images) {
      try {
        const loaded = await loadImageFile(file);
        let previewUrl: string;
        try {
          previewUrl = await createThumbnailUrl(loaded.bitmap);
        } catch {
          loaded.bitmap.close();
          throw new Error(t('errOpenImage'));
        }
        created.push({
          id: nextItemId++,
          source: loaded,
          result: null,
          undoResults: [],
          redoResults: [],
          maskBlob: null,
          hasMask: false,
          textBoxes: [],
          status: 'idle',
          stage: null,
          inferenceMs: null,
          error: null,
          previewUrl,
        });
      } catch (error) {
        showToast(t('toastOpenImageFailed', { error: errorMessage(error) }), 'error');
      }
    }
    if (!created.length) return;
    const wasEmpty = items.value.length === 0;
    items.value.push(...created);
    if (wasEmpty) {
      activeIndex.value = 0;
    } else {
      await activateIndex(items.value.length - created.length);
    }
    void ensureModel().catch(() => undefined);
    if (editMode.value === 'text') void runTextDetection();
  } finally {
    loadingImage.value = false;
  }
}

function onFileInputChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = input.files ? Array.from(input.files) : [];
  input.value = '';
  if (files.length) void handleFiles(files);
}

function onDragEnter(event: DragEvent) {
  if (!event.dataTransfer?.types.includes('Files')) return;
  event.preventDefault();
  dragActive.value = true;
}

function onDragOver(event: DragEvent) {
  if (!event.dataTransfer?.types.includes('Files')) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'copy';
  dragActive.value = true;
}

function onDragLeave(event: DragEvent) {
  const next = event.relatedTarget as Node | null;
  if (next && rootRef.value?.contains(next)) return;
  dragActive.value = false;
}

function onDrop(event: DragEvent) {
  event.preventDefault();
  dragActive.value = false;
  const files = event.dataTransfer?.files ? Array.from(event.dataTransfer.files) : [];
  if (files.length) void handleFiles(files);
}

function preventWindowDrop(event: DragEvent) {
  if (props.active === false) return;
  if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
}

function onPaste(event: ClipboardEvent) {
  if (props.active === false) return;
  const clipboard = event.clipboardData;
  if (!clipboard) return;
  const files: File[] = [];
  for (const item of Array.from(clipboard.items)) {
    if (item.kind !== 'file' || !item.type.startsWith('image/')) continue;
    const file = item.getAsFile();
    if (file) files.push(file);
  }
  if (!files.length) return;
  event.preventDefault();
  void handleFiles(files);
}

function onHistoryChange(state: { canUndo: boolean; canRedo: boolean }) {
  historyState.canUndo = state.canUndo;
  historyState.canRedo = state.canRedo;
}

function clearResultRedo(item: BatchItem) {
  for (const bitmap of item.redoResults) bitmap?.close();
  item.redoResults = [];
}

function onMaskBranch() {
  const item = activeItem.value;
  if (item) clearResultRedo(item);
}

function handleUndo() {
  if (anyProcessing.value) return;
  const item = activeItem.value;
  if (!item) return;
  if (historyState.canUndo) {
    canvasStage.value?.undo();
    return;
  }
  const previous = item.undoResults.pop();
  if (previous === undefined) return;
  item.redoResults.push(item.result);
  item.result = previous;
  // Text boxes were detected on the replaced image; they no longer line up.
  item.textBoxes = [];
  item.status = previous ? 'done' : 'idle';
  item.error = null;
}

function handleRedo() {
  if (anyProcessing.value) return;
  const item = activeItem.value;
  if (!item) return;
  if (historyState.canRedo) {
    canvasStage.value?.redo();
    return;
  }
  const next = item.redoResults.pop();
  if (next === undefined) return;
  item.undoResults.push(item.result);
  item.result = next;
  // Text boxes were detected on the replaced image; they no longer line up.
  item.textBoxes = [];
  item.status = next ? 'done' : 'idle';
  item.error = null;
}

function onKeyDown(event: KeyboardEvent) {
  if (props.active === false) return;
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
  if (event.target instanceof HTMLElement && event.target.isContentEditable) return;
  const mod = event.ctrlKey || event.metaKey;
  if (!mod) return;
  const key = event.key.toLowerCase();
  if (key === 'z') {
    event.preventDefault();
    if (event.shiftKey) handleRedo();
    else handleUndo();
  } else if (key === 'y') {
    event.preventDefault();
    handleRedo();
  }
}

function onViewChange(state: { zoom: number }) {
  viewInfo.zoom = state.zoom;
}

function onMaskChange(value: boolean) {
  const item = activeItem.value;
  if (item) item.hasMask = value;
}

function onEditModeChange(value: EditMode) {
  if (editMode.value === value) return;
  setEditMode(value);
}

/**
 * AI region detection for the Detect tool: MobileSAM click segmentation over
 * the currently displayed image. Encodes once per image, then decodes per
 * click; returns a binary mask at the original image size (1 = foreground).
 */
async function detectRegion(point: { x: number; y: number }): Promise<Uint8Array | null> {
  const bitmap = displayImage.value;
  if (!bitmap) return null;

  const loaded = await ensureRegionModelLoaded();
  if (!loaded) return null;

  try {
    if (samEncodedKey === null || samEncodedBitmap !== bitmap) {
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) return null;
      context.drawImage(bitmap, 0, 0);
      const rgba = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
      samKeyCounter += 1;
      const key = `sam-img-${samKeyCounter}`;
      await samDetector.encode(key, rgba, bitmap.width, bitmap.height);
      samEncodedKey = key;
      samEncodedBitmap = bitmap;
    }
    return await samDetector.decode(samEncodedKey, [point], bitmap.width, bitmap.height);
  } catch (error) {
    // A stale embedding (worker restarted or cache replaced) is retried once
    // with a forced re-encode; anything else surfaces as a toast.
    if (error instanceof Error && error.message === 'stale-encode' && samEncodedBitmap === bitmap) {
      samEncodedKey = null;
      samEncodedBitmap = null;
      return detectRegion(point);
    }
    showToast(t('toastRegionDetectFailed'), 'error');
    console.error('[sam] detection failed', error);
    return null;
  }
}

// ---- Text mode: OCR detection, box selection, exact-text matching ----

const textBoxes = computed(() => activeItem.value?.textBoxes ?? []);
const textBoxCount = computed(() => textBoxes.value.length);
const textBoxSelected = computed(() => textBoxes.value.filter((box) => box.selected).length);
const textBusy = ref(false);
const textBusyLabel = ref('');
let ocrImageKey: string | null = null;
let ocrKeyItem: BatchItem | null = null;
let ocrKeyCounter = 0;
let ocrRunToken = 0;

/** Re-create the OCR worker for the currently selected model. */
function resetOcrDetector() {
  ocrDetector.dispose();
  ocrDetector = new OcrDetector(getOcrModelById(selectedOcrModelId.value));
  ocrImageKey = null;
  ocrKeyItem = null;
  ocrLoadPromise = null;
  ocrRecLoadPromise = null;
  ocrRunToken += 1;
  textBusy.value = false;
  textBusyLabel.value = '';
  resetOcrProgress();
}

function handleSelectOcrModel(id: string) {
  // Switching models is allowed while a detection/recognition pass is running:
  // resetOcrDetector() bumps the run token and resets the busy flags, so the
  // stale worker task is discarded before the selected model starts loading.
  if (id === selectedOcrModelId.value) {
    if (!ocrDetector.isReady && !ocrProgress.loading) void ensureOcrModelLoaded();
    return;
  }
  selectedOcrModelId.value = id;
  persistSelectedOcrModelId(id);
  resetOcrDetector();
  const item = activeItem.value;
  if (item) item.textBoxes = [];
  void ensureOcrModelLoaded();
  if (editMode.value === 'text' && displayImage.value) void runTextDetection();
}

/**
 * Detects text boxes for the currently displayed image (PP-OCR detector +
 * dictionary) and replaces the item's previous boxes; selection starts empty.
 */
async function runTextDetection() {
  const item = activeItem.value;
  const bitmap = displayImage.value;
  if (!item || !bitmap || textBusy.value) return;

  const token = ++ocrRunToken;
  textBusy.value = true;
  textBusyLabel.value = t('sideTextDetecting');
  try {
    const loaded = await ensureOcrModelLoaded();
    if (!loaded || token !== ocrRunToken) return;

    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return;
    context.drawImage(bitmap, 0, 0);
    const rgba = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
    ocrKeyCounter += 1;
    ocrImageKey = `ocr-img-${ocrKeyCounter}`;
    const boxes = await ocrDetector.detect(ocrImageKey, rgba, bitmap.width, bitmap.height);
    if (token !== ocrRunToken || activeItem.value !== item) return;
    ocrKeyItem = item;
    item.textBoxes = boxes.map((box, index) => ({
      id: index + 1,
      x: box.x,
      y: box.y,
      w: box.w,
      h: box.h,
      score: box.score,
      text: null,
      recognized: false,
      selected: false,
    }));
  } catch (error) {
    if (token === ocrRunToken) {
      showToast(t('toastOcrDetectFailed'), 'error');
      console.error('[ocr] detection failed', error);
    }
  } finally {
    if (token === ocrRunToken) textBusy.value = false;
  }
}

/**
 * Selects every box whose recognized text contains the query
 * (case-insensitive). Pending boxes are recognized on demand, which loads the
 * recognizer model lazily on the first match.
 */
async function matchTextBoxes(query: string) {
  const item = activeItem.value;
  if (!item || textBusy.value) return;
  // OCR often drops spaces (especially in tight crops), so compare without
  // whitespace to keep exact-text matching predictable across both models.
  const normalize = (value: string) => value.replace(/\s+/g, '').toLowerCase();
  const needle = normalize(query);
  if (!needle) return;
  // Boxes from another image need a fresh detection first: the worker only
  // keeps the RGBA of the most recently detected image.
  if (!item.textBoxes.length || ocrKeyItem !== item) {
    await runTextDetection();
    if (activeItem.value !== item) return;
  }
  const boxes = item.textBoxes;
  if (!boxes.length) return;

  const token = ++ocrRunToken;
  textBusy.value = true;
  textBusyLabel.value = t('sideTextRecognizing');
  try {
    const loaded = await ensureOcrRecognizerLoaded();
    if (!loaded || token !== ocrRunToken) return;

    const pending = boxes.filter((box) => !box.recognized);
    if (pending.length && ocrImageKey) {
      const texts = await ocrDetector.recognize(
        ocrImageKey,
        pending.map((box) => ({ id: box.id, x: box.x, y: box.y, w: box.w, h: box.h })),
      );
      if (token !== ocrRunToken) return;
      pending.forEach((box, index) => {
        box.text = texts[index] ?? '';
        box.recognized = true;
      });
    }

    let matched = 0;
    for (const box of boxes) {
      const text = box.text;
      box.selected = text !== null && normalize(text).includes(needle);
      if (box.selected) matched += 1;
    }
    if (!matched) showToast(t('toastOcrMatchEmpty', { query: query.trim() }), 'info');
  } catch (error) {
    if (token === ocrRunToken) {
      showToast(t('toastOcrDetectFailed'), 'error');
      console.error('[ocr] text match failed', error);
    }
  } finally {
    if (token === ocrRunToken) textBusy.value = false;
  }
}

/** Selects / clears every detected box of the active image. */
function selectAllTextBoxes() {
  const item = activeItem.value;
  if (!item) return;
  for (const box of item.textBoxes) box.selected = true;
}

function clearTextBoxSelection() {
  const item = activeItem.value;
  if (!item) return;
  for (const box of item.textBoxes) box.selected = false;
}

function onSelectBox(id: number) {
  const box = activeItem.value?.textBoxes.find((candidate) => candidate.id === id);
  if (box) box.selected = !box.selected;
}

function onMoveBox(payload: { id: number; dx: number; dy: number }) {
  const box = activeItem.value?.textBoxes.find((candidate) => candidate.id === payload.id);
  if (!box) return;
  box.x = Math.max(0, Math.round(box.x + payload.dx));
  box.y = Math.max(0, Math.round(box.y + payload.dy));
}

/**
 * Fills every selected text box rectangle into the existing mask canvas
 * (unioned, not replacing previous strokes).
 */
async function applySelectedTextMask() {
  const item = activeItem.value;
  const bitmap = displayImage.value;
  if (!item || !bitmap || processing.value || switching.value) return;
  const selected = item.textBoxes.filter((box) => box.selected);
  if (!selected.length) {
    showToast(t('toastOcrApplyEmpty'), 'error');
    return;
  }

  await canvasStage.value?.applyTextMasks(selected);
  showToast(t('toastOcrApplyDone'), 'success');
}

// Region mode uses the brush slot as its selection tool; watermark (SLBR) mode
// paints a selection with the regular tools while the SLBR model loads in
// place of the inpainting one; text mode pans and starts loading the selected
// PP-OCR model (detector + dictionary) as soon as it is entered, then detects
// boxes when an image is present. `immediate` also covers switching to a mode
// from settings before the editor mounts.
watch(
  editMode,
  (mode) => {
    // The live session must hold the model the mode runs: entering watermark
    // mode swaps in the SLBR model, leaving it restores the selected
    // inpainting model. A fresh page load stays lazy — the inpainting model
    // downloads when the first image is opened, as before.
    const needsSwitch = loadedModelId.value !== null && loadedModelId.value !== activeModel.value.id;
    const needsFirstLoad = mode === 'watermark' && loadedModelId.value === null;
    if (needsSwitch || needsFirstLoad) {
      // Load errors are surfaced through modelStatus (side panel + retry).
      loadActiveModel().catch(() => undefined);
    }
    if (mode === 'watermark') {
      if (tool.value !== 'brush' && tool.value !== 'rect' && tool.value !== 'erase') {
        tool.value = 'brush';
      }
      return;
    }
    if (mode === 'region' && tool.value !== 'pan' && tool.value !== 'erase') {
      tool.value = 'brush';
    }
    if (mode !== 'text') return;
    tool.value = 'pan';
    void ensureOcrModelLoaded();
    if (displayImage.value) void runTextDetection();
  },
  { immediate: true },
);

function clearMask() {
  canvasStage.value?.clearMask();
  const item = activeItem.value;
  if (item) {
    clearResultRedo(item);
    item.maskBlob = null;
    item.hasMask = false;
  }
}

function clearAllImages() {
  if (anyProcessing.value || switching.value) return;
  for (const item of items.value) cleanupItem(item);
  items.value = [];
  activeIndex.value = 0;
  batchTotal.value = 0;
  batchFinished.value = 0;
  historyState.canUndo = false;
  historyState.canRedo = false;
  selectedIds.value = new Set();
  viewMode.value = 'canvas';
  showToast(t('toastImagesCleared'), 'success');
}

function stepImage(delta: number) {
  const count = items.value.length;
  if (count < 2 || switching.value) return;
  void activateIndex((activeIndex.value + delta + count) % count);
}

// Desktop image switcher: translate vertical wheel input into horizontal
// scrolling; dominant deltaX (trackpad) keeps the native behavior.
function onSwitcherWheel(event: WheelEvent) {
  const el = switcherEl.value;
  if (!el || el.scrollWidth <= el.clientWidth) return;
  if (Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
  event.preventDefault();
  el.scrollLeft += event.deltaY;
}

// Press-and-drag anywhere on the strip pans it horizontally (mouse / pen only;
// touch pans natively). A real drag suppresses the trailing click so tabs are
// not activated and remove buttons are not hit by accident.
let switcherDragging = false;
let switcherDragMoved = false;
let switcherDragStartX = 0;
let switcherDragStartScroll = 0;

function onSwitcherDragMove(event: PointerEvent) {
  if (!switcherDragging) return;
  const dx = event.clientX - switcherDragStartX;
  if (!switcherDragMoved && Math.abs(dx) < 6) return;
  switcherDragMoved = true;
  const el = switcherEl.value;
  if (el) el.scrollLeft = switcherDragStartScroll - dx;
}

function endSwitcherDrag() {
  if (!switcherDragging) return;
  switcherDragging = false;
  if (switcherDragMoved) {
    const suppress = (event: MouseEvent) => {
      event.stopPropagation();
      event.preventDefault();
    };
    switcherEl.value?.addEventListener('click', suppress, { capture: true, once: true });
    // Drop the suppressor if no click follows (e.g. released outside the strip).
    window.setTimeout(() => switcherEl.value?.removeEventListener('click', suppress, { capture: true }), 0);
  }
}

function onSwitcherPointerDown(event: PointerEvent) {
  if (event.pointerType === 'touch' || event.button !== 0) return;
  const el = switcherEl.value;
  if (!el || el.scrollWidth <= el.clientWidth) return;
  switcherDragging = true;
  switcherDragMoved = false;
  switcherDragStartX = event.clientX;
  switcherDragStartScroll = el.scrollLeft;
}

// Persistent window-level drag listeners; handlers self-guard via switcherDragging
// and are disposed automatically with the component scope.
useEventListener(window, 'pointermove', onSwitcherDragMove);
useEventListener(window, 'pointerup', endSwitcherDrag);
useEventListener(window, 'pointercancel', endSwitcherDrag);

async function activateIndex(index: number) {
  if (switching.value) return;
  if (index === activeIndex.value || index < 0 || index >= items.value.length) return;
  switching.value = true;
  try {
    const token = ++switchToken;
    const previous = activeItem.value;
    if (previous && previous.status !== 'processing') {
      const blob = (await canvasStage.value?.exportMask()) ?? null;
      if (items.value.some((item) => item.id === previous.id)) {
        previous.maskBlob = blob;
        previous.hasMask = Boolean(blob);
      }
    }
    if (token !== switchToken) return;
    activeIndex.value = index;
    await nextTick();
    if (token !== switchToken) return;
    const next = activeItem.value;
    if (!next) return;
    if (next.maskBlob) {
      await canvasStage.value?.importMask(next.maskBlob);
    } else {
      canvasStage.value?.clearMask();
    }
  } finally {
    switching.value = false;
  }
}

async function removeItem(index: number) {
  if (anyProcessing.value || switching.value) return;
  const item = items.value[index];
  if (!item) return;
  if (index === activeIndex.value) {
    switching.value = true;
    try {
      const token = ++switchToken;
      items.value.splice(index, 1);
      cleanupItem(item);
      if (!items.value.length) {
        activeIndex.value = 0;
        return;
      }
      activeIndex.value = Math.min(index, items.value.length - 1);
      await nextTick();
      if (token !== switchToken) return;
      const next = activeItem.value;
      if (next?.maskBlob) {
        await canvasStage.value?.importMask(next.maskBlob);
      } else {
        canvasStage.value?.clearMask();
      }
    } finally {
      switching.value = false;
    }
  } else {
    items.value.splice(index, 1);
    cleanupItem(item);
    if (index < activeIndex.value) activeIndex.value -= 1;
  }
}

function closeListView() {
  viewMode.value = 'canvas';
  selectedIds.value = new Set();
}

function toggleSelectAll() {
  selectedIds.value = allSelected.value ? new Set() : new Set(items.value.map((item) => item.id));
}

function toggleItemSelected(id: number) {
  const next = new Set(selectedIds.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  selectedIds.value = next;
}

/** Jump to an image from the list and return to the canvas view. */
async function jumpToItem(index: number) {
  await activateIndex(index);
  closeListView();
}

async function downloadSelected() {
  const targets = selectedItems.value.filter((item) => item.result);
  if (!targets.length) return;
  const skipped = selectedItems.value.length - targets.length;
  let done = 0;
  for (const item of targets) {
    try {
      const blob = await exportItemBlob(item);
      if (!blob) continue;
      downloadBlob(blob, exportFilename(item));
      done += 1;
      // Small gap so browsers do not swallow rapid consecutive downloads.
      await new Promise((resolve) => window.setTimeout(resolve, 150));
    } catch (error) {
      showToast(t('toastExportFailed', { error: errorMessage(error) }), 'error');
    }
  }
  if (skipped > 0) showToast(t('toastBatchExportPartial', { done, skipped }), 'info');
  else if (done > 0) showToast(t('toastBatchExported', { count: done }), 'success');
}

async function downloadSingleItem(item: BatchItem) {
  try {
    const blob = await exportItemBlob(item);
    if (!blob) return;
    downloadBlob(blob, exportFilename(item));
    showToast(t('toastExported', { size: formatBytes(blob.size) }), 'success');
  } catch (error) {
    showToast(t('toastExportFailed', { error: errorMessage(error) }), 'error');
  }
}

/** Remove every selected list item in one switching cycle. */
async function removeSelectedItems() {
  if (anyProcessing.value || switching.value) return;
  const indices = items.value
    .map((item, index) => (selectedIds.value.has(item.id) ? index : -1))
    .filter((index) => index >= 0)
    .sort((a, b) => b - a);
  if (!indices.length) return;
  const removedBelow = indices.filter((index) => index < activeIndex.value).length;
  switching.value = true;
  try {
    const token = ++switchToken;
    for (const index of indices) {
      const item = items.value[index];
      if (!item) continue;
      items.value.splice(index, 1);
      cleanupItem(item);
    }
    selectedIds.value = new Set();
    showToast(t('toastImagesRemoved', { count: indices.length }), 'success');
    if (!items.value.length) {
      activeIndex.value = 0;
      viewMode.value = 'canvas';
      return;
    }
    activeIndex.value = Math.min(activeIndex.value - removedBelow, items.value.length - 1);
    await nextTick();
    if (token !== switchToken) return;
    const next = activeItem.value;
    if (next?.maskBlob) {
      await canvasStage.value?.importMask(next.maskBlob);
    } else {
      canvasStage.value?.clearMask();
    }
  } finally {
    switching.value = false;
  }
}

async function inpaintWithPool(options: {
  bitmap: ImageBitmap;
  maskCanvas: HTMLCanvasElement;
  model: ModelDescriptor;
  featherPx?: number;
  colorSpace: WorkingColorSpace;
  onStage?: (stage: 'prepare' | 'inference') => void;
}) {
  const worker = await acquireWorker();
  try {
    return await inpaintImage({ ...options, inpainter: worker });
  } finally {
    releaseWorker(worker);
  }
}

async function executeInpaint(item: BatchItem, maskBlob: Blob): Promise<ItemRunResult> {
  item.status = 'processing';
  item.stage = 'prepare';
  item.error = null;
  try {
    const base = item.result ?? item.source.bitmap;
    const maskCanvas = await createMaskCanvas(maskBlob, base.width, base.height);
    const outcome = await inpaintWithPool({
      bitmap: base,
      maskCanvas,
      model: activeModel.value,
      featherPx: featherPx.value > 0 ? featherPx.value : undefined,
      colorSpace: item.source.colorSpace,
      onStage: (next) => {
        item.stage = next;
      },
    });
    const nextBitmap = await createImageBitmap(outcome.canvas);
    const previousResult = item.result;
    clearResultRedo(item);
    item.undoResults.push(previousResult);
    if (item.undoResults.length > MAX_RESULT_HISTORY) {
      item.undoResults.shift()?.close();
    }
    item.result = nextBitmap;
    item.inferenceMs = outcome.inferenceMs;
    item.status = 'done';
    item.stage = null;
    item.hasMask = false;
    item.maskBlob = null;
    item.textBoxes = [];
    syncProvider();
    if (activeItem.value?.id === item.id) {
      canvasStage.value?.clearMask();
    }
    return { ok: true, ms: outcome.inferenceMs };
  } catch (error) {
    item.status = 'error';
    item.stage = null;
    item.error = errorMessage(error);
    syncProvider();
    return { ok: false, error };
  }
}

async function handleProcess() {
  const item = activeItem.value;
  if (!item || processing.value) return;
  if (modelStatus.state !== 'ready' || !inpainter.isReady) {
    showToast(t('toastModelNotReady'), 'error');
    return;
  }
  // The session may still hold the other mode's model (e.g. the mode was
  // switched while its load was in flight); reload before running.
  if (loadedModelId.value !== activeModel.value.id) {
    try {
      await ensureModel(true);
    } catch {
      return; // load errors are already reported by runModelLoad
    }
  }
  if (!hasMask.value) {
    showToast(t('toastMaskRequired'), 'error');
    return;
  }

  item.status = 'processing';
  item.stage = 'prepare';
  const blob = (await canvasStage.value?.exportMask()) ?? null;
  if (!blob) {
    item.status = item.result ? 'done' : 'idle';
    item.stage = null;
    showToast(t('toastMaskRequired'), 'error');
    return;
  }
  item.maskBlob = blob;
  item.hasMask = true;

  const result = await executeInpaint(item, blob);
  if (result.ok) {
    showToast(t('toastProcessSuccess', { seconds: (result.ms / 1000).toFixed(1) }), 'success');
  } else {
    showToast(t('toastInpaintFailed', { error: errorMessage(result.error) }), 'error');
  }
}

async function handleProcessAll() {
  if (anyProcessing.value) {
    showToast(t('toastProcessingWait'), 'error');
    return;
  }
  if (modelStatus.state !== 'ready' || !inpainter.isReady) {
    showToast(t('toastModelNotReady'), 'error');
    return;
  }
  // Same stale-session guard as handleProcess: batch workers are rebuilt from
  // the mode's model before any item runs.
  if (loadedModelId.value !== activeModel.value.id) {
    try {
      await ensureModel(true);
    } catch {
      return;
    }
  }

  batchRunning.value = true;
  try {
    const active = activeItem.value;
    if (active) {
      const exported = (await canvasStage.value?.exportMask()) ?? null;
      active.maskBlob = exported;
      active.hasMask = Boolean(exported);
    }

    const jobs: Array<{ item: BatchItem; blob: Blob }> = [];
    for (const item of items.value) {
      const blob = item.maskBlob;
      if (!blob) continue;
      jobs.push({ item, blob });
    }
    if (!jobs.length) {
      showToast(t('toastMaskRequired'), 'error');
      return;
    }

    batchTotal.value = jobs.length;
    batchFinished.value = 0;
    const results = await Promise.all(
      jobs.map(async ({ item, blob }) => {
        const result = await executeInpaint(item, blob);
        batchFinished.value += 1;
        return result;
      }),
    );

    const failures = results.filter((result): result is { ok: false; error: unknown } => !result.ok);
    if (!failures.length) {
      showToast(t('toastBatchProcessSuccess', { count: results.length }), 'success');
    } else if (failures.length === results.length) {
      const first = failures[0].error;
      showToast(
        t('toastBatchProcessFailed', { count: failures.length, error: errorMessage(first) }),
        'error',
      );
    } else {
      showToast(
        t('toastBatchProcessPartial', {
          done: results.length - failures.length,
          failed: failures.length,
        }),
        'error',
      );
    }
  } finally {
    batchRunning.value = false;
  }
}

async function applyMaskToAll() {
  if (anyProcessing.value) {
    showToast(t('toastProcessingWait'), 'error');
    return;
  }
  if (items.value.length < 2) return;
  const active = activeItem.value;
  const blob = (await canvasStage.value?.exportMask()) ?? null;
  if (!blob) {
    showToast(t('toastMaskRequired'), 'error');
    return;
  }
  if (active) {
    active.maskBlob = blob;
    active.hasMask = true;
  }
  for (const item of items.value) {
    if (item === active) continue;
    item.maskBlob = blob;
    item.hasMask = true;
  }
  showToast(t('toastMaskAppliedAll', { count: items.value.length }), 'success');
}

async function exportItemBlob(item: BatchItem): Promise<Blob | null> {
  const bitmap = item.result;
  if (!bitmap) return null;
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d', { colorSpace: item.source.colorSpace });
  if (!ctx) throw new Error(t('errCreateExportCanvas'));
  ctx.drawImage(bitmap, 0, 0);
  return canvasToBlob(canvas, outputFormat.value as OutputFormat, quality.value / 100);
}

function exportFilename(item: BatchItem): string {
  return `${item.source.name}-clean.${extensionFor(outputFormat.value as OutputFormat)}`;
}

async function exportResult(): Promise<boolean> {
  const item = activeItem.value;
  if (!item?.result || !source.value) {
    showToast(t('toastNoResult'), 'error');
    return false;
  }
  try {
    const blob = await exportItemBlob(item);
    if (!blob) {
      showToast(t('toastNoResult'), 'error');
      return false;
    }
    downloadBlob(blob, exportFilename(item));
    showToast(t('toastExported', { size: formatBytes(blob.size) }), 'success');
    return true;
  } catch (error) {
    showToast(t('toastExportFailed', { error: errorMessage(error) }), 'error');
    return false;
  }
}

const modelProgressRatio = computed(() =>
  Math.min(1, modelProgress.loaded / Math.max(1, modelProgress.total)),
);

const modelDownloadNotice = computed<DownloadNotice | null>(() => {
  if (modelStatus.state !== 'loading') return null;
  // Only show the top card while bytes are actually downloading; cached models
  // and the init/loading phase stay silent.
  if (modelProgress.loaded <= 0 || modelProgress.loaded >= modelProgress.total) return null;
  return {
    key: 'model',
    title: t('toastDownloadingModel', { label: loadingModel.value.label }),
    detail: modelProgress.label,
    progress: modelProgressRatio.value,
  };
});

const regionDownloadNotice = computed<DownloadNotice | null>(() => {
  if (!regionProgress.loading || regionProgress.cached) return null;
  if (regionProgress.loaded <= 0 || regionProgress.loaded >= regionProgress.total) return null;
  const model = getRegionModelById(selectedRegionModelId.value);
  return {
    key: 'region',
    title: t('toastDownloadingRegionModel', { label: model.label }),
    detail: regionProgress.label,
    progress: Math.min(1, regionProgress.loaded / Math.max(1, regionProgress.total)),
  };
});

const downloadNotices = computed(() =>
  [modelDownloadNotice.value, regionDownloadNotice.value].filter(
    (notice): notice is DownloadNotice => notice !== null,
  ),
);

const modelBadge = computed(() => {
  if (modelStatus.state === 'ready') {
    return { text: t('modelBadgeReady'), dot: 'bg-success', tone: 'text-foreground/85' };
  }
  if (modelStatus.state === 'loading') {
    return {
      text: t('modelBadgeLoading', { percent: Math.round(modelProgressRatio.value * 100) }),
      dot: 'animate-pulse bg-warning',
      tone: 'text-foreground/85',
    };
  }
  if (modelStatus.state === 'error') {
    return { text: t('modelBadgeError'), dot: 'bg-destructive', tone: 'text-destructive' };
  }
  return { text: t('modelBadgeIdle'), dot: 'bg-muted-foreground/50', tone: 'text-muted-foreground' };
});

onMounted(() => {
  initTheme();
  initLocale();
  initGpuAcceleration();
  initBatchConcurrency();
  selectedModelId.value = initialModelId();
});

// Window-level paste/drop interception and editor shortcuts; disposed with the scope.
useEventListener(window, 'paste', onPaste);
useEventListener(window, 'dragover', preventWindowDrop);
useEventListener(window, 'drop', preventWindowDrop);
useEventListener(window, 'keydown', onKeyDown);

onBeforeUnmount(() => {
  modelAbort?.abort();
  modelToken += 1;
  disposeExtraWorkers();
  inpainter.dispose();
  samDetector.dispose();
  ocrDetector.dispose();
  resetOcrProgress();
  for (const item of items.value) cleanupItem(item);
  items.value = [];
});
</script>

<template>
  <div
    ref="rootRef"
    class="relative flex h-dvh flex-col overflow-hidden bg-background text-foreground"
    :class="source ? '' : 'bg-cover bg-center'"
    :style="source ? undefined : { backgroundImage: `url('${bgUrl}')` }"
    @dragenter="onDragEnter"
    @dragover="onDragOver"
    @dragleave="onDragLeave"
    @drop="onDrop"
  >
    <div
      v-if="!source"
      class="pointer-events-none absolute inset-0 bg-cover bg-center dark:opacity-25"
      :style="{ backgroundImage: `url('${bgDecorationUrl}')` }"
      aria-hidden="true"
    />
    <div
      v-if="!source"
      class="pointer-events-none absolute inset-0 hidden bg-slate-950/70 dark:block"
      aria-hidden="true"
    />
    <input
      ref="fileInput"
      type="file"
      multiple
      :accept="acceptAttr"
      class="hidden"
      @change="onFileInputChange"
    />

    <AppHeader :link-brand="false" :transparent="!source">
      <template #actions>
        <a
          href="/settings"
          class="relative inline-flex size-8 items-center justify-center gap-2 rounded-full border border-border bg-card/60 text-[12px] transition hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none sm:w-auto sm:px-3"
          :title="t('settingsLinkTitle', { status: modelBadge.text })"
          :aria-label="t('openSettings')"
        >
          <span :class="cn('absolute top-1 right-1 size-1.5 rounded-full sm:static', modelBadge.dot)" />
          <span :class="cn('hidden sm:inline', modelBadge.tone)">{{ modelBadge.text }}</span>
          <Settings2 class="size-3.5 text-muted-foreground" />
        </a>

        <a
          v-if="!isDesktop"
          href="/download"
          class="inline-flex size-8 items-center justify-center gap-2 rounded-full border border-border bg-card/60 text-[12px] transition hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none sm:w-auto sm:px-3"
          :title="t('downloadDesktop')"
          :aria-label="t('downloadDesktop')"
        >
          <MonitorDown class="size-3.5 text-muted-foreground" />
          <span class="hidden sm:inline">{{ t('downloadDesktop') }}</span>
        </a>
      </template>
    </AppHeader>

    <div class="relative z-10 flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-visible">
      <div
        v-if="source"
        class="z-10 flex shrink-0 items-center justify-center py-2 lg:absolute lg:inset-y-0 lg:left-3 lg:py-0"
      >
        <ToolRail
          :tool="tool"
          :has-mask="hasMask"
          :can-undo="canUndo"
          :can-redo="canRedo"
          :disabled="processing"
          :region-mode="editMode === 'region'"
          :text-mode="editMode === 'text'"
          @update:tool="tool = $event"
          @detect="runTextDetection"
          @clear="clearMask"
          @undo="handleUndo"
          @redo="handleRedo"
          @fit="canvasStage?.fitView()"
        />
      </div>

      <div v-if="source && displayImage" class="z-10 flex shrink-0 justify-center pb-2 lg:hidden">
        <ModeToggle :model-value="editMode" :disabled="processing" @update:model-value="onEditModeChange" />
      </div>

      <main
        class="relative min-h-0 min-w-0 overflow-hidden lg:flex-1"
        :class="source ? 'h-[52dvh] shrink-0 bg-background lg:h-auto' : 'flex-1'"
      >
        <CanvasStage
          v-if="source && displayImage"
          ref="canvasStage"
          v-model:tool="tool"
          v-model:brush-size="brushSize"
          :image="displayImage"
          :mask-visible="true"
          :mode="editMode"
          :detect-region="detectRegion"
          :text-boxes="textBoxes"
          :busy="processing"
          @mask-change="onMaskChange"
          @select-box="onSelectBox"
          @move-box="onMoveBox"
          @history-change="onHistoryChange"
          @mask-branch="onMaskBranch"
          @view-change="onViewChange"
        />
        <EmptyState v-else-if="!loadingImage" @pick="openFilePicker" />
        <div v-else class="flex h-full items-center justify-center">
          <LoaderCircle class="size-6 animate-spin text-primary" />
        </div>

        <!-- Desktop edit-mode toggle (paint / region recognition / text) is pinned flush to
             the top-center of the image area and can collapse; on mobile it renders in flow
             below the tool rail. -->
        <div
          v-if="source && displayImage"
          class="absolute top-0 left-1/2 z-10 hidden -translate-x-1/2 lg:block"
        >
          <ModeToggle
            attached
            :model-value="editMode"
            :disabled="processing"
            @update:model-value="onEditModeChange"
          />
        </div>

        <div
          v-if="source && items.length > 1"
          class="absolute top-3 right-3 z-10 flex items-center gap-0.5 rounded-lg border border-border/80 bg-card/90 p-1 shadow-xl backdrop-blur-xl"
          role="group"
          :aria-label="t('viewMode')"
        >
          <button
            type="button"
            class="inline-flex size-7 items-center justify-center rounded-md transition focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
            :class="
              viewMode === 'canvas'
                ? 'bg-accent text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            "
            :aria-pressed="viewMode === 'canvas'"
            :title="t('canvasView')"
            :aria-label="t('canvasView')"
            @click="viewMode = 'canvas'"
          >
            <LayoutGrid class="size-4" />
          </button>
          <button
            type="button"
            class="inline-flex size-7 items-center justify-center rounded-md transition focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
            :class="
              viewMode === 'list'
                ? 'bg-accent text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            "
            :aria-pressed="viewMode === 'list'"
            :title="t('listView')"
            :aria-label="t('listView')"
            @click="viewMode = 'list'"
          >
            <List class="size-4" />
          </button>
        </div>

        <div
          v-if="source"
          class="absolute right-3 bottom-3 z-10 flex items-center gap-0.5 rounded-lg border border-border/80 bg-card/90 p-1 shadow-xl backdrop-blur-xl"
        >
          <button
            type="button"
            class="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
            :aria-label="t('zoomOut')"
            @click="canvasStage?.zoomBy(0.8)"
          >
            <ZoomOut class="size-4" />
          </button>
          <span class="min-w-10 text-center text-[13px] tabular text-muted-foreground">
            {{ Math.round(viewInfo.zoom * 100) }}%
          </span>
          <button
            type="button"
            class="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
            :aria-label="t('zoomIn')"
            @click="canvasStage?.zoomBy(1.25)"
          >
            <ZoomIn class="size-4" />
          </button>
        </div>

        <div
          v-if="source && items.length > 1"
          class="absolute top-1/2 right-3 z-10 hidden -translate-y-1/2 flex-col gap-0.5 lg:flex"
        >
          <button
            type="button"
            class="inline-flex size-7 items-center justify-center text-muted-foreground transition hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
            :title="t('previousImage')"
            :aria-label="t('previousImage')"
            @click="stepImage(-1)"
          >
            <ChevronUp class="size-4" />
          </button>
          <button
            type="button"
            class="inline-flex size-7 items-center justify-center text-muted-foreground transition hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
            :title="t('nextImage')"
            :aria-label="t('nextImage')"
            @click="stepImage(1)"
          >
            <ChevronDown class="size-4" />
          </button>
        </div>

        <div
          v-if="source && viewMode === 'list'"
          class="absolute inset-0 z-20 flex flex-col bg-background/95 backdrop-blur-sm"
        >
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-border/70 px-3 py-2">
            <label
              class="flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground transition hover:bg-accent hover:text-foreground"
            >
              <input
                type="checkbox"
                class="size-3.5 accent-primary"
                :checked="allSelected"
                :indeterminate="someSelected"
                :aria-label="t('selectAll')"
                @change="toggleSelectAll"
              />
              <span>{{ t('selectAll') }}</span>
            </label>
            <div class="ml-auto flex items-center gap-1.5">
              <button
                type="button"
                class="inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-card/70 px-2 text-[11px] transition hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                :disabled="downloadableSelectedCount === 0"
                :aria-label="t('downloadSelected')"
                @click="downloadSelected"
              >
                <Download class="size-3.5" />
                <span class="hidden sm:inline">{{ t('downloadSelected') }}</span>
              </button>
              <button
                type="button"
                class="inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-card/70 px-2 text-[11px] transition hover:border-destructive/50 hover:bg-destructive hover:text-white focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                :disabled="selectedCount === 0 || anyProcessing"
                :aria-label="t('deleteSelected')"
                @click="removeSelectedItems"
              >
                <Trash2 class="size-3.5" />
                <span class="hidden sm:inline">{{ t('deleteSelected') }}</span>
              </button>
              <div
                class="flex items-center gap-0.5 rounded-lg border border-border/80 bg-card/90 p-0.5"
                role="group"
                :aria-label="t('viewMode')"
              >
                <button
                  type="button"
                  class="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
                  :aria-pressed="false"
                  :title="t('canvasView')"
                  :aria-label="t('canvasView')"
                  @click="closeListView"
                >
                  <LayoutGrid class="size-3.5" />
                </button>
                <button
                  type="button"
                  class="inline-flex size-6 items-center justify-center rounded-md bg-accent text-foreground shadow-sm transition focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
                  :aria-pressed="true"
                  :title="t('listView')"
                  :aria-label="t('listView')"
                  @click="viewMode = 'list'"
                >
                  <List class="size-3.5" />
                </button>
              </div>
            </div>
          </div>
          <ul class="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
            <li v-for="(item, index) in items" :key="item.id">
              <div
                class="flex cursor-pointer items-center gap-3 rounded-lg border px-2.5 py-2 transition"
                :class="
                  selectedIds.has(item.id)
                    ? 'border-primary/50 bg-primary/5'
                    : 'border-transparent hover:bg-accent/60'
                "
                @click="toggleItemSelected(item.id)"
              >
                <input
                  type="checkbox"
                  class="size-3.5 shrink-0 accent-primary"
                  :checked="selectedIds.has(item.id)"
                  :aria-label="item.source.name"
                  @click.stop
                  @change="toggleItemSelected(item.id)"
                />
                <button
                  type="button"
                  class="relative size-12 shrink-0 overflow-hidden rounded-lg border-2 bg-muted transition focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
                  :class="index === activeIndex ? 'border-primary' : 'border-transparent hover:border-border'"
                  :title="t('jumpToImage', { name: item.source.name })"
                  :aria-label="t('jumpToImage', { name: item.source.name })"
                  @click.stop="jumpToItem(index)"
                >
                  <img
                    :src="item.previewUrl"
                    :alt="item.source.name"
                    class="size-full object-cover"
                    loading="lazy"
                    decoding="async"
                    draggable="false"
                  />
                  <span
                    v-if="item.status === 'processing'"
                    class="absolute inset-0 flex items-center justify-center bg-black/45 text-white"
                  >
                    <LoaderCircle class="size-4 animate-spin" />
                  </span>
                </button>
                <div class="min-w-0 flex-1">
                  <p class="truncate text-[13px] leading-4" :title="item.source.name">
                    {{ item.source.name }}
                  </p>
                  <p class="mt-0.5 text-[11px] leading-4 text-muted-foreground tabular">
                    {{ item.source.width }} × {{ item.source.height }} ·
                    {{ formatBytes(item.source.fileSize) }}
                  </p>
                </div>
                <span v-if="item.status === 'processing'" class="shrink-0 text-[11px] text-warning">
                  {{ t('listStatusProcessing') }}
                </span>
                <span
                  v-else-if="item.status === 'error'"
                  class="shrink-0 text-[11px] text-destructive"
                  :title="item.error || undefined"
                >
                  {{ t('listStatusError') }}
                </span>
                <span v-else-if="item.result && !item.hasMask" class="shrink-0 text-[11px] text-success">
                  {{ t('listStatusDone') }}
                </span>
                <span v-else class="shrink-0 text-[11px] text-muted-foreground">
                  {{ t('listStatusIdle') }}
                </span>
                <button
                  v-if="item.result"
                  type="button"
                  class="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
                  :aria-label="t('downloadImage', { name: item.source.name })"
                  :title="t('downloadImage', { name: item.source.name })"
                  @click.stop="downloadSingleItem(item)"
                >
                  <Download class="size-3.5" />
                </button>
                <button
                  type="button"
                  class="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition hover:bg-destructive hover:text-white focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
                  :aria-label="t('removeImage', { name: item.source.name })"
                  :title="t('removeImage', { name: item.source.name })"
                  @click.stop="removeItem(index)"
                >
                  <Trash2 class="size-3.5" />
                </button>
              </div>
            </li>
          </ul>
        </div>

        <div
          v-if="processing"
          class="absolute inset-0 z-20 flex items-center justify-center bg-black/50 backdrop-blur-[2px]"
        >
          <div class="flex flex-col items-center gap-3 px-6 py-5 text-center">
            <span class="relative flex size-11 items-center justify-center">
              <span
                class="absolute inset-0 animate-spin rounded-full border-2 border-green-300/25 border-t-green-300"
              />
              <Sparkles class="size-4 text-green-300" />
            </span>
            <div class="space-y-1">
              <p class="text-sm font-medium text-white">
                {{ stage === 'inference' ? t('processingInference') : t('processingPrepare') }}
              </p>
              <p class="text-xs text-white/70">
                {{ stage === 'inference' ? t('processingInferenceDesc') : t('processingPrepareDesc') }}
              </p>
            </div>
          </div>
        </div>
      </main>

      <div
        v-if="items.length > 1 && viewMode === 'canvas'"
        class="flex shrink-0 justify-center px-3 py-2 lg:absolute lg:bottom-3 lg:left-[calc((100%-21.5rem)/2)] lg:z-30 lg:-translate-x-1/2 lg:p-0"
      >
        <div
          ref="switcherEl"
          class="flex max-w-full select-none items-center gap-1.5 overflow-x-auto p-1.5 [scrollbar-width:none] lg:max-w-[min(36vw,22rem)] lg:rounded-xl lg:border lg:border-border/80 lg:bg-card/90 lg:shadow-xl lg:backdrop-blur-xl [&::-webkit-scrollbar]:hidden"
          role="tablist"
          :aria-label="t('imageList')"
          @wheel="onSwitcherWheel"
          @pointerdown="onSwitcherPointerDown"
        >
          <div v-for="(item, index) in items" :key="item.id" class="group relative shrink-0">
            <button
              type="button"
              role="tab"
              :aria-selected="index === activeIndex"
              :aria-label="item.source.name"
              :title="item.source.name"
              class="relative block size-11 overflow-hidden rounded-lg border-2 bg-muted transition focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
              :class="
                index === activeIndex
                  ? 'border-primary shadow-sm'
                  : 'border-transparent opacity-75 hover:opacity-100'
              "
              @click="activateIndex(index)"
            >
              <img
                :src="item.previewUrl"
                :alt="item.source.name"
                class="size-full object-cover"
                loading="lazy"
                decoding="async"
                draggable="false"
              />
              <span
                v-if="item.status === 'processing'"
                class="absolute inset-0 flex items-center justify-center bg-black/45 text-white"
              >
                <LoaderCircle class="size-4 animate-spin" />
              </span>
              <span
                v-else-if="item.result && !item.hasMask"
                class="absolute right-1 bottom-1 size-2 rounded-full bg-success ring-2 ring-card"
              />
              <span
                v-if="item.status === 'error'"
                class="absolute top-1 left-1 size-2 rounded-full bg-destructive ring-2 ring-card"
              />
            </button>
            <button
              v-if="!anyProcessing"
              type="button"
              class="absolute -top-1.5 -right-1.5 hidden size-4 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-sm hover:bg-destructive hover:text-white group-focus-within:flex group-hover:flex"
              :aria-label="t('removeImage', { name: item.source.name })"
              @click.stop="removeItem(index)"
            >
              <X class="size-2.5" />
            </button>
          </div>
        </div>
      </div>

      <aside v-if="source" class="hidden w-[21.5rem] shrink-0 border-l border-border/80 bg-white lg:block">
        <SidePanel
          v-model:feather="featherPx"
          v-model:output-format="outputFormat"
          v-model:quality="quality"
          :region-mode="editMode === 'region'"
          :text-mode="editMode === 'text'"
          :watermark-mode="editMode === 'watermark'"
          :text-box-count="textBoxCount"
          :text-box-selected="textBoxSelected"
          :text-busy="textBusy"
          :text-busy-label="textBusyLabel"
          :selected-model="selectedModelId"
          :selected-region-model="selectedRegionModelId"
          :selected-ocr-model="selectedOcrModelId"
          :selected-watermark-model="selectedWatermarkModelId"
          :has-source="Boolean(source)"
          :has-mask="hasMask"
          :has-result="Boolean(resultBitmap)"
          :processing="processing"
          :stage="stage"
          :model-state="modelStatus.state"
          :model-error="modelStatus.error"
          :model-progress="modelProgressRatio"
          :model-progress-label="modelProgress.label"
          :cache-version="modelCacheVersion"
          :gpu-enabled="gpuAcceleration"
          :busy="anyProcessing"
          :batch-count="items.length"
          :batch-running="batchRunning"
          :batch-finished="batchFinished"
          :batch-total="batchTotal"
          @process="handleProcess"
          @process-all="handleProcessAll"
          @apply-mask-to-all="applyMaskToAll"
          @export-result="exportResult"
          @retry-model="handleReloadModel"
          @clear-mask="clearMask"
          @clear-all="clearAllImages"
          @select-model="handleSelectModel"
          @select-region-model="handleSelectRegionModel"
          @select-ocr-model="handleSelectOcrModel"
          @select-watermark-model="handleSelectWatermarkModel"
          @detect-text="runTextDetection"
          @match-text="matchTextBoxes"
          @select-all-boxes="selectAllTextBoxes"
          @clear-box-selection="clearTextBoxSelection"
          @apply-text-boxes="applySelectedTextMask"
          @toggle-gpu="handleToggleGpu"
          @upload="openFilePicker"
        />
      </aside>

      <div v-if="source" class="shrink-0 border-t border-border/80 bg-white lg:hidden">
        <SidePanel
          v-model:feather="featherPx"
          v-model:output-format="outputFormat"
          v-model:quality="quality"
          :region-mode="editMode === 'region'"
          :text-mode="editMode === 'text'"
          :watermark-mode="editMode === 'watermark'"
          :text-box-count="textBoxCount"
          :text-box-selected="textBoxSelected"
          :text-busy="textBusy"
          :text-busy-label="textBusyLabel"
          :selected-model="selectedModelId"
          :selected-region-model="selectedRegionModelId"
          :selected-ocr-model="selectedOcrModelId"
          :selected-watermark-model="selectedWatermarkModelId"
          :has-source="Boolean(source)"
          :has-mask="hasMask"
          :has-result="Boolean(resultBitmap)"
          :processing="processing"
          :stage="stage"
          :model-state="modelStatus.state"
          :model-error="modelStatus.error"
          :model-progress="modelProgressRatio"
          :model-progress-label="modelProgress.label"
          :cache-version="modelCacheVersion"
          :gpu-enabled="gpuAcceleration"
          :busy="anyProcessing"
          :batch-count="items.length"
          :batch-running="batchRunning"
          :batch-finished="batchFinished"
          :batch-total="batchTotal"
          @process="handleProcess"
          @process-all="handleProcessAll"
          @apply-mask-to-all="applyMaskToAll"
          @export-result="exportResult"
          @retry-model="handleReloadModel"
          @clear-mask="clearMask"
          @clear-all="clearAllImages"
          @select-model="handleSelectModel"
          @select-region-model="handleSelectRegionModel"
          @select-ocr-model="handleSelectOcrModel"
          @select-watermark-model="handleSelectWatermarkModel"
          @detect-text="runTextDetection"
          @match-text="matchTextBoxes"
          @select-all-boxes="selectAllTextBoxes"
          @clear-box-selection="clearTextBoxSelection"
          @apply-text-boxes="applySelectedTextMask"
          @toggle-gpu="handleToggleGpu"
          @upload="openFilePicker"
        />
      </div>
    </div>

    <footer
      class="relative z-10 flex h-8 shrink-0 items-center justify-between gap-3 px-3 text-[11px] text-muted-foreground sm:px-4"
      :class="source ? 'bg-background/70' : ''"
    >
      <div class="flex min-w-0 items-center gap-3">
        <template v-if="source">
          <span class="truncate">{{ source.name }}</span>
          <span v-if="items.length > 1" class="shrink-0 tabular">
            {{ activeIndex + 1 }} / {{ items.length }}
          </span>
          <span class="hidden tabular sm:inline">{{ source.width }} × {{ source.height }}</span>
          <span class="hidden tabular sm:inline">{{ formatBytes(source.fileSize) }}</span>
        </template>
        <span v-else class="truncate">{{ t('footerNoImage') }}</span>
      </div>
      <div class="flex shrink-0 items-center gap-3">
        <span v-if="source" class="hidden tabular md:inline">
          {{ t('footerZoom', { percent: Math.round(viewInfo.zoom * 100) }) }}
        </span>
        <span v-if="source && lastInferenceMs" class="hidden tabular sm:inline">
          {{ t('footerLastInference', { seconds: (lastInferenceMs / 1000).toFixed(1) }) }}
        </span>
        <span class="inline-flex items-center gap-1.5">
          <Cpu class="size-3" />
          {{ provider === 'webgpu' ? t('footerGpu') : t('footerThreads', { count: threadCount }) }}
        </span>
      </div>
    </footer>

    <div
      v-if="dragActive"
      class="pointer-events-none absolute inset-0 z-40 flex items-center justify-center bg-background/80 backdrop-blur-sm"
    >
      <div
        class="flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-primary/60 bg-card/80 px-8 py-6 text-center"
      >
        <CloudUpload class="size-8 text-primary" />
        <p class="text-sm font-medium">
          {{ t('dropOpen') }}
        </p>
        <p class="text-xs text-muted-foreground">PNG · JPEG · WebP · AVIF</p>
      </div>
    </div>

    <div class="pointer-events-none fixed inset-x-0 top-16 z-[90] flex flex-col items-center gap-2 px-4">
      <TransitionGroup
        enter-active-class="transition duration-200 ease-out"
        enter-from-class="translate-y-2 opacity-0"
        enter-to-class="translate-y-0 opacity-100"
        leave-active-class="transition duration-150 ease-in"
        leave-from-class="opacity-100"
        leave-to-class="translate-y-1 opacity-0"
      >
        <div
          v-for="notice in downloadNotices"
          :key="notice.key"
          class="w-[min(90vw,22rem)] rounded-2xl border border-border bg-card/95 px-4 py-3 text-xs shadow-2xl backdrop-blur-xl"
          role="status"
          aria-live="polite"
        >
          <div class="flex items-center justify-between gap-3">
            <span class="flex min-w-0 items-center gap-2">
              <Download class="size-3.5 shrink-0 text-primary" />
              <span class="truncate font-medium">{{ notice.title }}</span>
            </span>
            <span class="tabular shrink-0 text-muted-foreground">
              {{ Math.round(notice.progress * 100) }}%
            </span>
          </div>
          <div
            class="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            :aria-label="notice.title"
            aria-valuemin="0"
            aria-valuemax="100"
            :aria-valuenow="Math.round(notice.progress * 100)"
          >
            <div
              class="h-full rounded-full bg-primary transition-[width] duration-200 ease-out"
              :style="{ width: `${Math.max(4, notice.progress * 100)}%` }"
            />
          </div>
          <p v-if="notice.detail" class="mt-1.5 truncate text-[11px] text-muted-foreground">
            {{ notice.detail }}
          </p>
        </div>
      </TransitionGroup>

      <Transition
        enter-active-class="transition duration-200 ease-out"
        enter-from-class="translate-y-2 opacity-0"
        enter-to-class="translate-y-0 opacity-100"
        leave-active-class="transition duration-150 ease-in"
        leave-from-class="opacity-100"
        leave-to-class="translate-y-1 opacity-0"
      >
        <div
          v-if="toast"
          class="flex items-center gap-2 rounded-full border border-border bg-card/95 px-4 py-2 text-xs shadow-2xl backdrop-blur-xl"
        >
          <CircleExclamationPoint v-if="toast.kind === 'error'" class="size-3.5 shrink-0 text-destructive" />
          <Check v-else-if="toast.kind === 'success'" class="size-3.5 shrink-0 text-success" />
          <Info v-else class="size-3.5 shrink-0 text-primary" />
          <span class="max-w-[min(80vw,28rem)] truncate">{{ toast.message }}</span>
        </div>
      </Transition>
    </div>
  </div>
</template>
