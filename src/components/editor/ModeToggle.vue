<script setup lang="ts">
import { computed, ref, type Component } from 'vue';
import { Brush, ChevronDown, ChevronUp, Droplets, ScanText, WandSparkles } from '@lucide/vue';
import { t } from '@/lib/i18n';
import type { EditMode } from '@/lib/types';

const props = defineProps<{
  modelValue: EditMode;
  disabled?: boolean;
  /** Flush against the top edge of the image area (desktop floating variant). */
  attached?: boolean;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: EditMode];
}>();

const collapsed = ref(false);

const modes = computed<{ value: EditMode; label: string; icon: Component }[]>(() => [
  { value: 'paint', label: t('modePaint'), icon: Brush },
  { value: 'region', label: t('modeRegion'), icon: WandSparkles },
  { value: 'watermark', label: t('modeWatermark'), icon: Droplets },
  { value: 'text', label: t('modeText'), icon: ScanText },
]);

const panelClass = computed(() =>
  props.attached
    ? 'mt-2 rounded-lg border border-border/80 bg-card/90 shadow-xl backdrop-blur-xl'
    : 'rounded-lg bg-transparent shadow-none backdrop-blur-none lg:bg-card/90 lg:shadow-xl lg:backdrop-blur-xl',
);

const collapsedClass = computed(() =>
  props.attached
    ? 'h-4 min-w-9 rounded-b-lg border-x border-b border-border/60 bg-card/55 shadow-sm backdrop-blur-md'
    : 'h-4 min-w-9 rounded-full border border-border/80 bg-card/90 shadow-sm',
);

function onSelect(value: EditMode) {
  if (value === props.modelValue) return;
  emit('update:modelValue', value);
}
</script>

<template>
  <div class="flex max-w-full flex-col items-center">
    <div
      v-if="!collapsed || !attached"
      class="flex max-w-full items-center gap-0.5 overflow-x-auto p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      :class="panelClass"
      role="group"
      :aria-label="t('editMode')"
    >
      <button
        v-for="mode in modes"
        :key="mode.value"
        type="button"
        class="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:pointer-events-none disabled:opacity-50"
        :class="
          props.modelValue === mode.value
            ? 'text-primary shadow-[inset_0_0_0_1px_color-mix(in_oklch,var(--primary)_38%,transparent)] hover:text-primary lg:bg-primary/15 lg:hover:bg-primary/20'
            : 'text-muted-foreground hover:text-foreground'
        "
        :aria-pressed="props.modelValue === mode.value"
        :disabled="props.disabled"
        @click="onSelect(mode.value)"
      >
        <component :is="mode.icon" class="size-3.5" />
        <span>{{ mode.label }}</span>
      </button>
      <button
        v-if="attached"
        type="button"
        class="inline-flex h-7 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
        :aria-label="t('modeCollapse')"
        :aria-expanded="true"
        @click="collapsed = true"
      >
        <ChevronUp class="size-3.5" />
      </button>
    </div>
    <button
      v-else
      type="button"
      class="inline-flex cursor-pointer items-center justify-center text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
      :class="collapsedClass"
      :aria-label="t('modeExpand')"
      :aria-expanded="false"
      @click="collapsed = false"
    >
      <ChevronDown class="size-3" />
    </button>
  </div>
</template>
