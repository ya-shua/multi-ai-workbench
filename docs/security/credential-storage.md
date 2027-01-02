# 本地 API Key 存储说明

本项目面向本机单人使用，不实现企业 RBAC、多用户权限体系或请求时限授权。

## 设计约定

- API Key 由桌面端 Rust 后端保存到操作系统凭据库：Windows Credential Manager、macOS Keychain 或 Linux Secret Service。
- WebView 前端只保存账号资料和凭据配置状态，不把 Key 写入 localStorage、普通配置文件或备份。
- 模型请求由本机后端读取对应账号的 Key 并发出；Key 不回传给前端，也不发送给 AI 模型作为对话内容。
- 用户在账号表单中主动保存/更换 Key 时直接写入系统凭据库；不额外弹窗，不设置请求授权窗口。
- API Key 与账号及 API 主机绑定；修改 API 主机后需重新配置 Key。
- 浏览器预览模式不保存、不调用云端 Key；请使用桌面版。
- 本地 Ollama 不需要云端 Key。
- 备份不包含 Key；在另一台设备恢复后，需要在该设备重新配置 Key。

## 失败处理

- 操作系统凭据库不可用时明确报错，不把 Key 降级保存到普通文件。
- 保存 Key 后做回读校验。
- 删除账号时清理对应系统凭据；清理失败时告知用户。
- 请求关闭自动重定向，避免认证头被转发到其他主机。
- 临时凭据缓冲区尽可能在使用后清理。

## 验收边界

CI 测试通过仅代表代码在对应 runner 环境通过自动化测试，不等于用户设备安装验收。Windows 需要在实际 Windows 电脑上确认 Credential Manager 可用；macOS/Linux 需分别验证各自系统凭据服务。
