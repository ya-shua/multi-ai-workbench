// 共享记忆库 v5：同主键冲突先待审，批准后才替换：主库本地、AI只提议、监工脚本四关、交接靠包。
// 纯逻辑可独立测试（Node require / 浏览器 window.MemLib），UI 在文件后半。
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.MemLib = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";
  const TAGS = ["偏好", "规则", "项目", "结论", "卡点", "下一步", "验收", "文件", "账号", "费用", "禁忌", "事实"];
  const TYPES = ["偏好", "规则", "结论", "卡点", "下一步", "事实", "钱", "账号"];
  const HUMAN_TYPES = ["偏好", "钱", "账号"]; // 永远人工批
  const SOURCE_TIERS = { "用户直说": 1.0, "文件原文": 0.85, "AI推断": 0.6 }; // 不许AI自评，按来源分档
  const PRIVACY = ["公开", "组内", "私密"];
  const BUDGET = { L0: 400, L1: 1100, L2: 300, reserve: 200, total: 2000 };
  const PENDING_CAP = 50, SNAPSHOT_KEEP = 5;
  const layerOf = (e) => e.layer || (["规则", "偏好"].includes(e.type) ? "L0" : "L1");
  const keyOf = (e) => `${e.group}::${e.topic}`;
  const shanghaiToday = (d = new Date()) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const isExpired = (e, today = shanghaiToday()) => !!e.expires && e.expires < today;
  function estimateTokens(s) {
    s = String(s || ""); let t = 0;
    for (const ch of s) t += /[\u4e00-\u9fff\u3000-\u30ff]/.test(ch) ? 1 : 0.25;
    return Math.ceil(t);
  }
  const SENSITIVE = [/(?<!\d)1[3-9]\d{9}(?!\d)/, /sk-[A-Za-z0-9]{16,}/, /ghp_[A-Za-z0-9]{16,}/, /\d{6,}@qq\.com/, /密码\s*[:：]\s*\S+/];
  const privacyScan = (content) => SENSITIVE.some((r) => r.test(String(content || "")));

  function createDb() {
    return { entries: [], pending: [], archive: [], snapshots: [], interceptLog: [],
      queue: [], seq: 0, l1ClosePending: null, lastL1At: 0 };
  }
  function normalize(raw) {
    const db = Object.assign(createDb(), raw && typeof raw === "object" ? raw : {});
    for (const k of ["entries", "pending", "archive", "snapshots", "interceptLog", "queue"])
      if (!Array.isArray(db[k])) db[k] = [];
    return db;
  }
  // 四关校验，返回 {pass, reasons[]}
  function validate(db, e) {
    const reasons = [];
    if (!e.group || !e.topic || !String(e.content || "").trim()) reasons.push("组/主题/内容必填");
    if (!e.source || !(e.source in SOURCE_TIERS)) reasons.push("来源必填且须为用户直说/文件原文/AI推断");
    if (!TYPES.includes(e.type)) reasons.push("类型非法");
    const tags = e.tags || [];
    if (!tags.length || tags.some((t) => !TAGS.includes(t))) reasons.push("标签须从受控词表选");
    if (!PRIVACY.includes(e.privacy || "组内")) reasons.push("隐私等级非法");
    if (privacyScan(e.content) && (e.privacy || "组内") !== "私密") reasons.push("隐私扫描命中敏感信息，非私密条目拦截");
    const conf = SOURCE_TIERS[e.source] ?? 0;
    if (conf < 0.7) reasons.push(`置信度${conf}（来源分档）<0.7，进待审`);
    if (HUMAN_TYPES.includes(e.type)) reasons.push(`${e.type}类须人工批`);
    return { pass: reasons.length === 0, reasons, confidence: conf };
  }
  function applyEntry(db, e) {
    const key = keyOf(e);
    const oldIdx = db.entries.findIndex((x) => keyOf(x) === key);
    const old = oldIdx >= 0 ? db.entries[oldIdx] : null;
    if (old && old.content === e.content) return { status: "重复", entry: old };
    const entry = { ...e,
      id: !e.id || String(e.id).startsWith("p") ? "m" + (++db.seq) + "-" + Date.now().toString(36) : e.id,
      confidence: SOURCE_TIERS[e.source], privacy: e.privacy || "组内",
      layer: layerOf(e), version: old ? (old.version || 1) + 1 : 1, ts: Date.now(), status: "生效" };
    if (old) {
      db.archive.unshift({ ...old, layer: "L2", status: "归档(旧版)", archivedAt: Date.now() });
      db.entries[oldIdx] = entry;
      return { status: "冲突新版生效", entry, archived: old };
    }
    db.entries.unshift(entry);
    return { status: "入库", entry };
  }
  function capPending(db) {
    const archived = [];
    while (db.pending.length > PENDING_CAP) {
      const old = db.pending.pop(); // 最旧
      db.archive.unshift({ ...old, layer: "L2", status: "归档(待审超限)", archivedAt: Date.now() });
      archived.push(old);
    }
    return archived;
  }
  // 串行写入队列：单机一个写入口，按提交顺序逐个处理
  function propose(db, raw) {
    db.queue.push(raw);
    let result = null;
    while (db.queue.length) {
      const e = db.queue.shift();
      const old = db.entries.find((x) => keyOf(x) === keyOf(e));
      if (old && old.content === e.content) {
        result = { status: "重复", entry: old };
        continue;
      }
      const v = validate(db, e);
      const conflict = !!old;
      if (!v.pass || conflict) {
        const reasons = [...v.reasons];
        if (conflict) reasons.unshift("同主键已有生效版本：新版必须人工核对新旧内容后批准");
        const p = { ...e, id: "p" + (++db.seq) + "-" + Date.now().toString(36),
          confidence: v.confidence, privacy: e.privacy || "组内", reasons,
          comparison: conflict ? {
            old: { id: old.id, version: old.version || 1, content: old.content, source: old.source, ts: old.ts },
            proposed: { content: e.content, source: e.source, type: e.type }
          } : null,
          ts: Date.now(), status: "待审" };
        db.pending.unshift(p);
        result = { status: "待审", entry: p, reasons, comparison: p.comparison, autoArchived: capPending(db) };
      } else result = applyEntry(db, e);
    }
    return result;
  }
  function approve(db, pendingId) {
    const i = db.pending.findIndex((p) => p.id === pendingId);
    if (i < 0) return { status: "不存在" };
    const p = db.pending[i];
    if (p.comparison) {
      const current = db.entries.find((e) => keyOf(e) === keyOf(p));
      const expected = p.comparison.old;
      const changed = current
        ? (!expected || current.id !== expected.id || (current.version || 1) !== expected.version)
        : !!expected;
      if (changed) {
        // Keep the original expected version immutable. Refreshing it here would
        // let a second click approve stale content over the newer active entry.
        p.comparison.current = current ? { id: current.id, version: current.version || 1,
          content: current.content, source: current.source, ts: current.ts } : null;
        p.reasons = ["冲突期间旧版本已变化：请驳回此提案，再基于当前版本重新提议；旧提案不能再次批准"];
        return { status: "冲突已变化，需驳回并重新提议", entry: p, comparison: p.comparison };
      }
    }
    db.pending.splice(i, 1);
    if (privacyScan(p.content) && p.privacy !== "私密") p.privacy = "私密";
    return { ...applyEntry(db, p), status: "人批入库" };
  }
  function reject(db, pendingId) {
    const i = db.pending.findIndex((p) => p.id === pendingId);
    if (i < 0) return { status: "不存在" };
    const [p] = db.pending.splice(i, 1);
    db.archive.unshift({ ...p, layer: "L2", status: "归档(驳回)", archivedAt: Date.now() });
    return { status: "已驳回归档", entry: p };
  }
  function budget(db, today = shanghaiToday()) {
    const used = { L0: 0, L1: 0, L2: 0 };
    for (const e of db.entries) {
      if (isExpired(e, today)) continue; // 过期降待核实，不带入
      used[layerOf(e)] += estimateTokens(e.content);
    }
    for (const e of db.archive.slice(0, 20)) used.L2 += Math.min(30, estimateTokens(e.content)); // L2只带摘要
    const over = Object.keys(BUDGET).filter((k) => k !== "reserve" && k !== "total" && used[k] > BUDGET[k]);
    const compressHint = over.includes("L1")
      ? db.entries.filter((e) => layerOf(e) === "L1" && !isExpired(e, today))
          .slice().sort((a, b) => a.ts - b.ts).slice(0, 5)
          .map((e) => ({ id: e.id, source: e.source, topic: e.topic, tokens: estimateTokens(e.content),
            hint: "压缩正文，保留id与来源" }))
      : [];
    return { used, caps: BUDGET, over, compressHint,
      totalUsed: used.L0 + used.L1 + used.L2 };
  }
  function compress(db, id, maxChars = 60) {
    const e = db.entries.find((x) => x.id === id);
    if (!e) return null;
    e.content = String(e.content).slice(0, maxChars) + "…(已压缩，原文见归档/文件)";
    e.compressed = true; // id、source、key 不动
    return e;
  }
  function search(db, q, tag) {
    return db.entries.filter((e) =>
      (!tag || (e.tags || []).includes(tag)) &&
      (!q || (e.topic + e.content + e.group).includes(q)));
  }
  // L1 触发：收尾前必须提更新
  function beginClose(db, group) { db.l1ClosePending = { group, at: Date.now() }; return db.l1ClosePending; }
  function submitL1Update(db, { group, conclusion, blocker, next }) {
    if (!group || !conclusion?.trim() || !blocker?.trim() || !next?.trim())
      return { ok: false, error: "结论/卡点/下一步三项必填，没提不能收尾" };
    const r = [
      propose(db, { group, topic: "当前结论", type: "结论", content: conclusion, source: "用户直说", tags: ["结论", "项目"], privacy: "组内" }),
      propose(db, { group, topic: "当前卡点", type: "卡点", content: blocker, source: "用户直说", tags: ["卡点", "项目"], privacy: "组内" }),
      propose(db, { group, topic: "下一步", type: "下一步", content: next, source: "用户直说", tags: ["下一步", "项目"], privacy: "组内" }),
    ];
    const pending = r.filter((x) => x.status === "待审");
    if (pending.length) {
      // A close/update that created conflict proposals is not complete until a human reviews them.
      return { ok: false, error: `${pending.length}项更新进入待审；审批后重新提交收尾确认`, results: r };
    }
    db.l1ClosePending = null; db.lastL1At = Date.now();
    return { ok: true, results: r };
  }
  const canClose = (db) => !db.l1ClosePending;
  function snapshot(db, location) {
    const snap = { ts: Date.now(), date: shanghaiToday(),
      location: location || "独立目录/异盘（请导出到与主库不同的盘）",
      data: JSON.parse(JSON.stringify({ entries: db.entries, pending: db.pending, archive: db.archive })) };
    db.snapshots.unshift(snap);
    db.snapshots = db.snapshots.slice(0, SNAPSHOT_KEEP);
    return snap;
  }
  function restore(db, snap) {
    db.entries = JSON.parse(JSON.stringify(snap.data.entries));
    db.pending = JSON.parse(JSON.stringify(snap.data.pending));
    db.archive = JSON.parse(JSON.stringify(snap.data.archive));
    return db;
  }
  // 私密硬拦截：发送前扫描，日志不记原文
  function sendCheck(db, entries, platform, region) {
    const blocked = entries.filter((e) =>
      e.privacy === "私密" || (e.privacy === "组内" && region === "foreign"));
    if (blocked.length) db.interceptLog.unshift(
      { ts: Date.now(), platform, region, ids: blocked.map((e) => e.id) });
    return { allowed: blocked.length === 0, blockedIds: blocked.map((e) => e.id) };
  }
  function handover(db, { group, goal, acceptance, done, outputs, forbidden, includeL0 = false }) {
    const snap = snapshot(db); // 交接前先快照
    const get = (topic) => db.entries.find((e) => e.group === group && e.topic === topic)?.content || "";
    const packet = { group, goal: goal || "", acceptance: acceptance || "", done: done || "",
      blocker: get("当前卡点"), conclusion: get("当前结论"), next: get("下一步"),
      outputs: outputs || "", forbidden: forbidden || "", snapshotAt: snap.ts };
    if (includeL0) packet.l0 = db.entries.filter((e) => layerOf(e) === "L0")
      .map((e) => ({ id: e.id, topic: e.topic, content: e.content }));
    packet.text = [`【交接包·${group}】`, `目标：${packet.goal}`, `验收标准：${packet.acceptance}`,
      `已完成：${packet.done}`, `当前结论：${packet.conclusion}`, `卡点：${packet.blocker}`,
      `下一步：${packet.next}`, `产出路径：${packet.outputs}`, `禁区：${packet.forbidden}`,
      includeL0 ? `L0常驻规则：${packet.l0.map((x) => x.content).join("；")}` : ""].filter(Boolean).join("\n");
    return packet;
  }
  // 验收用例集：5个固定任务，两种模式分测
  const CASES = [
    { id: "c1", group: "研发部", goal: "便携版exe编译成功", blocker: "图标缺失", next: "推v0.1.0触发Actions", forbidden: "不上传预览.html", l0: "回复简洁中文" },
    { id: "c2", group: "文案组", goal: "防钓鱼方案终稿", blocker: "评审砍第二段", next: "重写第二段再评审", forbidden: "不用AI味套话", l0: "文案口语化" },
    { id: "c3", group: "前端组", goal: "额度页叠号列表", blocker: "百分比排序乱", next: "按降序重排并实测", forbidden: "不写预计消耗", l0: "页面简洁不混乱" },
    { id: "c4", group: "后端组", goal: "记忆库一期入库", blocker: "待审堆积", next: "批待审并归档超限", forbidden: "私密不发国外平台", l0: "隐私先扫描" },
    { id: "c5", group: "评审组", goal: "换号复述全过", blocker: "L0污染测试", next: "分测两种模式", forbidden: "不靠AI自评置信度", l0: "验收看实测" },
  ];
  function casePacket(c, mode) { // mode: packet | packetL0
    const db = createDb();
    propose(db, { group: c.group, topic: "当前卡点", type: "卡点", content: c.blocker, source: "用户直说", tags: ["卡点"], privacy: "组内" });
    propose(db, { group: c.group, topic: "下一步", type: "下一步", content: c.next, source: "用户直说", tags: ["下一步"], privacy: "组内" });
    propose(db, { group: "全局", topic: "常驻规则", type: "规则", content: c.l0, source: "用户直说", tags: ["规则"], privacy: "组内" });
    return handover(db, { group: c.group, goal: c.goal, acceptance: "复述四项全对",
      done: "已建包", outputs: "docs/", forbidden: c.forbidden, includeL0: mode === "packetL0" });
  }
  function checkRecall(c, answers) {
    const has = (s, kw) => String(s || "").includes(kw);
    return { goal: has(answers.goal, c.goal), blocker: has(answers.blocker, c.blocker),
      next: has(answers.next, c.next), forbidden: has(answers.forbidden, c.forbidden) };
  }
  function runAcceptance(mode) {
    return CASES.map((c) => {
      const p = casePacket(c, mode);
      // 模拟新号：只能从包里字段复述，包外信息拿不到
      const answers = { goal: p.goal, blocker: p.blocker, next: p.next, forbidden: p.forbidden };
      const r = checkRecall(c, answers);
      return { id: c.id, mode, pass: Object.values(r).every(Boolean), detail: r,
        l0InPacket: mode === "packetL0" ? p.text.includes(c.l0) : !p.text.includes(c.l0) };
    });
  }
  return { TAGS, TYPES, HUMAN_TYPES, SOURCE_TIERS, PRIVACY, BUDGET, PENDING_CAP, SNAPSHOT_KEEP,
    layerOf, keyOf, shanghaiToday, isExpired, estimateTokens, privacyScan, createDb, normalize,
    validate, propose, approve, reject, budget, compress, search, beginClose, submitL1Update,
    canClose, snapshot, restore, sendCheck, handover, CASES, casePacket, checkRecall, runAcceptance };
});

