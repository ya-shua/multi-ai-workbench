// 多AI智能工作台 v0.1.2：组织树（可编辑）/ 群聊 / 任务流 / 号池管理 / 真实 API 接入
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const VERSION = "0.5.0";
const STATE_KEY = "workbench-state-v3";
const OLD_STATE_KEY = "workbench-state-v2";
const QUOTA_LABEL = { available: "可用", low: "低额度", empty: "没额度" };
const QUOTA_MIGRATE = { available: 80, low: 15, empty: 0 };
const clampPercent = (v) => Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
const quotaStatusOf = (pct) => pct <= 0 ? "empty" : pct < 20 ? "low" : "available";
function normalizeQuota(a) {
  if (a.quotaPercent === undefined || a.quotaPercent === null || a.quotaPercent === "")
    a.quotaPercent = QUOTA_MIGRATE[a.quota] ?? 80;
  a.quotaPercent = clampPercent(a.quotaPercent);
  a.quota = quotaStatusOf(a.quotaPercent);
  return a;
}
function setQuotaPercent(a, v) { a.quotaPercent = clampPercent(v); a.quota = quotaStatusOf(a.quotaPercent); }
const quotaThreshold = () => clampPercent(state?.settings?.quotaAlertThreshold ?? 20);
const quotaTier = (a) => a.disabled || a.quotaPercent <= 0 ? "grey" : a.quotaPercent < quotaThreshold() ? "red" : a.quotaPercent < 50 ? "yellow" : "green";

function demoOrg() {
  return {
    id: "root", name: "监工（头）", leaderId: "a1", memberIds: [],
    children: [
      { id: "g-dev", name: "研发部", leaderId: "a2", memberIds: [], children: [
        { id: "g-front", name: "前端组", leaderId: "a3", memberIds: ["a3", "a4"], children: [] },
        { id: "g-back", name: "后端组", leaderId: null, memberIds: ["a5", "a6"], children: [] },
      ]},
      { id: "g-copy", name: "文案组", leaderId: "a7", memberIds: ["a8", "a9"], children: [] },
      { id: "g-review", name: "评审组", leaderId: null, memberIds: ["a10"], children: [] },
    ],
  };
}
function demoState() {
  const mk = (id, platform, seq, nickname, role, quotaPercent = 80) => ({
    id, platform, seq, code: `${platform}-${String(seq).padStart(2, "0")}`,
    nickname, role, quotaPercent, quota: quotaStatusOf(quotaPercent),
    disabled: false, apiBase: "", model: "", apiKey: "", proxy: "", mode: platform.includes("Ollama")?"local":"account", loginStatus:"已登录", modelName:"", risk:"", avatarId:"", avatarCustom:"",
  });
  return {
    counters: { DeepSeek: 5, Kimi: 2, "通义": 2, "智谱": 2, "豆包": 3, "硅基流动": 2, "Today AI": 2 },
    accounts: [
      mk("a1", "DeepSeek", 1, "监工", "头 / 监工", 92),
      mk("a2", "DeepSeek", 2, "研发组长", "组长", 78),
      mk("a3", "Kimi", 1, "小前端", "前端组长 / 前端", 64),
      mk("a4", "通义", 1, "样式通义", "前端", 47),
      mk("a5", "DeepSeek", 3, "后端大深", "后端", 85),
      Object.assign(mk("a6", "智谱", 1, "边界智谱", "后端", 15), { risk: "验证码频繁" }),
      mk("a7", "豆包", 1, "文案组长", "组长", 71),
      Object.assign(mk("a8", "豆包", 2, "初稿豆包", "文案", 56), { loginStatus: "已掉线" }),
      mk("a9", "DeepSeek", 4, "口语深深", "文案", 33),
      mk("a10", "硅基流动", 1, "挑毛病硅基", "评审", 88),
      mk("a11", "Today AI", 1, "晨光管家", "记忆 / 简报", 88),
    ],
    org: demoOrg(), pinned: { convs: [], accounts: [], board: [] }, privateChats: [], dmHistory: {}, hiddenConvs: [],
  };
}

