<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import {
  ArrowLeft,
  Check,
  CircleExclamationPoint,
  Cpu,
  Database,
  FileUp,
  Globe,
  HardDrive,
  Info,
  LoaderCircle,
  LockKeyhole,
  Moon,
  Palette,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash,
} from '@lucide/vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import ErrorLogPanel from '@/components/ui/ErrorLogPanel.vue';
import { buttonVariants } from '@/components/ui/button-variants';
import {
  MODEL_CACHE_NAME,
  MODEL_EXPECTED_BYTES,
  MODEL_FILE,
  MODEL_SOURCES,
} from '@/lib/config';
import { cn } from '@/lib/cn';
import { errorMessage, formatErrorLog } from '@/lib/error-log';
import { formatBytes } from '@/lib/image';
import { Inpainter, detectThreads } from '@/lib/inpainter';
import {
  cacheModel,
  clearCachedModel,
  inspectCachedModel,
  loadModelBuffer,
  persistCustomModelUrl,
  readCustomModelUrl,
  type CachedModelInfo,
} from '@/lib/model';
import { applyTheme, initTheme, theme, toggleTheme } from '@/lib/theme';
import type { ModelStatus } from '@/lib/types';

type SectionId = 'model' | 'cache' | 'appearance' | 'about';

const sections = [
  {
    id: 'model',
    label: '模型与推理',
    description: '来源、文件与运行状态',
    heading: '模型与推理',
    intro: '管理浏览器内的 LaMa ONNX 模型来源、本地文件与 WASM 运行状态。',
    icon: Cpu,
  },
  {
    id: 'cache',
    label: '缓存管理',
    description: '本机模型缓存占用',
    heading: '缓存管理',
    intro: '模型缓存在当前浏览器的 Cache Storage 中，用于跳过重复下载。',
    icon: HardDrive,
  },
  {
    id: 'appearance',
    label: '外观',
    description: '浅色与黑夜主题',
    heading: '外观',
    intro: '选择界面主题。浅色为默认外观，黑夜主题保留原有的深色视觉样式。',
    icon: Palette,
  },
  {
    id: 'about',
    label: '关于',
    description: '隐私与推理说明',
    heading: '关于',
    intro: 'Moonshine 是一个完全在浏览器本地运行的图片水印擦除与蒙版修复工具。',
    icon: Info,
  },
] as const;

const activeSection = ref<SectionId>('model');
const activeMeta = computed(
  () => sections.find((section) => section.id === activeSection.value) ?? sections[0],
);

const modelStatus = reactive<ModelStatus>({
  state: 'idle',
  source: null,
  bytes: 0,
  error: null,
  cached: false,
});
const modelProgress = reactive({
  loaded: 0,
  total: MODEL_EXPECTED_BYTES,
  label: '准备模型…',
});
const modelProgressRatio = ref(0);
const customModelUrl = ref<string | null>(null);
const threadCount = ref(detectThreads());
const isolated = ref(typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated);
const cacheInfo = ref<CachedModelInfo | null>(null);

const urlDraft = ref('');
const localError = ref<string | null>(null);
const loadedFileName = ref<string | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);

const toast = ref<{ message: string; kind: 'info' | 'success' | 'error' } | null>(null);
const errorLog = ref<string | null>(null);
let toastTimer = 0;

let inpainter = new Inpainter();
let modelPromise: Promise<void> | null = null;
let modelAbort: AbortController | null = null;
let modelToken = 0;

type ProgressFn = (loaded: number, total: number) => void;
type ModelLoader = (
  onProgress: ProgressFn,
  signal?: AbortSignal,
) => Promise<{ buffer: ArrayBuffer; source: string; cached: boolean }>;

const loading = computed(() => modelStatus.state === 'loading');

const statusMeta = computed(() => {
  switch (modelStatus.state) {
    case 'ready':
      return {
        label: '模型已就绪',
        tone: 'text-success',
        variant: 'success' as const,
        icon: ShieldCheck,
        description: '模型已加载到当前页面的 WASM 运行时，可以返回编辑器开始修复。',
      };
    case 'loading':
      return {
        label: '模型加载中',
        tone: 'text-warning',
        variant: 'warning' as const,
        icon: LoaderCircle,
        description: '正在读取或下载模型并初始化推理线程，请保持当前页面打开。',
      };
    case 'error':
      return {
        label: '模型加载失败',
        tone: 'text-destructive',
        variant: 'destructive' as const,
        icon: CircleExclamationPoint,
        description: '未能加载模型，请检查网络连接、模型地址或文件后重试。',
      };
    default:
      return {
        label: '模型尚未加载',
        tone: 'text-muted-foreground',
        variant: 'outline' as const,
        icon: Cpu,
        description: '正在检查可用来源，稍后会自动开始加载。',
      };
  }
});

const defaultSources = [
  { label: '浏览器缓存', detail: MODEL_CACHE_NAME },
  { label: '站点本地模型', detail: `/models/${MODEL_FILE}` },
  ...MODEL_SOURCES.map((source) => ({
    label: source.label,
    detail: new URL(source.url).host,
  })),
];

