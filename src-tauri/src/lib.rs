// 桌面端原生能力：每账号独立登录态的平台网页窗口（多账号多开互不干扰）。
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

#[tauri::command]
fn open_account_window(
    app: tauri::AppHandle,
    account_id: String,
    title: String,
    url: String,
) -> Result<(), String> {
    // 只允许 https 平台网址，账号 id 只留安全字符防路径穿越
    if !url.starts_with("https://") {
        return Err("只允许打开 https 平台网址".into());
    }
    let safe_id: String = account_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    if safe_id.is_empty() {
        return Err("账号 id 不合法".into());
    }
    let label = format!("account-{safe_id}");
    if let Some(win) = app.get_webview_window(&label) {
        let _ = win.show();
        let _ = win.set_focus();
        return Ok(());
    }
    let parsed: tauri::Url = url.parse().map_err(|e| format!("网址不合法: {e}"))?;
    let builder = WebviewWindowBuilder::new(&app, &label, WebviewUrl::External(parsed))
        .title(title)
        .inner_size(1100.0, 800.0);
    // Windows/Linux：每账号独立数据目录 = 独立 cookie/登录态
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    let builder = {
        let dir = app
            .path()
            .app_data_dir()
            .map_err(|e| e.to_string())?
            .join("account-profiles")
            .join(&safe_id);
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        builder.data_directory(dir)
    };
    // macOS：每账号独立 data store
    #[cfg(target_os = "macos")]
    let builder = {
        let mut id = [0u8; 16];
        for (i, b) in safe_id.bytes().enumerate() {
            id[i % 16] = id[i % 16].wrapping_add(b).wrapping_mul(31);
        }
        builder.data_store_identifier(id)
    };
    builder.build().map_err(|e| e.to_string())?;
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![open_account_window])
        .run(tauri::generate_context!())
        .expect("启动多AI智能工作台失败");
}
