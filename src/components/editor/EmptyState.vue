<script setup lang="ts">
import { Cpu, ShieldCheck, Sparkles, CloudUpload } from '@lucide/vue';

const emit = defineEmits<{ pick: [] }>();
</script>

<template>
  <div class="flex h-full w-full items-center justify-center overflow-y-auto p-6">
    <div class="w-full max-w-xl space-y-8 text-center">
      <div class="space-y-3">
        <div
          class="mx-auto flex size-14 items-center justify-center rounded-2xl border border-primary/25 bg-primary/10 text-primary shadow-[0_0_40px_-10px_color-mix(in_oklch,var(--primary)_60%,transparent)]"
        >
          <Sparkles class="size-6" />
        </div>
        <div class="space-y-1.5">
          <h1 class="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
            擦除水印，修复画面
          </h1>
          <p class="mx-auto max-w-md text-sm leading-relaxed text-pretty text-muted-foreground">
            上传图片，涂抹想去掉的区域，LaMa 模型会在浏览器里补全背景。全程本地完成，图片不会离开你的设备。
          </p>
        </div>
      </div>

      <button
        type="button"
        class="group flex w-full flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-primary/50 bg-card/70 px-6 py-10 outline-none transition-all hover:border-primary hover:bg-primary/[0.06] focus-visible:ring-2 focus-visible:ring-ring/60"
        @click="emit('pick')"
      >
        <span
          class="flex size-12 items-center justify-center rounded-xl bg-muted/70 text-muted-foreground transition-colors group-hover:bg-primary/15 group-hover:text-primary"
        >
          <CloudUpload class="size-6" />
        </span>
        <span class="space-y-1">
          <span class="block text-sm font-medium">
            拖拽图片到这里，或
            <span class="text-primary group-hover:underline">点击选择</span>
          </span>
          <span class="block text-xs text-muted-foreground">
            支持 PNG · JPEG · WebP · AVIF，也支持 Ctrl+V 粘贴
          </span>
        </span>
      </button>

      <div class="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
        <span class="inline-flex items-center gap-1.5">
          <ShieldCheck class="size-3.5 text-primary/80" />
          图片不上传
        </span>
        <span class="inline-flex items-center gap-1.5">
          <Cpu class="size-3.5 text-primary/80" />
          WASM 本地推理
        </span>
        <span class="inline-flex items-center gap-1.5">
          <Sparkles class="size-3.5 text-primary/80" />
          画笔 / 矩形蒙版
        </span>
      </div>
    </div>
  </div>
</template>
