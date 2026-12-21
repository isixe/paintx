<script setup lang="ts">
import { SliderRange, SliderRoot, SliderThumb, SliderTrack } from 'reka-ui';

const props = withDefaults(
  defineProps<{
    modelValue: number;
    min?: number;
    max?: number;
    step?: number;
    disabled?: boolean;
  }>(),
  { min: 0, max: 100, step: 1 },
);

const emit = defineEmits<{ 'update:modelValue': [value: number] }>();

function onUpdate(value: number | number[]) {
  const next = Array.isArray(value) ? value[0] : value;
  emit('update:modelValue', next);
}
</script>

<template>
  <SliderRoot
    :model-value="[props.modelValue]"
    :min="props.min"
    :max="props.max"
    :step="props.step"
    :disabled="props.disabled"
    class="relative flex w-full touch-none select-none items-center py-2 data-[disabled]:opacity-50"
    @update:model-value="onUpdate"
  >
    <SliderTrack class="relative h-1.5 w-full grow overflow-hidden rounded-full bg-muted">
      <SliderRange class="absolute h-full rounded-full bg-primary" />
    </SliderTrack>
    <SliderThumb
      class="block size-4 rounded-full border border-primary/70 bg-background shadow-sm transition-transform outline-none hover:scale-110 focus-visible:ring-2 focus-visible:ring-ring/60"
    />
  </SliderRoot>
</template>