let state = loadState();
function loadState() {
  for (const key of [STATE_KEY, OLD_STATE_KEY]) {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const s = JSON.parse(raw);
        if (s && Array.isArray(s.accounts) && s.counters && typeof s.counters === "object") {
          s.accounts = s.accounts.filter((a) => a && a.id && a.platform);
          s.accounts.forEach((a) => { normalizeQuota(a); a.nickname ||= a.code || a.platform; a.code ||= a.platform + "-01"; a.role ||= "成员"; });
          if (!s.org || !Array.isArray(s.org.children)) s.org = demoOrg();
          normalizePins(s); return s;
        }
      }
    } catch (e) { /* 损坏则恢复演示数据 */ }
  }
  return demoState();
}
let saveWarned = false;
function saveState() {
  try { localStorage.setItem(STATE_KEY, JSON.stringify(state)); }
  catch (e) { if (!saveWarned) { saveWarned = true; console.warn("本地保存失败（空间可能已满）", e); } }
}
function normalizePins(s) {
  s.pinned ||= {}; s.pinned.convs ||= []; s.pinned.accounts ||= []; s.pinned.board ||= [];
  s.privateChats ||= []; s.dmHistory ||= {}; s.hiddenConvs ||= [];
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
    quotaPercent: clampPercent(data.quotaPercent ?? QUOTA_MIGRATE[data.quota] ?? 80),
    quota: "available", disabled: false,
    apiBase: data.apiBase || "", model: data.model || "",
    apiKey: data.apiKey || "", proxy: data.proxy || "", avatarId: data.avatarId || "", avatarCustom: "", mode: data.mode || (data.apiKey?"key":"account"), loginStatus: data.mode==="key"?"Key已配置":data.mode==="local"?"本地就绪":"待登录", modelName: data.modelName || data.model || "", risk:"",
  };
  normalizeQuota(acc);
  s.accounts.push(acc);
  if (save) saveState();
  return acc;
}
const byId = (id) => state.accounts.find((a) => a.id === id);
const FOREIGN_PLATFORMS = ["Muse","GPT","Gemini","Grok","Claude","ChatGPT"];
const isForeign = (a) => a && FOREIGN_PLATFORMS.some((p) => a.platform.includes(p));
const proxyOk = (a) => !isForeign(a) || !!(a.proxy || (typeof state !== "undefined" && state.settings && (state.settings.followProxy && state.settings.proxyDetected)));
const loggedOut = (a) => !!a && (a.mode || "account") === "account" && ["已掉线","登录过期","待登录"].includes(a.loginStatus);
const usable = (a) => a && !a.disabled && !loggedOut(a) && a.quotaPercent > 0 && proxyOk(a);
const statusText = (a) => a.disabled ? `停用 · ${a.quotaPercent}%` : a.quotaPercent <= 0 ? "没额度 0%" : `${QUOTA_LABEL[a.quota]} ${a.quotaPercent}%`;
const displayName = (a) => a ? `${a.nickname}（${a.code}）` : "（账号已删除）";
const hasKey = (a) => !!(a && a.apiBase && a.apiKey);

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
  const qCls = a.disabled || a.quotaPercent <= 0 || a.quotaPercent < quotaThreshold() ? "bad" : a.quotaPercent < 50 ? "warn" : "ok";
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
  normalizePins(state);
  for (const accId of state.privateChats) {
    const a = byId(accId); if (!a) continue;
    list.push({ id: "dm:" + accId, name: "私聊 · " + a.nickname, dm: true, accountId: accId,
      color: avatarColor(a.nickname),
      members: `${a.platform} · ${a.code} · ${a.role} · 额度 ${a.quotaPercent}%${loggedOut(a) ? " · 已掉线" : ""}` });
  }
  normalizePins(state);
  const visible = list.filter((c) => c.id === "all" || !state.hiddenConvs.includes(c.id));
  for (const c of list) {
    history[c.id] ||= (c.dm ? (state.dmHistory[c.id] || []) : []);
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
    ledger.push(`[${new Date().toLocaleTimeString()}] ${chanName(channel)} · ${who}：${text}`);
    $("#ledger").textContent = ledger.slice(-40).join("\n");
  }
  renderChannels(); updateRailDot(); syncPanels();
  if (channel === current) renderMessages();
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// 成员发言：填了 key 走真实 API，失败回退模拟并提示；无 key 全模拟
async function speak(acc, channel, simText, promptText) {
  if (!acc) return;
  if (hasKey(acc)) {
    say(channel, "", `${displayName(acc)} 正在用真实 API（${acc.platform}）思考…`, { sys: true });
    try {
      const text = await window.WorkbenchAPI.callChat(acc, [
        { role: "system", content: `你是多AI智能工作台里的一名成员，昵称${acc.nickname}，角色${acc.role}。用中文简短发言，100字以内，不要客套。` },
        { role: "user", content: promptText },
      ]);
      say(channel, displayName(acc), text.trim() || simText);
      return;
    } catch (e) {
      say(channel, "", `${displayName(acc)} 真实 API 调用失败（${e.message}），已回退模拟回复。检查 API 地址/key/模型名或网络。`, { sys: true });
    }
  }
  say(channel, displayName(acc), simText);
}

