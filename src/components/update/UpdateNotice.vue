<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Download, Sparkles, X } from '@lucide/vue';
import { t } from '@/lib/i18n';
import {
  availableUpdate,
  checkForUpdate,
  checkUpdatesOnStartup,
  initCheckUpdatesOnStartup,
  isDesktopApp,
  type UpdateInfo,
} from '@/lib/update-check';

const visible = ref(false);
const updateInfo = ref<UpdateInfo | null>(null);

onMounted(async () => {
  if (!isDesktopApp()) return;
  initCheckUpdatesOnStartup();
  if (!checkUpdatesOnStartup.value) return;

  try {
    const info = await checkForUpdate();
    if (info) {
      updateInfo.value = info;
      availableUpdate.value = info;
      visible.value = true;
    }
  } catch {
    // Update checks are best-effort and stay silent when offline or rate-limited.
  }
});

function close() {
  visible.value = false;
}
</script>

<template>
  <div
    v-if="visible && updateInfo"
    class="pointer-events-none fixed bottom-4 right-4 z-[100] sm:bottom-6 sm:right-6"
  >
    <div
      class="pointer-events-auto w-[calc(100vw-2rem)] max-w-sm rounded-2xl border border-border bg-card/95 p-4 shadow-2xl backdrop-blur-xl"
      role="status"
    >
      <div class="flex items-start gap-3">
        <span class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Sparkles class="size-4" />
        </span>
        <div class="min-w-0 flex-1">
          <p class="text-[14px] font-medium leading-tight">
            {{ t('updateNoticeTitle') }}
          </p>
          <p class="mt-1 text-[12px] leading-relaxed text-muted-foreground">
            {{ t('updateNoticeDescription', { version: updateInfo.latestVersion }) }}
          </p>
          <a
            :href="updateInfo.releaseUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-border bg-background/70 px-2.5 py-1.5 text-[12px] transition hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
            @click="close"
          >
            <Download class="size-3.5" />
            {{ t('updateNoticeAction') }}
          </a>
        </div>
        <button
          type="button"
          class="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
          :title="t('updateNoticeClose')"
          :aria-label="t('updateNoticeClose')"
          @click="close"
        >
          <X class="size-3.5" />
        </button>
      </div>
    </div>
  </div>
</template>
