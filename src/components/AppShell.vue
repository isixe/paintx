<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import EditorApp from '@/components/editor/EditorApp.vue';
import SettingsPage from '@/components/settings/SettingsPage.vue';

type AppView = 'editor' | 'settings';

function viewFromLocation(): AppView {
  return window.location.pathname.startsWith('/settings') ? 'settings' : 'editor';
}

// This island is mounted on both pages with transition:persist, so Astro keeps
// the live instance (and all editor state) across client-side navigations.
const view = ref<AppView>(viewFromLocation());
const visited = ref<Record<AppView, boolean>>({
  editor: view.value === 'editor',
  settings: view.value === 'settings',
});

watch(view, (next) => {
  visited.value[next] = true;
});

function syncView() {
  view.value = viewFromLocation();
}

document.addEventListener('astro:before-swap', syncView);
document.addEventListener('astro:after-swap', syncView);
onBeforeUnmount(() => {
  document.removeEventListener('astro:before-swap', syncView);
  document.removeEventListener('astro:after-swap', syncView);
});
</script>

<template>
  <EditorApp v-if="visited.editor" v-show="view === 'editor'" :active="view === 'editor'" />
  <SettingsPage v-if="visited.settings" v-show="view === 'settings'" />
</template>
