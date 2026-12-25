<div align="center">

<img src="public/favicon.ico" width="180" alt="PaintX" />

# PaintX

**Browser-local image watermark removal & mask inpainting**

[English](./README.md) | [简体中文](./README.zh-CN.md)

</div>

## Introduction

PaintX is a browser-based watermark removal and image inpainting tool powered by `onnxruntime-web` and multiple ONNX inpainting models (MI-GAN, LaMa, DeepFill v2). All inference runs locally in your browser: there is no backend, and your images are never uploaded.

## Features

- **Local inference** — WebGPU acceleration when available, WASM fallback, and no data upload
- **Mask painting** — brush or rectangle masks with adjustable feathering, plus apply-mask-to-all
- **Batch processing** — upload multiple images, paint per-image masks, and inpaint them in parallel
- **Configurable concurrency** — batch parallelism is adjustable in settings (default 3, up to CPU cores − 1)
- **Undo / redo** — mask strokes and repaired results are both reversible
- **Image management** — thumbnails, image switcher, list view with batch select / download / delete, desktop navigation, and clear-all
- **Multiple models** — MI-GAN, LaMa 512 (INT8 / FP16), LaMa Dynamic, and DeepFill v2, grouped by family in collapsible pickers
- **Model management** — download, cache, reload, delete, and set the default model from the settings page
- **Model mirroring** — Hugging Face primary sources with ModelScope mirrors, cached in IndexedDB for offline reuse
- **Homepage redesign** — responsive landing layout with background art and feature highlights
- **Download page** — desktop builds are listed from GitHub Releases with platform detection
- **Desktop app** — Electron shell with startup update check, update notice, and manual update check in settings
- **Theming & i18n** — light / dark theme and Simplified Chinese / English UI

## Tech stack

| Layer     | Tech                                                           |
| --------- | -------------------------------------------------------------- |
| Frontend  | Astro 7, Vue 3, TypeScript, Tailwind CSS v4                    |
| UI        | shadcn-vue, reka-ui, Lucide icons                              |
| Inference | ONNX Runtime Web, MI-GAN / LaMa / DeepFill v2 ONNX, Web Worker |
| i18n      | vue-i18n (zh / en)                                             |
| Desktop   | Electron                                                       |

## Available models

Models are organized into families (MI-GAN, LaMa, DeepFill v2). Each declares a primary Hugging Face source plus ModelScope mirrors; sources are probed for reachability before download and cached in IndexedDB.

| Model               | Input size | Size     | Notes                                        |
| ------------------- | ---------: | -------- | -------------------------------------------- |
| MI-GAN 512          |        512 | ≈ 28 MB  | Default, smallest and fastest for batch jobs |
| LaMa 512 · INT8     |        512 | ≈ 59 MB  | Fast, recommended for everyday use           |
| LaMa 512 · FP16     |        512 | ≈ 102 MB | Higher accuracy, larger download             |
| LaMa Dynamic · FP16 |        512 | ≈ 98 MB  | Dynamic-resolution LaMa, richer details      |
| DeepFill v2 512     |        512 | ≈ 17 MB  | Gated-convolution inpainting for large marks |

## Getting started

```bash
git clone https://github.com/isixe/paintx.git
cd paintx
npm install
npm run ort:copy   # copies the ONNX Runtime assets into public/ort
npm run dev
```

Then open <http://localhost:4321>.

## Commands

| Command                  | Description                                     |
| ------------------------ | ----------------------------------------------- |
| `npm run dev`            | Start the web dev server                        |
| `npm run build`          | Build the static site into `dist/`              |
| `npm run preview`        | Preview the production build                    |
| `npm run check`          | Run `astro check`                               |
| `npm run typecheck:vue`  | Run `vue-tsc --noEmit`                          |
| `npm run lint`           | Run ESLint                                      |
| `npm run format`         | Run Prettier                                    |
| `npm run electron:start` | Build the web app and launch the Electron shell |
| `npm run electron:build` | Build Windows portable / NSIS packages          |

## Project structure

```
paintx/
├── src/
│   ├── components/        # Vue islands: editor / settings / download / update / ui
│   ├── config/            # Model registry data (families, sources, sizes)
│   ├── lib/               # Inference, mask, concurrency, theme, i18n, model cache helpers
│   ├── locales/           # zh / en UI strings
│   ├── pages/             # Astro routes: /, /settings, /download
│   ├── styles/            # Tailwind v4 theme tokens
│   └── workers/           # ONNX inference Web Worker
├── electron/              # Electron main process shell
├── scripts/               # ORT asset copy and release notes helpers
└── public/                # favicon, homepage art, generated ort/ and models/
```

## Supported image formats

| Direction | Formats               |
| --------- | --------------------- |
| Input     | PNG, JPEG, WebP, AVIF |
| Output    | PNG, JPEG, WebP       |

## License

Released under the [MIT License](./LICENSE) © isixe
