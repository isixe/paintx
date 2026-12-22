<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import {
  ArrowLeft,
  Check,
  CircleExclamationPoint,
  Cpu,
  Database,
  Download,
  HardDrive,
  Info,
  LoaderCircle,
  Moon,
  Palette,
  RefreshCw,
  Settings2,
  Sparkles,
  Star,
  Sun,
  Trash,
} from '@lucide/vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import ErrorLogPanel from '@/components/ui/ErrorLogPanel.vue';
import { buttonVariants } from '@/components/ui/button-variants';
import {
  MODELS,
  getModelById,
  type ModelDescriptor,
} from '@/lib/config';
import { cn } from '@/lib/cn';
import { errorMessage, formatErrorLog } from '@/lib/error-log';
import { formatBytes } from '@/lib/image';
import {
  clearCachedModel,
  initialModelId,
  inspectCachedModel,
  loadModelBuffer,
  persistFavoriteModelIds,
  persistSelectedModelId,
  readFavoriteModelIds,
} from '@/lib/model';
import { applyTheme, initTheme, theme, toggleTheme } from '@/lib/theme';

type SectionId = 'model' | 'cache' | 'appearance' | 'about';

const sections = [
  {
    id: 'model',
    label: '模型与推理',
    description: '来源、文件与运行状态',
    heading: '模型与推理',
    intro: '管理浏览器内的 LaMa ONNX 模型来源与 WASM 运行状态。',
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
    intro: 'PaintX 是一个完全在浏览器本地运行的图片水印擦除与蒙版修复工具。',
    icon: Info,
  },
] as const;

const activeSection = ref<SectionId>('model');
const activeMeta = computed(
  () => sections.find((section) => section.id === activeSection.value) ?? sections[0],
);

type DownloadState = 'idle' | 'downloading' | 'done' | 'error';

interface ModelTask {
  status: DownloadState;
  loaded: number;
  total: number;
  error: string | null;
  source: string | null;
  cached: boolean;
  bytes: number;
}

function createTask(model: ModelDescriptor): ModelTask {
  return {
    status: 'idle',
    loaded: 0,
    total: model.expectedBytes,
    error: null,
    source: null,
    cached: false,
    bytes: 0,
  };
}

const modelTasks = reactive<Record<string, ModelTask>>(
  Object.fromEntries(MODELS.map((model) => [model.id, createTask(model)])),
);
const selectedModelId = ref(initialModelId());
const selectedModel = computed(() => getModelById(selectedModelId.value));
const selectedTask = computed(() => modelTasks[selectedModel.value.id]);
const activeModelId = ref(selectedModelId.value);
const activeModel = computed(() => getModelById(activeModelId.value));
const activeTask = computed(() => modelTasks[activeModel.value.id]);

const favoriteIds = ref<string[]>(readFavoriteModelIds());
const favoriteSet = computed(() => new Set(favoriteIds.value));
const sortedModels = computed(() => {
  const favorites = favoriteSet.value;
  return [...MODELS].sort(
    (a, b) => Number(favorites.has(b.id)) - Number(favorites.has(a.id)),
  );
});

const checkedIds = ref<string[]>([]);
const checkedSet = computed(() => new Set(checkedIds.value));
const checkedModels = computed(() =>
  sortedModels.value.filter((model) => checkedSet.value.has(model.id)),
);
const allChecked = computed(
  () => MODELS.length > 0 && MODELS.every((model) => checkedSet.value.has(model.id)),
);
const someChecked = computed(() => checkedIds.value.length > 0 && !allChecked.value);
const batchDownloadTargets = computed(() =>
  checkedModels.value.filter(
    (model) =>
      !modelTasks[model.id].cached && modelTasks[model.id].status !== 'downloading',
  ),
);
const batchDeleteTargets = computed(() =>
  checkedModels.value.filter(
    (model) => modelTasks[model.id].cached && modelTasks[model.id].status !== 'downloading',
  ),
);
const batchDeleteBlocked = computed(() =>
  checkedModels.value.some((model) => modelTasks[model.id].status === 'downloading'),
);
const batchDownloading = computed(() =>
  checkedModels.value.some((model) => modelTasks[model.id].status === 'downloading'),
);
const allCheckedFavorite = computed(
  () =>
    checkedModels.value.length > 0 &&
    checkedModels.value.every((model) => favoriteSet.value.has(model.id)),
);

