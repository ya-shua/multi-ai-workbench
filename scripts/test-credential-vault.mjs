import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (p) => readFile(new URL("../" + p, import.meta.url), "utf8");
const [app, api, native, vault] = await Promise.all([
  read("app/app.js"), read("app/api.js"), read("src-tauri/src/lib.rs"), read("src-tauri/src/credential_store.rs")
]);

assert.match(app, /function discardNewAccount\(accountId\)[\s\S]*?removeAccountBindings\(state, accountId\)/);
assert.match(app, /const acc = addAccount\(state, data, false\);[\s\S]*?if \(!saveState\(\)\)[\s\S]*?discardNewAccount\(acc\.id\)/);
assert.match(app, /if \(!credentialInvoke\)[\s\S]*?discardNewAccount\(acc\.id\)/);
assert.match(app, /catch \(error\) \{ discardNewAccount\(acc\.id\); alert\("系统安全凭据库写入失败/);
assert.match(app, /discardNewAccount\(acc\.id\);[\s\S]*?delete_api_credential/);
assert.match(app, /const \{ apiKey: _legacyApiKey, \.\.\.safeAccount \} = a/);
assert.match(app, /const safeState = JSON\.parse\(JSON\.stringify\(state\)\)/);
assert.match(app, /delete account\.apiKey/);
assert.match(app, /hasEmbeddedCredentialUrl\(account\.apiBase\)/);
assert.match(app, /hasEmbeddedCredentialUrl\(account\.proxy\)/);
assert.match(app, /hasEmbeddedCredentialUrl\(safeState\.settings\.proxy\)/);
assert.match(app, /set_api_credential/);
assert.match(app, /api_credential_status/);
assert.match(app, /if \(account\.mode === "key" && account\.apiBase\)/);
assert.match(app, /apiUrl: item\.apiUrl/);
assert.match(app, /apiUrl: nextBase/);
assert.match(app, /isLoopbackApiUrl\(nextBase\)/);
assert.match(app, /legacyCredentials\.forEach\(\(item\) => \{ item\.secret = ""; \}\)/);
assert.match(app, /oldRaw = localStorage\.getItem\(OLD_STATE_KEY\)/);
assert.match(app, /currentById\.get\(oldAccount\.id\)/);
assert.match(app, /oldState\?\.accounts/);
assert.match(app, /migratedIds\.has\(oldAccount\.id\)/);
assert.match(app, /const oldApiUrl = typeof oldAccount\.apiBase === "string"/);
assert.match(app, /localStorage\.removeItem\(OLD_STATE_KEY\)/);
assert.match(app, /浏览器预览模式禁止保存或使用 API Key/);
assert.doesNotMatch(app, /maskKey\(a\.apiKey\)/);
assert.match(app, /credentialConfigured: false/);
assert.match(app, /\$\("#btn-restore"\)\.onclick = async \(\) =>/);
assert.match(app, /const credentialAccounts = state\.accounts\.filter\(\(account\) => account\.mode === "key" && account\.credentialConfigured\)/);
assert.match(app, /await invoke\("delete_api_credential", \{ accountId: account\.id \}\)/);
assert.match(app, /if \(!saveState\(\)\) \{[\s\S]*?state = previousState;[\s\S]*?已删除的 Key 已标记为未配置/);


assert.match(api, /api_http_post_for_account/);
assert.match(api, /accountId, body, timeoutMs/);
assert.match(api, /if \(accountId\) throw new Error/);
assert.doesNotMatch(api, /opts\.headers\?\.Authorization/);
assert.doesNotMatch(api, /apiKey: apiKey/);
assert.match(api, /a\.credentialConfigured === true/);

assert.match(native, /async fn api_http_post_for_account/);
assert.match(native, /credential_store::get_api_credential_for_request\(&id, &url\)/);
assert.doesNotMatch(native, /NativeRequestApprovals|ensure_native_request_approval|Duration::from_secs\(300\)/);
assert.match(native, /redirect\(reqwest::redirect::Policy::none\(\)\)/);
assert.doesNotMatch(native, /api_key: Option<String>/);
assert.doesNotMatch(native, /async fn api_http_post\(/);
assert.match(native, /敏感信息泄露/);
assert.match(vault, /pub\(crate\) fn get_api_credential_for_request/);
assert.match(vault, /canonical_api_origin/);
assert.match(vault, /stored_origin != expected_origin/);
assert.match(vault, /binds_credentials_to_exact_api_origin/);
assert.doesNotMatch(vault, /tauri_plugin_dialog|blocking_show|用户取消了 API Key 保存/);
assert.match(vault, /Zeroizing/);
assert.match(native, /header\.set_sensitive\(true\)/);
assert.match(native, /Zeroizing/);
assert.doesNotMatch(vault, /#\[tauri::command\]\s*pub\(crate\) fn get_api_credential_for_request/);
assert.match(vault, /api_credential_status/);

const migrateAt = app.indexOf("for (const item of legacyCredentials) await invoke(\"set_api_credential\"");
const persistAt = app.indexOf("if (!saveState()) throw new Error", migrateAt);
const clearAt = app.indexOf("localStorage.removeItem(OLD_STATE_KEY)", persistAt);
assert.ok(migrateAt >= 0 && persistAt > migrateAt && clearAt > persistAt,
  "旧明文只能在所有凭据写入并保存脱敏状态后清理");

assert.match(app, /An unavailable OS vault should disable cloud calls, not prevent the local workspace from opening/);
assert.match(app, /账号配置保存失败，未更改系统凭据/);
assert.match(app, /系统凭据更新失败，已恢复原账号配置/);
assert.match(app, /const replaceKey = nextMode === "key"/);
const editStart = app.indexOf("row.querySelector('[data-op=\"edit\"]').onclick");
const configSaveAt = app.indexOf("if (!saveState())", editStart);
const credentialWriteAt = app.indexOf('invoke("set_api_credential"', editStart);
assert.ok(editStart >= 0 && configSaveAt > editStart && credentialWriteAt > configSaveAt,
  "账号编辑应先持久化非敏感配置，再更新系统凭据");

console.log("local credential vault regression tests passed");
