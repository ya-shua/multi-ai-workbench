# 桌面端实现路径（浏览器原型无法完成的部分）

桌面端（Tauri 2）原生层正在逐项接入。当前 Key/Ollama 请求由 Rust 原生 HTTP 层发出，避免 WebView CORS 限制；平台网页账号自动派活、签到仍未接入。

## 1. 账号多开与登录态
- 已实现：桌面端可为每个网页账号打开独立 WebView 窗口；Windows/Linux 使用独立 data_directory，macOS 使用独立 data store identifier。独立资料目录尚未做多账号真机验收。
- Key/Ollama 派活走 Rust 原生 HTTP；网页账号目前只能打开官网窗口，不能读取网页回复或自动派活。
- 登录态与 Key 当前仍使用本地 WebView 存储，系统钥匙串/DPAPI 加密尚未实现。

## 2. 轻量请求层
- 已实现基础 Rust HTTP POST：HTTPS API 与本机 Ollama HTTP；OpenAI 兼容聊天请求走原生层，返回真实 HTTP 错误。
- 尚未实现：按账号代理、平台专用认证/适配器、用量/额度查询。国外网络需用户自备合法网络环境。
- 代理检测和按账号代理转发尚未实现，界面已禁用相关入口，不会显示虚构延迟。
- 本项目不提供任何节点或代理服务。

## 3. 定时任务
- 尚未实现：系统级托盘调度与真实平台签到。旧版模拟签到已禁用，不会生成假到账或假历史。
- 防封安全档位目前仅保留设置项，未接入真实签到调度，不会产生实际控制效果。

## 4. 手机遥控
- 尚未实现：局域网 HTTP 服务、手机扫码配对、进度查看、远程派活与汇报推送。
- 后续规划：异地加密中继或 WebDAV 同步。

## 5. 打包
- 本地：`npm run tauri:build`（需 Rust 工具链）。
- 云端：仓库已带 `.github/workflows/build.yml`，推 `v*` 标签或手动触发，Actions 出 Windows/macOS/Linux 安装包。
- 正式发布前替换 `src-tauri/icons/icon.png` 占位图标并做代码签名（可选）。