// 派活选人：跳过停用/掉线/没额度/无代理并说明换号；掉线只在用到时提示，不常驻打扰
function skipReason(a) {
  if (a.disabled) return "已停用";
  if (loggedOut(a)) return "已掉线，请重新登录";
  if (a.quotaPercent <= 0) return "没额度（0%）";
  if (!proxyOk(a)) return "无代理";
  return "不可用";
}
function promptRelogin(a) {
  const msg = `${displayName(a)}已掉线，请重新登录。已自动换号继续任务。`;
  if (window.WorkbenchV2?.notify) window.WorkbenchV2.notify(msg);
  else {
    const t = document.createElement("div"); t.className = "toast"; t.textContent = msg;
    document.body.appendChild(t); setTimeout(() => t.remove(), 4200);
  }
}
function pickWorker(candidateIds, channel, jobLabel) {
  const skipped = [];
  for (const id of candidateIds) {
    const a = byId(id);
    if (usable(a)) {
      for (const sk of skipped) {
        say(channel, "监工", `${displayName(sk)}${skipReason(sk)}，跳过，${jobLabel}换 ${displayName(a)}（额度 ${a.quotaPercent}%）顶上。`);
        if (loggedOut(sk)) promptRelogin(sk);
      }
      if (a.quotaPercent < quotaThreshold()) say(channel, "监工",
        `提醒：${displayName(a)} 额度只剩 ${a.quotaPercent}%，低于提醒阈值 ${quotaThreshold()}%，省着点用。`);
      return a;
    }
    if (a) skipped.push(a);
  }
  for (const sk of skipped) {
    const sub = state.accounts.find((a) => a.platform === sk.platform && usable(a) && !candidateIds.includes(a.id));
    if (sub) {
      say(channel, "监工", `${displayName(sk)}${skipReason(sk)}，跳过，${jobLabel}换同平台的 ${displayName(sub)}（额度 ${sub.quotaPercent}%）顶上。`);
      if (loggedOut(sk)) promptRelogin(sk);
      return sub;
    }
  }
  for (const sk of skipped) {
    say(channel, "监工", `${displayName(sk)}${skipReason(sk)}，跳过；${jobLabel}暂时没人能顶，先挂起。`);
    if (loggedOut(sk)) promptRelogin(sk);
  }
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
    say(current, "", `${displayName(a)}${skipReason(a)}，暂时回不了。${loggedOut(a) ? "重新登录后再来。" : "恢复额度/启用后可继续私聊。"}`, { sys: true });
    if (loggedOut(a)) promptRelogin(a);
    return;
  }
  await wait(600);
  await speak(a, current,
    `收到，我是${a.nickname}（${a.role}）。你说的「${text.slice(0, 40)}」我先记下；要正式干活，点右上「转任务派活」，监工会组织各组一起上。`,
    `用户私聊你：「${text}」。以你的角色身份简短回复，给出你的看法或下一步建议。`);
}
window.openPrivateChat = openPrivateChat;
window.WorkbenchDM = { isDM, sendPrivate };

