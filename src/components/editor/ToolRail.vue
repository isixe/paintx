<script setup lang="ts">
import { t } from '@/lib/i18n';
import { computed, type Component } from 'vue';
import {
  Brush,
  Eraser,
  Hand,
  Maximize2,
  Redo2,
  SquareDashed,
  Trash,
  Undo2,
} from '@lucide/vue';
import LanguageMenu from '@/components/ui/LanguageMenu.vue';
import Tooltip from '@/components/ui/Tooltip.vue';
import { cn } from '@/lib/cn';
import type { ToolMode } from '@/lib/types';

const props = defineProps<{
  tool: ToolMode;
  canUndo: boolean;
  canRedo: boolean;
  hasMask: boolean;
  disabled?: boolean;
}>();

const emit = defineEmits<{
  'update:tool': [value: ToolMode];
  undo: [];
  redo: [];
  clear: [];
  fit: [];
}>();

const tools = computed<{ value: ToolMode; label: string; icon: Component }[]>(() => [
  { value: 'pan', label: t('toolPan'), icon: Hand },
  { value: 'brush', label: t('toolBrush'), icon: Brush },
  { value: 'rect', label: t('toolRect'), icon: SquareDashed },
  { value: 'erase', label: t('toolErase'), icon: Eraser },
]);

const itemClass =
  'relative inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 disabled:pointer-events-none disabled:opacity-35';

const activeClass =
  'bg-primary/15 text-primary shadow-[inset_0_0_0_1px_color-mix(in_oklch,var(--primary)_38%,transparent)] hover:bg-primary/20 hover:text-primary';

function onSelect(value: ToolMode) {
  emit('update:tool', value);
}
</script>

<template>
  <div
    class="pointer-events-auto flex flex-row items-center gap-0.5 rounded-xl border border-border/80 bg-card/90 p-1.5 shadow-xl shadow-black/10 backdrop-blur-xl lg:flex-col dark:shadow-2xl dark:shadow-black/50"
  >
    <Tooltip v-for="item in tools" :key="item.value" :content="item.label" side="left">
      <button
        type="button"
        :aria-pressed="props.tool === item.value"
        :aria-label="item.label"
        :disabled="props.disabled"
        :class="cn(itemClass, props.tool === item.value && activeClass)"
        @click="onSelect(item.value)"
      >
        <component :is="item.icon" class="size-[18px]" />
      </button>
    </Tooltip>

    <span class="mx-1 h-6 w-px bg-border lg:h-px lg:w-6" aria-hidden="true"></span>

    <Tooltip :content="t('undoTooltip')" side="left">
      <button
        type="button"
        :aria-label="t('undo')"
        :disabled="!props.canUndo || props.disabled"
        :class="itemClass"
        @click="emit('undo')"
      >
        <Undo2 class="size-[18px]" />
      </button>
    </Tooltip>

    <Tooltip :content="t('redoTooltip')" side="left">
      <button
        type="button"
        :aria-label="t('redo')"
        :disabled="!props.canRedo || props.disabled"
        :class="itemClass"
        @click="emit('redo')"
      >
        <Redo2 class="size-[18px]" />
      </button>
    </Tooltip>

    <Tooltip :content="t('clearMask')" side="left">
      <button
        type="button"
        :aria-label="t('clearMask')"
        :disabled="!props.hasMask || props.disabled"
        :class="cn(itemClass, 'hover:text-destructive')"
        @click="emit('clear')"
      >
        <Trash class="size-[18px]" />
      </button>
    </Tooltip>

    <span class="mx-1 h-6 w-px bg-border lg:h-px lg:w-6" aria-hidden="true"></span>

    <Tooltip :content="t('fitView')" side="left">
      <button
        type="button"
        :aria-label="t('fitView')"
        :disabled="props.disabled"
        :class="itemClass"
        @click="emit('fit')"
      >
        <Maximize2 class="size-[18px]" />
      </button>
    </Tooltip>

    <span class="mx-1 h-6 w-px bg-border lg:h-px lg:w-6" aria-hidden="true"></span>

    <LanguageMenu side="right" align="center" :trigger-class="itemClass" />
  </div>
</template>
