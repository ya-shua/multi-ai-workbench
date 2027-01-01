// 业务脚本沿用经典 script（多个文件共享现有全局状态）。
// 修改 JS/HTML 时整页刷新，保证桌面开发窗口加载最新代码。
export default {
  plugins: [{
    name: "reload-classic-workbench-scripts",
    handleHotUpdate({ file, server }) {
      if (/\\.(?:js|html)$/.test(file)) {
        server.ws.send({ type: "full-reload" });
        return [];
      }
    }
  }]
};
