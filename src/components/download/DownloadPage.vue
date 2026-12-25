<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import {
  ArrowLeft,
  CircleExclamationPoint,
  Download,
  ExternalLink,
  LoaderCircle,
  RefreshCw,
} from '@lucide/vue';
import AppHeader from '@/components/AppHeader.vue';
import { buttonVariants } from '@/components/ui/button-variants';
import { cn } from '@/lib/cn';
import { formatBytes } from '@/lib/image';
import { initLocale, t, locale } from '@/lib/i18n';
import { initTheme } from '@/lib/theme';

type AssetPlatform = 'windows' | 'linux' | 'macos';

interface GithubAsset {
  name: string;
  browser_download_url: string;
  size: number;
}

interface GithubRelease {
  html_url: string;
  tag_name: string;
  name: string | null;
  body: string | null;
  published_at: string | null;
  assets: GithubAsset[];
}

const status = ref<'loading' | 'ready' | 'error'>('loading');
const release = ref<GithubRelease | null>(null);
const errorMessage = ref<string | null>(null);
const currentPlatform = detectPlatform();

let loadToken = 0;
let controller: AbortController | null = null;

const assetGroups = computed(() =>
  [
    {
      platform: 'windows' as AssetPlatform,
      label: 'Windows',
      description: t('downloadWindowsDescription'),
      assets: assetsFor('windows'),
    },
    {
      platform: 'linux' as AssetPlatform,
      label: 'Linux',
      description: t('downloadLinuxDescription'),
      assets: assetsFor('linux'),
    },
    {
      platform: 'macos' as AssetPlatform,
      label: 'macOS',
      description: t('downloadMacosDescription'),
      assets: assetsFor('macos'),
    },
  ].filter((group) => group.assets.length > 0),
);

const hasDownloads = computed(() => assetGroups.value.length > 0);
const recommendedAsset = computed(() => {
  if (!release.value || !currentPlatform) return null;
  const assets = assetsFor(currentPlatform);
  if (!assets.length) return null;
  if (currentPlatform === 'windows') {
    return (
      assets.find((asset) => /setup/i.test(asset.name)) ??
      assets.find((asset) => !/portable/i.test(asset.name)) ??
      assets[0]
    );
  }
  if (currentPlatform === 'linux') {
    return assets.find((asset) => /\.AppImage$/i.test(asset.name)) ?? assets[0];
  }
  if (currentPlatform === 'macos') {
    return assets.find((asset) => /arm64/i.test(asset.name)) ?? assets[0];
  }
  return assets[0];
});
const releaseNotes = computed(() => release.value?.body?.trim() ?? '');

function cleanInlineMarkdown(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1');
}

interface ReleaseNoteBlock {
  kind: 'heading' | 'bullet' | 'note' | 'text';
  text: string;
}

const releaseNoteBlocks = computed<ReleaseNoteBlock[]>(() => {
  if (!releaseNotes.value) return [];
  const blocks: ReleaseNoteBlock[] = [];
  for (const rawLine of releaseNotes.value.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('# ')) continue;
    const heading = line.match(/^#{2,6}\s+(.*)$/);
    if (heading) {
      blocks.push({ kind: 'heading', text: cleanInlineMarkdown(heading[1]) });
      continue;
    }
    const bullet = line.match(/^[-*+]\s+(.*)$/);
    if (bullet) {
      blocks.push({ kind: 'bullet', text: cleanInlineMarkdown(bullet[1]) });
      continue;
    }
    const note = line.match(/^>\s?(.*)$/);
    if (note) {
      blocks.push({ kind: 'note', text: cleanInlineMarkdown(note[1]) });
      continue;
    }
    blocks.push({ kind: 'text', text: cleanInlineMarkdown(line) });
  }
  return blocks;
});

const publishedAt = computed(() => {
  if (!release.value?.published_at) return null;
  try {
    return new Intl.DateTimeFormat(locale.value === 'zh' ? 'zh-CN' : 'en-US', {
      dateStyle: 'medium',
    }).format(new Date(release.value.published_at));
  } catch {
    return null;
  }
});

