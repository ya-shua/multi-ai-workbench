// 多AI智能工作台桌面端入口（Tauri 2 最小骨架）
// 前端为 ../app 静态页面；后续在此接入按账号代理转发等原生能力。
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("启动多AI智能工作台失败");
}
