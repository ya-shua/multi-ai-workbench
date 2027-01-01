import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const M = require("../app/memory.js");
const base = { group:"研发部", topic:"当前结论", type:"结论", content:"第一版结论", source:"用户直说", tags:["结论"], privacy:"组内" };
const db = M.createDb();

assert.equal(M.propose(db, base).status, "入库");
assert.equal(M.propose(db, base).status, "重复");

// Same-key changed content must remain pending; active value must not move.
const conflict = M.propose(db, {...base, content:"第二版结论"});
assert.equal(conflict.status, "待审");
assert.equal(db.entries[0].content, "第一版结论");
assert.equal(conflict.comparison.old.content, "第一版结论");
assert.equal(conflict.comparison.proposed.content, "第二版结论");

// Approval is the only operation that swaps the active version.
assert.equal(M.approve(db, conflict.entry.id).status, "人批入库");
assert.equal(db.entries[0].content, "第二版结论");
assert.equal(db.entries[0].version, 2);
assert.equal(db.archive[0].content, "第一版结论");
assert.equal(db.archive[0].layer, "L2");

// A stale proposal cannot overwrite a version changed after it was proposed.
const stale = M.propose(db, {...base, content:"第三版结论"});
const newer = M.propose(db, {...base, content:"第四版结论"});
assert.equal(newer.status, "待审");
assert.equal(db.entries[0].content, "第二版结论");
assert.equal(M.approve(db, newer.entry.id).status, "人批入库");
assert.equal(db.entries[0].content, "第四版结论");
assert.equal(M.approve(db, stale.entry.id).status, "冲突已变化，需驳回并重新提议");
assert.equal(db.entries[0].content, "第四版结论");
// Repeated approval must remain blocked; the proposal baseline is immutable.
assert.equal(M.approve(db, stale.entry.id).status, "冲突已变化，需驳回并重新提议");
assert.equal(db.entries[0].content, "第四版结论");
assert.equal(stale.entry.comparison.old.content, "第二版结论");
assert.equal(stale.entry.comparison.current.content, "第四版结论");

// L1 close must stay blocked while changed conclusions are pending human approval.
const closeDb = M.createDb();
for (const [topic, type, tag, content] of [
  ["当前结论","结论","结论","旧结论"],
  ["当前卡点","卡点","卡点","旧卡点"],
  ["下一步","下一步","下一步","旧下一步"]
]) M.propose(closeDb,{group:"研发部",topic,type,content,source:"用户直说",tags:[tag],privacy:"组内"});
M.beginClose(closeDb,"研发部");
const closeAttempt = M.submitL1Update(closeDb,{group:"研发部",conclusion:"新结论",blocker:"新卡点",next:"新下一步"});
assert.equal(closeAttempt.ok,false);
assert.equal(M.canClose(closeDb),false);
assert.equal(closeDb.pending.length,3);
for (const p of [...closeDb.pending]) assert.equal(M.approve(closeDb,p.id).status,"人批入库");
assert.equal(M.submitL1Update(closeDb,{group:"研发部",conclusion:"新结论",blocker:"新卡点",next:"新下一步"}).ok,true);
assert.equal(M.canClose(closeDb),true);

// If the old version is deleted while a conflict waits, require one re-review,
// then allow the user to approve the new value as a fresh entry.
const removedOld = M.propose(db, {...base, topic:"部署路径", content:"旧部署路径"});
const removedConflict = M.propose(db, {...base, topic:"部署路径", content:"新部署路径"});
assert.equal(removedConflict.status, "待审");
db.entries = db.entries.filter(e => e.topic !== "部署路径");
assert.equal(M.approve(db, removedConflict.entry.id).status, "冲突已变化，需驳回并重新提议");
assert.equal(M.approve(db, removedConflict.entry.id).status, "冲突已变化，需驳回并重新提议");
assert.equal(M.reject(db, removedConflict.entry.id).status, "已驳回归档");
assert.equal(M.propose(db, {...base, topic:"部署路径", content:"新部署路径"}).status, "入库");
assert.equal(db.entries.find(e => e.topic === "部署路径").content, "新部署路径");

// Non-human-review items that pass the four checks are auto-published.
const safe = M.propose(db, {...base, topic:"部署说明", type:"事实", tags:["事实"], content:"部署在本地"});
assert.equal(safe.status, "入库");

// Human-sensitive categories remain pending.
assert.equal(M.propose(db, {...base, topic:"偏好", type:"偏好", tags:["偏好"], content:"喜欢简洁"}).status, "待审");
console.log("v5 memory tests passed");
