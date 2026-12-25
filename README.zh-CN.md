<div align="center">

<img src="public/favicon.ico" width="180" alt="PaintX" />

# PaintX

**浏览器本地的图片水印擦除与蒙版修复工具**

[English](./README.md) | [简体中文](./README.zh-CN.md)

</div>

## 介绍

PaintX 是一个基于 `onnxruntime-web` 与多种 ONNX 修复模型（MI-GAN、LaMa、DeepFill v2）的浏览器端水印擦除 / 图像修复工具。所有推理都在本地浏览器内完成：没有后端，图片也不会被上传。

## 功能特性

- **本地推理** — 支持 WebGPU 加速，未启用时回退到 WASM，数据不上传
- **蒙版绘制** — 支持画笔与矩形蒙版、可调羽化，并可将当前蒙版应用到全部图片
- **批量处理** — 一次导入多张图片，分别涂抹蒙版后并行修复
- **可配置并发** — 批量并行数可在设置中调整（默认 3，最大为 CPU 核心数 − 1）
- **撤销 / 重做** — 蒙版笔迹与修复结果都支持历史回退
- **图片管理** — 缩略图、图片切换、列表视图批量选择 / 下载 / 删除、桌面端导航与一键清空
- **多种模型** — MI-GAN、LaMa 512（INT8 / FP16）、LaMa Dynamic、DeepFill v2，选择器按系列分组并可折叠
- **模型管理** — 在设置页下载、缓存、重新加载、删除与设为默认模型
- **模型镜像** — Hugging Face 主源配合 ModelScope 镜像，下载前探测可达性，并缓存到 IndexedDB 以便离线复用
- **首页改版** — 全新响应式落地页，包含背景装饰与特性说明
- **下载页** — 从 GitHub Release 获取桌面端安装包，并按系统自动识别平台
- **桌面端** — Electron 壳，支持启动更新检查、更新提示，以及设置页手动检查更新
- **主题与多语言** — 亮色 / 暗色主题，简体中文 / English 界面

## 技术栈

| 层级   | 技术                                                           |
| ------ | -------------------------------------------------------------- |
| 前端   | Astro 7、Vue 3、TypeScript、Tailwind CSS v4                    |
| UI     | shadcn-vue、reka-ui、Lucide 图标                               |
| 推理   | ONNX Runtime Web、MI-GAN / LaMa / DeepFill v2 ONNX、Web Worker |
| 国际化 | vue-i18n（中文 / 英文）                                        |
| 桌面端 | Electron                                                       |

## 可用模型

模型按系列（MI-GAN、LaMa、DeepFill v2）分组。每个模型配置 Hugging Face 主源与 ModelScope 镜像；下载前会探测各下载源可达性，并缓存在 IndexedDB 中以便离线使用。

| 模型                | 输入尺寸 | 大小      | 说明                           |
| ------------------- | -------: | --------- | ------------------------------ |
| MI-GAN 512          |      512 | 约 28 MB  | 默认，体积最小、速度最快       |
| LaMa 512 · INT8     |      512 | 约 59 MB  | 速度快，适合日常使用           |
| LaMa 512 · FP16     |      512 | 约 102 MB | 精度更高，下载体积更大         |
| LaMa Dynamic · FP16 |      512 | 约 98 MB  | 动态分辨率 LaMa，细节更完整    |
| DeepFill v2 512     |      512 | 约 17 MB  | 门控卷积修复，适合填补较大水印 |

## 快速开始

```bash
git clone https://github.com/isixe/paintx.git
cd paintx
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
paintx/
├── src/
│   ├── components/        # Vue 岛屿：编辑器 / 设置 / 下载 / 更新提示 / UI
│   ├── config/            # 模型注册表数据（系列、下载源、体积）
│   ├── lib/               # 推理、蒙版、并发、主题、i18n、模型缓存等逻辑
│   ├── locales/           # 中英文文案
│   ├── pages/             # Astro 路由：/、/settings、/download
│   ├── styles/            # Tailwind v4 主题变量
│   └── workers/           # ONNX 推理 Web Worker
├── electron/              # Electron 主进程壳
├── scripts/               # ORT 资源复制与发布说明脚本
└── public/                # favicon、首页装饰素材、本地生成的 ort/ 与 models/
```

## 支持的图片格式

| 方向 | 格式                  |
| ---- | --------------------- |
| 输入 | PNG、JPEG、WebP、AVIF |
| 输出 | PNG、JPEG、WebP       |

## 许可证

基于 [MIT License](./LICENSE) 发布 © isixe
