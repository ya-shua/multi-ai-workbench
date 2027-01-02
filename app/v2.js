// 多AI智能工作台 v0.3.0 新增模块：定时/模板/天梯/教程/看板/账本/文件/记忆/插件/手机/通知等
// 桌面端功能状态以真实实现为准；未接入的模块明确禁用，不生成模拟业务数据。
// 新手引导消除开关：给用户验收的预览版永远保留引导入口与标记（false=不消除，
// 启动次数/完成引导/发出首个任务都不消除）；上传 Git 正式版时改 true，才启用消除条件。
const GUIDE_DISMISS_ENABLED = false;
(function () {
"use strict";
const $2 = (s) => document.querySelector(s);
const localDateStr = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const todayStr = () => localDateStr(); // 本地时区日期（勿用 toISOString，凌晨会差一天）

// ---------- 状态扩展与迁移 ----------
function defaults() {
  return {
    settings: { followProxy: false, proxyDetected: false, proxyAddr: "",
      privacy: false, lang: "zh", safety: "balanced", offline: false, lastExport: 0, launches: 0, quotaAlertThreshold: 20,
      signinMethod: "browser", phoneReminderEnabled: false, phoneReminderTime: "08:30",
      updateSourceUrl: "https://raw.githubusercontent.com/ya-shua/multi-ai-workbench/main/version.json",
      autoCheckUpdate: true, lastUpdateCheck: 0, dismissedUpdateVersion: "" },
    guide: { done: false, step: 0, firstTask: false },
    schedule: { signinEnabled: false, signinTime: "08:30", dispatchEnabled: false,
      dispatchTime: "09:00", dispatchText: "整理今天的热点选题，监工汇总汇报", log: [], signedDays: {},
      makeupEnabled: true, lastAutoSigninDate: "", lastAutoDispatchDate: "", lastReminderDate: "" },
    tutorialDone: {}, favorites: [], board: [], quotaLedger: [], ledgerLog: [], notifications: [], files: [],
    memory: {}, adapters: [], offlineQueue: [], appliedTemplate: null, customTemplates: [], phonePaired: false, quotaAlerted: {},
    devices: { pcOnline: true, phoneOnline: false, lockOwner: null, lockAt: 0 },
    signinHistory: null, signinQueue: [],
  };
}
const D = defaults();
for (const k of Object.keys(D)) if (state[k] === undefined) state[k] = D[k];
for (const k of Object.keys(D.settings)) if (state.settings[k] === undefined) state.settings[k] = D.settings[k];
for (const k of Object.keys(D.schedule)) if (state.schedule[k] === undefined) state.schedule[k] = D.schedule[k];
if (!Array.isArray(state.adapters)) state.adapters = [];
state.devices ||= D.devices;
for (const k of Object.keys(D.devices)) if (state.devices[k] === undefined) state.devices[k] = D.devices[k];
state.signinQueue ||= [];
if (!Array.isArray(state.customTemplates)) state.customTemplates = [];
if (!Array.isArray(state.signinHistory)) {
  state.signinHistory = [];
} else {
  // 清除旧版本生成的演示签到记录（accountId 为空）；只保留可追溯到真实账号的执行记录。
  state.signinHistory = state.signinHistory.filter((item) => item && item.accountId);
}
for (const a of state.accounts) {
  a.mode ||= a.apiKey ? "key" : (a.platform.includes("Ollama") ? "local" : "account");
  a.loginStatus = a.mode === "key" ? "Key已配置（需测试）" : a.mode === "local" ? "本地待测试" : "未验证登录";
  a.modelName ||= ""; a.risk ||= ""; a.avatarId ||= ""; a.avatarCustom ||= ""; delete a.health;
}
// 清除旧版本已知的演示内容。此前签到/额度到账完全由前端模拟，不能继续冒充真实历史。
if (!state.realDataCleanupV1) {
  state.signinHistory = [];
  state.schedule.signedDays = {};
  state.schedule.log = [];
  state.schedule.lastAutoSigninDate = "";
  state.schedule.signinEnabled = false;
  state.settings.phoneReminderEnabled = false;
  state.settings.followProxy = false;
  state.settings.proxyDetected = false;
  state.settings.proxyAddr = "";
  state.phonePaired = false;
  state.devices.phoneOnline = false;
  state.quotaLedger = [];
  state.board = (state.board || []).filter((item) => !["b1", "b2", "b3", "b4"].includes(item.id));
  state.files = (state.files || []).filter((item) => !["f1", "f2"].includes(item.id));
  state.notifications = (state.notifications || []).filter((item) => item.id !== "n1");
  state.realDataCleanupV1 = true;
}
state.settings.launches = (state.settings.launches || 0) + 1;
saveState();

function notify(text, opts = {}) {
  state.notifications.unshift({ id: "n" + Date.now(), text, ts: Date.now(), read: false });
  state.notifications = state.notifications.slice(0, 50); saveState(); syncNotifyDot();
  if (opts.silent) return; // 静默：只进通知中心，不弹 toast 打扰
  const t = document.createElement("div"); t.className = "toast"; t.textContent = text;
  document.body.appendChild(t); setTimeout(() => t.remove(), 4200);
}
function syncNotifyDot() {
  const dot = $2("#notify-dot");
  if (dot) dot.hidden = !state.notifications.some((n) => !n.read);
}
// 额度低提醒：低于阈值通知一次并标红；恢复到阈值以上自动消除（签到/手动调高均可）
function checkQuotaAlerts(opts = {}) { /* 无真实额度来源，不提醒假百分比 */ }
function download(name, content, type = "text/plain;charset=utf-8") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// v0.3.0 统一页头：标题 + 一句话说明 + 主操作
const pageHead = (title, sub, actions = "") => `<header class="page-head">
  <div class="page-head-text"><h1 class="page-title">${title}</h1><p class="page-sub">${sub}</p></div>
  ${actions ? `<div class="page-actions">${actions}</div>` : ""}</header>`;
const sectionTitle = (t, note = "") => `<div class="section-title"><h2>${t}</h2>${note ? `<span>${note}</span>` : ""}</div>`;

const switchHtml = (id, on, disabled = false) => `<label class="switch"><input type="checkbox" id="${id}" ${on ? "checked" : ""} ${disabled ? "disabled" : ""}><i></i></label>`;

// ---------- 数据：模板 / 天梯 / 教程 / 适配器 ----------
const TEMPLATES = [
  { id: "video", name: "视频制作", desc: "选题到成片全流程，适合短视频账号日常更新。",
    cn: [["选题组","豆包","豆包 2.2 Pro","追热点出选题","中文热点语感好、速度快"],
         ["文案组","豆包","豆包 2.2 Pro","写口播文案","口语化中文强，适合口播"],
         ["脚本组","DeepSeek","DeepSeek V4 深度思考版","脚本结构与逻辑","深度推理排结构、埋反转"],
         ["资料组","Kimi","Kimi K2","查资料核事实","长文本整合核对出处"],
         ["评审组","通义","通义千问 Qwen3 Max","挑毛病把关","换平台评审，不护短"]],
    global: [["选题组","Grok","Grok 4.1","追实时热点","国外实时信息最快"],
             ["文案组","豆包","豆包 2.2 Pro","写中文口播文案","中文口播语感国内模型更地道"],
             ["脚本组","DeepSeek","DeepSeek V4 深度思考版","脚本结构与逻辑","适合复杂逻辑与代码推理，具体表现以实测为准"],
             ["分镜组","GPT","GPT-5.2","分镜与画面","画面理解与生成强"],
             ["资料组","Kimi","Kimi K2","长资料整合核事实","适合长文本整理，连接情况以实际网络为准"],
             ["评审组","Claude","Claude Sonnet 4.5","评审把关","文案判断细，换平台不护短"]] },
  { id: "code", name: "代码编写", desc: "需求、开发、测试、评审一条龙。",
    cn: [["需求组","Kimi","Kimi K2","拆需求读文档","长文档一次读完"],
         ["前端组","通义","通义千问 Qwen3 Max","页面与样式","前端代码均衡"],
         ["后端组","DeepSeek","DeepSeek V4 深度思考版","接口与逻辑","推理与代码强"],
         ["测试组","智谱","智谱 GLM-4.6","边界与用例","工具调用稳，适合列用例"],
         ["评审组","DeepSeek","DeepSeek V4 通用版","代码评审","换档位评审，省额度"]],
    global: [["需求组","Gemini","Gemini 3 Pro","拆需求","长上下文读整仓文档"],
             ["前端组","GPT","GPT-5.2","前端开发","前端与视觉理解强"],
             ["后端组","DeepSeek","DeepSeek V4 深度思考版","接口与逻辑","代码推理强、免费政策以平台当前页面为准"],
             ["测试组","智谱","智谱 GLM-4.6","边界与用例","适合批量列测试用例，连接情况以实际网络为准"],
             ["评审组","Claude","Claude Sonnet 4.5","代码评审","评审细致，换平台不护短"]] },
  { id: "plugin", name: "插件创造", desc: "给工作台自己造平台适配器，自产自销。",
    cn: [["调研组","Kimi","Kimi K2","调研平台规则","长文档整理规则"],
         ["设计组","DeepSeek","DeepSeek V4 深度思考版","接口设计","推理排接口结构"],
         ["开发组","通义","通义千问 Qwen3 Max","写适配器代码","代码均衡"],
         ["文档组","豆包","豆包 2.2 Pro","写使用文档","中文说明口语化"]],
    global: [["调研组","Gemini","Gemini 3 Pro","调研国外平台","国外资料覆盖全"],
             ["设计组","Claude","Claude Sonnet 4.5","接口设计","设计判断细"],
             ["开发组","DeepSeek","DeepSeek V4 深度思考版","写适配器代码","适合代码推理，具体表现以实测为准"],
             ["文档组","豆包","豆包 2.2 Pro","写中文使用文档","中文文档国内模型更顺"]] },
  { id: "study", name: "学习研究", desc: "资料、讲解、出题，备考与自学。",
    cn: [["资料组","Kimi","Kimi K2","整理资料","长文本归纳"],
         ["讲解组","DeepSeek","DeepSeek V4 深度思考版","讲清概念","推理拆解概念"],
         ["出题组","智谱","智谱 GLM-4.6","出练习题","出题格式稳"],
         ["答疑组","豆包","豆包 2.2 Pro","口语化答疑","说话像真人，好懂"]],
    global: [["资料组","Gemini","Gemini 3 Pro","整理国外资料","长文本与多模态"],
             ["讲解组","Claude","Claude Sonnet 4.5","讲清概念","讲解细腻"],
             ["出题组","DeepSeek","DeepSeek V4 通用版","出练习题","出题格式灵活，具体表现以实测为准"],
             ["答疑组","豆包","豆包 2.2 Pro","中文口语化答疑","中文答疑更地道"]] },
  { id: "office", name: "日常办公", desc: "写作、表格、翻译，普通用户最常用。",
    cn: [["写作组","豆包","豆包 2.2 Pro","通知与文案","中文文案顺"],
         ["记忆组","Today AI","Today AI 国内版 · 个人智能体","长期记忆与早晚简报","记住偏好并主动提醒，适合当日常管家"],
         ["表格组","通义","通义千问 Qwen3 Plus","表格处理","快且省额度"],
         ["翻译组","DeepSeek","DeepSeek V4 通用版","翻译校对","翻译均衡"]],
    global: [["写作组","Claude","Claude Sonnet 4.5","英文写作润色","英文文笔强"],
             ["中文组","豆包","豆包 2.2 Pro","中文通知文案","中文语感国内模型占优"],
             ["记忆组","Today AI","Today AI 国内版 · 个人智能体","长期记忆与早晚简报","连接能力与功能以服务商实际提供为准"],
             ["表格组","GPT","GPT-5.2 mini","表格处理","快、省额度"],
             ["翻译组","DeepSeek","DeepSeek V4 通用版","中英翻译校对","适合双语校对，具体表现以实测为准"]] },
  { id: "blank", name: "空白模板", desc: "从零自己搭组织。", cn: [], global: [] },
];
// 综合评分示例（公开榜单量级整理，非官方精确分数，待定期更新）
// 实时榜单数据源尚未接入；不再展示手工编造的分数、免费标签或排名。
const LADDER = [];

// ---------- 定时任务中心 ----------
const SAFETY = { conservative: { label: "保守", gap: [8, 15], skip: 0.18 },
  balanced: { label: "均衡", gap: [3, 8], skip: 0.08 }, aggressive: { label: "激进", gap: [0.5, 2], skip: 0.02 } };
// 自动签到未接入真实平台适配器：只保留明确的禁用状态，不保留旧版模拟执行器。
async function runSignin(manual, opts = {}) {
  notify("自动签到暂不可用：当前版本没有经过验证的平台签到接口。请打开平台官网手动查看，本软件不会伪造签到成功或额度到账。", { silent: !!opts.silent });
  return false;
}
function signinProgressHtml() {
  return '<div class="signin-progress"><b>自动签到未接入</b><p class="hint">当前没有真实签到执行器，不显示已签数量、成功率或预计到账。</p></div>';
}
function failuresHtml() {
  return '<p class="hint">真实签到功能尚未开放；没有执行记录，不代表平台没有失败。</p>';
}
function weeklyReportHtml() {
  return '<div class="hint">暂无真实签到数据。接入平台适配器并完成真实签到后，这里才会显示周报。</div>';
}
function devicesHtml() {
  return '<div class="device-row"><div class="device-card"><b>电脑端</b><span>当前应用运行中</span></div><div class="device-card"><b>手机端</b><span>远程联动尚未接入</span></div><div class="device-card"><b>签到</b><span>未接入真实平台适配器</span></div></div>';
}
function bindSigninOps(root) { /* 当前没有可执行的签到操作 */ }
function updateSigninUI() {
  document.querySelectorAll(".signin-progress-slot").forEach((el) => { el.innerHTML = signinProgressHtml(); });
  document.querySelectorAll(".signin-failures-slot").forEach((el) => { el.innerHTML = failuresHtml(); });
  document.querySelectorAll(".devices-slot").forEach((el) => { el.innerHTML = devicesHtml(); });
  const mini = $2("#signin-mini"); if (mini) mini.hidden = true;
}
function refreshSigninViews() {
  if (!$2("#schedule-view").hidden) renderSchedule();
  if (!$2("#phone-view").hidden) renderPhoneApp();
  updateSigninUI();
}

function renderScheduleLog() {
  const el = $2("#schedule-log"); if (el) el.textContent = state.schedule.log.slice(0, 60).join("\n") || "暂无执行记录。";
}
function calendarHtml() {
  const now = new Date(), y = now.getFullYear(), m = now.getMonth();
  const first = new Date(y, m, 1).getDay(), days = new Date(y, m + 1, 0).getDate();
  let h = `<div class="cal">` + "日一二三四五六".split("").map((d) => `<div><b>${d}</b></div>`).join("");
  for (let i = 0; i < first; i++) h += "<div></div>";
  for (let d = 1; d <= days; d++) {
    const key = `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    h += `<div class="${state.schedule.signedDays[key] ? "signed" : ""} ${d === now.getDate() ? "today" : ""}">${d}${state.schedule.signedDays[key] ? " ✓" : ""}</div>`;
  }
  return h + "</div>";
}
function renderSchedule() {
  const s = state.schedule;
  const method = "browser";
  $2("#schedule-view").innerHTML = `
    ${pageHead("定时", "定时派活可以使用；真实平台签到尚未接入，因此不会生成签到任务或虚假记录。", `<button class="primary" id="btn-signin-now" disabled>签到暂不可用</button>`)}
    ${sectionTitle("自动签到", "暂未接入真实平台接口")}
    <div class="v2-grid">
      <div class="v2-card"><h3>每日自动签到</h3>
        <div class="kv"><span>自动签到</span>${switchHtml("sw-signin", false, true)}</div>
        <div class="kv"><span>签到时间</span><input type="time" id="signin-time" class="v2-input" value="${s.signinTime}" disabled></div>
        <div class="kv"><span>错过自动补签</span>${switchHtml("sw-makeup", false, true)}</div>
        <div class="countdown" id="signin-countdown">真实签到适配器尚未接入，不会自动执行。</div>
        <div class="signin-progress-slot"></div>
        <div class="v2-row"><button class="btn-text" id="btn-signin-test" disabled>签到测试暂不可用</button>
        <button class="btn-text" id="btn-goto-phone">查看手机联动状态</button></div>
        <p class="hint">自动签到、补签和托盘签到均未实现；不会模拟浏览器点击或增加额度。</p></div>
      <div class="v2-card"><h3>签到方式</h3>
        <label class="method-card ${method === "browser" ? "sel" : ""}"><input type="radio" name="signin-method" value="browser" disabled ${method === "browser" ? "checked" : ""}>
          <span><b>内置浏览器签到（未接入）</b><br><small>目前没有平台专用适配器。</small></span></label>
        <label class="method-card ${method === "request" ? "sel" : ""}"><input type="radio" name="signin-method" value="request" disabled ${method === "request" ? "checked" : ""}>
          <span><b>请求签到（未接入）</b><br><small>未实现，不会发送伪造请求。</small></span></label>
        <div class="kv"><span>安全档位</span><span>${SAFETY[state.settings.safety].label}（设置里调）</span></div>
        <div id="browser-stage"><p class="hint">暂无真实签到执行器。</p></div></div>
      <div class="v2-card"><h3>双端在线与签到锁</h3><div class="devices-slot"></div>
        <p class="hint">手机配对与双端接管尚未实现。</p></div>
      <div class="v2-card"><h3>定时派活</h3>
        <div class="kv"><span>开关</span>${switchHtml("sw-dispatch", s.dispatchEnabled)}</div>
        <div class="kv"><span>时间</span><input type="time" id="dispatch-time" class="v2-input" value="${s.dispatchTime}"></div>
        <textarea class="v2-input" id="dispatch-text">${esc(s.dispatchText)}</textarea>
        <div class="v2-row"><button id="btn-dispatch-now">立即派活</button></div></div>
    </div>
    ${sectionTitle("记录", "失败处理 · 周报 · 日历 · 执行记录")}
    <div class="v2-grid">
      <div class="v2-card"><h3>签到失败处理</h3><div class="signin-failures-slot"></div></div>
      <div class="v2-card"><h3>签到历史周报</h3>${weeklyReportHtml()}</div>
      <div class="v2-card"><h3>签到日历（本月）</h3>${calendarHtml()}</div>
      <div class="v2-card"><h3>执行记录</h3><div class="log-list" id="schedule-log"></div></div>
    </div>`;
  renderScheduleLog(); updateSigninUI();
  document.querySelectorAll("[name=signin-method]").forEach((r) => r.onchange = () => {
    state.settings.signinMethod = r.value; saveState();
    notify("真实平台签到尚未接入，当前不能切换签到方式。");
    renderSchedule();
  });
  $2("#btn-signin-now").onclick = () => notify("真实平台签到尚未接入，当前不可执行。");
  $2("#btn-goto-phone").onclick = () => gotoView("phone");
  $2("#sw-signin").onchange = () => { s.signinEnabled = false; saveState(); notify("真实平台签到尚未接入，暂不能开启。"); };
  $2("#signin-time").onchange = (e) => { s.signinTime = e.target.value; if (s.lastAutoSigninDate === todayStr() && !s.signedDays[todayStr()]) s.lastAutoSigninDate = ""; saveState(); updateCountdown(); checkTimers(); };
  $2("#sw-makeup").onchange = (e) => { s.makeupEnabled = e.target.checked; saveState(); updateCountdown(); checkTimers(); };
  $2("#btn-signin-test").onclick = () => {
    notify("真实平台签到尚未接入，测试不会执行。"); return;
    return;
  };
  updateCountdown();
  $2("#sw-dispatch").onchange = (e) => { s.dispatchEnabled = e.target.checked;
    if (s.dispatchEnabled && new Date() >= timeToday(s.dispatchTime)) s.lastAutoDispatchDate = todayStr(); // 过了点才开，明天再触发
    saveState(); };
  $2("#dispatch-time").onchange = (e) => { s.dispatchTime = e.target.value;
    if (new Date() >= timeToday(s.dispatchTime)) s.lastAutoDispatchDate = todayStr(); saveState(); };
  $2("#dispatch-text").onchange = (e) => { s.dispatchText = e.target.value; saveState(); };
  $2("#btn-dispatch-now").onclick = () => { gotoView("chat"); submitTask(s.dispatchText); };
}

// ---------- 手机端：一键签到 / 进度 / 通知栏 / 提醒 / 派活 ----------
let phoneSwitchedOut = false;
function renderPhoneApp() {
  $2("#phone-view").innerHTML = `
    ${pageHead("手机联动", "手机远程配对、手机派活和推送尚未接入。当前没有真实手机连接。")}
    <div class="v2-card">
      <h3>尚未开放</h3>
      <p>本版本不生成配对二维码、不显示虚构在线状态，也不会模拟手机发送任务。</p>
      <p class="hint">电脑端群聊和定时派活可正常使用；手机联动将在真实本地服务和配对验证完成后开放。</p>
    </div>`;
}
// ---------- 工作模板（官方国内外版 + 我的自定义模板） ----------
// 自定义模板数据：{id,name,desc,type:"cn|global|mixed",custom:true,positions:[
//   {path:"研发部/前端组",platform,model,job,why,leader,accountId?}]}
// path 用 / 分子组（大部门套小部门）；leader 标记该位置账号为所在组组长，
// 不标则默认组内第一个成员当组长；父部门无直属成员时由子组组长兼任统计上报。
let tplRegion = "cn";
const TPL_TYPES = { cn: "国内版", global: "国外版", mixed: "中外混搭" };
const TPL_PLATFORMS = ["豆包","DeepSeek","Kimi","通义","智谱","硅基流动","Today AI","Ollama","Muse","GPT","Gemini","Grok","Claude"];
const tplUid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const cleanStr = (v, max = 80) => String(v ?? "").trim().slice(0, max);
function normalizeTplPos(p) {
  if (!p || typeof p !== "object") return null;
  const path = cleanStr(p.path || p.group, 60).split("/").map((x) => x.trim()).filter(Boolean).slice(0, 4).join("/");
  if (!path) return null;
  return { path, platform: cleanStr(p.platform, 30), model: cleanStr(p.model, 60),
    job: cleanStr(p.job, 60), why: cleanStr(p.why, 120), leader: !!p.leader,
    accountId: typeof p.accountId === "string" && p.accountId ? p.accountId : null };
}
function normalizeCustomTemplate(t) {
  if (!t || typeof t !== "object") return null;
  const name = cleanStr(t.name, 40); if (!name) return null;
  const positions = (Array.isArray(t.positions) ? t.positions : []).slice(0, 60).map(normalizeTplPos).filter(Boolean);
  return { id: cleanStr(t.id, 60) || tplUid("ct-"), name, desc: cleanStr(t.desc, 160),
    type: TPL_TYPES[t.type] ? t.type : (t.region === "global" ? "global" : "cn"),
    custom: true, positions, updatedAt: Number(t.updatedAt) || Date.now() };
}
state.customTemplates = state.customTemplates.map(normalizeCustomTemplate).filter(Boolean);
const recipeToPositions = (recipe) => recipe.map(([group, platform, model, job, why]) =>
  ({ path: group, platform, model, job, why, leader: true, accountId: null }));

// 按位置配方建组织树并分配账号（官方/自定义共用）；返回缺号清单
function applyPositions(meta, rawPositions) {
  const positionsIn = rawPositions.map(normalizeTplPos).filter(Boolean);
  const used = new Set(state.org.leaderId ? [state.org.leaderId] : []); // 监工不兼任组员
  const missing = [], positions = [], nodeByPath = new Map(), roots = [];
  const ensureNode = (path) => {
    if (nodeByPath.has(path)) return nodeByPath.get(path);
    const parts = path.split("/"), name = parts[parts.length - 1];
    const node = { id: tplUid("g-tpl-"), name, leaderId: null, memberIds: [], children: [] };
    nodeByPath.set(path, node);
    if (parts.length > 1) ensureNode(parts.slice(0, -1).join("/")).children.push(node);
    else roots.push(node);
    return node;
  };
  positionsIn.forEach((p) => {
    const node = ensureNode(p.path);
    let acc = null, substitute = false;
    if (p.accountId && byId(p.accountId)) acc = byId(p.accountId); // 存为模板时绑定的账号优先（可一人多岗）
    if (!acc && p.platform) acc = state.accounts.find((a) => a.platform === p.platform && !used.has(a.id) && usable(a));
    if (!acc && p.platform) { acc = state.accounts.find((a) => !used.has(a.id) && usable(a)); substitute = !!acc; }
    if (!acc && p.platform) acc = state.accounts.find((a) => a.platform === p.platform && !used.has(a.id));
    if (acc) {
      used.add(acc.id);
      if (!node.memberIds.includes(acc.id)) node.memberIds.push(acc.id);
      if (p.leader && !node.leaderId) node.leaderId = acc.id;
    } else if (p.platform) missing.push(`${p.platform} ${p.model}（${p.path}）`);
    positions.push({ ...p, group: p.path, nodeId: node.id, accountId: acc ? acc.id : null, substitute });
  });
  const fillLeader = (node) => {
    node.children.forEach(fillLeader);
    if (!node.leaderId) node.leaderId = node.memberIds[0] ||
      (node.children.find((c) => c.leaderId) || {}).leaderId || null;
  };
  roots.forEach(fillLeader);
  state.org = { id: "root", name: "监工（头）", leaderId: state.org.leaderId, memberIds: [], children: roots };
  state.appliedTemplate = { id: meta.id, name: meta.name, region: meta.type === "cn" ? "cn" : "global",
    type: meta.type, custom: !!meta.custom, positions };
  saveState(); refreshAll();
  notify(`模板「${meta.name}·${TPL_TYPES[meta.type] || meta.type}」已套用。` +
    (missing.length ? `还缺账号：${missing.join("、")}，去教程注册补齐。` : "账号已按配方分配，可在下方换账号。"));
  render("templates");
}
function applyTemplate(tpl) {
  applyPositions({ id: tpl.id, name: tpl.name, type: tplRegion, custom: false }, recipeToPositions(tpl[tplRegion]));
}
function applyCustomTemplate(tpl) {
  applyPositions({ id: tpl.id, name: tpl.name, type: tpl.type, custom: true }, tpl.positions);
}
// 从当前组织生成位置配方（组路径/成员平台型号/组长标记都保留）
function positionsFromOrg() {
  const out = [];
  const walk = (node, prefix) => {
    const path = prefix ? `${prefix}/${node.name}` : node.name;
    const members = [...new Set([...(node.memberIds || []),
      ...(node.leaderId && !(node.memberIds || []).includes(node.leaderId) && prefix !== null ? [node.leaderId] : [])])];
    if (!members.length && !(node.children || []).length)
      out.push({ path, platform: "", model: "", job: "空组，待加成员", why: "从当前组织保存", leader: false, accountId: null });
    members.forEach((id) => {
      const a = byId(id); if (!a) return;
      out.push({ path, platform: a.platform, model: quotaModel(a), job: a.role || "成员",
        why: "从当前组织保存", leader: node.leaderId === id, accountId: id });
    });
    (node.children || []).forEach((c) => walk(c, path));
  };
  (state.org.children || []).forEach((c) => walk(c, ""));
  return out;
}
// ---------- 自定义模板编辑器 ----------
function openTemplateEditor(draft, onSave) {
  const dlg = document.createElement("dialog"); dlg.className = "tpl-editor";
  const rowHtml = (p) => `<div class="tpl-row" data-account="${esc(p.accountId || "")}">
    <input class="v2-input" data-f="path" placeholder="组/子组，如 研发部/前端组" value="${esc(p.path || "")}">
    <input class="v2-input" data-f="platform" list="tpl-platforms" placeholder="平台" value="${esc(p.platform || "")}">
    <input class="v2-input" data-f="model" placeholder="具体型号" value="${esc(p.model || "")}">
    <input class="v2-input" data-f="job" placeholder="干什么" value="${esc(p.job || "")}">
    <input class="v2-input" data-f="why" placeholder="为什么这样配（可选）" value="${esc(p.why || "")}">
    <label class="tpl-leader"><input type="checkbox" data-f="leader" ${p.leader ? "checked" : ""}>组长</label>
    <span class="tpl-row-ops"><button type="button" data-op="up" title="上移">↑</button><button type="button" data-op="down" title="下移">↓</button><button type="button" data-op="del" title="删除此行">✕</button></span>
  </div>`;
  dlg.innerHTML = `<h2>${draft.id ? "编辑" : "新建"}自定义模板</h2>
    <p class="hint">组路径用 / 分子组，如「研发部/前端组」；勾「组长」的位置账号当该组组长（负责统计上报），不勾默认组内第一个成员。平台留空表示空缺位置。</p>
    <div class="tpl-meta">
      <label>模板名称<input id="tpl-name" class="v2-input" value="${esc(draft.name || "")}" placeholder="如 我的视频团队"></label>
      <label>类型<select id="tpl-type" class="v2-input">
        ${Object.entries(TPL_TYPES).map(([v, t]) => `<option value="${v}" ${draft.type === v ? "selected" : ""}>${t}</option>`).join("")}
      </select></label>
      <label class="tpl-desc">说明<input id="tpl-desc" class="v2-input" value="${esc(draft.desc || "")}" placeholder="这个模板适合干什么"></label>
    </div>
    <datalist id="tpl-platforms">${TPL_PLATFORMS.map((p) => `<option value="${p}">`).join("")}</datalist>
    <div class="tpl-row tpl-row-head"><span>组 / 子组</span><span>平台</span><span>具体型号</span><span>干什么</span><span>为什么这样配</span><span>组长</span><span></span></div>
    <div id="tpl-rows">${(draft.positions.length ? draft.positions : [{ path: "文案组", platform: "豆包", model: "豆包 2.2 Pro", job: "写文案", why: "", leader: true }]).map(rowHtml).join("")}</div>
    <div class="row"><button id="tpl-add-row">＋ 加一个位置</button>
      <span style="flex:1"></span><button id="tpl-cancel">取消</button><button id="tpl-save" class="primary">保存模板</button></div>`;
  document.body.appendChild(dlg); dlg.showModal();
  const rowsEl = dlg.querySelector("#tpl-rows");
  const bindRow = (row) => row.querySelectorAll("[data-op]").forEach((b) => b.onclick = () => {
    if (b.dataset.op === "del") { if (rowsEl.children.length > 1) row.remove(); else notify("至少留一个位置。"); }
    if (b.dataset.op === "up" && row.previousElementSibling) rowsEl.insertBefore(row, row.previousElementSibling);
    if (b.dataset.op === "down" && row.nextElementSibling) rowsEl.insertBefore(row.nextElementSibling, row);
  });
  rowsEl.querySelectorAll(".tpl-row").forEach(bindRow);
  dlg.querySelector("#tpl-add-row").onclick = () => {
    const div = document.createElement("div"); div.innerHTML = rowHtml({ path: "", platform: "", model: "", job: "", why: "" });
    const row = div.firstElementChild; rowsEl.appendChild(row); bindRow(row);
    row.querySelector('[data-f="path"]').focus();
  };
  const close = () => { dlg.close(); dlg.remove(); };
  dlg.querySelector("#tpl-cancel").onclick = close;
  dlg.querySelector("#tpl-save").onclick = () => {
    const name = dlg.querySelector("#tpl-name").value.trim();
    if (!name) { alert("模板名称不能为空。"); return; }
    const positions = [...rowsEl.querySelectorAll(".tpl-row")].map((row) => {
      const get = (f) => row.querySelector(`[data-f="${f}"]`);
      return normalizeTplPos({ path: get("path").value, platform: get("platform").value,
        model: get("model").value, job: get("job").value, why: get("why").value,
        leader: get("leader").checked, accountId: row.dataset.account || null });
    }).filter(Boolean);
    if (!positions.length) { alert("至少填一个位置（组名必填）。"); return; }
    const tooDeep = [...rowsEl.querySelectorAll('[data-f="path"]')].some((i) =>
      i.value.split("/").map((x) => x.trim()).filter(Boolean).length > 4);
    if (tooDeep) { alert("组路径最多 4 层（如 部门/组/子组/小组），层级太深汇报链太长。"); return; }
    close();
    onSave({ id: draft.id || tplUid("ct-"), name, desc: dlg.querySelector("#tpl-desc").value.trim(),
      type: dlg.querySelector("#tpl-type").value, custom: true, positions, updatedAt: Date.now() });
  };
}
function saveCustomTemplate(tpl, msg) {
  const clean = normalizeCustomTemplate(tpl); if (!clean) { alert("模板无效。"); return null; }
  const i = state.customTemplates.findIndex((t) => t.id === clean.id);
  if (i >= 0) state.customTemplates[i] = clean; else state.customTemplates.unshift(clean);
  saveState(); renderTemplates();
  notify(msg || `自定义模板「${clean.name}」已保存到我的模板。`);
  return clean;
}
const uniqueTplName = (name) => {
  let n = name, i = 2;
  while (state.customTemplates.some((t) => t.name === n)) n = `${name} ${i++}`;
  return n;
};
// 分享码：新格式带完整模板定义；导入兼容旧格式（只有 positions）
function exportTemplateCode(tpl) {
  const payload = { kind: "multi-ai-workbench-template", version: 2, template: tpl };
  const code = btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
  download(`模板分享码-${tpl.name}.txt`, code);
  notify(`模板「${tpl.name}」分享码已导出，可发给别人导入到他的「我的模板」。`);
}
function importTemplateCode() {
  const code = prompt("粘贴模板分享码"); if (!code) return;
  try {
    const data = JSON.parse(decodeURIComponent(escape(atob(code.trim()))));
    let tpl = null;
    if (data && data.template) tpl = normalizeCustomTemplate(data.template);
    else if (data && Array.isArray(data.positions)) // 旧版分享码兼容
      tpl = normalizeCustomTemplate({ name: data.name || "导入的模板", desc: "由旧版分享码导入",
        type: data.region === "global" ? "global" : "cn", positions: data.positions });
    if (!tpl || !tpl.positions.length) throw new Error("bad");
    tpl.id = tplUid("ct-"); tpl.name = uniqueTplName(tpl.name);
    tpl.positions.forEach((p) => { if (p.accountId && !byId(p.accountId)) p.accountId = null; });
    const saved = saveCustomTemplate(tpl, `模板「${tpl.name}」已导入到我的模板，正在套用。`);
    if (saved) applyCustomTemplate(saved);
  } catch (e) { alert("分享码无效。"); }
}
function tplCardHtml(t, custom) {
  const positions = custom ? t.positions : recipeToPositions(t[tplRegion]);
  return `<div class="v2-card"><h3>${esc(t.name)}${custom ? `<span class="tag free">${TPL_TYPES[t.type]}</span>` : ""}</h3><p>${esc(t.desc)}</p>
    ${positions.length ? `<p class="recipe-count">需要 ${positions.filter((p) => p.platform).length} 个账号</p>` +
      positions.map((p) => `<div class="recipe-row"><div class="recipe-main"><b>${esc(p.path)}${p.leader ? " · 组长" : ""}</b><span>${esc(p.platform || "空缺")}${p.model ? " · " + esc(p.model) : ""}</span></div>
        <div class="recipe-why">${esc(p.job)}${p.why ? " — " + esc(p.why) : ""}</div></div>`).join("")
      : `<p>空白组织，自己搭。</p>`}
    <div class="v2-row">
      <button class="primary" ${custom ? `data-ct-apply="${t.id}"` : `data-tpl="${t.id}"`}>套用${custom ? "" : tplRegion === "cn" ? "国内版" : "国外版"}</button>
      ${custom ? `<button data-ct-edit="${t.id}">编辑</button><button data-ct-copy="${t.id}">复制</button>
        <button data-ct-export="${t.id}">导出分享码</button><button data-ct-del="${t.id}">删除</button>`
        : `<button data-tpl-copy="${t.id}">复制为我的</button>`}
    </div></div>`;
}
function renderTemplates() {
  const ap = state.appliedTemplate;
  $2("#templates-view").innerHTML = `
    ${pageHead("模板", "内置参考配方分国内版与国外版；能否连接取决于服务商、账号和网络环境。也可以新建自己的模板，或把当前组织一键存为模板。套用后每个位置可换账号。",
      `<button id="btn-tpl-new" class="primary">＋ 新建模板</button><button id="btn-tpl-save-org">从当前组织存为模板</button><button id="btn-tpl-import">导入分享码</button>`)}
    ${sectionTitle("我的模板", "自定义组织结构与账号配方，可编辑、复制、导出分享")}
    ${state.customTemplates.length
      ? `<div class="v2-grid">${state.customTemplates.map((t) => tplCardHtml(t, true)).join("")}</div>`
      : `<div class="v2-card tpl-empty"><p>还没有自定义模板。</p><p class="hint">点「新建模板」自己搭组和配方，或先套一个官方模板、调好组织后「从当前组织存为模板」。</p>
         <div class="v2-row"><button class="primary" id="btn-tpl-new2">＋ 新建模板</button></div></div>`}
    ${sectionTitle("官方模板", "配方写清平台、具体型号与搭配理由，不写预计消耗")}
    <div class="tabs">
      <button data-region="cn" class="${tplRegion === "cn" ? "active" : ""}">国内版</button>
      <button data-region="global" class="${tplRegion === "global" ? "active" : ""}">国外版（中外混搭）</button>
    </div>
    <div class="v2-grid">${TEMPLATES.map((t) => tplCardHtml(t, false)).join("")}</div>
    ${ap ? `${sectionTitle(`当前模板：${esc(ap.name)}（${TPL_TYPES[ap.type] || (ap.region === "cn" ? "国内版" : "国外版 · 中外混搭")}）`, "每个位置可换账号")}
    <div class="v2-card">${ap.positions.map((p, i) => `
      <div class="kv"><span>${esc(p.path || p.group)} · ${esc(p.platform || "空缺")} · 推荐型号 ${esc(p.model || "未指定")} · ${esc(p.job)}${p.leader ? " · 组长" : ""}${p.substitute ? "（顶替）" : ""}</span>
      <select class="v2-input" data-pos="${i}">
        <option value="">（空缺）</option>
        ${state.accounts.map((a) => `<option value="${a.id}" ${a.id === p.accountId ? "selected" : ""}>${esc(displayName(a))} · ${esc(a.model || "模型未配置")} · ${a.quotaPercent == null ? "用量未获取" : a.quotaPercent + "%（手动）"}</option>`).join("")}
      </select></div>`).join("") || "<p>空白模板，无位置。</p>"}
      <div class="v2-row"><button id="btn-tpl-export-cur">导出当前模板分享码</button></div></div>` : ""}`;
  const view = $2("#templates-view");
  const newTpl = () => openTemplateEditor({ name: "", desc: "", type: "mixed", positions: [] },
    (tpl) => saveCustomTemplate(tpl));
  view.querySelector("#btn-tpl-new").onclick = newTpl;
  const new2 = view.querySelector("#btn-tpl-new2"); if (new2) new2.onclick = newTpl;
  view.querySelector("#btn-tpl-save-org").onclick = () => {
    const positions = positionsFromOrg();
    if (!positions.length) { notify("当前组织还没有组，先套模板或去组织加组，再存为模板。"); return; }
    openTemplateEditor({ name: uniqueTplName("我的组织模板"), desc: "从当前组织保存", type: "mixed", positions },
      (tpl) => saveCustomTemplate(tpl, `当前组织已存为模板「${tpl.name}」。`));
  };
  view.querySelector("#btn-tpl-import").onclick = importTemplateCode;
  view.querySelectorAll("[data-region]").forEach((b) =>
    b.onclick = () => { tplRegion = b.dataset.region; renderTemplates(); });
  view.querySelectorAll("[data-tpl]").forEach((b) =>
    b.onclick = () => applyTemplate(TEMPLATES.find((t) => t.id === b.dataset.tpl)));
  view.querySelectorAll("[data-tpl-copy]").forEach((b) => b.onclick = () => {
    const t = TEMPLATES.find((x) => x.id === b.dataset.tplCopy);
    saveCustomTemplate({ id: tplUid("ct-"), name: uniqueTplName(`${t.name}（我的）`), desc: t.desc,
      type: tplRegion, positions: recipeToPositions(t[tplRegion]) },
      `已复制为我的模板，可点「编辑」改组织和配方。`);
  });
  const byCt = (id) => state.customTemplates.find((t) => t.id === id);
  view.querySelectorAll("[data-ct-apply]").forEach((b) =>
    b.onclick = () => applyCustomTemplate(byCt(b.dataset.ctApply)));
  view.querySelectorAll("[data-ct-edit]").forEach((b) => b.onclick = () => {
    const t = byCt(b.dataset.ctEdit);
    openTemplateEditor(JSON.parse(JSON.stringify(t)), (tpl) => saveCustomTemplate(tpl));
  });
  view.querySelectorAll("[data-ct-copy]").forEach((b) => b.onclick = () => {
    const t = byCt(b.dataset.ctCopy);
    const copyName = uniqueTplName(`${t.name} 副本`);
    saveCustomTemplate({ ...JSON.parse(JSON.stringify(t)), id: tplUid("ct-"), name: copyName },
      `已复制为「${copyName}」。`);
  });
  view.querySelectorAll("[data-ct-export]").forEach((b) =>
    b.onclick = () => exportTemplateCode(byCt(b.dataset.ctExport)));
  view.querySelectorAll("[data-ct-del]").forEach((b) => b.onclick = () => {
    const t = byCt(b.dataset.ctDel);
    if (!confirm(`删除自定义模板「${t.name}」？当前组织不受影响。`)) return;
    state.customTemplates = state.customTemplates.filter((x) => x.id !== t.id);
    saveState(); renderTemplates(); notify(`自定义模板「${t.name}」已删除。`);
  });
  const expCur = view.querySelector("#btn-tpl-export-cur");
  if (expCur) expCur.onclick = () => {
    const fromMine = ap.custom ? byCt(ap.id) : null;
    exportTemplateCode(fromMine || { name: ap.name, desc: "由当前套用模板导出", type: ap.type || ap.region,
      custom: true, positions: ap.positions });
  };
  view.querySelectorAll("[data-pos]").forEach((sel) => sel.onchange = () => {
    const p = ap.positions[Number(sel.dataset.pos)];
    p.accountId = sel.value || null; p.substitute = false;
    const hit = findNode(p.nodeId);
    if (hit) {
      hit.node.memberIds = [...new Set([...(hit.node.memberIds || []).filter((id) =>
        ap.positions.some((x) => x.nodeId === p.nodeId && x.accountId === id && x !== p)),
        ...(sel.value ? [sel.value] : [])])];
      if (p.leader || hit.node.leaderId === sel.value || !hit.node.memberIds.includes(hit.node.leaderId))
        hit.node.leaderId = sel.value || hit.node.memberIds[0] || null;
    }
    saveState(); refreshAll(); notify(`${p.path || p.group} 已换账号。`);
  });
}

// ---------- AI 天梯图 ----------
let ladderRegion = "cn", ladderFilter = "all", ladderKw = "";
function renderLadder() {
  $2("#ladder-view").innerHTML = `
    ${pageHead("AI 天梯", "实时榜单和可核验评分源尚未接入。本页暂不展示排名、分数、免费标签或模型强弱结论。")}
    <div class="v2-card">
      <h3>暂不可用</h3>
      <p>之前的静态示例评分不是实时测评，也没有完整可核验的数据来源，已从工作界面撤下。</p>
      <p class="hint">后续接入后会标注数据来源、更新时间、测试方法和具体模型版本；在此之前，请以各平台官方模型说明和你自己的实测为准。</p>
    </div>`;
}

// ---------- 新手教程 ----------
function renderTutorial() {
  const doneCount = TUTORIALS.filter(([p]) => state.tutorialDone[p]).length;
  $2("#tutorial-view").innerHTML = `
    ${pageHead("接入教程", `注册和 API 申请步骤参考。平台免费政策、额度和活动随时变化，不提供未经核实的免费额度数字。已完成 ${doneCount}/${TUTORIALS.length}。`)}
    <div class="v2-grid">${TUTORIALS.map(([p, good, quota, steps]) => `
      <div class="v2-card"><h3>${esc(p)} ${state.tutorialDone[p] ? '<span class="tag free">已完成 ✓</span>' : ""}</h3>
      <div class="kv"><span>用途参考</span><span>${esc(good)}</span></div>
      <p class="hint">注册 / API 申请：${esc(steps)}</p>
      <p class="hint">免费额度与签到活动请以平台官网当前显示为准，本软件不承诺固定额度。</p>
      <div class="v2-row"><button data-done="${esc(p)}">${state.tutorialDone[p] ? "取消打勾" : "我已完成注册，打勾"}</button></div></div>`).join("")}</div>`;
  $2("#tutorial-view").querySelectorAll("[data-done]").forEach((b) => b.onclick = () => {
    state.tutorialDone[b.dataset.done] = !state.tutorialDone[b.dataset.done];
    saveState(); renderTutorial();
  });
}

// ---------- 模型档案：能力标签只属于精确型号/版本 ----------
function renderModelCatalog() {
  state.modelVersions ||= [];
  state.accessRoutes ||= [];
  const accounts = state.accounts || [];
  const models = state.modelVersions.slice().sort((a, b) =>
    (a.vendor + a.modelId + a.version).localeCompare(b.vendor + b.modelId + b.version));
  const body = $2("#more-body");
  body.innerHTML = `
    <div class="v2-card">
      <h3>模型档案</h3>
      <p class="hint">能力标签只绑定具体模型型号和版本，不绑定豆包、WorkBuddy、Zcode 等工作台。工作台没有公开底层型号时，请保留“未知”，不要猜测。</p>
      <form id="model-create-form" class="v2-grid">
        <label>模型开发者/厂商<input name="vendor" placeholder="如 DeepSeek；未知可留空"></label>
        <label>精确模型 ID<input name="modelId" required placeholder="如 deepseek-chat / kimi-k2-..."></label>
        <label>版本<input name="version" placeholder="如 V4.1；不清楚填 unknown"></label>
        <label>显示名称<input name="displayName" placeholder="可与模型 ID 相同"></label>
        <label>能力标签（逗号分隔）<input name="capabilities" placeholder="推理、代码、长文本、工具调用"></label>
        <label>标签依据
          <select name="source">
            <option value="official">开发者官方资料</option>
            <option value="benchmark">公开基准测试</option>
            <option value="community">社区评价</option>
            <option value="user">用户自定义</option>
            <option value="unverified">待核实</option>
          </select>
        </label>
        <label>依据链接<input name="evidenceUrl" type="url" placeholder="官方文档或公开测试链接"></label>
        <label>依据说明<input name="evidenceNote" placeholder="简要说明标签依据"></label>
        <div class="v2-row"><button class="primary" type="submit">添加模型档案</button></div>
      </form>
    </div>
    <div class="v2-card">
      <h3>把模型关联到账号</h3>
      <p class="hint">一个账号可以关联多个模型；同一个模型也可以关联多个账号。账号是登录/额度身份，模型档案是能力标签归属。项目成员可绑定具体模型；实际调用会校验账号与接入入口关联，校验失败不会回退默认模型。</p>
      <div class="v2-row">
        <select id="model-bind-account">${accounts.map(a => `<option value="${esc(a.id)}">${esc(a.nickname || a.code || a.id)} · ${esc(a.platform || "未知入口")}</option>`).join("")}</select>
        <select id="model-bind-version">${models.map(m => `<option value="${esc(m.id)}">${esc(m.vendor || "未知厂商")} / ${esc(m.modelId)} / ${esc(m.version || "unknown")}</option>`).join("")}</select>
        <button id="model-bind-submit" ${!accounts.length || !models.length ? "disabled" : ""}>关联到账号</button>
      </div>
      ${!accounts.length ? '<p class="hint">还没有账号。先到“账号与用量”添加账号。</p>' : ""}
      ${!models.length ? '<p class="hint">还没有模型档案。请先添加一个精确型号。</p>' : ""}
    </div>
    <div class="v2-card">
      <h3>设置项目成员实际使用的模型</h3>
      <p class="hint">这里选择的型号会用于该成员所在小组的任务调用。只显示已关联到该账号且接入入口已登记的型号；没有选择时才使用账号原来的默认模型。</p>
      ${(state.projectMembers || []).map(member => {
        const account = accounts.find(a => a.id === member.accountId);
        const group = (state.groups || []).find(g => g.id === member.groupId);
        const role = (state.roles || []).find(r => r.id === member.roleId);
        if (!account) return "";
        const linkedModels = models.filter(m =>
          (account.modelVersionIds || []).includes(m.id) &&
          (state.accessRoutes || []).some(r => r.accountId === account.id &&
            (account.accessRouteIds || []).includes(r.id) && (r.modelVersionIds || []).includes(m.id)));
        return `<div class="v2-row" style="margin:8px 0">
          <span style="min-width:180px">${esc(group?.name || "小组")} · ${esc(account.nickname || account.code || account.id)} · ${esc(role?.name || "成员")}</span>
          <select data-member-model="${esc(member.id)}">
            <option value="">使用账号默认模型</option>
            ${linkedModels.map(m => `<option value="${esc(m.id)}" ${member.modelVersionId === m.id ? "selected" : ""}>${esc(m.vendor || "未知")} / ${esc(m.modelId)} / ${esc(m.version || "unknown")}</option>`).join("")}
          </select>
          <button data-member-model-save="${esc(member.id)}" ${linkedModels.length ? "" : "disabled"}>保存成员模型</button>
        </div>`;
      }).join("") || '<p class="hint">目前还没有已迁移的项目成员。先在组织里添加账号成员。</p>'}
    </div>
    <div class="v2-grid">
      ${models.map(m => {
        const linked = accounts.filter(a => (a.modelVersionIds || []).includes(m.id));
        const tags = (m.capabilities || []).join("、");
        const evidence = (m.capabilityEvidence || []).map(e => e.url || e.note).filter(Boolean).join("；");
        return `<div class="v2-card">
          <h3>${esc(m.displayName || m.modelId)}</h3>
          <div class="kv"><span>开发者</span><b>${esc(m.vendor || "未知")}</b></div>
          <div class="kv"><span>精确型号</span><code>${esc(m.modelId)}</code></div>
          <div class="kv"><span>版本</span><b>${esc(m.version || "unknown")}</b></div>
          <div class="kv"><span>标签依据</span><span>${esc(m.capabilityStatus || "待补充")}</span></div>
          <label>能力标签<input data-model-tags="${esc(m.id)}" value="${esc(tags)}" placeholder="推理、代码、长文本"></label>
          <p class="hint">关联账号：${linked.length ? linked.map(a => esc(a.nickname || a.code || a.id)).join("、") : "暂无"} </p>
          <p class="hint">${evidence ? "依据：" + esc(evidence) : "尚无能力依据，不能自动推荐为强项。"}</p>
          <button data-model-save="${esc(m.id)}">保存标签</button>
        </div>`;
      }).join("") || '<div class="v2-card"><p>暂无模型档案。</p></div>'}
    </div>`;
  const form = body.querySelector("#model-create-form");
  form.onsubmit = (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form).entries());
    const modelId = String(data.modelId || "").trim();
    if (!modelId) { notify("必须填写精确模型 ID。"); return; }
    const capabilities = String(data.capabilities || "").split(/[，,]/).map(x => x.trim()).filter(Boolean);
    const evidenceUrl = String(data.evidenceUrl || "").trim();
    const evidenceNote = String(data.evidenceNote || "").trim();
    const source = data.source || "unverified";
    const hasEvidence = !!(evidenceUrl || evidenceNote);
    const status = source === "user" ? "用户自定义" : source === "unverified" ? "待核实" : hasEvidence ? "有来源依据" : "待补充来源";
    const model = window.WorkbenchDomain.ensureModelVersion(state, {
      vendor: String(data.vendor || "").trim() || "unknown",
      modelId,
      version: String(data.version || "").trim() || "unknown",
      displayName: String(data.displayName || "").trim() || modelId,
      capabilities,
      capabilityStatus: status,
      source,
      capabilityEvidence: hasEvidence ? [{
        type: source, url: evidenceUrl, note: evidenceNote, addedAt: new Date().toISOString()
      }] : []
    });
    if (model) {
      model.capabilities = capabilities;
      model.capabilityStatus = status;
      model.source = source;
      if (hasEvidence && !(model.capabilityEvidence || []).some(e =>
        e.url === evidenceUrl && e.note === evidenceNote && e.type === source)) {
        model.capabilityEvidence = [...(model.capabilityEvidence || []), {
          type: source, url: evidenceUrl, note: evidenceNote, addedAt: new Date().toISOString()
        }];
      }
    }
    saveState(); renderModelCatalog(); notify("模型档案已保存；能力标签绑定在这个型号/版本上。");
  };
  body.querySelectorAll("[data-member-model-save]").forEach(button => button.onclick = () => {
    const memberId = button.dataset.memberModelSave;
    const select = body.querySelector(`[data-member-model="${memberId}"]`);
    if (!select) return;
    try {
      const member = (state.projectMembers || []).find(m => m.id === memberId);
      if (!member) throw new Error("项目成员不存在");
      if (!select.value) {
        member.modelVersionId = null;
        saveState(); renderModelCatalog(); notify("已恢复使用账号默认模型。");
        return;
      }
      window.WorkbenchDomain.setProjectMemberModel(state, memberId, select.value);
      saveState(); renderModelCatalog(); notify("项目成员模型已保存，后续派活将调用这个具体型号。");
    } catch (error) { notify("保存失败：" + error.message); }
  });
  body.querySelectorAll("[data-model-save]").forEach(button => button.onclick = () => {
    const model = state.modelVersions.find(m => m.id === button.dataset.modelSave);
    const input = body.querySelector(`[data-model-tags="${button.dataset.modelSave}"]`);
    if (!model || !input) return;
    model.capabilities = input.value.split(/[，,]/).map(x => x.trim()).filter(Boolean);
    model.capabilityStatus = "用户自定义";
    model.source = "user";
    saveState(); renderModelCatalog(); notify("能力标签已保存到具体模型档案。");
  });
  const bind = body.querySelector("#model-bind-submit");
  if (bind) bind.onclick = () => {
    const accountId = body.querySelector("#model-bind-account").value;
    const modelId = body.querySelector("#model-bind-version").value;
    if (!accountId || !modelId) return;
    const model = state.modelVersions.find(m => m.id === modelId);
    if (!model) return;
    try {
      window.WorkbenchDomain.linkModelToAccount(state, accountId, model);
      saveState(); renderModelCatalog(); notify("模型已关联到账号；账号入口与模型能力档案仍保持分离。");
    } catch (error) { notify("关联失败：" + error.message); }
  };
}


function renderProjects() {
  const body = $2("#more-body");
  const projects = state.projects || [];
  const selectedId = state.activeProjectId && projects.some(p => p.id === state.activeProjectId)
    ? state.activeProjectId : projects[0]?.id;
  if (selectedId) state.activeProjectId = selectedId;
  const project = projects.find(p => p.id === selectedId);
  const workspace = project && window.WorkbenchDomain?.getProjectWorkspace
    ? window.WorkbenchDomain.getProjectWorkspace(state, selectedId) : null;
  const groups = workspace?.groups || [];
  const roles = workspace?.roles || [];
  body.innerHTML = `
    <div class="v2-card">
      <h3>新建项目</h3>
      <form id="project-create-form" class="v2-row">
        <input class="v2-input" name="name" required placeholder="项目名称，例如：产品研发" style="flex:1">
        <button class="primary" type="submit">创建项目</button>
      </form>
    </div>
    <div class="v2-card">
      <h3>项目工作区</h3>
      <div class="v2-row">
        <select id="project-select" class="v2-input" style="flex:1">
          ${projects.map(p => `<option value="${esc(p.id)}" ${p.id === selectedId ? "selected" : ""}>${esc(p.name)}</option>`).join("")}
        </select>
        <span class="hint">${projects.length} 个项目</span>
      </div>
      ${project ? `<p class="hint">当前：${esc(project.name)}。以下小组、职位、成员和群聊入口均按项目 ID 归属。</p>` : '<p class="hint">先创建一个项目。</p>'}
    </div>
    ${project ? `
      <div class="v2-card">
        <h3>新增小组</h3>
        <form id="project-group-form" class="v2-row">
          <input class="v2-input" name="name" required placeholder="小组名称" style="flex:1">
          <select class="v2-input" name="parentId"><option value="">顶层小组</option>${groups.map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join("")}</select>
          <button type="submit">添加小组</button>
        </form>
        <div class="v2-grid">${groups.map(g => { const channel = (state.channels || []).find(ch => ch.projectId === selectedId && ch.groupId === g.id && ch.source === "project"); return `<div class="v2-row"><span>${esc(g.name)}</span><button type="button" data-project-channel="${esc(channel?.id || "")}" ${channel ? "" : "disabled"}>打开群聊</button></div>`; }).join("") || '<p class="hint">还没有小组。</p>'}</div>
      </div>
      <div class="v2-card">
        <h3>新增职位</h3>
        <form id="project-role-form" class="v2-row">
          <input class="v2-input" name="name" required placeholder="职位名称，例如：研究员、审核员" style="flex:1">
          <input class="v2-input" name="description" placeholder="职责说明" style="flex:1">
          <button type="submit">添加职位</button>
        </form>
        <p class="hint">${roles.length ? roles.map(r => esc(r.name)).join(" · ") : "还没有职位。"}</p>
      </div>
      <div class="v2-card">
        <h3>分配成员</h3>
        <form id="project-member-form" class="v2-grid">
          <label>小组<select name="groupId" required>${groups.map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join("")}</select></label>
          <label>AI 账号<select name="accountId" required>${(state.accounts || []).map(a => `<option value="${esc(a.id)}">${esc(a.nickname || a.code || a.id)} · ${esc(a.platform || "")}</option>`).join("")}</select></label>
          <label>职位<select name="roleId" required>${roles.map(r => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join("")}</select></label>
          <button class="primary" type="submit" ${!groups.length || !roles.length || !(state.accounts || []).length ? "disabled" : ""}>加入项目</button>
        </form>
        <p class="hint">同一账号可在同一小组担任多个职位；每个职位都是独立成员实例，可分别配置模型。派活遇到身份不明确时会停止，不会擅自选一个。需要正式提交成果时，请为小组添加“组长”或“负责人”职位成员。</p>
        <div class="v2-grid">${(workspace?.members || []).map(m => {
          const account = (state.accounts || []).find(a => a.id === m.accountId);
          const group = groups.find(g => g.id === m.groupId);
          const role = roles.find(r => r.id === m.roleId);
          return `<div class="v2-row"><span>${esc(group?.name || "小组")} · ${esc(account?.nickname || m.accountId)} · ${esc(role?.name || "职位")}</span></div>`;
        }).join("") || '<p class="hint">尚未分配成员。</p>'}</div>
      </div>
    ` : ""}
  `;
  if (workspace) {
    const overviewChannel = (workspace.channels || []).find(channel => channel.source === "project-overview" && !channel.groupId);
    const selectorRow = body.querySelector("#project-select")?.parentElement;
    if (overviewChannel && selectorRow) {
      const overviewButton = document.createElement("button");
      overviewButton.type = "button"; overviewButton.textContent = "打开项目总群";
      overviewButton.onclick = () => {
        document.querySelector('.rail-btn[data-view="chat"]')?.click();
        if (!window.openProjectChannel?.(overviewChannel.id)) notify("项目总群暂时无法打开，请刷新后重试。");
      };
      selectorRow.appendChild(overviewButton);
    }

    // 在项目上下文中按“成员职位实例”配置模型与接入入口，避免同账号多职位互相覆盖。
    const memberModelPanel = document.createElement("div");
    memberModelPanel.className = "v2-card";
    memberModelPanel.innerHTML = "<h3>项目成员模型与接入入口</h3><p class=\"hint\">每个职位单独设置实际调用的模型和接入入口。同一账号担任多个职位时，配置互不覆盖。这里只显示已关联到该账号、且已启用入口也关联了该型号的选项。</p>";
    const activeProjectMembers = (workspace.members || []).filter(member => member.status !== "disabled");
    const enabledRoutesFor = (account, modelId) => (state.accessRoutes || []).filter(route =>
      route.accountId === account.id &&
      (account.accessRouteIds || []).includes(route.id) &&
      (route.modelVersionIds || []).includes(modelId));
    if (!activeProjectMembers.length) {
      const empty = document.createElement("p"); empty.className = "hint";
      empty.textContent = "当前项目还没有启用的成员职位。先在上方分配 AI 账号和职位。";
      memberModelPanel.appendChild(empty);
    }
    activeProjectMembers.forEach(member => {
      const account = (state.accounts || []).find(item => item.id === member.accountId);
      if (!account) return;
      const group = groups.find(item => item.id === member.groupId);
      const role = roles.find(item => item.id === member.roleId);
      const modelChoices = (state.modelVersions || []).filter(model =>
        (account.modelVersionIds || []).includes(model.id) && enabledRoutesFor(account, model.id).length);
      const row = document.createElement("div");
      row.className = "v2-row";
      row.style.margin = "10px 0";
      row.style.flexWrap = "wrap";
      const identity = document.createElement("span");
      identity.style.minWidth = "220px";
      identity.textContent = (group?.name || "小组") + " · " +
        (account.nickname || account.code || account.id) + " · " + (role?.name || "成员");
      const modelSelect = document.createElement("select");
      modelSelect.dataset.projectMemberModel = member.id;
      const defaultModel = document.createElement("option");
      defaultModel.value = "";
      defaultModel.textContent = "使用账号默认模型";
      modelSelect.appendChild(defaultModel);
      modelChoices.forEach(model => {
        const option = document.createElement("option");
        option.value = model.id;
        option.textContent = [model.vendor || "未知厂商", model.modelId, model.version || "unknown"].join(" / ");
        modelSelect.appendChild(option);
      });
      modelSelect.value = modelChoices.some(model => model.id === member.modelVersionId)
        ? member.modelVersionId : "";
      const routeSelect = document.createElement("select");
      routeSelect.dataset.projectMemberRoute = member.id;
      const fillMemberRoutes = () => {
        routeSelect.replaceChildren();
        const modelId = modelSelect.value;
        if (!modelId) {
          const option = document.createElement("option");
          option.value = ""; option.textContent = "使用账号默认接入入口";
          routeSelect.appendChild(option);
          routeSelect.disabled = true;
          return;
        }
        const routes = enabledRoutesFor(account, modelId);
        if (!routes.length) {
          const option = document.createElement("option");
          option.value = ""; option.textContent = "没有已启用且关联此模型的入口";
          routeSelect.appendChild(option);
          routeSelect.disabled = true;
          return;
        }
        routes.forEach(route => {
          const option = document.createElement("option");
          option.value = route.id;
          option.textContent = [route.providerId || account.platform || "接入入口", route.endpoint || route.kind || "未注明地址"].join(" · ");
          routeSelect.appendChild(option);
        });
        routeSelect.disabled = false;
        const preferred = routes.some(route => route.id === member.accessRouteId)
          ? member.accessRouteId
          : routes.some(route => route.id === account.primaryAccessRouteId)
            ? account.primaryAccessRouteId : routes[0].id;
        routeSelect.value = preferred;
      };
      fillMemberRoutes();
      modelSelect.onchange = fillMemberRoutes;
      const saveButton = document.createElement("button");
      saveButton.type = "button";
      saveButton.dataset.projectMemberBindingSave = member.id;
      saveButton.textContent = "保存此职位配置";
      saveButton.onclick = () => {
        try {
          const currentMember = (state.projectMembers || []).find(item =>
            item.id === member.id && item.projectId === selectedId);
          if (!currentMember) throw new Error("项目成员不存在或已移出当前项目");
          if (modelSelect.value) {
            if (!routeSelect.value) throw new Error("这个模型没有可用接入入口，不能保存");
            window.WorkbenchDomain.setProjectMemberModel(
              state, currentMember.id, modelSelect.value, routeSelect.value
            );
          } else {
            currentMember.modelVersionId = null;
            currentMember.accessRouteId =
              (account.accessRouteIds || []).includes(account.primaryAccessRouteId)
                ? account.primaryAccessRouteId : (account.accessRouteIds || [])[0] || null;
          }
          saveState(); renderProjects();
          notify(modelSelect.value ? "该职位的模型和接入入口已保存。" : "该职位已恢复使用账号默认模型与入口。");
        } catch (error) { notify("保存失败：" + error.message); }
      };
      row.append(identity, modelSelect, routeSelect, saveButton);
      memberModelPanel.appendChild(row);
      if (!modelChoices.length) {
        const hint = document.createElement("p");
        hint.className = "hint";
        hint.textContent = "这个账号暂无可选的已关联型号/入口。请先在“模型档案”把精确模型 ID 关联到该账号及其接入入口。";
        memberModelPanel.appendChild(hint);
      }
    });
    body.appendChild(memberModelPanel);

    const panel = document.createElement("div");
    panel.className = "v2-card";
    panel.innerHTML = "<h3>成果提交与项目共享</h3><p class=\"hint\">小组成果草稿默认仅留在本组。只有组长/负责人正式提交后，才会进入当前项目共享成果区。</p>";
    const drafts = workspace.pendingArtifacts || [];
    if (!drafts.length) panel.innerHTML += "<p class=\"hint\">目前没有待提交草稿。</p>";
    drafts.forEach((artifact) => {
      const submitters = (workspace.members || []).filter((m) => m.groupId === artifact.groupId &&
        /(组长|负责人|项目经理|leader)/i.test(roles.find((r) => r.id === m.roleId)?.name || ""));
      const row = document.createElement("div");
      row.className = "v2-row";
      const title = document.createElement("span");
      title.textContent = (artifact.name || artifact.task || "未命名成果") + " · 待提交";
      const select = document.createElement("select");
      select.dataset.artifactSubmitter = artifact.id;
      submitters.forEach((member) => {
        const option = document.createElement("option");
        option.value = member.id;
        const account = (state.accounts || []).find((a) => a.id === member.accountId);
        option.textContent = (account?.nickname || member.accountId) + " · " + (roles.find((r) => r.id === member.roleId)?.name || "");
        select.appendChild(option);
      });
      const button = document.createElement("button");
      button.type = "button"; button.dataset.artifactSubmit = artifact.id;
      button.textContent = "正式提交"; button.disabled = !submitters.length;
      row.append(title, select, button); panel.appendChild(row);
    });
    const submitted = workspace.artifacts || [];
    if (submitted.length) {
      const heading = document.createElement("h4"); heading.textContent = "项目共享成果"; panel.appendChild(heading);
      submitted.forEach((artifact) => {
        const row = document.createElement("p"); row.className = "hint";
        row.textContent = (artifact.name || artifact.task || "成果") + " · 已正式提交";
        panel.appendChild(row);
      });
    }
    const reports = (state.projectReports || []).filter(report => report.projectId === selectedId);
    if (reports.length) {
      const heading = document.createElement("h4"); heading.textContent = "项目整合报告"; panel.appendChild(heading);
      reports.forEach((report) => {
        const details = document.createElement("details");
        const summary = document.createElement("summary");
        summary.textContent = report.task || "项目整合报告";
        const content = document.createElement("pre");
        content.style.whiteSpace = "pre-wrap"; content.textContent = report.content || "";
        details.append(summary, content); panel.appendChild(details);
      });
    }
    body.appendChild(panel);

    const taskHistoryPanel = document.createElement("div");
    taskHistoryPanel.className = "v2-card";
    taskHistoryPanel.innerHTML = `
      <h3>项目任务记录</h3>
      <p class="hint">自动记录真实执行结果、失败/等待原因、参与成员和成果引用。小组记录只在所属项目内展示。</p>
      <label>筛选范围
        <select id="project-task-history-filter" class="v2-input">
          <option value="">全部项目任务</option>
          ${groups.map(g => `<option value="${esc(g.id)}">${esc(g.name)}任务</option>`).join("")}
        </select>
      </label>
      <div id="project-task-history-list"></div>
    `;
    body.appendChild(taskHistoryPanel);
    const taskHistoryFilter = taskHistoryPanel.querySelector("#project-task-history-filter");
    const renderProjectTaskHistory = () => {
      const groupId = taskHistoryFilter.value || null;
      const runs = window.WorkbenchDomain.getProjectTaskRuns(state, selectedId, groupId);
      const list = taskHistoryPanel.querySelector("#project-task-history-list");
      list.innerHTML = "";
      if (!runs.length) { list.innerHTML = '<p class="hint">暂无任务记录。执行项目群任务后会自动保留记录。</p>'; return; }
      runs.forEach(run => {
        const card = document.createElement("details");
        card.className = "v2-row";
        const summary = document.createElement("summary");
        const group = groups.find(g => g.id === run.groupId);
        const statusText = ({completed:"完成",partial:"部分完成",failed:"失败",waiting:"等待提交",integration:"项目整合"})[run.status] || run.status;
        summary.textContent = (group ? group.name + " · " : "项目总群 · ") + run.task + " · " + statusText + " · " + new Date(run.createdAt).toLocaleString();
        const report = document.createElement("pre");
        report.style.whiteSpace = "pre-wrap";
        report.textContent = run.report || "无详细报告";
        const meta = document.createElement("p");
        meta.className = "hint";
        meta.textContent = "参与成员：" + (run.memberIds || []).join("、") + "；关联成果：" + (run.sourceArtifactIds || []).join("、");
        card.append(summary, meta, report);

        const evidence = run.evidence || {};
        const evidenceView = document.createElement("p");
        evidenceView.className = "hint";
        evidenceView.textContent = "交付文件：" + ((evidence.files || []).join("、") || "未登记") +
          "；文件核验：" + ((evidence.verifiedFiles || []).join("、") || "未核验") +
          "；变更文件：" + ((evidence.changedFiles || []).join("、") || "未登记") +
          "；Git：" + (evidence.commitSha || "未登记") +
          (evidence.branch ? " · 分支 " + evidence.branch : "") +
          (evidence.workspacePath ? " · 工作区 " + evidence.workspacePath : "");
        card.appendChild(evidenceView);
        if (evidence.verification) {
          const verification = document.createElement("p");
          verification.className = "hint";
          verification.textContent = "核验说明：" + evidence.verification;
          card.appendChild(verification);
        }

        const evidenceForm = document.createElement("form");
        evidenceForm.className = "v2-grid";
        evidenceForm.innerHTML = `
          <label>交付文件路径（每行一项）
            <textarea name="files" class="v2-input" rows="2" placeholder="例如：docs/交付说明.md"></textarea>
          </label>
          <label>变更文件路径（每行一项）
            <textarea name="changedFiles" class="v2-input" rows="2" placeholder="例如：src/main.rs"></textarea>
          </label>
          <label>Git commit SHA
            <input name="commitSha" class="v2-input" value="${esc(evidence.commitSha || "")}" placeholder="7–40 位 commit SHA">
          </label>
          <label>Git 分支
            <input name="branch" class="v2-input" value="${esc(evidence.branch || "")}" placeholder="例如：feature/task-123">
          </label>
          <label>核对说明
            <input name="note" class="v2-input" value="${esc(evidence.note || "")}" placeholder="可留空">
          </label>
          <button type="submit">保存交付与 Git 记录</button>
        `;
        evidenceForm.querySelector('[name="files"]').value = (evidence.files || []).join("\n");
        evidenceForm.querySelector('[name="changedFiles"]').value = (evidence.changedFiles || []).join("\n");
        let workspacePath = evidence.workspacePath || "";
        let nativeGitLoaded = false;
        let verifiedFiles = [...(evidence.verifiedFiles || [])];
        const nativeStatus = document.createElement("p");
        nativeStatus.className = "hint";
        nativeStatus.textContent = workspacePath ? "上次读取的工作区：" + workspacePath : "桌面版可读取本机 Git 仓库；浏览器预览版不具备本机文件访问能力。";
        const inspectButton = document.createElement("button");
        inspectButton.type = "button";
        inspectButton.textContent = "选择本机 Git 工作区并读取状态";
        inspectButton.onclick = async () => {
          const openDialog = window.__TAURI__?.dialog?.open;
          const invoke = window.__TAURI__?.core?.invoke;
          if (!openDialog || !invoke) { notify("此功能需要运行桌面版 EXE。"); return; }
          try {
            const selected = await openDialog({ directory: true, multiple: false, title: "选择项目 Git 工作区" });
            if (!selected) return;
            const info = await invoke("inspect_git_workspace", { workspacePath: selected });
            workspacePath = selected;
            nativeGitLoaded = true;
            verifiedFiles = [];
            evidenceForm.querySelector('[name="branch"]').value = info.branch || "";
            evidenceForm.querySelector('[name="commitSha"]').value = info.commitSha || "";
            evidenceForm.querySelector('[name="changedFiles"]').value = (info.changedFiles || []).join("\n");
            nativeStatus.textContent = "已读取：" + info.root + " · 分支 " + info.branch +
              " · HEAD " + info.commitSha.slice(0, 12) + " · " + (info.changedFiles || []).length + " 个变更文件";
            notify("已从本机 Git 读取真实状态；请核对后保存。");
          } catch (error) { notify("读取 Git 工作区失败：" + error); }
        };
        const verifyButton = document.createElement("button");
        verifyButton.type = "button";
        verifyButton.textContent = "核验交付文件是否真实存在";
        verifyButton.onclick = async () => {
          const invoke = window.__TAURI__?.core?.invoke;
          if (!invoke || !workspacePath) { notify("请先在桌面版选择 Git 工作区。"); return; }
          const paths = evidenceForm.querySelector('[name="files"]').value.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
          if (!paths.length) { notify("请先填写交付文件相对路径。"); return; }
          const verified = [];
          for (const path of paths) {
            try {
              await invoke("read_workspace_text_file", { workspacePath, relativePath: path });
              verified.push(path);
            } catch (error) { notify("文件核验失败：" + path + " · " + error); }
          }
          verifiedFiles = verified;
          nativeStatus.textContent = "本机文件核验通过：" + (verified.join("、") || "无") +
            "（UTF-8 文本，单文件不超过 1 MiB）";
        };
        evidenceForm.insertBefore(inspectButton, evidenceForm.querySelector('button[type="submit"]'));
        evidenceForm.insertBefore(verifyButton, evidenceForm.querySelector('button[type="submit"]'));
        evidenceForm.insertBefore(nativeStatus, evidenceForm.querySelector('button[type="submit"]'));
        evidenceForm.onsubmit = event => {
          event.preventDefault();
          const lines = name => evidenceForm.querySelector('[name="' + name + '"]').value
            .split(/\r?\n/).map(value => value.trim()).filter(Boolean);
          try {
            window.WorkbenchDomain.updateProjectTaskRunEvidence(state, run.id, {
              files: lines("files"), changedFiles: lines("changedFiles"),
              commitSha: evidenceForm.querySelector('[name="commitSha"]').value.trim(),
              branch: evidenceForm.querySelector('[name="branch"]').value.trim(),
              note: evidenceForm.querySelector('[name="note"]').value.trim(),
              workspacePath, verifiedFiles,
              source: nativeGitLoaded ? "native-git" : verifiedFiles.length ? "native-files" : "manual",
            });
            saveState(); renderProjectTaskHistory();
            notify(nativeGitLoaded ? "本机 Git 与文件核验结果已保存。" : "手动记录已保存，尚未自动核验。");
          } catch (error) { notify("保存失败：" + error.message); }
        };
        card.appendChild(evidenceForm);
        list.appendChild(card);
      });
    };
    taskHistoryFilter.onchange = renderProjectTaskHistory;
    renderProjectTaskHistory();

    const knowledgePanel = document.createElement("div");
    knowledgePanel.className = "v2-card";
    knowledgePanel.innerHTML = `
      <h3>项目资料库与团队记忆</h3>
      <p class="hint">小组资料默认仅本组可见；项目共享资料会进入项目总群可读取范围。组间共享必须由组长/负责人正式发布。每次修改都会保留历史版本。</p>
      <form id="project-knowledge-form" class="v2-grid">
        <label>资料所属范围
          <select name="scope" class="v2-input">
            <option value="project">项目共享</option>
            <option value="group">小组内部资料</option>
          </select>
        </label>
        <label>所属小组（仅内部资料使用）
          <select name="groupId" class="v2-input">${groups.map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join("")}</select>
        </label>
        <label>资料标题<input name="title" class="v2-input" required placeholder="例如：产品定位与技术约束"></label>
        <label>资料类型<select name="kind" class="v2-input"><option>事实</option><option>结论</option><option>决策</option><option>偏好</option><option>技术方案</option><option>任务交接</option></select></label>
        <label>可信度<select name="confidence" class="v2-input"><option>已验证</option><option>待验证</option><option>有争议</option><option>推测</option><option>建议</option></select></label>
        <label>验证状态<select name="verification" class="v2-input"><option>已验证</option><option>待验证</option><option>有争议</option></select></label>
        <label>来源<input name="source" class="v2-input" placeholder="例如：任务 #12、会议记录"></label>
        <label>关联任务<input name="relatedTaskId" class="v2-input" placeholder="可留空"></label>
        <label style="grid-column:1/-1">内容<textarea name="content" class="v2-input" rows="4" required placeholder="记录事实、结论、约束或交接内容"></textarea></label>
        <button class="primary" type="submit">保存资料</button>
      </form>
      <div class="v2-row"><label>查看资料
        <select id="project-knowledge-view" class="v2-input">
          <option value="">项目共享资料</option>
          ${groups.map(g => `<option value="${esc(g.id)}">${esc(g.name)}（含项目共享）</option>`).join("")}
        </select>
      </label></div>
      <div id="project-knowledge-list"></div>
    `;
    body.appendChild(knowledgePanel);
    const knowledgeForm = knowledgePanel.querySelector("#project-knowledge-form");
    const scopeSelect = knowledgeForm.querySelector('[name="scope"]');
    const groupSelect = knowledgeForm.querySelector('[name="groupId"]');
    scopeSelect.onchange = () => { groupSelect.disabled = scopeSelect.value === "project"; };
    groupSelect.disabled = scopeSelect.value === "project";
    const knowledgeView = knowledgePanel.querySelector("#project-knowledge-view");
    const renderKnowledgeList = () => {
      const selectedGroupId = knowledgeView.value || null;
      const items = window.WorkbenchDomain.getProjectKnowledge(state, selectedId, selectedGroupId);
      const list = knowledgePanel.querySelector("#project-knowledge-list");
      list.innerHTML = "";
      if (!items.length) { list.innerHTML = '<p class="hint">当前范围暂无资料。</p>'; return; }
      items.forEach(item => {
        const card = document.createElement("div");
        card.className = "v2-row";
        const details = document.createElement("div");
        details.style.flex = "1";
        const title = document.createElement("strong");
        title.textContent = item.title + " · v" + item.version;
        const meta = document.createElement("p");
        meta.className = "hint";
        meta.textContent = [item.kind, item.sharedFromProjectId ? "来自项目：" + (state.projects.find(p => p.id === item.sharedFromProjectId)?.name || item.sharedFromProjectId) : item.access === "project" ? "项目共享" : "小组内部", item.confidence, item.verification, item.source].filter(Boolean).join(" · ");
        const content = document.createElement("p");
        content.textContent = item.content;
        details.append(title, meta, content);
        const historyItems = (state.projectKnowledgeHistory || []).filter(h => h.knowledgeId === item.id)
          .sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
        if (historyItems.length && !item.sharedFromProjectId) {
          const historyDetails = document.createElement("details");
          const historySummary = document.createElement("summary");
          historySummary.textContent = "历史版本（" + historyItems.length + "）";
          historyDetails.appendChild(historySummary);
          historyItems.forEach(h => {
            const revisionRow = document.createElement("div");
            revisionRow.className = "v2-row";
            const entry = document.createElement("p");
            entry.className = "hint";
            entry.style.flex = "1";
            entry.textContent = "v" + h.version + " · " + new Date(h.savedAt).toLocaleString() + " · " + h.title + "：" + h.content;
            const restoreButton = document.createElement("button");
            restoreButton.type = "button";
            restoreButton.textContent = "恢复此版本";
            restoreButton.onclick = () => {
              if (!confirm("将这份历史内容恢复为新的当前版本？当前访问范围和共享权限会保持不变。")) return;
              try {
                window.WorkbenchDomain.restoreProjectKnowledgeVersion(state, item.id, h.id);
                saveState(); renderProjects(); notify("已恢复历史内容，并保留恢复前版本。");
              } catch (error) { notify("恢复失败：" + error.message); }
            };
            revisionRow.append(entry, restoreButton);
            historyDetails.appendChild(revisionRow);
          });
          details.appendChild(historyDetails);
        }
        card.appendChild(details);
        if (!item.sharedFromProjectId) {
          const editButton = document.createElement("button");
          editButton.type = "button"; editButton.textContent = "编辑并存新版本";
          editButton.onclick = () => {
            const nextTitle = prompt("资料标题", item.title);
            if (nextTitle === null) return;
            const nextContent = prompt("资料内容", item.content);
            if (nextContent === null) return;
            try {
              window.WorkbenchDomain.saveProjectKnowledge(state, {
                id: item.id, projectId: selectedId, groupId: item.groupId,
                access: item.access, title: nextTitle, content: nextContent,
                kind: item.kind, source: item.source, confidence: item.confidence,
                verification: item.verification, relatedTaskId: item.relatedTaskId,
              });
              saveState(); renderProjects(); notify("资料已更新，旧版本已保留。");
            } catch (error) { notify("更新失败：" + error.message); }
          };
          card.appendChild(editButton);
        }
        if (item.access === "group") {
          const publishers = (workspace.members || []).filter(m => m.groupId === item.groupId &&
            /(组长|负责人|项目经理|leader)/i.test(roles.find(r => r.id === m.roleId)?.name || ""));
          const publisherSelect = document.createElement("select");
          publishers.forEach(m => {
            const option = document.createElement("option"); option.value = m.id;
            const account = (state.accounts || []).find(a => a.id === m.accountId);
            option.textContent = (account?.nickname || m.accountId) + " · " + (roles.find(r => r.id === m.roleId)?.name || "");
            publisherSelect.appendChild(option);
          });
          const publishButton = document.createElement("button");
          publishButton.type = "button"; publishButton.textContent = "发布到项目共享";
          publishButton.disabled = !publishers.length;
          publishButton.onclick = () => {
            try {
              window.WorkbenchDomain.publishProjectKnowledge(state, item.id, publisherSelect.value);
              saveState(); renderProjects(); notify("资料已发布到项目共享区。");
            } catch (error) { notify("发布失败：" + error.message); }
          };
          card.append(publisherSelect, publishButton);
        }
        if (!item.sharedFromProjectId) {
          const shareTargets = (state.projects || []).filter(p => p.id !== selectedId);
          if (shareTargets.length) {
            const shareBox = document.createElement("div");
            shareBox.className = "v2-row";
            const targetSelect = document.createElement("select");
            shareTargets.forEach(project => {
              const option = document.createElement("option");
              option.value = project.id; option.textContent = project.name;
              targetSelect.appendChild(option);
            });
            const shareMembers = (workspace.members || []).filter(m =>
              m.status !== "disabled" &&
              (item.access !== "group" || m.groupId === item.groupId) &&
              (item.access === "group"
                ? /(组长|负责人|项目经理|leader)/i.test(roles.find(r => r.id === m.roleId)?.name || "")
                : /(项目经理|总负责人|负责人|leader)/i.test(roles.find(r => r.id === m.roleId)?.name || "")));
            const memberSelect = document.createElement("select");
            shareMembers.forEach(m => {
              const option = document.createElement("option"); option.value = m.id;
              const account = (state.accounts || []).find(a => a.id === m.accountId);
              option.textContent = (account?.nickname || m.accountId) + " · " + (roles.find(r => r.id === m.roleId)?.name || "");
              memberSelect.appendChild(option);
            });
            const shareButton = document.createElement("button");
            shareButton.type = "button"; shareButton.textContent = "授权共享到项目";
            shareButton.disabled = !shareMembers.length;
            shareButton.onclick = () => {
              try {
                window.WorkbenchDomain.shareProjectKnowledge(state, item.id, targetSelect.value, memberSelect.value);
                saveState(); renderProjects(); notify("已建立跨项目资料授权。");
              } catch (error) { notify("授权失败：" + error.message); }
            };
            shareBox.append(targetSelect, memberSelect, shareButton);
            card.appendChild(shareBox);
          }
          const activeGrants = (state.projectKnowledgeGrants || []).filter(g =>
            g.knowledgeId === item.id && g.sourceProjectId === selectedId && g.status === "active");
          activeGrants.forEach(grant => {
            const grantRow = document.createElement("div");
            grantRow.className = "v2-row";
            const targetName = state.projects.find(p => p.id === grant.targetProjectId)?.name || grant.targetProjectId;
            const grantLabel = document.createElement("span");
            grantLabel.textContent = "已授权：" + targetName;
            const revokeSelect = document.createElement("select");
            const revokers = (workspace.members || []).filter(m =>
              m.status !== "disabled" &&
              (item.access !== "group" || m.groupId === item.groupId) &&
              (item.access === "group"
                ? /(组长|负责人|项目经理|leader)/i.test(roles.find(r => r.id === m.roleId)?.name || "")
                : /(项目经理|总负责人|负责人|leader)/i.test(roles.find(r => r.id === m.roleId)?.name || "")));
            revokers.forEach(m => {
              const option = document.createElement("option"); option.value = m.id;
              const account = (state.accounts || []).find(a => a.id === m.accountId);
              option.textContent = (account?.nickname || m.accountId) + " · " + (roles.find(r => r.id === m.roleId)?.name || "");
              revokeSelect.appendChild(option);
            });
            const revokeButton = document.createElement("button");
            revokeButton.type = "button"; revokeButton.textContent = "撤销授权";
            revokeButton.disabled = !revokers.length;
            revokeButton.onclick = () => {
              try {
                window.WorkbenchDomain.revokeProjectKnowledgeShare(state, grant.id, revokeSelect.value);
                saveState(); renderProjects(); notify("跨项目授权已撤销。");
              } catch (error) { notify("撤销失败：" + error.message); }
            };
            grantRow.append(grantLabel, revokeSelect, revokeButton);
            card.appendChild(grantRow);
          });
        }
        list.appendChild(card);
      });
    };
    knowledgeView.onchange = renderKnowledgeList;
    renderKnowledgeList();
    knowledgeForm.onsubmit = event => {
      event.preventDefault();
      try {
        const data = new FormData(knowledgeForm);
        const access = data.get("scope") === "project" ? "project" : "group";
        window.WorkbenchDomain.saveProjectKnowledge(state, {
          projectId: selectedId,
          groupId: access === "group" ? data.get("groupId") : null,
          access, title: data.get("title"), content: data.get("content"),
          kind: data.get("kind"), confidence: data.get("confidence"),
          verification: data.get("verification"), source: data.get("source"),
          relatedTaskId: data.get("relatedTaskId"),
        });
        saveState(); knowledgeForm.reset(); scopeSelect.dispatchEvent(new Event("change"));
        renderKnowledgeList(); notify("项目资料已保存并记录版本。");
      } catch (error) { notify("保存失败：" + error.message); }
    };

    panel.querySelectorAll("[data-artifact-submit]").forEach((button) => button.onclick = () => {
      const select = panel.querySelector('[data-artifact-submitter="' + button.dataset.artifactSubmit + '"]');
      if (!select?.value) { notify("需要先在该小组设置组长/负责人职位成员。"); return; }
      try {
        window.WorkbenchDomain.submitProjectArtifact(state, button.dataset.artifactSubmit, select.value);
        saveState(); renderProjects(); notify("成果已正式提交，仅在当前项目共享。");
      } catch (error) { notify("提交失败：" + error.message); }
    });
  }
  const projectForm = body.querySelector("#project-create-form");
  projectForm.onsubmit = e => {
    e.preventDefault();
    try {
      const created = window.WorkbenchDomain.createProject(state, new FormData(projectForm).get("name"));
      state.activeProjectId = created.id; saveState(); renderProjects(); notify("项目已创建。");
    } catch (error) { notify("创建失败：" + error.message); }
  };
  body.querySelectorAll("[data-project-channel]").forEach(button => button.onclick = () => {
    const channelId = button.dataset.projectChannel;
    document.querySelector('.rail-btn[data-view="chat"]')?.click();
    if (!window.openProjectChannel?.(channelId)) notify("项目群聊暂时无法打开，请刷新后重试。");
  });
  const select = body.querySelector("#project-select");
  if (select) select.onchange = () => { state.activeProjectId = select.value; saveState(); renderProjects(); };
  const groupForm = body.querySelector("#project-group-form");
  if (groupForm) groupForm.onsubmit = e => {
    e.preventDefault();
    try {
      const data = new FormData(groupForm);
      window.WorkbenchDomain.createProjectGroup(state, selectedId, data.get("name"), data.get("parentId") || null);
      saveState(); renderProjects(); notify("小组已创建，并建立项目专属群聊入口。");
    } catch (error) { notify("创建失败：" + error.message); }
  };
  const roleForm = body.querySelector("#project-role-form");
  if (roleForm) roleForm.onsubmit = e => {
    e.preventDefault();
    try {
      const data = new FormData(roleForm);
      window.WorkbenchDomain.createProjectRole(state, selectedId, data.get("name"), data.get("description"));
      saveState(); renderProjects(); notify("职位已创建。");
    } catch (error) { notify("创建失败：" + error.message); }
  };
  const memberForm = body.querySelector("#project-member-form");
  if (memberForm) memberForm.onsubmit = e => {
    e.preventDefault();
    try {
      const data = new FormData(memberForm);
      window.WorkbenchDomain.assignProjectMember(state, selectedId, data.get("groupId"), data.get("accountId"), data.get("roleId"));
      saveState(); renderProjects(); notify("成员已加入项目。");
    } catch (error) { notify("分配失败：" + error.message); }
  };
}

// ---------- 更多：看板 / 账本 / 文件 / 记忆 / 插件 / 手机 / 通知 ----------
let moreTab = "board";
const BOARD_COLS = [["todo","待办"],["doing","进行中"],["review","待评审"],["done","已完成"]];
function renderMore() {
  const tabs = [["board","看板"],["ledger","账本"],["files","文件"],["memory","记忆"],
    ["models","模型档案"],["projects","项目"],["adapters","插件"],["notify","通知"],["fav","收藏"],
    ["org","组织"],["archive","档案"],["tutorial","教程"],["settings","设置"]];
  // 被搬进更多页的区块先停回停车位，避免重渲染被销毁
  const park = $2("#park");
  ["view-org","view-archive","view-settings"].forEach((id) => { const el = document.getElementById(id); if (el && park) { el.hidden = true; park.appendChild(el); } });
  const META = { board:["看板","任务待办到完成，评审打分在这里。"], ledger:["账本","用户手动录入的额度领取与消耗记录。"],
    files:["文件","AI 产出存这里，带版本可导出。"], memory:["记忆","每组的偏好与历史结论，派活自动带上。"],
    models:["模型档案","能力标签按具体模型型号和版本维护，不按工作台品牌维护。"], projects:["项目","项目群聊可独立派活；组长正式提交的成果才进入项目共享区。"],
    adapters:["适配器","网页平台专用适配器尚未接入，暂不支持自动签到或网页派活。"], notify:["通知","任务完成、额度告急、登录过期都在这里。"],
    fav:["收藏","好用的派活话术存这里，一键再发。"], org:["组织","头—组—子组，改名、加子组、设组长。"],
    archive:["档案","任务单、监工汇报与留痕记录。"], tutorial:["教程","注册与 API 申请步骤参考；免费政策以官网为准。"],
    settings:["设置","偏好、隐私与数据备份；代理转发尚未接入。"] };
  const [mt, ms] = META[moreTab] || ["更多",""];
  $2("#more-view").innerHTML = `
    ${pageHead(mt, ms)}
    <div class="tabs">${tabs.map(([id, t]) =>
      `<button data-more="${id}" class="${moreTab === id ? "active" : ""}">${t}</button>`).join("")}</div>
    <div id="more-body"></div>`;
  $2("#more-view").querySelectorAll("[data-more]").forEach((b) =>
    b.onclick = () => { moreTab = b.dataset.more; renderMore(); });
  ({ board: renderBoard, ledger: renderLedger, files: renderFiles, memory: renderMemory,
     models: renderModelCatalog, projects: renderProjects, adapters: renderAdapters, notify: renderNotify, fav: renderFav,
     org: () => mountSection("view-org", () => refreshTree()),
     archive: () => mountSection("view-archive"),
     settings: () => mountSection("view-settings"),
     tutorial: () => { renderTutorial(); const body = $2("#more-body");
       [...$2("#tutorial-view").childNodes].forEach((n) => { if (!n.classList?.contains("page-head")) body.appendChild(n); }); } }[moreTab] || renderBoard)();
}
function renderBoard() {
  $2("#more-body").innerHTML = `
    <div class="v2-toolbar"><input id="board-new" class="v2-input" placeholder="新任务标题" style="flex:1">
    <button class="primary" id="board-add">加到待办</button>
    ${state.offlineQueue.length ? `<span class="hint">离线队列 ${state.offlineQueue.length} 条</span>` : ""}</div>
    <div class="board">${BOARD_COLS.map(([col, title]) => `
      <div class="board-col"><h4>${title}</h4>
      ${pinFirst("board", state.board.filter((b) => b.col === col), (b) => b.id).map((b) => `
        <div class="board-item${isPinned("board", b.id) ? " pinned" : ""}" data-board-id="${b.id}" title="右键可置顶/删除"><div>${esc(b.title)}</div>
        <div>${[1,2,3,4,5].map((n) => `<button class="star ${b.score >= n ? "on" : ""}" data-star="${b.id}:${n}" title="评审打分">★</button>`).join("")}
        <span class="hint">${b.score ? "评审 " + b.score + " 分" : "未打分"}</span></div>
        <div class="v2-row">
          ${col !== "todo" ? `<button data-move="${b.id}:-1">← 退回</button>` : ""}
          ${col !== "done" ? `<button data-move="${b.id}:1">推进 →</button>` : ""}
          <button class="btn-text danger" data-del="${b.id}">删除</button>
        </div></div>`).join("") || '<p class="hint">空</p>'}
      </div>`).join("")}</div>`;
  $2("#board-add").onclick = () => {
    const v = $2("#board-new").value.trim(); if (!v) return;
    state.board.unshift({ id: "b" + Date.now(), title: v, col: "todo", score: 0 });
    saveState(); renderBoard();
  };
  $2("#more-body").querySelectorAll("[data-move]").forEach((btn) => btn.onclick = () => {
    const [id, d] = btn.dataset.move.split(":");
    const item = state.board.find((b) => b.id === id); if (!item) return;
    const idx = BOARD_COLS.findIndex(([c]) => c === item.col) + Number(d);
    item.col = BOARD_COLS[Math.max(0, Math.min(3, idx))][0];
    if (item.col === "done") notify(`任务「${item.title}」已完成，记得评审打分。`);
    saveState(); renderBoard();
  });
  $2("#more-body").querySelectorAll("[data-star]").forEach((btn) => btn.onclick = () => {
    const [id, n] = btn.dataset.star.split(":");
    const bi = state.board.find((b) => b.id === id); if (bi) bi.score = Number(n); saveState(); renderBoard();
  });
  $2("#more-body").querySelectorAll(".board-item").forEach((el) => el.oncontextmenu = (e) => {
    e.preventDefault();
    const id = el.dataset.boardId;
    showContextMenu(e.clientX, e.clientY, [
      { label: isPinned("board", id) ? "取消置顶" : "置顶任务", fn: () => { togglePin("board", id); renderBoard(); } },
      { label: "删除任务", danger: true, fn: () => { state.board = state.board.filter((b) => b.id !== id); saveState(); renderBoard(); } },
    ]);
  });
  $2("#more-body").querySelectorAll("[data-del]").forEach((btn) => btn.onclick = () => {
    state.board = state.board.filter((b) => b.id !== btn.dataset.del); saveState(); renderBoard();
  });
}
function renderLedger() {
  const hasData = Array.isArray(state.quotaLedger) && state.quotaLedger.length > 0;
  const max = Math.max(1, ...(state.quotaLedger || []).flatMap((d) => [d.in, d.out]));
  $2("#more-body").innerHTML = `
    <div class="v2-card"><h3>额度领取与消耗</h3>
    ${hasData ? `<div class="chart">${state.quotaLedger.map((d) => `
      <div class="chart-col"><span>+${d.in}</span><div class="chart-bar" style="height:${d.in / max * 78}px"></div>
      <div class="chart-bar out" style="height:${d.out / max * 78}px"></div><span>-${d.out}</span><span>${esc(d.day)}</span></div>`).join("")}
    </div><p class="hint">这里只显示用户确认并录入的记录，不会自动估算或伪造到账。</p>`
      : '<p class="hint">暂无真实额度领取/消耗记录。平台额度查询和自动签到尚未接入。</p>'}</div>
    ${sectionTitle("领取记录")}<div class="v2-card">
    <div class="log-list">${(state.ledgerLog || []).slice(0, 40).map(esc).join("\n") || "暂无真实签到记录。"}</div></div>`;
}
function renderFiles() {
  $2("#more-body").innerHTML = `
    <div class="v2-toolbar"><button class="primary" id="file-add">新建产出文件</button>
    </div>
    <div class="v2-grid">${state.files.map((f) => `
      <div class="v2-card"><h3>${esc(f.name)} <span class="badge">v${f.ver}</span></h3>
      <p>来源：${esc(f.from)} · ${new Date(f.ts).toLocaleString()}</p>
      <p>${esc(f.content.slice(0, 120))}${f.content.length > 120 ? "…" : ""}</p>
      <div class="v2-row"><button data-fexport="${f.id}">导出</button>
      <button data-fver="${f.id}">存新版本</button><button class="btn-text danger" data-fdel="${f.id}">删除</button></div></div>`).join("") || '<p class="hint">暂无文件。成功完成的群聊任务报告会自动存入这里，也可以手动新建文件。</p>'}
    </div>`;
  $2("#file-add").onclick = () => {
    const name = prompt("文件名", "新产出.md"); if (!name) return;
    const content = prompt("内容", ""); if (content === null) return;
    state.files.unshift({ id: "f" + Date.now(), name, ver: 1, from: "手动", content, ts: Date.now() });
    saveState(); renderFiles();
  };
  $2("#more-body").querySelectorAll("[data-fexport]").forEach((b) => b.onclick = () => {
    const f = state.files.find((x) => x.id === b.dataset.fexport); download(f.name, f.content);
  });
  $2("#more-body").querySelectorAll("[data-fver]").forEach((b) => b.onclick = () => {
    const f = state.files.find((x) => x.id === b.dataset.fver);
    const content = prompt(`存为 v${f.ver + 1}，修改内容：`, f.content); if (content === null) return;
    f.content = content; f.ver += 1; f.ts = Date.now(); saveState(); renderFiles();
  });
  $2("#more-body").querySelectorAll("[data-fdel]").forEach((b) => b.onclick = () => {
    state.files = state.files.filter((x) => x.id !== b.dataset.fdel); saveState(); renderFiles();
  });
}
function renderMemory() {
  const groups = [];
  walkOrg(state.org, (n, p, d) => { if (d > 0) groups.push(n); });
  if (window.renderSharedMemory) {
    window.renderSharedMemory($2("#more-body"), { state, saveState, esc, notify, download, groups });
    return;
  }
  $2("#more-body").innerHTML = `<div class="v2-grid">${groups.map((g) => {
    const mem = state.memory[g.id] || { pref: "", conclusions: "" };
    return `<div class="v2-card"><h3>${esc(g.name)} · 团队记忆</h3>
      <label class="hint">偏好（派活时自动带上）</label>
      <textarea class="v2-input" data-mem-pref="${g.id}" placeholder="如：文案去AI味、口语化">${esc(mem.pref)}</textarea>
      <label class="hint">历史结论</label>
      <textarea class="v2-input" data-mem-con="${g.id}" placeholder="如：上次评审砍掉第二段">${esc(mem.conclusions)}</textarea>
      <div class="v2-row"><button class="primary" data-mem-save="${g.id}">保存</button></div></div>`;
  }).join("") || '<p class="hint">暂无组，先套模板或去组织加组。</p>'}</div>`;
  $2("#more-body").querySelectorAll("[data-mem-save]").forEach((b) => b.onclick = () => {
    const id = b.dataset.memSave;
    state.memory[id] = { pref: $2(`[data-mem-pref="${id}"]`).value, conclusions: $2(`[data-mem-con="${id}"]`).value };
    saveState(); notify("团队记忆已保存，下次派活自动带上。");
  });
}
function renderAdapters() {
  $2("#more-body").innerHTML = `
    <div class="v2-card">
      <h3>平台适配器尚未开放</h3>
      <p>当前没有可执行的网页平台自动化适配器。网页账号只负责打开平台官网；不会读取网页内容、自动签到或声称适配器已启用。</p>
      <p class="hint">目前可用的真实 AI 调用方式是：服务商提供的 OpenAI 兼容 API Key，或本机 Ollama。平台专用网页派活和签到适配器需要逐个平台开发、验证后再开放。</p>
    </div>`;
}

function renderPhone() {
  $2("#more-body").innerHTML = `
    <div class="v2-card">
      <h3>手机远程联动</h3>
      <p>尚未接入真实配对服务。本页不会生成二维码、配对码或虚构在线状态。</p>
      <p class="hint">目前请直接在电脑端使用群聊。手机远程功能完成真机验证后再开放。</p>
    </div>`;
}
function renderNotify() {
  $2("#more-body").innerHTML = `
    <div class="v2-toolbar"><button id="notify-read">全部标为已读</button></div>
    <div class="list-card">${state.notifications.map((n) => `<div class="list-row${n.read ? " read" : ""}">
      <span class="list-row-main">${esc(n.text)}</span><span class="list-row-time">${new Date(n.ts).toLocaleString()}</span></div>`).join("") || '<p class="hint list-empty">暂无通知。</p>'}</div>`;
  $2("#notify-read").onclick = () => { state.notifications.forEach((n) => n.read = true); saveState(); syncNotifyDot(); renderNotify(); };
}
function renderFav() {
  $2("#more-body").innerHTML = `
    <div class="v2-toolbar"><input id="fav-new" class="v2-input" style="flex:1" placeholder="收藏一句好用的派活话术">
    <button class="primary" id="fav-add">收藏</button></div>
    <div class="list-card">${state.favorites.map((f, i) => `<div class="list-row">
      <span class="list-row-main">${esc(f)}</span>
      <button data-fav-use="${i}">一键再发</button><button class="btn-text danger" data-fav-del="${i}">删除</button></div>`).join("") || '<p class="hint list-empty">暂无收藏，在聊天输入框写好话术点 ☆。</p>'}</div>`;
  $2("#fav-add").onclick = () => {
    const v = $2("#fav-new").value.trim(); if (!v) return;
    state.favorites.unshift(v); saveState(); renderFav();
  };
  $2("#more-body").querySelectorAll("[data-fav-use]").forEach((b) => b.onclick = () => {
    gotoView("chat"); submitTask(state.favorites[Number(b.dataset.favUse)]);
  });
  $2("#more-body").querySelectorAll("[data-fav-del]").forEach((b) => b.onclick = () => {
    state.favorites.splice(Number(b.dataset.favDel), 1); saveState(); renderFav();
  });
}

// ---------- 设置扩展：代理/隐私/语言/安全档位/备份/风控登录/额度提醒/更新/引导入口 ----------
const I18N = { "聊天": "Chat", "额度": "Quota", "定时": "Schedule", "组织": "Org", "模板": "Templates",
  "天梯": "Ladder", "手机": "Phone", "教程": "Guide", "更多": "More", "档案": "Archive", "设置": "Settings", "发送": "Send",
  "＋ 添加AI账号": "Add AI Account", "搜索": "Search", "通知": "Alerts", "新手引导": "Onboarding", "深色": "Dark", "浅色": "Light", "刷新": "Refresh" };
function applyLang() {
  const en = state.settings.lang === "en";
  document.querySelectorAll(".rail-btn > span:not(.rail-ico), #composer button, #btn-search, #btn-notify, #btn-guide")
    .forEach((el) => {
      if (!el.dataset.zh) el.dataset.zh = el.textContent.trim();
      const zh = el.dataset.zh;
      el.childNodes.forEach((n) => { if (n.nodeType === 3 && n.textContent.trim()) n.textContent = en && I18N[zh] ? I18N[zh] : zh; });
    });
}

// ---------- 检查更新：读取 version.json（默认 GitHub raw，可在设置改源） ----------
const DEFAULT_UPDATE_SOURCE = "https://raw.githubusercontent.com/ya-shua/multi-ai-workbench/main/version.json";
const parseVersion = (v) => String(v || "").trim().replace(/^v/i, "").split(/[.-]/).slice(0, 3)
  .map((n) => Number.parseInt(n, 10) || 0);
function compareVersion(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
}
const validHttpUrl = (v) => {
  try { const u = new URL(String(v || "").trim()); return ["http:", "https:"].includes(u.protocol) ? u.href : ""; }
  catch (e) { return ""; }
};
function showUpdateDialog(info) {
  document.querySelector("#update-dialog")?.remove();
  const dlg = document.createElement("dialog"); dlg.id = "update-dialog";
  const downloadUrl = validHttpUrl(info.downloadUrl);
  dlg.innerHTML = `<h2>发现新版本 v${esc(info.version)}</h2>
    <p class="hint">当前版本 v${esc(VERSION)}${info.publishedAt ? ` · 发布于 ${esc(info.publishedAt)}` : ""}</p>
    ${info.notes ? `<p style="white-space:pre-wrap">${esc(info.notes)}</p>` : ""}<p class="hint">便携版更新：下载新版 exe，关掉旧版后覆盖旧文件再打开即可。数据存在本地应用数据目录（%LOCALAPPDATA%\\io.github.multi-ai-workbench），不随 exe 覆盖丢失；重要配置建议先在设置里导出备份。</p>
    <div class="row">${downloadUrl ? `<a class="primary" href="${esc(downloadUrl)}" target="_blank" rel="noopener noreferrer" style="padding:8px 14px;border-radius:10px;text-decoration:none">下载便携版 exe</a>` : ""}
      <button id="update-later">稍后再说</button><button id="update-dismiss">忽略此版本</button></div>`;
  document.body.appendChild(dlg); dlg.showModal();
  dlg.querySelector("#update-later").onclick = () => { dlg.close(); dlg.remove(); };
  dlg.querySelector("#update-dismiss").onclick = () => {
    state.settings.dismissedUpdateVersion = info.version; saveState(); dlg.close(); dlg.remove();
    notify(`已忽略 v${info.version}，下个版本发布时还会提醒。`);
  };
}
async function checkForUpdates({ manual = false } = {}) {
  const s = state.settings;
  const source = validHttpUrl(s.updateSourceUrl || DEFAULT_UPDATE_SOURCE);
  const resultEl = $2("#update-result");
  const setResult = (text) => { if (resultEl) resultEl.textContent = text; };
  if (!source) {
    const msg = "更新源 URL 无效，请在设置里填 http/https 开头的 version.json 地址。";
    setResult(msg); if (manual) notify(msg);
    return { ok: false, error: msg };
  }
  if (manual) setResult("正在检查更新…");
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null;
  try {
    const res = await fetch(source, { cache: "no-store", headers: { Accept: "application/json" },
      ...(ctrl ? { signal: ctrl.signal } : {}) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const version = String(data.version || "").trim().replace(/^v/i, "");
    if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("version.json 缺少有效 version 字段");
    const info = { version, downloadUrl: data.downloadUrl || data.download_url || data.url || "",
      notes: data.notes || data.releaseNotes || "", publishedAt: data.publishedAt || data.published_at || "" };
    s.lastUpdateCheck = Date.now(); saveState();
    if (compareVersion(version, VERSION) > 0) {
      setResult(`发现新版本 v${version}（当前 v${VERSION}）。`);
      if (manual || s.dismissedUpdateVersion !== version) showUpdateDialog(info);
      return { ok: true, update: true, info };
    }
    setResult(`已是最新版本 v${VERSION}。`);
    if (manual) notify(`已是最新版本 v${VERSION}。`);
    return { ok: true, update: false, info };
  } catch (e) {
    const msg = `检查更新失败：${e && e.name === "AbortError" ? "请求超时" : (e.message || e)}。请确认更新源 URL 可访问（默认地址需已配置为 ya-shua）。`;
    setResult(msg);
    if (manual) notify(msg); else console.warn(msg);
    return { ok: false, error: msg };
  } finally { if (timer) clearTimeout(timer); }
}
window.WorkbenchUpdate = { checkForUpdates, compareVersion, DEFAULT_UPDATE_SOURCE };
function renderSettings() {
  const s = state.settings;
  const backupDue = !s.lastExport || Date.now() - s.lastExport > 7 * 86400000;
  $2("#settings-v2").innerHTML = `
    ${backupDue ? `<div class="banner">建议导出一份配置备份${s.lastExport ? "（上次已超过 7 天）" : ""}。</div>` : ""}
    ${sectionTitle("代理（暂未接入）", "按账号代理转发和系统代理检测尚未实现")}
    <div class="card">
      <div class="kv"><span>跟随系统代理</span>${switchHtml("set-follow-proxy", false, true)}</div>
      <div class="kv"><span>代理地址</span><input id="set-proxy-addr" class="v2-input" value="${esc(s.proxyAddr)}" disabled></div>
      <div class="kv"><span>代理检测</span><span><button id="btn-proxy-test" disabled>暂不可检测</button> <span id="proxy-result" class="hint">${s.proxyDetected ? "尚未实现" : "未检测"}</span></span></div>
    </div>
    ${sectionTitle("提醒与偏好")}
    <div class="card">
      <div class="kv"><span>额度低提醒阈值</span><span>
        <select id="set-quota-threshold" class="v2-input">
          ${[10,20,30].map((n) => `<option value="${n}" ${s.quotaAlertThreshold === n ? "selected" : ""}>${n}%</option>`).join("")}
          <option value="custom" ${![10,20,30].includes(s.quotaAlertThreshold) ? "selected" : ""}>自定义</option>
        </select>
        <input id="set-quota-custom" type="number" min="1" max="99" class="v2-input" style="width:76px" value="${s.quotaAlertThreshold}" title="自定义阈值百分比"> %
      </span></div>
      <div class="kv"><span>隐私模式（隐藏昵称）</span>${switchHtml("set-privacy", s.privacy)}</div>
      <div class="kv"><span>离线模式（任务排队）</span>${switchHtml("set-offline", s.offline)}</div>
      <div class="kv"><span>界面语言</span><select id="set-lang" class="v2-input">
        <option value="zh" ${s.lang === "zh" ? "selected" : ""}>中文</option>
        <option value="en" ${s.lang === "en" ? "selected" : ""}>English</option></select></div>
      <div class="kv"><span>防封安全档位（签到节奏）</span><select id="set-safety" class="v2-input">
        <option value="conservative" ${s.safety === "conservative" ? "selected" : ""}>保守（间隔大、常跳过）</option>
        <option value="balanced" ${s.safety === "balanced" ? "selected" : ""}>均衡</option>
        <option value="aggressive" ${s.safety === "aggressive" ? "selected" : ""}>激进（快，风控风险高）</option></select></div>
    </div>
    ${sectionTitle("软件更新", "便携版：有新版下载 exe 覆盖旧文件，数据存本地不丢")}
    <div class="card">
      <div class="kv"><span>当前版本</span><span>v${VERSION}</span></div>
      <div class="kv"><span>启动时自动检查</span>${switchHtml("set-auto-update", s.autoCheckUpdate !== false)}</div>
      <label style="display:block;margin:10px 0 4px">更新源 URL（version.json）
        <input id="set-update-source" class="v2-input" style="width:100%;box-sizing:border-box" value="${esc(s.updateSourceUrl || DEFAULT_UPDATE_SOURCE)}"
          placeholder="https://raw.githubusercontent.com/ya-shua/multi-ai-workbench/main/version.json"></label>
      <p class="hint">默认是 GitHub raw 地址，发布到 GitHub 后已配置为 ya-shua；也可填任意可公开访问的 version.json。</p>
      <div class="v2-row"><button id="btn-update" class="primary">检查更新</button>
        <button id="btn-update-reset">恢复默认更新源</button></div>
      <div id="update-result" class="hint">${s.lastUpdateCheck ? `上次检查：${new Date(s.lastUpdateCheck).toLocaleString()}` : "尚未检查"}</div>
    </div>
    ${sectionTitle("数据与维护")}
    <div class="card">
      <div class="v2-row">
        <button id="btn-export">导出配置</button><button id="btn-import">导入配置</button>
        <button id="btn-health">风控与登录检查</button>
        <button id="btn-guide2">新手引导</button>
      </div>
      <div id="health-result" class="hint"></div>
    </div>`;
  $2("#set-follow-proxy").onchange = (e) => { s.followProxy = e.target.checked; saveState(); refreshAll(); };
  $2("#set-proxy-addr").onchange = (e) => { s.proxyAddr = e.target.value.trim(); saveState(); };
  $2("#btn-proxy-test").onclick = async () => {
    const out = $2("#proxy-result");
    s.proxyDetected = false; saveState();
    out.textContent = "代理检测/按账号代理转发尚未实现；此处不会伪报连通。";
  };
  $2("#set-privacy").onchange = (e) => { s.privacy = e.target.checked; saveState(); document.body.classList.toggle("privacy", s.privacy); };
  $2("#set-offline").onchange = (e) => {
    s.offline = e.target.checked; saveState();
    if (!s.offline && state.offlineQueue.length) {
      const q = [...state.offlineQueue]; state.offlineQueue = []; saveState();
      notify(`网络恢复，离线队列 ${q.length} 条任务自动发送（逐个执行，不丢不串）。`);
      (async () => { for (const t of q) await submitTask(t); })();
    }
  };
  $2("#set-lang").onchange = (e) => { s.lang = e.target.value; saveState(); applyLang(); };
  $2("#set-safety").onchange = (e) => { s.safety = e.target.value; saveState(); notify("防封安全档位：" + SAFETY[s.safety].label); };
  const applyThreshold = (v) => {
    s.quotaAlertThreshold = Math.max(1, Math.min(99, Math.round(Number(v) || 20)));
    saveState(); checkQuotaAlerts(); refreshAll(); renderSettings();
    notify(`额度低提醒阈值已设为 ${s.quotaAlertThreshold}%。`);
  };
  $2("#set-quota-threshold").onchange = (e) => {
    if (e.target.value !== "custom") applyThreshold(e.target.value);
    else $2("#set-quota-custom").focus();
  };
  $2("#set-quota-custom").onchange = (e) => applyThreshold(e.target.value);
  $2("#btn-export").onclick = () => {
    const copy = JSON.parse(JSON.stringify(state));
    copy.accounts.forEach((a) => { a.apiKey = a.apiKey ? "***已隐藏***" : ""; });
    download("多AI智能工作台-配置备份.json", JSON.stringify(copy, null, 2), "application/json");
    s.lastExport = Date.now(); saveState(); renderSettings(); notify("配置已导出（key 已隐藏，登录态不在内）。");
  };
  $2("#btn-import").onclick = () => {
    const raw = prompt("粘贴配置 JSON"); if (!raw) return;
    try {
      const data = JSON.parse(raw);
      if (!Array.isArray(data.accounts) || !data.org || !Array.isArray(data.org.children)) throw new Error("bad");
      data.accounts.forEach((a) => { if (!a.id || !a.platform) throw new Error("bad account");
        if (a.apiKey === "***已隐藏***") a.apiKey = ""; // 导出时隐藏的 key 不能当真 key 导入
        if (a.avatarCustom && !/^data:image\//.test(a.avatarCustom)) a.avatarCustom = ""; });
      Object.assign(state, data); saveState(); location.reload();
    } catch (e) { alert("配置无效。"); }
  };
  $2("#btn-health").onclick = () => {
    // 只查风控标记与登录状态：不做使用强度/综合评分；掉线不在此常驻催促，派活用到时才提示换号
    const lines = state.accounts.map((a) => {
      const login = a.mode === "account" ? a.loginStatus : a.mode === "key" ? "Key已配置" : "本地就绪";
      return `${displayName(a)}：登录 ${login}${a.risk ? ` · 风控提示：${a.risk}（建议降低签到/派活频率）` : " · 无风控标记"}`;
    });
    $2("#health-result").innerHTML = lines.map(esc).join("<br>");
    const risky = state.accounts.filter((a) => a.risk);
    if (risky.length) notify(`风控提示：${risky.map((a) => displayName(a) + "（" + a.risk + "）").join("、")}，建议降频。`);
    else notify("风控与登录检查完成：无风控标记。掉线账号会在派活用到时提示重新登录。");
  };
  $2("#set-auto-update").onchange = (e) => { s.autoCheckUpdate = e.target.checked; saveState();
    notify(`启动自动检查更新已${s.autoCheckUpdate ? "开启" : "关闭"}。`); };
  $2("#set-update-source").onchange = (e) => { s.updateSourceUrl = e.target.value.trim(); saveState();
    $2("#update-result").textContent = validHttpUrl(s.updateSourceUrl) ? "更新源已保存，点「检查更新」验证。" : "更新源 URL 无效，请填 http/https 地址。"; };
  $2("#btn-update-reset").onclick = () => { s.updateSourceUrl = DEFAULT_UPDATE_SOURCE; saveState(); renderSettings();
    notify("已恢复默认更新源（记得已配置为 ya-shua）。"); };
  $2("#btn-update").onclick = async () => {
    s.updateSourceUrl = $2("#set-update-source").value.trim(); saveState();
    const r = await checkForUpdates({ manual: true });
    const old = state.adapters.filter((a) => a.outdated);
    if (r.ok && !r.update && old.length)
      notify(`本体已是最新；另有 ${old.map((a) => a.platform + " 适配器").join("、")} 可能失效，去「更多→插件适配器」查看。`);
  };
  $2("#btn-guide2").onclick = openGuide;
}

// ---------- 新手引导 ----------
function guideVisible() {
  if (!GUIDE_DISMISS_ENABLED) return true; // 验收版：引导入口与标记永远保留
  return !state.guide.done && !state.guide.firstTask && state.settings.launches < 3;
}
function syncGuide() {
  const btn = $2("#btn-guide"), dot = $2("#guide-dot");
  if (btn) btn.style.display = guideVisible() ? "" : "none";
  if (dot) dot.hidden = !guideVisible();
}
function openGuide() {
  const steps = [
    ["第 1 步：选模板", "左侧「模板」可以套用内置参考配方，也可以从空白组织开始。配方里的模型版本仅供参考，实际以你配置并测试成功的账号为准。", "templates"],
    ["第 2 步：添加账号", "网页账号目前只负责打开平台官网；要让 AI 真正参与群聊，请添加服务商 API Key，或配置本机 Ollama。免费额度以服务商当前政策为准。", "tutorial"],
    ["第 3 步：发任务", "先点「添加AI账号」填 Key 测试连通，再回聊天发任务，成员真调用、监工汇总。", "chat"],
  ];
  let i = Math.min(state.guide.step || 0, 2);
  const dlg = document.createElement("dialog");
  const draw = () => {
    dlg.innerHTML = `<h2>新手引导（${i + 1}/3）</h2><h3>${steps[i][0]}</h3><p>${steps[i][1]}</p>
      <div class="row"><button id="g-go" class="primary">去看看</button>
      ${i < 2 ? '<button id="g-next">下一步</button>' : '<button id="g-done">完成引导</button>'}
      <button id="g-skip">跳过（入口在右上角）</button></div>`;
    dlg.querySelector("#g-go").onclick = () => { dlg.close(); gotoView(steps[i][2]); };
    const next = dlg.querySelector("#g-next");
    if (next) next.onclick = () => { i++; state.guide.step = i; saveState(); draw(); };
    const done = dlg.querySelector("#g-done");
    if (done) done.onclick = () => { state.guide.done = true; saveState(); syncGuide(); dlg.close(); notify(GUIDE_DISMISS_ENABLED ? "引导完成，入口已收进设置。" : "引导完成。验收版引导入口保留，右上角随时可再看。"); };
    dlg.querySelector("#g-skip").onclick = () => { dlg.close(); dlg.remove(); };
  };
  draw(); document.body.appendChild(dlg); dlg.showModal();
}

// ---------- 全局搜索 / 快捷键 / 收藏 / 任务提交 ----------
function openSearch() {
  const dlg = document.createElement("dialog");
  dlg.innerHTML = `<h2>全局搜索</h2><input id="gs-input" placeholder="搜账号 / 群聊 / 任务 / 教程 / 模板 / 模型" style="width:100%">
    <div id="gs-result" style="margin-top:12px"></div>
    <div class="row"><button id="gs-close">关闭</button></div>`;
  document.body.appendChild(dlg); dlg.showModal();
  const input = dlg.querySelector("#gs-input"); input.focus();
  const run = () => {
    const kw = input.value.trim().toLowerCase();
    if (!kw) { dlg.querySelector("#gs-result").innerHTML = '<p class="hint">输入关键词，Ctrl+K 随时打开。</p>'; return; }
    const hits = [];
    state.accounts.forEach((a) => { if ((a.nickname + a.code + a.platform + a.role).toLowerCase().includes(kw)) hits.push(["账号", displayName(a), "quota"]); });
    channels().forEach((c) => { if (c.name.toLowerCase().includes(kw)) hits.push(["群聊", c.name, "chat:" + c.id]); });
    state.board.forEach((b) => { if (b.title.toLowerCase().includes(kw)) hits.push(["任务", b.title, "more"]); });
    TUTORIALS.forEach(([p, g]) => { if ((p + g).toLowerCase().includes(kw)) hits.push(["教程", p, "tutorial"]); });
    TEMPLATES.forEach((t) => { if ((t.name + t.desc).toLowerCase().includes(kw)) hits.push(["官方模板", t.name, "templates"]); });
    state.customTemplates.forEach((t) => { if ((t.name + t.desc).toLowerCase().includes(kw)) hits.push(["我的模板", t.name, "templates"]); });
    LADDER.forEach((m) => { if ((m.name + m.platform).toLowerCase().includes(kw)) hits.push(["模型", m.name, "ladder"]); });
    channels().forEach((c) => (history[c.id] || []).forEach((m) => {
      if (!m.sys && (m.who + m.text).toLowerCase().includes(kw))
        hits.push([c.dm ? "私聊记录" : "聊天记录", `${c.name} · ${m.who}：${m.text.slice(0, 40)}`, "chat:" + c.id]);
    }));
    dlg.querySelector("#gs-result").innerHTML = hits.slice(0, 20).map(([k, t, v], i) =>
      `<div class="kv"><span><span class="badge">${k}</span> ${esc(t)}</span><button data-gs="${v}">打开</button></div>`).join("")
      || '<p class="hint">没搜到。</p>';
    dlg.querySelectorAll("[data-gs]").forEach((b) => b.onclick = () => { dlg.close();
      if (b.dataset.gs.startsWith("chat:")) { current = b.dataset.gs.slice(5); unread[current] = 0; gotoView("chat"); renderChannels(); renderMessages(); updateRailDot(); }
      else gotoView(b.dataset.gs); });
  };
  input.oninput = run; run();
  dlg.querySelector("#gs-close").onclick = () => { dlg.close(); dlg.remove(); };
}
function mountSection(id, after) {
  const el = document.getElementById(id); if (!el) return;
  el.hidden = false; $2("#more-body").appendChild(el); if (after) after();
}
function gotoView(view) {
  if (["org","archive","tutorial","settings"].includes(view)) {
    gotoView("more"); moreTab = view; renderMore(); return;
  }
  const btn = document.querySelector(`.rail-btn[data-view="${view}"]`);
  if (btn) btn.click();
}
function submitTask(text) {
  if (state.settings.offline) {
    state.offlineQueue.push(text); saveState();
    say("all", "", `离线中，任务已排队（队列 ${state.offlineQueue.length} 条），恢复网络自动发送。`, { sys: true });
    return;
  }
  if (!state.guide.firstTask) { state.guide.firstTask = true; saveState(); syncGuide(); }
  const item = { id: "b" + Date.now() + Math.random().toString(36).slice(2, 6), title: text, col: "doing", score: 0 };
  state.board.unshift(item); saveState();
  return runTask(text).then((report) => {
    if (!report) { item.col = "todo"; saveState(); return; }
    item.col = "review"; saveState();
    state.files.unshift({ id: "f" + Date.now(), name: text.slice(0, 18) + "-产出.md", ver: 1,
      from: "监工汇总", content: $("#report").textContent, ts: Date.now() });
    saveState(); notify("任务完成，产出已存入文件工作区，看板移到待评审，记得打分。");
  });
}

// ---------- 渲染分发与初始化 ----------
function render(view) {
  ({ schedule: renderSchedule, phone: renderPhoneApp, templates: renderTemplates, ladder: renderLadder,
     tutorial: renderTutorial, more: renderMore }[view] || (() => {}))();
  const TODO = { schedule: "签到说明：目前没有接入任何经过验证的平台签到适配器。网页账号只能打开官网，由用户自行查看和操作；软件不会记录虚假的签到结果。",
    phone: "手机远程联动尚未接入；本页不会生成模拟配对或在线状态。",
    ladder: "实时榜单数据源尚未接入，当前不提供排名、分数或模型强弱结论。" };
  if (TODO[view]) {
    const el = document.getElementById(view + "-view");
    if (el && !el.querySelector(".todo-banner")) {
      const b = document.createElement("div"); b.className = "todo-banner card"; b.textContent = TODO[view];
      el.prepend(b);
    }
  }
}
window.WorkbenchV2 = { render, notify, submitTask, checkQuotaAlerts };
$2("#btn-guide").onclick = openGuide;
$2("#btn-search").onclick = openSearch;
$2("#btn-notify").onclick = () => { $2("#head-menu").hidden = true; gotoView("more"); moreTab = "notify"; renderMore(); };
$2("#btn-fav").onclick = () => {
  const v = $2("#task-input").value.trim();
  if (!v) { notify("先在输入框写一句任务话术，再点收藏。"); return; }
  state.favorites.unshift(v); saveState(); notify("已收藏到「更多→任务收藏」，下次一键再发。");
};
// 拦截发送：离线排队 / 看板 / 文件产出 / 首任务引导消除
$2("#composer").addEventListener("submit", (e) => {
  const v = $2("#task-input").value.trim();
  if (!v) return;
  e.preventDefault(); e.stopImmediatePropagation();
  $2("#task-input").value = "";
  if (window.WorkbenchDM?.isDM()) window.WorkbenchDM.sendPrivate(v); else submitTask(v);
}, true);
/* btn-demo 现为添加AI账号，由 app.js 处理 */
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openSearch(); }
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
    const v = $2("#task-input").value.trim();
    if (v) { $2("#task-input").value = ""; if (window.WorkbenchDM?.isDM()) window.WorkbenchDM.sendPrivate(v); else submitTask(v); }
  }
});
// 新登录账号自动加入签到队列
$2("#pool-form").addEventListener("submit", () => {
  const acc = state.accounts[state.accounts.length - 1];
  if (acc && acc.mode === "account" && !state.signinQueue.includes(acc.id)) {
    state.signinQueue.push(acc.id); saveState();
    setTimeout(() => notify(`${displayName(acc)} 已自动加入签到队列，下次一键/定时签到会带上它。`), 350);
  }
});
document.body.classList.toggle("privacy", !!state.settings.privacy);
renderSettings(); syncGuide(); syncNotifyDot(); applyLang(); checkQuotaAlerts();
if (state.settings.autoCheckUpdate !== false) setTimeout(() => checkForUpdates(), 1800);
if (state.adapters.some((a) => a.outdated)) {
  const old = state.adapters.filter((a) => a.outdated).map((a) => a.platform).join("、");
  setTimeout(() => notify(`更新提醒：${old} 适配器可能失效，去「更多→插件适配器」查看。`), 1200);
}
if (!state.settings.lastExport && state.settings.launches >= 2) {
  setTimeout(() => notify("备份提醒：还没导出过配置，去设置里导出一份。"), 2600);
}
})();
