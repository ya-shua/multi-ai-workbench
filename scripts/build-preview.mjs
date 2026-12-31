// 把 app/ 多文件合并成单文件 预览.html（验收用，点开即完整界面）
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const app = join(root, "app");
let html = readFileSync(join(app, "index.html"), "utf8");
for (const css of ["styles.css", "v2.css", "v3.css", "v4.css", "v5.css"]) {
  html = html.replace(`<link rel="stylesheet" href="${css}">`,
    `<style>\n/* ${css} */\n${readFileSync(join(app, css), "utf8")}\n</style>`);
}
for (const js of ["theme.js", "api.js", "app.js", "v2.js", "v4.js", "v5.js", "memory.js"]) {
  html = html.replace(`<script src="${js}"></script>`,
    `<script>\n/* ${js} */\n${readFileSync(join(app, js), "utf8")}\n</script>`);
}
if (/(?:src|href)="(?:theme|api|app|v2|v4|v5|memory)\.js"|href="(?:styles|v2|v3|v4|v5)\.css"/.test(html))
  throw new Error("预览仍有外部引用，合并失败");
writeFileSync(join(root, "预览.html"), html);
console.log("预览.html 已生成", Math.round(html.length / 1024) + "KB");
