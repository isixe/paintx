<div align="center">

<img src="public/favicon.svg" width="80" alt="PaintX" />

# PaintX

**Browser-local image watermark removal & mask inpainting**

[English](./README.md) | [简体中文](./README.zh-CN.md)

</div>

## Introduction

PaintX is a browser-based watermark removal and image inpainting tool powered by the LaMa ONNX model and `onnxruntime-web`. All inference runs locally in your browser: there is no backend, and your images are never uploaded.

## Features

- **Local inference** — WebGPU acceleration when available, WASM fallback, and no data upload
- **Mask painting** — brush or rectangle masks with adjustable feathering
- **Batch processing** — upload multiple images, paint per-image masks, and inpaint them in parallel
- **Apply mask to all** — reuse the current mask across every image in the batch
- **Configurable concurrency** — batch parallelism is adjustable in settings (default 3, up to CPU cores − 1)
- **Undo / redo** — mask strokes and repaired results are both reversible
- **Image management** — thumbnails, image switcher, desktop navigation, and clear-all
- **Model management** — download, cache, and switch LaMa models from the settings page
- **Download page** — desktop builds are listed from GitHub Releases with platform detection
- **Theming & i18n** — light / dark theme and Simplified Chinese / English UI

## Tech stack

| Layer     | Tech                                           |
| --------- | ---------------------------------------------- |
| Frontend  | Astro 7, Vue 3, TypeScript, Tailwind CSS v4    |
| UI        | shadcn-vue, reka-ui, Lucide icons              |
| Inference | ONNX Runtime Web, LaMa ONNX models, Web Worker |
| i18n      | vue-i18n (zh / en)                             |
| Desktop   | Electron                                       |

## Available models

Models are downloaded from Hugging Face (`g-ronimo/lama`) with an HF Mirror fallback, then cached in IndexedDB for offline reuse.

| Model           | Input size | Size     | Notes                  |
| --------------- | ---------: | -------- | ---------------------- |
| LaMa 512 · INT8 |        512 | ≈ 59 MB  | Default, faster        |
| LaMa 512 · FP16 |        512 | ≈ 102 MB | Higher quality, larger |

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
| `npm run electron:start` | Build the web app and launch the Electron shell |
| `npm run electron:build` | Build Windows portable / NSIS packages          |

## Desktop app

Desktop packages are built with Electron and published on GitHub Releases.

| Platform | Formats              |
| -------- | -------------------- |
| Windows  | Portable, NSIS setup |
| Linux    | AppImage, deb        |
| macOS    | dmg                  |

Pushing a `v*` tag triggers the release workflow, which builds and publishes the desktop assets. The in-app download page links to the matching assets for your platform.

## Deployment

The web app is a static site and can be hosted anywhere. Multi-threaded WASM requires `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` response headers. The repository ships with a Netlify configuration that already sets these headers.

## Project structure

```
paintx/
├── src/
│   ├── components/        # Vue islands: editor / settings / download / ui
│   ├── lib/               # Inference, mask, concurrency, theme, i18n helpers
│   ├── locales/           # zh / en UI strings
│   ├── pages/             # Astro routes: /, /settings, /download
│   ├── styles/            # Tailwind v4 theme tokens
│   └── workers/           # ONNX inference Web Worker
├── electron/              # Electron main process shell
├── scripts/               # ORT asset copy helpers
└── public/                # Static assets; ort/ and models/ are generated locally
```

## Supported image formats

| Direction | Formats               |
| --------- | --------------------- |
| Input     | PNG, JPEG, WebP, AVIF |
| Output    | PNG, JPEG, WebP       |

## License

Released under the [MIT License](./LICENSE) © isixe
