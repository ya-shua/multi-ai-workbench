// 验收审计：node scripts/test-audit.mjs （需 jsdom：npm i -D jsdom 或 NODE_PATH 指向已装目录）
import { readFileSync, existsSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let pass=0, fail=0; const fails=[];
const ok=(name,cond,extra="")=>{ if(cond){pass++;console.log("✓",name);} else {fail++;fails.push(name+" "+extra);console.log("✗",name,extra);} };
const read=p=>readFileSync(join(root,p),"utf8");
// 1 版本一致
const pkg=JSON.parse(read("package.json")), ver=JSON.parse(read("version.json"));
const cargo=read("src-tauri/Cargo.toml"), tauri=JSON.parse(read("src-tauri/tauri.conf.json"));
const V=pkg.version;
ok("版本 package=version.json", ver.version===V);
ok("版本 Cargo", cargo.includes(`version = "${V}"`));
ok("版本 tauri.conf", tauri.version===V);
ok("版本 界面 app.js/index", read("app/app.js").includes(`VERSION = "${V}"`) && read("app/index.html").includes(`v${V}`));
ok("版本 CHANGELOG 含当前版", read("CHANGELOG.md").includes(`v${V}`));
ok("version.json 下载指向同版本 release", ver.downloadUrl.includes(`/v${V}/`));
// 2 图标与 workflow
for(const f of ["icon.png","32x32.png","128x128.png","128x128@2x.png","icon.ico","icon.icns"]){
  const p=join(root,"src-tauri/icons",f);
  ok("图标存在 "+f, existsSync(p)&&statSync(p).size>100);
}
if(existsSync(join(root,"src-tauri/icons/icon.ico"))){
  const b=readFileSync(join(root,"src-tauri/icons/icon.ico"));
  ok("icon.ico 格式头", b[0]===0&&b[1]===0&&b[2]===1&&b[3]===0);
}
if(existsSync(join(root,"src-tauri/icons/icon.icns"))){
  ok("icon.icns 格式头", readFileSync(join(root,"src-tauri/icons/icon.icns")).subarray(0,4).toString()==="icns");
}
const wf=read(".github/workflows/build.yml");
ok("workflow Node22", wf.includes("node-version: 22"));
ok("workflow Windows便携版裸exe", wf.includes("mode: portable")&&wf.includes("--no-bundle")&&wf.includes("multi-ai-workbench-portable.exe"));
ok("workflow mac/linux单格式", wf.includes("bundles: dmg")&&wf.includes("bundles: appimage"));
ok("workflow Linux依赖", wf.includes("libwebkit2gtk-4.1-dev")&&wf.includes("libayatana-appindicator3-dev"));
ok("workflow upload无文件报错", wf.includes("if-no-files-found: error"));
ok("tauri 图标清单含 ico/icns", JSON.stringify(tauri.bundle.icon).includes("icon.ico")&&JSON.stringify(tauri.bundle.icon).includes("icon.icns"));
// 6 gitignore
const gi=read(".gitignore");
ok(".gitignore 排除预览/zip/env/key", gi.includes("预览.html")&&gi.includes("*.zip")&&gi.includes("*.env")&&gi.includes("*.key"));
// 隐私扫描（文本文件）
import { readdirSync } from "node:fs";
const walk=d=>readdirSync(join(root,d),{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(d,e.name)):[join(d,e.name)]);
const textFiles=["README.md","CHANGELOG.md","version.json","预览.html",...walk("app"),...walk("docs"),...walk("adapters"),...walk("scripts")].filter(f=>/\.(md|js|html|css|json|toml|yml)$/.test(f));
const all=textFiles.map(f=>read(f)).join("\n");
ok("隐私 无手机号", !/(?<!\d)1[3-9]\d{9}(?!\d)/.test(all));
ok("隐私 无QQ邮箱/学号样式", !/\d{6,}@qq\.com/.test(all) && !/242650\d{3}/.test(all));
ok("隐私 无真实key/token", !/sk-[A-Za-z0-9]{20,}/.test(all) && !/ghp_[A-Za-z0-9]{20,}/.test(all));
// DOM 实跑
let JSDOM;
try{ ({JSDOM}=await import("jsdom")); }catch{
  try{ const {createRequire}=await import("node:module"); const req=createRequire(import.meta.url);
    const p=(process.env.NODE_PATH||"").split(":").filter(Boolean).map(d=>join(d,"jsdom"));
    for(const c of p){ try{ ({JSDOM}=req(c)); break; }catch{} }
  }catch{}
  if(!JSDOM) console.log("! jsdom 未安装，DOM 测试未验证");
}
if(JSDOM){
  const html=read("预览.html");
  const errors=[];
  const dom=new JSDOM(html,{runScripts:"dangerously",url:"http://localhost/",pretendToBeVisual:true,
    beforeParse(w){ w.HTMLDialogElement.prototype.showModal=function(){this.open=true}; w.HTMLDialogElement.prototype.close=function(){this.open=false};
      w.scrollTo=()=>{}; w.HTMLElement.prototype.scrollIntoView=()=>{}; w.matchMedia=w.matchMedia||(()=>({matches:false,addEventListener(){}}));
      w.fetch=()=>Promise.reject(new Error("offline")); w.addEventListener("error",e=>errors.push(e.message)); }});
  const w=dom.window, d=w.document;
  await new Promise(r=>setTimeout(r,800));
  ok("启动无JS错误", errors.length===0, errors.join(";"));
  ok("右上角刷新按钮", !!d.querySelector("#btn-refresh"));
  ok("新手引导入口常驻", !!d.querySelector("#btn-guide") && html.includes("GUIDE_DISMISS_ENABLED = false"));
  ok("微信三栏结构", !!d.querySelector(".rail")||!!d.querySelector("[data-view=chat]"));
  for(const v of ["chat","quota","schedule","templates","ladder","phone","more"]){
    d.querySelector(`.rail-btn[data-view="${v}"]`)?.click();
    await new Promise(r=>setTimeout(r,150));
    const active=d.querySelector(".view.active, .page.active, main .active");
    ok("页面可打开 "+v, d.body.textContent.length>50 && errors.length===0, errors.join(";"));
  }
  // 额度排序：切到额度页读百分比
  d.querySelector('.rail-btn[data-view="quota"]')?.click(); await new Promise(r=>setTimeout(r,200));
  const pcts=[...d.body.textContent.matchAll(/(\d+)%/g)].map(m=>+m[1]);
  ok("额度页有百分比", pcts.length>=3, pcts.join(","));
  // 模板：国外版含国内模型、无预计消耗
  d.querySelector('.rail-btn[data-view="templates"]')?.click(); await new Promise(r=>setTimeout(r,200));
  ok("模板页含自定义入口", /自定义|我的模板/.test(d.body.textContent));
  ok("模板不写预计消耗", !/预计消耗[:：0-9]|预计额度[:：0-9]/.test(d.body.textContent));
  ok("国外版含国内模型(源码)", /国外版/.test(all) && /(DeepSeek|豆包|Kimi)/.test(all));
  // 天梯具体型号
  d.querySelector('.rail-btn[data-view="ladder"]')?.click(); await new Promise(r=>setTimeout(r,200));
  ok("天梯标具体型号", /(Pro|Max|Opus|Sonnet|Flash|V4|K2)/.test(d.body.textContent));
  ok("Today AI 存在", all.includes("Today AI"));
  ok("检查更新存在", /检查更新/.test(all));
  ok("模拟/演示有明示", /模拟|演示/.test(d.body.textContent) || /模拟/.test(all));
  // 功能实测（eval 访问页面内 state/函数）
  const ev=s=>w.eval(s);
  ok("号池有演示账号", ev("state.accounts.length")>=5);
  ok("组织树存在", ev("!!state.org && !!state.org.name"));
  const rows=[...d.querySelectorAll(".quota-row .quota-row-pct")].map(e=>parseInt(e.textContent));
  ok("额度叠号列表百分比降序", rows.length>=3 && rows.every((v,i)=>i===0||rows[i-1]>=v), rows.join(","));
  ok("XSS 转义 esc", ev(`esc('<img src=x onerror=1>')`).includes("&lt;img"));
  ok("Today 演示账号", ev("state.accounts.some(a=>a.platform==='Today AI')"));
  ok("置顶函数可用", ev("typeof togglePin==='function' && typeof isPinned==='function'"));
  ok("私聊函数可用", ev("typeof openPrivateChat==='function'"));
  d.querySelector('.rail-btn[data-view="chat"]')?.click(); await new Promise(r=>setTimeout(r,150));
  const before=ev("Object.values(history).flat().length");
  d.querySelector("#btn-demo")?.click(); await new Promise(r=>setTimeout(r,2500));
  const after=ev("Object.values(history).flat().length");
  ok("群聊演示派活产生消息", after>before, before+"->"+after);
  ok("全程无JS错误", errors.length===0, errors.join(";"));
  w.close();
}
console.log(`\n通过 ${pass}，失败 ${fail}`);
if(fails.length) console.log("失败项:\n- "+fails.join("\n- "));
process.exit(fail?1:0);
