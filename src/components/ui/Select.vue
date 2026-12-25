<script setup lang="ts">
import { t } from '@/lib/i18n';
import { ChevronDown, CircleCheck } from '@lucide/vue';
import { computed, ref } from 'vue';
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
  /** Extra classes for the dropdown panel; when set, the panel width is fully caller-controlled. */
  contentClass?: string;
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

/** Collapsed group labels; collapse state persists across dropdown opens. */
const collapsedGroups = ref(new Set<string>());

function toggleGroup(label: string) {
  const next = new Set(collapsedGroups.value);
  if (next.has(label)) next.delete(label);
  else next.add(label);
  collapsedGroups.value = next;
}

/** Selected label rendered into the trigger, so a collapsed selected group still shows text. */
const selectedLabel = computed(
  () => props.options.find((option) => option.value === props.modelValue)?.label ?? '',
);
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
      <SelectValue :placeholder="props.placeholder ?? t('selectPlaceholder')">{{
        selectedLabel
      }}</SelectValue>
      <SelectIcon>
        <ChevronDown class="size-4 opacity-60" />
      </SelectIcon>
    </SelectTrigger>
    <SelectPortal>
      <SelectContent
        position="popper"
        :side-offset="4"
        class="z-[80] max-h-72 overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-xl data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-95"
        :class="props.contentClass ?? 'min-w-[var(--reka-select-trigger-width)]'"
      >
        <SelectViewport class="p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <template v-for="(section, sectionIndex) in groupedOptions" :key="section.label ?? '__ungrouped'">
            <SelectGroup :class="cn(sectionIndex > 0 && section.label && 'mt-2')">
              <SelectLabel
                v-if="section.label"
                class="flex cursor-pointer select-none items-center justify-between rounded-md px-2.5 py-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground transition-colors hover:text-foreground"
                @click.stop="toggleGroup(section.label)"
              >
                {{ section.label }}
                <ChevronDown
                  class="size-3.5 transition-transform"
                  :class="collapsedGroups.has(section.label) ? '-rotate-90' : ''"
                  aria-hidden="true"
                />
              </SelectLabel>
              <template v-if="!section.label || !collapsedGroups.has(section.label)">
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
              </template>
            </SelectGroup>
          </template>
        </SelectViewport>
      </SelectContent>
    </SelectPortal>
  </SelectRoot>
</template>
