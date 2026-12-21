<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import {
  ArrowLeft,
  Check,
  CircleExclamationPoint,
  Cpu,
  Database,
  HardDrive,
  Info,
  Moon,
  Palette,
  RefreshCw,
  Settings2,
  Sparkles,
  Sun,
  Trash,
} from '@lucide/vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import ErrorLogPanel from '@/components/ui/ErrorLogPanel.vue';
import { buttonVariants } from '@/components/ui/button-variants';
import {
  MODEL_EXPECTED_BYTES,
  getModelById,
} from '@/lib/config';
import { cn } from '@/lib/cn';
import { errorMessage, formatErrorLog } from '@/lib/error-log';
import { formatBytes } from '@/lib/image';
import { Inpainter } from '@/lib/inpainter';
import {
  clearCachedModel,
  initialModelId,
  inspectCachedModel,
  loadModelBuffer,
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
const selectedModelId = ref(initialModelId());
const selectedModel = computed(() => getModelById(selectedModelId.value));

const cacheInfo = ref<CachedModelInfo | null>(null);

const toast = ref<{ message: string; kind: 'info' | 'success' | 'error' } | null>(null);
const errorLog = ref<string | null>(null);
let toastTimer = 0;

let inpainter = new Inpainter();
let modelPromise: Promise<void> | null = null;
let modelAbort: AbortController | null = null;
let modelToken = 0;

type ModelLoader = (signal?: AbortSignal) => Promise<{ buffer: ArrayBuffer; source: string; cached: boolean }>;

const loading = computed(() => modelStatus.state === 'loading');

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
    cacheInfo.value = await inspectCachedModel(selectedModel.value);
  } catch (error) {
    console.warn('无法读取模型缓存信息', error);
    cacheInfo.value = null;
  }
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

  try {
    const result = await loader(controller?.signal);

    if (token !== modelToken) return;

    modelStatus.bytes = result.buffer.byteLength;
    modelStatus.source = result.source;
    modelStatus.cached = result.cached;
    void refreshCacheInfo();

    await inpainter.init(result.buffer);
    if (token !== modelToken) return;

    modelStatus.state = 'ready';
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
  return trackModelLoad((signal) =>
    loadModelBuffer({ model: selectedModel.value, signal }),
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

async function handleClearCache() {
  if (loading.value) return;
  try {
    await clearCachedModel(selectedModel.value);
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
      class="relative z-20 flex h-14 shrink-0 items-center justify-between gap-3 bg-background/80 px-3 backdrop-blur-xl sm:px-4"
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

            <div v-if="activeSection === 'model'" class="space-y-6"></div>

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
