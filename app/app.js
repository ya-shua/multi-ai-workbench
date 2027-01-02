// 多AI智能工作台 v0.1.2：组织树（可编辑）/ 群聊 / 任务流 / 号池管理 / 真实 API 接入
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const VERSION = "0.2.0";
const STATE_KEY = "workbench-state-v3";
const OLD_STATE_KEY = "workbench-state-v2";
const hasEmbeddedCredentialUrl = (raw) => {
  if (!raw || typeof raw !== "string") return false;
  try {
    const url = new URL(raw.trim());
    return !!url.username || !!url.password || !!url.search || !!url.hash;
  } catch { return false; }
};
const isLoopbackApiUrl = (raw) => {
  try { return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(raw.trim()).hostname); }
  catch { return false; }
};
const clampPercent = (v) => Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
const quotaStatusOf = (pct) => pct == null ? "unknown" : pct <= 0 ? "empty" : pct < 20 ? "low" : "available";
function normalizeQuota(a) {
  // 平台没有真实额度接口：未知就是 null，绝不默认编一个 80%。
  if (a.quotaPercent === undefined || a.quotaPercent === null || a.quotaPercent === "") {
    a.quotaPercent = null; a.quota = "unknown"; return a;
  }
  a.quotaPercent = clampPercent(a.quotaPercent);
  a.quota = quotaStatusOf(a.quotaPercent);
  return a;
}
function setQuotaPercent(a, v) { a.quotaPercent = clampPercent(v); a.quota = quotaStatusOf(a.quotaPercent); }
const quotaThreshold = () => clampPercent(state?.settings?.quotaAlertThreshold ?? 20);
const quotaTier = (a) => a.disabled || a.quotaPercent == null ? "grey" : a.quotaPercent <= 0 ? "grey" : a.quotaPercent < quotaThreshold() ? "red" : a.quotaPercent < 50 ? "yellow" : "green";

function emptyOrg() {
  return { id: "root", name: "项目组织", leaderId: null, memberIds: [], children: [] };
}
function emptyState() {
  // 新装只建立空工作区，不预置示例账号、部门、任务或聊天内容。
  const org = emptyOrg();
  const fresh = { counters: {}, accounts: [], org,
    pinned: { convs: [], accounts: [], board: [] }, privateChats: [], dmHistory: {}, channelHistory: {}, hiddenConvs: [] };
  return window.WorkbenchDomain?.migrateState ? window.WorkbenchDomain.migrateState(fresh) : fresh;
}
let legacyCredentials = [];
let credentialVaultReady = false;
let state = loadState();
function loadState() {
  for (const key of [STATE_KEY, OLD_STATE_KEY]) {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const s = JSON.parse(raw);
        if (s && Array.isArray(s.accounts)) {
          // 旧版本或异常账号资料必须降级为“未配置”，不能让单条坏数据拖垮整个启动过程。
          s.counters = s.counters && typeof s.counters === "object" && !Array.isArray(s.counters) ? s.counters : {};
          s.settings = s.settings && typeof s.settings === "object" && !Array.isArray(s.settings) ? s.settings : {};
          if (typeof s.settings.proxy === "string" && hasEmbeddedCredentialUrl(s.settings.proxy)) s.settings.proxy = "";
          s.schedule = s.schedule && typeof s.schedule === "object" && !Array.isArray(s.schedule) ? s.schedule : {};
          legacyCredentials = [];
          s.accounts = s.accounts.filter((a) => a && typeof a === "object" && !Array.isArray(a) &&
            typeof a.id === "string" && a.id.trim() && typeof a.platform === "string" && a.platform.trim())
            .map((a) => {
              const legacyKey = typeof a.apiKey === "string" ? a.apiKey : "";
              if (legacyKey) legacyCredentials.push({ accountId: a.id, secret: legacyKey, apiUrl: typeof a.apiBase === "string" ? a.apiBase : "" });
              const { apiKey: _legacyApiKey, ...safeAccount } = a;
              return ({
              ...safeAccount,
              nickname: typeof a.nickname === "string" ? a.nickname : "",
              code: typeof a.code === "string" ? a.code : "",
              role: typeof a.role === "string" ? a.role : "成员",
              apiBase: typeof a.apiBase === "string" && !hasEmbeddedCredentialUrl(a.apiBase) ? a.apiBase : "",
              model: typeof a.model === "string" ? a.model : "",
              credentialConfigured: false,
              proxy: typeof a.proxy === "string" && !hasEmbeddedCredentialUrl(a.proxy) ? a.proxy : "",
              mode: ["web", "key", "local", "account"].includes(a.mode) ? a.mode :
                (typeof a.apiKey === "string" && a.apiKey ? "key" : "account"),
              usage: a.usage && typeof a.usage === "object" && !Array.isArray(a.usage) ? a.usage :
                { calls: 0, prompt: 0, completion: 0, total: 0 }
              });
            });
          // If a prior migration saved v3 but crashed before deleting v2, recover
          // remaining v2 secrets for accounts that still exist in the current state.
          if (key === STATE_KEY) {
            try {
              const oldRaw = localStorage.getItem(OLD_STATE_KEY);
              const oldState = oldRaw ? JSON.parse(oldRaw) : null;
              const currentById = new Map(s.accounts.map((account) => [account.id, account]));
              const migratedIds = new Set(legacyCredentials.map((item) => item.accountId));
              for (const oldAccount of (Array.isArray(oldState?.accounts) ? oldState.accounts : [])) {
                if (!oldAccount || typeof oldAccount.id !== "string") continue;
                const current = currentById.get(oldAccount.id);
                if (!current) continue;
                if (!current.apiBase && typeof oldAccount.apiBase === "string" && !hasEmbeddedCredentialUrl(oldAccount.apiBase)) {
                  current.apiBase = oldAccount.apiBase;
                }
                if (migratedIds.has(oldAccount.id)) {
                  const existing = legacyCredentials.find((item) => item.accountId === oldAccount.id);
                  if (existing && !existing.apiUrl) existing.apiUrl = current.apiBase || "";
                  continue;
                }
                const oldKey = typeof oldAccount.apiKey === "string" ? oldAccount.apiKey : "";
                if (!oldKey) continue;
                const oldApiUrl = typeof oldAccount.apiBase === "string" && !hasEmbeddedCredentialUrl(oldAccount.apiBase)
                  ? oldAccount.apiBase : (current.apiBase || "");
                legacyCredentials.push({ accountId: current.id, secret: oldKey, apiUrl: oldApiUrl });
                migratedIds.add(current.id);
              }
            } catch (e) {
              // Do not block opening the current workspace; OLD_STATE_KEY is retained
              // until the vault migration path can safely complete.
            }
          }
          const sanitizeOrg = (node, depth = 0) => {
            if (!node || typeof node !== "object" || Array.isArray(node)) return emptyOrg();
            node.id = typeof node.id === "string" ? node.id : (depth === 0 ? "root" : "group-" + depth);
            node.name = typeof node.name === "string" ? node.name : (depth === 0 ? "项目组织" : "未命名小组");
            node.leaderId = typeof node.leaderId === "string" ? node.leaderId : null;
            node.memberIds = Array.isArray(node.memberIds) ? node.memberIds.filter((id) => typeof id === "string") : [];
            node.children = Array.isArray(node.children) ? node.children.map((child) => sanitizeOrg(child, depth + 1)) : [];
            return node;
          };
          s.org = sanitizeOrg(s.org);
          s.pinned = s.pinned && typeof s.pinned === "object" && !Array.isArray(s.pinned) ? s.pinned : {};
          s.privateChats = Array.isArray(s.privateChats) ? s.privateChats : [];
          s.dmHistory = s.dmHistory && typeof s.dmHistory === "object" && !Array.isArray(s.dmHistory) ? s.dmHistory : {};
          s.hiddenConvs = Array.isArray(s.hiddenConvs) ? s.hiddenConvs : [];
          s.channelHistory = s.channelHistory && typeof s.channelHistory === "object" && !Array.isArray(s.channelHistory) ? s.channelHistory : {};
          const DEMO_IDS = new Set(["a1","a2","a3","a4","a5","a6","a7","a8","a9","a10","a11"]);
          s.accounts = s.accounts.filter((a) => !(DEMO_IDS.has(a.id) && !legacyCredentials.some((item) => item.accountId === a.id) && !a.apiBase));
          s.accounts.forEach((a) => { normalizeQuota(a); a.nickname ||= a.code || a.platform; a.code ||= a.platform + "-01"; a.role ||= "成员";
            a.usage ||= { calls: 0, prompt: 0, completion: 0, total: 0 }; });
          const alive = new Set(s.accounts.map((a) => a.id));
          const clean = (n) => { if (n.leaderId && !alive.has(n.leaderId)) n.leaderId = null;
            n.memberIds = (n.memberIds || []).filter((id) => alive.has(id)); (n.children || []).forEach(clean); };
          if (s.org) {
            clean(s.org);
            const seededGroupIds = new Set(["g-dev", "g-front", "g-back", "g-copy", "g-review"]);
            const pruneEmptySeeds = (node) => {
              node.children = (node.children || []).filter((child) =>
                !(seededGroupIds.has(child.id) && !child.leaderId && !(child.memberIds || []).length));
              node.children.forEach(pruneEmptySeeds);
            };
            pruneEmptySeeds(s.org);
          }
          if (!s.org || !Array.isArray(s.org.children)) s.org = emptyOrg();
          normalizePins(s);
          return window.WorkbenchDomain?.migrateState ? window.WorkbenchDomain.migrateState(s) : s;
        }
      }
    } catch (e) { /* 损坏数据跳过，最终建立空白工作区 */ }
  }
  return emptyState();
}
let saveWarned = false;
function setStorageStatus(ok, error) {
  const el = document.querySelector("#storage-status");
  if (!el) return;
  el.textContent = ok ? "本地保存正常" : "保存失败：请立即导出备份。原因：" + (error?.message || "存储空间不足或浏览器限制");
  el.dataset.state = ok ? "ok" : "error";
}
function saveState() {
  if (!credentialVaultReady && legacyCredentials.length) return false;
  try {
    const safeState = JSON.parse(JSON.stringify(state));
    (safeState.accounts || []).forEach((account) => {
      delete account.apiKey;
      if (hasEmbeddedCredentialUrl(account.apiBase)) account.apiBase = "";
      if (hasEmbeddedCredentialUrl(account.proxy)) account.proxy = "";
    });
    if (safeState.settings && hasEmbeddedCredentialUrl(safeState.settings.proxy)) safeState.settings.proxy = "";
    localStorage.setItem(STATE_KEY, JSON.stringify(safeState));
    setStorageStatus(true);
    return true;
  } catch (e) {
    setStorageStatus(false, e);
    if (!saveWarned) {
      saveWarned = true;
      console.error("本地保存失败，当前修改可能无法保留", e);
      alert("重要提醒：本地保存失败！刚才的修改可能无法保留。请先导出数据备份，并检查磁盘/浏览器存储空间。");
    }
    return false;
  }
}
async function initializeCredentialVault() {
  const invoke = window.__TAURI__?.core?.invoke;
  if (legacyCredentials.length && !invoke) {
    alert("安全迁移未完成：检测到旧版明文 API Key，但当前不是桌面版。请在桌面版打开本工作区；模型调用已暂停。");
    return;
  }
  try {
    if (invoke) {
      for (const item of legacyCredentials) await invoke("set_api_credential", { accountId: item.accountId, secret: item.secret, apiUrl: item.apiUrl });
      for (const account of state.accounts) {
        if (account.mode === "key" && account.apiBase) {
          // Re-check the stored origin after migration; a legacy Key from an older host
          // must not appear authorized for a newer endpoint.
          try {
            account.credentialConfigured = await invoke("api_credential_status", { accountId: account.id, apiUrl: account.apiBase });
          } catch {
            // An unavailable OS vault should disable cloud calls, not prevent the local workspace from opening.
            account.credentialConfigured = false;
          }
        } else account.credentialConfigured = false;
      }
    } else state.accounts.forEach((account) => { account.credentialConfigured = false; });
    credentialVaultReady = true;
    if (!saveState()) throw new Error("不含密钥的账号状态无法保存；旧明文数据仍保留");
    legacyCredentials.forEach((item) => { item.secret = ""; });
    legacyCredentials = [];
    localStorage.removeItem(OLD_STATE_KEY);
    refreshAll();
  } catch (error) {
    credentialVaultReady = false;
    alert("系统密钥库迁移失败。旧数据未清除，模型调用已暂停。请检查系统凭据管理器后重试。原因：" + (typeof error === "string" ? error : error?.message || "未知错误"));
  }
}

