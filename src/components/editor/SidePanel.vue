<script setup lang="ts">
import { t } from '@/lib/i18n';
import { computed } from 'vue';
import {
  CircleExclamationPoint,
  Download,
  LoaderCircle,
  Sparkles,
  Trash,
} from '@lucide/vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Select from '@/components/ui/Select.vue';
import Slider from '@/components/ui/Slider.vue';
import { MODELS, getModelById } from '@/lib/config';
import { formatBytes } from '@/lib/image';
import type { ModelStatus, OutputFormat } from '@/lib/types';

const props = defineProps<{
  hasSource: boolean;
  hasMask: boolean;
  hasResult: boolean;
  viewingOriginal: boolean;
  processing: boolean;
  stage: 'prepare' | 'inference' | null;
  selectedModel: string;
  modelState: ModelStatus['state'];
  modelError: string | null;
  modelProgress: number;
  modelProgressLabel: string;
  lastInferenceMs: number | null;
}>();

const emit = defineEmits<{
  process: [];
  exportResult: [];
  selectModel: [id: string];
  retryModel: [];
  clearMask: [];
}>();

const brushSize = defineModel<number>('brushSize', { required: true });
const feather = defineModel<number>('feather', { required: true });
const outputFormat = defineModel<string>('outputFormat', { required: true });
const quality = defineModel<number>('quality', { required: true });

const formatOptions = computed(() => [
  { value: 'image/png', label: t('formatPng') },
  { value: 'image/jpeg', label: t('formatJpeg') },
  { value: 'image/webp', label: t('formatWebp') },
]);

const currentModel = computed(() => getModelById(props.selectedModel));
const modelOptions = MODELS.map((model) => ({ value: model.id, label: model.label }));
const modelDescription = computed(() =>
  currentModel.value.id === 'lama-512-fp16' ? t('modelDescFp16') : t('modelDescInt8'),
);

const badge = computed(() => {
  switch (props.modelState) {
    case 'ready':
      return { text: t('badgeReady'), variant: 'success' as const };
    case 'loading':
      return { text: t('badgeLoading'), variant: 'warning' as const };
    case 'error':
      return { text: t('badgeError'), variant: 'destructive' as const };
    default:
      return { text: t('badgeIdle'), variant: 'outline' as const };
  }
});

const processDisabled = computed(
  () =>
    !props.hasSource ||
    props.processing ||
    props.viewingOriginal ||
    props.modelState !== 'ready',
);

const processLabel = computed(() => {
  if (props.processing) {
    return props.stage === 'inference' ? t('processInpainting') : t('processPreparing');
  }
  if (props.viewingOriginal) return t('processViewingOriginal');
  if (props.modelState === 'loading') return t('processModelLoading');
  return t('processStart');
});

const hint = computed(() => {
  if (!props.hasSource) return t('hintNoSource');
  if (props.viewingOriginal) return t('hintOriginal');
  if (props.modelState === 'loading') {
    return t('hintLoading', { size: formatBytes(currentModel.value.expectedBytes) });
  }
  if (props.modelState === 'error') return t('hintError');
  if (props.processing) return t('hintProcessing');
  if (!props.hasMask) return t('hintNoMask');
  return t('hintReady');
});

function onFormatChange(value: string) {
  outputFormat.value = value as OutputFormat;
}
</script>

<template>
  <div class="flex h-full flex-col bg-card/30">
    <div class="flex shrink-0 items-center gap-2 border-b border-border/70 bg-card/40 p-3">
      <Button
        class="min-w-0 flex-1"
        :disabled="processDisabled"
        @click="emit('process')"
      >
        <LoaderCircle v-if="props.processing" class="size-4 animate-spin" />
        <Sparkles v-else class="size-4" />
        <span class="truncate">{{ processLabel }}</span>
      </Button>
      <Button
        variant="outline"
        class="shrink-0"
        :disabled="!props.hasMask || props.processing"
        @click="emit('clearMask')"
      >
        <Trash class="size-3.5" />
        {{ t('clearMask') }}
      </Button>
    </div>

    <div class="flex-1 space-y-6 overflow-y-auto p-4">
      <section class="space-y-3">
        <div class="flex items-center justify-between">
          <h2 class="text-[11px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
            {{ t('sideRepair') }}
          </h2>
          <Badge :variant="badge.variant">{{ badge.text }}</Badge>
        </div>

        <div class="space-y-1.5">
          <span class="text-xs text-muted-foreground">{{ t('sideModel') }}</span>
          <Select
            :model-value="selectedModel"
            :options="modelOptions"
            :disabled="props.processing"
            @update:model-value="emit('selectModel', $event)"
          />
          <p class="text-[11px] leading-relaxed text-muted-foreground">
            {{ modelDescription }} · {{ formatBytes(currentModel.expectedBytes) }}
          </p>
        </div>

        <div v-if="props.modelState === 'loading'" class="space-y-1.5">
          <div class="flex items-center justify-between text-xs text-muted-foreground">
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
          class="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive"
        >
          <div class="flex items-start gap-2">
            <CircleExclamationPoint class="mt-0.5 size-4 shrink-0" />
            <div class="space-y-1.5">
              <p class="break-words leading-relaxed">{{ props.modelError || t('errModelLoad') }}</p>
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

        <p class="text-xs leading-relaxed text-muted-foreground">{{ hint }}</p>

        <div
          v-if="props.lastInferenceMs"
          class="flex items-center justify-between rounded-md bg-muted/50 px-2.5 py-1.5 text-xs text-muted-foreground"
        >
          <span>{{ t('sideLastInference') }}</span>
          <span class="tabular text-foreground/85">
            {{ (props.lastInferenceMs / 1000).toFixed(1) }} s
          </span>
        </div>
      </section>

      <div class="h-px bg-border"></div>

      <section class="space-y-4">
        <h2 class="text-[11px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
          {{ t('sideMaskBrush') }}
        </h2>

        <div class="space-y-1.5">
          <div class="flex items-center justify-between text-sm">
            <span class="text-muted-foreground">{{ t('sideBrushSize') }}</span>
            <span class="tabular text-xs text-foreground/80">{{ brushSize }} px</span>
          </div>
          <Slider v-model="brushSize" :min="4" :max="240" :step="1" />
        </div>

        <div class="space-y-1.5">
          <div class="flex items-center justify-between text-sm">
            <span class="text-muted-foreground">{{ t('sideFeather') }}</span>
            <span class="tabular text-xs text-foreground/80">
              {{ feather === 0 ? t('auto') : `${feather} px` }}
            </span>
          </div>
          <Slider v-model="feather" :min="0" :max="40" :step="1" />
        </div>
      </section>

      <div class="h-px bg-border"></div>

      <section class="space-y-3">
        <h2 class="text-[11px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
          {{ t('sideExport') }}
        </h2>

        <div class="space-y-3">
          <div class="space-y-1.5">
            <span class="text-xs text-muted-foreground">{{ t('sideFormat') }}</span>
            <Select
              :model-value="outputFormat"
              :options="formatOptions"
              @update:model-value="onFormatChange"
            />
          </div>
          <div v-if="outputFormat !== 'image/png'" class="space-y-1">
            <span class="text-xs text-muted-foreground">{{ t('sideQuality', { quality }) }}</span>
            <Slider v-model="quality" :min="40" :max="100" :step="1" />
          </div>
        </div>

        <Button
          class="w-full"
          :disabled="!props.hasResult || props.processing"
          @click="emit('exportResult')"
        >
          <Download class="size-4" />
          {{ t('sideExportResult') }}
        </Button>
      </section>
    </div>
  </div>
</template>