let running = false;
const taskQueue = [];
async function runTask(task) {
  if (running) { say("all", "", `上一个任务还在跑，「${task}」已排队，监工汇报完自动接着干。`, { sys: true });
    return new Promise((resolve) => taskQueue.push({ task, resolve })); }
  running = true;
  try {
    const orgHead = byId(state.org.leaderId);
    const head = usable(orgHead) ? orgHead
      : [...state.accounts].filter(usable).sort((x, y) => y.quotaPercent - x.quotaPercent)[0] || orgHead;
    if (orgHead && head && head.id !== orgHead.id)
      say("all", "", `监工 ${displayName(orgHead)}${skipReason(orgHead)}，本轮由 ${displayName(head)} 代班监工。`, { sys: true });
    const headName = head ? displayName(head) : "监工";
    say("all", "你", task, { me: true });
    $("#task-card").textContent = `任务：${task}\n状态：监工拆分中…\n开始：${new Date().toLocaleString()}`;
    const groups = (state.org.children || []).filter((g) => g && g.id);
    const workGroups = groups.filter((g) => !/评审/.test(g.name));
    const reviewGroups = groups.filter((g) => /评审/.test(g.name));
    await wait(500);
    if (head && usable(head)) await speak(head, "all",
      groups.length ? `收到。按当前组织拆活：${groups.map((g) => g.name).join("、")}，各组在自己频道开工，评审换人，最后我汇总汇报。派活前先看额度，没额度/停用/掉线的号跳过换人。`
        : "收到，但当前组织还没有组。先去「模板」套一个，或「更多→组织」加组加成员，我再派活。",
      `用户发布任务：「${task}」。你是监工，在总群宣布按组织分组（${groups.map((g) => g.name).join("、") || "暂无组"}）拆分派活。`);
    else say("all", headName, "监工账号当前不可用（没额度/停用/掉线/无代理），先去号池恢复，或换个号当头。", { sys: false });
    $("#task-card").textContent = `任务：${task}\n状态：已派活（${groups.map((g) => g.name).join("/") || "无组"}）`;
    const results = [], hung = [];
    const groupWorkers = new Map();
    const assigned = new Set(head ? [head.id] : []);
    const mentioned = state.accounts.filter((a) => task.includes("@" + a.nickname));
    if (mentioned.length) say("all", headName, `点名收到：${mentioned.map((a) => "@" + a.nickname).join(" ")} 优先派活。`);
    for (const g of workGroups) {
      const cand = [...new Set([g.leaderId, ...(g.memberIds || [])].filter(Boolean))];
      // 子组成员也算本组人手
      const sub = []; walkOrg(g, (n, p, d) => { if (d > 0) sub.push(n.leaderId, ...(n.memberIds || [])); });
      const allCand = [...new Set([...cand, ...sub].filter(Boolean))];
      const leader = g.leaderId ? pickWorker([g.leaderId, ...allCand], g.id, `${g.name}组长活`) : null;
      const mentionIds = mentioned.map((a) => a.id).filter((id) => !assigned.has(id));
      const workerCand = [...mentionIds, ...allCand].filter((id) => !assigned.has(id) && (!leader || id !== leader.id));
      const worker = pickWorker(workerCand, g.id, `${g.name}的活`) || (leader && !assigned.has(leader.id) ? leader : null);
      if (worker) assigned.add(worker.id);
      groupWorkers.set(g.id, { leader, worker });
      if (!worker) { hung.push(g.name); results.push(`· ${g.name}：无人可用，挂起`); continue; }
      if (leader && leader.id !== worker.id) await speak(leader, g.id,
        `${g.name}接单。${worker.nickname} 主攻，我统计进度上报。`,
        `任务「${task}」${g.name}接单，你是组长，宣布分工。`);
      await speak(worker, g.id,
        `${g.name}开工：围绕「${task.slice(0, 30)}」先给可交付的初版，卡点随时在群里喊。`,
        `任务「${task}」，你在${g.name}，说你的开工计划和交付物。`);
      await wait(350);
      results.push(`· ${g.name}：${worker.nickname} 交付初版${leader && leader.id !== worker.id ? "，组长统计上报" : ""}`);
    }
    let reviewed = false;
    for (const g of reviewGroups) {
      const cand = [...new Set([g.leaderId, ...(g.memberIds || [])].filter(Boolean))];
      const authorIds = new Set([...groupWorkers.values()].map((x) => x.worker?.id).filter(Boolean));
      const authorPlatforms = new Set([...authorIds].map((id) => byId(id)?.platform).filter(Boolean));
      // 评审换人：作者不审自己，优先不同平台
      const sorted = cand.filter((id) => !authorIds.has(id))
        .sort((x, y) => (authorPlatforms.has(byId(x)?.platform) ? 1 : 0) - (authorPlatforms.has(byId(y)?.platform) ? 1 : 0));
      const reviewer = pickWorker(sorted.length ? sorted : cand, g.id, "评审活");
      if (reviewer && !authorIds.has(reviewer.id)) {
        reviewed = true;
        await speak(reviewer, g.id,
          "评审意见：交付物方向对，细节再收紧一版；有争议处标出来源，别拍脑袋。其他通过。",
          `任务「${task}」各组已交付，你是评审（与作者不同人），提两条具体意见。`);
        results.push(`· ${g.name}：${reviewer.nickname} 评审（换人${authorPlatforms.has(reviewer.platform) ? "" : "、不同平台"}），意见已反馈`);
      } else { hung.push(g.name); results.push(`· ${g.name}：无人可用或只有作者本人，未评审`); }
    }
    for (const g of workGroups) {
      const { leader } = groupWorkers.get(g.id) || {};
      if (leader) say(g.id, displayName(leader), `上报监工：${g.name}进度 100%，交付完成，无卡点。`);
    }
    await wait(400);
    const report = `任务「${task}」${hung.length ? "部分完成" : "已完成"}。\n` + results.join("\n") +
      (hung.length ? `\n· 挂起：${hung.join("、")}（账号没额度/停用/掉线/无代理，去号池加号、恢复额度或重新登录）` : "") +
      `\n档案已留痕，可在汇报抽屉或「更多 → 档案」回溯全过程。`;
    say("all", headName, "整理完毕，单独向你汇报，见右侧抽屉「监工汇报」。");
    $("#report").textContent = report; $("#drawer").hidden = false; syncPanels();
    $("#task-card").textContent = `任务：${task}\n状态：${hung.length ? "部分完成（有挂起）" : "已完成并汇报"}`;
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
$("#btn-demo").onclick = () => runTask("做一个校园防钓鱼邮件宣传方案");

// ---------- 号池管理 ----------
function renderPoolSummary() {
  const box = $("#pool-summary"); if (!box) return;
  box.innerHTML = state.accounts.map((a) =>
    `<div class="pool-sum-row${usable(a) ? "" : " grey"}" data-id="${a.id}">
       <div class="msg-avatar avatar-wrap">${avatarHtml(a)}</div>
       <div><b>${esc(a.nickname)}</b><span class="badge">${esc(a.code)}</span>
       <span class="badge">${esc(a.role)}</span><span class="badge ${a.disabled || a.quotaPercent <= 0 ? "bad" : a.quotaPercent < quotaThreshold() ? "bad" : a.quotaPercent < 50 ? "warn" : "ok"}">${statusText(a)}</span>
       ${hasKey(a) ? `<span class="badge ok">真实API</span>` : ""}</div>
     </div>`).join("") || `<p class="hint">号池为空。点上方按钮添加第一个 AI 账号，国内免费 API 注册填 key 就能用。</p>`;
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
      const qCls = a.disabled || a.quotaPercent <= 0 ? "bad" : a.quotaPercent < quotaThreshold() ? "bad" : a.quotaPercent < 50 ? "warn" : "ok";
      return `<div class="pool-row${usable(a) ? "" : " grey"}" data-id="${a.id}">
        <div class="pool-main"><span class="pool-avatar">${avatarHtml(a)}</span><b>${esc(a.nickname)}</b> <span class="badge">${esc(a.code)}</span>
        <span class="badge">${esc(a.role)}</span><span class="badge ${qCls}">${statusText(a)}</span>
        <span class="hint">${hasKey(a) ? "已填key，真实调用" : "模拟模式"}</span>
        <span class="test-result hint"></span></div>
        <div class="pool-ops">
          <label class="hint quota-edit">额度
            <input type="range" data-op="quota-range" min="0" max="100" value="${a.quotaPercent}">
            <input type="number" data-op="quota-num" min="0" max="100" value="${a.quotaPercent}">%
          </label>
          <button data-op="dm">私聊</button><button data-op="avatar">换头像</button><button data-op="rename">改昵称</button>
          <button data-op="edit">API设置</button>
          <button data-op="toggle">${a.disabled ? "启用" : "禁用"}</button>
          <button data-op="test">测试连通性</button>
          <button data-op="del">删除</button>
        </div></div>`;
    }).join("") + `</div>`).join("") ||
    `<p class="hint">${kw ? "没有符合搜索的账号，换个关键词试试。" : "号池为空，用上方表单添加账号。"}</p>`;

  document.querySelectorAll(".pool-row").forEach((row) => {
    const acc = byId(row.dataset.id);
    const qRange = row.querySelector('[data-op="quota-range"]');
    const qNum = row.querySelector('[data-op="quota-num"]');
    const applyQuota = (v) => { setQuotaPercent(acc, v); saveState(); renderPool(); refreshAll(); window.WorkbenchV2?.checkQuotaAlerts?.(); };
    qRange.oninput = () => { qNum.value = qRange.value; };
    qRange.onchange = () => applyQuota(qRange.value);
    qNum.onchange = () => applyQuota(qNum.value);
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
    row.querySelector('[data-op="edit"]').onclick = () => {
      const apiBase = prompt("API 地址（OpenAI 兼容，如 https://api.deepseek.com/v1）", acc.apiBase);
      if (apiBase === null) return;
      const model = prompt("模型名（如 deepseek-chat）", acc.model);
      if (model === null) return;
      const apiKey = prompt("API Key（只存本地 localStorage，留空=模拟模式）", acc.apiKey);
      if (apiKey === null) return;
      const proxy = prompt("代理地址（可选，自备，如 http://127.0.0.1:7890）", acc.proxy);
      if (proxy === null) return;
      Object.assign(acc, { apiBase: apiBase.trim(), model: model.trim(), apiKey: apiKey.trim(), proxy: proxy.trim() });
      saveState(); renderPool(); refreshAll();
    };
    row.querySelector('[data-op="toggle"]').onclick = () => {
      acc.disabled = !acc.disabled; saveState(); renderPool(); refreshAll();
    };
    row.querySelector('[data-op="del"]').onclick = () => {
      if (!confirm(`删除 ${displayName(acc)}？编号 ${acc.code} 删除后不会复用。`)) return;
      state.accounts = state.accounts.filter((a) => a.id !== acc.id);
      walkOrg(state.org, (n) => { n.memberIds = (n.memberIds || []).filter((id) => id !== acc.id); if (n.leaderId === acc.id) n.leaderId = null; });
      normalizePins(state);
      state.privateChats = state.privateChats.filter((id) => id !== acc.id);
      delete state.dmHistory["dm:" + acc.id]; delete history["dm:" + acc.id]; delete unread["dm:" + acc.id];
      state.pinned.accounts = state.pinned.accounts.filter((id) => id !== acc.id);
      state.pinned.convs = state.pinned.convs.filter((id) => id !== "dm:" + acc.id);
      if (state.signinQueue) state.signinQueue = state.signinQueue.filter((id) => id !== acc.id);
      if (state.quotaAlerted) delete state.quotaAlerted[acc.id];
      if (state.appliedTemplate) state.appliedTemplate.positions.forEach((p) => { if (p.accountId === acc.id) p.accountId = null; });
      if (current === "dm:" + acc.id) current = "all";
      saveState(); renderPool(); refreshAll();
    };
    row.querySelector('[data-op="test"]').onclick = async () => {
      const out = row.querySelector(".test-result");
      out.textContent = "测试中…";
      if (acc.disabled) { out.textContent = "✗ 已停用，未测试"; return; }
      if (hasKey(acc)) {
        try {
          await window.WorkbenchAPI.callChat(acc, [{ role: "user", content: "ping，只回复 ok" }]);
          out.textContent = "✓ 真实 API 连通正常";
        } catch (e) { out.textContent = "✗ 真实 API 失败：" + e.message; }
      } else {
        await wait(500);
        out.textContent = acc.quotaPercent <= 0 ? "✓ 模拟连通，但没额度" : "✓ 模拟模式连通正常（填 key 后真调用）";
      }
    };
  });
}
$("#pool-search").oninput = renderPool;
$("#btn-pool").onclick = () => { renderPool(); $("#pool-dialog").showModal(); };
$("#pool-close").onclick = () => $("#pool-dialog").close();
const formRange = $("#form-quota-range"), formNum = $("#form-quota-num");
formRange.oninput = () => { formNum.value = formRange.value; };
formNum.oninput = () => { formRange.value = clampPercent(formNum.value); };
$("#pool-form").onsubmit = (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.target).entries());
  const acc = addAccount(state, data);
  e.target.reset(); formRange.value = 80; formNum.value = 80; renderPool(); refreshAll(); window.WorkbenchV2?.checkQuotaAlerts?.();
  say("all", "", `新账号 ${displayName(acc)} 已加入号池（${acc.role}）。去「更多 → 组织」把它加进某个组，就能参与派活。`, { sys: true });
};
$("#btn-restore").onclick = () => {
  if (!confirm("恢复演示数据？号池与组织改动（昵称、额度、新增账号、改名、子组）会被清空。")) return;
  state = demoState(); saveState();
  // 扩展字段（定时/看板/通知等）由 v2 模块初始化，整页重载保证状态完整，避免定时引擎拿到残缺状态
  location.reload();
};


