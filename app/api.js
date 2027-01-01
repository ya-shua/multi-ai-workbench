// 真实 AI 调用层：OpenAI 兼容 API + Ollama 本地。无 key/无配置直接报错，绝不假回复。
// key 只来自用户本地配置（localStorage），代码里不写任何真实 key，只发给用户填的地址。
const PRESETS = {
  "DeepSeek":   { base: "https://api.deepseek.com/v1", model: "deepseek-chat", mode: "key" },
  "豆包":       { base: "https://ark.cn-beijing.volces.com/api/v3", model: "doubao-seed-1-6-250615", mode: "key" },
  "通义":       { base: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-plus", mode: "key" },
  "Kimi":       { base: "https://api.moonshot.cn/v1", model: "kimi-k2-0711-preview", mode: "key" },
  "智谱":       { base: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4-flash", mode: "key" },
  "硅基流动":   { base: "https://api.siliconflow.cn/v1", model: "deepseek-ai/DeepSeek-V3", mode: "key" },
  "Gemini":     { base: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-2.5-flash", mode: "key" },
  "GPT":        { base: "https://api.openai.com/v1", model: "gpt-4o-mini", mode: "key" },
  "Grok":       { base: "https://api.x.ai/v1", model: "grok-3-mini", mode: "key" },
  "Ollama（本地）": { base: "http://localhost:11434", model: "qwen3:8b", mode: "local" },
  "自定义":     { base: "", model: "", mode: "key" },
};
const isLocal = (a) => {
  if (!a) return false;
  if (a.mode === "local") return true;
  try { return ["localhost", "127.0.0.1", "::1"].includes(new URL(a.apiBase).hostname); }
  catch (e) { return false; }
};
function isConfigured(a) {
  if (!a || !(a.apiBase || "").trim() || !(a.model || "").trim()) return false;
  return isLocal(a) || !!(a.apiKey || "").trim();
}
const maskKey = (k) => !k ? "（未填）" : k.length <= 8 ? "••••" : k.slice(0, 3) + "••••" + k.slice(-4);
function normBase(a) {
  let b = (a.apiBase || "").trim().replace(/\/+$/, "");
  b = b.replace(/\/chat\/completions$/, "");
  return b;
}
async function fetchJson(url, opts, timeoutMs) {
  // Tauri 桌面版走 Rust 原生 HTTP，避免 WebView 的跨域/CORS 限制；浏览器预览版仍走 fetch。
  const invoke = window.__TAURI__?.core?.invoke;
  if (invoke) {
    let body;
    try { body = JSON.parse(opts.body || "{}"); }
    catch (e) { throw new Error("请求体不是有效 JSON"); }
    const authorization = opts.headers?.Authorization || "";
    const apiKey = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    try {
      return await invoke("api_http_post", { url, apiKey: apiKey || null, body, timeoutMs });
    } catch (e) {
      throw new Error(typeof e === "string" ? e : (e?.message || String(e)));
    }
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try { res = await fetch(url, { ...opts, signal: ctrl.signal }); }
  catch (e) {
    if (e.name === "AbortError") throw new Error(`请求超时（${Math.round(timeoutMs/1000)}秒无响应）：${url}`);
    throw new Error(`连不上 ${url}（${e.message}）。检查地址、网络${url.includes("localhost") ? "、Ollama 是否已启动（ollama serve）" : ""}。`);
  } finally { clearTimeout(timer); }
  const raw = await res.text();
  let data = null; try { data = JSON.parse(raw); } catch (e) {}
  if (!res.ok) {
    const detail = data?.error?.message || data?.message || raw.slice(0, 200);
    throw new Error(`接口返回 ${res.status}：${detail || res.statusText}`);
  }
  if (!data) throw new Error("接口返回的不是 JSON：" + raw.slice(0, 120));
  return data;
}
// 返回 { text, usage: {prompt, completion, total} | null }
async function callChat(account, messages, timeoutMs = 120000) {
  if (!isConfigured(account))
    throw new Error(account.mode === "local" ? "未配置本地地址或模型名" : "未配置 API 地址 / 模型名 / Key");
  const base = normBase(account), model = account.model.trim();
  if (isLocal(account) && !/\/v1$/.test(base)) {
    const data = await fetchJson(base + "/api/chat", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, messages, stream: false }),
    }, timeoutMs);
    const text = data.message?.content || "";
    if (!text) throw new Error("Ollama 返回空内容（模型可能未下载，先 ollama pull " + model + "）");
    const p = data.prompt_eval_count || 0, c = data.eval_count || 0;
    return { text, usage: (p || c) ? { prompt: p, completion: c, total: p + c } : null };
  }
  const headers = { "Content-Type": "application/json" };
  if (account.apiKey) headers.Authorization = "Bearer " + account.apiKey.trim();
  const data = await fetchJson(base + "/chat/completions", {
    method: "POST", headers,
    body: JSON.stringify({ model, messages }),
  }, timeoutMs);
  const text = data.choices?.[0]?.message?.content || "";
  if (!text) throw new Error("接口返回空内容：" + JSON.stringify(data).slice(0, 160));
  const u = data.usage;
  return { text, usage: u ? { prompt: u.prompt_tokens || 0, completion: u.completion_tokens || 0, total: u.total_tokens || (u.prompt_tokens || 0) + (u.completion_tokens || 0) } : null };
}
async function testConnection(account) {
  return callChat(account, [{ role: "user", content: "只回复 ok" }], 30000);
}
// 网页账号平台（调研 2027-01-01，第三方公开资料，活动以平台页面为准）：
// signin: auto-login=登录即发无需点 / manual=有活动需手动领 / none=无签到活动
const WEB_PLATFORMS = {
  "智谱清言": { loginUrl: "https://chatglm.cn", signin: "manual", note: "请以平台页面实际显示为准；本软件不代点签到、不确认积分到账。" },
  "豆包": { loginUrl: "https://www.doubao.com/chat", signin: "manual", note: "请以平台页面实际显示为准；本软件不代点签到、不确认积分到账。" },
  "讯飞星火": { loginUrl: "https://xinghuo.xfyun.cn", signin: "manual", note: "请以平台页面实际显示为准；本软件不代点签到、不确认积分到账。" },
  "DeepSeek": { loginUrl: "https://chat.deepseek.com", signin: "manual", note: "请以平台页面实际显示为准；本软件不判断是否存在签到活动。" },
  "Kimi": { loginUrl: "https://kimi.moonshot.cn", signin: "manual", note: "请以平台页面实际显示为准；本软件不判断是否存在签到活动。" },
  "通义": { loginUrl: "https://www.qianwen.com", signin: "manual", note: "请以平台页面实际显示为准；本软件不判断是否存在签到活动。" },
  "腾讯元宝": { loginUrl: "https://yuanbao.tencent.com", signin: "manual", note: "请以平台页面实际显示为准；本软件不判断是否存在签到活动。" },
  "WorkBuddy": { loginUrl: "https://www.workbuddy.ai", signin: "manual", note: "WorkBuddy 官方说明签到需在桌面客户端内完成；本软件只打开官方页面，不代签、不读取积分。" },
};
window.WorkbenchAPI = { callChat, testConnection, PRESETS, WEB_PLATFORMS, isConfigured, isLocal, maskKey };
