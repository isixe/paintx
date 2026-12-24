# PROJECT KNOWLEDGE BASE

**Generated:** 2026-12-24
**Branch:** main

## OVERVIEW

Client-side image watermark removal / inpainting app (brand: PaintX). Browser version uses an Astro 7 static shell + Vue 3 islands; an Electron shell wraps the same UI for desktop packages. Inference runs in-browser with onnxruntime-web (WebGPU when available, WASM fallback) and LaMa ONNX models inside a Web Worker. There is no backend and images are not uploaded.

## STRUCTURE

```
paintx/
├── src/
│   ├── components/
│   │   ├── editor/    # Editor UI: EditorApp, CanvasStage, SidePanel, ToolRail, EmptyState
│   │   │              # (CompareDialog is legacy/unused after compare-axis removal)
│   │   ├── settings/  # SettingsPage.vue: models, cache, appearance, language, version
│   │   └── ui/        # shadcn-vue components (Button, Select, Slider, Switch, Dialog, ...)
│   ├── config/        # Model registry (LaMa variants, sources, sizes, storage keys)
│   ├── layouts/       # Astro layout
│   ├── lib/           # App logic: inference, pipeline, mask, image, concurrency, theme, i18n
│   ├── locales/       # zh/en UI messages (messages.ts)
│   ├── pages/         # Astro routes: / (editor) and /settings
│   ├── styles/        # Tailwind v4 CSS-first theme tokens (global.css)
│   └── workers/       # Web Worker for ONNX inference (inpaint.worker.ts)
├── electron/          # Electron main process shell (main.cjs)
├── scripts/           # copy-ort.mjs
├── public/            # favicon.ico (ort/ and models/ are gitignored/generated locally)
├── astro.config.mjs   # Astro + Vue + Tailwind, COOP/COEP headers
├── netlify.toml       # Web deployment headers/build
├── .github/workflows/ # Release workflow for tagged versions
└── package.json       # npm package and electron-builder config
```

## CORE FEATURES

- Batch image editing: multi-file upload/paste/drop, thumbnails, image switcher, per-item status, remove and clear all
- Mask painting on canvas; masks are stored per item and can be applied explicitly to all images
- Batch inpainting runs items in parallel with a worker pool; batch concurrency is configurable in settings (`src/lib/concurrency.ts`, default 3, max CPU cores - 1)
- Result history: undo/redo covers both mask strokes and repaired image results
- Desktop image navigation and responsive/mobile switcher layout
- Model loading: IndexedDB cache → Hugging Face → HF mirrors; settings page manages downloads/cache

## WHERE TO LOOK

| Task              | Location                                     | Notes                                                             |
| ----------------- | -------------------------------------------- | ----------------------------------------------------------------- |
| Editor app        | `src/components/editor/EditorApp.vue`        | Batch state, workers pool, processing, undo/redo, switcher/export |
| Canvas & mask     | `src/components/editor/CanvasStage.vue`      | Brush/rect painting, pan/zoom, mask history, overlay render       |
| Side panel        | `src/components/editor/SidePanel.vue`        | Actions, model selection, concurrency/GPU, feather, export        |
| Settings          | `src/components/settings/SettingsPage.vue`   | Model download list, cache, theme/language, version               |
| Inference flow    | `src/lib/inpainter.ts`                       | Worker RPC wrapper → `src/workers/inpaint.worker.ts`              |
| Pipeline & mask   | `src/lib/pipeline.ts`, `src/lib/mask.ts`     | ROI crop → model size tensor → feathered patch composite          |
| Batch concurrency | `src/lib/concurrency.ts`                     | Persisted setting, clamp helper, shared Vue ref                   |
| GPU acceleration  | `src/lib/acceleration.ts`                    | Persisted GPU switch; WebGPU→WASM fallback                        |
| Model registry    | `src/config/models.ts`                       | LaMa models, download sources, sizes, descriptions, storage keys  |
| Model loading     | `src/lib/model.ts`                           | IndexedDB cache → HEAD probe all sources → first reachable mirror |
| Image helpers     | `src/lib/image.ts`                           | File loading, thumbnails, canvas-to-blob, download helpers        |
| i18n              | `src/lib/i18n.ts`, `src/locales/messages.ts` | zh/en strings for all user-facing text                            |
| Theme             | `src/lib/theme.ts`, `src/styles/global.css`  | Light/dark toggle and oklch CSS variables                         |
| Desktop shell     | `electron/main.cjs`                          | Loads built web UI; release workflow packages it                  |
| Setup scripts     | `scripts/copy-ort.mjs`                       | ORT asset copy into `public/ort`                                  |

## CONVENTIONS

- Vue 3 `<script setup lang="ts">` components; `.astro` pages are thin shells mounting islands with `client:only="vue"`
- Tailwind v4 CSS-first: **no tailwind.config**; theme tokens (oklch CSS variables, `.dark` variant) live in `src/styles/global.css`
- Path alias `@/` → `src/` (tsconfig + astro.config + components.json)
- `src/components/ui/` is shadcn-vue (new-york style, reka-ui, lucide icons), managed via `components.json`; class merge util at `@/lib/cn`
- All user-facing strings (UI text and thrown error messages) are Simplified Chinese and English via vue-i18n keys in `src/locales/messages.ts`
- Uses npm; do not introduce pnpm/yarn lockfiles
- Commits: Conventional Commits with scopes and English subjects, e.g. `feat(editor): ...`, `fix(inpaint): ...`; no AI attribution
- Releases: bump `package.json`, update `CHANGELOG.md`, create/push a `v*` tag; `.github/workflows/release.yml` builds desktop assets and publishes the GitHub release using the changelog as the body

## COMMANDS

```sh
npm install
npm run ort:copy          # REQUIRED after install, before `npm run dev`
npm run dev               # Start web dev server
npm run check             # astro check
npm run typecheck:vue     # vue-tsc --noEmit
npm run build             # ort:copy + astro build
npm run preview           # Preview production build
npm run electron:start    # Build web app and launch Electron
npm run electron:build    # Build Windows portable package
```

## RELEASE WORKFLOW

- Trigger: push a tag matching `v*`
- Matrix builds: Windows portable exe, Linux AppImage/deb, macOS dmg (Intel / Apple Silicon)
- Publishes GitHub release with `CHANGELOG.md` as the body and `PaintX-*` desktop artifacts
- Before tagging, ensure the tag’s commit contains the matching `CHANGELOG.md` section; otherwise the release body will be empty

## NOTES

- Multi-threaded WASM requires `Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Embedder-Policy: require-corp`; set in `astro.config.mjs` (dev) and `netlify.toml` (prod). Without them `crossOriginIsolated` is false and `detectThreads()` silently drops to 1
- Re-run `npm run ort:copy` after bumping `onnxruntime-web` so `public/ort` matches `node_modules`
- Model input tensor is `[1, 4, size, size]` float32 (RGB with masked pixels zeroed + binary mask); output is `[1, 3, size, size]` RGB in `[0, 1]`
- Model load order: IndexedDB cache → parallel HEAD probe of all sources (5s timeout each; unreachable hosts are skipped, all-fail falls back to original order) → download from the first reachable source, then remaining reachable fallbacks
- Two routes: `/` (editor) and `/settings` (model/cache/theme management)
- Supports image paste (Ctrl+V), drag-drop, and file picker; accepted types: PNG, JPEG, WebP, AVIF
- Verification gate in normal work: `npm run typecheck:vue` plus `npm run check`; ESLint/Prettier also run through lint-staged on commits
