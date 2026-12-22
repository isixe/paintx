<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  shallowRef,
} from 'vue';
import {
  Check,
  CircleExclamationPoint,
  Cpu,
  Eye,
  ImagePlus,
  Info,
  LoaderCircle,
  Moon,
  Redo2,
  Settings2,
  Sparkles,
  Sun,
  Trash,
  Undo2,
  CloudUpload,
  ZoomIn,
  ZoomOut,
} from '@lucide/vue';
import EmptyState from '@/components/editor/EmptyState.vue';
import SidePanel from '@/components/editor/SidePanel.vue';
import ToolRail from '@/components/editor/ToolRail.vue';
import CanvasStage from '@/components/editor/CanvasStage.vue';
import Button from '@/components/ui/Button.vue';
import ErrorLogPanel from '@/components/ui/ErrorLogPanel.vue';
import LanguageMenu from '@/components/ui/LanguageMenu.vue';
import { cn } from '@/lib/cn';
import { ACCEPTED_IMAGE_TYPES, DEFAULT_MODEL_ID, MODELS, getModelById } from '@/lib/config';
import { errorMessage, formatErrorLog } from '@/lib/error-log';
import { initLocale, t } from '@/lib/i18n';
import { canvasToBlob, downloadBlob, extensionFor, formatBytes, loadImageFile } from '@/lib/image';
import { Inpainter, detectThreads } from '@/lib/inpainter';
import {
  cacheModel,
  clearCachedModel,
  initialModelId,
  loadModelBuffer,
  persistSelectedModelId,
} from '@/lib/model';
import { inpaintImage } from '@/lib/pipeline';
import { initTheme, theme, toggleTheme } from '@/lib/theme';
import type { ImageSource, ModelStatus, OutputFormat, ToolMode } from '@/lib/types';

const rootRef = ref<HTMLDivElement | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);
const canvasStage = ref<InstanceType<typeof CanvasStage> | null>(null);

const source = shallowRef<ImageSource | null>(null);
const displayImage = shallowRef<ImageBitmap | null>(null);
const resultBitmap = shallowRef<ImageBitmap | null>(null);
const showOriginal = ref(false);

const tool = ref<ToolMode>('brush');
const brushSize = ref(40);
const featherPx = ref(0);
const outputFormat = ref<string>('image/png');
const quality = ref(92);

const hasMask = ref(false);
const historyState = reactive({ canUndo: false, canRedo: false });
const viewInfo = reactive({
  zoom: 1,
  cursorX: null as number | null,
  cursorY: null as number | null,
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
const selectedModel = computed(() => getModelById(selectedModelId.value));
const threadCount = ref(detectThreads());
const isolated = ref(typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated);

const processing = ref(false);
const stage = ref<'prepare' | 'inference' | null>(null);
const lastInferenceMs = ref<number | null>(null);

const dragActive = ref(false);
const loadingImage = ref(false);

const toast = ref<{ message: string; kind: 'info' | 'success' | 'error' } | null>(null);
const errorLog = ref<string | null>(null);
let toastTimer = 0;
let modelPromise: Promise<void> | null = null;
let modelAbort: AbortController | null = null;
let modelToken = 0;
let inpainter = new Inpainter();

type ProgressFn = (loaded: number, total: number) => void;
type ModelLoader = (
  onProgress: ProgressFn,
  signal?: AbortSignal,
) => Promise<{ buffer: ArrayBuffer; source: string; cached: boolean }>;

const acceptAttr = ACCEPTED_IMAGE_TYPES.join(',');
const modelProgressRatio = ref(0);
const viewingOriginal = computed(() => showOriginal.value && Boolean(resultBitmap.value && source.value));
const processDisabled = computed(
  () =>
    !source.value ||
    processing.value ||
    viewingOriginal.value ||
    modelStatus.state !== 'ready',
);
const processLabel = computed(() => {
  if (processing.value) {
    return stage.value === 'inference' ? t('processInpainting') : t('processPreparing');
  }
  if (viewingOriginal.value) return t('processViewingOriginal');
  if (modelStatus.state === 'loading') return t('processModelLoading');
  return t('processStart');
});
const stageImage = computed<ImageBitmap | null>(() => {
  if (viewingOriginal.value && source.value) return source.value.bitmap;
  return displayImage.value;
});

function showToast(message: string, kind: 'info' | 'success' | 'error' = 'info') {
  toast.value = { message, kind };
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast.value = null;
  }, 4200);
}

