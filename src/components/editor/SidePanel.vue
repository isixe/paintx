<script setup lang="ts">
import { t } from '@/lib/i18n';
import { computed, onMounted, ref, watch } from 'vue';
import {
  Brush,
  CircleExclamationPoint,
  Download,
  ImagePlus,
  LoaderCircle,
  Sparkles,
  TextSearch,
  Trash,
  Trash2,
} from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Select from '@/components/ui/Select.vue';
import Slider from '@/components/ui/Slider.vue';
import Switch from '@/components/ui/Switch.vue';
import {
  ALL_MODELS,
  MODELS,
  MODEL_GROUPS,
  OCR_MODELS,
  OCR_MODEL_GROUP,
  REGION_MODELS,
  SAM_MODEL_GROUP,
  WATERMARK_MODEL_GROUP,
  WATERMARK_MODELS,
  getModelById,
  getWatermarkModelById,
} from '@/lib/config';
import { formatBytes } from '@/lib/image';
import { inspectCachedModel } from '@/lib/model';
import type { ModelStatus, OutputFormat } from '@/lib/types';

const props = defineProps<{
  hasSource: boolean;
  hasMask: boolean;
  hasResult: boolean;
  processing: boolean;
  stage: 'prepare' | 'inference' | null;
  selectedModel: string;
  selectedRegionModel: string;
  selectedOcrModel: string;
  selectedWatermarkModel: string;
  modelState: ModelStatus['state'];
  modelError: string | null;
  modelProgress: number;
  modelProgressLabel: string;
  /** Bumped when a model download finishes so cached checkmarks refresh. */
  cacheVersion?: number;
  gpuEnabled: boolean;
  busy: boolean;
  batchCount: number;
  batchRunning: boolean;
  batchFinished: number;
  batchTotal: number;
  /** Region mode is active; shows the region detection model selector and AI hint. */
  regionMode?: boolean;
  /** Text mode is active; shows the text selection panel. */
  textMode?: boolean;
  /** SLBR watermark mode is active; shows the SLBR model selector instead of the inpainting one. */
  watermarkMode?: boolean;
  /** Number of OCR-detected text boxes on the active image. */
  textBoxCount?: number;
  /** Number of currently selected text boxes. */
  textBoxSelected?: number;
  /** True while OCR detection/recognition runs; blocks text panel actions. */
  textBusy?: boolean;
  /** Progress label for the running OCR step. */
  textBusyLabel?: string;
}>();

const emit = defineEmits<{
  process: [];
  processAll: [];
  applyMaskToAll: [];
  exportResult: [];
  selectModel: [id: string];
  selectRegionModel: [id: string];
  selectOcrModel: [id: string];
  selectWatermarkModel: [id: string];
  retryModel: [];
  clearMask: [];
  clearAll: [];
  upload: [];
  toggleGpu: [enabled: boolean];
  detectText: [];
  matchText: [query: string];
  selectAllBoxes: [];
  clearBoxSelection: [];
  applyTextBoxes: [];
}>();

const feather = defineModel<number>('feather', { required: true });
const outputFormat = defineModel<string>('outputFormat', { required: true });
const quality = defineModel<number>('quality', { required: true });

const textQuery = ref('');

const boxCount = computed(() => props.textBoxCount ?? 0);
const boxSelected = computed(() => props.textBoxSelected ?? 0);
const textLocked = computed(() => props.busy || Boolean(props.textBusy));
const matchDisabled = computed(() => textLocked.value || textQuery.value.trim().length === 0);

const formatOptions = computed(() => [
  { value: 'image/png', label: t('formatPng') },
  { value: 'image/jpeg', label: t('formatJpeg') },
  { value: 'image/webp', label: t('formatWebp') },
]);

const currentModel = computed(() =>
  props.watermarkMode
    ? getWatermarkModelById(props.selectedWatermarkModel)
    : getModelById(props.selectedModel),
);

const cachedModelIds = ref<Set<string>>(new Set());

async function refreshCachedModels() {
  const entries = await Promise.all(
    ALL_MODELS.map(async (model) => [model.id, (await inspectCachedModel(model)) !== null] as const),
  );
  cachedModelIds.value = new Set(entries.filter(([, cached]) => cached).map(([id]) => id));
}

onMounted(() => {
  void refreshCachedModels();
});

watch(
  [() => props.modelState, () => props.cacheVersion],
  ([state, version], [previousState, previousVersion]) => {
    if ((state === 'ready' && previousState !== 'ready') || version !== previousVersion) {
      void refreshCachedModels();
    }
  },
);

