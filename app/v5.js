// v0.3.7 状态条+快捷入口 / v0.3.8 快捷键帮助+任务示例
(function(){
"use strict";
const q=(s)=>document.querySelector(s);
const go=(v)=>document.querySelector(`.rail-btn[data-view="${v}"]`)?.click();
// 状态条：一眼看可用账号/平均额度/下次签到
function statusBar(){
  if(q("#status-bar"))return;
  const bar=document.createElement("div");bar.id="status-bar";document.body.appendChild(bar);
  const render=()=>{
    const accs=state.accounts||[];
    const usableN=accs.filter(a=>typeof usable==="function"?usable(a):(!a.disabled&&a.quotaPercent>0)).length;
    const avg=accs.length?Math.round(accs.reduce((s,a)=>s+(a.quotaPercent||0),0)/accs.length):0;
    const t=state.schedule?.signinTime||state.schedule?.time||"未设置";
    bar.innerHTML=`<span>可用账号 <b>${usableN}/${accs.length}</b></span><span>平均额度 <b>${avg}%</b></span><span>自动签到 <b>${t}</b>（静默）</span><span>右键会话可置顶 · Ctrl+K 搜索 · ? 快捷键</span>`;
  };
  render();setInterval(render,5000);
}
// 聊天空状态快捷入口：新用户知道先干什么
function welcome(){
  const msgs=q("#messages");if(!msgs||q("#welcome-card")||sessionStorage.getItem("welcome-closed")||msgs.children.length>2)return;
  const card=document.createElement("div");card.id="welcome-card";card.className="welcome-card";
  card.innerHTML=`<h3>今天让团队干什么？</h3><p>选模板组队、签到领额度，或直接在下方给监工发任务。</p>
  <button id="qa-close" style="float:right" title="关闭">✕</button><div class="quick-actions">
    <button data-go="templates">套工作模板</button>
    <button data-go="schedule">一键签到领额度</button>
    <button data-go="quota">看账号额度</button>
    <button id="qa-demo">看演示任务</button>
  </div>`;
  msgs.prepend(card);
  card.querySelectorAll("[data-go]").forEach(b=>b.onclick=()=>go(b.dataset.go));
  card.querySelector("#qa-close").onclick=()=>{sessionStorage.setItem("welcome-closed","1");card.remove();};
  card.querySelector("#qa-demo").onclick=()=>q("#btn-demo")?.click();
}
// 任务输入示例轮换（不覆盖用户已输入）
const examples=["给监工发任务，例如：做一个校园防钓鱼宣传方案","例如：帮我把这份作业说明改得像学生自己写的","例如：对比三个 AI 对这个选题的看法","例如：写一个签到提醒的小脚本并评审"];
let ei=0;setInterval(()=>{const i=q("#task-input");if(i&&!i.value&&document.activeElement!==i)i.placeholder=examples[++ei%examples.length];},6000);
// ? 快捷键帮助
document.addEventListener("keydown",(e)=>{
  if(e.key==="?"&&!/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName||"")){
    e.preventDefault();
    const old=q(".v5-help");if(old){old.remove();return;}
    const d=document.createElement("div");d.className="v4-panel v5-help";
    d.innerHTML=`<h3>快捷键</h3><p>Ctrl+K 全局搜索<br>Ctrl+Enter 发送任务<br>右键会话/账号/任务：置顶等菜单<br>? 打开/关闭本帮助</p><button onclick="this.parentElement.remove()">关闭</button>`;
    document.body.appendChild(d);
  }
});
statusBar();welcome();
new MutationObserver(()=>{statusBar();welcome();}).observe(document.body,{childList:true,subtree:true});
})();
