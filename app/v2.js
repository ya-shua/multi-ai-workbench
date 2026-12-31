// 多AI智能工作台 v0.3.0 新增模块：定时/模板/天梯/教程/看板/账本/文件/记忆/插件/手机/通知等
// 前端原型模拟；真实平台请求层与桌面打包见 docs/DESKTOP.md 与 adapters/ 骨架。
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
    settings: { followProxy: true, proxyDetected: false, proxyAddr: "http://127.0.0.1:7890",
      privacy: false, lang: "zh", safety: "balanced", offline: false, lastExport: 0, launches: 0, quotaAlertThreshold: 20,
      signinMethod: "browser", phoneReminderEnabled: true, phoneReminderTime: "08:30",
      updateSourceUrl: "https://raw.githubusercontent.com/ya-shua/multi-ai-workbench/main/version.json",
      autoCheckUpdate: true, lastUpdateCheck: 0, dismissedUpdateVersion: "" },
    guide: { done: false, step: 0, firstTask: false },
    schedule: { signinEnabled: true, signinTime: "08:30", dispatchEnabled: false,
      dispatchTime: "09:00", dispatchText: "整理今天的热点选题，监工汇总汇报", log: [], signedDays: {},
      makeupEnabled: true, lastAutoSigninDate: "", lastAutoDispatchDate: "", lastReminderDate: "" },
    tutorialDone: {}, favorites: ["做一个校园防钓鱼邮件宣传方案", "帮我把这周的实验记录整理成报告"],
    board: [
      { id: "b1", title: "演示任务：防钓鱼宣传方案", col: "doing", score: 0 },
      { id: "b2", title: "整理号池额度，补签到", col: "todo", score: 0 },
      { id: "b3", title: "评审文案终稿", col: "review", score: 4 },
      { id: "b4", title: "搭建组织架构", col: "done", score: 5 },
    ],
    quotaLedger: [
      { day: "周一", in: 120, out: 80 }, { day: "周二", in: 110, out: 95 },
      { day: "周三", in: 130, out: 70 }, { day: "周四", in: 90, out: 105 },
      { day: "周五", in: 140, out: 88 }, { day: "周六", in: 100, out: 60 },
      { day: "今天", in: 0, out: 0 },
    ],
    ledgerLog: [], notifications: [
      { id: "n1", text: "欢迎使用 v0.5.0 便携版：免安装双击运行，更新下载新版 exe 覆盖旧文件，数据存本地不丢。", ts: Date.now(), read: false },
    ],
    files: [
      { id: "f1", name: "防钓鱼宣传方案.md", ver: 3, from: "文案组", content: "# 防钓鱼宣传方案\n核心句：先核对发件地址，再点链接。", ts: Date.now() - 86400000 },
      { id: "f2", name: "页面组件清单.txt", ver: 2, from: "前端组", content: "header / card / dialog / toast", ts: Date.now() - 43200000 },
    ],
    memory: {}, adapters: null, offlineQueue: [], appliedTemplate: null, customTemplates: [], phonePaired: false, quotaAlerted: {},
    devices: { pcOnline: true, phoneOnline: true, lockOwner: null, lockAt: 0 },
    signinHistory: null, signinQueue: [],
  };
}
const D = defaults();
for (const k of Object.keys(D)) if (state[k] === undefined) state[k] = D[k];
for (const k of Object.keys(D.settings)) if (state.settings[k] === undefined) state.settings[k] = D.settings[k];
for (const k of Object.keys(D.schedule)) if (state.schedule[k] === undefined) state.schedule[k] = D.schedule[k];
state.devices ||= D.devices;
for (const k of Object.keys(D.devices)) if (state.devices[k] === undefined) state.devices[k] = D.devices[k];
state.signinQueue ||= [];
if (!Array.isArray(state.customTemplates)) state.customTemplates = [];
if (!Array.isArray(state.signinHistory)) {
  // 演示用近 6 天签到历史（真实版由桌面/手机执行记录写入）
  state.signinHistory = [];
  const demoNames = [["监工（DeepSeek-01）","DeepSeek"],["文案组长（豆包-01）","豆包"],["小前端（Kimi-01）","Kimi"],["样式通义（通义-01）","通义"]];
  for (let d = 6; d >= 1; d--) demoNames.forEach(([name, platform], i) => {
    const ts = Date.now() - d * 86400000 + i * 420000;
    const fail = (d === 3 && i === 1) ? "验证码" : (d === 5 && i === 2) ? "接口失效" : "";
    state.signinHistory.push({ ts, date: localDateStr(new Date(ts)), accountId: "", name, platform,
      add: fail ? 0 : 8 + ((d + i * 3) % 12), status: fail ? "fail" : "ok", reason: fail,
      method: i % 2 ? "request" : "browser", device: i % 2 ? "phone" : "pc" });
  });
}
for (const a of state.accounts) {
  a.mode ||= a.apiKey ? "key" : (a.platform.includes("Ollama") ? "local" : "account");
  a.loginStatus ||= a.mode === "key" ? "Key已配置" : a.mode === "local" ? "本地就绪" : "已登录";
  a.modelName ||= ""; a.risk ||= ""; a.avatarId ||= ""; a.avatarCustom ||= ""; delete a.health;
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
function checkQuotaAlerts(opts = {}) {
  const th = quotaThreshold();
  state.quotaAlerted ||= {};
  let changed = false;
  for (const a of state.accounts) {
    const low = !a.disabled && a.quotaPercent < th;
    if (low && !state.quotaAlerted[a.id]) {
      state.quotaAlerted[a.id] = true; changed = true;
      notify(`额度提醒：${displayName(a)} 只剩 ${a.quotaPercent}%，低于提醒阈值 ${th}%，记得签到或换号。`, { silent: !!opts.silent });
    } else if (!low && state.quotaAlerted[a.id]) {
      delete state.quotaAlerted[a.id]; changed = true;
    }
  }
  if (changed) saveState();
}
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

const switchHtml = (id, on) => `<label class="switch"><input type="checkbox" id="${id}" ${on ? "checked" : ""}><i></i></label>`;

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
             ["脚本组","DeepSeek","DeepSeek V4 深度思考版","脚本结构与逻辑","推理强且免费额度足"],
             ["分镜组","GPT","GPT-5.2","分镜与画面","画面理解与生成强"],
             ["资料组","Kimi","Kimi K2","长资料整合核事实","长文本国内直连不用代理"],
             ["评审组","Claude","Claude Sonnet 4.5","评审把关","文案判断细，换平台不护短"]] },
  { id: "code", name: "代码编写", desc: "需求、开发、测试、评审一条龙。",
    cn: [["需求组","Kimi","Kimi K2","拆需求读文档","长文档一次读完"],
         ["前端组","通义","通义千问 Qwen3 Max","页面与样式","前端代码均衡"],
         ["后端组","DeepSeek","DeepSeek V4 深度思考版","接口与逻辑","推理与代码强"],
         ["测试组","智谱","智谱 GLM-4.6","边界与用例","工具调用稳，适合列用例"],
         ["评审组","DeepSeek","DeepSeek V4 通用版","代码评审","换档位评审，省额度"]],
    global: [["需求组","Gemini","Gemini 3 Pro","拆需求","长上下文读整仓文档"],
             ["前端组","GPT","GPT-5.2","前端开发","前端与视觉理解强"],
             ["后端组","DeepSeek","DeepSeek V4 深度思考版","接口与逻辑","代码推理强、免费额度足"],
             ["测试组","智谱","智谱 GLM-4.6","边界与用例","国内直连，批量跑用例省代理"],
             ["评审组","Claude","Claude Sonnet 4.5","代码评审","评审细致，换平台不护短"]] },
  { id: "plugin", name: "插件创造", desc: "给工作台自己造平台适配器，自产自销。",
    cn: [["调研组","Kimi","Kimi K2","调研平台规则","长文档整理规则"],
         ["设计组","DeepSeek","DeepSeek V4 深度思考版","接口设计","推理排接口结构"],
         ["开发组","通义","通义千问 Qwen3 Max","写适配器代码","代码均衡"],
         ["文档组","豆包","豆包 2.2 Pro","写使用文档","中文说明口语化"]],
    global: [["调研组","Gemini","Gemini 3 Pro","调研国外平台","国外资料覆盖全"],
             ["设计组","Claude","Claude Sonnet 4.5","接口设计","设计判断细"],
             ["开发组","DeepSeek","DeepSeek V4 深度思考版","写适配器代码","代码强、额度足"],
             ["文档组","豆包","豆包 2.2 Pro","写中文使用文档","中文文档国内模型更顺"]] },
  { id: "study", name: "学习研究", desc: "资料、讲解、出题，备考与自学。",
    cn: [["资料组","Kimi","Kimi K2","整理资料","长文本归纳"],
         ["讲解组","DeepSeek","DeepSeek V4 深度思考版","讲清概念","推理拆解概念"],
         ["出题组","智谱","智谱 GLM-4.6","出练习题","出题格式稳"],
         ["答疑组","豆包","豆包 2.2 Pro","口语化答疑","说话像真人，好懂"]],
    global: [["资料组","Gemini","Gemini 3 Pro","整理国外资料","长文本与多模态"],
             ["讲解组","Claude","Claude Sonnet 4.5","讲清概念","讲解细腻"],
             ["出题组","DeepSeek","DeepSeek V4 通用版","出练习题","出题快、免费额度足"],
             ["答疑组","豆包","豆包 2.2 Pro","中文口语化答疑","中文答疑更地道"]] },
  { id: "office", name: "日常办公", desc: "写作、表格、翻译，普通用户最常用。",
    cn: [["写作组","豆包","豆包 2.2 Pro","通知与文案","中文文案顺"],
         ["记忆组","Today AI","Today AI 国内版 · 个人智能体","长期记忆与早晚简报","记住偏好并主动提醒，适合当日常管家"],
         ["表格组","通义","通义千问 Qwen3 Plus","表格处理","快且省额度"],
         ["翻译组","DeepSeek","DeepSeek V4 通用版","翻译校对","翻译均衡"]],
    global: [["写作组","Claude","Claude Sonnet 4.5","英文写作润色","英文文笔强"],
             ["中文组","豆包","豆包 2.2 Pro","中文通知文案","中文语感国内模型占优"],
             ["记忆组","Today AI","Today AI 国内版 · 个人智能体","长期记忆与早晚简报","国内直连，记住偏好并主动提醒"],
             ["表格组","GPT","GPT-5.2 mini","表格处理","快、省额度"],
             ["翻译组","DeepSeek","DeepSeek V4 通用版","中英翻译校对","双语校对稳、直连"]] },
  { id: "blank", name: "空白模板", desc: "从零自己搭组织。", cn: [], global: [] },
];
// 综合评分示例（公开榜单量级整理，非官方精确分数，待定期更新）
const LADDER = [
  // [完整型号, 平台, 档位, 区域, 综合评分示例, 擅长, 免费, 热门, 最新, 适合, 需代理, 版本差异]
  ["DeepSeek V4 深度思考版","DeepSeek","V4 · 深度思考","cn",92,["推理","代码"],1,1,1,"脚本组/后端组",0,"V4 通用版的深度思考档：先想后答，推理与代码更强，速度慢一些，适合难题与脚本逻辑。"],
  ["豆包 2.2 Pro","豆包","2.2 · Pro","cn",88,["文案","速度","制图"],1,1,1,"选题组/文案组",0,"2.2 的 Pro 档：比 2.1 文案与制图更强、响应更快，是豆包当前主力档。"],
  ["Kimi K2","Kimi","K2 · 长文本","cn",87,["长文本","推理"],1,1,0,"资料组",0,"K2 代：长文本处理与资料整合强，适合喂长文档；日常短文案用豆包更快。"],
  ["Today AI 国内版 · 个人智能体","Today AI","国内版 · 个人智能体","cn",85,["长文本","文案"],1,1,1,"记忆组/简报组",0,"国内个人智能体：卖点是可编辑长期记忆、早晚简报与云电脑持续执行；具体底层型号未公开，适合记偏好、盯进度、做日常管家，不替代深度推理主力。"],
  ["DeepSeek V4 通用版","DeepSeek","V4 · 通用","cn",86,["文案","速度"],1,1,0,"文案组",0,"V4 标准档：速度快、通用均衡；复杂推理切深度思考版。"],
  ["通义千问 Qwen3 Max","通义","Qwen3 · Max","cn",86,["代码","推理"],1,0,1,"前端组/评审组",0,"Qwen3 旗舰档 Max：代码与推理最强；Plus 档更快更省额度。"],
  ["智谱 GLM-4.6","智谱","GLM-4.6","cn",84,["代码","推理"],1,0,0,"测试组",0,"GLM-4.6 代：代码与工具调用均衡，适合测试与评审备用。"],
  ["豆包 2.1","豆包","2.1 · 标准","cn",83,["文案","速度"],1,0,0,"初稿",0,"上一代标准档：够用且省额度，适合初稿与批量短文案；主力建议 2.2 Pro。"],
  ["通义千问 Qwen3 Plus","通义","Qwen3 · Plus","cn",82,["速度","文案"],1,0,0,"日常办公",0,"Qwen3 Plus 档：速度与额度更友好，日常任务够用；难题切 Max。"],
  ["硅基流动 Qwen3 聚合版","硅基流动","聚合 · Qwen3","cn",82,["速度","代码"],1,0,0,"评审/备用",0,"聚合平台上的 Qwen3：一个 Key 调多模型，适合评审与备用顶替。"],
  ["Ollama Qwen3 8B 本地版","Ollama","本地 · 8B","cn",68,["速度"],1,0,0,"离线兜底",0,"本地 8B 小模型：断网可用、不耗额度，能力弱于云端，只做兜底。"],
  ["Claude Opus 4.5","Claude","Opus 4.5 · 旗舰","global",96,["推理","文案","代码"],0,1,1,"文案组/评审组",1,"Opus 4.5 旗舰档：推理与长文最强、额度最贵；日常用 Sonnet 4.5 更划算。"],
  ["GPT-5.2","GPT","5.2 · 旗舰","global",95,["推理","代码","制图"],0,1,1,"研发/评审",1,"GPT-5.2 旗舰版：综合最强；轻量任务用 GPT-5.2 mini 省额度。"],
  ["Gemini 3 Pro","Gemini","3 · Pro","global",93,["长文本","推理","制图"],0,1,0,"资料组",1,"Gemini 3 Pro 档：长文本与多模态强；Flash 档速度优先。"],
  ["Grok 4.1","Grok","4.1 · 旗舰","global",91,["速度","推理"],1,1,1,"选题组",1,"Grok 4.1 旗舰版：实时热点与速度强；Fast 档更快但推理弱一些。"],
  ["Claude Sonnet 4.5","Claude","Sonnet 4.5 · 主力","global",90,["文案","代码","速度"],1,1,0,"文案组",1,"Sonnet 4.5 主力档：文案代码均衡、速度快，日常首选；难题切 Opus 4.5。"],
  ["Gemini 3 Flash","Gemini","3 · Flash","global",85,["速度","长文本"],1,0,1,"资料组/日常",1,"Gemini 3 Flash 档：快且省额度，适合批量整理；深度分析切 Pro。"],
  ["GPT-5.2 mini","GPT","5.2 · mini","global",84,["速度","文案"],1,0,0,"日常办公",1,"GPT-5.2 轻量档 mini：速度快、额度省，适合日常短任务。"],
  ["Grok 4.1 Fast","Grok","4.1 · Fast","global",83,["速度"],1,0,0,"选题组",1,"Grok 4.1 Fast 档：响应最快，适合追热点初筛；结论需旗舰版复核。"],
  ["Claude Haiku 4.5","Claude","Haiku 4.5 · 轻量","global",80,["速度","文案"],1,0,0,"初稿/批量",1,"Haiku 4.5 轻量档：最快最省，适合批量初稿；质量要求高切 Sonnet。"],
].map(([name,platform,tier,region,score,tags,free,hot,isNew,fit,proxy,diff]) =>
  ({ name, platform, tier, region, score, tags, free: !!free, hot: !!hot, isNew: !!isNew, fit, proxy: !!proxy, diff }));
