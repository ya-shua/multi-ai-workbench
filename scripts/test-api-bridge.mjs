import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../app/api.js", import.meta.url), "utf8");
let captured = null;
const context = {
  window: {
    __TAURI__: { core: { invoke: async (command, args) => {
      captured = { command, args };
      if (args.url.endsWith("/api/chat")) return { message: { content: "ollama native reply" }, prompt_eval_count: 2, eval_count: 3 };
      return { choices: [{ message: { content: "native transport reply" } }], usage: { prompt_tokens: 2, completion_tokens: 3, total_tokens: 5 } };
    } } }
  },
  URL, AbortController, setTimeout, clearTimeout, console
};
vm.runInNewContext(source, context);
const api = context.window.WorkbenchAPI;
assert.equal(api.isConfigured({ mode: "key", apiBase: "https://attacker.example/path/localhost", model: "m", credentialConfigured: false }), false);
assert.equal(api.isLocal({ mode: "local", apiBase: "http://[::1]:11434" }), true, "IPv6 loopback must be recognized as local");

const result = await api.callChat({
  id: "account-123", mode: "key", credentialConfigured: true,
  apiBase: "https://api.example.test/v1",
  model: "test-model"
}, [{ role: "user", content: "ping" }]);

assert.equal(result.text, "native transport reply");
assert.equal(result.usage.total, 5);
assert.equal(captured.command, "api_http_post_for_account");
assert.equal(captured.args.url, "https://api.example.test/v1/chat/completions");
assert.equal(captured.args.accountId, "account-123");
assert.equal("apiKey" in captured.args, false);
assert.equal(captured.args.body.model, "test-model");
assert.equal(captured.args.body.messages[0].content, "ping");

// Local Ollama must use its native /api/chat endpoint and must not send an API key.
captured = null;
const local = await api.callChat({
  id: "local-1", mode: "local", apiBase: "http://localhost:11434", model: "qwen3:8b"
}, [{ role: "user", content: "hello" }]);
assert.equal(captured.args.url, "http://localhost:11434/api/chat");
assert.equal(captured.args.accountId, null);
assert.equal(captured.args.body.stream, false);
assert.equal(local.text, "ollama native reply");

// OpenAI-compatible localhost runtimes also bypass the credential vault.
captured = null;
await api.callChat({ id: "local-openai", mode: "local", apiBase: "http://localhost:11434/v1", model: "qwen3:8b" }, [{ role: "user", content: "hello" }]);
assert.equal(captured.command, "api_http_post_for_account");
assert.equal(captured.args.accountId, null);


// No fallback/mock response is permitted when the desktop transport fails.
context.window.__TAURI__.core.invoke = async () => { throw new Error("HTTP 401: invalid API key"); };
await assert.rejects(() => api.callChat({
  id: "account-123", mode: "key", credentialConfigured: true, apiBase: "https://api.example.test/v1", model: "test-model"
}, [{ role: "user", content: "ping" }]), /HTTP 401/);

// Browser preview must fail closed for key-backed accounts instead of using fetch/local storage.
const browserContext = { window: {}, URL, AbortController, setTimeout, clearTimeout, console, fetch: async () => { throw new Error("fetch must not be called"); } };
vm.runInNewContext(source, browserContext);
await assert.rejects(() => browserContext.window.WorkbenchAPI.callChat({ id: "account-123", mode: "key", credentialConfigured: true, apiBase: "https://api.example.test/v1", model: "m" }, [{ role: "user", content: "ping" }]), /浏览器预览模式不允许使用或保存 API Key/);

console.log("native API bridge tests passed");
