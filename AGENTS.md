# PROJECT KNOWLEDGE BASE

**Generated:** 2026-12-26
**Branch:** main

## OVERVIEW

Client-side image watermark removal / inpainting app (brand: InpaintX). Browser version uses an Astro 7 static shell + Vue 3 islands; an Electron shell wraps the same UI for desktop packages. Inference runs in-browser with onnxruntime-web (WebGPU when available, WASM fallback) and ONNX inpainting models (MI-GAN, LaMa) inside a Web Worker. There is no backend and images are not uploaded.

## STRUCTURE

```
inpaintx/
├── src/
│   ├── components/
│   │   ├── editor/    # Editor UI: EditorApp, CanvasStage, SidePanel, ToolRail, EmptyState
│   │   │              # (CompareDialog is legacy/unused after compare-axis removal)
│   │   ├── settings/  # SettingsPage.vue: general (desktop-only), model, performance, appearance, cache, about
│   │   ├── download/  # DownloadPage.vue: desktop release list with platform detection
│   │   ├── update/    # UpdateNotice.vue: desktop update notification
│   │   ├── AppShell.vue / AppHeader.vue  # Persistent view switcher and shared header
│   │   └── ui/        # shadcn-vue components (Button, Select, Slider, Switch, Dialog, ...)
│   ├── config/        # Model registry data: families, sources, mirrors, sizes
│   ├── layouts/       # Astro layout
│   ├── lib/           # App logic: inference, pipeline, mask, image, concurrency, acceleration, model, changelog, error-log, theme, i18n, update-check
│   ├── locales/       # zh/en UI messages (messages.ts)
│   ├── pages/         # Astro routes: / (editor), /settings, /download
│   ├── styles/        # Tailwind v4 CSS-first theme tokens (global.css)
│   └── workers/       # Web Worker for ONNX inference (inpaint.worker.ts)
├── electron/          # Electron main process shell (main.cjs)
├── scripts/           # copy-ort.mjs + release-notes.mjs (versioned release notes)
├── public/            # favicon.ico/png, images/page/* homepage art (ort/ and models/ are gitignored/generated locally)
├── astro.config.mjs   # Astro + Vue + Tailwind, COOP/COEP headers, prefetch
├── netlify.toml       # Web deployment headers/build
├── .github/workflows/ # Release workflow for tagged versions
└── package.json       # npm package and electron-builder config
```

## CORE FEATURES

- Redesigned responsive homepage with background art, hero copy, upload zone, and feature highlights
- Batch image editing: multi-file upload/paste/drop, thumbnails, canvas / list views, per-item status, remove and clear all
- List view batch actions: select all, download selected, delete selected
- Mask painting on canvas; masks are stored per item and can be applied explicitly to all images
- Batch inpainting runs items in parallel with a worker pool; batch concurrency is configurable in settings (`src/lib/concurrency.ts`, default 3, max CPU cores - 1)
- Result history: undo/redo covers both mask strokes and repaired image results
- Desktop image navigation and responsive/mobile switcher layout
- Model library grouped by family (MI-GAN 512 default, LaMa 512 INT8/FP16, LaMa Dynamic FP16) with collapsible model pickers and settings sections
- Model loading: IndexedDB cache → Hugging Face primary + ModelScope mirrors; source reachability is probed before download; settings manages downloads/cache/default model
- Desktop update flow: startup check, in-app update notice, manual check in the desktop-only settings "general" section, update info + release link in About; the /download page lists GitHub Releases with platform detection and its settings entry link is hidden on desktop
- Unified header actions: circular icon buttons on mobile, pill buttons on desktop, back button first; settings nav tabs use smaller typography

## WHERE TO LOOK

