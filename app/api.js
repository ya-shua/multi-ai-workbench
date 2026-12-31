// OpenAI 兼容 API 调用模块。填了 key 真调用，没 key 由上层走模拟回复。
// key 只来自用户本地配置（localStorage），代码里不写任何真实 key。
async function callChat(account, messages, timeoutMs = 30000) {
  const base = (account.apiBase || "").replace(/\/$/, "");
  if (!base || !account.apiKey) throw new Error("未配置 API 地址或 key");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(base + "/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + account.apiKey,
      },
      body: JSON.stringify({ model: account.model || "deepseek-chat", messages }),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error("API 请求失败：" + res.status);
    const data = await res.json();
    return data.choices?.[0]?.message?.content || "";
  } catch (e) {
    if (e.name === "AbortError") throw new Error("API 请求超时");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
// 注：浏览器 fetch 无法直接走 HTTP/SOCKS 代理；代理地址先保存配置，
// 桌面端（Tauri）接入时由原生层按账号代理转发。项目不提供任何节点。
window.WorkbenchAPI = { callChat };
