// 现有业务脚本使用经典 script，保留其全局共享方式。
 // 修改这些脚本时触发整页刷新，确保桌面开发窗口立即加载新代码。
export default {
  plugins: [{
    name: "reload-classic-workbench-scripts",
    handleHotUpdate({ file, server }) {
      if (file.replace(/\\\\/g, "/").includes("/app/") && /\\.(?:js|html)$/.test(file)) {
        server.ws.send({ type: "full-reload" });
        return [];
      }
    }
  }]
};
