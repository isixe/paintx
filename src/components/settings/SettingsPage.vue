<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  CircleCheck,
  CircleExclamationPoint,
  Pin,
  Cpu,
  Database,
  Download,
  ExternalLink,
  HardDrive,
  Info,
  LoaderCircle,
  MonitorDown,
  Moon,
  Package,
  Palette,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Sun,
  Trash,
  UserRound,
  Zap,
} from '@lucide/vue';
import AppHeader from '@/components/AppHeader.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import ErrorLogPanel from '@/components/ui/ErrorLogPanel.vue';
import GithubIcon from '@/components/ui/GithubIcon.vue';
import Slider from '@/components/ui/Slider.vue';
import Switch from '@/components/ui/Switch.vue';
import { gpuAcceleration, initGpuAcceleration, setGpuAcceleration } from '@/lib/acceleration';
import {
  batchConcurrency,
  cpuCoreCount,
  initBatchConcurrency,
  maxBatchConcurrency,
  setBatchConcurrency,
} from '@/lib/concurrency';
import { MODELS, MODEL_GROUPS, getModelById, type ModelDescriptor } from '@/lib/config';
import { cn } from '@/lib/cn';
import { errorMessage, formatErrorLog } from '@/lib/error-log';
import { formatBytes } from '@/lib/image';
import { initLocale, t } from '@/lib/i18n';
import {
  clearCachedModel,
  initialModelId,
  inspectCachedModel,
  loadModelBuffer,
  persistDefaultModelId,
  persistSelectedModelId,
  readDefaultModelId,
} from '@/lib/model';
import { applyTheme, initTheme, theme, toggleTheme } from '@/lib/theme';
import {
  checkForUpdate,
  checkUpdatesOnStartup,
  initCheckUpdatesOnStartup,
  isDesktopApp,
  setCheckUpdatesOnStartup,
} from '@/lib/update-check';
import { appVersion } from '@/lib/version';
import { navigate } from 'astro:transitions/client';

type SectionId = 'general' | 'model' | 'performance' | 'cache' | 'appearance' | 'about';

const isDesktop = isDesktopApp();

const sections = computed(() => {
  const allSections = [
    {
      id: 'general' as const,
      label: t('sectionGeneral'),
      description: t('sectionGeneralDescription'),
      heading: t('sectionGeneral'),
      intro: t('sectionGeneralIntro'),
      icon: Settings2,
    },
    {
      id: 'model' as const,
      label: t('sectionModel'),
      description: t('sectionModelDescription'),
      heading: t('sectionModel'),
      intro: t('sectionModelIntro'),
      icon: Cpu,
    },
    {
      id: 'performance' as const,
      label: t('sectionPerformance'),
      description: t('sectionPerformanceDescription'),
      heading: t('sectionPerformance'),
      intro: t('sectionPerformanceIntro'),
      icon: Zap,
    },
    {
      id: 'appearance' as const,
      label: t('sectionAppearance'),
      description: t('sectionAppearanceDescription'),
      heading: t('sectionAppearance'),
      intro: t('sectionAppearanceIntro'),
      icon: Palette,
    },
    {
      id: 'cache' as const,
      label: t('sectionCache'),
      description: t('sectionCacheDescription'),
      heading: t('sectionCache'),
      intro: t('sectionCacheIntro'),
      icon: HardDrive,
    },
    {
      id: 'about' as const,
      label: t('sectionAbout'),
      description: t('sectionAboutDescription'),
      heading: t('sectionAbout'),
      intro: t('sectionAboutIntro'),
      icon: Info,
    },
  ];
  return isDesktop ? allSections : allSections.filter((section) => section.id !== 'general');
});

