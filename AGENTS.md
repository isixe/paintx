# AGENTS.md

Browser-only image watermark removal / inpainting (brand: **PaintX**; npm package name `paintx` is stale). Astro 7 static shell + Vue 3 islands; all ML inference runs client-side with onnxruntime-web (WASM backend) in a Web Worker. No backend, no tests, no CI.

## Commands

Use **npm** (Netlify and scripts assume it; the tracked `pnpm-lock.yaml` is stale).

```sh
npm install
npm run ort:copy      # REQUIRED after install, before `npm run dev` (see gotcha below)
npm run dev
npm run check         # astro check — the only verification gate (no lint/tests)
npm run build         # runs ort:copy automatically, then astro build
npm run model:fetch   # optional: pre-seed public/models/lama_512_int8.onnx
```

- `public/ort/*` and `public/models/*.onnx` are **gitignored** (only `.gitkeep` committed). A fresh clone has neither, so `npm run dev` fails at inference until `ort:copy` runs. `model:fetch` is optional: the app falls back to downloading from Hugging Face in the browser and caching via Cache API. The fetch script accepts `MODEL_URL=<url>` for mirrors.
- Re-run `ort:copy` after bumping `onnxruntime-web`, so `public/ort` matches `node_modules`.

## Cross-origin isolation (COOP/COEP)

Multi-threaded WASM requires `Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Embedder-Policy: require-corp`. These headers are set in `astro.config.mjs` (dev) and `netlify.toml` (prod). If you serve `dist/` any other way, add them or `crossOriginIsolated` is false and thread count silently drops to 1 (`detectThreads()` in `src/lib/inpainter.ts`).

## Architecture

- Pages are thin shells mounting Vue islands with `client:only="vue"`:
  `src/pages/index.astro` → `src/components/editor/EditorApp.vue` (editor);
  `src/pages/settings.astro` → `src/components/settings/SettingsPage.vue` (model download management).
- Inference flow: `lib/inpainter.ts` (worker RPC wrapper) → `src/workers/inpaint.worker.ts` (ort session; `wasmPaths` = `${BASE_URL}ort/`) → `lib/pipeline.ts` + `lib/mask.ts` (mask bounds → ROI crop → 512×512 tensor `[1, 4, size, size]`: RGB with masked pixels zeroed + binary mask → composite patch back with feathering).
- Model registry and constants (HF sources, expected byte sizes, localStorage keys, brush limits): `src/lib/config.ts`. Model load order (Cache API `paintx-model-v1` → local `/models/` → HF remote) with progress/abort: `src/lib/model.ts`.

## Conventions

- Tailwind v4 CSS-first: **no tailwind.config**; theme tokens (oklch CSS variables, `.dark` class variant) live in `src/styles/global.css`.
- Path alias `@/` → `src/` (tsconfig + astro.config + components.json).
- `src/components/ui/` is shadcn-vue (new-york style, reka-ui, lucide icons), managed via `components.json`; class merge util at `@/lib/cn`.
- All user-facing strings (UI text and thrown error messages) are Simplified Chinese — keep new ones consistent.
- Commits: Conventional Commits with scopes, English subjects, e.g. `feat(editor): ...`, `fix(inpaint): ...`.
