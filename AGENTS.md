# PROJECT KNOWLEDGE BASE

**Generated:** 2026-12-22
**Branch:** main

## OVERVIEW

Browser-only image watermark removal / inpainting app (brand: PaintX; npm package name `paintx` is stale). Astro 7 static shell + Vue 3 islands using onnxruntime-web (WASM backend) with LaMa ONNX models in a Web Worker. Client-side inference only; no backend.

## STRUCTURE

```
paintx/
├── src/
│   ├── components/
│   │   ├── editor/    # Editor UI (EditorApp, CanvasStage, SidePanel, ToolRail, EmptyState, CompareDialog)
│   │   ├── settings/  # Settings page (SettingsPage.vue: model download management)
│   │   └── ui/        # shadcn-vue components (Badge, Button, Dialog, Select, Slider, Switch, Tooltip, ErrorLogPanel)
│   ├── layouts/       # Astro layout (Layout.astro)
│   ├── lib/           # Config, model loading, inference pipeline, mask, image, theme, error log
│   ├── pages/         # Astro routes (index.astro, settings.astro)
│   ├── styles/        # Tailwind v4 CSS-first theme tokens (global.css)
│   └── workers/       # Web Worker for ONNX inference (inpaint.worker.ts)
├── scripts/           # copy-ort.mjs, fetch-model.mjs, probe-model.mjs
├── public/            # favicon.svg (ort/ and models/ are gitignored, generated locally)
├── astro.config.mjs   # Astro + Vue + Tailwind config, COOP/COEP headers
├── netlify.toml       # Production headers and build config
└── package.json       # Dependencies (uses npm)
```

## WHERE TO LOOK

| Task               | Location                              | Notes                                                         |
| ------------------ | ------------------------------------- | ------------------------------------------------------------- |
| Editor app         | `src/components/editor/EditorApp.vue` | Main island: file drop/paste, processing, export, view modes  |
| Canvas & mask      | `src/components/editor/CanvasStage.vue` | Brush/rect painting, pan/zoom, history, mask overlay render   |
| Side panel         | `src/components/editor/SidePanel.vue` | Model selection, brush/feather sliders, export options        |
| Settings           | `src/components/settings/SettingsPage.vue` | Model download list, batch actions, cache, theme settings |
| Inference flow     | `src/lib/inpainter.ts`                | Worker RPC wrapper → `src/workers/inpaint.worker.ts`          |
| Pipeline & mask    | `src/lib/pipeline.ts`, `src/lib/mask.ts` | ROI crop → 512×512 tensor → composite patch with feathering |
| Model registry     | `src/lib/config.ts`                   | LaMa models, sources, byte sizes, localStorage keys, limits   |
| Model loading      | `src/lib/model.ts`                    | Cache API (`paintx-model-v1`) → local `/models/` → remote HF  |
| Image helpers      | `src/lib/image.ts`                    | File loading, canvas-to-blob, download helpers                |
| Theme              | `src/lib/theme.ts`, `src/styles/global.css` | Light/dark toggle and oklch CSS variables               |
| Setup scripts      | `scripts/copy-ort.mjs`, `scripts/fetch-model.mjs` | ORT asset copy and optional model pre-seed          |

## CONVENTIONS

- Vue 3 `<script setup lang="ts">` components; `.astro` pages are thin shells mounting islands with `client:only="vue"`
- Tailwind v4 CSS-first: **no tailwind.config**; theme tokens (oklch CSS variables, `.dark` variant) in `src/styles/global.css`
- Path alias `@/` → `src/` (tsconfig + astro.config + components.json)
- `src/components/ui/` is shadcn-vue (new-york style, reka-ui, lucide icons), managed via `components.json`; class merge util at `@/lib/cn`
- All user-facing strings (UI text and thrown error messages) are Simplified Chinese
- Uses npm (not pnpm); `pnpm-lock.yaml` is tracked but stale
- Commits: Conventional Commits with scopes, English subjects, e.g. `feat(editor): ...`, `fix(inpaint): ...`

## ANTI-PATTERNS (THIS PROJECT)

- No CI/CD workflows (no `.github/workflows`)
- No tests configured (no vitest/jest), no ESLint/Prettier config — `npm run check` (`astro check`) is the only verification gate
- `public/ort/*` and `public/models/*.onnx` are gitignored; a fresh clone must run `npm run ort:copy` before `npm run dev` or inference fails
- `pnpm-lock.yaml` is stale and conflicts with npm-based scripts/Netlify assumptions
- npm package name `moonshine-web` is stale; brand is PaintX
- Pages are thin Astro shells only; avoid putting app logic in `.astro` files

## COMMANDS

```sh
npm install
npm run ort:copy      # REQUIRED after install, before `npm run dev`
npm run dev           # Start dev server
npm run check         # astro check — only verification gate
npm run build         # Runs ort:copy, then astro build
npm run preview       # Preview production build
npm run model:fetch   # Optional: pre-seed public/models/lama_512_int8.onnx (supports MODEL_URL=)
```

## NOTES

- Multi-threaded WASM requires `Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Embedder-Policy: require-corp`; set in `astro.config.mjs` (dev) and `netlify.toml` (prod). Without them `crossOriginIsolated` is false and `detectThreads()` silently drops to 1
- Re-run `npm run ort:copy` after bumping `onnxruntime-web` so `public/ort` matches `node_modules`
- Model input tensor is `[1, 4, size, size]` float32 (RGB with masked pixels zeroed + binary mask); output is `[1, 3, size, size]` RGB in `[0, 1]`
- Model load order: Cache API `paintx-model-v1` → local `/models/` → remote Hugging Face / HF Mirror sources
- Two routes: `/` (editor) and `/settings` (model/cache/theme management)
- Supports image paste (Ctrl+V), drag-drop, and file picker; accepted types: PNG, JPEG, WebP, AVIF