| Task               | Location                                                           | Notes                                                                                                                           |
| ------------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| Editor app         | `src/components/editor/EditorApp.vue`                              | Batch state, workers pool, processing, undo/redo, switcher/list, export, footer status (zoom, last inference time, GPU/threads) |
| Home empty state   | `src/components/editor/EmptyState.vue`                             | Responsive hero, upload zone, feature highlights                                                                                |
| Canvas & mask      | `src/components/editor/CanvasStage.vue`                            | Brush/rect painting, pan/zoom, mask history, overlay render                                                                     |
| Side panel         | `src/components/editor/SidePanel.vue`                              | Actions, model selection, concurrency/GPU, feather, export                                                                      |
| Settings           | `src/components/settings/SettingsPage.vue`                         | General top section, tabs, model downloads, cache, theme/language, about                                                        |
| Download page      | `src/components/download/DownloadPage.vue`, `src/lib/changelog.ts` | GitHub release assets, platform detection, locale-aware changelog from local `CHANGELOG.md`                                     |
| Shared header      | `src/components/AppHeader.vue`                                     | Brand, theme/language/GitHub actions, `leading` and `actions` slots                                                             |
| App shell & routes | `src/components/AppShell.vue`                                      | Persistent SWITCH between editor / settings / download views                                                                    |
| Inference flow     | `src/lib/inpainter.ts`                                             | Worker RPC wrapper → `src/workers/inpaint.worker.ts`                                                                            |
| Pipeline & mask    | `src/lib/pipeline.ts`, `src/lib/mask.ts`                           | ROI crop → model-size tensors → feathered patch composite                                                                       |
| Batch concurrency  | `src/lib/concurrency.ts`                                           | Persisted setting, clamp helper, shared Vue ref                                                                                 |
| GPU acceleration   | `src/lib/acceleration.ts`                                          | Persisted GPU switch; WebGPU→WASM fallback                                                                                      |
| Model registry     | `src/config/models.ts`, `src/lib/config.ts`                        | Family groups, sources, mirrors, sizes, input kinds, descriptions, storage keys                                                 |
| Model loading      | `src/lib/model.ts`                                                 | IndexedDB cache → source reachability probe → first reachable source                                                            |
| Update check       | `src/lib/update-check.ts`                                          | Desktop-only GitHub release check and startup preference                                                                        |
| Image helpers      | `src/lib/image.ts`                                                 | File loading, thumbnails, canvas-to-blob, download helpers                                                                      |
| i18n               | `src/lib/i18n.ts`, `src/locales/messages.ts`                       | zh/en strings for all user-facing text                                                                                          |
| Theme              | `src/lib/theme.ts`, `src/styles/global.css`                        | Light/dark toggle and oklch CSS variables                                                                                       |
| Desktop shell      | `electron/main.cjs`                                                | Loads built web UI; release workflow packages it                                                                                |
| Setup scripts      | `scripts/copy-ort.mjs`, `scripts/release-notes.mjs`                | ORT asset copy; release notes extracted from `CHANGELOG.md`                                                                     |

## CONVENTIONS

- Vue 3 `<script setup lang="ts">` components; `.astro` pages are thin shells mounting islands with `client:only="vue"`
- Tailwind v4 CSS-first: **no tailwind.config**; theme tokens (oklch CSS variables, `.dark` variant) live in `src/styles/global.css`
- Path alias `@/` → `src/` (tsconfig + astro.config + components.json)
- `src/components/ui/` is shadcn-vue (new-york style, reka-ui, lucide icons via `@lucide/vue`), managed via `components.json`; class merge util at `@/lib/cn`
- Global button typography lives in `src/components/ui/button-variants.ts`; icon buttons use `size-*` utilities and rounded-full styling
- All user-facing strings (UI text and thrown error messages) are Simplified Chinese and English via vue-i18n keys in `src/locales/messages.ts`
- Uses npm; do not introduce pnpm/yarn lockfiles
- Commits: Conventional Commits with scopes and English subjects, e.g. `feat(editor): ...`, `fix(inpaint): ...`; no AI attribution
- Pre-commit hook runs `npm run typecheck`, `npm run typecheck:vue`, and lint-staged (Prettier + ESLint); use `--no-verify` only when intentional
- Releases: bump `package.json`, update `CHANGELOG.md`, create/push a `v*` tag; `.github/workflows/release.yml` builds desktop assets and publishes the GitHub release using the changelog as the body

## COMMANDS

```sh
npm install
npm run ort:copy          # REQUIRED after install, before `npm run dev`
npm run dev               # Start web dev server
npm run check             # astro check
npm run typecheck:vue     # vue-tsc --noEmit
npm run lint              # ESLint
npm run lint:fix          # ESLint with --fix
npm run format            # Prettier write
npm run format:check      # Prettier check
npm run build             # ort:copy + astro build
npm run preview           # Preview production build
npm run electron:start    # Build web app and launch Electron
npm run electron:build    # Build Windows portable / NSIS package
```

