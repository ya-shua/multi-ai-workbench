# src-tauri（桌面端骨架）

Tauri 2 最小骨架，Windows 优先、macOS/Linux 兼容。前端为 `../app` 静态页面（`tauri.conf.json` 的 `frontendDist`）。

## 本地打包

前置：Node.js 20+、Rust 工具链；Windows 需 WebView2（Win10/11 一般自带）。

```bash
npm install
npm run tauri:dev     # 开发运行
npm run tauri:build   # 打包，产物在 src-tauri/target/release/bundle/
```

## GitHub Actions 打包（无 Windows 电脑时）

仓库根目录 `.github/workflows/build.yml` 已配置三平台构建：推送 `v*` 标签或在 Actions 页手动触发，完成后在产物（Artifacts）下载 Windows NSIS/MSI、macOS dmg、Linux AppImage。

## 文件

- `tauri.conf.json`：应用名、版本、窗口、打包目标配置模板。
- `Cargo.toml`：Rust 依赖模板（tauri 2）。
- `src/main.rs`：入口；`src/lib.rs` 预留原生命令（按账号代理转发等）。
- `icons/icon.png`：占位图标，正式发布前替换为设计图标（可用 `npx tauri icon` 生成全套尺寸）。