function detectPlatform(): AssetPlatform | null {
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes('windows')) return 'windows';
  if (ua.includes('mac os') || ua.includes('macintosh')) return 'macos';
  if (ua.includes('linux') || ua.includes('x11')) return 'linux';
  return null;
}

function assetsFor(platform: AssetPlatform): GithubAsset[] {
  if (!release.value) return [];
  return release.value.assets.filter((asset) => assetPlatform(asset.name) === platform);
}

function assetPlatform(name: string): AssetPlatform | null {
  if (/\.exe$/i.test(name)) return 'windows';
  if (/\.AppImage$|\.deb$/i.test(name)) return 'linux';
  if (/\.dmg$/i.test(name)) return 'macos';
  return null;
}

async function loadRelease() {
  const token = ++loadToken;
  controller?.abort();
  controller = new AbortController();
  status.value = 'loading';
  errorMessage.value = null;

  try {
    const response = await fetch('https://api.github.com/repos/isixe/paintx/releases/latest', {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`GitHub API ${response.status}`);
    const data = (await response.json()) as GithubRelease;
    if (token !== loadToken) return;
    release.value = data;
    status.value = 'ready';
  } catch (error) {
    if (token !== loadToken || controller.signal.aborted) return;
    status.value = 'error';
    errorMessage.value = error instanceof Error ? error.message : String(error);
  }
}

onMounted(() => {
  initTheme();
  initLocale();
  void loadRelease();
});

onBeforeUnmount(() => {
  loadToken += 1;
  controller?.abort();
  controller = null;
});
</script>

<template>
  <div class="flex h-dvh flex-col overflow-hidden bg-background text-foreground">
    <AppHeader>
      <template #leading>
        <a
          href="/"
          class="inline-flex size-8 items-center justify-center gap-1.5 rounded-full border border-border bg-card/60 text-[12px] text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none sm:w-auto sm:px-3"
          :title="t('backToEditor')"
          :aria-label="t('backToEditor')"
        >
          <ArrowLeft class="size-4" />
          <span class="hidden sm:inline">{{ t('backToEditor') }}</span>
        </a>
      </template>
    </AppHeader>

    <main class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto w-full max-w-5xl p-4 sm:p-6 lg:p-8">
        <header class="mb-6 space-y-1.5">
          <h1 class="text-[20px] font-semibold tracking-tight">
            {{ t('downloadTitle') }}
          </h1>
          <p class="max-w-2xl text-[12px] leading-relaxed text-muted-foreground">
            {{ t('downloadDescription') }}
          </p>
        </header>

        <div v-if="status === 'loading'" class="flex items-center justify-center py-16 text-muted-foreground">
          <LoaderCircle class="size-5 animate-spin" />
          <span class="ml-2 text-[13px]">{{ t('downloadLoading') }}</span>
        </div>

        <div v-else-if="status === 'error'" class="py-16 text-center">
          <CircleExclamationPoint class="mx-auto size-6 text-destructive" />
          <p class="mt-2 text-[14px]">{{ t('downloadLoadFailed') }}</p>
          <p v-if="errorMessage" class="mt-1 text-[12px] text-muted-foreground">{{ errorMessage }}</p>
          <button
            type="button"
            :class="cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'mt-4 gap-1.5')"
            @click="loadRelease"
          >
            <RefreshCw class="size-3.5" />
            {{ t('downloadRetry') }}
          </button>
        </div>

        <div v-else-if="release" class="space-y-6">
          <section class="rounded-2xl border border-border/80 bg-card/40 p-4 sm:p-5">
            <div class="flex flex-wrap items-start justify-between gap-4">
              <div class="min-w-0 space-y-1">
                <span class="block text-[12px] text-muted-foreground">
                  {{ t('downloadLatestVersion') }}
                </span>
                <h2 class="text-[18px] font-semibold tracking-tight">
                  {{ release.tag_name }}
                </h2>
                <p v-if="release.name" class="text-[12px] text-muted-foreground">
                  {{ release.name }}
                </p>
                <p v-if="publishedAt" class="text-[12px] text-muted-foreground">
                  {{ t('downloadPublished', { date: publishedAt }) }}
                </p>
              </div>
              <a
                :href="release.html_url"
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground transition hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
              >
                <ExternalLink class="size-3.5" />
                {{ t('viewOnGithub') }}
              </a>
            </div>

            <div
              v-if="recommendedAsset"
              class="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/25 bg-primary/[0.06] p-3"
            >
              <div class="min-w-0 space-y-0.5">
                <div class="flex items-center gap-2">
                  <span class="text-[12px] font-medium text-primary">
                    {{ t('recommendedDownload') }}
                  </span>
                  <span
                    class="rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] text-primary"
                  >
                    {{ t('currentPlatform') }}
                  </span>
                </div>
                <p class="truncate text-[13px] font-medium">
                  {{ recommendedAsset.name }}
                </p>
                <p class="text-[12px] text-muted-foreground">
                  {{ formatBytes(recommendedAsset.size) }}
                </p>
              </div>
              <a
                :href="recommendedAsset.browser_download_url"
                download
                :class="cn(buttonVariants({ size: 'sm' }), 'gap-1.5')"
                :aria-label="t('downloadAction', { name: recommendedAsset.name })"
              >
                <Download class="size-3.5" />
                <span class="hidden sm:inline">{{ t('downloadActionLabel') }}</span>
              </a>
            </div>

            <div class="mt-4 space-y-2">
              <h3 class="text-[13px] font-medium">
                {{ t('downloadReleaseNotes') }}
              </h3>
              <div
                class="space-y-1.5 rounded-xl bg-muted/40 p-3 text-[12px] leading-relaxed text-foreground/85"
              >
                <template v-if="releaseNoteBlocks.length">
                  <template v-for="(block, index) in releaseNoteBlocks" :key="index">
                    <p
                      v-if="block.kind === 'heading'"
                      class="pt-1 text-[13px] font-medium text-foreground first:pt-0"
                    >
                      {{ block.text }}
                    </p>
                    <p v-else-if="block.kind === 'bullet'" class="flex gap-2">
                      <span class="mt-[0.45rem] size-1 shrink-0 rounded-full bg-muted-foreground/70" />
                      <span>{{ block.text }}</span>
                    </p>
                    <p v-else-if="block.kind === 'note'" class="text-muted-foreground">
                      {{ block.text }}
                    </p>
                    <p v-else>{{ block.text }}</p>
                  </template>
                </template>
                <p v-else>{{ t('noReleaseNotes') }}</p>
              </div>
            </div>
          </section>

          <section v-if="hasDownloads" class="grid gap-3 sm:grid-cols-2">
            <div
              v-for="group in assetGroups"
              :key="group.platform"
              class="rounded-2xl border border-border/80 bg-card/40 p-4"
            >
              <div class="flex items-start justify-between gap-3">
                <div class="min-w-0 space-y-0.5">
                  <h3 class="text-[15px] font-medium">{{ group.label }}</h3>
                  <p class="text-[12px] leading-relaxed text-muted-foreground">
                    {{ group.description }}
                  </p>
                </div>
                <span
                  v-if="currentPlatform === group.platform"
                  class="shrink-0 rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] text-primary"
                >
                  {{ t('currentPlatform') }}
                </span>
              </div>

              <ul class="mt-3 space-y-2">
                <li
                  v-for="asset in group.assets"
                  :key="asset.name"
                  class="flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-background/60 p-3"
                >
                  <div class="min-w-0">
                    <span class="block truncate text-[13px] font-medium">
                      {{ asset.name }}
                    </span>
                    <span class="mt-0.5 block text-[12px] text-muted-foreground">
                      {{ formatBytes(asset.size) }}
                    </span>
                  </div>
                  <a
                    :href="asset.browser_download_url"
                    download
                    :class="cn(buttonVariants({ size: 'sm' }), 'gap-1.5')"
                    :aria-label="t('downloadAction', { name: asset.name })"
                  >
                    <Download class="size-3.5" />
                    <span class="hidden sm:inline">{{ t('downloadActionLabel') }}</span>
                  </a>
                </li>
              </ul>
            </div>
          </section>

          <div
            v-else
            class="rounded-2xl border border-border/80 bg-card/40 p-6 text-center text-[13px] text-muted-foreground"
          >
            {{ t('downloadNoAssets') }}
          </div>
        </div>
      </div>
    </main>
  </div>
</template>