const activeSection = ref<SectionId>('model');
const activeMeta = computed(
  () => sections.value.find((section) => section.id === activeSection.value) ?? sections.value[0],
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
const defaultModelId = ref(readDefaultModelId());

const cachedModels = computed(() => MODELS.filter((model) => modelTasks[model.id].cached));

const collapsedModelGroups = ref(new Set<string>());

function toggleModelGroup(groupId: string) {
  const next = new Set(collapsedModelGroups.value);
  if (next.has(groupId)) next.delete(groupId);
  else next.add(groupId);
  collapsedModelGroups.value = next;
}
const totalCachedBytes = computed(() =>
  cachedModels.value.reduce((sum, model) => sum + modelTasks[model.id].bytes, 0),
);
const cacheBytes = computed(() => formatBytes(totalCachedBytes.value));
const anyDownloading = computed(() => MODELS.some((model) => modelTasks[model.id].status === 'downloading'));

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
        if (isTaskDownloading(task)) return;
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
        console.warn(t('warnReadCacheInfo'), error);
      }
    }),
  );
}

function progressPercent(task: ModelTask): number {
  if (!task.total) return 0;
  return Math.min(100, Math.round((task.loaded / task.total) * 100));
}

/** Re-checked as a predicate so reactive updates during awaits are not narrowed away. */
function isTaskDownloading(task: ModelTask): boolean {
  return task.status === 'downloading';
}

function handleSetDefaultModel(model: ModelDescriptor) {
  if (defaultModelId.value === model.id) return;
  defaultModelId.value = model.id;
  persistDefaultModelId(model.id);
  showToast(t('toastDefaultModelSet', { label: model.label }), 'success');
}

function handleToggleGpu(enabled: boolean) {
  if (enabled === gpuAcceleration.value) return;
  setGpuAcceleration(enabled);
  showToast(enabled ? t('toastGpuOn') : t('toastCpuOn'), 'success');
}

function handleToggleUpdateCheck(enabled: boolean) {
  if (enabled === checkUpdatesOnStartup.value) return;
  setCheckUpdatesOnStartup(enabled);
  showToast(enabled ? t('toastUpdateCheckOn') : t('toastUpdateCheckOff'), 'success');
}

const checkingUpdates = ref(false);

async function handleCheckUpdate() {
  if (checkingUpdates.value) return;
  checkingUpdates.value = true;
  try {
    const info = await checkForUpdate();
    if (info) {
      showToast(t('updateNoticeDescription', { version: info.latestVersion }), 'info');
    } else {
      showToast(t('alreadyLatestVersion'), 'success');
    }
  } catch (error) {
    console.warn(t('updateCheckFailed'), error);
    showToast(t('updateCheckFailed'), 'error');
  } finally {
    checkingUpdates.value = false;
  }
}

const cpuCores = computed(() => cpuCoreCount());
const concurrencyMax = computed(() => maxBatchConcurrency());

function handleConcurrencyChange(value: number) {
  if (value === batchConcurrency.value) return;
  setBatchConcurrency(value);
  showToast(t('toastConcurrencySet', { count: batchConcurrency.value }), 'success');
}

function handleModelCardSelect(model: ModelDescriptor) {
  if (modelTasks[model.id].status === 'downloading') return;
  if (selectedModelId.value !== model.id) {
    selectedModelId.value = model.id;
    persistSelectedModelId(model.id);
  }
  navigate('/');
}

async function handleDownloadModel(
  model: ModelDescriptor,
  options: { force?: boolean; notify?: boolean } = {},
) {
  const { force = false, notify = true } = options;
  const task = modelTasks[model.id];
  if (task.status === 'downloading') return;

  if (task.cached && !force) {
    if (notify) showToast(t('toastAlreadyCached', { label: model.label }), 'info');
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
      console.warn(t('warnClearOldCache'), error);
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
        showToast(
          t('toastModelDownloaded', {
            label: model.label,
            size: formatBytes(result.buffer.byteLength),
          }),
          'success',
        );
      }
    } else {
      task.status = 'error';
      task.cached = false;
      task.bytes = 0;
      task.loaded = 0;
      task.total = model.expectedBytes;
      task.error = t('errCacheWriteFailed');
      if (notify) showToast(t('toastCacheWriteFailed', { label: model.label }), 'error');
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
    errorLog.value = formatErrorLog(error, t('errDownloadModel', { label: model.label }));
    if (notify) showToast(t('toastModelDownloadFailed', { error: task.error }), 'error');
  } finally {
    if (downloadControllers.get(model.id) === controller) {
      downloadControllers.delete(model.id);
    }
  }
}