function progressLabelFor(loaded: number, total: number): string {
  const safeTotal = total || selectedModel.value.expectedBytes;
  if (loaded >= safeTotal) return t('progressCaching');
  return t('progressDownloading', {
    loaded: formatBytes(loaded),
    total: formatBytes(safeTotal),
  });
}

async function runModelLoad(loader: ModelLoader): Promise<void> {
  const token = ++modelToken;
  modelAbort?.abort();
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  modelAbort = controller;

  inpainter.dispose();
  inpainter = new Inpainter();

  modelStatus.state = 'loading';
  modelStatus.error = null;
  errorLog.value = null;
  modelStatus.source = null;
  modelStatus.bytes = 0;
  modelStatus.cached = false;
  modelProgress.loaded = 0;
  modelProgress.total = selectedModel.value.expectedBytes;
  modelProgress.label = t('progressPrepare');
  modelProgressRatio.value = 0;

  try {
    const result = await loader((loaded, total) => {
      if (token !== modelToken) return;
      modelProgress.loaded = loaded;
      modelProgress.total = total || selectedModel.value.expectedBytes;
      modelProgress.label = progressLabelFor(loaded, modelProgress.total);
      modelProgressRatio.value = Math.min(1, loaded / modelProgress.total);
    }, controller?.signal);

    if (token !== modelToken) return;

    modelStatus.bytes = result.buffer.byteLength;
    modelStatus.source = result.source;
    modelStatus.cached = result.cached;
    modelProgress.loaded = modelProgress.total;
    modelProgressRatio.value = 1;
    modelProgress.label = t('progressInitWasm');

    await inpainter.init(result.buffer);
    if (token !== modelToken) return;

    modelStatus.state = 'ready';
    threadCount.value = inpainter.threadCount;
    isolated.value = inpainter.isolated;
  } catch (error) {
    if (token !== modelToken) return;
    modelStatus.state = 'error';
    modelStatus.error = errorMessage(error);
    errorLog.value = formatErrorLog(error, t('errModelLoad'));
    throw error;
  } finally {
    if (token === modelToken) modelAbort = null;
  }
}

function trackModelLoad(loader: ModelLoader): Promise<void> {
  let promise: Promise<void>;
  promise = runModelLoad(loader).finally(() => {
    if (modelPromise === promise) modelPromise = null;
  });
  modelPromise = promise;
  return promise;
}

function ensureModel(force = false): Promise<void> {
  if (!force && modelStatus.state === 'ready' && inpainter.isReady) return Promise.resolve();
  if (!force && modelPromise) return modelPromise;
  return trackModelLoad((onProgress, signal) =>
    loadModelBuffer({ model: selectedModel.value, onProgress, signal }),
  );
}