// ---------- 额度界面（叠号式账号列表）：一行一个号 + 右侧详情 ----------
// 参考叠号的清爽列表风（头像/昵称/大进度条/百分比），不照抄其商标素材。
const PLATFORM_MODEL = { "豆包":"豆包 2.2 Pro", "DeepSeek":"DeepSeek V4 深度思考版", "Kimi":"Kimi K2",
  "通义":"通义千问 Qwen3 Max", "智谱":"智谱 GLM-4.6", "硅基流动":"DeepSeek V4 通用版", "Today AI":"Today AI 国内版 · 个人智能体", "Ollama":"Ollama Qwen3 8B 本地版",
  "Muse":"Muse Spark", "GPT":"GPT-5.2", "ChatGPT":"GPT-5.2", "Gemini":"Gemini 3 Pro", "Grok":"Grok 4.1", "Claude":"Claude Sonnet 4.5" };
const quotaModel = (a) => a.modelName || a.model ||
  Object.entries(PLATFORM_MODEL).find(([k]) => a.platform.includes(k))?.[1] || "默认模型";
let quotaSort = "percent-desc", quotaFilter = "all", quotaQuery = "", quotaSelectedId = null;
const quotaStateOf = (a) => a.disabled ? "停用" : loggedOut(a) ? "已掉线" : a.quotaPercent <= 0 ? "没额度" :
  a.quotaPercent < quotaThreshold() ? "告急" : a.quotaPercent < 50 ? "偏低" : "充足";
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
      <div class="quota-bar"><div class="quota-fill fill-${tier}" style="width:${a.quotaPercent}%"></div></div>
    </div>
    <div class="quota-row-pct">${a.quotaPercent}<span>%</span></div>
    <div class="quota-row-chevron">›</div>
  </div>`;
}
function quotaDetailHtml(a) {
  if (!a) return `<div class="quota-detail-empty">点左侧任意账号，这里看详情：接入方式、登录状态、风控、代理与调额度。</div>`;
  const tier = quotaTier(a), mode = { account: "账号模式（多开登录）", key: "Key 模式", local: "本地模式" }[a.mode || "account"];
  const proxy = isForeign(a) ? (a.proxy ? `已填代理 ${esc(a.proxy)}` : proxyOk(a) ? "跟随系统代理" : "无代理（国外组不可用）") : "国内直连";
  return `<div class="quota-detail-head">${avatarHtml(a, "big")}
      <div><b>${esc(a.nickname)}</b><div class="quota-row-meta">${esc(a.code)} · ${esc(a.platform)} · ${esc(quotaModel(a))}</div></div>
      <div class="quota-row-pct">${a.quotaPercent}<span>%</span></div></div>
    <div class="quota-bar big"><div class="quota-fill fill-${tier}" style="width:${a.quotaPercent}%"></div></div>
    <div class="kv"><span>状态</span><span>${quotaStateOf(a)}${usable(a) ? " · 可派活" : " · 派活会跳过"}</span></div>
    <div class="kv"><span>角色</span><span>${esc(a.role)}</span></div>
    <div class="kv"><span>接入方式</span><span>${mode}</span></div>
    <div class="kv"><span>登录状态</span><span>${esc(a.loginStatus || "待登录")}</span></div>
    <div class="kv"><span>风控</span><span>${a.risk ? esc(a.risk) : "无标记"}</span></div>
    <div class="kv"><span>代理</span><span>${proxy}</span></div>
    <div class="quota-detail-edit"><label>调额度
      <span class="quota-input-row"><input type="range" data-op="q-range" min="0" max="100" value="${a.quotaPercent}">
      <input type="number" data-op="q-num" min="0" max="100" value="${a.quotaPercent}">%</span></label></div>
    <div class="quota-detail-ops">
      <button class="primary" data-op="q-dm">私聊</button>
      <button data-op="q-avatar">换头像</button>
      <button data-op="q-pin">${isPinned("accounts", a.id) ? "取消置顶" : "置顶"}</button>
      <button data-op="q-toggle">${a.disabled ? "启用" : "停用"}</button>
    </div>`;
}
function renderQuota() {
  const accs = [...state.accounts];
  const avg = accs.length ? Math.round(accs.reduce((t, a) => t + a.quotaPercent, 0) / accs.length) : 0;
  const urgent = accs.filter((a) => !a.disabled && a.quotaPercent < quotaThreshold()).length;
  $("#quota-stats").innerHTML = [["账号", accs.length], ["可用", accs.filter(usable).length],
    ["平均额度", avg + "%"], [`告急（<${quotaThreshold()}%）`, urgent]]
    .map(([k, v]) => `<div class="quota-stat"><b>${v}</b><span>${k}</span></div>`).join("");
  const q = quotaQuery.trim().toLowerCase();
  let list = accs.filter((a) => {
    if (quotaFilter === "usable" && !usable(a)) return false;
    if (quotaFilter === "urgent" && (a.disabled || a.quotaPercent >= quotaThreshold())) return false;
    if (quotaFilter === "empty" && a.quotaPercent > 0) return false;
    if (quotaFilter === "offline" && !(a.disabled || loggedOut(a))) return false;
    return !q || `${a.nickname} ${a.code} ${a.platform} ${quotaModel(a)} ${a.role}`.toLowerCase().includes(q);
  });
  let html = "";
  if (!accs.length) html = `<p class="hint quota-empty">号池为空。点右上角「账号管理」添加第一个 AI 账号。</p>`;
  else if (!list.length) html = `<p class="hint quota-empty">没有符合筛选的账号，换个关键词或状态试试。</p>`;
  else if (quotaSort === "platform" || quotaSort === "role") {
    const key = quotaSort === "platform" ? "platform" : "role", groups = {};
    for (const a of list) (groups[a[key]] ||= []).push(a);
    html = Object.entries(groups).sort((x, y) => x[0].localeCompare(y[0], "zh"))
      .map(([name, g]) => `<h3 class="quota-group-title">${esc(name)}（${g.length} 个号）</h3>` +
        pinFirst("accounts", g.sort((a, b) => b.quotaPercent - a.quotaPercent), (a) => a.id).map(quotaRow).join("")).join("");
  } else {
    html = pinFirst("accounts", list.sort((a, b) => quotaSort === "percent-asc"
      ? a.quotaPercent - b.quotaPercent : b.quotaPercent - a.quotaPercent), (a) => a.id).map(quotaRow).join("");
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
    const range = detail.querySelector('[data-op="q-range"]'), num = detail.querySelector('[data-op="q-num"]');
    const apply = (v) => { setQuotaPercent(sel, v); saveState(); renderQuota(); refreshTree(); renderChannels(); window.WorkbenchV2?.checkQuotaAlerts?.(); };
    range.oninput = () => { num.value = range.value;
      detail.querySelector(".quota-row-pct").innerHTML = `${range.value}<span>%</span>`;
      detail.querySelector(".quota-fill").style.width = range.value + "%"; };
    range.onchange = () => apply(range.value);
    num.onchange = () => apply(num.value);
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
say("all", "", "欢迎来到多AI智能工作台 v" + VERSION + "。点「发布演示任务」看完整分工流程。", { sys: true });
