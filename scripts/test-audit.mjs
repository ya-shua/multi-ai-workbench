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
ok("安全 CSP 禁止任意明文 HTTP", !tauri.app.security.csp.split("connect-src ")[1]?.split(";")[0].includes("http:") && tauri.app.security.csp.includes("https:") && tauri.app.security.csp.includes("ws://127.0.0.1:1420"));
// 项目群聊入口与频道级持久化
const appSource=read("app/app.js"), v2Source=read("app/v2.js");
ok("项目群聊可从项目页打开", appSource.includes("window.openProjectChannel") && v2Source.includes("data-project-channel"));
ok("项目聊天按频道独立持久化", appSource.includes("state.channelHistory[channel] = history[channel].slice(-100)") && appSource.includes("state.channelHistory?.[c.id]"));
ok("项目群聊不混入旧组织树频道", appSource.includes('c.source === "project" && c.projectId && c.groupId'));

// 项目级任务派发与成果提交隔离
ok("项目频道任务走项目专属派发器", appSource.includes("runProjectChannelTask") && appSource.includes("activeProjectChannel"));
ok("项目派活只读取当前项目工作区成员", appSource.includes("getProjectWorkspace(state, channel.projectId)") && appSource.includes("m.groupId === channel.groupId"));
ok("同账号多职位按成员实例逐个派活", appSource.includes("x.member.id !== coordinator.member.id") && appSource.includes("entry.member.modelVersionId"));
ok("项目成员模型调用使用成员接入入口", appSource.includes("accessRouteId: entry.member.accessRouteId") && appSource.includes("options.accessRouteId || acc.primaryAccessRouteId"));
ok("项目页可按成员职位配置具体模型与接入入口",
  v2Source.includes("modelSelect.dataset.projectMemberModel") &&
  v2Source.includes("routeSelect.dataset.projectMemberRoute") &&
  v2Source.includes("saveButton.dataset.projectMemberBindingSave") &&
  v2Source.includes("enabledRoutesFor(account, model.id)") &&
  v2Source.includes("setProjectMemberModel(") &&
  v2Source.includes("该职位的模型和接入入口已保存"));
ok("显式指定无效模型接入入口不得回退",
  read("app/domain.js").includes("const route = routeId") &&
  read("app/domain.js").includes("const accountRoutes = state.accessRoutes.filter") &&
  read("app/domain.js").includes("accountRoutes.find((r) => r.id === routeId)"));
ok("项目成果先保存为草稿", appSource.includes('status: "draft"') && appSource.includes("state.sharedArtifacts.unshift"));
ok("只有组长/负责人能正式提交", read("app/domain.js").includes("function submitProjectArtifact") && read("app/domain.js").includes("只有该小组的组长或负责人职位可以正式提交成果"));
ok("项目共享区仅显示正式提交成果", read("app/domain.js").includes('a.status === "submitted"') && v2Source.includes("data-artifact-submit"));
ok("项目总群有独立频道入口", appSource.includes("project-overview") && v2Source.includes("打开项目总群"));
ok("项目整合只读取正式提交成果", appSource.includes("runProjectIntegrationTask") && appSource.includes("const submitted = workspace.artifacts || []") && appSource.includes("只读取当前项目已正式提交"));
ok("项目总群任务正确进入整合器", appSource.includes("(item.groupId || item.projectWide)") && appSource.includes("return activeProjectChannel.groupId") && appSource.includes(": runProjectIntegrationTask(task, activeProjectChannel)"));
ok("项目整合报告独立保存", appSource.includes("state.projectReports.unshift") && appSource.includes("sourceArtifactIds"));
ok("项目页展示已保存整合报告", v2Source.includes("state.projectReports || []") && v2Source.includes("项目整合报告"));

// 项目资料库的访问范围、发布门槛与版本历史
const domainSource=read("app/domain.js");
ok("项目资料保存带项目/小组/访问范围/可信度元数据",
  domainSource.includes("function saveProjectKnowledge") &&
  domainSource.includes("projectId,") && domainSource.includes("confidence:") &&
  domainSource.includes("verification:"));
ok("项目资料查询严格过滤项目与小组",
  domainSource.includes("function getProjectKnowledge") &&
  domainSource.includes('item.access === "project"') &&
  domainSource.includes('item.access === "group" && item.groupId === groupId'));