const cachedModels = computed(() =>
  MODELS.filter((model) => modelTasks[model.id].cached),
);
const totalCachedBytes = computed(() =>
  cachedModels.value.reduce((sum, model) => sum + modelTasks[model.id].bytes, 0),
);
const cacheBytes = computed(() => formatBytes(totalCachedBytes.value));
const anyDownloading = computed(() =>
  MODELS.some((model) => modelTasks[model.id].status === 'downloading'),
);

function sourceHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

const toast = ref<{ message: string; kind: 'info' | 'success' | 'error' } | null>(null);
const errorLog = ref<string | null>(null);
let toastTimer = 0;

const downloadControllers = new Map<string, AbortController>();

function showToast(message: string, kind: 'info' | 'success' | 'error' = 'info') {
  toast.value = { message, kind };
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast.value = null;
  }, 4200);
}

async function refreshCacheInfo() {
  await Promise.all(
    MODELS.map(async (model) => {
      const task = modelTasks[model.id];
      if (task.status === 'downloading') return;
      try {
        const info = await inspectCachedModel(model);
        if (task.status === 'downloading') return;
        if (info) {
          task.cached = true;
          task.bytes = info.bytes;
          task.loaded = info.bytes;
          task.total = info.bytes;
          task.error = null;
          task.status = 'done';
        } else {
          task.cached = false;
          task.bytes = 0;
          task.loaded = 0;
          task.total = model.expectedBytes;
          if (task.status === 'done') task.status = 'idle';
        }
      } catch (error) {
        console.warn('无法读取模型缓存信息', error);
      }
    }),
  );
}

function progressPercent(task: ModelTask): number {
  if (!task.total) return 0;
  return Math.min(100, Math.round((task.loaded / task.total) * 100));
}

function taskBadge(model: ModelDescriptor) {
  const task = modelTasks[model.id];
  if (task.status === 'downloading') {
    return { text: `下载中 ${progressPercent(task)}%`, variant: 'warning' as const };
  }
  if (task.status === 'error') {
    return { text: '下载失败', variant: 'destructive' as const };
  }
  if (task.cached) {
    return { text: '已下载', variant: 'success' as const };
  }
  return { text: '未下载', variant: 'outline' as const };
}

function isFavorite(id: string): boolean {
  return favoriteSet.value.has(id);
}

function toggleFavorite(model: ModelDescriptor) {
  const currentlyFavorite = isFavorite(model.id);
  const next = currentlyFavorite
    ? favoriteIds.value.filter((id) => id !== model.id)
    : [...favoriteIds.value, model.id];
  favoriteIds.value = next;
  persistFavoriteModelIds(next);
  showToast(
    currentlyFavorite ? `已取消收藏 ${model.label}` : `已收藏 ${model.label}`,
    'info',
  );
}

function selectActiveModel(model: ModelDescriptor) {
  activeModelId.value = model.id;
}

function isChecked(id: string): boolean {
  return checkedSet.value.has(id);
}

function toggleChecked(id: string) {
  checkedIds.value = checkedSet.value.has(id)
    ? checkedIds.value.filter((item) => item !== id)
    : [...checkedIds.value, id];
}

function toggleSelectAll() {
  checkedIds.value = allChecked.value ? [] : MODELS.map((model) => model.id);
}

