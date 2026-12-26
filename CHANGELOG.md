# 更新日志

## v0.1.6

### 中文

- 修复切换模型后拖拽绘制蒙版有时断触、只画出一个点的问题
- 优化模型缓存检查：切换模型时只读取缓存元数据，不再反序列化完整模型文件，避免主线程长时间卡顿
- 设置页“重新加载”仅刷新本地模型缓存信息，不再自动下载未缓存模型或访问在线下载源
- 缓存管理卡片移除“已缓存 N 个”标记
- 缩小列表视图批量操作按钮文字
- 网页版新增访问统计，桌面端不加载统计脚本
- 更新日志新增英文内容，GitHub Release 自动生成中英双语发布说明

### English

- Fixed mask strokes sometimes breaking into a single dot while dragging after switching models
- Optimized model cache inspection: switching models now reads lightweight cache metadata only instead of deserializing full model files, preventing long main-thread stalls
- The Settings “Reload” action now only refreshes local model cache info and no longer downloads uncached models or contacts online sources
- Removed the “cached N” badge from the cache management card
- Reduced text size of batch action buttons in list view
- Added analytics to the web app only; desktop builds do not load the tracker
- Added English changelog entries and bilingual GitHub Release notes generation

## v0.1.5

### 中文

- 首页全新改版：新增背景图与装饰元素，优化移动端和桌面端标题、上传框及特性说明布局
- 模型库扩展：新增 MI-GAN 512（默认模型）、LaMa Dynamic 与 DeepFill v2，移除 Hayai Inpaint Nano
- 模型按系列分组展示，支持折叠；设置页视觉间距与滚动条优化
- 模型选择下拉面板支持固定宽度与分组折叠
- 统一页头按钮样式：移动端圆形图标、桌面端胶囊按钮，返回按钮移至图标组最左侧
- 调整设置页导航标签与全站按钮字号

### English

- Fully redesigned homepage: added background artwork and decorative elements, with improved titles, upload box, and feature layout on mobile and desktop
- Expanded model library: added MI-GAN 512 (new default), LaMa Dynamic, and DeepFill v2; removed Hayai Inpaint Nano
- Models are now grouped by family with collapsible groups; refined settings page spacing and scrollbars
- The model picker dropdown now keeps a fixed width and supports collapsing groups
- Unified header button styles: circular icons on mobile, pill buttons on desktop, with the back button placed leftmost
- Adjusted settings navigation tabs and button typography across the app

## v0.1.4

### 中文

- 图片切换器新增列表视图，支持批量选择图片并批量下载、删除
- 设置页布局调整，常规设置移至页面顶部
- 模型下载前先并发探测全部下载源可达性，自动跳过不可达的源，避免在无法访问的源上长时间等待
- 模型镜像源由 hf-mirror.com 切换为 ModelScope

### English

- The image switcher gains a list view with multi-select for batch download and deletion
- Settings page layout refresh: general settings moved to the top
- All model download sources are probed in parallel before downloading; unreachable mirrors are skipped automatically to avoid long waits
- Switched the model mirror from hf-mirror.com to ModelScope

## v0.1.3

### 中文

- 新增桌面版下载页，并提供 Windows NSIS 安装包下载目标
- 桌面端新增启动时检查更新，发现新版本时在右下角展示更新提示
- 设置页关于区域当前版本右侧新增“检查更新”按钮（仅桌面端显示），点击后显示检查中状态，并通过提示反馈检查结果
- 应用图标更换为 favicon，并统一页头组件与排版

### English

- Added a desktop download page with a Windows NSIS installer target
- Desktop builds now check for updates on startup and show a notice in the bottom-right corner when a new version is available
- Added a “Check for updates” button next to the current version in Settings → About (desktop only), with an in-progress state and toast feedback
- Replaced the app icon with the favicon and unified header components and typography

## v0.1.2

### 中文

- 支持批量上传、切换和管理多张图片，并在图片切换器中展示处理状态
- 新增批量修复：一键处理全部仅处理已涂抹蒙版的图片，并支持将蒙版应用到全部图片
- 新增批量并发设置，默认 3 并发，最高为 CPU 核心数减 1（预留 1 核用于界面渲染）
- 新增桌面端图片切换按钮，优化图片切换器在桌面端与移动端的布局和层级
- 撤销/重做支持回退与恢复修复后的图片结果
- 修复后的图片在重新涂抹蒙版时隐藏已完成标记
- 侧边栏支持清空全部图片，操作区域不再固定在顶部，随面板一起滚动

### English

- Batch upload, switching, and management for multiple images, with per-image processing status in the switcher
- New batch repair: “process all” only runs images with painted masks, and masks can be applied to all images
- Configurable batch concurrency, default 3, capped at CPU cores minus 1 (one core reserved for UI rendering)
- Added desktop prev/next buttons and refined the switcher layout and layering on desktop and mobile
- Undo/redo now covers inpainted image results
- The “done” badge is hidden when repainting the mask on a completed image
- The sidebar supports clearing all images, and its action area scrolls with the panel instead of staying pinned

## v0.1.0

### 中文

首个公开版本。

- 浏览器本地水印擦除与蒙版修复：涂抹或框选蒙版，LaMa 模型通过 onnxruntime-web 在本机 WASM 中补全画面，图片不会上传
- 蒙版绘制支持画笔与矩形工具，可平移缩放画布，多级撤销重做（Ctrl+Z / Ctrl+Y）
- 模型缓存于浏览器 IndexedDB，下载一次后续秒开；Hugging Face 下载失败自动回落镜像源
- 设置页支持模型管理（下载、重新下载、删除、设为默认模型）、缓存管理与界面外观（明暗主题、语言切换）
- 主页与设置页之间客户端路由切换，无需整页刷新；页头新增 GitHub 仓库入口
- Electron 桌面端支持：Windows 便携版、Linux AppImage、Linux deb 安装包、macOS DMG（Intel / Apple Silicon）

### English

First public release.

- In-browser watermark removal with mask inpainting: brush or rectangle masks; LaMa runs fully in local WASM via onnxruntime-web — images never leave your device
- Brush and rectangle mask tools with pan/zoom canvas and multi-step undo/redo (Ctrl+Z / Ctrl+Y)
- Models cache in IndexedDB for instant reloads; downloads automatically fall back to mirrors when Hugging Face fails
- Settings include model management (download, re-download, delete, set default), cache management, and appearance (theme and language)
- Client-side routing between home and settings without full page reloads; GitHub repo link in the header
- Electron desktop builds: Windows portable, Linux AppImage/deb, macOS DMG (Intel / Apple Silicon)