const modelGroupLabels = new Map(
  MODEL_GROUPS.flatMap((group) => group.models.map((model) => [model.id, group.label] as const)),
);

const modelOptions = computed(() =>
  MODELS.map((model) => ({
    value: model.id,
    label: model.label,
    description: `${t(model.descKey)} · ${formatBytes(model.expectedBytes)}`,
    done: cachedModelIds.value.has(model.id),
    group: modelGroupLabels.get(model.id),
  })),
);

const regionModelOptions = computed(() =>
  REGION_MODELS.map((model) => ({
    value: model.id,
    label: model.label,
    description: `${t(model.descKey)} · ${formatBytes(model.expectedBytes)}`,
    done: model.models.every((file) => cachedModelIds.value.has(file.id)),
    group: SAM_MODEL_GROUP.label,
  })),
);

const ocrModelOptions = computed(() =>
  OCR_MODELS.map((model) => ({
    value: model.id,
    label: model.label,
    description: `${t(model.descKey)} · ${formatBytes(model.expectedBytes)}`,
    done: model.models.every((file) => cachedModelIds.value.has(file.id)),
    group: OCR_MODEL_GROUP.label,
  })),
);

const watermarkModelGroupLabels = new Map(
  WATERMARK_MODELS.map((model) => [model.id, WATERMARK_MODEL_GROUP.label] as const),
);

const watermarkModelOptions = computed(() =>
  WATERMARK_MODELS.map((model) => ({
    value: model.id,
    label: model.label,
    description: `${t(model.descKey)} · ${formatBytes(model.expectedBytes)}`,
    done: cachedModelIds.value.has(model.id),
    group: watermarkModelGroupLabels.get(model.id),
  })),
);

const processDisabled = computed(
  () => !props.hasSource || props.processing || props.batchRunning || props.modelState !== 'ready',
);

const processAllDisabled = computed(() => props.busy || props.batchCount < 2 || props.modelState !== 'ready');

const applyMaskDisabled = computed(() => !props.hasMask || props.busy || props.batchCount < 2);

const processLabel = computed(() => {
  if (props.processing) {
    return props.stage === 'inference' ? t('processInpainting') : t('processPreparing');
  }
  if (props.modelState === 'loading') return t('processModelLoading');
  return t('processStart');
});

const hint = computed(() => {
  if (!props.hasSource) return t('hintNoSource');
  if (props.modelState === 'loading') {
    return t('hintLoading', { size: formatBytes(currentModel.value.expectedBytes) });
  }
  if (props.modelState === 'error') return t('hintError');
  return '';
});

function onFormatChange(value: string) {
  outputFormat.value = value as OutputFormat;
}
</script>

