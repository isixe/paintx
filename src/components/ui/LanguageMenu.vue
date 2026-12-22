<script setup lang="ts">
import { Check, Languages } from '@lucide/vue';
import {
  DropdownMenuContent,
  DropdownMenuItemIndicator,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuRoot,
  DropdownMenuTrigger,
} from 'reka-ui';
import { cn } from '@/lib/cn';
import { locale, setLocale, t, type Locale } from '@/lib/i18n';

const props = withDefaults(
  defineProps<{
    side?: 'top' | 'right' | 'bottom' | 'left';
    align?: 'start' | 'center' | 'end';
    triggerClass?: string;
  }>(),
  {
    side: 'bottom',
    align: 'end',
    triggerClass: undefined,
  },
);

const options: { value: Locale; label: string }[] = [
  { value: 'zh', label: '中文' },
  { value: 'en', label: 'English' },
];

function onSelect(value: unknown) {
  const next: Locale = value === 'en' ? 'en' : 'zh';
  setLocale(next);
}
</script>

<template>
  <DropdownMenuRoot>
    <DropdownMenuTrigger as-child>
      <button
        type="button"
        :class="
          cn(
            'inline-flex size-8 items-center justify-center rounded-full border border-border bg-card/60 text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none',
            props.triggerClass,
          )
        "
        :title="t('languageSwitch')"
        :aria-label="t('languageSwitch')"
      >
        <Languages class="size-4" />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent
        :side="props.side"
        :align="props.align"
        :side-offset="6"
        class="z-[80] min-w-36 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-xl data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-95"
      >
        <DropdownMenuRadioGroup :model-value="locale" @update:model-value="onSelect">
          <DropdownMenuRadioItem
            v-for="option in options"
            :key="option.value"
            :value="option.value"
            class="relative flex w-full cursor-pointer select-none items-center gap-2 rounded-md py-1.5 pr-2.5 pl-2.5 text-sm outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground"
          >
            <span>{{ option.label }}</span>
            <DropdownMenuItemIndicator class="ml-auto inline-flex items-center">
              <Check class="size-3.5 text-primary" />
            </DropdownMenuItemIndicator>
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