const threadLabel = computed(
  () => `WASM · ${threadCount.value} 线程${isolated.value ? ' · 跨源隔离已启用' : ' · 未启用跨源隔离'}`,
);
const displayBytes = computed(() => formatBytes(modelStatus.bytes || MODEL_EXPECTED_BYTES));
const cacheBytes = computed(() => formatBytes(cacheInfo.value?.bytes ?? MODEL_EXPECTED_BYTES));

function showToast(message: string, kind: 'info' | 'success' | 'error' = 'info') {
  toast.value = { message, kind };
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast.value = null;
  }, 4200);
}

async function refreshCacheInfo() {
  try {
    cacheInfo.value = await inspectCachedModel();
  } catch (error) {
    console.warn('无法读取模型缓存信息', error);
    cacheInfo.value = null;
  }
}

function progressLabelFor(loaded: number, total: number): string {
  const safeTotal = total || MODEL_EXPECTED_BYTES;
  if (loaded >= safeTotal) return '正在写入缓存并启动 WASM…';
  return `正在下载模型 ${formatBytes(loaded)} / ${formatBytes(safeTotal)}`;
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
  modelProgress.total = MODEL_EXPECTED_BYTES;
  modelProgress.label = '准备模型…';
  modelProgressRatio.value = 0;

  try {
    const result = await loader((loaded, total) => {
      if (token !== modelToken) return;
      modelProgress.loaded = loaded;
      modelProgress.total = total || MODEL_EXPECTED_BYTES;
      modelProgress.label = progressLabelFor(loaded, modelProgress.total);
      modelProgressRatio.value = Math.min(1, loaded / modelProgress.total);
    }, controller?.signal);

    if (token !== modelToken) return;

    modelStatus.bytes = result.buffer.byteLength;
    modelStatus.source = result.source;
    modelStatus.cached = result.cached;
    modelProgress.loaded = modelProgress.total;
    modelProgressRatio.value = 1;
    modelProgress.label = '正在初始化 WASM 运行时…';
    void refreshCacheInfo();

    await inpainter.init(result.buffer);
    if (token !== modelToken) return;

    modelStatus.state = 'ready';
    threadCount.value = inpainter.threadCount;
    isolated.value = inpainter.isolated;
  } catch (error) {
    if (token !== modelToken) return;
    modelStatus.state = 'error';
    modelStatus.error = errorMessage(error);
    errorLog.value = formatErrorLog(error, '模型加载失败');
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
    loadModelBuffer({ customUrl: customModelUrl.value, onProgress, signal }),
  );
}

async function handleReloadModel() {
  if (loading.value) return;
  try {
    await ensureModel(true);
    showToast('模型已重新加载并就绪', 'success');
  } catch (error) {
    showToast(`模型加载失败：${errorMessage(error)}`, 'error');
  }
}

async function handleUseCustom(url: string | null) {
  if (loading.value) return;
  customModelUrl.value = url;
  urlDraft.value = url ?? '';
  persistCustomModelUrl(url);
  try {
    await trackModelLoad((onProgress, signal) =>
      loadModelBuffer({ customUrl: url, onProgress, signal }),
    );
    showToast(url ? '已切换到自定义模型' : '已恢复默认模型来源', 'success');
  } catch (error) {
    showToast(`模型加载失败：${errorMessage(error)}`, 'error');
  }
}

function applyCustom() {
  const value = urlDraft.value.trim();
  if (!value) {
    localError.value = '请输入模型地址，或点击「恢复默认」使用内置来源。';
    return;
  }
  if (!/^(https?:)?\/\//i.test(value) && !value.startsWith('/') && !value.startsWith('./')) {
    localError.value = '地址需以 https://、http:// 或 / 开头。';
    return;
  }
  localError.value = null;
  void handleUseCustom(value);
}

function resetCustom() {
  urlDraft.value = '';
  localError.value = null;
  void handleUseCustom(null);
}

function pickFile() {
  fileInput.value?.click();
}

async function loadModelFile(file: File) {
  if (loading.value) return;
  if (file.size < 1_000_000) {
    localError.value = '这个文件看起来不是有效的 ONNX 模型（小于 1 MB）。';
    return;
  }
  localError.value = null;
  try {
    const buffer = await file.arrayBuffer();
    await trackModelLoad(async (onProgress) => {
      onProgress(buffer.byteLength, buffer.byteLength);
      const cached = await cacheModel(buffer);
      void refreshCacheInfo();
      return { buffer, source: `本地文件 · ${file.name}`, cached };
    });
    loadedFileName.value = file.name;
    showToast('已加载并缓存本地模型', 'success');
  } catch (error) {
    showToast(`模型加载失败：${errorMessage(error)}`, 'error');
  }
}

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (file) void loadModelFile(file);
}

