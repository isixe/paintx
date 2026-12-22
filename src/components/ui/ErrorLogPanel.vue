<script setup lang="ts">
import { t } from '@/lib/i18n';
import { ref, watch } from 'vue';
import { Check, CircleExclamationPoint, Copy, X } from '@lucide/vue';

const props = defineProps<{
  log: string | null;
}>();

const emit = defineEmits<{
  close: [];
}>();

const copied = ref(false);

watch(
  () => props.log,
  () => {
    copied.value = false;
  },
);

async function copyLog() {
  if (!props.log) return;
  try {
    await navigator.clipboard.writeText(props.log);
    copied.value = true;
    window.setTimeout(() => {
      copied.value = false;
    }, 1800);
  } catch (error) {
    console.warn(t('warnCopyLog'), error);
  }
}
</script>

<template>
  <Transition
    enter-active-class="transition duration-200 ease-out"
    enter-from-class="translate-y-3 opacity-0"
    enter-to-class="translate-y-0 opacity-100"
    leave-active-class="transition duration-150 ease-in"
    leave-from-class="opacity-100"
    leave-to-class="translate-y-2 opacity-0"
  >
    <section
      v-if="log"
      role="alert"
      aria-live="assertive"
      class="fixed bottom-4 left-4 z-[95] w-[calc(100vw-2rem)] max-w-xl overflow-hidden rounded-xl border border-destructive/40 bg-card/95 shadow-2xl backdrop-blur-xl"
    >
      <header class="flex items-center justify-between gap-3 border-b border-border/70 px-3.5 py-2.5">
        <div class="flex items-center gap-2 text-xs font-medium text-destructive">
          <CircleExclamationPoint class="size-4 shrink-0" />
          {{ t('errorLogTitle') }}
        </div>
        <div class="flex items-center gap-1.5">
          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[13px] text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
            @click="copyLog"
          >
            <Check v-if="copied" class="size-3.5 text-success" />
            <Copy v-else class="size-3.5" />
            {{ copied ? t('copied') : t('copyLog') }}
          </button>
          <button
            type="button"
            class="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
            :aria-label="t('closeErrorLog')"
            @click="emit('close')"
          >
            <X class="size-4" />
          </button>
        </div>
      </header>
      <pre
        class="max-h-52 overflow-auto p-3.5 font-mono text-[13px] leading-relaxed break-words whitespace-pre-wrap text-destructive"
        >{{ log }}</pre>
    </section>
  </Transition>
</template>
