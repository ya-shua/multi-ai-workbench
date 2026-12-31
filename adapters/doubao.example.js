// 豆包适配器骨架（示例）：真实请求格式需按平台网页版接口适配并持续维护。
// 桌面端通过 Tauri command 注入 ctx.http（带账号代理的请求客户端）与 ctx.store（本地加密存储）。
export default {
  platform: "豆包",
  version: "0.1.0",

  // 登录：打开账号专属 WebView，用户扫码；登录态保存在该账号独立资料目录，互不串号。
  async login(ctx) {
    await ctx.openLoginWindow("https://www.doubao.com/"); // 占位地址，桌面版填官方登录页
    return { loginStatus: "已登录" };
  },

  // 派活：轻量请求，不开窗口。失败抛错，上层回退模拟/换号并提示。
  async send(ctx, text) {
    const res = await ctx.http.post("/chat", { text }); // 占位路径，按真实接口适配
    return res.reply;
  },

  // 签到：由错峰乱序调度器调用（顺序随机/间隔随机/偶尔跳过），返回领取百分比。
  async signin(ctx) {
    const res = await ctx.http.post("/signin", {});
    return res.gainedPercent;
  },

  // 额度：读不到返回 null，界面让用户手动标百分比。
  async quota(ctx) {
    try { return (await ctx.http.get("/quota")).percent; } catch { return null; }
  },

  // 只报登录状态与风控标记；掉线由上层在派活用到时提示重新登录并换号。
  async status(ctx) {
    try { await ctx.http.get("/me"); return { loginStatus: "已登录", risk: "" }; }
    catch { return { loginStatus: "已掉线", risk: "" }; }
  },
};
