<script setup lang="ts">
import { t } from '@/lib/i18n';
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from 'reka-ui';
import { X } from '@lucide/vue';
import { cn } from '@/lib/cn';

const props = defineProps<{
  open: boolean;
  title: string;
  description?: string;
  class?: string;
}>();

const emit = defineEmits<{ 'update:open': [value: boolean] }>();
</script>

<template>
  <DialogRoot :open="props.open" @update:open="(value) => emit('update:open', value)">
    <DialogPortal>
      <DialogOverlay
        class="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm data-[state=closed]:animate-out data-[state=open]:animate-in data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 dark:bg-black/65"
      />
      <DialogContent
        :class="
          cn(
            'fixed top-1/2 left-1/2 z-50 grid max-h-[92dvh] w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto rounded-xl border border-border bg-card p-6 shadow-2xl outline-none duration-200 data-[state=closed]:animate-out data-[state=open]:animate-in data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95',
            props.class,
          )
        "
      >
        <div class="flex flex-col gap-1.5 pr-8">
          <DialogTitle class="text-base font-semibold tracking-tight">
            {{ props.title }}
          </DialogTitle>
          <DialogDescription v-if="props.description" class="text-sm leading-relaxed text-muted-foreground">
            {{ props.description }}
          </DialogDescription>
        </div>
        <slot />
        <DialogClose
          class="absolute top-4 right-4 inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
          :aria-label="t('close')"
        >
          <X class="size-4" />
        </DialogClose>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