const TUTORIALS = [
  ["豆包","文案口语化、选题、制图","每日签到领额度（以平台活动为准）","手机号注册 → 登录 → 回工作台添加账号模式"],
  ["DeepSeek","深度推理、代码、脚本逻辑","免费额度较慷慨","注册 → 登录 → 添加账号或填Key"],
  ["Kimi","长文本、查资料","签到/活动领额度","注册 → 登录 → 添加账号"],
  ["Today AI","长期记忆、早晚简报、云电脑持续执行","国内版免费额度（以平台活动为准）","注册国内版 → 登录 → 回工作台添加账号模式；先给最小权限，确认记忆范围再逐步授权"],
  ["通义","代码、表格、评审","活动领额度","注册 → 登录 → 添加账号"],
  ["智谱","代码、推理","新用户礼包额度","注册 → 登录 → 添加账号或填Key"],
  ["硅基流动","聚合多模型、评审备用","注册送额度","注册 → 拿Key → Key模式添加"],
  ["Ollama（本地）","离线兜底、隐私","本地运行不耗额度","装Ollama → 拉模型 → 本地模式添加"],
];
if (!state.adapters) state.adapters = ["豆包","DeepSeek","Kimi","通义","智谱","硅基流动","Today AI","Claude","GPT","Gemini","Grok"]
  .map((p, i) => ({ id: "ad" + i, platform: p, version: "0.3.0", enabled: true, outdated: p === "Grok" }));
