<script setup lang="ts">
import type { Component } from 'vue';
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

const tools: { value: ToolMode; label: string; icon: Component }[] = [
  { value: 'pan', label: '平移视图', icon: Hand },
  { value: 'brush', label: '画笔 · 涂抹要修复的区域', icon: Brush },
  { value: 'rect', label: '矩形 · 框选整块水印', icon: SquareDashed },
  { value: 'erase', label: '橡皮擦 · 从蒙版中减去', icon: Eraser },
];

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

    <Tooltip content="撤销 · Ctrl+Z" side="left">
      <button
        type="button"
        aria-label="撤销"
        :disabled="!props.canUndo || props.disabled"
        :class="itemClass"
        @click="emit('undo')"
      >
        <Undo2 class="size-[18px]" />
      </button>
    </Tooltip>

    <Tooltip content="重做 · Ctrl+Shift+Z" side="left">
      <button
        type="button"
        aria-label="重做"
        :disabled="!props.canRedo || props.disabled"
        :class="itemClass"
        @click="emit('redo')"
      >
        <Redo2 class="size-[18px]" />
      </button>
    </Tooltip>

    <Tooltip content="清空蒙版" side="left">
      <button
        type="button"
        aria-label="清空蒙版"
        :disabled="!props.hasMask || props.disabled"
        :class="cn(itemClass, 'hover:text-destructive')"
        @click="emit('clear')"
      >
        <Trash class="size-[18px]" />
      </button>
    </Tooltip>

    <span class="mx-1 h-6 w-px bg-border lg:h-px lg:w-6" aria-hidden="true"></span>

    <Tooltip content="适应窗口" side="left">
      <button
        type="button"
        aria-label="适应窗口"
        :disabled="props.disabled"
        :class="itemClass"
        @click="emit('fit')"
      >
        <Maximize2 class="size-[18px]" />
      </button>
    </Tooltip>
  </div>
</template>
