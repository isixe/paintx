<script setup lang="ts">
import { t } from '@/lib/i18n';
import { ChevronDown, CircleCheck } from '@lucide/vue';
import {
  SelectContent,
  SelectGroup,
  SelectIcon,
  SelectItem,
  SelectItemText,
  SelectLabel,
  SelectPortal,
  SelectRoot,
  SelectTrigger,
  SelectValue,
  SelectViewport,
} from 'reka-ui';
import { computed } from 'vue';
import { cn } from '@/lib/cn';

export interface SelectOption {
  value: string;
  label: string;
  description?: string;
  /** Marks the option as completed/available, e.g. a downloaded model. */
  done?: boolean;
  /** Optional group heading; consecutive options sharing a group are wrapped in one section. */
  group?: string;
}

const props = defineProps<{
  modelValue: string;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  class?: string;
}>();

const emit = defineEmits<{ 'update:modelValue': [value: string] }>();

/** Splits the flat option list into consecutive sections by their group label. */
const groupedOptions = computed(() => {
  const sections: { label: string | null; options: SelectOption[] }[] = [];
  for (const option of props.options) {
    const label = option.group ?? null;
    const last = sections[sections.length - 1];
    if (last && last.label === label) {
      last.options.push(option);
    } else {
      sections.push({ label, options: [option] });
    }
  }
  return sections;
});
</script>

<template>
  <SelectRoot
    :model-value="props.modelValue"
    :disabled="props.disabled"
    @update:model-value="(value) => emit('update:modelValue', String(value))"
  >
    <SelectTrigger
      :class="
        cn(
          'flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-background/60 px-3 py-2 text-[14px] shadow-xs outline-none transition focus-visible:ring-2 focus-visible:ring-ring/60 data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 data-[placeholder]:text-muted-foreground',
          props.class,
        )
      "
    >
      <SelectValue :placeholder="props.placeholder ?? t('selectPlaceholder')" />
      <SelectIcon>
        <ChevronDown class="size-4 opacity-60" />
      </SelectIcon>
    </SelectTrigger>
    <SelectPortal>
      <SelectContent
        position="popper"
        :side-offset="4"
        class="z-[80] max-h-72 min-w-[var(--reka-select-trigger-width)] overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-xl data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-95"
      >
        <SelectViewport class="p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <template v-for="(section, sectionIndex) in groupedOptions" :key="section.label ?? '__ungrouped'">
            <SelectGroup :class="cn(sectionIndex > 0 && 'mt-1.5 border-t border-border/60 pt-1.5')">
              <SelectLabel
                v-if="section.label"
                class="px-2.5 pt-1.5 pb-1 text-[11px] font-semibold tracking-wide text-muted-foreground"
              >
                {{ section.label }}
              </SelectLabel>
              <SelectItem
                v-for="option in section.options"
                :key="option.value"
                :value="option.value"
                class="flex w-full cursor-pointer select-none items-center gap-2 rounded-md py-1.5 pr-2.5 pl-2.5 text-[14px] outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[state=checked]:bg-accent data-[state=checked]:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50"
              >
                <div class="flex min-w-0 flex-1 flex-col">
                  <SelectItemText>{{ option.label }}</SelectItemText>
                  <span v-if="option.description" class="text-[12px] leading-snug text-muted-foreground">
                    {{ option.description }}
                  </span>
                </div>
                <CircleCheck v-if="option.done" class="size-3.5 shrink-0 text-success" aria-hidden="true" />
              </SelectItem>
            </SelectGroup>
          </template>
        </SelectViewport>
      </SelectContent>
    </SelectPortal>
  </SelectRoot>
</template>
