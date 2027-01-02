<div align="center">

<img src="public/favicon.ico" width="180" alt="InpaintX" />

# InpaintX

**浏览器本地的图片水印擦除与蒙版修复工具**

[English](./README.md) | [简体中文](./README.zh-CN.md)

</div>

## 介绍

InpaintX 是一个基于 `onnxruntime-web` 与多种 ONNX 模型（MI-GAN、LaMa、SLBR、SAM 系列区域检测、PP-OCR 文本检测 / 识别）的浏览器端水印擦除 / 图像修复工具。所有推理都在本地浏览器内完成：没有后端，图片也不会被上传。

## 功能特性

- **本地推理** — 支持 WebGPU 加速，未启用时回退到 WASM，数据不上传
- **四种编辑模式** — 涂抹（画笔 / 矩形）、区域识别、SLBR涂抹、文本选区，所选模式会持久化到本地
  - _涂抹_：画笔或矩形蒙版，可调羽化，并可将当前蒙版应用到全部图片
  - _区域识别_：基于 SAM 系列模型点击画面选中目标区域，按当前笔刷自动重涂进蒙版
  - _文本选区_：浏览器本地 PP-OCR 检测并识别文字，支持点选 / 拖拽文本框，或按精确文本匹配批量选中，并将整框矩形填入蒙版
  - _SLBR涂抹_：涂抹含水印的区域，SLBR 模型自动定位区域内的可见水印（含半透明水印）并恢复背景
- **批量处理** — 一次导入多张图片，分别涂抹蒙版后并行修复
- **撤销 / 重做** — 蒙版笔迹与修复结果都支持历史回退
- **视图切换** — 缩略图、图片切换、列表视图批量选择 / 下载 / 删除、桌面端导航与一键清空
- **模型管理** — 在设置页下载、缓存、重新加载、删除模型并设置默认模型
- **主题与多语言** — 亮色 / 暗色主题，简体中文 / English 界面

## 技术栈

| 层级   | 技术                                                                   |
| ------ | ---------------------------------------------------------------------- |
| 前端   | Astro 7、Vue 3、TypeScript、Tailwind CSS v4                            |
| UI     | shadcn-vue、reka-ui、Lucide 图标                                       |
| 推理   | ONNX Runtime Web、MI-GAN / LaMa / SLBR / SAM / PP-OCR ONNX、Web Worker |
| 国际化 | vue-i18n（中文 / 英文）                                                |
| 桌面端 | Electron                                                               |

## 可用模型

模型按分类（填充、区域检测、文本识别、水印去除）与系列分组。每个模型配置主下载源与镜像；下载前会探测各下载源可达性，并缓存在 IndexedDB 中以便离线使用。

### 图像修复

| 模型                | 输入尺寸 | 大小      | 说明                        |
| ------------------- | -------: | --------- | --------------------------- |
| MI-GAN 512          |      512 | 约 28 MB  | 默认，体积最小、速度最快    |
| LaMa 512 · INT8     |      512 | 约 59 MB  | 速度快，适合日常使用        |
| LaMa 512 · FP16     |      512 | 约 102 MB | 精度更高，下载体积更大      |
| LaMa Dynamic · FP16 |      512 | 约 98 MB  | 动态分辨率 LaMa，细节更完整 |

### 区域检测

| 模型                | 说明                     |
| ------------------- | ------------------------ |
| EdgeSAM 3×          | 默认，轻量               |
| SlimSAM-77          | 轻量 SAM 变体            |
| EfficientSAM-Ti / S | EfficientSAM 系列        |
| MobileSAM           | 移动端友好型 SAM         |
| RepViT-SAM          | 基于 RepViT 的 SAM       |
| EfficientViT-SAM L0 | 基于 EfficientViT 的 SAM |
| SAM 2.1 Tiny        | 新一代 SAM               |

### 文本识别

| 模型            | 说明                     |
| --------------- | ------------------------ |
| PP-OCRv4 Mobile | 默认，检测 + 识别 + 词典 |
| PP-OCRv5 Mobile | 新一代 OCR，下载体积更大 |

### 水印去除

| 模型     | 输入尺寸 | 大小     | 说明                                       |
| -------- | -------: | -------- | ------------------------------------------ |
| SLBR 256 |      256 | 约 82 MB | 自动定位可见水印并恢复背景，适合半透明水印 |

SLBR 的 ONNX 导出文件由 `scripts/export_slbr_onnx.py` 从官方 PyTorch 权重生成（脚本头部有一次性环境说明；256 为官方测试脚本使用的分辨率）。主下载源指向被 gitignore 的 `public/models/` 目录：把导出的 `slbr_256.onnx` 放入该目录即可在本地与桌面端使用；部署网页版时，请将托管后的文件地址填入 `src/config/models.ts` 中 `slbr-256` 条目的 `mirrors`。

## 快速开始

```bash
git clone https://github.com/isixe/inpaintx.git
cd inpaintx
npm install
npm run ort:copy   # 将 ONNX Runtime 资源复制到 public/ort
npm run dev
```

然后打开 <http://localhost:4321>。

## 常用命令

| 命令                     | 说明                                |
| ------------------------ | ----------------------------------- |
| `npm run dev`            | 启动 Web 开发服务器                 |
| `npm run build`          | 构建静态站点到 `dist/`              |
| `npm run preview`        | 预览生产构建                        |
| `npm run check`          | 运行 `astro check`                  |
| `npm run typecheck:vue`  | 运行 `vue-tsc --noEmit`             |
| `npm run lint`           | 运行 ESLint                         |
| `npm run format`         | 运行 Prettier                       |
| `npm run electron:start` | 构建 Web 应用并启动 Electron 壳     |
| `npm run electron:build` | 构建 Windows portable / NSIS 安装包 |

## 项目结构

```
inpaintx/
├── src/
│   ├── components/        # Vue 岛屿：编辑器 / 设置 / 下载 / 更新提示 / UI
│   ├── config/            # 模型注册表（填充 / 区域检测 / OCR / 水印去除分类、下载源、体积）
│   ├── lib/               # 推理、流水线、蒙版、OCR、SAM、并发、主题、i18n、模型缓存等逻辑
│   ├── locales/           # 中英文文案
│   ├── pages/             # Astro 路由：/、/settings、/download
│   ├── styles/            # Tailwind v4 主题变量
│   └── workers/           # ONNX 推理 Web Worker（填充 / SAM / OCR）
├── electron/              # Electron 主进程壳
├── scripts/               # ORT 资源复制、发布说明与 SLBR ONNX 导出脚本
└── public/                # favicon、首页装饰素材、本地生成的 ort/ 与 models/
```

## 支持的图片格式

| 方向 | 格式                  |
| ---- | --------------------- |
| 输入 | PNG、JPEG、WebP、AVIF |
| 输出 | PNG、JPEG、WebP       |

## 许可证

基于 [MIT License](./LICENSE) 发布 © isixe
