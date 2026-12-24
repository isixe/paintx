<div align="center">

<img src="public/favicon.svg" width="80" alt="PaintX" />

# PaintX

**浏览器本地的图片水印擦除与蒙版修复工具**

[English](./README.md) | [简体中文](./README.zh-CN.md)

</div>

## 介绍

PaintX 是一个基于 LaMa ONNX 模型与 `onnxruntime-web` 的浏览器端水印擦除 / 图像修复工具。所有推理都在本地浏览器内完成：没有后端，图片也不会被上传。

## 功能特性

- **本地推理** — 支持 WebGPU 加速，未启用时回退到 WASM，数据不上传
- **蒙版绘制** — 支持画笔与矩形蒙版，并可调整羽化
- **批量处理** — 一次导入多张图片，分别涂抹蒙版后并行修复
- **应用到全部** — 将当前蒙版复用到批量中的所有图片
- **可配置并发** — 批量并行数可在设置中调整（默认 3，最大为 CPU 核心数 − 1）
- **撤销 / 重做** — 蒙版笔迹与修复结果都支持历史回退
- **图片管理** — 缩略图、图片切换、桌面端导航与一键清空
- **模型管理** — 在设置页下载、缓存与切换 LaMa 模型
- **下载页** — 从 GitHub Release 获取桌面端安装包，并按系统自动识别平台
- **主题与多语言** — 亮色 / 暗色主题，简体中文 / English 界面

## 技术栈

| 层级   | 技术                                         |
| ------ | -------------------------------------------- |
| 前端   | Astro 7、Vue 3、TypeScript、Tailwind CSS v4  |
| UI     | shadcn-vue、reka-ui、Lucide 图标             |
| 推理   | ONNX Runtime Web、LaMa ONNX 模型、Web Worker |
| 国际化 | vue-i18n（中文 / 英文）                      |
| 桌面端 | Electron                                     |

## 可用模型

模型来源为 Hugging Face（`g-ronimo/lama`），并支持 HF Mirror 镜像回退，下载后会缓存在 IndexedDB 中以便离线使用。

| 模型            | 输入尺寸 | 大小      | 说明           |
| --------------- | -------: | --------- | -------------- |
| LaMa 512 · INT8 |      512 | 约 59 MB  | 默认，速度更快 |
| LaMa 512 · FP16 |      512 | 约 102 MB | 质量更高，更大 |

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
| `npm run electron:start` | 构建 Web 应用并启动 Electron 壳     |
| `npm run electron:build` | 构建 Windows portable / NSIS 安装包 |

## 桌面端

桌面端基于 Electron 构建，并发布到 GitHub Release。

| 平台    | 格式                  |
| ------- | --------------------- |
| Windows | Portable、NSIS 安装包 |
| Linux   | AppImage、deb         |
| macOS   | dmg                   |

推送 `v*` 标签会触发发布流程，自动构建并上传桌面端产物。应用内的下载页会根据当前系统提供对应平台的安装包链接。

## 部署

Web 端是纯静态站点，可部署到任意支持静态托管的服务。启用多线程 WASM 需要以下响应头：

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

仓库已内置 Netlify 配置，可直接使用。

## 项目结构

```
paintx/
├── src/
│   ├── components/        # Vue 岛屿：编辑器 / 设置 / 下载 / UI
│   ├── lib/               # 推理、蒙版、并发、主题、i18n 等逻辑
│   ├── locales/           # 中英文文案
│   ├── pages/             # Astro 路由：/、/settings、/download
│   ├── styles/            # Tailwind v4 主题变量
│   └── workers/           # ONNX 推理 Web Worker
├── electron/              # Electron 主进程壳
├── scripts/               # ORT 资源复制脚本
└── public/                # 静态资源；ort/ 与 models/ 为本地生成
```

## 支持的图片格式

| 方向 | 格式                  |
| ---- | --------------------- |
| 输入 | PNG、JPEG、WebP、AVIF |
| 输出 | PNG、JPEG、WebP       |

## 许可证

基于 [MIT License](./LICENSE) 发布 © isixe
