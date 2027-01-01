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
assert.match(app, /apiKey: local && local\.platform === account\.platform \? \(local\.apiKey \|\| ""\) : ""/);
assert.match(app, /proxy: ""/);
assert.match(html, /id="btn-import-backup"/);
assert.ok(html.includes('id="backup-file-input" type="file" accept="application/json,.json" hidden'));
