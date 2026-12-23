import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import vue from '@astrojs/vue';
import tailwindcss from '@tailwindcss/vite';
import vueDevTools from 'vite-plugin-vue-devtools';

// Cross-origin isolation enables multi-threaded WebAssembly (SIMD + threads)
// in onnxruntime-web. Hosts that cannot send these headers silently fall back
// to single-threaded WASM, so requesting them is always safe.
const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  integrations: [vue()],
  // Prefetch linked pages on hover so route switches feel instant.
  prefetch: true,
  vite: {
    plugins: [tailwindcss(), vueDevTools()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    worker: {
      format: 'es',
    },
  },
  server: {
    headers: isolationHeaders,
  },
});