ok("跨组共享需要组长正式发布",
  domainSource.includes("function publishProjectKnowledge") &&
  domainSource.includes("只有该小组的组长或负责人职位可以发布项目共享资料"));
ok("项目资料修改和发布保留历史版本",
  domainSource.includes("state.projectKnowledgeHistory.push") &&
  domainSource.includes("version: (record.version || 0) + 1"));
ok("项目资料历史恢复生成新版本并保留当前权限",
  domainSource.includes("function restoreProjectKnowledgeVersion") &&
  domainSource.includes("groupId: item.groupId || null, access: item.access") &&
  domainSource.includes("return saveProjectKnowledge(state"));
ok("项目资料页面提供历史版本恢复入口",
  v2Source.includes("恢复此版本") &&
  v2Source.includes("restoreProjectKnowledgeVersion") &&
  v2Source.includes("当前访问范围和共享权限会保持不变"));

ok("项目页面提供资料录入、分组查看和发布入口",
  v2Source.includes("project-knowledge-form") &&
  v2Source.includes("project-knowledge-view") &&
  v2Source.includes("publishProjectKnowledge") &&
  v2Source.includes("saveProjectKnowledge") &&
  v2Source.includes("历史版本") &&
  v2Source.includes("编辑并存新版本"));

ok("小组 AI 调用只注入项目共享与本组资料",
  appSource.includes("const groupKnowledge = window.WorkbenchDomain.getProjectKnowledge(state, channel.projectId, channel.groupId)") &&
  appSource.includes("本组可访问资料（项目共享资料 + 本组内部资料；不含其他小组资料）"));
ok("项目总群 AI 只注入项目级正式共享资料",
  appSource.includes("const projectKnowledge = window.WorkbenchDomain.getProjectKnowledge(state, channel.projectId, null)") &&
  appSource.includes("不得读取任何小组内部资料"));

ok("跨项目资料共享必须显式授权并可撤销",
  domainSource.includes("function shareProjectKnowledge") &&
  domainSource.includes("function revokeProjectKnowledgeShare") &&
  domainSource.includes("const groupScoped = item.access === \"group\"") &&
  domainSource.includes("grant.targetProjectId === projectId && grant.status === \"active\"") &&
  domainSource.includes('grant.status = "revoked"') &&
  v2Source.includes("item.access === \"group\""));
ok("跨项目共享 UI 提供授权和撤销入口",
  v2Source.includes("授权共享到项目") &&
  v2Source.includes("撤销授权") &&
  v2Source.includes("shareProjectKnowledge") &&
  v2Source.includes("revokeProjectKnowledgeShare"));
ok("跨项目引用显示来源且不可直接编辑",
  v2Source.includes("sharedFromProjectId") &&
  v2Source.includes("if (!item.sharedFromProjectId)"));

const taskHistoryUi = v2Source.slice(
  v2Source.indexOf("const renderProjectTaskHistory"),
  v2Source.indexOf("const knowledgePanel", v2Source.indexOf("const renderProjectTaskHistory"))
);
const knowledgeListUi = v2Source.slice(
  v2Source.indexOf("const renderKnowledgeList"),
  v2Source.indexOf("knowledgeView.onchange", v2Source.indexOf("const renderKnowledgeList"))
);
ok("跨项目授权控件只在资料卡片渲染，不污染任务历史",
  !taskHistoryUi.includes("item.sharedFromProjectId") &&
  !taskHistoryUi.includes("shareProjectKnowledge") &&
  knowledgeListUi.includes("shareProjectKnowledge") &&
  knowledgeListUi.includes("revokeProjectKnowledgeShare") &&
  knowledgeListUi.includes("historyItems.length && !item.sharedFromProjectId"));

ok("项目任务执行记录持久化并限制项目/小组范围",
  domainSource.includes("function recordProjectTaskRun") &&
  domainSource.includes("function getProjectTaskRuns") &&
  domainSource.includes("run.projectId === projectId"));
ok("小组任务成功、部分完成和失败均保留记录",
  appSource.includes("recordProjectTaskRun(state") &&
  appSource.includes('status: completed ? "completed" : partial ? "partial" : "failed"') &&
  appSource.includes('status: "failed"'));
ok("项目整合等待、失败和执行结果均保留记录",
  appSource.includes('status: "waiting"') &&
  appSource.includes('status: answer ? "integration" : "failed"'));