function handleCardDownload(model: ModelDescriptor) {
  const task = modelTasks[model.id];
  if (task.status === 'downloading') return;
  void handleDownloadModel(model, { force: task.cached });
}

async function handleDeleteModel(model: ModelDescriptor) {
  const task = modelTasks[model.id];
  if (!task.cached || task.status === 'downloading') return;
  try {
    await clearCachedModel(model);
    Object.assign(modelTasks[model.id], createTask(model));
    showToast(t('toastModelsDeleted', { count: 1 }), 'info');
  } catch (error) {
    errorLog.value = formatErrorLog(error, t('errClearCacheFor', { label: model.label }));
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
      errorLog.value = formatErrorLog(result.reason, t('errClearCacheFor', { label: targets[index].label }));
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
    showToast(t('toastBatchClearCacheFailed', { count: failed }), 'error');
  } else {
    showToast(t('toastBrowserCacheCleared'), 'info');
  }
}

onMounted(async () => {
  initTheme();
  initLocale();
  initGpuAcceleration();
  initBatchConcurrency();
  if (isDesktopApp()) initCheckUpdatesOnStartup();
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
    <AppHeader>
      <template #leading>
        <a
          href="/"
          class="inline-flex size-8 items-center justify-center gap-1.5 rounded-full border border-border bg-card/60 text-[12px] text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none sm:w-auto sm:px-3"
          :title="t('backToEditor')"
          :aria-label="t('backToEditor')"
        >
          <ArrowLeft class="size-4" />
          <span class="hidden sm:inline">{{ t('backToEditor') }}</span>
        </a>
      </template>

      <template #actions>
        <a
          href="/download"
          class="inline-flex size-8 items-center justify-center gap-1.5 rounded-full border border-border bg-card/60 text-[12px] text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none sm:w-auto sm:px-3"
          :title="t('downloadDesktop')"
          :aria-label="t('downloadDesktop')"
        >
          <MonitorDown class="size-4" />
          <span class="hidden sm:inline">{{ t('downloadDesktop') }}</span>
        </a>
      </template>
    </AppHeader>

    <div class="relative z-10 min-h-0 flex-1">
      <div class="mx-auto flex h-full w-full max-w-6xl flex-col lg:flex-row">
        <aside
          class="shrink-0 border-b border-border/80 bg-white lg:flex lg:h-full lg:w-64 lg:flex-col lg:border-r lg:border-b-0"
        >
          <div class="flex min-w-0 flex-col gap-3 p-3 sm:p-4 lg:flex-1 lg:gap-5 lg:p-5">
            <div class="hidden min-w-0 lg:block">
              <p class="text-[15px] font-semibold tracking-tight">
                {{ t('settingsTitle') }}
              </p>
              <p class="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">
                {{ t('settingsSidebarDescription') }}
              </p>
            </div>

            <nav
              class="flex gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:flex-col lg:gap-1 lg:overflow-visible lg:pb-0"
              :aria-label="t('settingsNav')"
            >
              <button
                v-for="section in sections"
                :key="section.id"
                type="button"
                :aria-current="activeSection === section.id ? 'page' : undefined"
                :class="
                  cn(
                    'group flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] transition focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none lg:w-full lg:gap-3 lg:text-[14px]',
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
                  :class="
                    activeSection === section.id
                      ? 'text-primary'
                      : 'text-muted-foreground group-hover:text-foreground'
                  "
                />
                <span class="text-[13px] font-medium whitespace-nowrap lg:hidden">{{ section.label }}</span>
                <span class="hidden min-w-0 flex-col lg:flex">
                  <span class="font-medium">{{ section.label }}</span>
                  <span class="truncate text-[12px] text-muted-foreground">{{ section.description }}</span>
                </span>
              </button>
            </nav>
          </div>
        </aside>

        <main
          class="min-h-0 min-w-0 flex-1 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <div class="mx-auto w-full max-w-3xl p-4 sm:p-6 lg:p-8">
            <header class="mb-6 space-y-1.5">
              <h1 class="text-[15px] font-semibold tracking-tight">
                {{ activeMeta.heading }}
              </h1>
              <p class="max-w-2xl text-[12px] leading-relaxed text-muted-foreground">
                {{ activeMeta.intro }}
              </p>
            </header>

            <div v-if="activeSection === 'model'">
              <section v-for="group in MODEL_GROUPS" :key="group.id" class="mt-3 mb-2 first:mt-0 last:mb-0">
                <h3>
                  <button
                    type="button"
                    class="flex w-full items-center justify-between rounded-md px-1 py-1 text-left transition focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
                    :aria-expanded="!collapsedModelGroups.has(group.id)"
                    @click="toggleModelGroup(group.id)"
                  >
                    <span class="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                      {{ group.label }}
                    </span>
                    <ChevronDown
                      class="size-3.5 text-muted-foreground transition-transform"
                      :class="collapsedModelGroups.has(group.id) ? '-rotate-90' : ''"
                      aria-hidden="true"
                    />
                  </button>
                </h3>
                <ul v-show="!collapsedModelGroups.has(group.id)" class="mt-2 space-y-2.5">
                  <li
                    v-for="model in group.models"
                    :key="model.id"
                    class="flex cursor-pointer items-center gap-2.5 rounded-xl border bg-[#fff] p-3 transition"
                    :class="
                      model.id === selectedModelId
                        ? 'border-primary/60 ring-1 ring-primary/30'
                        : 'border-border/70 hover:border-border'
                    "
                    @click="handleModelCardSelect(model)"
                  >
                    <div class="min-w-0 flex-1">
                      <span class="block text-[15px] font-medium text-foreground">{{ model.label }}</span>
                      <span class="mt-1 block text-[12px] leading-relaxed text-muted-foreground">
                        {{ t(model.descKey) }}
                      </span>
                      <div
                        v-if="modelTasks[model.id].status === 'downloading'"
                        class="mt-2.5 space-y-1"
                        role="progressbar"
                        :aria-label="t('downloadProgressAria', { label: model.label })"
                        aria-valuemin="0"
                        aria-valuemax="100"
                        :aria-valuenow="progressPercent(modelTasks[model.id])"
                      >
                        <div
                          class="flex items-center justify-between gap-2 text-[12px] text-muted-foreground"
                        >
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
                      <p v-else class="mt-2 text-[12px] text-muted-foreground">
                        {{
                          formatBytes(
                            modelTasks[model.id].cached ? modelTasks[model.id].bytes : model.expectedBytes,
                          )
                        }}
                      </p>
                    </div>
                    <CircleCheck
                      v-if="modelTasks[model.id].cached"
                      class="size-4 shrink-0 text-success"
                      aria-hidden="true"
                    />
                    <div class="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        class="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40"
                        :disabled="modelTasks[model.id].status === 'downloading'"
                        :title="
                          modelTasks[model.id].cached
                            ? t('reloadFromSource')
                            : t('modelDownload', { label: model.label })
                        "
                        :aria-label="
                          modelTasks[model.id].cached
                            ? t('reloadFromSource')
                            : t('modelDownload', { label: model.label })
                        "
                        @click.stop="handleCardDownload(model)"
                      >
                        <LoaderCircle
                          v-if="modelTasks[model.id].status === 'downloading'"
                          class="size-3.5 animate-spin"
                        />
                        <RefreshCw v-else-if="modelTasks[model.id].cached" class="size-3.5" />
                        <Download v-else class="size-3.5" />
                      </button>
                      <button
                        type="button"
                        class="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40"
                        :disabled="
                          !modelTasks[model.id].cached || modelTasks[model.id].status === 'downloading'
                        "
                        :title="t('modelDelete', { label: model.label })"
                        :aria-label="t('modelDelete', { label: model.label })"
                        @click.stop="handleDeleteModel(model)"
                      >
                        <Trash class="size-3.5" />
                      </button>
                      <button
                        type="button"
                        class="inline-flex size-7 shrink-0 items-center justify-center rounded-md transition focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
                        :class="
                          model.id === defaultModelId
                            ? 'text-primary'
                            : 'text-muted-foreground hover:text-foreground'
                        "
                        :aria-pressed="model.id === defaultModelId"
                        :aria-label="t('setDefaultModel', { label: model.label })"
                        :title="t('setDefaultModel', { label: model.label })"
                        @click.stop="handleSetDefaultModel(model)"
                      >
                        <Pin class="size-3.5" :fill="model.id === defaultModelId ? 'currentColor' : 'none'" />
                      </button>
                    </div>
                  </li>
                </ul>
              </section>
            </div>

            <div v-else-if="activeSection === 'performance'" class="space-y-6">
              <section class="rounded-2xl border border-border/80 bg-card/40 p-4 sm:p-5">
                <div class="flex items-start justify-between gap-4">
                  <div class="flex min-w-0 items-start gap-3.5">
                    <span
                      class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted/70 text-primary"
                    >
                      <Zap class="size-5" />
                    </span>
                    <div class="min-w-0 space-y-1">
                      <h2 class="text-[15px] font-medium">
                        {{ t('perfGpuHeading') }}
                      </h2>
                      <p class="text-[12px] leading-relaxed text-muted-foreground">
                        {{ t('perfGpuDescription') }}
                      </p>
                    </div>
                  </div>
                  <Switch
                    :model-value="gpuAcceleration"
                    class="mt-1 shrink-0"
                    :aria-label="t('perfGpuHeading')"
                    @update:model-value="handleToggleGpu"
                  />
                </div>
              </section>

              <section class="rounded-2xl border border-border/80 bg-card/40 p-4 sm:p-5">
                <div class="flex items-start gap-3.5">
                  <span
                    class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted/70 text-primary"
                  >
                    <Cpu class="size-5" />
                  </span>
                  <div class="min-w-0 flex-1 space-y-1">
                    <div class="flex items-start justify-between gap-3">
                      <h2 class="text-[15px] font-medium">
                        {{ t('perfConcurrencyHeading') }}
                      </h2>
                      <span
                        class="shrink-0 rounded-full border border-border px-2 py-0.5 text-[12px] tabular text-muted-foreground"
                      >
                        {{ t('perfConcurrencyValue', { count: batchConcurrency }) }}
                      </span>
                    </div>
                    <p class="text-[12px] leading-relaxed text-muted-foreground">
                      {{ t('perfConcurrencyDescription') }}
                    </p>
                  </div>
                </div>
                <div class="mt-4 space-y-1">
                  <Slider
                    :model-value="batchConcurrency"
                    :min="1"
                    :max="concurrencyMax"
                    :step="1"
                    :aria-label="t('perfConcurrencyHeading')"
                    @update:model-value="handleConcurrencyChange"
                  />
                  <div class="flex items-center justify-between text-[11px] tabular text-muted-foreground">
                    <span>1</span>
                    <span>
                      {{ t('perfConcurrencyMaxHint', { max: concurrencyMax, cores: cpuCores }) }}
                    </span>
                  </div>
                </div>
              </section>
            </div>

            <div v-else-if="activeSection === 'general'" class="space-y-6">
              <section class="rounded-2xl border border-border/80 bg-card/40 p-4 sm:p-5">
                <div class="flex items-start justify-between gap-4">
                  <div class="flex min-w-0 items-start gap-3.5">
                    <span
                      class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted/70 text-primary"
                    >
                      <Settings2 class="size-5" />
                    </span>
                    <div class="min-w-0 space-y-1">
                      <h2 class="text-[15px] font-medium">
                        {{ t('updateCheckHeading') }}
                      </h2>
                      <p class="text-[12px] leading-relaxed text-muted-foreground">
                        {{ t('updateCheckDescription') }}
                      </p>
                    </div>
                  </div>
                  <Switch
                    :model-value="checkUpdatesOnStartup"
                    class="mt-1 shrink-0"
                    :aria-label="t('updateCheckHeading')"
                    @update:model-value="handleToggleUpdateCheck"
                  />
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
                        <h2 class="text-[15px] font-medium">
                          {{ t('cacheHeading') }}
                        </h2>
                        <Badge :variant="cachedModels.length ? 'success' : 'outline'">
                          {{
                            cachedModels.length
                              ? t('cacheBadgeCount', { count: cachedModels.length })
                              : t('cacheBadgeEmpty')
                          }}
                        </Badge>
                      </div>
                      <p class="text-[12px] leading-relaxed text-muted-foreground">
                        {{ t('cacheDescription') }}
                      </p>
                    </div>
                  </div>
                  <span
                    class="shrink-0 rounded-full border border-border px-2 py-0.5 text-[12px] tabular text-muted-foreground"
                  >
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
                    {{ t('clearModelCache') }}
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
                    {{ t('reloadFromSource') }}
                  </Button>
                </div>

                <p
                  class="mt-3 rounded-lg bg-muted/40 px-3 py-2.5 text-[12px] leading-relaxed text-muted-foreground"
                >
                  {{
                    cachedModels.length
                      ? t('cacheSummary', { count: cachedModels.length, size: cacheBytes })
                      : t('cacheEmpty')
                  }}
                </p>
              </section>

              <section class="rounded-2xl border border-border/80 bg-card/40 p-4 sm:p-5">
                <h2 class="text-[15px] font-medium">
                  {{ t('spaceHeading') }}
                </h2>
                <ul class="mt-3 space-y-2.5">
                  <li class="flex items-start gap-2.5 text-[12px] leading-relaxed text-muted-foreground">
                    <Check class="mt-0.5 size-3.5 shrink-0 text-primary" />
                    <span>{{ t('spaceItem1') }}</span>
                  </li>
                  <li class="flex items-start gap-2.5 text-[12px] leading-relaxed text-muted-foreground">
                    <Check class="mt-0.5 size-3.5 shrink-0 text-primary" />
                    <span>{{ t('spaceItem2') }}</span>
                  </li>
                  <li class="flex items-start gap-2.5 text-[12px] leading-relaxed text-muted-foreground">
                    <Check class="mt-0.5 size-3.5 shrink-0 text-primary" />
                    <span>{{ t('spaceItem3') }}</span>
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
                    <span class="flex items-center gap-2 text-[15px] font-medium">
                      <Sun class="size-4 text-primary" />
                      {{ t('lightMode') }}
                    </span>
                    <span
                      v-if="theme === 'light'"
                      class="flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground"
                    >
                      <Check class="size-3" />
                    </span>
                  </div>
                  <p class="mt-2 text-[12px] leading-relaxed text-muted-foreground">
                    {{ t('lightModeDescription') }}
                  </p>
                  <div class="mt-4 grid grid-cols-4 gap-1.5" aria-hidden="true">
                    <span class="h-9 rounded-md border border-black/10 bg-[oklch(0.985_0.002_250)]" />
                    <span class="h-9 rounded-md border border-black/10 bg-[oklch(1_0_0)]" />
                    <span class="h-9 rounded-md border border-black/10 bg-[oklch(0.955_0.005_250)]" />
                    <span class="h-9 rounded-md border border-black/10 bg-[oklch(0.56_0.13_160)]" />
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
                    <span class="flex items-center gap-2 text-[15px] font-medium">
                      <Moon class="size-4 text-primary" />
                      {{ t('darkMode') }}
                    </span>
                    <span
                      v-if="theme === 'dark'"
                      class="flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground"
                    >
                      <Check class="size-3" />
                    </span>
                  </div>
                  <p class="mt-2 text-[12px] leading-relaxed text-muted-foreground">
                    {{ t('darkModeDescription') }}
                  </p>
                  <div class="mt-4 grid grid-cols-4 gap-1.5" aria-hidden="true">
                    <span class="h-9 rounded-md border border-white/10 bg-[oklch(0.155_0.008_260)]" />
                    <span class="h-9 rounded-md border border-white/10 bg-[oklch(0.185_0.009_260)]" />
                    <span class="h-9 rounded-md border border-white/10 bg-[oklch(0.245_0.01_260)]" />
                    <span class="h-9 rounded-md border border-white/10 bg-[oklch(0.74_0.14_160)]" />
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
                    <h2 class="text-[15px] font-medium">
                      {{ t('themePreference') }}
                    </h2>
                    <p class="text-[12px] leading-relaxed text-muted-foreground">
                      {{ t('themePreferenceDescription') }}
                    </p>
                  </div>
                </div>
                <div
                  class="mt-4 flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-background/50 px-3.5 py-3"
                >
                  <div>
                    <p class="text-[12px] font-medium">
                      {{ t('currentTheme') }}
                    </p>
                    <p class="mt-0.5 text-[12px] text-muted-foreground">
                      {{ theme === 'dark' ? t('darkMode') : t('lightMode') }}
                    </p>
                  </div>
                  <Button variant="outline" size="sm" @click="toggleTheme">
                    <Sun v-if="theme === 'dark'" class="size-3.5" />
                    <Moon v-else class="size-3.5" />
                    {{ theme === 'dark' ? t('themeToLight') : t('themeToDark') }}
                  </Button>
                </div>
              </section>
            </div>

            <div v-else class="space-y-4">
              <a
                href="https://github.com/isixe/paintx"
                target="_blank"
                rel="noopener noreferrer"
                class="flex items-center gap-4 rounded-2xl border border-border/80 bg-card/40 p-4 transition hover:border-primary/40 hover:bg-accent/30 focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none sm:p-5"
              >
                <span
                  class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted/70 text-muted-foreground"
                >
                  <GithubIcon class="size-5" />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block text-[15px] font-medium">
                    {{ t('githubRepo') }}
                  </span>
                  <span class="mt-0.5 block truncate text-[12px] text-muted-foreground">
                    github.com/isixe/paintx
                  </span>
                </span>
                <ExternalLink class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </a>

              <a
                href="https://github.com/isixe"
                target="_blank"
                rel="noopener noreferrer"
                class="flex items-center gap-4 rounded-2xl border border-border/80 bg-card/40 p-4 transition hover:border-primary/40 hover:bg-accent/30 focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none sm:p-5"
              >
                <span
                  class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted/70 text-muted-foreground"
                >
                  <UserRound class="size-5" />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block text-[15px] font-medium">
                    {{ t('aboutAuthor') }}
                  </span>
                  <span class="mt-0.5 block text-[12px] text-muted-foreground"> isixe </span>
                </span>
                <ExternalLink class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </a>

              <div class="flex items-center gap-4 rounded-2xl border border-border/80 bg-card/40 p-4 sm:p-5">
                <span
                  class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted/70 text-muted-foreground"
                >
                  <Package class="size-5" />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block text-[15px] font-medium">
                    {{ t('aboutCurrentVersion') }}
                  </span>
                  <span class="mt-0.5 block text-[12px] text-muted-foreground"> v{{ appVersion }} </span>
                </span>
                <Button
                  v-if="isDesktop"
                  variant="outline"
                  size="sm"
                  class="shrink-0"
                  :disabled="checkingUpdates"
                  @click="handleCheckUpdate"
                >
                  <LoaderCircle v-if="checkingUpdates" class="size-3.5 animate-spin" />
                  <RefreshCw v-else class="size-3.5" />
                  {{ checkingUpdates ? t('checkingUpdate') : t('checkUpdate') }}
                </Button>
              </div>

              <div class="flex items-center gap-4 rounded-2xl border border-border/80 bg-card/40 p-4 sm:p-5">
                <span
                  class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted/70 text-muted-foreground"
                >
                  <ShieldCheck class="size-5" />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block text-[15px] font-medium">
                    {{ t('aboutLicense') }}
                  </span>
                  <span class="mt-0.5 block text-[12px] text-muted-foreground"> MIT </span>
                </span>
              </div>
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
          class="flex items-center gap-2 rounded-full border border-border bg-card/95 px-4 py-2 text-[12px] shadow-2xl backdrop-blur-xl"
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
