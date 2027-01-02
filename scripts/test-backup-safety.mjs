import fs from "node:fs";
import assert from "node:assert/strict";

const app = fs.readFileSync("app/app.js", "utf8");
const html = fs.readFileSync("app/index.html", "utf8");

// 保存失败必须明确返回失败并提醒用户，不能静默假装保存成功。
assert.match(app, /function saveState\(\)[\s\S]*?catch \(e\)[\s\S]*?return false;/);
assert.match(app, /本地保存失败！刚才的修改可能无法保留/);

// 备份必须保留业务状态，但不能带出 API Key 或代理凭据。
assert.match(app, /function exportWorkbenchBackup\(\)/);
assert.match(app, /account\.apiKey = ""; account\.proxy = "";/);
assert.match(app, /containsApiKeys: false/);
assert.match(app, /snapshot\.settings\.proxy = ""/);

// 设置页必须有真实入口和可读的保存状态。
assert.match(html, /id="storage-status"[^>]*aria-live="polite"/);
assert.match(html, /id="btn-export-backup"/);

console.log("数据备份与保存失败提醒检查通过");

assert.match(app, /async function importWorkbenchBackup\(file\)/);
assert.match(app, /payload\?\.format !== "multi-ai-workbench-backup"/);
assert.ok(app.includes("const previousState = state;") && app.includes("state = previousState;"));
assert.match(app, /credentialConfigured: false/);
assert.doesNotMatch(app, /apiKey: local && local\.platform === account\.platform/);
assert.match(app, /proxy: ""/);
assert.match(html, /id="btn-import-backup"/);
assert.ok(html.includes('id="backup-file-input" type="file" accept="application/json,.json" hidden'));


// 启动数据修复与删除回滚：不完整账号资料不能阻止启动；保存失败不能假装删除成功。
assert.ok(app.includes("const sanitizeOrg = (node, depth = 0) =>"));
assert.ok(app.includes("const { apiKey: _legacyApiKey, ...safeAccount } = a"));
assert.ok(app.includes("delete account.apiKey"));
assert.ok(app.includes("legacyCredentials.push({ accountId: a.id, secret: legacyKey, apiUrl: typeof a.apiBase === "string" ? a.apiBase : "" })"));
assert.ok(app.includes("set_api_credential"));
assert.ok(app.includes("credentialConfigured: false"));
assert.ok(app.includes('if (!Array.isArray(s.pinned[key])) s.pinned[key] = []'));
assert.ok(app.includes("const previousState = JSON.parse(JSON.stringify(state));"));
assert.ok(app.includes('if (!saveState()) {\n        state = previousState;'));
const api = fs.readFileSync(new URL("../app/api.js", import.meta.url), "utf8");
assert.ok(api.includes('"WorkBuddy": { loginUrl: "https://www.workbuddy.ai"'));
assert.ok(html.includes("<option>WorkBuddy</option>"));