async function handleClearCache() {
  if (loading.value) return;
  try {
    await clearCachedModel();
    modelStatus.cached = false;
    cacheInfo.value = null;
    showToast('已清除浏览器中的模型缓存', 'info');
  } catch (error) {
    errorLog.value = formatErrorLog(error, '清除模型缓存失败');
    showToast(`清除缓存失败：${errorMessage(error)}`, 'error');
  }
}

onMounted(() => {
  initTheme();
  const storedUrl = readCustomModelUrl();
  customModelUrl.value = storedUrl;
  urlDraft.value = storedUrl ?? '';
  void refreshCacheInfo();
  void ensureModel().catch(() => undefined);
});

onBeforeUnmount(() => {
  window.clearTimeout(toastTimer);
  modelAbort?.abort();
  modelToken += 1;
  inpainter.dispose();
});
</script>

<template>
  <div class="flex h-dvh flex-col overflow-hidden bg-background text-foreground">
    <header
      class="relative z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border/80 bg-background/80 px-3 backdrop-blur-xl sm:px-4"
    >
      <div class="flex min-w-0 items-center gap-2.5">
        <a
          href="/"
          class="flex min-w-0 items-center gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
          aria-label="返回 Moonshine 编辑器"
        >
          <div
            class="flex size-8 shrink-0 items-center justify-center rounded-lg border border-primary/30 bg-primary/15 text-primary"
          >
            <Sparkles class="size-4" />
          </div>
          <div class="min-w-0 leading-tight">
            <div class="flex items-center gap-1.5">
              <span class="truncate text-sm font-semibold tracking-tight">Moonshine</span>
              <Badge variant="outline" class="hidden sm:inline-flex">Web</Badge>
            </div>
            <p class="hidden truncate text-[11px] text-muted-foreground sm:block">
              浏览器本地水印擦除 · 蒙版修复
            </p>
          </div>
        </a>
        <span class="hidden h-5 w-px bg-border sm:block" aria-hidden="true" />
        <span class="hidden items-center gap-1.5 text-xs font-medium text-muted-foreground sm:inline-flex">
          <Settings2 class="size-3.5" />
          设置
        </span>
      </div>

      <div class="flex shrink-0 items-center gap-2">
        <button
          type="button"
          class="inline-flex size-8 items-center justify-center rounded-full border border-border bg-card/60 text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
          :title="theme === 'dark' ? '切换到浅色模式' : '切换到黑夜模式'"
          :aria-label="theme === 'dark' ? '切换到浅色模式' : '切换到黑夜模式'"
          @click="toggleTheme"
        >
          <Sun v-if="theme === 'dark'" class="size-4" />
          <Moon v-else class="size-4" />
        </button>

        <a
          href="/"
          :class="cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'gap-1.5')"
          aria-label="返回编辑器"
        >
          <ArrowLeft class="size-4" />
          <span class="hidden sm:inline">返回编辑器</span>
          <span class="sm:hidden">返回</span>
        </a>
      </div>
    </header>

    <div class="relative z-10 min-h-0 flex-1">
      <div class="mx-auto flex h-full w-full max-w-6xl flex-col lg:flex-row">
        <aside
          class="shrink-0 border-b border-border/80 bg-card/40 lg:flex lg:h-full lg:w-64 lg:flex-col lg:border-r lg:border-b-0"
        >
          <div class="flex min-w-0 flex-col gap-3 p-3 sm:p-4 lg:flex-1 lg:gap-5 lg:p-5">
            <div class="hidden items-start gap-3 lg:flex">
              <span
                class="flex size-9 shrink-0 items-center justify-center rounded-xl border border-primary/25 bg-primary/10 text-primary"
              >
                <Settings2 class="size-4" />
              </span>
              <div class="min-w-0">
                <p class="text-sm font-semibold tracking-tight">设置</p>
                <p class="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                  管理模型、缓存与界面偏好
                </p>
              </div>
            </div>

            <nav class="flex gap-1 overflow-x-auto pb-0.5 lg:flex-col lg:gap-1 lg:overflow-visible lg:pb-0" aria-label="设置导航">
              <button
                v-for="section in sections"
                :key="section.id"
                type="button"
                :aria-current="activeSection === section.id ? 'page' : undefined"
                :class="
                  cn(
                    'group flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm transition focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none lg:w-full lg:gap-3',
                    activeSection === section.id
                      ? 'bg-primary/10 text-foreground ring-1 ring-primary/25'
                      : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                  )
                "
                @click="activeSection = section.id"
              >
                <span
                  :class="
                    cn(
                      'flex size-8 shrink-0 items-center justify-center rounded-lg border transition',
                      activeSection === section.id
                        ? 'border-primary/25 bg-primary/15 text-primary'
                        : 'border-border/70 bg-card/60 text-muted-foreground group-hover:text-foreground',
                    )
                  "
                >
                  <component :is="section.icon" class="size-4" />
                </span>
                <span class="text-sm font-medium whitespace-nowrap lg:hidden">{{ section.label }}</span>
                <span class="hidden min-w-0 flex-col lg:flex">
                  <span class="font-medium">{{ section.label }}</span>
                  <span class="truncate text-[11px] text-muted-foreground">{{ section.description }}</span>
                </span>
              </button>
            </nav>

            <div class="mt-auto hidden rounded-xl border border-border/80 bg-background/60 p-3 lg:block">
              <div class="flex items-center gap-2 text-xs font-medium">
                <LockKeyhole class="size-3.5 text-primary" />
                完全本地处理
              </div>
              <p class="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
                图片不会离开浏览器；模型只缓存在本机 Cache Storage 中。
              </p>
            </div>
          </div>
        </aside>

        <main class="min-h-0 min-w-0 flex-1 overflow-y-auto">
          <div class="mx-auto w-full max-w-3xl p-4 sm:p-6 lg:p-8">
            <header class="mb-6 space-y-1.5">
              <p class="text-[11px] font-semibold tracking-[0.18em] text-primary uppercase">
                设置 / {{ activeMeta.label }}
              </p>
              <h1 class="text-xl font-semibold tracking-tight sm:text-2xl">
                {{ activeMeta.heading }}
              </h1>
              <p class="max-w-2xl text-sm leading-relaxed text-muted-foreground">
                {{ activeMeta.intro }}
              </p>
            </header>

            <div v-if="activeSection === 'model'" class="space-y-6">
              <section class="overflow-hidden rounded-2xl border border-border bg-card/60 shadow-sm">
                <div class="flex flex-wrap items-start justify-between gap-4 p-4 sm:p-5">
                  <div class="flex min-w-0 items-start gap-3.5">
                    <div
                      :class="
                        cn(
                          'flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted/70',
                          statusMeta.tone,
                        )
                      "
                    >
                      <component
                        :is="statusMeta.icon"
                        :class="cn('size-5', loading && 'animate-spin')"
                      />
                    </div>
                    <div class="min-w-0 space-y-1">
                      <div class="flex flex-wrap items-center gap-2">
                        <span class="text-[11px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                          模型状态
                        </span>
                        <Badge :variant="statusMeta.variant">{{ statusMeta.label }}</Badge>
                        <Badge v-if="modelStatus.cached" variant="success">
                          <Check class="size-3" />
                          已缓存
                        </Badge>
                      </div>
                      <p class="truncate text-sm font-medium">
                        {{ modelStatus.source || 'LaMa 512 · INT8 · 等待加载' }}
                      </p>
                      <p class="text-xs leading-relaxed text-muted-foreground">
                        {{ statusMeta.description }}
                      </p>
                    </div>
                  </div>
                  <span class="shrink-0 rounded-full border border-border px-2 py-0.5 text-[11px] tabular text-muted-foreground">
                    {{ displayBytes }}
                  </span>
                </div>

                <div v-if="loading" class="space-y-1.5 border-t border-border/70 px-4 py-4 sm:px-5">
                  <div class="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                    <span class="truncate">{{ modelProgress.label }}</span>
                    <span class="shrink-0 tabular">{{ Math.round(modelProgressRatio * 100) }}%</span>
                  </div>
                  <div class="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      class="h-full rounded-full bg-primary transition-[width] duration-300 ease-out"
                      :style="{ width: `${Math.max(4, modelProgressRatio * 100)}%` }"
                    />
                  </div>
                </div>

                <div
                  v-else-if="modelStatus.error"
                  class="border-t border-border/70 px-4 py-3 sm:px-5"
                >
                  <div
                    class="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs leading-relaxed break-words text-destructive"
                    role="alert"
                  >
                    <CircleExclamationPoint class="mt-0.5 size-4 shrink-0" />
                    <span>{{ modelStatus.error }}</span>
                  </div>
                </div>

                <div
                  class="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 bg-muted/20 px-4 py-3 sm:px-5"
                >
                  <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                    <span class="inline-flex items-center gap-1.5">
                      <Cpu class="size-3.5" />
                      {{ threadLabel }}
                    </span>
                    <span class="text-border" aria-hidden="true">/</span>
                    <span>LaMa 512 × 512 · INT8</span>
                  </div>
                  <div class="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      :disabled="loading"
                      @click="handleReloadModel"
                    >
                      <RefreshCw :class="cn('size-3.5', loading && 'animate-spin')" />
                      重新加载
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      :disabled="loading || !modelStatus.cached"
                      @click="handleClearCache"
                    >
                      <Trash class="size-3.5" />
                      清除缓存
                    </Button>
                  </div>
                </div>
              </section>

              <div class="grid gap-3 sm:grid-cols-3">
                <div class="rounded-xl border border-border bg-card/50 p-3.5">
                  <p class="text-[11px] text-muted-foreground">推理后端</p>
                  <p class="mt-1.5 text-sm font-medium">ONNX Runtime Web</p>
                  <p class="mt-0.5 text-[11px] text-muted-foreground">WASM · {{ threadCount }} 线程</p>
                </div>
                <div class="rounded-xl border border-border bg-card/50 p-3.5">
                  <p class="text-[11px] text-muted-foreground">跨源隔离</p>
                  <div class="mt-1.5">
                    <Badge :variant="isolated ? 'success' : 'outline'">
                      {{ isolated ? '已启用' : '未启用' }}
                    </Badge>
                  </div>
                  <p class="mt-1 text-[11px] text-muted-foreground">
                    {{ isolated ? '允许多线程 WASM' : '回退到单线程模式' }}
                  </p>
                </div>
                <div class="rounded-xl border border-border bg-card/50 p-3.5">
                  <p class="text-[11px] text-muted-foreground">固定输入</p>
                  <p class="mt-1.5 text-sm font-medium tabular">[1, 4, 512, 512]</p>
                  <p class="mt-0.5 text-[11px] text-muted-foreground">RGB + 蒙版 · 输出 3 通道</p>
                </div>
              </div>

              <section class="rounded-2xl border border-border bg-card/50 p-4 sm:p-5">
                <div class="flex items-start justify-between gap-4">
                  <div class="space-y-1">
                    <h2 class="text-sm font-semibold">本地模型文件</h2>
                    <p class="text-xs leading-relaxed text-muted-foreground">
                      从本机选择 <code class="rounded bg-muted px-1 py-0.5 text-[11px]">.onnx</code>
                      文件，读取后写入浏览器缓存，不会上传到网络。
                    </p>
                  </div>
                  <span
                    class="hidden size-9 shrink-0 items-center justify-center rounded-lg bg-muted/70 text-muted-foreground sm:flex"
                  >
                    <FileUp class="size-4" />
                  </span>
                </div>

                <input
                  ref="fileInput"
                  type="file"
                  accept=".onnx,application/octet-stream"
                  class="hidden"
                  @change="onFileChange"
                />
                <button
                  type="button"
                  class="mt-4 flex w-full items-center gap-3 rounded-xl border-2 border-dashed border-primary/50 bg-background/70 px-4 py-3.5 text-left transition hover:border-primary hover:bg-primary/[0.06] focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                  :disabled="loading"
                  @click="pickFile"
                >
                  <span
                    class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"
                  >
                    <FileUp class="size-4" />
                  </span>
                  <span class="min-w-0 flex-1">
                    <span class="block text-sm font-medium">选择 .onnx 模型文件</span>
                    <span class="mt-0.5 block text-xs text-muted-foreground">
                      {{
                        loadedFileName
                          ? `已加载：${loadedFileName}`
                          : '点击浏览文件 · 建议约 62 MB · 读取后自动缓存'
                      }}
                    </span>
                  </span>
                  <Badge variant="outline" class="hidden sm:inline-flex">仅本机读取</Badge>
                </button>
                <p class="mt-2.5 text-xs leading-relaxed text-muted-foreground/80">
                  适配固定输入 [1, 4, 512, 512]、输出 [1, 3, 512, 512] 的 LaMa ONNX 模型。
                </p>
              </section>

              <section class="rounded-2xl border border-border bg-card/50 p-4 sm:p-5">
                <div class="flex items-start gap-3">
                  <span
                    class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted/70 text-muted-foreground"
                  >
                    <Globe class="size-4" />
                  </span>
                  <div class="min-w-0 space-y-1">
                    <h2 class="text-sm font-semibold">自定义模型地址</h2>
                    <p class="text-xs leading-relaxed text-muted-foreground">
                      远程地址需允许跨域（CORS）。保存后会立即加载并持久化到当前浏览器，不写入模型缓存。
                    </p>
                  </div>
                </div>

                <div class="mt-4">
                  <label for="custom-model-url" class="sr-only">自定义模型地址</label>
                  <div class="flex flex-col gap-2 sm:flex-row">
                    <input
                      id="custom-model-url"
                      v-model="urlDraft"
                      type="url"
                      placeholder="https://example.com/lama_512_int8.onnx"
                      class="h-9 min-w-0 flex-1 rounded-md border border-input bg-background/60 px-3 text-sm outline-none transition placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-ring/60"
                      :disabled="loading"
                      @keydown.enter.prevent="applyCustom"
                    />
                    <div class="flex flex-wrap gap-2">
                      <Button size="sm" :disabled="loading" @click="applyCustom">保存并加载</Button>
                      <Button
                        v-if="customModelUrl"
                        variant="outline"
                        size="sm"
                        :disabled="loading"
                        @click="resetCustom"
                      >
                        恢复默认
                      </Button>
                    </div>
                  </div>
                  <p v-if="localError" class="mt-2 text-xs text-destructive" role="alert">
                    {{ localError }}
                  </p>
                  <p class="mt-2 text-xs text-muted-foreground">
                    当前地址：
                    <span class="break-all text-foreground/80">
                      {{ customModelUrl || '未设置，使用默认来源' }}
                    </span>
                  </p>
                </div>
              </section>

              <section class="rounded-2xl border border-border/80 bg-card/40 p-4 sm:p-5">
                <div class="flex items-center justify-between gap-3">
                  <h2 class="text-sm font-semibold">默认来源与加载顺序</h2>
                  <Badge variant="outline">未设置自定义地址时</Badge>
                </div>
                <ol class="mt-3 grid gap-2 sm:grid-cols-2">
                  <li
                    v-for="(item, index) in defaultSources"
                    :key="item.label"
                    class="flex min-w-0 items-center gap-3 rounded-lg bg-background/60 px-3 py-2"
                  >
                    <span
                      class="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-medium tabular text-muted-foreground"
                    >
                      {{ index + 1 }}
                    </span>
                    <span class="min-w-0">
                      <span class="block text-xs font-medium">{{ item.label }}</span>
                      <span class="block truncate text-[11px] text-muted-foreground">
                        {{ item.detail }}
                      </span>
                    </span>
                  </li>
                </ol>
                <p class="mt-3 text-xs leading-relaxed text-muted-foreground/80">
                  站点本地资源位于 <code class="rounded bg-muted px-1 py-0.5 text-[11px]">public/models/</code
                  >，可用 <code class="rounded bg-muted px-1 py-0.5 text-[11px]">npm run model:fetch</code>
                  获取。清除浏览器缓存后会重新按顺序探测。
                </p>
              </section>
            </div>

            <div v-else-if="activeSection === 'cache'" class="space-y-6">
              <section class="rounded-2xl border border-border bg-card/60 p-4 shadow-sm sm:p-5">
                <div class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div class="flex min-w-0 items-start gap-3.5">
                    <span
                      class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted/70 text-primary"
                    >
                      <Database class="size-5" />
                    </span>
                    <div class="min-w-0 space-y-1">
                      <div class="flex flex-wrap items-center gap-2">
                        <h2 class="text-sm font-semibold">浏览器模型缓存</h2>
                        <Badge :variant="cacheInfo ? 'success' : 'outline'">
                          {{ cacheInfo ? '已缓存' : '未缓存' }}
                        </Badge>
                      </div>
                      <p class="text-xs leading-relaxed text-muted-foreground">
                        缓存保存在当前浏览器的 Cache Storage 中；刷新页面或下次打开编辑器时可直接复用，无需重复下载。
                      </p>
                    </div>
                  </div>
                  <span class="shrink-0 rounded-full border border-border px-2 py-0.5 text-[11px] tabular text-muted-foreground">
                    {{ cacheInfo ? cacheBytes : '0 B' }}
                  </span>
                </div>

                <dl class="mt-5 grid gap-3 sm:grid-cols-2">
                  <div class="min-w-0 rounded-xl border border-border/80 bg-background/50 p-3">
                    <dt class="text-[11px] text-muted-foreground">缓存命名空间</dt>
                    <dd class="mt-1 truncate font-mono text-xs">{{ MODEL_CACHE_NAME }}</dd>
                  </div>
                  <div class="min-w-0 rounded-xl border border-border/80 bg-background/50 p-3">
                    <dt class="text-[11px] text-muted-foreground">模型文件</dt>
                    <dd class="mt-1 truncate font-mono text-xs">{{ MODEL_FILE }}</dd>
                  </div>
                  <div class="min-w-0 rounded-xl border border-border/80 bg-background/50 p-3">
                    <dt class="text-[11px] text-muted-foreground">模型体积</dt>
                    <dd class="mt-1 text-xs tabular">
                      {{ formatBytes(modelStatus.bytes || MODEL_EXPECTED_BYTES) }}
                    </dd>
                  </div>
                  <div class="min-w-0 rounded-xl border border-border/80 bg-background/50 p-3">
                    <dt class="text-[11px] text-muted-foreground">当前页面来源</dt>
                    <dd class="mt-1 truncate text-xs">{{ modelStatus.source || '尚未加载' }}</dd>
                  </div>
                </dl>

                <div class="mt-5 flex flex-wrap gap-2">
                  <Button
                    variant="destructive"
                    size="sm"
                    :disabled="loading || !cacheInfo"
                    @click="handleClearCache"
                  >
                    <Trash class="size-3.5" />
                    清除模型缓存
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    :disabled="loading"
                    @click="handleReloadModel"
                  >
                    <RefreshCw :class="cn('size-3.5', loading && 'animate-spin')" />
                    按当前来源重新加载
                  </Button>
                </div>

                <p class="mt-3 rounded-lg bg-muted/40 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                  {{
                    cacheInfo
                      ? '清除后不会立刻卸载当前页面内存中的模型，但会删除本机缓存；下次打开编辑器或刷新页面时会重新获取。'
                      : '当前没有可清除的浏览器缓存。返回编辑器打开图片后会自动下载并缓存模型。'
                  }}
                </p>
              </section>

              <section class="rounded-2xl border border-border/80 bg-card/40 p-4 sm:p-5">
                <h2 class="text-sm font-semibold">什么时候会占用空间</h2>
                <ul class="mt-3 space-y-2.5">
                  <li class="flex items-start gap-2.5 text-xs leading-relaxed text-muted-foreground">
                    <Check class="mt-0.5 size-3.5 shrink-0 text-primary" />
                    <span>首次从站点本地模型或远程来源加载后，会写入约 {{ formatBytes(MODEL_EXPECTED_BYTES) }} 的浏览器缓存。</span>
                  </li>
                  <li class="flex items-start gap-2.5 text-xs leading-relaxed text-muted-foreground">
                    <Check class="mt-0.5 size-3.5 shrink-0 text-primary" />
                    <span>从本地上传的 .onnx 文件同样会尝试缓存，以便返回编辑器后继续使用。</span>
                  </li>
                  <li class="flex items-start gap-2.5 text-xs leading-relaxed text-muted-foreground">
                    <Check class="mt-0.5 size-3.5 shrink-0 text-primary" />
                    <span>自定义远程地址不会写入缓存；如果浏览器存储空间不足，缓存写入会静默跳过，不影响本次推理。</span>
                  </li>
                </ul>
              </section>
            </div>

            <div v-else-if="activeSection === 'appearance'" class="space-y-6">
              <section class="grid gap-4 sm:grid-cols-2">
                <button
                  type="button"
                  :aria-pressed="theme === 'light'"
                  :class="
                    cn(
                      'rounded-2xl border p-4 text-left transition focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none',
                      theme === 'light'
                        ? 'border-primary bg-primary/[0.06] ring-1 ring-primary/30'
                        : 'border-border bg-card/50 hover:border-primary/40 hover:bg-accent/50',
                    )
                  "
                  @click="applyTheme('light')"
                >
                  <div class="flex items-center justify-between gap-3">
                    <span class="flex items-center gap-2 text-sm font-medium">
                      <Sun class="size-4 text-primary" />
                      浅色模式
                    </span>
                    <span
                      v-if="theme === 'light'"
                      class="flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground"
                    >
                      <Check class="size-3" />
                    </span>
                  </div>
                  <p class="mt-2 text-xs leading-relaxed text-muted-foreground">
                    默认外观。明亮背景与青色强调色，适合日间和光线充足的环境。
                  </p>
                  <div class="mt-4 grid grid-cols-4 gap-1.5" aria-hidden="true">
                    <span class="h-9 rounded-md border border-black/10 bg-[oklch(0.985_0.002_250)]" />
                    <span class="h-9 rounded-md border border-black/10 bg-[oklch(1_0_0)]" />
                    <span class="h-9 rounded-md border border-black/10 bg-[oklch(0.955_0.005_250)]" />
                    <span class="h-9 rounded-md border border-black/10 bg-[oklch(0.62_0.13_200)]" />
                  </div>
                </button>

                <button
                  type="button"
                  :aria-pressed="theme === 'dark'"
                  :class="
                    cn(
                      'rounded-2xl border p-4 text-left transition focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none',
                      theme === 'dark'
                        ? 'border-primary bg-primary/[0.06] ring-1 ring-primary/30'
                        : 'border-border bg-card/50 hover:border-primary/40 hover:bg-accent/50',
                    )
                  "
                  @click="applyTheme('dark')"
                >
                  <div class="flex items-center justify-between gap-3">
                    <span class="flex items-center gap-2 text-sm font-medium">
                      <Moon class="size-4 text-primary" />
                      黑夜模式
                    </span>
                    <span
                      v-if="theme === 'dark'"
                      class="flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground"
                    >
                      <Check class="size-3" />
                    </span>
                  </div>
                  <p class="mt-2 text-xs leading-relaxed text-muted-foreground">
                    保留原有深色视觉样式。深灰背景与更亮的青色强调色，适合夜间使用。
                  </p>
                  <div class="mt-4 grid grid-cols-4 gap-1.5" aria-hidden="true">
                    <span class="h-9 rounded-md border border-white/10 bg-[oklch(0.155_0.008_260)]" />
                    <span class="h-9 rounded-md border border-white/10 bg-[oklch(0.185_0.009_260)]" />
                    <span class="h-9 rounded-md border border-white/10 bg-[oklch(0.245_0.01_260)]" />
                    <span class="h-9 rounded-md border border-white/10 bg-[oklch(0.82_0.125_195)]" />
                  </div>
                </button>
              </section>

              <section class="rounded-2xl border border-border/80 bg-card/40 p-4 sm:p-5">
                <div class="flex items-start gap-3">
                  <span
                    class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted/70 text-muted-foreground"
                  >
                    <Palette class="size-4" />
                  </span>
                  <div class="space-y-1">
                    <h2 class="text-sm font-semibold">主题偏好</h2>
                    <p class="text-xs leading-relaxed text-muted-foreground">
                      当前选择会保存到当前浏览器的本地存储（<code class="rounded bg-muted px-1 py-0.5 text-[11px]">moonshine.theme</code>），并在编辑器与设置页之间同步。也可以使用页面右上角的图标快速切换。
                    </p>
                  </div>
                </div>
                <div class="mt-4 flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-background/50 px-3.5 py-3">
                  <div>
                    <p class="text-xs font-medium">当前主题</p>
                    <p class="mt-0.5 text-[11px] text-muted-foreground">
                      {{ theme === 'dark' ? '黑夜模式' : '浅色模式' }}
                    </p>
                  </div>
                  <Button variant="outline" size="sm" @click="toggleTheme">
                    <Sun v-if="theme === 'dark'" class="size-3.5" />
                    <Moon v-else class="size-3.5" />
                    切换到{{ theme === 'dark' ? '浅色' : '黑夜' }}模式
                  </Button>
                </div>
              </section>
            </div>

            <div v-else class="space-y-6">
              <section class="rounded-2xl border border-border bg-card/60 p-4 shadow-sm sm:p-5">
                <div class="flex items-start gap-3.5">
                  <span
                    class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"
                  >
                    <LockKeyhole class="size-5" />
                  </span>
                  <div class="space-y-1">
                    <h2 class="text-sm font-semibold">图片不上传，推理在浏览器内完成</h2>
                    <p class="text-xs leading-relaxed text-muted-foreground">
                      Moonshine 使用 onnxruntime-web 在 Web Worker 中运行 LaMa 模型，图片解码、蒙版处理、推理与导出全部在本机完成。
                    </p>
                  </div>
                </div>
                <ul class="mt-5 grid gap-3 sm:grid-cols-2">
                  <li class="rounded-xl border border-border/80 bg-background/50 p-3.5">
                    <div class="flex items-center gap-2 text-xs font-medium">
                      <ShieldCheck class="size-4 text-primary" />
                      本地处理
                    </div>
                    <p class="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                      图片与蒙版不会发送到任何服务器；只有模型文件本身在首次使用时需要下载或从本地选择。
                    </p>
                  </li>
                  <li class="rounded-xl border border-border/80 bg-background/50 p-3.5">
                    <div class="flex items-center gap-2 text-xs font-medium">
                      <Cpu class="size-4 text-primary" />
                      WASM 推理
                    </div>
                    <p class="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                      模型以 512 × 512 的局部区域推理，适合擦除水印、文字与杂物；推理速度取决于设备性能与线程数。
                    </p>
                  </li>
                  <li class="rounded-xl border border-border/80 bg-background/50 p-3.5">
                    <div class="flex items-center gap-2 text-xs font-medium">
                      <RefreshCw class="size-4 text-primary" />
                      按来源加载
                    </div>
                    <p class="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                      默认优先使用浏览器缓存和站点本地模型，再回退到 Hugging Face 与 HF Mirror；也可以指定自定义地址。
                    </p>
                  </li>
                  <li class="rounded-xl border border-border/80 bg-background/50 p-3.5">
                    <div class="flex items-center gap-2 text-xs font-medium">
                      <Info class="size-4 text-primary" />
                      结果说明
                    </div>
                    <p class="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                      修复区域由模型根据上下文推断补全，并非恢复原始像素，复杂纹理或大面积遮挡可能需要多次修复。
                    </p>
                  </li>
                </ul>
              </section>

              <section class="rounded-2xl border border-border/80 bg-card/40 p-4 sm:p-5">
                <h2 class="text-sm font-semibold">模型规格</h2>
                <dl class="mt-3 grid gap-3 text-xs sm:grid-cols-2">
                  <div class="flex items-center justify-between gap-3 rounded-lg bg-background/60 px-3 py-2">
                    <dt class="text-muted-foreground">模型</dt>
                    <dd>LaMa · Large Mask Inpainting</dd>
                  </div>
                  <div class="flex items-center justify-between gap-3 rounded-lg bg-background/60 px-3 py-2">
                    <dt class="text-muted-foreground">量化</dt>
                    <dd>INT8 · ONNX</dd>
                  </div>
                  <div class="flex items-center justify-between gap-3 rounded-lg bg-background/60 px-3 py-2">
                    <dt class="text-muted-foreground">输入尺寸</dt>
                    <dd class="tabular">[1, 4, 512, 512]</dd>
                  </div>
                  <div class="flex items-center justify-between gap-3 rounded-lg bg-background/60 px-3 py-2">
                    <dt class="text-muted-foreground">输出尺寸</dt>
                    <dd class="tabular">[1, 3, 512, 512]</dd>
                  </div>
                  <div class="flex items-center justify-between gap-3 rounded-lg bg-background/60 px-3 py-2">
                    <dt class="text-muted-foreground">模型体积</dt>
                    <dd class="tabular">{{ formatBytes(MODEL_EXPECTED_BYTES) }}</dd>
                  </div>
                  <div class="flex items-center justify-between gap-3 rounded-lg bg-background/60 px-3 py-2">
                    <dt class="text-muted-foreground">运行环境</dt>
                    <dd>浏览器 WebAssembly</dd>
                  </div>
                </dl>
              </section>
            </div>
          </div>
        </main>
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
          <CircleExclamationPoint
            v-if="toast.kind === 'error'"
            class="size-3.5 shrink-0 text-destructive"
          />
          <Check v-else-if="toast.kind === 'success'" class="size-3.5 shrink-0 text-success" />
          <Info v-else class="size-3.5 shrink-0 text-primary" />
          <span class="max-w-[min(80vw,28rem)] truncate">{{ toast.message }}</span>
        </div>
      </Transition>
    </div>
  </div>
</template>