<template>
  <div class="h-full overflow-y-auto bg-white">
    <div class="flex flex-col gap-2 border-b border-border/70 bg-white p-3">
      <Button class="w-full text-[14px]" :disabled="processDisabled" @click="emit('process')">
        <LoaderCircle v-if="props.processing" class="size-4 animate-spin" />
        <Sparkles v-else class="size-4" />
        <span class="truncate">{{ processLabel }}</span>
      </Button>
      <template v-if="props.batchCount > 1">
        <Button
          variant="outline"
          class="w-full text-[14px]"
          :disabled="processAllDisabled"
          @click="emit('processAll')"
        >
          <LoaderCircle v-if="props.batchRunning" class="size-4 animate-spin" />
          <Sparkles v-else class="size-3.5" />
          <span class="truncate">
            {{
              props.batchRunning
                ? t('processAllRunning', {
                    finished: props.batchFinished,
                    total: props.batchTotal,
                  })
                : t('processAll', { count: props.batchCount })
            }}
          </span>
        </Button>
        <Button
          variant="outline"
          class="w-full text-[14px]"
          :disabled="applyMaskDisabled"
          @click="emit('applyMaskToAll')"
        >
          <Brush class="size-3.5" />
          {{ t('applyMaskToAll') }}
        </Button>
      </template>
      <div class="grid grid-cols-2 gap-2">
        <Button variant="outline" class="w-full text-[14px]" :disabled="props.busy" @click="emit('upload')">
          <ImagePlus class="size-3.5" />
          <span class="truncate">{{ t('addImages') }}</span>
        </Button>
        <Button
          variant="outline"
          class="w-full text-[14px]"
          :disabled="!props.hasMask || props.busy"
          @click="emit('clearMask')"
        >
          <Trash class="size-3.5" />
          <span class="truncate">{{ t('clearMask') }}</span>
        </Button>
      </div>
      <Button
        variant="outline"
        class="w-full border-destructive/40 text-[14px] text-destructive hover:bg-destructive/10 hover:text-destructive"
        :disabled="props.busy || !props.hasSource"
        @click="emit('clearAll')"
      >
        <Trash2 class="size-3.5" />
        <span class="truncate">{{ t('clearAllImages') }}</span>
      </Button>
    </div>

    <div class="space-y-6 p-4">
      <section class="space-y-3">
        <div v-if="props.textMode" class="space-y-2">
          <div class="flex items-center justify-between gap-2">
            <span class="block text-[12px] text-muted-foreground">{{ t('sideTextTitle') }}</span>
            <span class="tabular text-[12px] text-muted-foreground">
              {{ t('sideTextBoxSelected', { selected: boxSelected, total: boxCount }) }}
            </span>
          </div>
          <div class="space-y-2.5 rounded-lg border border-border/70 p-3">
            <p v-if="boxCount === 0" class="text-[11px] leading-relaxed text-muted-foreground/80">
              {{ t('sideTextEmpty') }}
            </p>

            <input
              v-model="textQuery"
              type="text"
              class="h-9 w-full rounded-md border border-border bg-transparent px-3 text-[13px] outline-none transition placeholder:text-muted-foreground/60 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-50"
              :placeholder="t('sideTextQueryPlaceholder')"
              :disabled="props.busy"
              @keydown.enter="emit('matchText', textQuery)"
            />

            <div class="grid grid-cols-2 gap-2">
              <Button
                variant="outline"
                class="w-full text-[13px]"
                :disabled="matchDisabled"
                @click="emit('matchText', textQuery)"
              >
                <TextSearch class="size-3.5" />
                <span class="truncate">{{ t('sideTextMatch') }}</span>
              </Button>
              <Button
                variant="outline"
                class="w-full text-[13px]"
                :disabled="textLocked || boxSelected === 0"
                @click="emit('applyTextBoxes')"
              >
                <Brush class="size-3.5" />
                <span class="truncate">{{ t('sideTextApply') }}</span>
              </Button>
            </div>

            <div class="grid grid-cols-2 gap-2">
              <Button
                variant="ghost"
                class="w-full text-[13px]"
                :disabled="textLocked || boxCount === 0"
                @click="emit('selectAllBoxes')"
              >
                {{ t('sideTextSelectAll') }}
              </Button>
              <Button
                variant="ghost"
                class="w-full text-[13px]"
                :disabled="textLocked || boxSelected === 0"
                @click="emit('clearBoxSelection')"
              >
                {{ t('sideTextClearSelect') }}
              </Button>
            </div>

            <Button
              variant="ghost"
              class="w-full bg-emerald-100 text-[13px] text-emerald-700 hover:bg-emerald-200 hover:text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300 dark:hover:bg-emerald-500/30"
              :disabled="textLocked"
              @click="emit('detectText')"
            >
              <TextSearch class="size-3.5" />
              <span class="truncate">{{ t('toolDetectText') }}</span>
            </Button>

            <div v-if="props.textBusy" class="flex items-center gap-2 text-[12px] text-muted-foreground">
              <LoaderCircle class="size-3.5 animate-spin" />
              <span class="truncate">{{ props.textBusyLabel || t('sideTextDetecting') }}</span>
            </div>
          </div>
          <div>
            <span class="mb-[5px] block text-[12px] text-muted-foreground">{{ t('sideOcrModel') }}</span>
            <Select
              :model-value="props.selectedOcrModel"
              :options="ocrModelOptions"
              :disabled="props.busy"
              content-class="w-[var(--reka-select-trigger-width)] max-w-[calc(100vw-2rem)]"
              @update:model-value="emit('selectOcrModel', $event)"
            />
          </div>
        </div>

        <div v-if="props.regionMode">
          <span class="mb-[5px] block text-[12px] text-muted-foreground">{{ t('sideRegionModel') }}</span>
          <Select
            :model-value="props.selectedRegionModel"
            :options="regionModelOptions"
            :disabled="props.busy"
            content-class="w-[var(--reka-select-trigger-width)] max-w-[calc(100vw-2rem)]"
            @update:model-value="emit('selectRegionModel', $event)"
          />
        </div>

        <div v-if="props.watermarkMode" class="space-y-2">
          <div class="space-y-2.5 rounded-lg border border-border/70 p-3">
            <p class="text-[11px] leading-relaxed text-muted-foreground/80">
              {{ t('sideWatermarkHint') }}
            </p>
            <p v-if="props.modelState === 'error'" class="text-[11px] leading-relaxed text-warning">
              {{ t('sideWatermarkModelMissing') }}
            </p>
          </div>
          <div>
            <span class="mb-[5px] block text-[12px] text-muted-foreground">{{
              t('sideWatermarkModel')
            }}</span>
            <Select
              :model-value="props.selectedWatermarkModel"
              :options="watermarkModelOptions"
              :disabled="props.busy"
              content-class="w-[var(--reka-select-trigger-width)] max-w-[calc(100vw-2rem)]"
              @update:model-value="emit('selectWatermarkModel', $event)"
            />
          </div>
        </div>

        <div v-else>
          <span class="mb-[5px] block text-[12px] text-muted-foreground">{{ t('sideModel') }}</span>
          <Select
            :model-value="selectedModel"
            :options="modelOptions"
            :disabled="props.busy"
            content-class="w-[var(--reka-select-trigger-width)] max-w-[calc(100vw-2rem)]"
            @update:model-value="emit('selectModel', $event)"
          />
        </div>

        <div v-if="props.modelState === 'loading'" class="space-y-1.5">
          <div class="flex items-center justify-between text-[12px] text-muted-foreground">
            <span>{{ props.modelProgressLabel }}</span>
            <span class="tabular">{{ Math.round(props.modelProgress * 100) }}%</span>
          </div>
          <div class="h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              class="h-full rounded-full bg-primary transition-[width] duration-300 ease-out"
              :style="{ width: `${Math.max(4, props.modelProgress * 100)}%` }"
            />
          </div>
        </div>

        <div
          v-else-if="props.modelState === 'error'"
          class="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-[12px] text-destructive"
        >
          <div class="flex items-start gap-2">
            <CircleExclamationPoint class="mt-0.5 size-4 shrink-0" />
            <div class="space-y-1.5">
              <p class="break-words leading-relaxed">
                {{ props.modelError || t('errModelLoad') }}
              </p>
              <button
                type="button"
                class="underline underline-offset-2 transition hover:opacity-80"
                @click="emit('retryModel')"
              >
                {{ t('sideRetry') }}
              </button>
            </div>
          </div>
        </div>

        <p v-if="hint" class="text-[12px] leading-relaxed text-muted-foreground">
          {{ hint }}
        </p>
      </section>

      <section class="space-y-3">
        <div class="flex items-center justify-between gap-3">
          <div class="min-w-0 space-y-0.5">
            <span class="block text-[12px] text-muted-foreground">{{ t('sideGpu') }}</span>
            <p class="text-[11px] leading-relaxed text-muted-foreground/80">{{ t('sideGpuDesc') }}</p>
          </div>
          <Switch
            :model-value="props.gpuEnabled"
            :disabled="props.busy"
            :aria-label="t('sideGpu')"
            @update:model-value="emit('toggleGpu', $event)"
          />
        </div>
      </section>

      <section class="space-y-4">
        <div class="space-y-1.5">
          <div class="flex items-center justify-between text-[12px]">
            <span class="text-muted-foreground">{{ t('sideFeather') }}</span>
            <span class="tabular text-foreground/80">
              {{ feather === 0 ? t('auto') : `${feather} px` }}
            </span>
          </div>
          <Slider v-model="feather" :min="0" :max="40" :step="1" />
        </div>
      </section>

      <section class="space-y-3">
        <div class="space-y-3">
          <div>
            <span class="mb-[5px] block text-[12px] text-muted-foreground">{{ t('sideFormat') }}</span>
            <Select
              :model-value="outputFormat"
              :options="formatOptions"
              @update:model-value="onFormatChange"
            />
          </div>
          <div v-if="outputFormat !== 'image/png'">
            <span class="mb-[5px] block text-[12px] text-muted-foreground">{{
              t('sideQuality', { quality })
            }}</span>
            <Slider v-model="quality" :min="40" :max="100" :step="1" />
          </div>
        </div>

        <Button
          class="w-full text-[14px]"
          :disabled="!props.hasResult || props.processing || props.busy"
          @click="emit('exportResult')"
        >
          <Download class="size-4" />
          {{ t('sideExportResult') }}
        </Button>
      </section>
    </div>
  </div>
</template>
