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


fn validate_api_url(raw: &str) -> Result<reqwest::Url, String> {
    let parsed = reqwest::Url::parse(raw).map_err(|e| format!("API 地址不合法: {e}"))?;
    let local_http = parsed.scheme() == "http"
        && matches!(parsed.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if parsed.scheme() != "https" && !local_http {
        return Err("API 地址必须使用 HTTPS；仅允许 localhost/127.0.0.1/::1 上的 Ollama 使用 HTTP".into());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("API 地址不能在 URL 中嵌入用户名或密码".into());
    }
    Ok(parsed)
}

#[tauri::command]
async fn api_http_post(
    url: String,
    api_key: Option<String>,
    body: serde_json::Value,
    timeout_ms: Option<u64>,
) -> Result<serde_json::Value, String> {
    let parsed = validate_api_url(&url)?;
    let timeout = std::time::Duration::from_millis(timeout_ms.unwrap_or(120_000).clamp(1_000, 300_000));
    let client = reqwest::Client::builder()
        .timeout(timeout)
        // API Key 不得跟随 30x 跳转发送到另一地址。
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| format!("创建 HTTP 客户端失败: {e}"))?;
    let mut request = client.post(parsed).json(&body);
    if let Some(key) = api_key.filter(|k| !k.trim().is_empty()) {
        request = request.bearer_auth(key.trim());
    }
    let response = request.send().await.map_err(|e| {
        if e.is_timeout() { format!("请求超时（{}秒）: {url}", timeout.as_secs()) }
        else { format!("连接 API 失败: {url} ({e})") }
    })?;
    let status = response.status();
    let raw = response.text().await.map_err(|e| format!("读取 API 响应失败: {e}"))?;
    let value: serde_json::Value = serde_json::from_str(&raw)
        .map_err(|_| format!("API 返回的不是 JSON（HTTP {status}）: {}", raw.chars().take(240).collect::<String>()))?;
    if !status.is_success() {
        let detail = value.get("error").and_then(|e| e.get("message")).and_then(|v| v.as_str())
            .or_else(|| value.get("message").and_then(|v| v.as_str()))
            .unwrap_or("无详细错误信息");
        return Err(format!("API 返回 HTTP {status}: {detail}"));
    }
    Ok(value)
}

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![open_account_window, api_http_post])
        .run(tauri::generate_context!())
        .expect("启动多AI智能工作台失败");
}


#[cfg(test)]
mod tests {
    use super::validate_api_url;

    #[test]
    fn accepts_https_api_endpoints() {
        assert!(validate_api_url("https://api.example.com/v1/chat/completions").is_ok());
    }

    #[test]
    fn accepts_only_loopback_http_for_ollama() {
        assert!(validate_api_url("http://localhost:11434/api/chat").is_ok());
        assert!(validate_api_url("http://127.0.0.1:11434/api/chat").is_ok());
        assert!(validate_api_url("http://[::1]:11434/api/chat").is_ok());
        assert!(validate_api_url("http://192.168.1.5:11434/api/chat").is_err());
        assert!(validate_api_url("http://localhost.attacker.example/api/chat").is_err());
    }

    #[test]
    fn rejects_credentials_and_non_http_schemes() {
        assert!(validate_api_url("https://user:pass@example.com/v1").is_err());
        assert!(validate_api_url("ftp://example.com/file").is_err());
    }
}
