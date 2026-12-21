<script setup lang="ts">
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

const formatOptions = [
  { value: 'image/png', label: 'PNG · 无损' },
  { value: 'image/jpeg', label: 'JPEG · 更小' },
  { value: 'image/webp', label: 'WebP · 高效' },
];

const currentModel = computed(() => getModelById(props.selectedModel));
const modelOptions = MODELS.map((model) => ({ value: model.id, label: model.label }));

const badge = computed(() => {
  switch (props.modelState) {
    case 'ready':
      return { text: '模型就绪', variant: 'success' as const };
    case 'loading':
      return { text: '加载中', variant: 'warning' as const };
    case 'error':
      return { text: '加载失败', variant: 'destructive' as const };
    default:
      return { text: '未加载', variant: 'outline' as const };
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
    return props.stage === 'inference' ? '正在修复…' : '准备中…';
  }
  if (props.viewingOriginal) return '正在查看原图';
  if (props.modelState === 'loading') return '模型加载中…';
  return '开始修复';
});

const hint = computed(() => {
  if (!props.hasSource) return '先导入一张图片，再开始涂抹。';
  if (props.viewingOriginal) return '当前显示原图，切回“修复后”后可继续涂抹和修复。';
  if (props.modelState === 'loading') return `首次使用需要下载约 ${formatBytes(currentModel.value.expectedBytes)} 的模型，之后会从浏览器缓存秒开。`;
  if (props.modelState === 'error') return '模型加载失败，可在设置页面中重试或更换来源。';
  if (props.processing) return '正在本地推理，期间可以先看画布上的进度提示。';
  if (!props.hasMask) return '用画笔或矩形在图片上涂抹水印、文字或多余物体。';
  return '蒙版已就绪，点击上方按钮在浏览器内完成修复。';
});

function onFormatChange(value: string) {
  outputFormat.value = value as OutputFormat;
}
</script>

<template>
  <div class="flex h-full flex-col bg-card/30">
    <div class="flex-1 space-y-6 overflow-y-auto p-4">
      <section class="space-y-3">
        <div class="flex items-center justify-between">
          <h2 class="text-[11px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
            修复
          </h2>
          <Badge :variant="badge.variant">{{ badge.text }}</Badge>
        </div>

        <div class="space-y-1.5">
          <span class="text-xs text-muted-foreground">修复模型</span>
          <Select
            :model-value="selectedModel"
            :options="modelOptions"
            :disabled="props.processing"
            @update:model-value="emit('selectModel', $event)"
          />
          <p class="text-[11px] leading-relaxed text-muted-foreground">
            {{ currentModel.description }} · {{ formatBytes(currentModel.expectedBytes) }}
          </p>
        </div>

        <Button
          class="w-full"
          :disabled="processDisabled"
          @click="emit('process')"
        >
          <LoaderCircle v-if="props.processing" class="size-4 animate-spin" />
          <Sparkles v-else class="size-4" />
          {{ processLabel }}
        </Button>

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
              <p class="break-words leading-relaxed">{{ props.modelError || '模型加载失败' }}</p>
              <button
                type="button"
                class="underline underline-offset-2 transition hover:opacity-80"
                @click="emit('retryModel')"
              >
                重试加载
              </button>
            </div>
          </div>
        </div>

        <p class="text-xs leading-relaxed text-muted-foreground">{{ hint }}</p>

        <div
          v-if="props.lastInferenceMs"
          class="flex items-center justify-between rounded-md bg-muted/50 px-2.5 py-1.5 text-xs text-muted-foreground"
        >
          <span>上次推理耗时</span>
          <span class="tabular text-foreground/85">
            {{ (props.lastInferenceMs / 1000).toFixed(1) }} s
          </span>
        </div>
      </section>

      <div class="h-px bg-border"></div>

      <section class="space-y-4">
        <h2 class="text-[11px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
          蒙版与笔刷
        </h2>

        <div class="space-y-1.5">
          <div class="flex items-center justify-between text-sm">
            <span class="text-muted-foreground">笔刷大小</span>
            <span class="tabular text-xs text-foreground/80">{{ brushSize }} px</span>
          </div>
          <Slider v-model="brushSize" :min="4" :max="240" :step="1" />
        </div>

        <div class="space-y-1.5">
          <div class="flex items-center justify-between text-sm">
            <span class="text-muted-foreground">边缘羽化</span>
            <span class="tabular text-xs text-foreground/80">
              {{ feather === 0 ? '自动' : `${feather} px` }}
            </span>
          </div>
          <Slider v-model="feather" :min="0" :max="40" :step="1" />
        </div>

        <label class="flex cursor-pointer items-center justify-between text-sm">
          <span class="flex items-center gap-2 text-muted-foreground">
            <component :is="maskVisible ? Eye : EyeOff" class="size-3.5" />
            显示蒙版遮罩
          </span>
          <Switch v-model="maskVisible" />
        </label>

        <Button
          variant="outline"
          size="sm"
          class="w-full"
          :disabled="!props.hasMask || props.processing"
          @click="emit('clearMask')"
        >
          <Trash class="size-3.5" />
          清空蒙版
        </Button>
      </section>

      <div class="h-px bg-border"></div>

      <section class="space-y-3">
        <h2 class="text-[11px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
          导出
        </h2>

        <div class="space-y-3">
          <div class="space-y-1.5">
            <span class="text-xs text-muted-foreground">格式</span>
            <Select
              :model-value="outputFormat"
              :options="formatOptions"
              @update:model-value="onFormatChange"
            />
          </div>
          <div v-if="outputFormat !== 'image/png'" class="space-y-1">
            <span class="text-xs text-muted-foreground">质量 · {{ quality }}%</span>
            <Slider v-model="quality" :min="40" :max="100" :step="1" />
          </div>
        </div>

        <Button
          class="w-full"
          :disabled="!props.hasResult || props.processing"
          @click="emit('exportResult')"
        >
          <Download class="size-4" />
          导出结果
        </Button>
      </section>
    </div>
  </div>
</template>
