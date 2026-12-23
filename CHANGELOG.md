# 更新日志

## v0.1.0

首个公开版本。

- 浏览器本地水印擦除与蒙版修复：涂抹或框选蒙版，LaMa 模型通过 onnxruntime-web 在本机 WASM 中补全画面，图片不会上传
- 蒙版绘制支持画笔与矩形工具，可平移缩放画布，多级撤销重做（Ctrl+Z / Ctrl+Y）
- 模型缓存于浏览器 IndexedDB，下载一次后续秒开；Hugging Face 下载失败自动回落镜像源
- 设置页支持模型管理（下载、重新下载、删除、设为默认模型）、缓存管理与界面外观（明暗主题、语言切换）
- 主页与设置页之间客户端路由切换，无需整页刷新；页头新增 GitHub 仓库入口
- Electron 桌面端支持：Windows 便携版、Linux AppImage、Linux deb 安装包、macOS DMG（Intel / Apple Silicon）