## RELEASE WORKFLOW

- Trigger: push a tag matching `v*`
- Matrix builds: Windows portable exe + NSIS installer, Linux AppImage/deb, macOS dmg (Intel / Apple Silicon)
- Publishes GitHub release titled with the plain tag name (`vX.Y.Z`, no product prefix) with bilingual notes generated from `CHANGELOG.md` by `scripts/release-notes.mjs` (each version section holds `### 中文` and `### English` subsections; the script fails if the section or both subsections are missing), plus `InpaintX-*` desktop artifacts; a final `gh release edit` step guarantees the notes are applied to an existing release record
- Before tagging, ensure the tag’s commit contains the matching `CHANGELOG.md` section; the release workflow fails when the section is missing

## NOTES

- Multi-threaded WASM requires `Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Embedder-Policy: require-corp`; set in `astro.config.mjs` (dev) and `netlify.toml` (prod). Without them `crossOriginIsolated` is false and `detectThreads()` silently drops to 1
- Re-run `npm run ort:copy` after bumping `onnxruntime-web` so `public/ort` matches `node_modules`
- Cloudflare Pages caps deploy files at 25 MiB; its builds (`CF_PAGES` set) drop the oversized JSEP/asyncify ORT wasm (and unused `_astro` emissions) via an `astro:build:done` hook in `astro.config.mjs`, while `scripts/copy-ort.mjs` always writes gzip copies to `public/wasm/` that `public/sw.js` decompresses for the ORT runtime; `src/lib/ort-sw.ts` registers the worker and inference init paths await it (skipped in dev and Electron, raw files kept on other hosts)
- `.nvmrc` pins Node 26 to match local dev and Cloudflare Pages (npm 11 on both sides, so the lock file stays consistent)
- Model input formats are per-model (`input` field): `lama-packed` is one `[1, 4, size, size]` float32 tensor (RGB with masked pixels zeroed + mask, 1 = repaint); `image-mask-f32` is image `[1, 3, size, size]` float32 + mask `[1, 1, size, size]` float32 (1 = repaint); `image-mask-u8` is uint8 RGB + inverted uint8 mask (255 = keep, 0 = repaint; MI-GAN); `slbr-image` is image `[1, 3, size, size]` float32 with no mask input — the SLBR export returns the restored background `[1, 3, size, size]` plus the watermark mask `[1, 1, size, size]` (thresholded to 0/1 in the worker). Outputs for inpaint kinds are `[1, 3, size, size]` RGB
- SLBR watermark mode: 4th edit mode (`watermark`); runs the SLBR model via the shared inpainter pool, composites the restored background only inside the selection ∩ dilated predicted mask, and throws `errWatermarkNotFound` when nothing is detected. The ONNX export comes from `scripts/export_slbr_onnx.py` (official bcmi checkpoint, 256×256 per the official test protocol); primary source is the gitignored `public/models/slbr_256.onnx`
- Model load order: IndexedDB cache → parallel HEAD probe of all sources (5s timeout each; unreachable hosts are skipped, all-fail falls back to original order) → download from the first reachable source, then remaining reachable fallbacks
- Models are grouped in `src/config/models.ts` (`MODEL_GROUPS`); `src/lib/config.ts` derives the flat `MODELS` list and defaults to MI-GAN 512 (`DEFAULT_MODEL_ID`)
- Three routes: `/` (editor), `/settings` (general [desktop-only]/model/performance/appearance/cache/about), `/download` (desktop releases); settings model library is registry-driven over `MODEL_CATEGORIES` (inpaint / segment / ocr / watermark)
- `Layout.astro` uses Astro `ClientRouter`; `AppShell.vue` is mounted with `transition:persist` on pages so editor state survives client-side navigation. Restart the dev server after CSS-affecting changes if stale Vite/Tailwind stylesheet caches appear
- Supports image paste (Ctrl+V), drag-drop, and file picker; accepted types: PNG, JPEG, WebP, AVIF
- Verification gate in normal work: `npm run typecheck:vue` plus `npm run check`; ESLint/Prettier also run through lint-staged on commits
