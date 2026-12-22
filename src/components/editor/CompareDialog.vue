<script setup lang="ts">
import { t } from '@/lib/i18n';
import { nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { Download } from '@lucide/vue';
import Button from '@/components/ui/Button.vue';
import Dialog from '@/components/ui/Dialog.vue';

const props = defineProps<{
  open: boolean;
  original: ImageBitmap | null;
  result: ImageBitmap | null;
}>();

const emit = defineEmits<{
  'update:open': [value: boolean];
  export: [];
}>();

const frameRef = ref<HTMLDivElement | null>(null);
const canvasRef = ref<HTMLCanvasElement | null>(null);
const split = ref(50);

let resizeObserver: ResizeObserver | null = null;
let rafId = 0;

function scheduleRender() {
  if (rafId) return;
  rafId = requestAnimationFrame(() => {
    rafId = 0;
    render();
  });
}

function render() {
  const canvas = canvasRef.value;
  const frame = frameRef.value;
  const original = props.original;
  const result = props.result;
  if (!canvas || !frame || !original || !result) return;

  const cw = frame.clientWidth;
  const ch = frame.clientHeight;
  if (!cw || !ch) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const pixelW = Math.round(cw * dpr);
  const pixelH = Math.round(ch * dpr);
  if (canvas.width !== pixelW || canvas.height !== pixelH) {
    canvas.width = pixelW;
    canvas.height = pixelH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cw, ch);

  const scale = Math.min(cw / original.width, ch / original.height);
  const dw = original.width * scale;
  const dh = original.height * scale;
  const dx = (cw - dw) / 2;
  const dy = (ch - dh) / 2;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(original, dx, dy, dw, dh);

  const splitX = dx + dw * (split.value / 100);

  ctx.save();
  ctx.beginPath();
  ctx.rect(splitX, dy, dx + dw - splitX, dh);
  ctx.clip();
  ctx.drawImage(result, dx, dy, dw, dh);
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(splitX, dy);
  ctx.lineTo(splitX, dy + dh);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(splitX, dy);
  ctx.lineTo(splitX, dy + dh);
  ctx.stroke();

  const handleY = dy + dh / 2;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(splitX, handleY, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.18)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#111827';
  ctx.font = 'bold 15px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('‹ ›', splitX, handleY + 1);
  ctx.restore();
}

function teardownObserver() {
  resizeObserver?.disconnect();
  resizeObserver = null;
}

watch(
  () => props.open,
  (open) => {
    if (!open) {
      teardownObserver();
      return;
    }
    void nextTick(() => {
      const frame = frameRef.value;
      if (!frame) return;
      resizeObserver?.disconnect();
      resizeObserver = new ResizeObserver(scheduleRender);
      resizeObserver.observe(frame);
      scheduleRender();
    });
  },
);

watch([split, () => props.original, () => props.result], scheduleRender);
watch(split, (value) => {
  const el = canvasRef.value;
  if (el) el.setAttribute('aria-valuenow', String(Math.round(value)));
});

onBeforeUnmount(() => {
  teardownObserver();
  if (rafId) cancelAnimationFrame(rafId);
});
</script>

<template>
  <Dialog
    :open="props.open"
    :title="t('compareTitle')"
    :description="t('compareDescription')"
    class="max-w-4xl"
    @update:open="(value) => emit('update:open', value)"
  >
    <div class="space-y-3">
      <div
        ref="frameRef"
        class="relative h-[54vh] min-h-[260px] w-full overflow-hidden rounded-lg border border-border bg-secondary dark:bg-[oklch(0.13_0.006_260)]"
      >
        <canvas ref="canvasRef" class="block size-full" />
        <span
          class="pointer-events-none absolute top-3 left-3 rounded-full border border-border/50 bg-background/80 px-2.5 py-1 text-[13px] font-medium text-foreground backdrop-blur"
        >
          {{ t('viewOriginal') }}
        </span>
        <span
          class="pointer-events-none absolute top-3 right-3 rounded-full bg-primary/90 px-2.5 py-1 text-[13px] font-medium text-primary-foreground backdrop-blur"
        >
          {{ t('viewResult') }}
        </span>
      </div>

      <input
        v-model.number="split"
        type="range"
        min="0"
        max="100"
        step="0.5"
        class="compare-range w-full"
        :aria-label="t('compareSliderAria')"
      />
    </div>

    <div class="flex flex-wrap items-center justify-end gap-2">
      <Button variant="outline" @click="emit('update:open', false)">
        {{ t('close') }}
      </Button>
      <Button @click="emit('export')">
        <Download class="size-4" />
        {{ t('exportResult') }}
      </Button>
    </div>
  </Dialog>
</template>

<style scoped>
.compare-range {
  -webkit-appearance: none;
  appearance: none;
  height: 6px;
  border-radius: 999px;
  background: var(--muted);
  outline: none;
  cursor: pointer;
}

.compare-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 18px;
  height: 18px;
  border-radius: 999px;
  background: var(--primary);
  border: 2px solid var(--background);
  box-shadow: 0 1px 5px rgb(0 0 0 / 0.25);
}

.compare-range::-moz-range-thumb {
  width: 18px;
  height: 18px;
  border-radius: 999px;
  background: var(--primary);
  border: 2px solid var(--background);
  box-shadow: 0 1px 5px rgb(0 0 0 / 0.25);
}

.compare-range:focus-visible {
  box-shadow: 0 0 0 2px color-mix(in oklch, var(--ring) 60%, transparent);
}
</style>
