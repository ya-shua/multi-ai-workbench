// v0.3.2+ 迭代模块：参考同类多账号工作台的真实高频功能（智能切号/重置倒计时/群发/笔记/缩放等），原创实现
(function(){
"use strict";
const q=(s)=>document.querySelector(s);
const toast=(t)=>window.WorkbenchV2?.notify?WorkbenchV2.notify(t):alert(t);
const usableAcc=(a)=>typeof usable==="function"?usable(a):(!a.disabled&&a.quotaPercent>0); // 与派活同一可用判定（含代理/掉线）
// 额度重置倒计时：按平台周期估算（账号模式每日、Key模式5小时窗、本地不限），详情/列表旁展示
function resetText(a){
  if(a.mode==="local")return "本地不限额";
  const now=new Date(); let target=new Date(now);
  if(a.mode==="key"){target.setMinutes(0,0,0);target.setHours(now.getHours()+ (5-(now.getHours()%5)));}
  else{target.setHours(24,0,0,0);}
  const ms=target-now, h=Math.floor(ms/3600000), m=Math.floor(ms%3600000/60000);
  return `约 ${h}时${m}分后重置`;
}
window.WorkbenchResetText=resetText;
// 额度页工具栏：智能切号 / 刷额度
function mountQuotaBar(){
  const stats=q("#quota-stats"); if(!stats||q("#v4-quota-bar"))return;
  const bar=document.createElement("div"); bar.id="v4-quota-bar"; bar.className="v4-bar";
  bar.innerHTML=`<button class="primary" id="v4-smart">⚡ 智能切号（切到额度最高）</button>
  <button id="v4-refresh-quota">↻ 刷额度</button><span class="v4-reset" id="v4-reset-hint"></span>`;
  stats.after(bar);
  const hint=()=>{const best=[...state.accounts].filter(usableAcc).sort((x,y)=>y.quotaPercent-x.quotaPercent)[0];
    q("#v4-reset-hint").textContent=best?`当前最能打：${displayName(best)} ${best.quotaPercent}% · ${resetText(best)}`:"暂无可用账号，去签到或添加账号";};
  hint(); setInterval(hint,60000);
  q("#v4-smart").onclick=()=>{
    const best=[...state.accounts].filter(usableAcc).sort((x,y)=>y.quotaPercent-x.quotaPercent)[0];
    if(!best){toast("没有可用账号：先签到领额度，或添加账号。");return;}
    toast(`已智能切到 ${displayName(best)}（${best.platform} ${best.modelName||""}，额度 ${best.quotaPercent}%，${resetText(best)}）。`);
    if(typeof openPrivateChat==="function")openPrivateChat(best.id);
  };
  q("#v4-refresh-quota").onclick=()=>{
    if(typeof renderQuota==="function")renderQuota(); hint();
    if(window.WorkbenchV2?.checkQuotaAlerts)WorkbenchV2.checkQuotaAlerts();
    toast("额度已按本地记录刷新（原型不联网查额度，不编造涨幅；签到后自动更新）。");
  };
}
mountQuotaBar();
new MutationObserver(()=>mountQuotaBar()).observe(document.body,{childList:true,subtree:true});
})();
// 第2轮：一键群发 + @成员 + 笔记本（收藏回复/引用进任务）
(function(){
"use strict";
const q=(s)=>document.querySelector(s);
const toast=(t)=>window.WorkbenchV2?.notify?WorkbenchV2.notify(t):alert(t);
const esc4=(s)=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
if(!Array.isArray(state.notes))state.notes=[{id:"n0",title:"使用小记",body:"把 AI 的好回复收藏到这里，写任务时一键引用。",ts:Date.now()}];
function panel(html){document.querySelector(".v4-panel")?.remove();const d=document.createElement("div");d.className="v4-panel";d.innerHTML=html;document.body.appendChild(d);return d;}
function mountComposerBar(){
  const form=q("#composer"); if(!form||q("#v4-broadcast"))return;
  const b=document.createElement("button");b.type="button";b.id="v4-broadcast";b.textContent="一键群发";b.title="同一问题发给所有可用账号，比答案";
  const at=document.createElement("button");at.type="button";at.id="v4-at";at.textContent="@成员";at.title="在任务里点名某个 AI";
  const nb=document.createElement("button");nb.type="button";nb.id="v4-notes";nb.textContent="笔记本";nb.title="收藏好回复，引用进任务";
  form.prepend(nb,at,b);
  b.onclick=()=>{
    const input=q("#task-input"); const text=input.value.trim()||"用一句话介绍你最擅长什么";
    const targets=state.accounts.filter(a=>typeof usable==="function"?usable(a):(!a.disabled&&a.quotaPercent>0));
    if(!targets.length){toast("没有可用账号可群发，先签到或添加账号。");return;}
    if(typeof say==="function"){say("all","你",`【一键群发】${text}`,{me:true});
      targets.slice(0,6).forEach((a,i)=>setTimeout(()=>say("all",displayName(a),`我是${a.nickname}（${a.platform} ${a.modelName||""}，${a.role}），这个问题交给我：先给结论，再给依据。`),500*(i+1)));}
    toast(`已群发给 ${Math.min(6,targets.length)} 个可用账号，在总群比答案。`);
    document.querySelector('.rail-btn[data-view="chat"]')?.click();
  };
  at.onclick=()=>{
    const names=state.accounts.filter(a=>!a.disabled).map(a=>a.nickname);
    const d=panel(`<h3>@成员</h3><p>点一个名字插入输入框，监工优先派给它。</p>`+names.map(n=>`<button class="v4-note" data-at="${esc4(n)}">@${esc4(n)}</button>`).join("")+`<button id="v4-close">关闭</button>`);
    d.querySelectorAll("[data-at]").forEach(x=>x.onclick=()=>{const i=q("#task-input");i.value=(i.value+" @"+x.dataset.at+" ").trimStart();i.focus();d.remove();});
    d.querySelector("#v4-close").onclick=()=>d.remove();
  };
  nb.onclick=()=>{
    const d=panel(`<h3>笔记本</h3><input id="v4-note-title" placeholder="标题"><textarea id="v4-note-body" rows="4" placeholder="记下好回复、灵感、常用话术"></textarea>
    <div class="v4-bar"><button class="primary" id="v4-note-save">保存笔记</button><button id="v4-note-close">关闭</button></div>
    <div id="v4-note-list"></div>`);
    const list=()=>{d.querySelector("#v4-note-list").innerHTML=state.notes.map(n=>`<div class="v4-note"><b>${esc4(n.title)}</b>\n${esc4(n.body)}
      <div class="v4-bar"><button data-quote="${n.id}">引用进任务</button><button data-del="${n.id}">删除</button></div></div>`).join("")||"暂无笔记";
      d.querySelectorAll("[data-quote]").forEach(x=>x.onclick=()=>{const n=state.notes.find(v=>v.id===x.dataset.quote);const i=q("#task-input");i.value=(i.value+" "+n.body).trim();i.focus();d.remove();});
      d.querySelectorAll("[data-del]").forEach(x=>x.onclick=()=>{state.notes=state.notes.filter(v=>v.id!==x.dataset.del);saveState();list();});};
    list();
    d.querySelector("#v4-note-save").onclick=()=>{const title=d.querySelector("#v4-note-title").value.trim()||"未命名";const body=d.querySelector("#v4-note-body").value.trim();
      if(!body){toast("先写点内容再保存。");return;} state.notes.unshift({id:"n"+Date.now(),title,body,ts:Date.now()});saveState();list();toast("笔记已保存。");};
    d.querySelector("#v4-note-close").onclick=()=>d.remove();
  };
}
mountComposerBar();
new MutationObserver(()=>mountComposerBar()).observe(document.body,{childList:true,subtree:true});
})();
// 第3轮：文件拖入提取 + 界面缩放 + 导出对话 + 提示音开关
(function(){
"use strict";
const q=(s)=>document.querySelector(s);
const toast=(t)=>window.WorkbenchV2?.notify?WorkbenchV2.notify(t):alert(t);
if(![.9,1,1.1].includes(state.settings.uiScale))state.settings.uiScale=1; state.settings.soundOn ??= false;
const applyScale=()=>document.documentElement.style.setProperty("--ui-scale",state.settings.uiScale);
applyScale();
function beep(){if(!state.settings.soundOn)return;try{const c=new (window.AudioContext||window.webkitAudioContext)();const o=c.createOscillator(),g=c.createGain();o.frequency.value=880;g.gain.value=.05;o.connect(g).connect(c.destination);o.start();o.stop(c.currentTime+.12);}catch(e){}}
window.WorkbenchBeep=beep;
// 顶栏工具：缩放/提示音/导出
function mountTopTools(){
  const bar=q(".top-actions"); if(!bar||q("#v4-zoom"))return;
  const z=document.createElement("button");z.id="v4-zoom";z.textContent="缩放 "+Math.round(state.settings.uiScale*100)+"%";z.title="界面缩放 90/100/110%";
  z.onclick=()=>{const steps=[.9,1,1.1];const i=steps.indexOf(state.settings.uiScale);state.settings.uiScale=steps[(i+1)%steps.length];saveState();applyScale();z.textContent="缩放 "+Math.round(state.settings.uiScale*100)+"%";};
  const s=document.createElement("button");s.id="v4-sound";s.textContent=state.settings.soundOn?"提示音开":"提示音关";
  s.onclick=()=>{state.settings.soundOn=!state.settings.soundOn;saveState();s.textContent=state.settings.soundOn?"提示音开":"提示音关";beep();};
  const ex=document.createElement("button");ex.id="v4-export-chat";ex.textContent="导出对话";
  ex.onclick=()=>{
    const msgs=[...document.querySelectorAll("#messages .msg-row, #messages .sys, #messages .time-sep")].map(e=>e.innerText).filter(Boolean).join("\n\n");
    const blob=new Blob([msgs||"暂无对话"],{type:"text/plain;charset=utf-8"});const a=document.createElement("a");
    a.href=URL.createObjectURL(blob);a.download="工作台对话导出.txt";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
    toast("对话已导出为 txt。");
  };
  bar.prepend(z,s,ex);
}
mountTopTools();
// 拖拽文件到聊天：文本类提取进输入框，存文件工作区
const dropZone=q("#messages")||document.body;
["dragenter","dragover"].forEach(ev=>dropZone.addEventListener(ev,e=>{e.preventDefault();dropZone.classList.add("v4-drop");}));
["dragleave","drop"].forEach(ev=>dropZone.addEventListener(ev,e=>{e.preventDefault();dropZone.classList.remove("v4-drop");}));
dropZone.addEventListener("drop",async e=>{
  const files=[...e.dataTransfer.files]; if(!files.length)return;
  state.files=Array.isArray(state.files)?state.files:[];
  const accepted=files.slice(0,3);
  for(const f of accepted){
    let text="";
    if(/text|json|csv|md/.test(f.type)||/\.(txt|md|csv|json)$/i.test(f.name)){text=(await f.text()).slice(0,2000);}
    state.files.unshift({id:"f"+Date.now()+Math.random().toString(36).slice(2,6),name:f.name,ver:1,from:"拖拽上传",content:text||`（${f.type||"文件"}，${Math.round(f.size/1024)}KB，桌面版提取全文）`,ts:Date.now()});
    const i=q("#task-input"); if(i&&text)i.value=(i.value+` 参考文件《${f.name}》：${text.slice(0,300)}`).trim();
  }
  saveState(); beep(); toast(`已接收 ${accepted.length} 个文件${files.length>accepted.length?`（共 ${files.length} 个，只处理前 3 个）`:""}，存入文件工作区，文本已填进输入框。`);
});
})();