function exportWorkbenchBackup() {
  // 备份保留聊天、组织、任务和设置，但故意不导出 API Key，避免密钥落入普通文件。
  const snapshot = JSON.parse(JSON.stringify(state));
  (snapshot.accounts || []).forEach((account) => { account.apiKey = ""; account.proxy = ""; });
  if (snapshot.settings && typeof snapshot.settings.proxy === "string") snapshot.settings.proxy = "";
  const payload = {
    format: "multi-ai-workbench-backup",
    version: VERSION,
    exportedAt: new Date().toISOString(),
    containsApiKeys: false,
    state: snapshot
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "multi-ai-workbench-backup-" + new Date().toISOString().slice(0, 10) + ".json";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  alert("备份文件已生成。聊天和工作数据已包含；出于安全考虑，API Key 未写入备份，恢复后需要重新填写。");
}
window.exportWorkbenchBackup = exportWorkbenchBackup;
async function importWorkbenchBackup(file) {
  let payload;
  try { payload = JSON.parse(await file.text()); }
  catch { alert("备份文件无法读取：请确认选择的是本软件导出的 JSON 文件。"); return; }
  const rawIncoming = payload?.state;
  const incoming = rawIncoming && window.WorkbenchDomain?.migrateState
    ? window.WorkbenchDomain.migrateState(rawIncoming) : rawIncoming;
  if (payload?.format !== "multi-ai-workbench-backup" ||
      !incoming || !Array.isArray(incoming.accounts) ||
      !incoming.counters || typeof incoming.counters !== "object" ||
      !incoming.org || !Array.isArray(incoming.org.children)) {
    alert("备份文件格式不正确或内容不完整，没有修改当前数据。");
    return;
  }
  if (!confirm("确定从这个备份恢复吗？当前聊天、组织和任务数据将被备份内容替换。建议先导出当前数据。")) return;
  // 只在同一台设备、同一账号 ID 且平台一致时保留本机现有密钥；绝不从备份导入密钥或代理。
  const current = new Map((state.accounts || []).map((account) => [account.id, account]));
  incoming.accounts = incoming.accounts.filter((account) => account && account.id && account.platform).map((account) => {
    const local = current.get(account.id);
    return { ...account,
      credentialConfigured: false,
      proxy: ""
    };
  });
  if (incoming.settings && typeof incoming.settings === "object") incoming.settings.proxy = "";
  normalizePins(incoming);
  const previousState = state;
  state = incoming;
  if (!saveState()) {
    state = previousState;
    alert("恢复失败：本机无法保存数据，已保留当前数据。请检查存储空间。");
    return;
  }
  alert("备份恢复完成。为安全起见，备份中的 API Key 和代理不会恢复；其他设备的账号需要重新填写 Key。");
  location.reload();
}
window.importWorkbenchBackup = importWorkbenchBackup;
document.addEventListener("click", (event) => {
  if (event.target.closest("#btn-export-backup")) exportWorkbenchBackup();
  if (event.target.closest("#btn-import-backup")) document.querySelector("#backup-file-input")?.click();
});
document.querySelector("#backup-file-input")?.addEventListener("change", (event) => {
  const file = event.target.files?.[0];
  if (file) importWorkbenchBackup(file);
  event.target.value = "";
});
function normalizePins(s) {
  s.pinned = s.pinned && typeof s.pinned === "object" && !Array.isArray(s.pinned) ? s.pinned : {};
  for (const key of ["convs", "accounts", "board"]) {
    if (!Array.isArray(s.pinned[key])) s.pinned[key] = [];
  }
  if (!Array.isArray(s.privateChats)) s.privateChats = [];
  if (!s.dmHistory || typeof s.dmHistory !== "object" || Array.isArray(s.dmHistory)) s.dmHistory = {};
  if (!Array.isArray(s.hiddenConvs)) s.hiddenConvs = [];
  return s;
}
const isPinned = (kind, id) => (state.pinned?.[kind] || []).includes(id);
function togglePin(kind, id) {
  normalizePins(state);
  const arr = state.pinned[kind];
  const i = arr.indexOf(id);
  if (i >= 0) arr.splice(i, 1); else arr.unshift(id);
  saveState();
  return i < 0;
}
const pinFirst = (kind, list, idOf) => [...list].sort((a, b) =>
  (isPinned(kind, idOf(b)) ? 1 : 0) - (isPinned(kind, idOf(a)) ? 1 : 0));

// ---------- 微信式右键菜单（置顶等操作不常驻标签，右键唤出） ----------
function showContextMenu(x, y, items) {
  document.querySelector(".ctx-menu")?.remove();
  const menu = document.createElement("div");
  menu.className = "ctx-menu"; menu.setAttribute("role", "menu");
  menu.innerHTML = items.map((it, i) =>
    `<button role="menuitem" data-i="${i}" class="${it.danger ? "danger" : ""}">${esc(it.label)}</button>`).join("");
  document.body.appendChild(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + "px";
  menu.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + "px";
  menu.querySelectorAll("button").forEach((b) => b.onclick = () => { menu.remove(); items[Number(b.dataset.i)].fn(); });
  setTimeout(() => document.addEventListener("click", () => menu.remove(), { once: true }), 0);
}
document.addEventListener("keydown", (e) => { if (e.key === "Escape") document.querySelector(".ctx-menu")?.remove(); });
window.showContextMenu = showContextMenu;

// ---------- AI 头像库（原创 SVG 拟人形象，按各 AI 性格设计，非他人二创图） ----------
// 灵感取自各平台气质（豆包的亲和、DeepSeek 的深海、Kimi 的月亮…），形象均为本项目原创绘制；
// 用户可在账号设置里换内置头像，或上传自己的图片替换。
const AVATAR_LIBRARY = [
  ["bun","豆包包子","豆包"],["whale","深海小鲸","DeepSeek"],["moon","月亮守夜人","Kimi"],
  ["sprout","新芽助手","通义"],["star","星辰参谋","智谱"],["chip","芯片管家","硅基流动"],
  ["sunrise","晨光管家","Today AI"],["alpaca","本地羊驼","Ollama"],["spark","火花缪斯","Muse"],["swirl","漩涡智者","GPT"],
  ["twins","双子星","Gemini"],["comet","彗星浪客","Grok"],["quill","羽毛笔作家","Claude"],
  ["cat","猫猫参谋","通用"],["fox","机灵狐狸","通用"],["owl","猫头鹰博士","通用"],
  ["robot","小机器人","通用"],["panda","熊猫团子","通用"],["penguin","企鹅信使","通用"],
];
const PLATFORM_AVATAR = { "豆包":"bun","DeepSeek":"whale","Kimi":"moon","通义":"sprout","智谱":"star",
  "硅基流动":"chip","Today AI":"sunrise","Ollama":"alpaca","Muse":"spark","GPT":"swirl","ChatGPT":"swirl","Gemini":"twins","Grok":"comet","Claude":"quill" };
const eyes = (y=36,c="#26303d") => `<circle cx="25" cy="${y}" r="2.6" fill="${c}"/><circle cx="39" cy="${y}" r="2.6" fill="${c}"/><path d="M27 ${y+6}q5 4 10 0" stroke="${c}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
const blush = `<circle cx="19" cy="42" r="3.4" fill="#ffb3b3" opacity=".8"/><circle cx="45" cy="42" r="3.4" fill="#ffb3b3" opacity=".8"/>`;
function avatarSvg(id) {
  const bg = (a,b) => `<defs><linearGradient id="g${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="64" height="64" fill="url(#g${id})"/>`;
  const art = {
    bun: bg("#ffd9a0","#ffb26b") + `<ellipse cx="32" cy="38" rx="19" ry="16" fill="#fff7ec"/><path d="M24 26q8-7 16 0M28 23q4-4 8 0" stroke="#e8c39a" stroke-width="2.4" fill="none" stroke-linecap="round"/>` + eyes(38) + blush,
    whale: bg("#1d4ed8","#38bdf8") + `<path d="M12 40q4-15 22-15 13 0 17 8l6-5q1 10-6 14-5 9-19 9-16 0-20-11z" fill="#e0f2fe"/><path d="M16 45q14 6 30-1" stroke="#7dd3fc" stroke-width="2.4" fill="none"/>` + eyes(38) + `<circle cx="46" cy="22" r="2" fill="#bae6fd"/><circle cx="51" cy="17" r="1.5" fill="#bae6fd"/>`,
    moon: bg("#1e1b4b","#4338ca") + `<path d="M42 12a20 20 0 1 0 10 30A16 16 0 0 1 42 12z" fill="#fde68a"/>` + eyes(36,"#92400e") + `<path d="M50 14l1.4 3.6L55 19l-3.6 1.4L50 24l-1.4-3.6L45 19l3.6-1.4z" fill="#fff"/>`,
    sprout: bg("#bbf7d0","#4ade80") + `<circle cx="32" cy="40" r="16" fill="#f0fdf4"/><path d="M32 26v-8M32 20q-9-2-11-10 9 0 11 7M32 18q9-2 11-10-9 0-11 7" stroke="#16a34a" stroke-width="3" fill="#86efac" stroke-linejoin="round"/>` + eyes(40) + blush,
    star: bg("#4c1d95","#9333ea") + `<path d="M32 10l5.6 13.4L52 25l-10.8 9.4L44.4 49 32 41.6 19.6 49l3.2-14.6L12 25l14.4-1.6z" fill="#fde047"/>` + eyes(34,"#713f12"),
    chip: bg("#0f766e","#2dd4bf") + `<rect x="17" y="17" width="30" height="30" rx="7" fill="#134e4a"/>${[22,32,42].map(x=>`<path d="M${x} 17V9M${x} 55v-8M17 ${x}H9M55 ${x}h-8" stroke="#99f6e4" stroke-width="3" stroke-linecap="round"/>`).join("")}` + eyes(32,"#99f6e4"),
    sunrise: bg("#fff7ed","#fed7aa") + `<rect x="13" y="18" width="38" height="34" rx="7" fill="#fffbeb"/><path d="M13 27h38" stroke="#fb923c" stroke-width="4"/><path d="M22 13v9M42 13v9" stroke="#ea580c" stroke-width="4" stroke-linecap="round"/><path d="M21 45a11 11 0 0 1 22 0z" fill="#facc15"/><path d="M32 30v-4M20 34l-3-3M44 34l3-3" stroke="#f59e0b" stroke-width="3" stroke-linecap="round"/>` + eyes(43,"#9a3412"),
    alpaca: bg("#fde68a","#fbbf24") + `<ellipse cx="20" cy="18" rx="5" ry="9" fill="#fff7ed"/><ellipse cx="44" cy="18" rx="5" ry="9" fill="#fff7ed"/><circle cx="32" cy="34" r="18" fill="#fff7ed"/><circle cx="32" cy="22" r="10" fill="#ffedd5"/>` + eyes(36) + blush,
    spark: bg("#7c2d12","#f97316") + `<path d="M32 8l4 16 16-4-12 12 12 12-16-4-4 16-4-16-16 4 12-12L12 20l16 4z" fill="#ffedd5"/>` + eyes(32,"#9a3412"),
    swirl: bg("#064e3b","#10b981") + `<path d="M32 14a18 18 0 1 1-13 29A13 13 0 1 0 32 23a8 8 0 1 1-6 12" stroke="#d1fae5" stroke-width="5" fill="none" stroke-linecap="round"/>` + eyes(34,"#064e3b"),
    twins: bg("#312e81","#6366f1") + `<path d="M23 16l2.6 6.4L32 25l-6.4 2.6L23 34l-2.6-6.4L14 25l6.4-2.6z" fill="#fda4af"/><path d="M43 30l2.6 6.4L52 39l-6.4 2.6L43 48l-2.6-6.4L34 39l6.4-2.6z" fill="#93c5fd"/>` + eyes(46,"#e0e7ff"),
    comet: bg("#09090b","#3f3f46") + `<circle cx="42" cy="40" r="13" fill="#fafafa"/><path d="M34 32L12 14M38 28L20 10M30 38L10 28" stroke="#facc15" stroke-width="3.4" stroke-linecap="round"/>` + eyes(40),
    quill: bg("#881337","#fb7185") + `<path d="M46 10q4 22-14 34l-12 8 4-14Q32 18 46 10z" fill="#fff1f2"/><path d="M44 14Q34 32 24 46" stroke="#fda4af" stroke-width="2.4" fill="none"/>` + eyes(44,"#881337"),
    cat: bg("#fbcfe8","#f472b6") + `<path d="M18 26l-3-13 12 7M46 26l3-13-12 7" fill="#fff1f2"/><circle cx="32" cy="38" r="17" fill="#fff1f2"/>` + eyes(38) + `<path d="M14 40h8M42 40h8" stroke="#f9a8d4" stroke-width="2" stroke-linecap="round"/>` + blush,
    fox: bg("#ffedd5","#fb923c") + `<path d="M16 24l-2-14 13 8M48 24l2-14-13 8" fill="#ea580c"/><circle cx="32" cy="38" r="17" fill="#fff7ed"/><path d="M15 36q17 20 34 0-4 15-17 15T15 36z" fill="#fdba74"/>` + eyes(36),
    owl: bg("#78350f","#b45309") + `<ellipse cx="32" cy="36" rx="18" ry="20" fill="#fef3c7"/><circle cx="25" cy="32" r="7" fill="#fff"/><circle cx="39" cy="32" r="7" fill="#fff"/><circle cx="25" cy="32" r="3" fill="#26303d"/><circle cx="39" cy="32" r="3" fill="#26303d"/><path d="M28 42h8l-4 5z" fill="#f59e0b"/>`,
    robot: bg("#164e63","#22d3ee") + `<path d="M32 14V7" stroke="#e0f2fe" stroke-width="3" stroke-linecap="round"/><circle cx="32" cy="6" r="3" fill="#facc15"/><rect x="15" y="16" width="34" height="32" rx="9" fill="#f0f9ff"/><rect x="11" y="28" width="5" height="11" rx="2" fill="#bae6fd"/><rect x="48" y="28" width="5" height="11" rx="2" fill="#bae6fd"/>` + eyes(32),
    panda: bg("#d1fae5","#6ee7b7") + `<circle cx="19" cy="19" r="8" fill="#26303d"/><circle cx="45" cy="19" r="8" fill="#26303d"/><circle cx="32" cy="38" r="18" fill="#fff"/><ellipse cx="25" cy="36" rx="5" ry="6.4" fill="#26303d" transform="rotate(-18 25 36)"/><ellipse cx="39" cy="36" rx="5" ry="6.4" fill="#26303d" transform="rotate(18 39 36)"/><circle cx="25" cy="35" r="1.8" fill="#fff"/><circle cx="39" cy="35" r="1.8" fill="#fff"/><path d="M29 46q3 2.4 6 0" stroke="#26303d" stroke-width="2.2" fill="none" stroke-linecap="round"/>`,
    penguin: bg("#0c4a6e","#38bdf8") + `<ellipse cx="32" cy="36" rx="17" ry="21" fill="#1e293b"/><ellipse cx="32" cy="42" rx="11" ry="14" fill="#f8fafc"/>` + eyes(30,"#f8fafc") + `<path d="M28 36h8l-4 5z" fill="#f59e0b"/>`,
  };
  return `<svg viewBox="0 0 64 64" aria-hidden="true">${art[id] || art.robot}</svg>`;
}
const defaultAvatarId = (a) => {
  if (!a) return "robot";
  for (const k of Object.keys(PLATFORM_AVATAR)) if (a.platform.includes(k)) return PLATFORM_AVATAR[k];
  return "robot";
};
const accountAvatarId = (a) => (a && a.avatarId) || defaultAvatarId(a);
function avatarHtml(a, cls = "") {
  if (a && /^data:image\//.test(a.avatarCustom || "")) return `<span class="ai-avatar ${cls}"><img src="${esc(a.avatarCustom)}" alt=""></span>`;
  return `<span class="ai-avatar ${cls}">${avatarSvg(accountAvatarId(a))}</span>`;
}
function openAvatarPicker(accId) {
  const a = byId(accId); if (!a) return;
  const dlg = document.createElement("dialog");
  dlg.innerHTML = `<h2>换头像 · ${esc(displayName(a))}</h2>
    <p class="hint">内置头像是本项目原创绘制的拟人形象（按各 AI 性格设计）。也可以上传你自己的图片替换，只存本地。</p>
    <div class="avatar-grid">${AVATAR_LIBRARY.map(([id, name, hint]) =>
      `<button class="avatar-opt${accountAvatarId(a) === id && !a.avatarCustom ? " sel" : ""}" data-av="${id}" title="${name}（${hint}）">
       <span class="ai-avatar">${avatarSvg(id)}</span><span>${name}</span></button>`).join("")}</div>
    <div class="row"><label class="upload-btn">上传自定义头像<input type="file" accept="image/*" id="av-upload" hidden></label>
    ${a.avatarCustom ? '<button id="av-clear">移除自定义</button>' : ""}<button id="av-close">关闭</button></div>`;
  document.body.appendChild(dlg); dlg.showModal();
  const done = () => { saveState(); dlg.close(); refreshAll(); if ($("#pool-dialog").open) renderPool(); };
  dlg.querySelectorAll("[data-av]").forEach((b) => b.onclick = () => { a.avatarId = b.dataset.av; a.avatarCustom = ""; done(); });
  dlg.querySelector("#av-upload").onchange = (e) => {
    const f = e.target.files[0]; if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement("canvas"); c.width = c.height = 128;
        const side = Math.min(img.width, img.height);
        c.getContext("2d").drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 128, 128);
        a.avatarCustom = c.toDataURL("image/png"); done();
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(f);
  };
  const clear = dlg.querySelector("#av-clear");
  if (clear) clear.onclick = () => { a.avatarCustom = ""; done(); };
  dlg.querySelector("#av-close").onclick = () => { dlg.close(); dlg.remove(); };
}
window.openAvatarPicker = openAvatarPicker;
window.avatarHtml = avatarHtml;


// 创建账号失败时清理迁移器自动建立的接入路由等关联，避免留下孤立记录。
function discardNewAccount(accountId) {
  if (window.WorkbenchDomain?.removeAccountBindings) window.WorkbenchDomain.removeAccountBindings(state, accountId);
  else state.accounts = state.accounts.filter((item) => item.id !== accountId);
}

// 自动编号：平台-序号，序号递增，删除后不复用
function addAccount(s, data, save = true) {
  const platform = data.platform || "自定义";
  const seq = s.counters[platform] || 1;
  s.counters[platform] = seq + 1;
  const code = `${platform}-${String(seq).padStart(2, "0")}`;
  const acc = {
    id: "acc-" + Date.now() + "-" + seq + "-" + Math.random().toString(36).slice(2, 7), platform, seq, code,
    nickname: (data.nickname || "").trim() || code,
    role: (data.role || "").trim() || "成员",
    quotaPercent: data.quotaPercent === undefined || data.quotaPercent === "" ? null : clampPercent(data.quotaPercent),
    quota: "available", disabled: false,
    apiBase: data.apiBase || "", model: data.model || "",
    credentialConfigured: data.credentialConfigured === true, proxy: data.proxy || "", avatarId: data.avatarId || "", avatarCustom: "", mode: data.mode || (data.credentialConfigured?"key":"account"), loginStatus: data.mode==="key"?"Key已配置":data.mode==="local"?"本地就绪":"待登录", modelName: data.modelName || data.model || "", risk:"",
    usage: { calls: 0, prompt: 0, completion: 0, total: 0 }, lastTest: "", loginUrl: data.loginUrl || "", signin: data.signin || "", lastSignin: "",
  };
  normalizeQuota(acc);
  s.accounts.push(acc);
  if (window.WorkbenchDomain?.migrateState) window.WorkbenchDomain.migrateState(s);
  if (save) saveState();
  return acc;
}
const byId = (id) => state.accounts.find((a) => a.id === id);
const FOREIGN_PLATFORMS = ["Muse","GPT","Gemini","Grok","Claude","ChatGPT"];
const isForeign = (a) => a && FOREIGN_PLATFORMS.some((p) => a.platform.includes(p));
const proxyOk = (a) => !isForeign(a) || !!(a.proxy || (typeof state !== "undefined" && state.settings && (state.settings.followProxy && state.settings.proxyDetected)));
const loggedOut = (a) => !!a && (a.mode || "account") === "account" && ["已掉线","登录过期","待登录","未验证登录"].includes(a.loginStatus);
const apiVerified = (a) => !!a && typeof a.lastTest === "string" && a.lastTest.startsWith("✓ ");
const usable = (a) => !!a && !a.disabled && window.WorkbenchAPI.isConfigured(a) && apiVerified(a);
const statusText = (a) => {
  if (!a) return "账号不存在";
  if (a.disabled) return "已停用";
  if (a.mode === "web" && !window.WorkbenchAPI.isConfigured(a)) return "网页账号（仅打开官网；未接入网页派活）";
  if (!window.WorkbenchAPI.isConfigured(a)) return "未配置（填地址/模型/Key）";
  if (!apiVerified(a)) return a.lastTest?.startsWith("✗ ") ? "测试失败（请修正配置后重测）" : "待测试（验证通过后才能派活）";
  return `连通已验证 · 用量未获取 · 调用 ${a.usage?.calls || 0} 次`;
};
const displayName = (a) => a ? `${a.nickname}（${a.code}）` : "（账号已删除）";
const hasKey = (a) => window.WorkbenchAPI.isConfigured(a);

// ---------- 组织树（可改名 / 新增子组 / 设组长 / 加成员 / 解散） ----------
function walkOrg(node, fn, parent = null, depth = 0) {
  fn(node, parent, depth);
  for (const c of node.children || []) walkOrg(c, fn, node, depth + 1);
}
function findNode(id) {
  let hit = null;
  walkOrg(state.org, (n, p, d) => { if (n.id === id) hit = { node: n, parent: p, depth: d }; });
  return hit;
}
function pickAccount(title, allowNone) {
  const lines = state.accounts.map((a, i) =>
    `${i + 1}. ${displayName(a)} · ${a.role} · ${statusText(a)}`).join("\n");
  const v = prompt(`${title}\n输入序号${allowNone ? "，输 0 表示不设" : ""}：\n${lines}`, allowNone ? "0" : "1");
  if (v === null) return undefined;
  const i = parseInt(v, 10);
  if (allowNone && i === 0) return null;
  return state.accounts[i - 1] || undefined;
}
function memberHtml(a) {
  if (!a) return `<div class="member grey">（账号已删除）</div>`;
  const grey = !usable(a) ? " grey" : "";
  const qCls = a.disabled ? "bad" : a.quotaPercent == null ? "warn" : a.quotaPercent <= 0 || a.quotaPercent < quotaThreshold() ? "bad" : a.quotaPercent < 50 ? "warn" : "ok";
  return `<div class="member${grey}">${avatarHtml(a, "mini")}<span class="member-name">${esc(a.nickname)}</span>` +
    `<span class="member-meta">${esc(a.platform)} · ${esc(a.code)} · ${esc(a.role)}</span>` +
    `<span class="badge ${qCls}">${statusText(a)}</span>` +
    (loggedOut(a) ? `<span class="badge bad">已掉线</span>` : "") + (a.risk ? `<span class="badge warn">风控</span>` : "") +
    `<button class="mini-btn" data-dm="${a.id}" title="与 ${esc(a.nickname)} 私聊">私聊</button></div>`;
}
function renderTree(node, el, depth = 0) {
  const wrap = document.createElement("div"); wrap.className = "node";
  const leader = node.leaderId ? byId(node.leaderId) : null;
  const label = document.createElement("div"); label.className = "label";
  label.innerHTML = `<span class="group-name">${esc(node.name)}</span>` +
    (leader ? `<span class="badge leader${usable(leader) ? "" : " grey"}">${depth === 0 ? "头" : "组长"} ${esc(displayName(leader))}</span><button class="mini-btn" data-dm-leader="${leader.id}" title="与组长私聊">私聊</button>` : "") +
    `<span class="node-ops">
       <button data-op="rename" title="改名">改名</button>
       <button data-op="add" title="新增子组">＋子组</button>
       <button data-op="leader" title="设/取消组长">组长</button>
       <button data-op="member" title="添加成员">＋成员</button>
       ${depth > 0 ? `<button data-op="dissolve" title="解散本组，成员与子组回到上级">解散</button>` : ""}
     </span>`;
  wrap.appendChild(label);
  const body = document.createElement("div"); wrap.appendChild(body);
  label.querySelector(".group-name").onclick = () => {
    body.style.display = body.style.display === "none" ? "" : "none";
  };
  label.querySelectorAll("[data-op]").forEach((btn) => {
    btn.onclick = (e) => { e.stopPropagation(); orgOp(node, btn.dataset.op, depth); };
  });
  const dmLeader = label.querySelector("[data-dm-leader]");
  if (dmLeader) dmLeader.onclick = (e) => { e.stopPropagation(); openPrivateChat(dmLeader.dataset.dmLeader); };
  if (!(node.memberIds || []).length && !(node.children || []).length) {
    const empty = document.createElement("div");
    empty.className = "member hint"; empty.textContent = "空组：点「＋成员」加人，或「＋子组」继续分。";
    body.appendChild(empty);
  }
  for (const id of node.memberIds || []) {
    const d = document.createElement("div"); d.innerHTML = memberHtml(byId(id));
    const el = d.firstChild;
    const dmBtn = el.querySelector?.("[data-dm]");
    if (dmBtn) dmBtn.onclick = (e) => { e.stopPropagation(); openPrivateChat(id); };
    body.appendChild(el);
  }
  for (const c of node.children || []) renderTree(c, body, depth + 1);
  el.appendChild(wrap);
}
function orgOp(node, op, depth) {
  if (op === "rename") {
    const name = prompt("改名（头/组/子组都可以自定义）", node.name);
    if (name && name.trim()) node.name = name.trim();
  } else if (op === "add") {
    if (depth >= 4 && !confirm("层级已超过 4 层，汇报链会变长、更费额度。确定继续分？")) return;
    const name = prompt("新子组名字", "新小组");
    if (!name || !name.trim()) return;
    node.children.push({ id: "g-" + Date.now(), name: name.trim(), leaderId: null, memberIds: [], children: [] });
    if (!node.leaderId && depth > 0 && confirm(`「${node.name}」下面有子组了，要给它设组长吗？组长负责统计组内情况上报。`)) {
      const a = pickAccount(`选「${node.name}」的组长`, true);
      if (a) node.leaderId = a.id;
    }
  } else if (op === "leader") {
    const a = pickAccount(`设「${node.name}」的${depth === 0 ? "头" : "组长"}（以统计上报为主）`, true);
    if (a !== undefined) node.leaderId = a ? a.id : null;
  } else if (op === "member") {
    const a = pickAccount(`给「${node.name}」添加成员`, false);
    if (a && !node.memberIds.includes(a.id)) node.memberIds.push(a.id);
  } else if (op === "dissolve") {
    const hit = findNode(node.id);
    if (!hit || !hit.parent) return;
    if (!confirm(`解散「${node.name}」？成员与子组回到「${hit.parent.name}」，账号和记录不丢。`)) return;
    hit.parent.memberIds.push(...node.memberIds.filter((id) => !hit.parent.memberIds.includes(id)));
    hit.parent.children.push(...node.children);
    hit.parent.children = hit.parent.children.filter((c) => c.id !== node.id);
    if (current === node.id) current = "all";
  }
  saveState(); refreshAll();
}
function refreshTree() { $("#tree").innerHTML = ""; renderTree(state.org, $("#tree")); renderPoolSummary(); }

// ---------- 群聊频道（由组织树生成，改名自动同步） ----------
let current = "all";
const history = {}; const unread = {}; const ledger = [];
function channels() {
  const list = [{ id: "all", name: "总群", members: "监工 + 各组组长 + 你", color: "linear-gradient(135deg,#07c160,#2ee58a)" }];
  const colors = ["linear-gradient(135deg,#2f6bff,#12b5e5)","linear-gradient(135deg,#7c5cd6,#b06ee8)","linear-gradient(135deg,#e07b39,#f5b301)","linear-gradient(135deg,#d6578b,#f08bb4)","linear-gradient(135deg,#07a854,#2ee58a)","linear-gradient(135deg,#4a7a96,#7fb3cc)"];
  let i = 0;
  walkOrg(state.org, (node, parent, depth) => {
    if (depth === 0) return;
    const people = [...(node.leaderId ? [node.leaderId] : []), ...(node.memberIds || [])]
      .map((id) => byId(id)?.nickname).filter(Boolean);
    list.push({
      id: node.id, name: node.name, color: colors[i++ % colors.length],
      members: [...new Set(people)].join("、") || "暂无成员",
    });
  });
  for (const channel of (state.channels || []).filter((c) => c && c.source === "project" && c.projectId && c.groupId)) {
    const project = (state.projects || []).find((p) => p.id === channel.projectId);
    const group = (state.groups || []).find((g) => g.id === channel.groupId && g.projectId === channel.projectId);
    if (!project || !group) continue;
    list.push({ id: channel.id, name: project.name + " · " + group.name, projectId: project.id, groupId: group.id,
      color: "linear-gradient(135deg,#4a7a96,#7fb3cc)", members: "项目专属群聊 · " + group.name });
  }
  for (const channel of (state.channels || []).filter((c) => c && c.source === "project-overview" && c.projectId && !c.groupId)) {
    const project = (state.projects || []).find((p) => p.id === channel.projectId);
    if (!project) continue;
    list.push({ id: channel.id, name: project.name + " · 项目总群", projectId: project.id, projectWide: true,
      color: "linear-gradient(135deg,#356c82,#4f9aaf)", members: "项目整合频道 · 只读取正式提交成果" });
  }
  normalizePins(state);
  for (const accId of state.privateChats) {
    const a = byId(accId); if (!a) continue;
    list.push({ id: "dm:" + accId, name: "私聊 · " + a.nickname, dm: true, accountId: accId,
      color: avatarColor(a.nickname),
      members: `${a.platform} · ${a.code} · ${a.role} · ${statusText(a)}` });
  }
  normalizePins(state);
  const visible = list.filter((c) => c.id === "all" || !state.hiddenConvs.includes(c.id));
  for (const c of list) {
    history[c.id] ||= (c.dm ? (state.dmHistory[c.id] || []) : (state.channelHistory?.[c.id] || []));
    unread[c.id] ||= 0;
  }
  return pinFirst("convs", visible, (c) => c.id);
}
const AVATAR_COLORS = ["linear-gradient(135deg,#2f6bff,#12b5e5)","linear-gradient(135deg,#7c5cd6,#b06ee8)","linear-gradient(135deg,#e07b39,#f5b301)","linear-gradient(135deg,#d6578b,#f08bb4)","linear-gradient(135deg,#07a854,#2ee58a)","linear-gradient(135deg,#4a7a96,#7fb3cc)"];
function avatarColor(name) {
  let h = 0; for (const ch of String(name)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
const fmtTime = (ts) => new Date(ts).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
const chanName = (id) => channels().find((c) => c.id === id)?.name || id;

function renderChannels() {
  const list = channels();
  if (!list.some((c) => c.id === current)) current = "all";
  const box = $("#conv-list"); box.innerHTML = "";
  for (const c of list) {
    const last = history[c.id][history[c.id].length - 1];
    const d = document.createElement("div");
    d.className = "conv" + (c.id === current ? " active" : "") + (isPinned("convs", c.id) ? " pinned" : "");
    const dmAcc = c.dm ? byId(c.accountId) : null;
    d.innerHTML =
      (dmAcc ? `<div class="conv-avatar avatar-wrap">${avatarHtml(dmAcc)}` : `<div class="conv-avatar" style="background:${c.color}">${esc(c.name[0] || "群")}`) +
      (unread[c.id] ? `<span class="unread">${unread[c.id] > 99 ? "99+" : unread[c.id]}</span>` : "") + `</div>` +
      `<div class="conv-main"><div class="conv-top"><span class="conv-name">${esc(c.name)}</span>` +
      `<span class="conv-time">${last ? fmtTime(last.ts) : ""}</span></div>` +
      `<div class="conv-preview">${last ? esc((last.sys ? "" : last.who + "：") + last.text) : (c.dm ? "点开和这个 AI 单独聊" : "暂无消息，发布任务后这里会热闹起来")}</div></div>`;
    d.oncontextmenu = (e) => {
      e.preventDefault();
      showContextMenu(e.clientX, e.clientY, [
        { label: isPinned("convs", c.id) ? "取消置顶" : "置顶聊天", fn: () => { togglePin("convs", c.id); renderChannels(); } },
        unread[c.id]
          ? { label: "标为已读", fn: () => { unread[c.id] = 0; renderChannels(); updateRailDot(); } }
          : { label: "标为未读", fn: () => { unread[c.id] = 1; renderChannels(); updateRailDot(); } },
        ...(c.dm ? [{ label: "换头像", fn: () => openAvatarPicker(c.accountId) }] : []),
        { label: "删除聊天", danger: true, fn: () => {
            if (c.dm) {
              state.privateChats = state.privateChats.filter((id) => id !== c.accountId);
            } else if (c.id !== "all") {
              normalizePins(state);
              if (!state.hiddenConvs.includes(c.id)) state.hiddenConvs.push(c.id);
            }
            state.pinned.convs = state.pinned.convs.filter((id) => id !== c.id);
            if (current === c.id) current = "all";
            saveState(); renderChannels(); renderMessages(); updateRailDot();
          } },
      ]);
    };
    d.onclick = () => { current = c.id; unread[c.id] = 0; renderChannels(); renderMessages(); updateRailDot(); };
    box.appendChild(d);
  }
  const cur = list.find((c) => c.id === current);
  $("#chat-title").textContent = cur.name;
  $("#chat-members").textContent = cur.members;
  const dmBtn = $("#btn-dm-task"); if (dmBtn) dmBtn.hidden = !cur.dm;
  const inp = $("#task-input");
  if (inp) inp.placeholder = cur.dm ? `和 ${byId(cur.accountId)?.nickname || "AI"} 私聊，Enter 发送` : "给监工发任务，例如：做一个校园防钓鱼宣传方案";
}
window.openProjectChannel = (channelId) => {
  const channel = channels().find((item) => item.id === channelId && item.projectId);
  if (!channel) return false;
  current = channelId; unread[channelId] = 0;
  renderChannels(); renderMessages(); updateRailDot();
  return true;
};
function updateRailDot() {
  $("#rail-unread").hidden = Object.values(unread).reduce((a, b) => a + b, 0) === 0;
}
function renderMessages() {
  const box = $("#messages"); box.innerHTML = "";
  const msgs = history[current] || [];
  if (!msgs.length) {
    box.innerHTML = `<div class="empty-state">这个频道还没有消息。<br>在总群发布任务，监工派活后各组会在这里讨论。</div>`;
    return;
  }
  let lastMinute = "";
  for (const m of msgs) {
    const minute = fmtTime(m.ts);
    if (minute !== lastMinute) {
      lastMinute = minute;
      const sep = document.createElement("div");
      sep.className = "time-sep"; sep.textContent = minute;
      box.appendChild(sep);
    }
    if (m.sys) {
      const d = document.createElement("div");
      d.className = "sys"; d.textContent = m.text;
      box.appendChild(d); continue;
    }
    const name = m.me ? "你" : m.who;
    const row = document.createElement("div");
    row.className = "msg-row" + (m.me ? " me" : "");
    if (m.id) row.dataset.mid = m.id;
    const senderAcc = m.me ? null : state.accounts.find((a) => displayName(a) === name || a.nickname === name);
    row.innerHTML =
      (senderAcc ? `<div class="msg-avatar avatar-wrap">${avatarHtml(senderAcc)}</div>`
        : `<div class="msg-avatar" style="background:${m.me ? "linear-gradient(135deg,#07c160,#2ee58a)" : avatarColor(name)}">${esc(name[0] || "AI")}</div>`) +
      `<div class="msg-body"><div class="msg-who">${esc(name)}<button class="quote-btn" title="引用回复">引用</button></div>` +
      `<div class="bubble">${m.quote ? `<div class="quote-block">${esc(m.quote.who)}：${esc(m.quote.text)}</div>` : ""}${esc(m.text)}</div></div>`;
    row.querySelector(".quote-btn").onclick = () => setPendingQuote({ who: name, text: m.text.slice(0, 120) });
    box.appendChild(row);
  }
  box.scrollTop = box.scrollHeight;
}
function syncPanels() {
  $("#drawer-report").textContent = $("#report").textContent;
  $("#drawer-task").textContent = $("#task-card").textContent;
  $("#drawer-ledger").textContent = $("#ledger").textContent;
}
let pendingQuote = null;
function setPendingQuote(q) {
  pendingQuote = q;
  const bar = $("#quote-bar");
  if (bar) {
    bar.hidden = !q;
    if (q) bar.innerHTML = `<span>引用 ${esc(q.who)}：${esc(q.text)}</span><button type="button" id="quote-cancel">✕</button>`;
    const cancel = $("#quote-cancel");
    if (cancel) cancel.onclick = () => setPendingQuote(null);
  }
  $("#task-input")?.focus();
}
function say(channel, who, text, opts = {}) {
  if (!history[channel]) channel = "all";
  normalizePins(state);
  if (state.hiddenConvs.includes(channel)) { state.hiddenConvs = state.hiddenConvs.filter((id) => id !== channel); saveState(); }
  const msg = { id: "m" + Date.now() + Math.random().toString(36).slice(2, 6), who, text, ts: Date.now(), ...opts };
  if (opts.me && pendingQuote && !msg.quote) { msg.quote = pendingQuote; setPendingQuote(null); }
  history[channel].push(msg);
  if (channel !== current && !opts.me) unread[channel] = (unread[channel] || 0) + 1;
  if (channel.startsWith("dm:")) {
    // 私聊不进群聊留痕，只存私聊自己的记录
    normalizePins(state);
    state.dmHistory[channel] = history[channel].slice(-100);
    saveState();
  } else {
    state.channelHistory ||= {};
    state.channelHistory[channel] = history[channel].slice(-100);
    saveState();
    ledger.push(`[${new Date().toLocaleTimeString()}] ${chanName(channel)} · ${who}：${text}`);
    $("#ledger").textContent = ledger.slice(-40).join("\n");
  }
  renderChannels(); updateRailDot(); syncPanels();
  if (channel === current) renderMessages();
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// 成员发言：只走真实 API。失败报真实错误并返回 null，绝不假回复。
async function speak(acc, channel, promptText, options = {}) {
  if (!acc) return null;
  let requestAccount = acc;
  let modelLabel = acc.model || "默认模型";
  let modelSystemNote = "";
  if (options.modelVersionId === "__ambiguous_project_member__") {
    say(channel, "", displayName(acc) + " 在这个小组有多个职位身份，当前任务无法确定应使用哪个职位的模型；本次已停止，未调用默认模型。", { sys: true });
    return null;
  }
  if (options.modelVersionId) {
    const model = (state.modelVersions || []).find((m) => m.id === options.modelVersionId);
    const linked = (acc.modelVersionIds || []).includes(options.modelVersionId);
    const route = (state.accessRoutes || []).find((r) => r.accountId === acc.id &&
      r.id === (options.accessRouteId || acc.primaryAccessRouteId) &&
      (acc.accessRouteIds || []).includes(r.id) && (r.modelVersionIds || []).includes(options.modelVersionId));
    if (!model || !linked || !route) {
      say(channel, "", displayName(acc) + " 未能确认所选模型与账号接入入口的关联，本次不调用默认模型代替。", { sys: true });
      return null;
    }
    requestAccount = { ...acc, apiBase: route.endpoint || acc.apiBase, model: model.modelId };
    modelLabel = [model.vendor || "未知厂商", model.modelId, model.version || "unknown"].join(" / ");
    modelSystemNote = "本次必须使用已配置的具体模型：" + modelLabel + "。不得擅自切换其他型号。";
  }
  if (!window.WorkbenchAPI.isConfigured(requestAccount)) {
    say(channel, "", displayName(acc) + " 还没配置好（缺 API 地址/模型/Key，本地 Ollama 缺地址/模型），跳过。去「用量 → 账号管理」补齐。", { sys: true });
    return null;
  }
  say(channel, "", displayName(acc) + " 正在调用 " + modelLabel + "…", { sys: true });
  try {
    const r = await window.WorkbenchAPI.callChat(requestAccount, [
      { role: "system", content: "你是多AI智能工作台里的一名成员，昵称" + acc.nickname + "，角色" + (options.roleName || acc.role) + "。用中文发言，内容要能直接交付，不要客套。" + (modelSystemNote ? "\n" + modelSystemNote : "") },
      { role: "user", content: promptText },
    ]);
    acc.usage ||= { calls: 0, prompt: 0, completion: 0, total: 0 };
    acc.usage.calls++;
    if (r.usage) { acc.usage.prompt += r.usage.prompt; acc.usage.completion += r.usage.completion; acc.usage.total += r.usage.total; }
    acc.lastTest = "✓ " + new Date().toLocaleString();
    saveState();
    say(channel, displayName(acc), r.text.trim());
    return r.text.trim();
  } catch (e) {
    acc.lastTest = "✗ " + e.message;
    saveState();
    say(channel, "", displayName(acc) + " 调用失败：" + e.message, { sys: true });
    return null;
  }
}
function memberModelVersionId(accountId, groupId) {
  const binding = window.WorkbenchDomain?.resolveProjectMemberBinding
    ? window.WorkbenchDomain.resolveProjectMemberBinding(state, accountId, groupId)
    : null;
  if (binding?.status === "ambiguous") return "__ambiguous_project_member__";
  if (binding?.status === "unique") return binding.modelVersionId || null;
  return null;
}
// 派活选人：跳过停用/掉线/没额度/无代理并说明换号；掉线只在用到时提示，不常驻打扰
function skipReason(a) {
  if (a.disabled) return "已停用";
  if (!window.WorkbenchAPI.isConfigured(a)) return "未配置";
  if (!apiVerified(a)) return a.lastTest?.startsWith("✗ ") ? "测试失败" : "未验证";
  return "不可用";
}
function promptRelogin(a) { /* 账号模式未接入，无掉线概念 */ }
function pickWorker(candidateIds, channel, jobLabel) {
  const skipped = [];
  for (const id of candidateIds) {
    const a = byId(id);
    if (usable(a)) {
      for (const sk of skipped)
        say(channel, "监工", `${displayName(sk)}${skipReason(sk)}，跳过，${jobLabel}换 ${displayName(a)} 顶上。`);
      return a;
    }
    if (a) skipped.push(a);
  }
  for (const sk of skipped)
    say(channel, "监工", `${displayName(sk)}${skipReason(sk)}，跳过；${jobLabel}暂时没人能顶，先挂起。`);
  return null;
}

// ---------- AI 私聊 ----------
const isDM = (id = current) => String(id).startsWith("dm:");
function openPrivateChat(accId) {
  const a = byId(accId); if (!a) return;
  normalizePins(state);
  if (!state.privateChats.includes(accId)) { state.privateChats.push(accId); saveState(); }
  current = "dm:" + accId; unread[current] = 0;
  const chatBtn = document.querySelector('.rail-btn[data-view="chat"]');
  if (chatBtn && !chatBtn.classList.contains("active")) chatBtn.click();
  renderChannels(); renderMessages(); updateRailDot();
  if (!(history[current] || []).length)
    say(current, "", `这是你和 ${displayName(a)} 的私聊，不进群聊留痕。聊出想法可点右上「转任务派活」。`, { sys: true });
}
async function sendPrivate(text) {
  const accId = current.slice(3);
  const a = byId(accId);
  say(current, "你", text, { me: true });
  if (!a) { say(current, "", "这个账号已被删除，私聊无法继续。", { sys: true }); return; }
  if (!usable(a)) {
    say(current, "", `${displayName(a)}${skipReason(a)}，回不了。去「用量 → 账号管理」补齐配置或启用。`, { sys: true });
    return;
  }
  const hist = (history[current] || []).slice(-12).map((m) => ({
    role: m.me ? "user" : "assistant", content: m.text }));
  say(current, "", `${displayName(a)} 正在调用 ${a.platform}（${a.model}）…`, { sys: true });
  try {
    const r = await window.WorkbenchAPI.callChat(a, [
      { role: "system", content: `你是${a.nickname}，角色${a.role}。用中文简短自然地回复。` }, ...hist]);
    a.usage ||= { calls: 0, prompt: 0, completion: 0, total: 0 };
    a.usage.calls++;
    if (r.usage) { a.usage.prompt += r.usage.prompt; a.usage.completion += r.usage.completion; a.usage.total += r.usage.total; }
    saveState();
    say(current, displayName(a), r.text.trim());
  } catch (e) { say(current, "", `调用失败：${e.message}`, { sys: true }); }
}
window.openPrivateChat = openPrivateChat;
window.WorkbenchDM = { isDM, sendPrivate };

let running = false;
const taskQueue = [];
async function runProjectChannelTask(task, channel) {
  running = true;
  const channelId = channel.id;
  const workspace = window.WorkbenchDomain.getProjectWorkspace(state, channel.projectId);
  const group = workspace.groups.find((g) => g.id === channel.groupId);
  const groupContext = (history[channelId] || []).filter((m) => !m.sys).slice(-24)
    .map((m) => m.who + "：" + m.text).join("\n").slice(0, 5000);
  const groupKnowledge = window.WorkbenchDomain.getProjectKnowledge(state, channel.projectId, channel.groupId);
  const knowledgeContext = groupKnowledge.map(item =>
    "【" + item.kind + " · " + item.confidence + " · " + item.verification + "】" + item.title + "\n" + item.content
  ).join("\n\n").slice(0, 6000);
  const allMembers = workspace.members.filter((m) => m.groupId === channel.groupId && m.status !== "disabled");
  const available = allMembers.map((member) => ({
    member, account: byId(member.accountId),
    role: workspace.roles.find((r) => r.id === member.roleId)
  })).filter((entry) => entry.account && usable(entry.account));
  const unavailable = allMembers.filter((m) => !byId(m.accountId) || !usable(byId(m.accountId)));
  say(channelId, "你", task, { me: true });
  if (!available.length) {
    const report = "项目任务未执行：当前小组没有通过真实连通验证的可用成员。请检查成员账号、API 配置和测试状态。";
    window.WorkbenchDomain.recordProjectTaskRun(state, {
      projectId: channel.projectId, groupId: channel.groupId, channelId,
      task, status: "failed", report, memberIds: allMembers.map(m => m.id)
    });
    saveState();
    say(channelId, "监工", report, { sys: true });
    $("#task-card").textContent = "任务：" + task + "\n状态：未执行（项目组无可用成员）";
    running = false;
    const next = taskQueue.shift();
    if (next) setTimeout(() => runTask(next.task).then(next.resolve), 300);
    return report;
  }
  try {
    const coordinator = available.find((x) => /(组长|负责人|项目经理|leader)/i.test(x.role?.name || "")) || available[0];
    const workers = available.filter((x) => x.member.id !== coordinator.member.id);
    const results = [], hung = unavailable.map((m) => "成员 " + m.id + " 账号不可用");
    $("#task-card").textContent = "项目任务：" + task + "\n状态：执行中…\n项目：" + workspace.project.name + " / " + (group?.name || "小组");
    say(channelId, "监工", "收到。任务限定在「" + workspace.project.name + " · " + (group?.name || "小组") + "」，按成员职位分别执行，不读取其他项目或小组的聊天记录。");
    for (const entry of workers) {
      const roleName = entry.role?.name || "成员";
      const answer = await speak(entry.account, channelId,
        "任务：「" + task + "」。你在项目「" + workspace.project.name + "」的小组「" + (group?.name || "小组") + "」担任「" + roleName + "」。这是你的独立职位身份。请直接提交负责部分的可交付成果，不要只写计划。若同一账号有其他职位，不要代替其他职位作答。" +
          (groupContext ? "\n本组近期群聊上下文（仅当前小组）：\n" + groupContext : "") +
          (knowledgeContext ? "\n本组可访问资料（项目共享资料 + 本组内部资料；不含其他小组资料）：\n" + knowledgeContext : ""),
        { modelVersionId: entry.member.modelVersionId || null, accessRouteId: entry.member.accessRouteId || null, roleName });
      if (answer) results.push("【" + roleName + " · " + entry.account.nickname + "】\n" + answer);
      else hung.push(roleName + "（调用失败）");
    }
    let summary = null;
    if (workers.length && results.length) {
      const roleName = coordinator.role?.name || "项目负责人";
      summary = await speak(coordinator.account, channelId,
        "任务：「" + task + "」。你在项目「" + workspace.project.name + "」的小组「" + (group?.name || "小组") + "」担任「" + roleName + "」，请只根据本组本次任务的成员成果和本组可访问资料进行整合，不要引用其他项目或小组的内部聊天。\n" +
          (knowledgeContext ? "本组可访问资料：\n" + knowledgeContext + "\n" : "") +
          results.join("\n\n").slice(0, 8000),
        { modelVersionId: coordinator.member.modelVersionId || null, accessRouteId: coordinator.member.accessRouteId || null, roleName });
    } else if (!workers.length) {
      const roleName = coordinator.role?.name || "成员";
      summary = await speak(coordinator.account, channelId,
        "任务：「" + task + "」。你在项目「" + workspace.project.name + "」的小组「" + (group?.name || "小组") + "」担任「" + roleName + "」。请独立完成并输出可交付成果。" +
          (knowledgeContext ? "\n本组可访问资料（不含其他小组资料）：\n" + knowledgeContext : ""),
        { modelVersionId: coordinator.member.modelVersionId || null, accessRouteId: coordinator.member.accessRouteId || null, roleName });
    }
    if (workers.length && !results.length) hung.push("没有收到成员成果");
    const completed = !!summary && hung.length === 0;
    const partial = !!summary || results.length > 0;
    const status = completed ? "待组长提交" : partial ? "部分完成，待检查" : "未完成";
    const report = "项目「" + workspace.project.name + "」/小组「" + (group?.name || "小组") + "」任务「" + task + "」" + status + "。\n" +
      (summary ? "本组负责人整合：\n" + summary + "\n" : "负责人整合未成功，草稿仍需由组长检查并补齐整合后再提交。\n") +
      (results.length ? "成员成果：\n" + results.join("\n\n") + "\n" : "没有成员成果。\n") +
      (hung.length ? "未完成：" + hung.join("、") + "\n" : "") +
      "本次任务只使用当前项目小组成员的真实 API 回复。";
    $("#report").textContent = report; $("#drawer").hidden = false; syncPanels();
    $("#task-card").textContent = "项目任务：" + task + "\n状态：" + status;
    let artifactId = null;
    if (partial) {
      state.sharedArtifacts ||= [];
      const artifact = {
        id: "artifact-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
        projectId: channel.projectId, groupId: channel.groupId, task,
        name: String(task).replace(/[\\/:*?"<>|]/g, " ").trim().slice(0, 48) + "-小组成果.md",
        content: report, status: "draft", createdAt: new Date().toISOString(),
        createdByMemberId: coordinator.member.id
      };
      state.sharedArtifacts.unshift(artifact);
      state.sharedArtifacts = state.sharedArtifacts.slice(0, 200);
      artifactId = artifact.id;
      say(channelId, "监工", "本组成果已保存为待提交草稿。只有本组组长/负责人正式提交后，才会进入项目共享成果区供整合使用。");
    }
    window.WorkbenchDomain.recordProjectTaskRun(state, {
      projectId: channel.projectId, groupId: channel.groupId, channelId,
      task, status: completed ? "completed" : partial ? "partial" : "failed",
      report, memberIds: available.map(x => x.member.id),
      sourceArtifactIds: artifactId ? [artifactId] : []
    });
    saveState();
    refreshAll();
    return report;
  } finally {
    running = false;
    const next = taskQueue.shift();
    if (next) setTimeout(() => runTask(next.task).then(next.resolve), 300);
  }
}
async function runProjectIntegrationTask(task, channel) {
  running = true;
  const workspace = window.WorkbenchDomain.getProjectWorkspace(state, channel.projectId);
  const submitted = workspace.artifacts || [];
  const projectKnowledge = window.WorkbenchDomain.getProjectKnowledge(state, channel.projectId, null);
  const projectKnowledgeContext = projectKnowledge.map(item =>
    "【" + item.kind + " · " + item.confidence + " · " + item.verification + "】" + item.title + "\n" + item.content
  ).join("\n\n").slice(0, 6000);
  say(channel.id, "你", task, { me: true });
  if (!submitted.length) {
    const report = "项目整合暂未执行：还没有任何小组正式提交成果。草稿和小组内部聊天不会被整合频道读取。";
    window.WorkbenchDomain.recordProjectTaskRun(state, {
      projectId: channel.projectId, channelId: channel.id,
      task, status: "waiting", report
    });
    saveState();
    say(channel.id, "监工", report, { sys: true });
    $("#task-card").textContent = "项目整合：" + task + "\n状态：等待小组正式提交";
    running = false;
    const next = taskQueue.shift();
    if (next) setTimeout(() => runTask(next.task).then(next.resolve), 300);
    return report;
  }
  try {
    const candidates = workspace.members.filter((m) => m.status !== "disabled").map((member) => ({
      member, account: byId(member.accountId),
      role: workspace.roles.find((r) => r.id === member.roleId)
    })).filter((entry) => entry.account && usable(entry.account));
    const integrator = candidates.find((entry) => /(整合|项目经理|总负责人|负责人|leader|组长)/i.test(entry.role?.name || "")) || candidates[0];
    if (!integrator) {
      const report = "项目整合未执行：项目内没有通过真实连通验证的可用整合成员。";
      window.WorkbenchDomain.recordProjectTaskRun(state, {
        projectId: channel.projectId, channelId: channel.id,
        task, status: "failed", report,
        sourceArtifactIds: submitted.map(a => a.id)
      });
      saveState();
      say(channel.id, "监工", report, { sys: true });
      $("#task-card").textContent = "项目整合：" + task + "\n状态：没有可用整合成员";
      return report;
    }
    const source = submitted.map((artifact, index) =>
      "【正式成果 " + (index + 1) + "】" + (artifact.name || artifact.task || "小组成果") + "\n" +
      String(artifact.content || "").slice(0, 3500)
    ).join("\n\n").slice(0, 14000);
    const roleName = integrator.role?.name || "项目整合成员";
    $("#task-card").textContent = "项目整合：" + task + "\n状态：整合中…\n项目：" + workspace.project.name;
    say(channel.id, "监工", "本次整合只读取当前项目已正式提交的 " + submitted.length + " 份成果，不读取草稿、未提交内容或其他项目资料。");
    const answer = await speak(integrator.account, channel.id,
      "你在项目「" + workspace.project.name + "」担任「" + roleName + "」。用户要求：" + task +
      "。请只基于下面这些已正式提交的小组成果和项目共享资料进行综合分析，指出一致结论、分歧、缺口和下一步；不得虚构未提交资料，也不得读取任何小组内部资料。\n\n" +
      (projectKnowledgeContext ? "【项目正式共享资料】\n" + projectKnowledgeContext + "\n\n" : "") + source,
      { modelVersionId: integrator.member.modelVersionId || null,
        accessRouteId: integrator.member.accessRouteId || null, roleName });
    const status = answer ? "已完成" : "未完成（调用失败）";
    const report = answer
      ? "项目「" + workspace.project.name + "」整合报告：\n" + answer + "\n\n引用正式提交成果：" + submitted.map((a) => a.name || a.task || a.id).join("、")
      : "项目整合未完成：整合成员没有返回有效结果。";
    window.WorkbenchDomain.recordProjectTaskRun(state, {
      projectId: channel.projectId, channelId: channel.id,
      task, status: answer ? "integration" : "failed", report,
      memberIds: [integrator.member.id],
      sourceArtifactIds: submitted.map(a => a.id)
    });
    if (answer) {
      state.projectReports ||= [];
      state.projectReports.unshift({ id: "project-report-" + Date.now(), projectId: channel.projectId,
        task, content: report, sourceArtifactIds: submitted.map((a) => a.id),
        createdAt: new Date().toISOString(), createdByMemberId: integrator.member.id });
      state.projectReports = state.projectReports.slice(0, 100);
      saveState();
    }
    $("#report").textContent = report; $("#drawer").hidden = false; syncPanels();
    $("#task-card").textContent = "项目整合：" + task + "\n状态：" + status;
    refreshAll();
    return report;
  } finally {
    running = false;
    const next = taskQueue.shift();
    if (next) setTimeout(() => runTask(next.task).then(next.resolve), 300);
  }
}
async function runTask(task) {
  if (running) { say("all", "", `上一个任务还在跑，「${task}」已排队，监工汇报完自动接着干。`, { sys: true });
    return new Promise((resolve) => taskQueue.push({ task, resolve })); }
  const activeProjectChannel = channels().find((item) => item.id === current && item.projectId && (item.groupId || item.projectWide));
  if (activeProjectChannel) return activeProjectChannel.groupId
    ? runProjectChannelTask(task, activeProjectChannel)
    : runProjectIntegrationTask(task, activeProjectChannel);
  const ready = state.accounts.filter(usable);
  say("all", "你", task, { me: true });
  if (!ready.length) {
    say("all", "", "还没有能进群干活的账号（群聊真调用走 API Key / 本地 Ollama；网页账号是登录签到用的，绑 Key 后也能进群）。点「添加AI账号」填 Key 测试连通后再发任务。", { sys: true });
    $("#task-card").textContent = `任务：${task}\n状态：无可用账号，未执行`;
    return null;
  }
  running = true;
  try {
    const orgHead = byId(state.org.leaderId);
    const head = usable(orgHead) ? orgHead : ready[0];
    const headName = displayName(head);
    $("#task-card").textContent = `任务：${task}\n状态：执行中…\n开始：${new Date().toLocaleString()}`;
    const groups = (state.org.children || []).filter((g) => g && g.id);
    const groupIds = (g) => { const ids = [g.leaderId, ...(g.memberIds || [])];
      walkOrg(g, (n, p, d) => { if (d > 0) ids.push(n.leaderId, ...(n.memberIds || [])); });
      return [...new Set(ids.filter(Boolean))]; };
    // 只要组织里已经配置了岗位，就逐组验收；不能把没配置/停用的组静默跳过。
    const workGroups = groups.filter((g) => !/评审/.test(g.name) && groupIds(g).length > 0);
    const reviewGroups = groups.filter((g) => /评审/.test(g.name));
    const hasAssignedGroups = workGroups.length > 0 || reviewGroups.length > 0;
    const results = [], hung = [];
    if (hasAssignedGroups) {
      if (!workGroups.length) hung.push("没有配置执行组");
      say("all", headName, `收到。按组织分工：${workGroups.map((g) => g.name).join("、")}${reviewGroups.length ? "，评审组复核" : ""}，最后我汇总。`);
      const authors = new Set();
      for (const g of workGroups) {
        const worker = pickWorker(groupIds(g).filter((id) => id !== head.id).concat(groupIds(g)), g.id, `${g.name}的活`);
        if (!worker) { hung.push(g.name); continue; }
        authors.add(worker.id);
        const text = await speak(worker, g.id,
          `任务：「${task}」。你在「${g.name}」，角色${worker.role}。直接给出你负责部分的成果（方案/文案/代码/结论），不要只说计划。`,
          { modelVersionId: memberModelVersionId(worker.id, g.id) });
        if (text) results.push(`【${g.name} · ${worker.nickname}】\n${text}`);
        else hung.push(g.name);
      }
      for (const g of reviewGroups) {
        if (!results.length) { hung.push(g.name + "（没有可评审的成果）"); continue; }
        const cand = groupIds(g).filter((id) => !authors.has(id));
        const reviewer = pickWorker(cand.length ? cand : groupIds(g), g.id, "评审活");
        if (!reviewer || authors.has(reviewer.id)) { hung.push(g.name + "（无可用评审人）"); continue; }
        const text = await speak(reviewer, g.id,
          `任务：「${task}」。各组成果如下，挑毛病、提具体修改意见：\n${results.join("\n\n").slice(0, 6000)}`,
          { modelVersionId: memberModelVersionId(reviewer.id, g.id) });
        if (text) results.push(`【评审 · ${reviewer.nickname}】\n${text}`);
        else hung.push(g.name + "（评审调用失败）");
      }
    } else {
      // 没编组：所有可用账号依次真回复，监工汇总
      const workers = ready.filter((a) => a.id !== head.id);
      say("all", headName, workers.length
        ? `收到。${workers.map((a) => a.nickname).join("、")} 依次发言，我最后汇总。`
        : "收到，我一个人干。");
      for (const w of workers) {
        const text = await speak(w, "all",
          `任务：「${task}」。你的角色是${w.role}，直接给出你的成果或看法，简洁能落地。`,
          { modelVersionId: memberModelVersionId(w.id, state.org.id) });
        if (text) results.push(`【${w.nickname}（${w.role}）】\n${text}`);
        else hung.push(w.nickname);
      }
    }
    let summary = null;
    if (results.length) {
      summary = await speak(head, "all",
        `任务：「${task}」。成员成果如下，汇总成最终交付：结论先行，合并重复，指出分歧和下一步。\n${results.join("\n\n").slice(0, 8000)}`,
        { modelVersionId: memberModelVersionId(head.id, state.org.id) });
    } else if (ready.length === 1) {
      summary = await speak(head, "all", `任务：「${task}」。直接给出完整成果。`,
        { modelVersionId: memberModelVersionId(head.id, state.org.id) });
    }
    const completed = !!summary && hung.length === 0;
    const partial = !!summary || results.length > 0;
    const status = completed ? "已完成" : partial ? "部分完成" : "未完成";
    const report = `任务「${task}」${status}。\n` +
      (summary ? `监工真实汇总：\n${summary}\n` : "监工汇总失败，任务不能标记完成。\n") +
      (hung.length ? `未完成：${hung.join("、")}（见各频道真实错误信息）\n` : "") +
      (!results.length ? "没有收到任何成员的有效回复。\n" : "") +
      `成员原文仅包含本次真实 API 回复；任务记录已保存。`;
    $("#report").textContent = report; $("#drawer").hidden = false; syncPanels();
    $("#task-card").textContent = `任务：${task}\n状态：${status}`;
    // 把真实 API 产出的任务报告保存到本地文件档案；没有任何有效回复时不造空成果。
    if ((summary || results.length) && Array.isArray(state.files)) {
      const safeName = String(task).replace(/[\\/:*?"<>|]/g, " ").trim().slice(0, 48) || "任务";
      state.files.unshift({ id: "f-task-" + Date.now(), name: safeName + "-任务报告.md",
        ver: 1, from: "监工汇总", content: report, ts: Date.now() });
      state.files = state.files.slice(0, 100);
      saveState();
    }
    refreshAll();
    return report;
  } finally {
    running = false;
    const next = taskQueue.shift();
    if (next) setTimeout(() => runTask(next.task).then(next.resolve), 300);
  }
}

$("#composer").onsubmit = (e) => {
  e.preventDefault();
  const v = $("#task-input").value.trim();
  if (v) { $("#task-input").value = ""; if (isDM()) sendPrivate(v); else runTask(v); }
};
$("#btn-demo").onclick = () => { renderPool(); $("#pool-dialog").showModal(); };

// ---------- 号池管理 ----------
function renderPoolSummary() {
  const box = $("#pool-summary"); if (!box) return;
  box.innerHTML = state.accounts.map((a) =>
    `<div class="pool-sum-row${usable(a) ? "" : " grey"}" data-id="${a.id}">
       <div class="msg-avatar avatar-wrap">${avatarHtml(a)}</div>
       <div><b>${esc(a.nickname)}</b><span class="badge">${esc(a.code)}</span>
       <span class="badge">${esc(a.role)}</span><span class="badge ${a.disabled ? "bad" : a.quotaPercent == null ? "warn" : a.quotaPercent <= 0 ? "bad" : a.quotaPercent < quotaThreshold() ? "bad" : a.quotaPercent < 50 ? "warn" : "ok"}">${statusText(a)}</span>
       ${hasKey(a) ? `<span class="badge ${apiVerified(a) ? "ok" : "warn"}">${apiVerified(a) ? "连接已验证" : "连接待验证"}</span>` : ""}</div>
     </div>`).join("") || `<p class="hint">号池为空。添加一个真实 API Key 账号，或配置本机 Ollama；免费额度以服务商当前政策为准。</p>`;
  box.querySelectorAll(".pool-sum-row").forEach((row) => {
    row.onclick = () => { renderPool(); $("#pool-dialog").showModal(); };
  });
}
function renderPool() {
  const kw = ($("#pool-search").value || "").trim().toLowerCase();
  const list = state.accounts.filter((a) =>
    !kw || [a.nickname, a.code, a.platform, a.role].join(" ").toLowerCase().includes(kw));
  const groups = {};
  for (const a of list) (groups[a.platform] ||= []).push(a);
  $("#pool-list").innerHTML = Object.entries(groups).map(([platform, accs]) =>
    `<div class="pool-group"><h4>${esc(platform)}（${accs.length} 个号）</h4>` +
    accs.map((a) => {
      const qCls = a.disabled ? "bad" : a.quotaPercent == null ? "warn" : a.quotaPercent <= 0 || a.quotaPercent < quotaThreshold() ? "bad" : a.quotaPercent < 50 ? "warn" : "ok";
      return `<div class="pool-row${usable(a) ? "" : " grey"}" data-id="${a.id}">
        <div class="pool-main"><span class="pool-avatar">${avatarHtml(a)}</span><b>${esc(a.nickname)}</b> <span class="badge">${esc(a.code)}</span>
        <span class="badge">${esc(a.role)}</span><span class="badge ${qCls}">${statusText(a)}</span>
        <span class="hint">${hasKey(a) ? `${apiVerified(a) ? "已验证真实连接" : "连接配置（尚未验证）"} · ${esc(a.model)} · Key ${a.credentialConfigured ? "已存入系统密钥库" : "未配置"}` : a.mode === "web" ? `网页账号 · ${esc(window.WorkbenchAPI.WEB_PLATFORMS[a.platform]?.note || "")}${a.lastSignin ? " · 上次签到 " + esc(a.lastSignin) : ""}` : "未配置，不能干活"}</span>
        <span class="test-result hint"></span></div>
        <div class="pool-ops">
          <span class="hint">调用 ${a.usage?.calls || 0} 次 · token ${a.usage?.total || 0}</span>
          ${a.mode === "web" ? `<button data-op="open-web">打开平台窗口</button><button data-op="signin">签到</button>` : ""}<button data-op="dm">私聊</button><button data-op="avatar">换头像</button><button data-op="rename">改昵称</button>
          <button data-op="edit">API设置</button>
          <button data-op="toggle">${a.disabled ? "启用" : "禁用"}</button>
          <button data-op="test">测试连通性</button>
          <button data-op="del">删除</button>
        </div></div>`;
    }).join("") + `</div>`).join("") ||
    `<p class="hint">${kw ? "没有符合搜索的账号，换个关键词试试。" : "号池为空，用上方表单添加账号。"}</p>`;

  document.querySelectorAll(".pool-row").forEach((row) => {
    const acc = byId(row.dataset.id);
    const ow = row.querySelector('[data-op="open-web"]');
    if (ow) ow.onclick = () => openPlatformWindow(acc);
    const si = row.querySelector('[data-op="signin"]');
    if (si) si.onclick = () => signinAccount(acc, row.querySelector(".test-result"));
    row.querySelector('[data-op="dm"]').onclick = () => { $("#pool-dialog").close(); openPrivateChat(acc.id); };
    row.querySelector('[data-op="avatar"]').onclick = () => openAvatarPicker(acc.id);
    row.oncontextmenu = (e) => { e.preventDefault(); showContextMenu(e.clientX, e.clientY, [
      { label: isPinned("accounts", acc.id) ? "取消置顶" : "置顶账号", fn: () => { togglePin("accounts", acc.id); renderPool(); renderQuota(); } },
      { label: "换头像", fn: () => openAvatarPicker(acc.id) },
      { label: "私聊", fn: () => { $("#pool-dialog").close(); openPrivateChat(acc.id); } },
    ]); };
    row.querySelector('[data-op="rename"]').onclick = () => {
      const name = prompt(`给 ${acc.code} 改昵称（群聊显示昵称，编号不变）`, acc.nickname);
      if (name && name.trim()) { acc.nickname = name.trim(); saveState(); renderPool(); refreshAll(); }
    };
    row.querySelector('[data-op="edit"]').onclick = async () => {
      const apiBase = prompt("API 地址（OpenAI 兼容，如 https://api.deepseek.com/v1）", acc.apiBase);
      if (apiBase === null) return;
      const model = prompt("模型名（如 deepseek-chat）", acc.model);
      if (model === null) return;
      const apiKey = prompt("API Key（只保存在本机系统凭据库；留空=保持不变，填 - =清除）", "");
      if (apiKey === null) return;
      const proxy = prompt("代理地址（可选；不能包含用户名、密码、查询参数或令牌）", acc.proxy);
      if (proxy === null) return;
      if (hasEmbeddedCredentialUrl(apiBase) || hasEmbeddedCredentialUrl(proxy)) { alert("API 地址或代理地址不能嵌入用户名、密码、查询参数或令牌。敏感凭据必须单独存入系统安全凭据库。"); return; }
      const invoke = window.__TAURI__?.core?.invoke;
      const nextBase = apiBase.trim();
      const nextModel = model.trim();
      const nextProxy = proxy.trim();
      if (!nextBase || !nextModel) { alert("API 地址和模型名不能为空。"); return; }
      const nextMode = isLoopbackApiUrl(nextBase) ? "local" : "key";
      if (nextMode === "key" && !invoke) { alert("浏览器预览模式禁止保存或使用 API Key，请使用桌面版。"); return; }
      const suppliedKey = apiKey.trim();
      const removeKey = suppliedKey === "-" || (nextMode === "local" && acc.mode === "key" && acc.credentialConfigured);
      const replaceKey = nextMode === "key" && !!suppliedKey && suppliedKey !== "-";
      let keepExistingKey = false;
      if (nextMode === "key" && !replaceKey && !removeKey) {
        keepExistingKey = await invoke("api_credential_status", { accountId: acc.id, apiUrl: nextBase });
        if (!keepExistingKey) { alert("API 主机已变更或尚未配置 Key。请重新输入该主机的 API Key 后保存。"); return; }
      }
      // 先保存不含新凭据的账号配置，再操作系统密钥库；失败时可恢复原账号配置。
      const previous = {
        apiBase: acc.apiBase, model: acc.model, mode: acc.mode,
        credentialConfigured: acc.credentialConfigured, proxy: acc.proxy,
        lastTest: acc.lastTest,
        route: (state.accessRoutes || []).find((r) => r.id === acc.primaryAccessRouteId && r.accountId === acc.id)
      };
      const previousRoute = previous.route ? { endpoint: previous.route.endpoint, kind: previous.route.kind } : null;
      Object.assign(acc, {
        apiBase: nextBase, model: nextModel, mode: nextMode, proxy: nextProxy,
        credentialConfigured: nextMode === "key" && keepExistingKey,
        lastTest: ""
      });
      if (previous.route) {
        previous.route.endpoint = nextBase;
        previous.route.kind = nextMode === "local" ? "local-runtime" : "api";
      }
      if (!saveState()) {
        Object.assign(acc, { apiBase: previous.apiBase, model: previous.model, mode: previous.mode,
          credentialConfigured: previous.credentialConfigured, proxy: previous.proxy, lastTest: previous.lastTest });
        if (previous.route && previousRoute) Object.assign(previous.route, previousRoute);
        alert("账号配置保存失败，未更改系统凭据。");
        return;
      }
      try {
        if (replaceKey) {
          await invoke("set_api_credential", { accountId: acc.id, secret: suppliedKey, apiUrl: nextBase });
          acc.credentialConfigured = true;
        } else if (removeKey) {
          if (invoke) await invoke("delete_api_credential", { accountId: acc.id });
          acc.credentialConfigured = false;
        } else {
          acc.credentialConfigured = nextMode === "key" && keepExistingKey;
        }
      } catch (error) {
        Object.assign(acc, { apiBase: previous.apiBase, model: previous.model, mode: previous.mode,
          credentialConfigured: previous.credentialConfigured, proxy: previous.proxy, lastTest: previous.lastTest });
        if (previous.route && previousRoute) Object.assign(previous.route, previousRoute);
        saveState();
        alert("系统凭据更新失败，已恢复原账号配置。原因：" + (typeof error === "string" ? error : error?.message || "未知错误"));
        return;
      }
      // 如果最后一次状态写入失败，启动时会重新从系统密钥库核验状态，不会丢失 Key。
      if (!saveState()) alert("Key 已更新到系统凭据库，但账号状态未能立即保存；重新打开应用会自动核验并恢复状态。");
      renderPool(); refreshAll();
    };
    row.querySelector('[data-op="toggle"]').onclick = () => {
      acc.disabled = !acc.disabled; saveState(); renderPool(); refreshAll();
    };
    row.querySelector('[data-op="del"]').onclick = async () => {
      if (!confirm(`删除 ${displayName(acc)}？编号 ${acc.code} 删除后不会复用。`)) return;
      const invoke = window.__TAURI__?.core?.invoke;
      // 删除前留一份内存快照；若持久化失败，先恢复账号，再动系统凭据库。
      const previousState = JSON.parse(JSON.stringify(state));
      const dmId = "dm:" + acc.id;
      const previousDm = history[dmId], previousUnread = unread[dmId];
      if (window.WorkbenchDomain?.removeAccountBindings) window.WorkbenchDomain.removeAccountBindings(state, acc.id);
      else state.accounts = state.accounts.filter((a) => a.id !== acc.id);
      walkOrg(state.org, (n) => { n.memberIds = (n.memberIds || []).filter((id) => id !== acc.id); if (n.leaderId === acc.id) n.leaderId = null; });
      normalizePins(state);
      state.privateChats = state.privateChats.filter((id) => id !== acc.id);
      delete state.dmHistory[dmId]; delete history[dmId]; delete unread[dmId];
      state.pinned.accounts = state.pinned.accounts.filter((id) => id !== acc.id);
      state.pinned.convs = state.pinned.convs.filter((id) => id !== dmId);
      if (state.signinQueue) state.signinQueue = state.signinQueue.filter((id) => id !== acc.id);
      if (state.quotaAlerted) delete state.quotaAlerted[acc.id];
      if (state.appliedTemplate && Array.isArray(state.appliedTemplate.positions)) state.appliedTemplate.positions.forEach((p) => { if (p.accountId === acc.id) p.accountId = null; });
      if (current === dmId) current = "all";
      if (!saveState()) {
        state = previousState;
        if (previousDm === undefined) delete history[dmId]; else history[dmId] = previousDm;
        if (previousUnread === undefined) delete unread[dmId]; else unread[dmId] = previousUnread;
        renderPool(); refreshAll();
        alert("删除未保存成功，账号已恢复显示。请先检查本地存储空间，再重试。");
        return;
      }
      if (invoke) {
        try { await invoke("delete_api_credential", { accountId: acc.id }); }
        catch (error) {
          state = previousState;
          if (previousDm === undefined) delete history[dmId]; else history[dmId] = previousDm;
          if (previousUnread === undefined) delete unread[dmId]; else unread[dmId] = previousUnread;
          saveState(); renderPool(); refreshAll();
          alert("系统密钥库删除失败，账号已恢复。请检查系统凭据管理器后重试。");
          return;
        }
      }
      renderPool(); refreshAll();
    };
    row.querySelector('[data-op="test"]').onclick = async () => {
      const out = row.querySelector(".test-result");
      if (acc.disabled) { out.textContent = "✗ 已停用，未测试"; return; }
      if (!window.WorkbenchAPI.isConfigured(acc)) { out.textContent = "✗ 未配置：先点「API设置」填地址/模型/Key"; return; }
      out.textContent = "测试中（真发请求）…";
      try {
        const r = await window.WorkbenchAPI.testConnection(acc);
        acc.usage ||= { calls: 0, prompt: 0, completion: 0, total: 0 }; acc.usage.calls++;
        if (r.usage) { acc.usage.prompt += r.usage.prompt; acc.usage.completion += r.usage.completion; acc.usage.total += r.usage.total; }
        acc.lastTest = "✓ " + new Date().toLocaleString(); saveState();
        out.textContent = "✓ 连通，模型回复：" + r.text.slice(0, 40);
      } catch (e) { acc.lastTest = "✗ " + e.message; saveState(); out.textContent = "✗ " + e.message; }
    };
  });
}
$("#pool-search").oninput = renderPool;
$("#btn-pool").onclick = () => { renderPool(); $("#pool-dialog").showModal(); };
const signinAllBtn = $("#btn-signin-all"); if (signinAllBtn) signinAllBtn.onclick = () => signinAll();
$("#pool-close").onclick = () => $("#pool-dialog").close();
// 打开平台网页窗口：桌面版每账号独立登录态（独立数据目录），浏览器预览版新标签（登录态共享，明说）
async function openPlatformWindow(acc) {
  const url = acc.loginUrl || window.WorkbenchAPI.WEB_PLATFORMS[acc.platform]?.loginUrl;
  if (!url) { alert("这个账号没有平台网址"); return false; }
  const invoke = window.__TAURI__?.core?.invoke;
  if (invoke) {
    try { await invoke("open_account_window", { accountId: acc.id, title: `${acc.nickname} · ${acc.platform}`, url }); return true; }
    catch (e) { alert("打开窗口失败：" + e); return false; }
  }
  window.open(url, "_blank");
  say("all", "", "浏览器预览版只能新标签打开平台（登录态和你的浏览器共享）；桌面版 exe 里每账号独立窗口、独立登录态，可多开。", { sys: true });
  return true;
}
async function signinAccount(acc, out) {
  const info = window.WorkbenchAPI.WEB_PLATFORMS[acc.platform];
  const opened = await openPlatformWindow(acc);
  if (!opened) return "打开平台页面失败";
  // 打开网页不等于登录成功、签到成功或额度到账；不写入任何签到历史。
  const msg = `${displayName(acc)} 已打开官方平台页面。${info?.note || "请以平台页面实际显示为准。"} 本软件不会代点签到，也不会记录为已签到。`;
  if (out) out.textContent = msg;
  say("all", "", msg, { sys: true });
  return msg;
}
async function signinAll() {
  const webs = state.accounts.filter((a) => a.mode === "web" && !a.disabled);
  if (!webs.length) { alert("还没有网页账号。点「添加AI账号」选「网页账号模式」添加平台账号。"); return; }
  say("all", "", `打开平台页面：共 ${webs.length} 个网页账号。请逐个查看平台是否有签到活动并自行操作；本软件不代点、不确认到账。`, { sys: true });
  for (const acc of webs) { await signinAccount(acc); await wait(1200); }
  refreshAll();
}
window.signinAll = signinAll; window.openPlatformWindow = openPlatformWindow;
const platformSel = document.querySelector('#pool-form select[name="platform"]');
const modeSel = $("#pool-mode");
function applyPreset() {
  const f = $("#pool-form");
  const q = (n) => f.querySelector(`[name="${n}"]`);
  const web = window.WorkbenchAPI.WEB_PLATFORMS[platformSel.value];
  const p = window.WorkbenchAPI.PRESETS[platformSel.value];
  if (modeSel.value === "web") {
    q("apiBase").value = ""; q("model").value = ""; q("apiKey").required = false;
    q("apiKey").placeholder = "网页账号不用填（想进群干活可后绑Key）";
    return;
  }
  if (p) { q("apiBase").value = p.base; q("model").value = p.model; if (modeSel.value !== "local") modeSel.value = p.mode; }
  q("apiKey").required = modeSel.value === "key";
  q("apiKey").placeholder = modeSel.value === "local" ? "本地 Ollama 不用 Key" : "写入操作系统安全凭据库，不进入普通存储";
}
platformSel.onchange = applyPreset; modeSel.onchange = applyPreset; applyPreset();
$("#pool-form").onsubmit = async (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.target).entries());
  data.apiBase = (data.apiBase || "").trim(); data.model = (data.model || "").trim(); data.apiKey = (data.apiKey || "").trim();
  if (hasEmbeddedCredentialUrl(data.apiBase) || hasEmbeddedCredentialUrl(data.proxy)) { alert("API 地址或代理地址不能嵌入用户名、密码、查询参数或令牌。请将凭据单独存入系统安全凭据库。"); return; }
  if (data.mode === "web") {
    const info = window.WorkbenchAPI.WEB_PLATFORMS[data.platform];
    if (!info) { alert("这个平台没有网页账号入口，换智谱清言/豆包/讯飞星火/DeepSeek/Kimi/通义/腾讯元宝，或用 Key 模式。"); return; }
    data.loginUrl = info.loginUrl; data.signin = info.signin;
    const acc = addAccount(state, data, false);
    if (!saveState()) {
      discardNewAccount(acc.id);
      alert("账号资料保存失败，未完成添加；请检查本地存储空间后重试。");
      return;
    }
    e.target.reset(); applyPreset(); renderPool(); refreshAll();
    say("all", "", `网页账号 ${displayName(acc)} 已添加。${info.note}。正在打开平台窗口，请在窗口里登录（桌面版独立登录态，多账号互不干扰）。`, { sys: true });
    await openPlatformWindow(acc);
    return;
  }
  if (!data.apiBase || !data.model || (data.mode === "key" && !data.apiKey)) {
    alert("没填全：API 地址、模型名必填，Key 模式还要填 Key（本地 Ollama 选本地模式免 Key）。"); return;
  }
  const credentialInvoke = window.__TAURI__?.core?.invoke;
  const acc = addAccount(state, { ...data, credentialConfigured: false }, false);
  if (data.mode === "key") {
    if (!credentialInvoke) { discardNewAccount(acc.id); alert("浏览器预览模式禁止保存或使用 API Key，请安装桌面版。"); return; }
    try { await credentialInvoke("set_api_credential", { accountId: acc.id, secret: data.apiKey, apiUrl: data.apiBase }); acc.credentialConfigured = true; }
    catch (error) { discardNewAccount(acc.id); alert("系统安全凭据库写入失败，账号未创建：" + (typeof error === "string" ? error : error?.message || "未知错误")); return; }
  }
  delete data.apiKey;
  if (!saveState()) {
    discardNewAccount(acc.id);
    if (credentialInvoke && data.mode === "key") { try { await credentialInvoke("delete_api_credential", { accountId: acc.id }); } catch (cleanupError) { console.error("清理未完成创建账号的系统凭据失败", cleanupError); } }
    alert("账号资料保存失败，未完成添加；已尝试清理对应系统凭据。"); return;
  }
  e.target.reset(); applyPreset(); renderPool(); refreshAll();
  say("all", "", `新账号 ${displayName(acc)} 已加入，正在真发测试请求验证连通…`, { sys: true });
  try {
    const r = await window.WorkbenchAPI.testConnection(acc);
    acc.usage.calls++; if (r.usage) { acc.usage.prompt += r.usage.prompt; acc.usage.completion += r.usage.completion; acc.usage.total += r.usage.total; }
    acc.lastTest = "✓ " + new Date().toLocaleString(); saveState(); renderPool(); refreshAll();
    say("all", "", `${displayName(acc)} ✓ 连通正常，模型回复「${r.text.slice(0, 40)}」。直接在总群发任务就能干活；想分工去「更多 → 组织」编组。`, { sys: true });
  } catch (err) {
    acc.lastTest = "✗ " + err.message; saveState(); renderPool(); refreshAll();
    say("all", "", `${displayName(acc)} ✗ 测试失败：${err.message} 账号已保留，点「API设置」改对再测。`, { sys: true });
  }
};
$("#btn-restore").onclick = async () => {
  if (!confirm("清空本地数据？账号、组织、聊天记录和本机系统密钥库中的 API Key 都会删除，不可恢复。建议先导出备份。")) return;
  const previousState = state;
  const invoke = window.__TAURI__?.core?.invoke;
  const credentialAccounts = state.accounts.filter((account) => account.mode === "key" && account.credentialConfigured);
  const deletedIds = [];
  if (credentialAccounts.length && !invoke) {
    alert("无法访问本机系统密钥库，未清空数据。请在桌面版中重试。");
    return;
  }
  for (const account of credentialAccounts) {
    try {
      await invoke("delete_api_credential", { accountId: account.id });
      deletedIds.push(account.id);
    } catch (error) {
      // Reflect any credentials already deleted before aborting so the UI never claims they still exist.
      deletedIds.forEach((id) => {
        const item = previousState.accounts.find((entry) => entry.id === id);
        if (item) { item.credentialConfigured = false; item.lastTest = ""; }
      });
      saveState();
      renderPool(); refreshAll();
      alert("删除系统密钥库凭据失败，已停止清空。部分 Key 可能已删除，相关账号已标记为未配置。请检查系统凭据管理器后重试。");
      return;
    }
  }
  state = emptyState();
  if (!saveState()) {
    state = previousState;
    deletedIds.forEach((id) => {
      const item = state.accounts.find((entry) => entry.id === id);
      if (item) { item.credentialConfigured = false; item.lastTest = ""; }
    });
    saveState();
    renderPool(); refreshAll();
    alert("本地数据清空失败，已恢复账号和工作数据；已删除的 Key 已标记为未配置，需要重新填写。");
    return;
  }
  // 扩展字段（定时/看板/通知等）由 v2 模块初始化，整页重载保证状态完整，避免定时引擎拿到残缺状态
  location.reload();
};


// ---------- 额度界面（叠号式账号列表）：一行一个号 + 右侧详情 ----------
// 参考叠号的清爽列表风（头像/昵称/大进度条/百分比），不照抄其商标素材。
// 不根据账号入口/工作台名称猜测底层模型；未知就明确显示未知。
const quotaModel = (a) => a.model || a.modelName || "底层模型未知";
let quotaSort = "percent-desc", quotaFilter = "all", quotaQuery = "", quotaSelectedId = null;
const quotaStateOf = (a) => a.disabled ? "停用" : !window.WorkbenchAPI.isConfigured(a) ? (a.mode === "web" ? "网页账号" : "未配置") : !apiVerified(a) ? (a.lastTest?.startsWith("✗ ") ? "测试失败" : "待测试") : a.quotaPercent == null ? "用量未获取" : a.quotaPercent <= 0 ? "额度为零（手动记录）" : "连通已验证";
function quotaRow(a) {
  const tier = quotaTier(a), pinned = isPinned("accounts", a.id);
  const dot = usable(a) ? "on" : a.disabled || loggedOut(a) ? "off" : "warn";
  return `<div class="quota-row tier-${tier}${usable(a) ? "" : " grey"}${pinned ? " pinned" : ""}${quotaSelectedId === a.id ? " selected" : ""}"
      data-id="${a.id}" role="button" tabindex="0" title="点击查看详情，右键置顶">
    <div class="quota-row-avatar">${avatarHtml(a)}<i class="quota-dot ${dot}" title="${quotaStateOf(a)}"></i></div>
    <div class="quota-row-main">
      <div class="quota-row-name"><b>${esc(a.nickname)}</b><span class="quota-code">${esc(a.code)}</span>
        <span class="quota-state state-${tier}">${quotaStateOf(a)}</span>${a.risk ? `<span class="quota-state state-red">风控</span>` : ""}</div>
      <div class="quota-row-meta">${esc(a.platform)} · ${esc(quotaModel(a))} · ${esc(a.role)}</div>
      <div class="quota-row-meta">调用 ${a.usage?.calls || 0} 次 · token ${a.usage?.total || 0}${a.lastTest ? " · 最近测试 " + esc(a.lastTest.slice(0, 30)) : ""}</div>
    </div>
    <div class="quota-row-pct">${a.usage?.calls || 0}<span>次</span></div>
    <div class="quota-row-chevron">›</div>
  </div>`;
}
function quotaDetailHtml(a) {
  if (!a) return `<div class="quota-detail-empty">点左侧任意账号，这里看详情：接入方式、登录状态、风控、代理与调额度。</div>`;
  const tier = quotaTier(a), mode = { account: "账号模式（多开登录）", key: "Key 模式", local: "本地模式" }[a.mode || "account"];
  const proxy = isForeign(a) ? (a.proxy ? `已填代理 ${esc(a.proxy)}` : proxyOk(a) ? "跟随系统代理" : "无代理（国外组不可用）") : "国内直连";
  return `<div class="quota-detail-head">${avatarHtml(a, "big")}
      <div><b>${esc(a.nickname)}</b><div class="quota-row-meta">${esc(a.code)} · ${esc(a.platform)} · ${esc(quotaModel(a))}</div></div>
      <div class="quota-row-pct">${a.usage?.calls || 0}<span>次</span></div></div>
    <div class="kv"><span>状态</span><span>${quotaStateOf(a)}${usable(a) ? " · 可派活" : " · 派活会跳过"}</span></div>
    <div class="kv"><span>角色</span><span>${esc(a.role)}</span></div>
    <div class="kv"><span>接入方式</span><span>${mode}</span></div>
    <div class="kv"><span>登录状态</span><span>${esc(a.loginStatus || "待登录")}</span></div>
    <div class="kv"><span>风控</span><span>${a.risk ? esc(a.risk) : "无标记"}</span></div>
    <div class="kv"><span>代理</span><span>${proxy}</span></div>
    <div class="kv"><span>用量（本机统计）</span><span>调用 ${a.usage?.calls || 0} 次 · 输入 token ${a.usage?.prompt || 0} · 输出 ${a.usage?.completion || 0}</span></div>
    <div class="kv"><span>API 地址</span><span>${esc(a.apiBase || "未填")}</span></div>
    <div class="kv"><span>模型</span><span>${esc(a.model || "未填")}</span></div>
    <div class="kv"><span>Key</span><span>${a.credentialConfigured ? "已存入系统安全凭据库（不显示明文）" : "未配置"}</span></div>
    <div class="kv"><span>最近测试</span><span>${esc(a.lastTest || "未测试")}</span></div>
    <div class="quota-detail-ops">
      <button class="primary" data-op="q-dm">私聊</button>
      <button data-op="q-avatar">换头像</button>
      <button data-op="q-pin">${isPinned("accounts", a.id) ? "取消置顶" : "置顶"}</button>
      <button data-op="q-toggle">${a.disabled ? "启用" : "停用"}</button>
    </div>`;
}
function renderQuota() {
  const accs = [...state.accounts];
  $("#quota-stats").innerHTML = [["账号", accs.length], ["可用", accs.filter(usable).length],
    ["总调用", accs.reduce((t, a) => t + (a.usage?.calls || 0), 0) + " 次"],
    ["总 token", accs.reduce((t, a) => t + (a.usage?.total || 0), 0)]]
    .map(([k, v]) => `<div class="quota-stat"><b>${v}</b><span>${k}</span></div>`).join("");
  const q = quotaQuery.trim().toLowerCase();
  let list = accs.filter((a) => {
    if (quotaFilter === "usable" && !usable(a)) return false;
    if (quotaFilter === "urgent" && window.WorkbenchAPI.isConfigured(a)) return false;
    if (quotaFilter === "empty" && !a.disabled) return false;
    if (quotaFilter === "offline" && !(a.disabled || !window.WorkbenchAPI.isConfigured(a))) return false;
    return !q || `${a.nickname} ${a.code} ${a.platform} ${quotaModel(a)} ${a.role}`.toLowerCase().includes(q);
  });
  let html = "";
  if (!accs.length) html = `<p class="hint quota-empty">还没有账号。点右上角「＋ 账号管理」添加：选择服务商并核对 API 地址、模型名，填入 Key；或配置本机 Ollama。云端 Key 仅保存在本机系统凭据库。</p>`;
  else if (!list.length) html = `<p class="hint quota-empty">没有符合筛选的账号，换个关键词或状态试试。</p>`;
  else if (quotaSort === "platform" || quotaSort === "role") {
    const key = quotaSort === "platform" ? "platform" : "role", groups = {};
    for (const a of list) (groups[a[key]] ||= []).push(a);
    html = Object.entries(groups).sort((x, y) => x[0].localeCompare(y[0], "zh"))
      .map(([name, g]) => `<h3 class="quota-group-title">${esc(name)}（${g.length} 个号）</h3>` +
        pinFirst("accounts", g, (a) => a.id).map(quotaRow).join("")).join("");
  } else {
    html = pinFirst("accounts", list.sort((a, b) => (b.usage?.calls || 0) - (a.usage?.calls || 0)), (a) => a.id).map(quotaRow).join("");
  }
  $("#quota-list").innerHTML = html;
  if (!byId(quotaSelectedId)) quotaSelectedId = list[0]?.id || accs[0]?.id || null;
  const detail = $("#quota-detail"), sel = byId(quotaSelectedId);
  detail.innerHTML = quotaDetailHtml(sel);
  document.querySelectorAll(".quota-row").forEach((row) => {
    const acc = byId(row.dataset.id);
    const open = () => { quotaSelectedId = acc.id; renderQuota(); };
    row.onclick = open;
    row.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } };
    row.oncontextmenu = (e) => { e.preventDefault(); showContextMenu(e.clientX, e.clientY, [
      { label: isPinned("accounts", acc.id) ? "取消置顶" : "置顶账号", fn: () => { togglePin("accounts", acc.id); renderQuota(); } },
      { label: "查看详情", fn: open }, { label: "私聊", fn: () => openPrivateChat(acc.id) },
      { label: "换头像", fn: () => openAvatarPicker(acc.id) },
      { label: acc.disabled ? "启用账号" : "停用账号", fn: () => { acc.disabled = !acc.disabled; saveState(); renderQuota(); refreshTree(); } },
    ]); };
  });
  if (sel) {
    detail.querySelector('[data-op="q-dm"]').onclick = () => openPrivateChat(sel.id);
    detail.querySelector('[data-op="q-avatar"]').onclick = () => openAvatarPicker(sel.id);
    detail.querySelector('[data-op="q-pin"]').onclick = () => { togglePin("accounts", sel.id); renderQuota(); };
    detail.querySelector('[data-op="q-toggle"]').onclick = () => { sel.disabled = !sel.disabled; saveState(); renderQuota(); refreshTree(); };
  }
}
$("#quota-sort").onchange = (e) => { quotaSort = e.target.value; renderQuota(); };
$("#quota-filter").onchange = (e) => { quotaFilter = e.target.value; renderQuota(); };
$("#quota-search").oninput = (e) => { quotaQuery = e.target.value; renderQuota(); };

// ---------- 导航 / 抽屉 / 折叠 ----------
const VIEW_TITLES = { chat: "聊天", org: "组织", archive: "档案", settings: "设置" };
document.querySelectorAll(".rail-btn").forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll(".rail-btn").forEach((b) => b.classList.toggle("active", b === btn));
    const view = btn.dataset.view;
    const FULL = ["quota","schedule","phone","templates","ladder","tutorial","more"];
    const isQuota = FULL.includes(view);
    for (const v of FULL) { const el = document.getElementById(v + "-view"); if (el) el.hidden = v !== view; }
    if (window.WorkbenchV2 && FULL.includes(view) && view !== "quota") window.WorkbenchV2.render(view);
    // 两个主界面：聊天（含组织/档案/设置次级列表）与额度
    $("#quota-view").hidden = view !== "quota";
    $("#listbar").style.display = isQuota ? "none" : "";
    document.querySelector(".chat").style.display = isQuota ? "none" : "";
    if (isQuota) { $("#drawer").hidden = true; if (view === "quota") renderQuota(); return; }
    for (const v of Object.keys(VIEW_TITLES)) $("#view-" + v).hidden = v !== view;
    $("#list-title").textContent = VIEW_TITLES[view];
    $("#listbar").classList.remove("collapsed");
    if (view === "org") refreshTree();
  };
});
$("#btn-drawer").onclick = () => { $("#drawer").hidden = !$("#drawer").hidden; $("#head-menu").hidden = true; syncPanels(); };
$("#btn-head-more").onclick = (e) => { e.stopPropagation(); $("#head-menu").hidden = !$("#head-menu").hidden; };
document.addEventListener("click", (e) => { if (!e.target.closest(".head-more-wrap")) $("#head-menu").hidden = true; });
$("#drawer-close").onclick = () => { $("#drawer").hidden = true; };
$("#btn-collapse").onclick = () => $("#listbar").classList.toggle("collapsed");


// ---------- 深色 / 浅色模式 ----------
const THEME_KEY = "workbench-theme";
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  const label = $("#theme-label");
  if (label) label.textContent = t === "dark" ? "浅色" : "深色";
}
applyTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light");
$("#btn-theme").onclick = () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(next);
  try { localStorage.setItem(THEME_KEY, next); } catch (e) {}
};

