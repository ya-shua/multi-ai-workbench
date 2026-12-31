/* 主题预载：避免闪烁。localStorage 优先，其次跟随系统 */
try{var t=localStorage.getItem("workbench-theme");if(t!=="dark"&&t!=="light")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t;}catch(e){document.documentElement.dataset.theme="light";}