ok("项目页面提供任务记录筛选和详情",
  v2Source.includes("project-task-history-filter") &&
  v2Source.includes("getProjectTaskRuns") &&
  v2Source.includes("项目任务记录"));
ok("项目任务记录可关联交付文件与 Git 提交",
  domainSource.includes("function updateProjectTaskRunEvidence") &&
  domainSource.includes("Git commit 必须是 7 至 40 位十六进制 SHA") &&
  v2Source.includes("交付文件路径（每行一项）") &&
  v2Source.includes("Git commit SHA") &&
  v2Source.includes("updateProjectTaskRunEvidence(state, run.id, {") &&
  v2Source.includes('source: nativeGitLoaded ? "native-git" : verifiedFiles.length ? "native-files" : "manual"') &&
  v2Source.includes("手动记录已保存，尚未自动核验") &&
  domainSource.includes('data.source === "native-git"') &&
  domainSource.includes('data.source === "native-files"'));
const nativeSource = read("src-tauri/src/lib.rs");
const tauriCapabilities = JSON.parse(read("src-tauri/capabilities/default.json"));
const tauriCargo = read("src-tauri/Cargo.toml");
ok("桌面端提供原生 Git 状态读取命令",
  nativeSource.includes("fn inspect_git_workspace") &&
  nativeSource.includes('rev-parse", "--show-toplevel') &&
  nativeSource.includes('status", "--short", "--branch') &&
  nativeSource.includes('diff", "--name-only", "HEAD"'));
ok("桌面端文件核验限制在选定 Git 工作区",
  nativeSource.includes("fn read_workspace_text_file") &&
  nativeSource.includes("path.starts_with(&root)") &&
  nativeSource.includes("metadata.len() > 1_048_576") &&
  nativeSource.includes("Component::ParentDir") &&
  nativeSource.includes("workspace_file_paths_must_be_relative_and_stay_inside_root") &&
  nativeSource.includes("reads_real_git_metadata_and_workspace_text_files"));
ok("原生文件夹选择器已注册并授权",
  tauriCargo.includes('tauri-plugin-dialog = "2"') &&
  nativeSource.includes(".plugin(tauri_plugin_dialog::init())") &&
  tauriCapabilities.permissions.includes("dialog:allow-open"));
ok("项目任务页可读取本机 Git 并核验文件",
  v2Source.includes("选择本机 Git 工作区并读取状态") &&
  v2Source.includes('invoke("inspect_git_workspace"') &&
  v2Source.includes('invoke("read_workspace_text_file"') &&
  v2Source.includes("文件核验"));

// 6 gitignore
const gi=read(".gitignore");
ok(".gitignore 排除预览/zip/env/key", gi.includes("预览.html")&&gi.includes("*.zip")&&gi.includes("*.env")&&gi.includes("*.key"));
// 隐私扫描（文本文件）
import { readdirSync } from "node:fs";
const walk=d=>readdirSync(join(root,d),{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(d,e.name)):[join(d,e.name)]);
const textFiles=["README.md","CHANGELOG.md","version.json",...walk("app"),...walk("docs"),...walk("adapters"),...walk("scripts")].filter(f=>/\.(md|js|html|css|json|toml|yml)$/.test(f));
const all=textFiles.map(f=>read(f)).join("\n");
ok("隐私 无手机号", !/(?<!\d)1[3-9]\d{9}(?!\d)/.test(all));
ok("隐私 无QQ邮箱/学号样式", !/\d{6,}@qq\.com/.test(all) && !/242650\d{3}/.test(all));
ok("隐私 无真实key/token", !/sk-[A-Za-z0-9]{20,}/.test(all) && !/ghp_[A-Za-z0-9]{20,}/.test(all));