function handleBatchFavorite() {
  const targets = checkedModels.value;
  if (!targets.length) {
    showToast('请先勾选要处理的模型', 'info');
    return;
  }

  const targetIds = targets.map((model) => model.id);
  const shouldFavorite = !allCheckedFavorite.value;
  const next = shouldFavorite
    ? [...new Set([...favoriteIds.value, ...targetIds])]
    : favoriteIds.value.filter((id) => !targetIds.includes(id));
  favoriteIds.value = next;
  persistFavoriteModelIds(next);
  showToast(
    shouldFavorite
      ? `已收藏 ${targets.length} 个模型`
      : `已取消收藏 ${targets.length} 个模型`,
    'info',
  );
}

function handleSetCurrentModel(model: ModelDescriptor) {
  if (model.id === selectedModelId.value) return;
  selectedModelId.value = model.id;
  persistSelectedModelId(model.id);
  showToast(`当前模型已切换为 ${model.label}`, 'success');
}

async function handleDownloadModel(
  model: ModelDescriptor,
  options: { force?: boolean; notify?: boolean } = {},
) {
  const { force = false, notify = true } = options;
  const task = modelTasks[model.id];
  if (task.status === 'downloading') return;

  if (task.cached && !force) {
    if (notify) showToast(`${model.label} 已缓存，无需重复下载`, 'info');
    return;
  }

  const controller = new AbortController();
  downloadControllers.set(model.id, controller);

  task.status = 'downloading';
  task.loaded = 0;
  task.total = model.expectedBytes;
  task.error = null;
  task.source = null;
  errorLog.value = null;

  if (force) {
    try {
      await clearCachedModel(model);
    } catch (error) {
      console.warn('无法清除旧模型缓存', error);
    }
    if (downloadControllers.get(model.id) !== controller) return;
    task.cached = false;
    task.bytes = 0;
  }

  try {
    const result = await loadModelBuffer({
      model,
      signal: controller.signal,
      onProgress: (loaded, total) => {
        if (downloadControllers.get(model.id) !== controller) return;
        task.loaded = loaded;
        task.total = total || model.expectedBytes;
      },
    });
    if (downloadControllers.get(model.id) !== controller) return;

    if (result.cached) {
      task.loaded = result.buffer.byteLength;
      task.total = result.buffer.byteLength;
      task.bytes = result.buffer.byteLength;
      task.source = result.source;
      task.cached = true;
      task.status = 'done';
      task.error = null;
      if (notify) {
        showToast(`已下载 ${model.label} · ${formatBytes(result.buffer.byteLength)}`, 'success');
      }
    } else {
      task.status = 'error';
      task.cached = false;
      task.bytes = 0;
      task.loaded = 0;
      task.total = model.expectedBytes;
      task.error = '浏览器缓存写入失败，模型未保存到本地';
      if (notify) showToast(`${model.label} 缓存写入失败`, 'error');
    }
  } catch (error) {
    if (downloadControllers.get(model.id) !== controller) return;
    if (controller.signal.aborted) {
      task.status = task.cached ? 'done' : 'idle';
      task.loaded = task.cached ? task.bytes : 0;
      task.total = task.cached ? task.bytes : model.expectedBytes;
      return;
    }
    task.status = 'error';
    task.error = errorMessage(error);
    errorLog.value = formatErrorLog(error, `下载模型失败：${model.label}`);
    if (notify) showToast(`模型下载失败：${task.error}`, 'error');
  } finally {
    if (downloadControllers.get(model.id) === controller) {
      downloadControllers.delete(model.id);
    }
  }
}

async function handleDeleteModel(model: ModelDescriptor) {
  const task = modelTasks[model.id];
  if (task.status === 'downloading') return;
  try {
    await clearCachedModel(model);
    Object.assign(task, {
      status: 'idle',
      loaded: 0,
      total: model.expectedBytes,
      error: null,
      source: null,
      cached: false,
      bytes: 0,
    });
    showToast(`已删除 ${model.label} 的本地模型`, 'info');
  } catch (error) {
    errorLog.value = formatErrorLog(error, `删除模型缓存失败：${model.label}`);
    showToast(`删除失败：${errorMessage(error)}`, 'error');
  }
}

