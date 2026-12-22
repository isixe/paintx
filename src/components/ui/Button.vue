<script setup lang="ts">
import type { HTMLAttributes } from 'vue';
import { cn } from '@/lib/cn';
import { buttonVariants, type ButtonVariants } from './button-variants';

const props = withDefaults(
  defineProps<{
    variant?: ButtonVariants['variant'];
    size?: ButtonVariants['size'];
    class?: HTMLAttributes['class'];
    type?: 'button' | 'submit' | 'reset';
    disabled?: boolean;
    title?: string;
  }>(),
  {
    variant: 'default',
    size: 'default',
    type: 'button',
    class: undefined,
    title: undefined,
  },
);
</script>

<template>
  <button
    :type="props.type"
    :disabled="props.disabled"
    :title="props.title"
    :class="cn(buttonVariants({ variant: props.variant, size: props.size }), props.class)"
  >
    <slot />
  </button>
</template>