if (!state.adapters.some((a) => a.platform === "Today AI"))
  state.adapters.push({ id: "ad-today-ai", platform: "Today AI", version: "0.4.0", enabled: true, outdated: false });

// ---------- 定时任务中心 ----------
const SAFETY = { conservative: { label: "保守", gap: [8, 15], skip: 0.18 },
  balanced: { label: "均衡", gap: [3, 8], skip: 0.08 }, aggressive: { label: "激进", gap: [0.5, 2], skip: 0.02 } };
function shuffled(arr) { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
let signing = false;
let signinRun = null; // {device,method,total,done,current,gained,failures,paused,cancelled,startedAt,etaSec,switchedOut}
const FAIL_INFO = {
  "验证码": { tip: "平台要求人机验证，自动签到过不了。", action: "打开验证（模拟）" },
  "掉线": { tip: "登录已过期，需要重新扫码登录。", action: "重新登录（模拟）" },
  "风控": { tip: "触发风控标记，建议降频、少签几天。", action: "降频处理" },
  "接口失效": { tip: "平台改版，适配器可能失效。", action: "检查适配器更新" },
};
function signinTargets(onlyIds) {
  return shuffled(state.accounts.filter((a) => a.mode === "account" && (!a.disabled || (onlyIds && onlyIds.includes(a.id)))));
}
function deviceLabel(d) { return d === "phone" ? "手机端" : "电脑端"; }
function methodLabel(m) { return m === "browser" ? "内置浏览器模拟点击" : "请求签到"; }
function recordSignin(a, add, status, reason, method, device) {
  state.signinHistory.unshift({ ts: Date.now(), date: todayStr(), accountId: a.id, name: displayName(a),
    platform: a.platform, add, status, reason: reason || "", method, device });
  state.signinHistory = state.signinHistory.slice(0, 300);
}
function quotaFly(add, name) {
  const el = document.createElement("div"); el.className = "quota-fly";
  el.textContent = `+${add}% 额度到账 · ${name}`;
  document.body.appendChild(el); setTimeout(() => el.remove(), 2400);
}
function signinProgressHtml() {
  const r = signinRun;
  if (!r) {
    const signed = state.schedule.signedDays[todayStr()];
    return `<div class="signin-progress"><div class="sp-top"><b>${signed ? "今日已签到 ✓" : "今日未签到"}</b>
      <span class="hint">${state.accounts.filter((a) => a.mode === "account" && !a.disabled).length} 个账号模式账号在签到队列</span></div></div>`;
  }
  const pct = r.total ? Math.round(r.done / r.total * 100) : 100;
  return `<div class="signin-progress">
    <div class="sp-top"><b>${r.cancelled ? "已取消" : !r.active ? "签到完成" : r.paused ? "已暂停" : r.silent ? "自动签到中（静默）" : "签到中"} · 已签 ${r.done}/${r.total}</b>
    <span class="hint">${deviceLabel(r.device)} · ${methodLabel(r.method)}${r.current ? " · 当前 " + esc(r.current) : ""}${r.etaSec ? ` · 预计剩余约 ${r.etaSec} 秒（演示加速）` : ""}</span></div>
    <div class="sp-bar"><div class="sp-fill" style="width:${pct}%"></div></div>
    <div class="sp-top"><span class="hint">本轮已领 +${r.gained}%${r.failures.length ? ` · 失败 ${r.failures.length} 个` : ""}</span>
    <span class="v2-row" style="margin:0">
      ${r.active && !r.paused ? '<button data-signin-op="pause">暂停</button>' : ""}
      ${r.active && r.paused ? '<button data-signin-op="resume" class="primary">继续</button>' : ""}
      ${r.active ? '<button data-signin-op="cancel">取消</button>' : ""}
      ${!r.active && r.failures.length ? '<button data-signin-op="retry" class="primary">失败重试</button>' : ""}
    </span></div></div>`;
}
function failuresHtml() {
  const fails = (signinRun && signinRun.failures.length ? signinRun.failures
    : state.signinHistory.filter((h) => h.status === "fail" && h.date === todayStr())
      .map((h) => ({ accountId: h.accountId, name: h.name, reason: h.reason })));
  if (!fails.length) return '<p class="hint">暂无签到失败。失败会按验证码 / 掉线 / 风控 / 接口失效分类，并给出处理入口。</p>';
  return fails.map((f) => `<div class="fail-row"><div><b>${esc(f.name)}</b>
    <span class="tag hot">${esc(f.reason)}</span><div class="hint">${esc((FAIL_INFO[f.reason] || {}).tip || "")}</div></div>
    <button data-fail-fix="${esc(f.accountId)}" data-fail-reason="${esc(f.reason)}">${esc((FAIL_INFO[f.reason] || {}).action || "处理")}</button></div>`).join("");
}
function weeklyReportHtml() {
  const since = Date.now() - 7 * 86400000;
  const rows = state.signinHistory.filter((h) => h.ts >= since);
  const ok = rows.filter((h) => h.status === "ok"), fail = rows.filter((h) => h.status === "fail");
  const gained = ok.reduce((t, h) => t + h.add, 0);
  const rate = rows.length ? Math.round(ok.length / rows.length * 100) : 0;
  const byReason = {};
  fail.forEach((h) => byReason[h.reason] = (byReason[h.reason] || 0) + 1);
  const days = [...Array(7)].map((_, i) => {
    const d = new Date(Date.now() - (6 - i) * 86400000), key = localDateStr(d);
    return { label: "日一二三四五六"[d.getDay()], add: rows.filter((h) => h.date === key).reduce((t, h) => t + h.add, 0) };
  });
  const max = Math.max(1, ...days.map((d) => d.add));
  return `<div class="weekly-stats">
      <div><b>+${gained}%</b><span>近7天领取</span></div>
      <div><b>${ok.length}/${rows.length}</b><span>成功 / 尝试</span></div>
      <div><b>${rate}%</b><span>成功率</span></div>
      <div><b>${fail.length}</b><span>失败${Object.keys(byReason).length ? "（" + Object.entries(byReason).map(([k, v]) => k + v).join("、") + "）" : ""}</span></div>
    </div>
    <div class="chart" style="height:96px">${days.map((d) => `<div class="chart-col">
      <span>+${d.add}</span><div class="chart-bar" style="height:${Math.max(4, d.add / max * 58)}px;width:55%"></div><span>周${d.label}</span></div>`).join("")}</div>`;
}
function devicesHtml() {
  const d = state.devices;
  const lock = signinRun && signinRun.active ? signinRun.device : d.lockOwner;
  return `<div class="device-row">
    <div class="device-card ${d.pcOnline ? "on" : ""}"><b>🖥 电脑端</b><span>${d.pcOnline ? "在线" : "离线（关机/未开）"}</span>
      <button data-device-toggle="pcOnline">${d.pcOnline ? "模拟关机" : "模拟开机"}</button></div>
    <div class="device-card ${d.phoneOnline ? "on" : ""}"><b>📱 手机端</b><span>${d.phoneOnline ? "在线" : "离线"}</span>
      <button data-device-toggle="phoneOnline">${d.phoneOnline ? "模拟离线" : "模拟上线"}</button></div>
    <div class="device-card lock"><b>签到锁</b><span>${lock ? deviceLabel(lock) + " 正在执行，另一端自动跳过防重复" : "空闲，谁先触发谁签"}</span></div>
  </div>`;
}
function bindSigninOps(root) {
  if (!root) return;
  root.querySelectorAll("[data-signin-op]").forEach((b) => b.onclick = () => {
    if (!signinRun) return;
    if (b.dataset.signinOp === "pause") signinRun.paused = true;
    if (b.dataset.signinOp === "resume") signinRun.paused = false;
    if (b.dataset.signinOp === "cancel") { signinRun.cancelled = true; signinRun.paused = false; }
    if (b.dataset.signinOp === "retry") {
      const ids = signinRun.failures.map((f) => f.accountId);
      runSignin(true, { device: signinRun.device, onlyIds: ids });
      return;
    }
    updateSigninUI();
  });
  root.querySelectorAll("[data-fail-fix]").forEach((b) => b.onclick = () => fixSigninFailure(b.dataset.failFix, b.dataset.failReason));
  root.querySelectorAll("[data-device-toggle]").forEach((b) => b.onclick = () => {
    const k = b.dataset.deviceToggle;
    state.devices[k] = !state.devices[k]; saveState();
    notify(`${k === "pcOnline" ? "电脑端" : "手机端"}已${state.devices[k] ? "上线" : "离线"}（模拟）。` +
      (!state.devices.pcOnline && state.devices.phoneOnline ? "电脑关着，手机端照样一键签到、派活。" : ""));
    refreshSigninViews();
  });
}
function fixSigninFailure(accountId, reason) {
  const a = byId(accountId);
  if (a) {
    if (reason === "掉线") a.loginStatus = "已登录";
    if (reason === "风控") { a.risk = ""; } // 降频处理：不清号不禁用，否则失败重试进不了队列
    if (reason === "验证码") a.captchaCleared = true;
    if (reason === "接口失效") {
      const ad = state.adapters.find((x) => x.platform === a.platform);
      if (ad) ad.outdated = false;
    }
    saveState();
  }
  if (signinRun) signinRun.failures = signinRun.failures.filter((f) => !(f.accountId === accountId && f.reason === reason));
  notify(reason === "风控" ? "已降频处理并清除风控标记，建议该号少签几天；可点失败重试。"
    : `${reason}已处理（模拟），点「失败重试」再签一次。`);
  refreshSigninViews(); refreshAll();
}
function updateSigninUI() {
  document.querySelectorAll(".signin-progress-slot").forEach((el) => { el.innerHTML = signinProgressHtml(); bindSigninOps(el); });
  document.querySelectorAll(".signin-failures-slot").forEach((el) => { el.innerHTML = failuresHtml(); bindSigninOps(el); });
  document.querySelectorAll(".devices-slot").forEach((el) => { el.innerHTML = devicesHtml(); bindSigninOps(el); });
  const mini = $2("#signin-mini");
  if (mini) {
    const r = signinRun;
    // 自动静默签到默认不显示小窗、不遮挡；手动签到显示，可点 ✕ 关闭（不取消签到）
    mini.hidden = !(r && r.active && !r.silent && !r.miniClosed);
    if (r && r.active && !mini.hidden) {
      const pct = r.total ? Math.round(r.done / r.total * 100) : 0;
      mini.innerHTML = `<button class="mini-close" title="关闭小窗（签到继续，进度去「定时」看）">✕</button>
        <b>签到进度 ${r.done}/${r.total}</b><span>${r.paused ? "已暂停" : "当前 " + esc(r.current || "准备中")}</span>
        <div class="sp-bar"><div class="sp-fill" style="width:${pct}%"></div></div><span class="hint">点开看详情</span>`;
      mini.onclick = () => gotoView(r.device === "phone" ? "phone" : "schedule");
      const closeBtn = mini.querySelector(".mini-close");
      if (closeBtn) closeBtn.onclick = (e) => { e.stopPropagation(); r.miniClosed = true; updateSigninUI(); };
    }
  }
  const shade = $2("#phone-shade-progress");
  if (shade && signinRun) shade.innerHTML = signinProgressHtml(), bindSigninOps(shade);
}
function refreshSigninViews() {
  if (!$2("#schedule-view").hidden) renderSchedule();
  if (!$2("#phone-view").hidden) renderPhoneApp();
  updateSigninUI();
}
async function browserStage(a, phase, extra) {
  const stage = $2("#browser-stage");
  if (!stage) { await wait(450); return; }
  const btnText = phase === "open" ? "打开账号窗口…" : phase === "click" ? "点击「签到领额度」" :
    phase === "done" ? extra : "关闭窗口，释放内存";
  stage.innerHTML = `<div class="browser-win ${phase}">
    <div class="browser-bar"><i></i><i></i><i></i><span>${esc(a.platform)} · ${esc(displayName(a))}（独立资料夹）</span></div>
    <div class="browser-body"><div class="browser-avatar avatar-wrap">${avatarHtml(a)}</div>
      <b>${esc(displayName(a))}</b><span class="hint">当前额度 ${a.quotaPercent}%</span>
      <button class="browser-signin-btn ${phase === "click" ? "clicking" : ""}" tabindex="-1">${phase === "done" ? esc(extra) : "签到领额度"}</button>
      <span class="hint">${btnText}</span></div></div>`;
  await wait(phase === "click" ? 500 : 350);
}
async function runSignin(manual, opts = {}) {
  const silent = opts.silent !== undefined ? !!opts.silent : !manual; // 定时自动签到默认静默
  const device = opts.device || "pc";
  const method = device === "phone" ? "request" : (opts.method || state.settings.signinMethod || "browser");
  if (signing) {
    notify(`签到锁被${deviceLabel(signinRun ? signinRun.device : "另一端")}占用，${deviceLabel(device)}本次自动跳过，防重复签到。`, { silent });
    return;
  }
  if (device === "pc" && !state.devices.pcOnline) { notify("电脑端离线（关机），请用手机端一键签到。", { silent }); return; }
  if (device === "phone" && !state.devices.phoneOnline) { notify("手机端离线，先让手机上线再签到。", { silent }); return; }
  let targets = signinTargets(opts.onlyIds);
  if (opts.onlyIds) targets = targets.filter((a) => opts.onlyIds.includes(a.id));
  if (!targets.length) { notify("签到队列为空：先在号池用账号模式添加并登录账号。", { silent }); return; }
  signing = true;
  state.devices.lockOwner = device; state.devices.lockAt = Date.now(); saveState();
  const sf = SAFETY[state.settings.safety] || SAFETY.balanced;
  signinRun = { active: true, device, method, manual: !!manual, silent, miniClosed: false,
    total: targets.length, done: 0, current: "",
    gained: 0, failures: [], paused: false, cancelled: false, startedAt: Date.now(), etaSec: 0, switchedOut: false };
  const log = (t) => { state.schedule.log.unshift(`[${new Date().toLocaleTimeString()}] ${t}`); saveState(); renderScheduleLog(); };
  log(`${deviceLabel(device)}开始${manual ? "一键" : "定时"}签到（${methodLabel(method)}）：错峰乱序 ${targets.length} 个账号，安全档位「${sf.label}」（演示加速，间隔分钟压缩为秒）。另一端已锁定跳过。`);
  updateSigninUI();
  for (const a of targets) {
    if (signinRun.cancelled) break;
    while (signinRun.paused && !signinRun.cancelled) { signinRun.current = "暂停中"; updateSigninUI(); await wait(400); }
    if (signinRun.cancelled) break;
    signinRun.current = displayName(a);
    signinRun.etaSec = Math.max(1, Math.round((targets.length - signinRun.done) * (method === "browser" ? 1.6 : 1)));
    updateSigninUI();
    const gap = sf.gap[0] + Math.random() * (sf.gap[1] - sf.gap[0]);
    if (method === "browser") {
      await browserStage(a, "open"); await browserStage(a, "click");
    } else {
      await wait(Math.min(gap * 220, 2200));
    }
    // 失败分类：掉线/风控确定触发；验证码/接口失效小概率，处理后重试可成功
    let reason = "";
    if (loggedOut(a)) reason = "掉线";
    else if (a.risk) reason = "风控";
    else if (!a.captchaCleared && Math.random() < 0.08) reason = "验证码";
    else if (Math.random() < 0.04) reason = "接口失效";
    if (!reason && Math.random() < sf.skip && !opts.onlyIds) {
      log(`${displayName(a)} 本次跳过（模拟真人漏签），下次补签。`);
      recordSignin(a, 0, "skip", "漏签跳过", method, device);
      if (method === "browser") await browserStage(a, "done", "本次跳过");
    } else if (reason) {
      signinRun.failures.push({ accountId: a.id, name: displayName(a), reason });
      recordSignin(a, 0, "fail", reason, method, device);
      log(`${displayName(a)} 签到失败（${reason}）：${FAIL_INFO[reason].tip}`);
      if (method === "browser") await browserStage(a, "done", "失败：" + reason);
    } else {
      const add = 5 + Math.floor(Math.random() * 16);
      setQuotaPercent(a, a.quotaPercent + add); signinRun.gained += add;
      a.loginStatus = "已登录"; a.risk = ""; a.captchaCleared = false;
      state.ledgerLog.unshift(`${todayStr()} ${displayName(a)} 签到 +${add}% → ${a.quotaPercent}%`);
      recordSignin(a, add, "ok", "", method, device);
      log(`${displayName(a)} 签到成功 +${add}%，当前 ${a.quotaPercent}%。`);
      if (!silent) quotaFly(add, displayName(a)); // 静默自动签到不飘字打扰
      if (method === "browser") await browserStage(a, "done", `✓ +${add}% 到账`);
      checkQuotaAlerts({ silent });
    }
    if (method === "browser") await browserStage(a, "close");
    signinRun.done++; saveState(); if (!silent) refreshAll(); updateSigninUI(); // 静默时不刷全界面打扰操作，结束统一刷新
  }
  const wasCancelled = signinRun.cancelled;
  const skippedCount = state.signinHistory.filter((h) => h.date === todayStr() && h.status === "skip" && h.ts >= signinRun.startedAt).length;
  if (!wasCancelled && signinRun.done >= signinRun.total && !signinRun.failures.length && !skippedCount)
    state.schedule.signedDays[todayStr()] = true; // 有失败/漏签不算今日签完，提醒与补签继续生效
  const today = state.quotaLedger[state.quotaLedger.length - 1];
  if (today) today.in += signinRun.gained;
  signinRun.active = false; signinRun.current = ""; signinRun.etaSec = 0;
  state.devices.lockOwner = null; saveState(); signing = false;
  log(wasCancelled ? `签到已取消，已领 +${signinRun.gained}%，失败 ${signinRun.failures.length} 个。`
    : `签到完成，本轮共领 +${signinRun.gained}%，失败 ${signinRun.failures.length} 个。`);
  notify(wasCancelled ? `签到已取消 ${signinRun.done}/${signinRun.total}，共领 +${signinRun.gained}%。`
    : `签到完成 ${signinRun.done}/${signinRun.total} ✓ 共领额度 +${signinRun.gained}%${signinRun.failures.length ? `，${signinRun.failures.length} 个失败` : ""}（详情见「定时」签到记录）`);
  refreshSigninViews(); refreshAll();
}


// ---------- 真定时引擎（预览版页面开着即生效；桌面版托盘常驻真离线） ----------
// 旧版只有开关和时间设置、没有到点检查，所以永远不会自动触发；这里每秒检查一次。
function timeToday(hm) {
  const [h, m] = String(hm || "08:30").split(":").map(Number);
  const d = new Date(); d.setHours(h || 0, m || 0, 0, 0); return d;
}
function nextSigninAt() {
  const s = state.schedule, now = new Date(), target = timeToday(s.signinTime);
  if (s.signedDays[todayStr()]) { target.setDate(target.getDate() + 1); return target; }
  if (now >= target && !s.makeupEnabled) { target.setDate(target.getDate() + 1); return target; }
  return target; // 未到点=今天目标；已错过且开补签=过去时间，倒计时显示立即补签
}
function fmtCountdown(ms) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), ss = sec % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
}
function updateCountdown() {
  const el = $2("#signin-countdown"); if (!el) return;
  const s = state.schedule;
  if (!s.signinEnabled) { el.textContent = "自动签到已关闭，打开开关后到点自动执行。"; return; }
  if (signing) { el.textContent = "⏳ 正在自动签到中…"; return; }
  const next = nextSigninAt(), diff = next - Date.now();
  const when = `${next.getMonth() + 1}月${next.getDate()}日 ${s.signinTime}`;
  el.innerHTML = diff <= 0
    ? `⏰ 已错过今天 ${s.signinTime}，<b>立即补签</b>（双端都离线则上线后补）`
    : `⏰ 下次自动签到：<b>${when}</b>，倒计时 <b>${fmtCountdown(diff)}</b>${s.signedDays[todayStr()] ? "（今天已签）" : ""}`;
}
function checkTimers() {
  const s = state.schedule, now = new Date();
  updateCountdown();
  // 自动签到：到点（或错过补签）+ 今天未签 + 未自动触发过 + 有一端在线
  if (s.signinEnabled && !signing && !s.signedDays[todayStr()] && s.lastAutoSigninDate !== todayStr()) {
    const due = now >= timeToday(s.signinTime) && (s.makeupEnabled || now - timeToday(s.signinTime) < 120000);
    const device = state.devices.pcOnline ? "pc" : state.devices.phoneOnline ? "phone" : null;
    if (due && device && !checkTimers._autoBusy) {
      checkTimers._autoBusy = true;
      const late = now - timeToday(s.signinTime) >= 120000;
      s.log.unshift(`[${now.toLocaleTimeString()}] 定时触发：${late ? "错过 " + s.signinTime + "，自动补签" : "到点 " + s.signinTime + " 自动签到"}（${deviceLabel(device)}执行）。`);
      saveState(); renderScheduleLog();
      // 静默触发：不弹窗、不跳界面；进度去「定时」看，完成只弹一个小提示
      runSignin(false, { device, silent: true }).finally(() => {
        checkTimers._autoBusy = false;
        // 只有真正跑完（或用户取消）才记今日已自动触发；队列为空/离线失败不烧掉机会
        if (signinRun && signinRun.done > 0) { s.lastAutoSigninDate = todayStr(); saveState(); }
      });
    }
  }
  // 定时派活
  if (s.dispatchEnabled && s.lastAutoDispatchDate !== todayStr() && now >= timeToday(s.dispatchTime)) {
    s.lastAutoDispatchDate = todayStr(); saveState();
    notify("⏰ 定时派活触发，监工开始干活。");
    submitTask(s.dispatchText);
  }
  // 手机签到提醒
  const st = state.settings;
  if (st.phoneReminderEnabled && s.lastReminderDate !== todayStr() && !s.signedDays[todayStr()]
      && now >= timeToday(st.phoneReminderTime)) {
    s.lastReminderDate = todayStr(); saveState();
    notify(`⏰ 今天还没签到（提醒 ${st.phoneReminderTime}），点手机端一键签到。`);
  }
}
setInterval(checkTimers, 1000);
setTimeout(checkTimers, 1500); // 打开页面先查一次：错过且开补签立即补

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
  const method = state.settings.signinMethod || "browser";
  $2("#schedule-view").innerHTML = `
    ${pageHead("定时", "自动签到静默进行，全部完成只弹一个小提示；进度与记录都在本页。", `<button class="primary" id="btn-signin-now">一键签到</button>`)}
    ${sectionTitle("自动签到", "错峰乱序 · 双端签到锁防重复")}
    <div class="v2-grid">
      <div class="v2-card"><h3>每日自动签到</h3>
        <div class="kv"><span>自动签到</span>${switchHtml("sw-signin", s.signinEnabled)}</div>
        <div class="kv"><span>签到时间</span><input type="time" id="signin-time" class="v2-input" value="${s.signinTime}"></div>
        <div class="kv"><span>错过自动补签</span>${switchHtml("sw-makeup", s.makeupEnabled)}</div>
        <div class="countdown" id="signin-countdown">计算下次签到…</div>
        <div class="signin-progress-slot"></div>
        <div class="v2-row"><button class="btn-text" id="btn-signin-test">设为 1 分钟后测试</button>
        <button class="btn-text" id="btn-goto-phone">去手机端签到</button></div>
        <p class="hint">预览版页面开着真定时；桌面版托盘常驻，电脑关机手机接管。</p></div>
      <div class="v2-card"><h3>签到方式</h3>
        <label class="method-card ${method === "browser" ? "sel" : ""}"><input type="radio" name="signin-method" value="browser" ${method === "browser" ? "checked" : ""}>
          <span><b>内置浏览器模拟点击（推荐）</b><br><small>逐个打开账号窗口像真人点签到，风控风险低，慢一点。</small></span></label>
        <label class="method-card ${method === "request" ? "sel" : ""}"><input type="radio" name="signin-method" value="request" ${method === "request" ? "checked" : ""}>
          <span><b>请求签到</b><br><small>直接发请求，快、省资源，风控风险更高。</small></span></label>
        <div class="kv"><span>安全档位</span><span>${SAFETY[state.settings.safety].label}（设置里调）</span></div>
        <div id="browser-stage"><p class="hint">模拟点击时，这里逐个演示打开窗口 → 点击签到 → 关闭。</p></div></div>
      <div class="v2-card"><h3>双端在线与签到锁</h3><div class="devices-slot"></div>
        <p class="hint">谁先触发谁签，另一端自动跳过；新登录账号自动加入签到队列。</p></div>
      <div class="v2-card"><h3>定时派活</h3>
        <div class="kv"><span>开关</span>${switchHtml("sw-dispatch", s.dispatchEnabled)}</div>
        <div class="kv"><span>时间</span><input type="time" id="dispatch-time" class="v2-input" value="${s.dispatchTime}"></div>
        <textarea class="v2-input" id="dispatch-text">${esc(s.dispatchText)}</textarea>
        <div class="v2-row"><button id="btn-dispatch-now">立即派活演示</button></div></div>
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
    notify(r.value === "browser" ? "签到方式：内置浏览器模拟点击（更安全）。" : "签到方式：请求签到（快，风控风险更高）。");
    renderSchedule();
  });
  $2("#btn-signin-now").onclick = () => runSignin(true, { device: "pc" });
  $2("#btn-goto-phone").onclick = () => gotoView("phone");
  $2("#sw-signin").onchange = (e) => { s.signinEnabled = e.target.checked; saveState(); updateCountdown(); notify("每日自动签到已" + (s.signinEnabled ? "开启，到点自动执行" : "关闭")); };
  $2("#signin-time").onchange = (e) => { s.signinTime = e.target.value; if (s.lastAutoSigninDate === todayStr() && !s.signedDays[todayStr()]) s.lastAutoSigninDate = ""; saveState(); updateCountdown(); checkTimers(); };
  $2("#sw-makeup").onchange = (e) => { s.makeupEnabled = e.target.checked; saveState(); updateCountdown(); checkTimers(); };
  $2("#btn-signin-test").onclick = () => {
    const t = new Date(Date.now() + 60000);
    s.signinTime = `${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`;
    s.signinEnabled = true; s.signedDays[todayStr()] = false; s.lastAutoSigninDate = "";
    saveState(); renderSchedule();
    notify(`已设为 ${s.signinTime} 自动签到（约 1 分钟后），到点静默执行不弹窗，进度在本页看。`);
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
  const accs = state.accounts;
  const avg = accs.length ? Math.round(accs.reduce((t, a) => t + a.quotaPercent, 0) / accs.length) : 0;
  const usableCount = accs.filter(usable).length;
  const queue = accs.filter((a) => a.mode === "account" && !a.disabled);
  const s = state.settings;
  $2("#phone-view").innerHTML = `
    ${pageHead("手机", "电脑关机也能签到派活；自动功能全是开关，不强行控制手机。")}
    <div class="phone-layout">
      <div class="phone-side">
        <div class="v2-card"><h3>双端接管</h3><div class="devices-slot"></div></div>
        <div class="v2-card"><h3>签到失败处理</h3><div class="signin-failures-slot"></div></div>
      </div>
      <div class="phone-frame phone-app">
        <div class="phone-status"><span>${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
          <span>${state.devices.phoneOnline ? "📶 在线" : "✈ 离线"} · 🔋 86%</span></div>
        ${phoneSwitchedOut ? `
        <div class="phone-shade">
          <p class="hint" style="color:#cbd5e1">已切出到桌面（模拟）· 签到在后台继续</p>
          <div class="shade-notify"><b>多AI智能工作台</b><div id="phone-shade-progress"></div></div>
          <button class="primary" id="phone-switch-in" style="width:100%">点通知切回 App</button>
        </div>` : `
        <div class="phone-head">多AI智能工作台 · 手机端</div>
        <div class="phone-body phone-app-body">
          <div class="phone-quota">
            <div><b>${avg}%</b><span>平均额度</span></div>
            <div><b>${usableCount}/${accs.length}</b><span>可用账号</span></div>
            <div><b>${queue.length}</b><span>签到队列</span></div>
          </div>
          <button class="primary phone-signin-btn" id="phone-signin">一键签到领额度</button>
          <div class="signin-progress-slot"></div>
          <div class="v2-row" style="justify-content:center">
            <button id="phone-switch-out">模拟切出看通知栏</button>
            <button id="phone-pair2">${state.phonePaired ? "已配对 ✓" : "扫码配对电脑"}</button>
          </div>
          <div class="phone-card">
            <div class="kv"><span>每日签到提醒</span>${switchHtml("phone-reminder", s.phoneReminderEnabled)}</div>
            <div class="kv"><span>提醒时间</span><input type="time" id="phone-reminder-time" class="v2-input" value="${s.phoneReminderTime}"></div>
            <p class="hint">到点弹通知「今天还没签到」，点通知进 App 一键搞定；已签则不打扰。</p>
            <button id="phone-remind-test">模拟到点提醒</button>
          </div>
          <div class="phone-card">
            <b>手机派活</b>
            <div style="display:flex;gap:8px;margin-top:9px"><input id="phone-task" class="v2-input" style="flex:1" placeholder="给监工发任务…">
            <button class="primary" id="phone-task-send">发送</button></div>
            <p class="hint">电脑关着也能发，团队在云端干活，汇报推送到手机。</p>
          </div>
          <div class="phone-card"><b>最近签到</b>
            <div class="log-list" style="max-height:150px">${state.signinHistory.slice(0, 8).map((h) =>
              `${h.date} ${esc(h.name)} ${h.status === "ok" ? "+" + h.add + "% ✓" : h.status === "fail" ? "失败·" + esc(h.reason) : "跳过"}（${deviceLabel(h.device)}）`).join("\n") || "暂无记录"}</div>
          </div>
        </div>`}
      </div>
    </div>`;
  updateSigninUI();
  const signinBtn = $2("#phone-signin");
  if (signinBtn) signinBtn.onclick = () => runSignin(true, { device: "phone" });
  const outBtn = $2("#phone-switch-out");
  if (outBtn) outBtn.onclick = () => { phoneSwitchedOut = true; renderPhoneApp();
    notify("已切出（模拟）：通知栏进度条继续更新，签完弹完成通知。"); };
  const inBtn = $2("#phone-switch-in");
  if (inBtn) inBtn.onclick = () => { phoneSwitchedOut = false; renderPhoneApp(); };
  const pairBtn = $2("#phone-pair2");
  if (pairBtn) pairBtn.onclick = () => { state.phonePaired = true; saveState(); notify("手机配对成功（模拟）。"); renderPhoneApp(); };
  const rem = $2("#phone-reminder");
  if (rem) rem.onchange = (e) => { s.phoneReminderEnabled = e.target.checked; saveState();
    notify("每日签到提醒已" + (s.phoneReminderEnabled ? `开启（${s.phoneReminderTime}）` : "关闭")); };
  const remTime = $2("#phone-reminder-time");
  if (remTime) remTime.onchange = (e) => { s.phoneReminderTime = e.target.value; saveState(); };
  const remTest = $2("#phone-remind-test");
  if (remTest) remTest.onclick = () => notify(state.schedule.signedDays[todayStr()]
    ? "提醒检查：今天已签到，不打扰 ✓" : `⏰ 今天还没签到（提醒 ${s.phoneReminderTime}），点手机端一键签到。`);
  const send = $2("#phone-task-send");
  if (send) send.onclick = () => {
    const v = $2("#phone-task").value.trim(); if (!v) return;
    notify("手机任务已发送，监工开始派活。");
    gotoView("chat"); submitTask(v);
  };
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
    ${pageHead("模板", "官方模板国内版全国内不用代理、国外版中外混搭；也可以新建自己的模板，或把当前组织一键存为模板。套用后每个位置可换账号。",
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
      <div class="kv"><span>${esc(p.path || p.group)} · ${esc(p.platform || "空缺")} ${esc(p.model || "")} · ${esc(p.job)}${p.leader ? " · 组长" : ""}${p.substitute ? "（顶替）" : ""}</span>
      <select class="v2-input" data-pos="${i}">
        <option value="">（空缺）</option>
        ${state.accounts.map((a) => `<option value="${a.id}" ${a.id === p.accountId ? "selected" : ""}>${esc(displayName(a))} ${a.quotaPercent}%</option>`).join("")}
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
  let list = LADDER.filter((m) => m.region === ladderRegion);
  if (ladderFilter === "free") list = list.filter((m) => m.free);
  if (ladderFilter === "paid") list = list.filter((m) => !m.free);
  if (["推理","代码","文案","制图","长文本","速度"].includes(ladderFilter)) list = list.filter((m) => m.tags.includes(ladderFilter));
  if (ladderKw) list = list.filter((m) => (m.name + m.platform + m.tags.join("")).toLowerCase().includes(ladderKw));
  // 优先：热门/免费/最新/最热靠前，其次分数
  list.sort((a, b) => ((b.hot + b.free + b.isNew) - (a.hot + a.free + a.isNew)) || b.score - a.score);
  $2("#ladder-view").innerHTML = `
    ${pageHead("天梯", "每条标明具体型号与档位，平台与型号分开显示。综合评分示例（公开榜单量级，非官方分数）· 更新 2026-12-30。热门 / 免费 / 最新优先。")}
    <div class="tabs">
      <button data-lr="cn" class="${ladderRegion === "cn" ? "active" : ""}">国产榜</button>
      <button data-lr="global" class="${ladderRegion === "global" ? "active" : ""}">全球榜</button>
      <select id="ladder-filter" class="v2-input">
        ${["all:全部","free:免费","paid:付费","推理:擅长推理","代码:擅长代码","文案:擅长文案","制图:擅长制图","长文本:擅长长文本","速度:速度快"]
          .map((o) => { const [v, t] = o.split(":"); return `<option value="${v}" ${ladderFilter === v ? "selected" : ""}>${t}</option>`; }).join("")}
      </select>
      <input id="ladder-search" class="v2-input" placeholder="搜索模型 / 平台" value="${esc(ladderKw)}">
    </div>
    <div id="ladder-list">${list.map((m, i) => `
      <div class="ladder-row" data-model="${esc(m.name)}"><div class="ladder-rank">${i + 1}</div><div>
        <div class="ladder-top"><span class="ladder-name">${esc(m.name)}${m.hot ? '<span class="tag hot">热门</span>' : ""}${m.free ? '<span class="tag free">免费</span>' : '<span class="tag">付费</span>'}${m.isNew ? '<span class="tag new">最新</span>' : ""}</span>
        <span class="ladder-score">${m.score}</span></div>
        <div class="ladder-meta">平台 ${esc(m.platform)} · 档位 ${esc(m.tier)} · 擅长 ${m.tags.join(" / ")} · 适合 ${m.fit} · ${m.proxy ? "需代理" : "国内直连"}</div>
        <div class="ladder-bar"><div class="ladder-fill" style="width:${m.score}%"></div></div>
      </div></div>`).join("") || '<p class="hint">没有符合筛选的模型。</p>'}</div>
    <div id="ladder-detail"></div>`;
  $2("#ladder-view").querySelectorAll("[data-lr]").forEach((b) =>
    b.onclick = () => { ladderRegion = b.dataset.lr; renderLadder(); });
  $2("#ladder-filter").onchange = (e) => { ladderFilter = e.target.value; renderLadder(); };
  $2("#ladder-search").oninput = (e) => { ladderKw = e.target.value.trim().toLowerCase(); renderLadder();
    const inp = $2("#ladder-search"); inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); };
  $2("#ladder-view").querySelectorAll("[data-model]").forEach((row) => row.onclick = () => {
    const m = LADDER.find((x) => x.name === row.dataset.model);
    $2("#ladder-detail").innerHTML = `<div class="v2-card ladder-detail"><h3>${esc(m.name)}</h3>
      <div class="kv"><span>平台 / 档位</span><span>${esc(m.platform)} · ${esc(m.tier)}</span></div>
      <div class="kv"><span>综合评分示例</span><span>${m.score}（更新 2026-12-30，非官方分数）</span></div>
      <div class="kv"><span>擅长 / 适合</span><span>${m.tags.join(" / ")} · ${m.fit}</span></div>
      <div class="kv"><span>免费 / 网络</span><span>${m.free ? "有免费额度，签到可领" : "以付费为主"} · ${m.proxy ? "需自备代理" : "国内直连"}</span></div>
      <p><b>版本差异：</b>${esc(m.diff)}</p>
      <div class="v2-row"><button class="primary" id="ladder-add">把 ${esc(m.platform)} 加进号池</button></div></div>`;
    $2("#ladder-add").onclick = () => { gotoView("quota"); renderPool(); $2("#pool-dialog").showModal(); };
  });
}

// ---------- 新手教程 ----------
function renderTutorial() {
  const doneCount = TUTORIALS.filter(([p]) => state.tutorialDone[p]).length;
  $2("#tutorial-view").innerHTML = `
    ${pageHead("教程", `注册后签到领免费额度，几个号叠起来就够组团队。推荐先豆包 + DeepSeek，进阶加 Kimi、通义。已完成 ${doneCount}/${TUTORIALS.length}。`)}
    <div class="v2-grid">${TUTORIALS.map(([p, good, quota, steps]) => `
      <div class="v2-card"><h3>${p} ${state.tutorialDone[p] ? '<span class="tag free">已完成 ✓</span>' : ""}</h3>
      <div class="kv"><span>擅长</span><span>${good}</span></div>
      <div class="kv"><span>签到额度</span><span>${quota}</span></div>
      <p class="hint">注册：${steps}</p>
      <div class="v2-row">
        <button data-reg="${p}">直达注册（占位链接）</button>
        <button data-done="${p}">${state.tutorialDone[p] ? "取消打勾" : "我注册好了，打勾"}</button>
      </div></div>`).join("")}</div>`;
  $2("#tutorial-view").querySelectorAll("[data-reg]").forEach((b) => b.onclick = () =>
    notify(`${b.dataset.reg} 注册直达链接为占位，桌面版填官方地址后一键直达。先按卡片步骤注册。`));
  $2("#tutorial-view").querySelectorAll("[data-done]").forEach((b) => b.onclick = () => {
    state.tutorialDone[b.dataset.done] = !state.tutorialDone[b.dataset.done];
    saveState(); renderTutorial();
  });
}

// ---------- 更多：看板 / 账本 / 文件 / 记忆 / 插件 / 手机 / 通知 ----------
let moreTab = "board";
const BOARD_COLS = [["todo","待办"],["doing","进行中"],["review","待评审"],["done","已完成"]];
function renderMore() {
  const tabs = [["board","看板"],["ledger","账本"],["files","文件"],["memory","记忆"],
    ["adapters","插件"],["notify","通知"],["fav","收藏"],
    ["org","组织"],["archive","档案"],["tutorial","教程"],["settings","设置"]];
  // 被搬进更多页的区块先停回停车位，避免重渲染被销毁
  const park = $2("#park");
  ["view-org","view-archive","view-settings"].forEach((id) => { const el = document.getElementById(id); if (el && park) { el.hidden = true; park.appendChild(el); } });
  const META = { board:["看板","任务待办到完成，评审打分在这里。"], ledger:["账本","签到领取与任务消耗，一眼看清。"],
    files:["文件","AI 产出存这里，带版本可导出。"], memory:["记忆","每组的偏好与历史结论，派活自动带上。"],
    adapters:["插件","每个平台一个适配器，失效会提醒更新。"], notify:["通知","任务完成、额度告急、登录过期都在这里。"],
    fav:["收藏","好用的派活话术存这里，一键再发。"], org:["组织","头—组—子组，改名、加子组、设组长。"],
    archive:["档案","任务单、监工汇报与留痕记录。"], tutorial:["教程","注册签到领免费额度。"],
    settings:["设置","代理、提醒、偏好与数据备份。"] };
  const [mt, ms] = META[moreTab] || ["更多",""];
  $2("#more-view").innerHTML = `
    ${pageHead(mt, ms)}
    <div class="tabs">${tabs.map(([id, t]) =>
      `<button data-more="${id}" class="${moreTab === id ? "active" : ""}">${t}</button>`).join("")}</div>
    <div id="more-body"></div>`;
  $2("#more-view").querySelectorAll("[data-more]").forEach((b) =>
    b.onclick = () => { moreTab = b.dataset.more; renderMore(); });
  ({ board: renderBoard, ledger: renderLedger, files: renderFiles, memory: renderMemory,
     adapters: renderAdapters, notify: renderNotify, fav: renderFav,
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
  const max = Math.max(1, ...state.quotaLedger.flatMap((d) => [d.in, d.out]));
  $2("#more-body").innerHTML = `
    <div class="v2-card"><h3>近 7 天领取 vs 消耗</h3>
    <div class="chart">${state.quotaLedger.map((d) => `
      <div class="chart-col"><span>+${d.in}</span><div class="chart-bar" style="height:${d.in / max * 78}px"></div>
      <div class="chart-bar out" style="height:${d.out / max * 78}px"></div><span>-${d.out}</span><span>${d.day}</span></div>`).join("")}
    </div><p class="hint">绿柱领取，橙柱消耗。</p></div>
    ${sectionTitle("领取记录")}<div class="v2-card">
    <div class="log-list">${state.ledgerLog.slice(0, 40).join("\n") || "暂无签到记录，去「定时」一键签到。"}</div></div>`;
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
      <button data-fver="${f.id}">存新版本</button><button class="btn-text danger" data-fdel="${f.id}">删除</button></div></div>`).join("") || '<p class="hint">暂无文件，任务完成后产出自动存入。</p>'}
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
    <div class="v2-toolbar"><button class="primary" id="ad-import">导入适配器</button>
    <button id="ad-check">检查更新</button><span class="hint">骨架代码在项目 adapters/ 目录</span></div>
    <div class="v2-grid">${state.adapters.map((a) => `
      <div class="v2-card"><h3>${esc(a.platform)} 适配器 <span class="badge">v${esc(a.version)}</span>
      ${a.outdated ? '<span class="tag hot">可能失效·待更新</span>' : '<span class="tag free">正常</span>'}</h3>
      <div class="kv"><span>启用</span>${switchHtml("ad-sw-" + a.id, a.enabled)}</div></div>`).join("")}</div>`;
  state.adapters.forEach((a) => {
    const el = $2("#ad-sw-" + a.id);
    if (el) el.onchange = (e) => { a.enabled = e.target.checked; saveState(); notify(`${a.platform} 适配器已${a.enabled ? "启用" : "停用"}`); };
  });
  $2("#ad-import").onclick = () => {
    const raw = prompt('粘贴适配器 JSON，如 {"platform":"新平台","version":"0.1.0"}'); if (!raw) return;
    try {
      const d = JSON.parse(raw);
      if (!d.platform) throw new Error("bad");
      state.adapters.push({ id: "ad" + Date.now(), platform: d.platform, version: d.version || "0.1.0", enabled: true, outdated: false });
      saveState(); renderAdapters(); notify(`适配器「${d.platform}」导入成功。`);
    } catch (e) { alert("JSON 无效，需要包含 platform 字段。"); }
  };
  $2("#ad-check").onclick = () => {
    const old = state.adapters.filter((a) => a.outdated);
    notify(old.length ? `发现 ${old.length} 个适配器可能失效：${old.map((a) => a.platform).join("、")}，请更新后再用。` : "全部适配器为最新。");
  };
}
function drawQr(canvas, seed) {
  const ctx = canvas.getContext("2d"); const n = 25, cell = canvas.width / n;
  let h = 2166136261;
  const rnd = () => { h ^= h << 13; h ^= h >> 17; h ^= h << 5; return ((h >>> 0) % 100) / 100; };
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.fillStyle = "#141a26";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (rnd() > 0.52) ctx.fillRect(x * cell, y * cell, cell, cell);
  for (const [x, y] of [[0,0],[n-7,0],[0,n-7]]) {
    ctx.fillRect(x * cell, y * cell, 7 * cell, 7 * cell);
    ctx.fillStyle = "#fff"; ctx.fillRect((x+1) * cell, (y+1) * cell, 5 * cell, 5 * cell);
    ctx.fillStyle = "#141a26"; ctx.fillRect((x+2) * cell, (y+2) * cell, 3 * cell, 3 * cell);
  }
}
function renderPhone() {
  const code = "WB-" + Math.floor(1000 + Math.random() * 9000);
  $2("#more-body").innerHTML = `
    <div class="v2-grid">
      <div class="v2-card" style="text-align:center"><h3>手机遥控 · 局域网配对（模拟）</h3>
        <div class="qr-box"><canvas id="qr" width="250" height="250"></canvas></div>
        <p>同一 WiFi 下手机扫码配对，配对码 <b>${code}</b></p>
        <div class="v2-row" style="justify-content:center">
          <button class="primary" id="phone-pair">${state.phonePaired ? "已配对 ✓ 重新配对" : "模拟扫码配对"}</button></div>
        <p class="hint">桌面版由本地服务提供配对页；异地联动走加密中继（见 docs/DESKTOP.md）。</p></div>
      <div><div class="phone-frame"><div class="phone-head">多AI智能工作台 · 手机端</div>
        <div class="phone-body" id="phone-body">
          <div class="bubble">监工：团队在线，${state.accounts.filter(usable).length} 个账号可用。</div>
          <div class="bubble">平均额度 ${state.accounts.length ? Math.round(state.accounts.reduce((t,a)=>t+a.quotaPercent,0)/state.accounts.length) : 0}%，签到${state.schedule.signedDays[todayStr()] ? "已完成 ✓" : "未签到"}。</div>
        </div>
        <div style="display:flex;gap:8px;padding:12px"><input id="phone-input" class="v2-input" style="flex:1" placeholder="手机发任务…">
        <button class="primary" id="phone-send">发送</button></div></div></div>
    </div>`;
  drawQr($2("#qr"), code + todayStr());
  $2("#phone-pair").onclick = () => { state.phonePaired = true; saveState(); notify("手机配对成功（模拟），可远程发任务看汇报。"); renderPhone(); };
  $2("#phone-send").onclick = () => {
    const v = $2("#phone-input").value.trim(); if (!v) return;
    if (!state.phonePaired) { alert("先配对。"); return; }
    $2("#phone-body").insertAdjacentHTML("beforeend", `<div class="bubble" style="align-self:flex-end;background:var(--bubble-me)">${esc(v)}</div>`);
    setTimeout(() => { gotoView("chat"); submitTask(v); }, 500);
  };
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
  "发布演示任务": "Demo Task", "搜索": "Search", "通知": "Alerts", "新手引导": "Onboarding", "深色": "Dark", "浅色": "Light", "刷新": "Refresh" };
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
    ${sectionTitle("代理", "国外 AI 用你自备的代理，本项目不提供节点")}
    <div class="card">
      <div class="kv"><span>跟随系统代理</span>${switchHtml("set-follow-proxy", s.followProxy)}</div>
      <div class="kv"><span>代理地址</span><input id="set-proxy-addr" class="v2-input" value="${esc(s.proxyAddr)}"></div>
      <div class="kv"><span>代理检测</span><span><button id="btn-proxy-test">检测</button> <span id="proxy-result" class="hint">${s.proxyDetected ? "上次检测：通" : "未检测"}</span></span></div>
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
    const out = $2("#proxy-result"); out.textContent = "检测中…";
    await wait(700);
    const ok = s.followProxy && !!s.proxyAddr;
    s.proxyDetected = ok; saveState();
    out.textContent = ok ? `✓ 代理通（模拟延迟 ${40 + Math.floor(Math.random() * 90)}ms），国外 AI 可用`
      : "✗ 未通：先开 Clash 并设系统代理，或填代理地址，再检测。";
    refreshAll();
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
    ["第 1 步：选模板", "左侧「模板」选视频制作/代码编写等，国内版不用代理，卡片写明需要几个什么账号。", "templates"],
    ["第 2 步：登账号", "「额度→账号管理」用账号模式添加豆包/DeepSeek，不用 key；没账号先看「教程」注册签到领额度。", "tutorial"],
    ["第 3 步：发任务", "回「聊天」点发布演示任务，或自己输入任务，监工派活、各组讨论、评审、汇报全程留痕。", "chat"],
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
$2("#btn-demo").addEventListener("click", (e) => {
  e.stopImmediatePropagation(); submitTask("做一个校园防钓鱼邮件宣传方案");
}, true);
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