async function handleReloadModel() {
  if (processing.value) {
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
  if (processing.value) {
    showToast(t('toastProcessingModelSwitch'), 'error');
    return;
  }
  if (id === selectedModelId.value) return;
  selectedModelId.value = id;
  persistSelectedModelId(id);
  try {
    await trackModelLoad((onProgress, signal) =>
      loadModelBuffer({ model: selectedModel.value, onProgress, signal }),
    );
    showToast(t('toastModelSwitched', { label: selectedModel.value.label }), 'success');
  } catch (error) {
    showToast(t('toastModelLoadFailed', { error: errorMessage(error) }), 'error');
  }
}

async function handleLoadModelFile(file: File) {
  if (processing.value) {
    showToast(t('toastProcessingModelChange'), 'error');
    return;
  }
  if (file.size < 1_000_000) {
    showToast(t('toastInvalidOnnx'), 'error');
    return;
  }
  try {
    const buffer = await file.arrayBuffer();
    await trackModelLoad(async (onProgress) => {
      onProgress(buffer.byteLength, buffer.byteLength);
      const cached = await cacheModel(buffer, selectedModel.value);
      return { buffer, source: t('sourceLocalFile', { name: file.name }), cached };
    });
    showToast(t('toastLocalModelLoaded'), 'success');
  } catch (error) {
    showToast(t('toastModelLoadFailed', { error: errorMessage(error) }), 'error');
  }
}

async function handleClearCache() {
  if (processing.value) {
    showToast(t('toastProcessingModelChange'), 'error');
    return;
  }
  try {
    await clearCachedModel(selectedModel.value);
    modelStatus.cached = false;
    showToast(t('toastModelCacheCleared'), 'info');
  } catch (error) {
    errorLog.value = formatErrorLog(error, t('errClearModelCache'));
    showToast(t('toastClearCacheFailed', { error: errorMessage(error) }), 'error');
  }
}

function openFilePicker() {
  fileInput.value?.click();
}

async function handleFile(file: File) {
  if (!file.type.startsWith('image/')) {
    showToast(t('toastInvalidImageType'), 'error');
    return;
  }
  if (processing.value) {
    showToast(t('toastProcessingWait'), 'error');
    return;
  }
  loadingImage.value = true;
  try {
    const loaded = await loadImageFile(file);
    const oldSource = source.value;
    const oldResult = resultBitmap.value;
    source.value = loaded;
    resultBitmap.value = null;
    displayImage.value = loaded.bitmap;
    showOriginal.value = false;
    hasMask.value = false;
    lastInferenceMs.value = null;
    tool.value = 'brush';
    await nextTick();
    if (oldResult && oldResult !== oldSource?.bitmap) oldResult.close();
    if (oldSource) oldSource.bitmap.close();
    void ensureModel().catch(() => undefined);
  } catch (error) {
    errorLog.value = formatErrorLog(error, t('errOpenImage'));
    showToast(t('toastOpenImageFailed', { error: errorMessage(error) }), 'error');
  } finally {
    loadingImage.value = false;
  }
}

function onFileInputChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (file) void handleFile(file);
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
  const file = event.dataTransfer?.files?.[0];
  if (file) void handleFile(file);
}

function preventWindowDrop(event: DragEvent) {
  if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
}

function onPaste(event: ClipboardEvent) {
  const items = event.clipboardData?.items;
  if (!items) return;
  for (const item of Array.from(items)) {
    if (item.kind !== 'file' || !item.type.startsWith('image/')) continue;
    const file = item.getAsFile();
    if (!file) continue;
    event.preventDefault();
    void handleFile(file);
    return;
  }
}

function onHistoryChange(state: { canUndo: boolean; canRedo: boolean }) {
  historyState.canUndo = state.canUndo;
  historyState.canRedo = state.canRedo;
}

function onViewChange(state: {
  zoom: number;
  cursorX: number | null;
  cursorY: number | null;
}) {
  viewInfo.zoom = state.zoom;
  viewInfo.cursorX = state.cursorX;
  viewInfo.cursorY = state.cursorY;
}

function clearMask() {
  canvasStage.value?.clearMask();
}

function setViewOriginal(value: boolean) {
  if (!resultBitmap.value) {
    showOriginal.value = false;
    return;
  }
  if (showOriginal.value === value) return;
  showOriginal.value = value;
  hasMask.value = false;
  canvasStage.value?.clearMask();
}

async function handleProcess() {
  if (!source.value || !displayImage.value || processing.value) return;
  if (viewingOriginal.value) {
    showToast(t('toastViewingOriginal'), 'error');
    return;
  }
  if (modelStatus.state !== 'ready' || !inpainter.isReady) {
    showToast(t('toastModelNotReady'), 'error');
    return;
  }
  const mask = canvasStage.value?.getMaskCanvas();
  if (!mask || !hasMask.value) {
    showToast(t('toastMaskRequired'), 'error');
    return;
  }

  processing.value = true;
  stage.value = 'prepare';

  try {
    const base = displayImage.value;
    const outcome = await inpaintImage({
      bitmap: base,
      maskCanvas: mask,
      inpainter,
      size: selectedModel.value.inputSize,
      featherPx: featherPx.value > 0 ? featherPx.value : undefined,
      onStage: (next) => {
        stage.value = next;
      },
    });
    lastInferenceMs.value = outcome.inferenceMs;
    const nextBitmap = await createImageBitmap(outcome.canvas);
    const previousResult = resultBitmap.value;
    resultBitmap.value = nextBitmap;
    displayImage.value = nextBitmap;
    showOriginal.value = false;
    if (previousResult && previousResult !== source.value?.bitmap) {
      previousResult.close();
    }
    await nextTick();
    hasMask.value = false;
    showToast(
      t('toastProcessSuccess', { seconds: (outcome.inferenceMs / 1000).toFixed(1) }),
      'success',
    );
  } catch (error) {
    errorLog.value = formatErrorLog(error, t('errInpaintFailed'));
    showToast(t('toastInpaintFailed', { error: errorMessage(error) }), 'error');
  } finally {
    processing.value = false;
    stage.value = null;
  }
}

