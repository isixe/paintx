<script setup lang="ts">
import { t } from '@/lib/i18n';
import { Cpu, ShieldCheck, Sparkles, CloudUpload } from '@lucide/vue';

const emit = defineEmits<{ pick: [] }>();

const bgUrl = `${import.meta.env.BASE_URL}images/page/bg.jpg`;
const bgStyle = { backgroundImage: `url('${bgUrl}')` };
</script>

<template>
  <div
    class="relative flex h-full w-full items-center justify-center overflow-y-auto bg-cover bg-center p-6"
    :style="bgStyle"
  >
    <div class="absolute inset-0 bg-background/60 backdrop-blur-[2px]" aria-hidden="true"></div>
    <div class="relative w-full max-w-xl space-y-8 text-center">
      <div class="space-y-3">
        <div class="space-y-1.5">
          <h1 class="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
            {{ t('emptyTitle') }}
          </h1>
          <p class="mx-auto max-w-md text-sm leading-relaxed text-pretty text-muted-foreground">
            {{ t('emptyDescription') }}
          </p>
        </div>
      </div>

      <button
        type="button"
        class="group flex w-full flex-col items-center gap-3 rounded-[15px] border-2 border-dashed border-primary/50 bg-card/70 px-6 py-10 outline-none transition-all hover:border-primary hover:bg-primary/[0.06] focus-visible:ring-2 focus-visible:ring-ring/60"
        @click="emit('pick')"
      >
        <span
          class="flex size-12 items-center justify-center rounded-xl bg-muted/70 text-muted-foreground transition-colors group-hover:bg-primary/15 group-hover:text-primary"
        >
          <CloudUpload class="size-6" />
        </span>
        <span class="space-y-1">
          <span class="block text-sm font-medium">
            {{ t('emptyDropPrefix') }}
            <span class="text-primary">{{ t('emptyDropAction') }}</span>
          </span>
          <span class="block text-xs text-muted-foreground">
            {{ t('emptyFormats') }}
          </span>
        </span>
      </button>

      <div class="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
        <span class="inline-flex items-center gap-1.5">
          <ShieldCheck class="size-3.5 text-primary/80" />
          {{ t('emptyFeatureLocal') }}
        </span>
        <span class="inline-flex items-center gap-1.5">
          <Cpu class="size-3.5 text-primary/80" />
          {{ t('emptyFeatureWasm') }}
        </span>
        <span class="inline-flex items-center gap-1.5">
          <Sparkles class="size-3.5 text-primary/80" />
          {{ t('emptyFeatureMask') }}
        </span>
      </div>
    </div>
  </div>
</template>
