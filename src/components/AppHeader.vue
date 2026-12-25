<script setup lang="ts">
import { Moon, Sun } from '@lucide/vue';
import GithubIcon from '@/components/ui/GithubIcon.vue';
import LanguageMenu from '@/components/ui/LanguageMenu.vue';
import { t } from '@/lib/i18n';
import { theme, toggleTheme } from '@/lib/theme';

interface Props {
  /** Whether the brand block links back to the editor home page. */
  linkBrand?: boolean;
  /** Renders without its own background so the page background shows through. */
  transparent?: boolean;
}

withDefaults(defineProps<Props>(), { linkBrand: true, transparent: false });
</script>

<template>
  <header
    class="relative z-20 flex h-14 shrink-0 items-center justify-between gap-2 px-3 sm:gap-3 sm:px-4"
    :class="transparent ? '' : 'bg-background/80 backdrop-blur-xl'"
  >
    <component
      :is="linkBrand ? 'a' : 'div'"
      :href="linkBrand ? '/' : undefined"
      class="flex min-w-0 items-center gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
      :aria-label="linkBrand ? t('ariaBackEditor') : undefined"
    >
      <img src="/favicon.ico" alt="" class="size-10 shrink-0 sm:size-12" />
      <div class="min-w-0 leading-tight">
        <div class="flex items-center gap-1.5">
          <span class="truncate text-[15px] font-semibold tracking-tight">PaintX</span>
        </div>
        <p class="hidden truncate text-[12px] text-muted-foreground sm:block">
          {{ t('appSubtitle') }}
        </p>
      </div>
    </component>

    <div class="flex shrink-0 items-center gap-1.5 sm:gap-2">
      <slot name="leading" />

      <button
        type="button"
        class="inline-flex size-8 items-center justify-center rounded-full border border-border bg-card/60 text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
        :title="theme === 'dark' ? t('themeToLight') : t('themeToDark')"
        :aria-label="theme === 'dark' ? t('themeToLight') : t('themeToDark')"
        @click="toggleTheme"
      >
        <Sun v-if="theme === 'dark'" class="size-4" />
        <Moon v-else class="size-4" />
      </button>

      <LanguageMenu />

      <slot name="actions" />

      <a
        href="https://github.com/isixe/paintx"
        target="_blank"
        rel="noopener noreferrer"
        class="inline-flex size-8 items-center justify-center rounded-full border border-border bg-card/60 text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
        :title="t('githubRepo')"
        :aria-label="t('githubRepo')"
      >
        <GithubIcon class="size-4" />
      </a>
    </div>
  </header>
</template>