async function handleBatchDownload() {
  const targets = batchDownloadTargets.value;
  if (!targets.length) {
    showToast('所选模型都已缓存或正在下载', 'info');
    return;
  }

  await Promise.all(
    targets.map((model) => handleDownloadModel(model, { force: false, notify: false })),
  );
  const downloaded = targets.filter((model) => modelTasks[model.id].cached).length;
  const failed = targets.length - downloaded;

  if (failed > 0) {
    showToast(`批量下载完成：成功 ${downloaded} 个，失败 ${failed} 个`, 'error');
  } else {
    showToast(`已下载 ${downloaded} 个模型`, 'success');
  }
}

async function handleBatchDelete() {
  const targets = batchDeleteTargets.value;
  if (!targets.length) {
    showToast('请先勾选已缓存的模型', 'info');
    return;
  }

  const results = await Promise.allSettled(targets.map((model) => clearCachedModel(model)));
  let deleted = 0;
  let failed = 0;

  results.forEach((result, index) => {
    const model = targets[index];
    if (result.status === 'rejected') {
      failed += 1;
      errorLog.value = formatErrorLog(result.reason, `批量删除模型缓存失败：${model.label}`);
      return;
    }
    Object.assign(modelTasks[model.id], createTask(model));
    deleted += 1;
  });

  if (failed > 0) {
    showToast(`批量删除完成：成功 ${deleted} 个，失败 ${failed} 个`, 'error');
  } else {
    showToast(`已删除 ${deleted} 个本地模型`, 'info');
  }
}

async function handleReloadModel() {
  await handleDownloadModel(selectedModel.value, { force: true });
}

async function handleClearCache() {
  if (anyDownloading.value) return;
  const targets = MODELS.filter((model) => modelTasks[model.id].cached);
  if (!targets.length) return;

  const results = await Promise.allSettled(targets.map((model) => clearCachedModel(model)));
  let failed = 0;
  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      failed += 1;
      errorLog.value = formatErrorLog(result.reason, `清除模型缓存失败：${targets[index].label}`);
      return;
    }
    const model = targets[index];
    Object.assign(modelTasks[model.id], {
      status: 'idle',
      loaded: 0,
      total: model.expectedBytes,
      error: null,
      source: null,
      cached: false,
      bytes: 0,
    });
  });

  if (failed > 0) {
    showToast(`有 ${failed} 个模型缓存清除失败`, 'error');
  } else {
    showToast('已清除浏览器中的模型缓存', 'info');
  }
}

onMounted(async () => {
  initTheme();
  await refreshCacheInfo();
  if (!selectedTask.value.cached) {
    void handleDownloadModel(selectedModel.value, { notify: false });
  }
});

onBeforeUnmount(() => {
  window.clearTimeout(toastTimer);
  for (const controller of downloadControllers.values()) controller.abort();
  downloadControllers.clear();
});
</script>

