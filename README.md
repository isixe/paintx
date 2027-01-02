<div align="center">

<img src="public/favicon.ico" width="180" alt="InpaintX" />

# InpaintX

**Browser-local image watermark removal & mask inpainting**

[English](./README.md) | [简体中文](./README.zh-CN.md)

</div>

## Introduction

InpaintX is a browser-based watermark removal and image inpainting tool powered by `onnxruntime-web` and multiple ONNX models (MI-GAN, LaMa, SLBR, SAM-family region detection, and PP-OCR text detection / recognition). All inference runs locally in your browser: there is no backend, and your images are never uploaded.

## Features

- **Local inference** — WebGPU acceleration when available, WASM fallback, and no data upload
- **Four edit modes** — paint (brush / rectangle), region detection, text selection, and SLBR watermark selection, with the last used mode persisted locally
  - _Paint_: brush or rectangle masks with adjustable feathering, plus apply-mask-to-all
  - _Region detection_: click a subject in the image to select the region with a SAM-family model, repainted into the mask with the current brush
  - _Text selection_: local PP-OCR detects and recognizes text in the image; click or drag text boxes, or select boxes by exact text match, and fill whole box rectangles into the mask
  - _SLBR paint_: paint over a watermarked area and the SLBR model localizes the visible watermark inside the selection (semi-transparent watermarks included) and restores the background
- **Batch processing** — upload multiple images, paint per-image masks, and inpaint them in parallel
- **Undo / redo** — mask strokes and repaired results are both reversible
- **View switching** — thumbnails, image switcher, list view with batch select / download / delete, desktop navigation, and clear-all
- **Model management** — download, cache, reload, delete, and set default models from the settings page
- **Theming & i18n** — light / dark theme and Simplified Chinese / English UI

## Tech stack

| Layer     | Tech                                                                    |
| --------- | ----------------------------------------------------------------------- |
| Frontend  | Astro 7, Vue 3, TypeScript, Tailwind CSS v4                             |
| UI        | shadcn-vue, reka-ui, Lucide icons                                       |
| Inference | ONNX Runtime Web, MI-GAN / LaMa / SLBR / SAM / PP-OCR ONNX, Web Workers |
| i18n      | vue-i18n (zh / en)                                                      |
| Desktop   | Electron                                                                |

## Available models

Models are organized into categories (inpainting, region detection, text recognition, watermark removal) and families. Each declares primary sources plus mirrors; sources are probed for reachability before download and cached in IndexedDB.

### Inpainting

| Model               | Input size | Size     | Notes                                        |
| ------------------- | ---------: | -------- | -------------------------------------------- |
| MI-GAN 512          |        512 | ≈ 28 MB  | Default, smallest and fastest for batch jobs |
| LaMa 512 · INT8     |        512 | ≈ 59 MB  | Fast, recommended for everyday use           |
| LaMa 512 · FP16     |        512 | ≈ 102 MB | Higher accuracy, larger download             |
| LaMa Dynamic · FP16 |        512 | ≈ 98 MB  | Dynamic-resolution LaMa, richer details      |

### Region detection

| Model               | Notes                   |
| ------------------- | ----------------------- |
| EdgeSAM 3×          | Default, lightweight    |
| SlimSAM-77          | Lightweight SAM variant |
| EfficientSAM-Ti / S | EfficientSAM family     |
| MobileSAM           | Mobile-friendly SAM     |
| RepViT-SAM          | RepViT-based SAM        |
| EfficientViT-SAM L0 | EfficientViT-based SAM  |
| SAM 2.1 Tiny        | Latest-generation SAM   |

### Text recognition

| Model           | Notes                                 |
| --------------- | ------------------------------------- |
| PP-OCRv4 Mobile | Default, detector + recognizer + dict |
| PP-OCRv5 Mobile | Newer OCR generation, larger download |

### Watermark removal

| Model    | Input size | Size    | Notes                                                                                 |
| -------- | ---------: | ------- | ------------------------------------------------------------------------------------- |
| SLBR 256 |        256 | ≈ 82 MB | Localizes visible watermarks and restores the background; suits semi-transparent ones |

The SLBR ONNX export is produced from the official PyTorch checkpoint with
`scripts/export_slbr_onnx.py` (see the script header for the one-time setup;
256 is the resolution the official test scripts use). The primary source is the
gitignored `public/models/` folder, so drop the exported `slbr_256.onnx` there
for local runs and desktop builds, then add the URL of your hosted copy to the
`mirrors` of the `slbr-256` entry in `src/config/models.ts` for the web
deployment.

## Getting started

```bash
git clone https://github.com/isixe/inpaintx.git
cd inpaintx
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
inpaintx/
├── src/
│   ├── components/        # Vue islands: editor / settings / download / update / ui
│   ├── config/            # Model registry (inpaint / segment / ocr / watermark categories, sources, sizes)
│   ├── lib/               # Inference, pipeline, mask, OCR, SAM, concurrency, theme, i18n, model cache
│   ├── locales/           # zh / en UI strings
│   ├── pages/             # Astro routes: /, /settings, /download
│   ├── styles/            # Tailwind v4 theme tokens
│   └── workers/           # ONNX inference Web Workers (inpaint / SAM / OCR)
├── electron/              # Electron main process shell
├── scripts/               # ORT asset copy, release notes and SLBR ONNX export helpers
└── public/                # favicon, homepage art, generated ort/ and models/
```

## Supported image formats

| Direction | Formats               |
| --------- | --------------------- |
| Input     | PNG, JPEG, WebP, AVIF |
| Output    | PNG, JPEG, WebP       |

## License

Released under the [MIT License](./LICENSE) © isixe