async function exportResult(): Promise<boolean> {
  const bitmap = resultBitmap.value;
  if (!bitmap || !source.value) {
    showToast(t('toastNoResult'), 'error');
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error(t('errCreateExportCanvas'));
    ctx.drawImage(bitmap, 0, 0);
    const blob = await canvasToBlob(canvas, outputFormat.value as OutputFormat, quality.value / 100);
    downloadBlob(blob, `${source.value.name}-clean.${extensionFor(outputFormat.value as OutputFormat)}`);
    showToast(t('toastExported', { size: formatBytes(blob.size) }), 'success');
    return true;
  } catch (error) {
    errorLog.value = formatErrorLog(error, t('errExportFailed'));
    showToast(t('toastExportFailed', { error: errorMessage(error) }), 'error');
    return false;
  }
}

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
  selectedModelId.value = initialModelId();
  window.addEventListener('paste', onPaste);
  window.addEventListener('dragover', preventWindowDrop);
  window.addEventListener('drop', preventWindowDrop);
});

onBeforeUnmount(() => {
  window.removeEventListener('paste', onPaste);
  window.removeEventListener('dragover', preventWindowDrop);
  window.removeEventListener('drop', preventWindowDrop);
  window.clearTimeout(toastTimer);
  modelAbort?.abort();
  modelToken += 1;
  inpainter.dispose();
  resultBitmap.value?.close();
  resultBitmap.value = null;
  source.value?.bitmap.close();
  source.value = null;
  displayImage.value = null;
});
</script>