<template>
  <div class="flex h-dvh flex-col overflow-hidden bg-background text-foreground">
    <header
      class="relative z-20 flex h-14 shrink-0 items-center justify-between gap-3 bg-background/80 px-3 backdrop-blur-xl sm:px-4"
    >
      <div class="flex min-w-0 items-center gap-2.5">
        <a
          href="/"
          class="flex min-w-0 items-center gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
          aria-label="返回 PaintX 编辑器"
        >
          <div
            class="flex size-8 shrink-0 items-center justify-center rounded-lg border border-primary/30 bg-primary/15 text-primary"
          >
            <Sparkles class="size-4" />
          </div>
          <div class="min-w-0 leading-tight">
            <div class="flex items-center gap-1.5">
              <span class="truncate text-sm font-semibold tracking-tight">PaintX</span>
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
            <div class="hidden min-w-0 lg:block">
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
                <component
                  :is="section.icon"
                  class="size-4 shrink-0"
                  :class="activeSection === section.id ? 'text-primary' : 'text-muted-foreground group-hover:text-foreground'"
                />
                <span class="text-sm font-medium whitespace-nowrap lg:hidden">{{ section.label }}</span>
                <span class="hidden min-w-0 flex-col lg:flex">
                  <span class="font-medium">{{ section.label }}</span>
                  <span class="truncate text-[11px] text-muted-foreground">{{ section.description }}</span>
                </span>
              </button>
            </nav>
          </div>
        </aside>

        <main class="min-h-0 min-w-0 flex-1 overflow-y-auto">
          <div
            class="mx-auto w-full p-4 sm:p-6 lg:p-8"
            :class="activeSection === 'model' ? 'max-w-5xl' : 'max-w-3xl'"
          >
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
              <section class="rounded-2xl border border-border bg-card/60 p-4 shadow-sm sm:p-5">
                <div class="flex flex-wrap items-start justify-between gap-3">
                  <div class="min-w-0">
                    <h2 class="text-sm font-semibold">模型下载列表</h2>
                    <p class="mt-1 text-xs leading-relaxed text-muted-foreground">
                      加载顺序：浏览器缓存 → 站点本地模型 → 远程源。勾选左侧卡片可批量下载、删除或收藏，点击卡片在右侧查看来源与下载进度；收藏与缓存都保存在当前浏览器中。
                    </p>
                  </div>
                  <div class="flex shrink-0 flex-wrap items-center gap-2">
                    <Badge v-if="favoriteIds.length" variant="warning">
                      已收藏 {{ favoriteIds.length }}
                    </Badge>
                    <Badge variant="outline">按顺序自动探测</Badge>
                  </div>
                </div>
                <div class="mt-4 grid gap-4 lg:grid-cols-[18rem_minmax(0,1fr)] lg:items-start">
                  <div class="min-w-0 space-y-3">
                    <div class="rounded-xl border border-border/70 bg-background/60 p-2.5">
                      <div class="flex items-center justify-between gap-2 px-0.5">
                        <label class="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                          <input
                            type="checkbox"
                            class="size-3.5 cursor-pointer accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                            :checked="allChecked"
                            :indeterminate.prop="someChecked"
                            aria-label="全选模型"
                            @change="toggleSelectAll"
                          />
                          全选
                        </label>
                        <span class="text-[11px] tabular text-muted-foreground">
                          {{
                            checkedIds.length
                              ? `已选 ${checkedIds.length} / ${MODELS.length}`
                              : `共 ${MODELS.length} 个`
                          }}
                        </span>
                      </div>
                      <div class="mt-2 flex flex-wrap gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          :disabled="!batchDownloadTargets.length"
                          @click="handleBatchDownload"
                        >
                          <LoaderCircle v-if="batchDownloading" class="size-3.5 animate-spin" />
                          <Download v-else class="size-3.5" />
                          批量下载
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          class="text-destructive hover:bg-destructive/10 hover:text-destructive"
                          :disabled="!batchDeleteTargets.length || batchDeleteBlocked"
                          @click="handleBatchDelete"
                        >
                          <Trash class="size-3.5" />
                          批量删除
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          :disabled="!checkedModels.length"
                          @click="handleBatchFavorite"
                        >
                          <Star
                            class="size-3.5"
                            :class="allCheckedFavorite ? 'text-warning' : undefined"
                            :fill="allCheckedFavorite ? 'currentColor' : 'none'"
                          />
                          {{ allCheckedFavorite ? '取消收藏' : '批量收藏' }}
                        </Button>
                      </div>
                    </div>

                    <ul class="space-y-2.5">
                      <li
                        v-for="model in sortedModels"
                        :key="model.id"
                        class="rounded-xl border p-3 transition"
                        :class="
                          model.id === activeModelId
                            ? 'border-primary/40 bg-primary/[0.04] ring-1 ring-primary/20'
                            : 'border-border/70 bg-background/60 hover:border-border'
                        "
                      >
                        <div class="flex items-start gap-2.5">
                          <input
                            type="checkbox"
                            class="mt-0.5 size-3.5 shrink-0 cursor-pointer accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                            :checked="isChecked(model.id)"
                            :aria-label="`选择 ${model.label}`"
                            @change="toggleChecked(model.id)"
                          />
                          <button
                            type="button"
                            class="min-w-0 flex-1 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                            :aria-pressed="model.id === activeModelId"
                            @click="selectActiveModel(model)"
                          >
                            <span class="flex flex-wrap items-center gap-1.5">
                              <span class="text-xs font-medium text-foreground">{{ model.label }}</span>
                              <Badge v-if="model.id === selectedModelId" variant="success">当前选中</Badge>
                              <Badge :variant="taskBadge(model).variant">{{ taskBadge(model).text }}</Badge>
                            </span>
                            <span class="mt-1 block text-[11px] leading-relaxed text-muted-foreground">
                              {{ model.description }}
                            </span>
                          </button>
                          <button
                            type="button"
                            class="inline-flex size-7 shrink-0 items-center justify-center rounded-md transition focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
                            :class="
                              isFavorite(model.id)
                                ? 'text-warning'
                                : 'text-muted-foreground hover:text-foreground'
                            "
                            :aria-pressed="isFavorite(model.id)"
                            :aria-label="isFavorite(model.id) ? `取消收藏 ${model.label}` : `收藏 ${model.label}`"
                            :title="isFavorite(model.id) ? '取消收藏' : '收藏'"
                            @click="toggleFavorite(model)"
                          >
                            <Star
                              class="size-3.5"
                              :fill="isFavorite(model.id) ? 'currentColor' : 'none'"
                            />
                          </button>
                        </div>

                        <div
                          v-if="modelTasks[model.id].status === 'downloading'"
                          class="mt-2.5 space-y-1"
                          role="progressbar"
                          :aria-label="`${model.label} 下载进度`"
                          aria-valuemin="0"
                          aria-valuemax="100"
                          :aria-valuenow="progressPercent(modelTasks[model.id])"
                        >
                          <div class="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                            <span class="tabular">
                              {{ formatBytes(modelTasks[model.id].loaded) }} /
                              {{ formatBytes(modelTasks[model.id].total) }}
                            </span>
                            <span class="font-medium tabular text-foreground">
                              {{ progressPercent(modelTasks[model.id]) }}%
                            </span>
                          </div>
                          <div class="h-1.5 overflow-hidden rounded-full bg-muted">
                            <div
                              class="h-full rounded-full bg-primary transition-[width] duration-300 ease-out"
                              :style="{
                                width: `${Math.max(2, progressPercent(modelTasks[model.id]))}%`,
                              }"
                            />
                          </div>
                        </div>
                        <p
                          v-else-if="modelTasks[model.id].cached"
                          class="mt-2 text-[11px] text-muted-foreground"
                        >
                          本地已缓存 · {{ formatBytes(modelTasks[model.id].bytes) }}
                        </p>
                      </li>
                    </ul>
                  </div>

                  <div class="min-w-0 rounded-xl border border-border/70 bg-background/60 p-4 sm:p-5">
                    <div class="flex items-start justify-between gap-3">
                      <div class="min-w-0">
                        <div class="flex flex-wrap items-center gap-2">
                          <h3 class="text-sm font-semibold">{{ activeModel.label }}</h3>
                          <Badge v-if="activeModel.id === selectedModelId" variant="success">当前选中</Badge>
                          <Badge :variant="taskBadge(activeModel).variant">{{ taskBadge(activeModel).text }}</Badge>
                        </div>
                        <p class="mt-1 text-xs leading-relaxed text-muted-foreground">
                          {{ activeModel.description }}
                        </p>
                      </div>
                      <button
                        type="button"
                        class="inline-flex size-7 shrink-0 items-center justify-center rounded-md transition focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
                        :class="
                          isFavorite(activeModel.id)
                            ? 'text-warning'
                            : 'text-muted-foreground hover:text-foreground'
                        "
                        :aria-pressed="isFavorite(activeModel.id)"
                        :aria-label="isFavorite(activeModel.id) ? `取消收藏 ${activeModel.label}` : `收藏 ${activeModel.label}`"
                        :title="isFavorite(activeModel.id) ? '取消收藏' : '收藏'"
                        @click="toggleFavorite(activeModel)"
                      >
                        <Star
                          class="size-3.5"
                          :fill="isFavorite(activeModel.id) ? 'currentColor' : 'none'"
                        />
                      </button>
                    </div>

                    <dl class="mt-4 space-y-2 text-[11px]">
                      <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <dt class="text-muted-foreground">文件</dt>
                        <dd>
                          <code class="rounded bg-muted px-1 py-0.5 text-[11px]">{{ activeModel.file }}</code>
                        </dd>
                      </div>
                      <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <dt class="text-muted-foreground">预期大小</dt>
                        <dd class="tabular">{{ formatBytes(activeModel.expectedBytes) }}</dd>
                      </div>
                      <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <dt class="text-muted-foreground">下载源</dt>
                        <dd class="flex flex-wrap gap-1.5">
                          <a
                            v-for="source in activeModel.sources"
                            :key="source.url"
                            :href="source.url"
                            target="_blank"
                            rel="noreferrer"
                            class="inline-flex items-center rounded-md border border-border/70 bg-card px-2 py-0.5 text-[11px] text-muted-foreground transition hover:border-foreground/30 hover:text-foreground"
                          >
                            {{ sourceHost(source.url) }}
                          </a>
                        </dd>
                      </div>
                    </dl>

                    <div
                      v-if="activeTask.status === 'downloading'"
                      class="mt-4 space-y-1.5"
                      role="progressbar"
                      :aria-label="`${activeModel.label} 下载进度`"
                      aria-valuemin="0"
                      aria-valuemax="100"
                      :aria-valuenow="progressPercent(activeTask)"
                    >
                      <div class="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span class="tabular">
                          {{ formatBytes(activeTask.loaded) }} / {{ formatBytes(activeTask.total) }}
                        </span>
                        <span class="font-medium tabular text-foreground">
                          {{ progressPercent(activeTask) }}%
                        </span>
                      </div>
                      <div class="h-2 overflow-hidden rounded-full bg-muted">
                        <div
                          class="h-full rounded-full bg-primary transition-[width] duration-300 ease-out"
                          :style="{ width: `${Math.max(2, progressPercent(activeTask))}%` }"
                        />
                      </div>
                      <p class="text-[11px] text-muted-foreground">正在下载模型文件，完成后会写入浏览器缓存。</p>
                    </div>

                    <p
                      v-else-if="activeTask.status === 'error' && activeTask.error"
                      class="mt-4 flex items-start gap-1.5 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs leading-relaxed text-destructive"
                    >
                      <CircleExclamationPoint class="mt-0.5 size-3.5 shrink-0" />
                      <span class="break-words">{{ activeTask.error }}</span>
                    </p>

                    <div
                      v-else-if="activeTask.cached"
                      class="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-success/25 bg-success/[0.07] px-3 py-2.5 text-xs"
                    >
                      <span class="font-medium text-success">
                        本地已缓存 · {{ formatBytes(activeTask.bytes) }}
                      </span>
                      <span v-if="activeTask.source" class="text-[11px] text-muted-foreground">
                        来源：{{ activeTask.source }}
                      </span>
                    </div>

                    <p
                      v-else
                      class="mt-4 rounded-lg bg-muted/40 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground"
                    >
                      尚未下载到本地，下载后可在后续打开编辑器时直接复用。
                    </p>

                    <div class="mt-4 flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        :variant="activeTask.status === 'error' ? 'default' : 'outline'"
                        :disabled="activeTask.status === 'downloading' || activeTask.cached"
                        @click="handleDownloadModel(activeModel)"
                      >
                        <LoaderCircle
                          v-if="activeTask.status === 'downloading'"
                          class="size-3.5 animate-spin"
                        />
                        <Check v-else-if="activeTask.cached" class="size-3.5" />
                        <Download v-else class="size-3.5" />
                        {{
                          activeTask.status === 'downloading'
                            ? '下载中…'
                            : activeTask.status === 'error'
                              ? '重试下载'
                              : activeTask.cached
                                ? '已下载'
                                : '下载'
                        }}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        class="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        :disabled="activeTask.status === 'downloading' || !activeTask.cached"
                        @click="handleDeleteModel(activeModel)"
                      >
                        <Trash class="size-3.5" />
                        删除
                      </Button>
                      <Button
                        v-if="activeModel.id !== selectedModelId"
                        variant="outline"
                        size="sm"
                        @click="handleSetCurrentModel(activeModel)"
                      >
                        <Check class="size-3.5" />
                        设为当前模型
                      </Button>
                    </div>
                  </div>
                </div>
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
                        <Badge :variant="cachedModels.length ? 'success' : 'outline'">
                          {{ cachedModels.length ? `已缓存 ${cachedModels.length} 个` : '未缓存' }}
                        </Badge>
                      </div>
                      <p class="text-xs leading-relaxed text-muted-foreground">
                        缓存保存在当前浏览器的 Cache Storage 中；刷新页面或下次打开编辑器时可直接复用，无需重复下载。
                      </p>
                    </div>
                  </div>
                  <span class="shrink-0 rounded-full border border-border px-2 py-0.5 text-[11px] tabular text-muted-foreground">
                    {{ cachedModels.length ? cacheBytes : '0 B' }}
                  </span>
                </div>

                <div class="mt-5 flex flex-wrap gap-2">
                  <Button
                    variant="destructive"
                    size="sm"
                    :disabled="anyDownloading || !cachedModels.length"
                    @click="handleClearCache"
                  >
                    <Trash class="size-3.5" />
                    清除模型缓存
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    :disabled="selectedTask.status === 'downloading'"
                    @click="handleReloadModel"
                  >
                    <RefreshCw
                      :class="cn('size-3.5', selectedTask.status === 'downloading' && 'animate-spin')"
                    />
                    按当前来源重新加载
                  </Button>
                </div>

                <p class="mt-3 rounded-lg bg-muted/40 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                  {{
                    cachedModels.length
                      ? `已缓存 ${cachedModels.length} 个模型，共 ${cacheBytes}。清除后不会立刻卸载编辑器内存中的模型，下次打开或刷新时会重新获取。`
                      : '当前没有可清除的浏览器缓存。可在上方模型下载列表点击“下载”缓存模型。'
                  }}
                </p>
              </section>

              <section class="rounded-2xl border border-border/80 bg-card/40 p-4 sm:p-5">
                <h2 class="text-sm font-semibold">什么时候会占用空间</h2>
                <ul class="mt-3 space-y-2.5">
                  <li class="flex items-start gap-2.5 text-xs leading-relaxed text-muted-foreground">
                    <Check class="mt-0.5 size-3.5 shrink-0 text-primary" />
                    <span>每个已下载的模型都会分别写入浏览器缓存，可在上方列表按模型删除。</span>
                  </li>
                  <li class="flex items-start gap-2.5 text-xs leading-relaxed text-muted-foreground">
                    <Check class="mt-0.5 size-3.5 shrink-0 text-primary" />
                    <span>从本地上传的 .onnx 文件同样会尝试缓存，以便返回编辑器后继续使用。</span>
                  </li>
                  <li class="flex items-start gap-2.5 text-xs leading-relaxed text-muted-foreground">
                    <Check class="mt-0.5 size-3.5 shrink-0 text-primary" />
                    <span>如果浏览器存储空间不足，缓存写入会静默跳过，不影响本次推理。</span>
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
                      当前选择会保存到当前浏览器的本地存储（<code class="rounded bg-muted px-1 py-0.5 text-[11px]">paintx.theme</code>），并在编辑器与设置页之间同步。也可以使用页面右上角的图标快速切换。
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

            <div v-else class="space-y-6"></div>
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