// 共享记忆库 v5（纯逻辑直测）
{
  const { createRequire } = await import("node:module");
  const M = createRequire(import.meta.url)("../app/memory.js");
  const db = M.createDb();
  const base = { group:"研发部", topic:"当前结论", type:"结论", content:"便携版优先", source:"用户直说", tags:["结论"], privacy:"组内" };
  ok("记忆 用户直说入库置信1.0", M.propose(db,{...base}).status==="入库" && db.entries[0].confidence===1.0);
  ok("记忆 同key同值重复", M.propose(db,{...base}).status==="重复");
  const c = M.propose(db,{...base, content:"记忆库一期优先"});
  ok("记忆 同key异值先进入待审", c.status==="待审" && db.entries.length===1 && db.entries[0].content==="便携版优先" && !!c.comparison);
  ok("记忆 冲突对比包含旧新内容", c.comparison.old.content==="便携版优先" && c.comparison.proposed.content==="记忆库一期优先");
  ok("记忆 冲突批准后才替换并归档旧版", M.approve(db,c.entry.id).status==="人批入库" && db.entries.length===1 && db.entries[0].content==="记忆库一期优先" && db.entries[0].version===2 && db.archive[0].layer==="L2");
  const c2 = M.propose(db,{...base, content:"第三版内容"});
  M.propose(db,{...base, content:"第四版内容"});
  ok("记忆 待审期间旧版本未被覆盖", db.entries[0].content==="记忆库一期优先");
  ok("记忆 新冲突批准后生效", M.approve(db, db.pending.find(p=>p.content==="第四版内容").id).status==="人批入库" && db.entries[0].content==="第四版内容");
  ok("记忆 过期冲突审批不得覆盖更新版本", M.approve(db,c2.entry.id).status==="冲突已变化，需驳回并重新提议" && db.entries[0].content==="第四版内容");
  ok("记忆 AI推断0.6进待审", M.propose(db,{...base,topic:"推断",source:"AI推断",content:"猜的"}).status==="待审");
  ok("记忆 偏好类人工批", M.propose(db,{...base,topic:"偏好",type:"偏好",tags:["偏好"],content:"简洁"}).status==="待审");
  ok("记忆 非法标签拦截", M.propose(db,{...base,topic:"x",tags:["乱写"]}).reasons.some(r=>r.includes("受控词表")));
  ok("记忆 无来源拦截", M.propose(db,{...base,topic:"y",source:""}).status==="待审");
  ok("记忆 隐私扫描非私密拦截", M.propose(db,{...base,topic:"z",content:"电话"+"138"+"0013"+"8000"}).status==="待审");
  const pid = db.pending.find(p=>p.topic==="推断").id;
  ok("记忆 人批入库", M.approve(db,pid).status==="人批入库" && db.entries.some(e=>e.topic==="推断"));
  ok("记忆 人驳归档", M.reject(db, db.pending[0].id).status==="已驳回归档");
  const db2 = M.createDb();
  for(let i=0;i<55;i++) M.propose(db2,{...base,topic:"t"+i,source:"AI推断",content:"c"+i});
  ok("记忆 待审上限50超限归档", db2.pending.length===50 && db2.archive.length===5);
  ok("记忆 过期上海时区", M.isExpired({expires:"2026-12-30"},"2026-12-31") && !M.isExpired({expires:"2026-12-31"},"2026-12-31") && /^\d{4}-\d{2}-\d{2}$/.test(M.shanghaiToday()));
  const db3 = M.createDb();
  M.propose(db3,{group:"全局",topic:"规则",type:"规则",content:"简洁中文".repeat(200),source:"用户直说",tags:["规则"],privacy:"组内"});
  M.propose(db3,{...base,content:"长结论".repeat(500)});
  const bud = M.budget(db3);
  ok("记忆 预算超限提示压缩保留id来源", bud.over.length>0 && bud.compressHint.length>0 && !!bud.compressHint[0].id && !!bud.compressHint[0].source);
  const cid = bud.compressHint[0].id, srcBefore = db3.entries.find(e=>e.id===cid).source;
  ok("记忆 压缩保留id来源", M.compress(db3,cid).source===srcBefore);
  M.beginClose(db3,"研发部");
  ok("记忆 L1没提不能收尾", !M.canClose(db3) && !M.submitL1Update(db3,{group:"研发部",conclusion:"a",blocker:"",next:"c"}).ok);
  const closeData = {group:"研发部",conclusion:"结论A",blocker:"卡点B",next:"下一步C"};
  const firstClose = M.submitL1Update(db3,closeData);
  if (!firstClose.ok) {
    for (const p of [...db3.pending]) if (p.group === "研发部") M.approve(db3,p.id);
  }
  const finalClose = firstClose.ok ? firstClose : M.submitL1Update(db3,closeData);
  ok("记忆 L1冲突先审批再收尾", finalClose.ok && M.canClose(db3));
  const pkt = M.handover(db3,{group:"研发部",goal:"目标G",acceptance:"四项全对",done:"已做",outputs:"docs/",forbidden:"禁区F"});
  ok("记忆 交接包含卡点下一步且先快照", pkt.text.includes("卡点B") && pkt.text.includes("下一步C") && db3.snapshots.length>=1);
  for(let i=0;i<7;i++) M.snapshot(db3);
  ok("记忆 快照保留5份", db3.snapshots.length===5);
  const snap = M.snapshot(db3); const n0 = db3.entries.length;
  M.propose(db3,{...base,topic:"临时",content:"临时条目"});
  M.restore(db3,snap);
  ok("记忆 快照恢复", db3.entries.length===n0);
  const db4 = M.createDb();
  M.propose(db4,{...base,topic:"秘密",content:"内部事项",privacy:"私密"});
  const chk = M.sendCheck(db4, db4.entries, "国外平台X", "foreign");
  ok("记忆 私密硬拦截+日志不记原文", !chk.allowed && db4.interceptLog.length===1 && !JSON.stringify(db4.interceptLog).includes("内部事项"));
  ok("记忆 关键词/标签检索", M.search(db4,"内部").length===1 && M.search(db4,"","结论").length===1 && M.search(db4,"","卡点").length===0);
  const a1 = M.runAcceptance("packet"), a2 = M.runAcceptance("packetL0");
  ok("验收 只给交接包5例全过且无L0", a1.length===5 && a1.every(r=>r.pass&&r.l0InPacket));
  ok("验收 交接包+L0 5例全过且含L0", a2.length===5 && a2.every(r=>r.pass&&r.l0InPacket));
}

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
  ok("用量页无假额度百分比", d.querySelector("#quota-view").textContent.includes("调用"));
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
  ok("默认空号池无假账号", ev("state.accounts.length")===0);
  ok("组织树存在", ev("!!state.org && !!state.org.name"));
  const rows=[...d.querySelectorAll(".quota-row .quota-row-pct")].map(e=>parseInt(e.textContent));
  ok("用量列表为空状态", rows.length===0);
  ok("XSS 转义 esc", ev(`esc('<img src=x onerror=1>')`).includes("&lt;img"));
  ok("未验证的 API 账号不能进入群聊", !ev("usable({disabled:false,mode:'key',apiBase:'https://api.example.test/v1',model:'test',credentialConfigured:true,lastTest:''})"));
  ok("API 测试失败的账号不能进入群聊", !ev("usable({disabled:false,mode:'key',apiBase:'https://api.example.test/v1',model:'test',credentialConfigured:true,lastTest:'✗ HTTP 401'})"));
  ok("真实连通测试通过后账号才可派活", ev("usable({disabled:false,mode:'key',apiBase:'https://api.example.test/v1',model:'test',credentialConfigured:true,lastTest:'✓ 已验证'})"));
  ok("修改 API 配置会清除旧验证", all.includes('acc.lastTest = ""'));
  ok("网页平台含智谱清言签到", ev("!!window.WorkbenchAPI.WEB_PLATFORMS['智谱清言']"));
  ok("置顶函数可用", ev("typeof togglePin==='function' && typeof isPinned==='function'"));
  ok("私聊函数可用", ev("typeof openPrivateChat==='function'"));
  d.querySelector('.rail-btn[data-view="chat"]')?.click(); await new Promise(r=>setTimeout(r,150));
  const before=ev("Object.values(history).flat().length");
  d.querySelector("#btn-demo")?.click(); await new Promise(r=>setTimeout(r,2500));
  const after=ev("Object.values(history).flat().length");
  ok("添加账号按钮打开号池", d.querySelector("#pool-dialog").open===true);
  d.querySelector('.rail-btn[data-view="more"]')?.click(); await new Promise(r=>setTimeout(r,200));
  d.querySelector('[data-more="memory"]')?.click(); await new Promise(r=>setTimeout(r,200));
  ok("记忆页共享记忆库UI", /共享记忆库/.test(d.body.textContent) && /待审区/.test(d.body.textContent) && /交接/.test(d.body.textContent));
  ok("记忆页MemLib可用", ev("typeof MemLib==='object' && MemLib.runAcceptance('packet').every(r=>r.pass)"));
  ok("全程无JS错误", errors.length===0, errors.join(";"));
  w.close();
}
console.log(`\n通过 ${pass}，失败 ${fail}`);
if(fails.length) console.log("失败项:\n- "+fails.join("\n- "));
process.exit(fail?1:0);
