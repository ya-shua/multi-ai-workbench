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
assert.equal(api.isConfigured({ mode: "key", apiBase: "https://attacker.example/path/localhost", model: "m", apiKey: "" }), false);

const result = await api.callChat({
  mode: "key",
  apiBase: "https://api.example.test/v1",
  model: "test-model",
  apiKey: "test-key-never-used-outside-this-test"
}, [{ role: "user", content: "ping" }]);

assert.equal(result.text, "native transport reply");
assert.equal(result.usage.total, 5);
assert.equal(captured.command, "api_http_post");
assert.equal(captured.args.url, "https://api.example.test/v1/chat/completions");
assert.equal(captured.args.apiKey, "test-key-never-used-outside-this-test");
assert.equal(captured.args.body.model, "test-model");
assert.equal(captured.args.body.messages[0].content, "ping");

// Local Ollama must use its native /api/chat endpoint and must not send an API key.
captured = null;
const local = await api.callChat({
  mode: "local", apiBase: "http://localhost:11434", model: "qwen3:8b", apiKey: ""
}, [{ role: "user", content: "hello" }]);
assert.equal(captured.args.url, "http://localhost:11434/api/chat");
assert.equal(captured.args.apiKey, null);
assert.equal(captured.args.body.stream, false);
assert.equal(local.text, "ollama native reply");

// No fallback/mock response is permitted when the desktop transport fails.
context.window.__TAURI__.core.invoke = async () => { throw new Error("HTTP 401: invalid API key"); };
await assert.rejects(() => api.callChat({
  mode: "key", apiBase: "https://api.example.test/v1", model: "test-model", apiKey: "bad-key"
}, [{ role: "user", content: "ping" }]), /HTTP 401/);

console.log("native API bridge tests passed");