// ---------- 聊天记录搜索 ----------
function openChatSearch() {
  const dlg = document.createElement("dialog");
  dlg.innerHTML = `<h2>聊天记录搜索</h2>
    <input id="cs-input" placeholder="搜群聊与私聊消息" style="width:100%">
    <div id="cs-result" style="margin-top:12px"></div>
    <div class="row"><button id="cs-close">关闭</button></div>`;
  document.body.appendChild(dlg); dlg.showModal();
  const input = dlg.querySelector("#cs-input"); input.focus();
  const run = () => {
    const kw = input.value.trim().toLowerCase();
    const box = dlg.querySelector("#cs-result");
    if (!kw) { box.innerHTML = '<p class="hint">输入关键词，搜全部群聊与私聊记录。</p>'; return; }
    const hits = [];
    for (const c of channels()) for (const m of history[c.id] || [])
      if (!m.sys && (m.who + m.text).toLowerCase().includes(kw)) hits.push({ c, m });
    box.innerHTML = hits.slice(-30).reverse().map(({ c, m }, i) =>
      `<div class="kv"><span><span class="badge">${esc(c.name)}</span> ${esc(m.who)}：${esc(m.text.slice(0, 60))}</span>
       <button data-cs="${i}">定位</button></div>`).join("") || '<p class="hint">没搜到。</p>';
    const shown = hits.slice(-30).reverse();
    box.querySelectorAll("[data-cs]").forEach((b) => b.onclick = () => {
      const { c, m } = shown[Number(b.dataset.cs)];
      dlg.close(); current = c.id; unread[c.id] = 0;
      renderChannels(); renderMessages(); updateRailDot();
      const row = document.querySelector(`[data-mid="${m.id}"]`);
      if (row) { row.scrollIntoView({ block: "center" }); row.classList.add("flash"); setTimeout(() => row.classList.remove("flash"), 1800); }
    });
  };
  input.oninput = run; run();
  dlg.querySelector("#cs-close").onclick = () => { dlg.close(); dlg.remove(); };
}
const csBtn = $("#btn-chat-search"); if (csBtn) csBtn.onclick = openChatSearch;
const dmTaskBtn = $("#btn-dm-task");
if (dmTaskBtn) dmTaskBtn.onclick = () => {
  const msgs = (history[current] || []).filter((m) => m.me);
  const last = msgs[msgs.length - 1]?.text || "";
  const task = prompt("把私聊转成任务派活（监工组织各组执行）", last);
  if (!task || !task.trim()) return;
  current = "all"; renderChannels(); renderMessages();
  if (window.WorkbenchV2?.submitTask) window.WorkbenchV2.submitTask(task.trim());
  else runTask(task.trim());
};

const refreshBtn = $("#btn-refresh");
if (refreshBtn) refreshBtn.onclick = () => location.reload();
function refreshAll() { refreshTree(); renderChannels(); renderMessages(); syncPanels(); if (!$("#quota-view").hidden) renderQuota(); }
$("#version-label").textContent = "v" + VERSION;
refreshAll();
void initializeCredentialVault();
say("all", "", "欢迎来到多AI智能工作台 v" + VERSION + "。API Key 仅允许存入系统安全凭据库；浏览器预览模式不能保存或使用 Key。", { sys: true });