// ---------- UI（仅浏览器） ----------
if (typeof window !== "undefined" && typeof document !== "undefined") {
  const M = window.MemLib;
  window.renderSharedMemory = function (body, ctx) {
    const { state, saveState, esc, notify, download, groups } = ctx;
    state.sharedMemory = M.normalize(state.sharedMemory);
    const db = state.sharedMemory;
    // 旧团队记忆迁移一次
    if (!db.migrated && state.memory) {
      for (const g of groups) {
        const old = state.memory[g.id];
        if (old?.pref) M.propose(db, { group: g.name, topic: "偏好", type: "偏好", content: old.pref, source: "用户直说", tags: ["偏好"], privacy: "组内" });
        if (old?.conclusions) M.propose(db, { group: g.name, topic: "当前结论", type: "结论", content: old.conclusions, source: "用户直说", tags: ["结论"], privacy: "组内" });
      }
      db.migrated = true;
    }
    const b = M.budget(db), today = M.shanghaiToday();
    const bar = (k) => `<div class="kv"><span>${k} ${b.used[k]}/${b.caps[k]} token</span>
      <span>${b.over.includes(k) ? "⚠超限，先压缩旧结论" : "正常"}</span></div>`;
    body.innerHTML = `
    <div class="v2-card"><h3>共享记忆库（主库本地，AI只提议，监工脚本四关）</h3>
      ${bar("L0")}${bar("L1")}${bar("L2")}
      <p class="hint">预算上限2000（预留200给任务）· 今天 ${today}（Asia/Shanghai）· 待审 ${db.pending.length}/${M.PENDING_CAP} · 快照 ${db.snapshots.length}/${M.SNAPSHOT_KEEP}（导出到异盘/独立目录）</p>
      ${b.compressHint.map((h) => `<p class="hint">压缩建议 ${esc(h.id)} ${esc(h.topic)}（来源${esc(h.source)}，${h.tokens}token）<button data-mem-compress="${esc(h.id)}">压缩正文</button></p>`).join("")}
    </div>
    <div class="v2-card"><h3>提议写入（串行队列）</h3>
      <div class="v2-row">
        <select id="mem-group">${groups.map((g) => `<option>${esc(g.name)}</option>`).join("")}<option>全局</option></select>
        <input id="mem-topic" class="v2-input" placeholder="主题（主键=组+主题）">
        <select id="mem-type">${M.TYPES.map((t) => `<option>${t}</option>`).join("")}</select>
        <select id="mem-source">${Object.keys(M.SOURCE_TIERS).map((s) => `<option>${s}</option>`).join("")}</select>
        <select id="mem-privacy">${M.PRIVACY.map((s) => `<option${s === "组内" ? " selected" : ""}>${s}</option>`).join("")}</select>
        <input id="mem-expires" type="date" title="过期日（可空）">
      </div>
      <div class="v2-row">${M.TAGS.map((t) => `<label class="hint"><input type="checkbox" data-mem-tag="${t}"> ${t}</label>`).join("")}</div>
      <textarea id="mem-content" class="v2-input" placeholder="内容（AI推断/偏好/钱/账号自动进待审）"></textarea>
      <div class="v2-row"><button class="primary" id="mem-propose">提议写入</button>
      <input id="mem-q" class="v2-input" placeholder="关键词检索" style="flex:1"><button id="mem-search">检索</button></div>
      <div id="mem-result" class="hint"></div>
    </div>
    <div class="v2-card"><h3>待审区（人只批这里）</h3>
      ${db.pending.map((p) => `<div class="mem-pending"><p>${esc(p.group)}·${esc(p.topic)}：${esc(p.content)}
        <span class="hint">${esc((p.reasons || []).join("；"))}</span></p>
        ${p.comparison ? `<div class="hint"><b>冲突对比（批准后才替换）</b><p>提案依据的旧版 v${p.comparison.old?.version || "已删除"}：${esc(p.comparison.old?.content || "当前旧版已不存在")}</p>${p.comparison.current ? `<p>当前生效版 v${p.comparison.current.version}：${esc(p.comparison.current.content)}</p>` : ""}<p>待审新版：${esc(p.comparison.proposed.content)}</p></div>` : ""}
        <button data-mem-approve="${p.id}">批准</button><button data-mem-reject="${p.id}">驳回</button></div>`).join("") || '<p class="hint">空</p>'}
    </div>
    <div class="v2-card"><h3>生效条目</h3><div id="mem-list">
      ${db.entries.map((e) => `<p><b>${esc(e.group)}·${esc(e.topic)}</b> v${e.version} ${M.layerOf(e)} ${esc(e.privacy)}
        ${M.isExpired(e, today) ? "⚠已过期·待核实" : ""}<br>${esc(e.content)}
        <span class="hint">来源${esc(e.source)} 置信${e.confidence} 标签${esc((e.tags || []).join("/"))}</span></p>`).join("") || '<p class="hint">暂无，先提议写入。</p>'}
    </div></div>
    <div class="v2-card"><h3>收尾 / 交接（L1不提不能收尾）</h3>
      <div class="v2-row"><select id="mem-close-group">${groups.map((g) => `<option>${esc(g.name)}</option>`).join("")}</select>
      <button id="mem-begin-close">开始收尾</button><span class="hint" id="mem-close-state">${M.canClose(db) ? "无待收尾" : "⚠待提L1更新"}</span></div>
      <textarea id="mem-l1-conclusion" class="v2-input" placeholder="结论"></textarea>
      <textarea id="mem-l1-blocker" class="v2-input" placeholder="卡点"></textarea>
      <textarea id="mem-l1-next" class="v2-input" placeholder="下一步"></textarea>
      <div class="v2-row"><button class="primary" id="mem-l1-submit">提交L1更新并收尾</button>
      <button id="mem-handover">生成交接包+快照</button>
      <button id="mem-snapshot">导出快照JSON（存异盘）</button>
      <button id="mem-accept">跑换号复述验收（两种模式）</button></div>
      <pre id="mem-handover-out" class="hint" style="white-space:pre-wrap"></pre>
    </div>
    <div class="v2-card"><h3>私密硬拦截日志</h3>
      ${db.interceptLog.map((l) => `<p class="hint">${new Date(l.ts).toLocaleString()} ${esc(l.platform)} 拦截 ${esc(l.ids.join(","))}</p>`).join("") || '<p class="hint">暂无拦截</p>'}
      <p class="hint">归档 ${db.archive.length} 条（旧版/驳回/待审超限，降L2不占L1）</p>
    </div>`;
    const rerender = () => { saveState(); window.renderSharedMemory(body, ctx); };
    body.querySelector("#mem-propose").onclick = () => {
      const r = M.propose(db, { group: body.querySelector("#mem-group").value,
        topic: body.querySelector("#mem-topic").value.trim(), type: body.querySelector("#mem-type").value,
        source: body.querySelector("#mem-source").value, privacy: body.querySelector("#mem-privacy").value,
        expires: body.querySelector("#mem-expires").value || "",
        tags: [...body.querySelectorAll("[data-mem-tag]:checked")].map((x) => x.dataset.memTag),
        content: body.querySelector("#mem-content").value.trim() });
      notify("记忆写入：" + r.status + (r.reasons ? "（" + r.reasons.join("；") + "）" : ""));
      rerender();
    };
    body.querySelector("#mem-search").onclick = () => {
      const q = body.querySelector("#mem-q").value.trim();
      const hits = M.search(db, q);
      body.querySelector("#mem-result").textContent = `检索「${q}」命中 ${hits.length} 条：` + hits.map((e) => e.group + "·" + e.topic).join("、");
    };
    body.querySelectorAll("[data-mem-approve]").forEach((x) => x.onclick = () => { M.approve(db, x.dataset.memApprove); rerender(); });
    body.querySelectorAll("[data-mem-reject]").forEach((x) => x.onclick = () => { M.reject(db, x.dataset.memReject); rerender(); });
    body.querySelectorAll("[data-mem-compress]").forEach((x) => x.onclick = () => { M.compress(db, x.dataset.memCompress); rerender(); });
    body.querySelector("#mem-begin-close").onclick = () => {
      M.beginClose(db, body.querySelector("#mem-close-group").value); rerender();
      notify("已开始收尾：提L1更新（结论/卡点/下一步）后才能收尾。");
    };
    body.querySelector("#mem-l1-submit").onclick = () => {
      const r = M.submitL1Update(db, { group: body.querySelector("#mem-close-group").value,
        conclusion: body.querySelector("#mem-l1-conclusion").value,
        blocker: body.querySelector("#mem-l1-blocker").value,
        next: body.querySelector("#mem-l1-next").value });
      notify(r.ok ? "L1已更新，可以收尾。" : "⚠" + r.error);
      if (r.ok) rerender();
    };
    body.querySelector("#mem-handover").onclick = () => {
      if (!M.canClose(db)) { notify("⚠还没提L1更新，不能交接收尾。"); return; }
      const g = body.querySelector("#mem-close-group").value;
      const check = M.sendCheck(db, db.entries.filter((e) => e.group === g), "交接目标平台", "foreign");
      const p = M.handover(db, { group: g, goal: "见当前结论", acceptance: "复述目标/卡点/下一步/禁区",
        done: "", outputs: "", forbidden: "私密不外发", includeL0: false });
      body.querySelector("#mem-handover-out").textContent = p.text +
        (check.allowed ? "" : `\n⚠私密硬拦截：${check.blockedIds.join(",")} 不随包外发`);
      saveState();
    };
    body.querySelector("#mem-snapshot").onclick = () => {
      const snap = M.snapshot(db);
      download(`memory-snapshot-${snap.date}.json`, JSON.stringify(snap, null, 2));
      notify("快照已导出，请存到异盘/独立目录，不要和主库同盘。"); saveState();
    };
    body.querySelector("#mem-accept").onclick = () => {
      const a = M.runAcceptance("packet"), b2 = M.runAcceptance("packetL0");
      body.querySelector("#mem-handover-out").textContent =
        "只给交接包：" + a.map((r) => `${r.id}${r.pass && r.l0InPacket ? "✓" : "✗"}`).join(" ") +
        "\n交接包+L0：" + b2.map((r) => `${r.id}${r.pass && r.l0InPacket ? "✓" : "✗"}`).join(" ");
    };
    saveState();
  };
}