<template>
  <div
    ref="rootRef"
    class="relative flex h-dvh flex-col overflow-hidden bg-background text-foreground"
    @dragenter="onDragEnter"
    @dragover="onDragOver"
    @dragleave="onDragLeave"
    @drop="onDrop"
  >
    <input
      ref="fileInput"
      type="file"
      :accept="acceptAttr"
      class="hidden"
      @change="onFileInputChange"
    />

    <header
      class="relative z-20 flex h-14 shrink-0 items-center justify-between gap-3 bg-background/80 px-3 backdrop-blur-xl sm:px-4"
    >
      <div class="flex min-w-0 items-center gap-2.5">
        <div
          class="flex size-8 shrink-0 items-center justify-center rounded-lg border border-primary/30 bg-primary/15 text-primary"
        >
          <Sparkles class="size-4" />
        </div>
        <div class="min-w-0 leading-tight">
          <div class="flex items-center gap-1.5">
            <span class="truncate text-sm font-semibold tracking-tight">PaintX</span>
          </div>
          <p class="hidden truncate text-[11px] text-muted-foreground sm:block">
            {{ t('appSubtitle') }}
          </p>
        </div>
        <div v-if="source" class="ml-2 flex shrink-0 items-center gap-2">
          <Button size="sm" :disabled="processDisabled" @click="handleProcess">
            <LoaderCircle v-if="processing" class="size-4 animate-spin" />
            <Sparkles v-else class="size-4" />
            <span class="hidden sm:inline">{{ processLabel }}</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            :disabled="!hasMask || processing"
            @click="clearMask"
          >
            <Trash class="size-3.5" />
            <span class="hidden sm:inline">{{ t('clearMask') }}</span>
          </Button>
        </div>
      </div>

      <div class="flex shrink-0 items-center gap-2">
        <button
          type="button"
          class="inline-flex size-8 items-center justify-center rounded-full border border-border bg-card/60 text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
          :title="theme === 'dark' ? t('themeToLight') : t('themeToDark')"
          :aria-label="theme === 'dark' ? t('themeToLight') : t('themeToDark')"
          @click="toggleTheme"
        >
          <Sun v-if="theme === 'dark'" class="size-4" />
          <Moon v-else class="size-4" />
        </button>

        <LanguageMenu />

        <a
          href="/settings"
          class="inline-flex h-8 items-center gap-2 rounded-full border border-border bg-card/60 px-3 text-xs transition hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
          :title="t('settingsLinkTitle', { status: modelBadge.text })"
          :aria-label="t('openSettings')"
        >
          <span :class="cn('size-1.5 rounded-full', modelBadge.dot)" />
          <span :class="cn('hidden sm:inline', modelBadge.tone)">{{ modelBadge.text }}</span>
          <Settings2 class="size-3.5 text-muted-foreground" />
        </a>

        <Button v-if="source" size="sm" @click="openFilePicker">
          <ImagePlus class="size-4" />
          <span class="hidden sm:inline">{{ t('changeImage') }}</span>
        </Button>
      </div>
    </header>

    <div class="relative z-10 flex min-h-0 flex-1 flex-col lg:flex-row">
      <main class="relative min-h-0 min-w-0 flex-1 overflow-hidden">
        <CanvasStage
          v-if="source && displayImage"
          ref="canvasStage"
          v-model:tool="tool"
          :image="stageImage"
          v-model:brush-size="brushSize"
          :mask-visible="true"
          :busy="processing || viewingOriginal"
          @mask-change="hasMask = $event"
          @history-change="onHistoryChange"
          @view-change="onViewChange"
        />
        <EmptyState v-else-if="!loadingImage" @pick="openFilePicker" />
        <div v-else class="flex h-full items-center justify-center">
          <LoaderCircle class="size-6 animate-spin text-primary" />
        </div>

        <div
          v-if="source"
          class="absolute top-14 left-1/2 z-10 -translate-x-1/2 lg:top-1/2 lg:left-3 lg:-translate-x-0 lg:-translate-y-1/2"
        >
          <ToolRail
            :tool="tool"
            :has-mask="hasMask"
            :disabled="processing || viewingOriginal"
            @update:tool="tool = $event"
            @clear="clearMask"
            @fit="canvasStage?.fitView()"
          />
        </div>

        <div
          v-if="source"
          class="absolute top-3 right-3 z-10 flex items-center gap-0.5 rounded-lg border border-border/80 bg-card/90 p-1 shadow-xl backdrop-blur-xl"
          role="group"
          :aria-label="t('historyActions')"
        >
          <button
            type="button"
            class="inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-35"
            :title="t('undoTooltip')"
            :aria-label="t('undo')"
            :disabled="!historyState.canUndo || processing || viewingOriginal"
            @click="canvasStage?.undo()"
          >
            <Undo2 class="size-3.5" />
            {{ t('undo') }}
          </button>
          <button
            type="button"
            class="inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-35"
            :title="t('redoTooltip')"
            :aria-label="t('redo')"
            :disabled="!historyState.canRedo || processing || viewingOriginal"
            @click="canvasStage?.redo()"
          >
            <Redo2 class="size-3.5" />
            {{ t('redo') }}
          </button>
        </div>

        <div
          v-if="source && resultBitmap"
          class="absolute bottom-3 left-3 z-10 flex items-center gap-0.5 rounded-lg border border-border/80 bg-card/90 p-1 shadow-xl backdrop-blur-xl"
          role="group"
          :aria-label="t('viewMode')"
        >
          <button
            type="button"
            class="inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs transition focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
            :class="
              viewingOriginal
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:bg-accent hover:text-foreground'
            "
            :aria-pressed="viewingOriginal"
            @click="setViewOriginal(true)"
          >
            <Eye class="size-3.5" />
            {{ t('viewOriginal') }}
          </button>
          <button
            type="button"
            class="inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs transition focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
            :class="
              !viewingOriginal
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:bg-accent hover:text-foreground'
            "
            :aria-pressed="!viewingOriginal"
            @click="setViewOriginal(false)"
          >
            <Sparkles class="size-3.5" />
            {{ t('viewResult') }}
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
          <span class="min-w-10 text-center text-[11px] tabular text-muted-foreground">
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
          v-if="processing"
          class="absolute inset-0 z-20 flex items-center justify-center bg-background/45 backdrop-blur-[2px]"
        >
          <div class="flex flex-col items-center gap-3 px-6 py-5 text-center">
            <span class="relative flex size-11 items-center justify-center">
              <span
                class="absolute inset-0 animate-spin rounded-full border-2 border-primary/20 border-t-primary"
              />
              <Sparkles class="size-4 text-primary" />
            </span>
            <div class="space-y-1">
              <p class="text-sm font-medium">
                {{ stage === 'inference' ? t('processingInference') : t('processingPrepare') }}
              </p>
              <p class="text-xs text-muted-foreground">
                {{
                  stage === 'inference'
                    ? t('processingInferenceDesc')
                    : t('processingPrepareDesc')
                }}
              </p>
            </div>
          </div>
        </div>
      </main>

      <aside
        v-if="source"
        class="hidden w-[21.5rem] shrink-0 border-l border-border/80 bg-card/30 lg:block"
      >
        <SidePanel
          v-model:brush-size="brushSize"
          v-model:feather="featherPx"
          v-model:output-format="outputFormat"
          v-model:quality="quality"
          :selected-model="selectedModelId"
          :has-source="Boolean(source)"
          :has-mask="hasMask"
          :has-result="Boolean(resultBitmap)"
          :viewing-original="viewingOriginal"
          :processing="processing"
          :stage="stage"
          :model-state="modelStatus.state"
          :model-error="modelStatus.error"
          :model-progress="modelProgressRatio"
          :model-progress-label="modelProgress.label"
          :last-inference-ms="lastInferenceMs"
          @export-result="exportResult"
          @retry-model="handleReloadModel"
          @select-model="handleSelectModel"
        />
      </aside>

      <div
        v-if="source"
        class="h-[44dvh] shrink-0 border-t border-border/80 bg-card/30 lg:hidden"
      >
        <SidePanel
          v-model:brush-size="brushSize"
          v-model:feather="featherPx"
          v-model:output-format="outputFormat"
          v-model:quality="quality"
          :selected-model="selectedModelId"
          :has-source="Boolean(source)"
          :has-mask="hasMask"
          :has-result="Boolean(resultBitmap)"
          :viewing-original="viewingOriginal"
          :processing="processing"
          :stage="stage"
          :model-state="modelStatus.state"
          :model-error="modelStatus.error"
          :model-progress="modelProgressRatio"
          :model-progress-label="modelProgress.label"
          :last-inference-ms="lastInferenceMs"
          @export-result="exportResult"
          @retry-model="handleReloadModel"
          @select-model="handleSelectModel"
        />
      </div>
    </div>

    <footer
      class="relative z-10 flex h-8 shrink-0 items-center justify-between gap-3 border-t border-border/70 bg-background/70 px-3 text-[11px] text-muted-foreground sm:px-4"
    >
      <div class="flex min-w-0 items-center gap-3">
        <template v-if="source">
          <span class="truncate">{{ source.name }}</span>
          <span class="hidden tabular sm:inline">{{ source.width }} × {{ source.height }}</span>
          <span class="hidden tabular sm:inline">{{ formatBytes(source.fileSize) }}</span>
        </template>
        <span v-else class="truncate">{{ t('footerNoImage') }}</span>
      </div>
      <div class="flex shrink-0 items-center gap-3">
        <span v-if="source" class="hidden tabular md:inline">
          {{ t('footerZoom', { percent: Math.round(viewInfo.zoom * 100) }) }}
        </span>
        <span v-if="viewInfo.cursorX !== null" class="hidden tabular lg:inline">
          {{ viewInfo.cursorX }}, {{ viewInfo.cursorY }}
        </span>
        <span class="inline-flex items-center gap-1.5">
          <Cpu class="size-3" />
          {{ t('footerThreads', { count: threadCount }) }}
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
        <p class="text-sm font-medium">{{ t('dropOpen') }}</p>
        <p class="text-xs text-muted-foreground">PNG · JPEG · WebP · AVIF</p>
      </div>
    </div>

    <ErrorLogPanel :log="errorLog" @close="errorLog = null" />

    <div class="pointer-events-none fixed inset-x-0 top-16 z-[90] flex justify-center px-4">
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
