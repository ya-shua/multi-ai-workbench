// 桌面端原生能力：每账号独立登录态的平台网页窗口（多账号多开互不干扰）。
mod credential_store;
use tauri::{Manager, State, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use std::{collections::HashMap, sync::{Arc, Mutex}, time::{Duration, Instant}};

#[derive(Default)]
struct NativeRequestApprovals {
    grants: Arc<Mutex<HashMap<(String, String), Instant>>>,
}

async fn ensure_native_request_approval(
    app: tauri::AppHandle,
    approvals: State<'_, NativeRequestApprovals>,
    account_id: String,
    origin: String,
) -> Result<(), String> {
    let grants = approvals.grants.clone();
    let prompt = format!(
        "应用即将使用该账号的最高权限 API Key 向模型服务发送请求。\\n\\n账号：{}\\n目标 API 主机：{}\\n\\n确认后，此账号对该主机的请求将在本次应用运行期间获得 5 分钟授权。请只在你信任该服务商和当前请求时确认。",
        account_id, origin
    );
    let approved = tauri::async_runtime::spawn_blocking(move || -> Result<bool, String> {
        // Serialize prompts. Concurrent requests wait for the first decision and reuse
        // the same short-lived grant instead of spawning a stack of native dialogs.
        let mut grants = grants.lock().map_err(|_| "原生请求授权状态不可用".to_string())?;
        let now = Instant::now();
        let key = (account_id, origin);
        if grants.get(&key).is_some_and(|expires| *expires > now) {
            return Ok(true);
        }
        grants.retain(|_, expires| *expires > now);
        let confirmed = app.dialog()
            .message(prompt)
            .title("确认使用最高权限 API Key")
            .buttons(MessageDialogButtons::OkCancelCustom("授权 5 分钟".into(), "拒绝".into()))
            .blocking_show();
        if confirmed {
            grants.insert(key, Instant::now() + Duration::from_secs(300));
        }
        Ok(confirmed)
    }).await.map_err(|_| "无法完成原生模型请求授权".to_string())??;
    if !approved {
        return Err("用户拒绝了本次 API Key 请求授权".into());
    }
    Ok(())
}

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


fn canonical_git_root(raw: &str) -> Result<std::path::PathBuf, String> {
    let requested = std::path::Path::new(raw);
    if !requested.is_absolute() {
        return Err("工作区路径必须是绝对路径".into());
    }
    let requested = requested.canonicalize().map_err(|e| format!("无法访问工作区目录: {e}"))?;
    if !requested.is_dir() {
        return Err("选择的工作区不是目录".into());
    }
    let output = std::process::Command::new("git")
        .args(["rev-parse", "--show-toplevel"])
        .current_dir(&requested)
        .output()
        .map_err(|e| format!("无法启动 Git，请确认已安装 Git: {e}"))?;
    if !output.status.success() {
        return Err("所选目录不是 Git 仓库".into());
    }
    let root_text = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let root = std::path::PathBuf::from(root_text).canonicalize()
        .map_err(|e| format!("无法解析 Git 仓库根目录: {e}"))?;
    Ok(root)
}

#[tauri::command]
fn inspect_git_workspace(workspace_path: String) -> Result<serde_json::Value, String> {
    let root = canonical_git_root(&workspace_path)?;
    let run = |args: &[&str]| -> Result<String, String> {
        let output = std::process::Command::new("git").args(args).current_dir(&root)
            .output().map_err(|e| format!("执行 Git 命令失败: {e}"))?;
        if !output.status.success() {
            return Err(format!("Git {} 失败: {}", args.join(" "), String::from_utf8_lossy(&output.stderr).trim()));
        }
        Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
    };
    let branch = run(&["rev-parse", "--abbrev-ref", "HEAD"])?;
    let commit_sha = run(&["rev-parse", "HEAD"])?;
    let status = run(&["status", "--short", "--branch"])?;
    let tracked = run(&["diff", "--name-only", "HEAD", "--"])?;
    let untracked = run(&["ls-files", "--others", "--exclude-standard"])?;
    let changed_files = tracked.lines().chain(untracked.lines())
        .map(str::trim).filter(|s| !s.is_empty())
        .map(str::to_string).collect::<std::collections::BTreeSet<_>>()
        .into_iter().collect::<Vec<_>>();
    Ok(serde_json::json!({
        "root": root.to_string_lossy(),
        "branch": branch,
        "commitSha": commit_sha,
        "status": status,
        "changedFiles": changed_files,
        "verification": "已由本机 Git 命令读取"
    }))
}

fn validate_workspace_relative_path(raw: &str) -> Result<std::path::PathBuf, String> {
    let relative = std::path::Path::new(raw);
    if relative.as_os_str().is_empty() || relative.is_absolute() ||
        relative.components().any(|c| matches!(c, std::path::Component::ParentDir | std::path::Component::RootDir | std::path::Component::Prefix(_))) {
        return Err("文件路径必须是工作区内的相对路径，不能包含 ..".into());
    }
    Ok(relative.to_path_buf())
}

#[tauri::command]
fn read_workspace_text_file(workspace_path: String, relative_path: String) -> Result<serde_json::Value, String> {
    let root = canonical_git_root(&workspace_path)?;
    let relative = validate_workspace_relative_path(&relative_path)?;
    let candidate = root.join(&relative);
    let path = candidate.canonicalize().map_err(|e| format!("无法读取文件: {e}"))?;
    if !path.starts_with(&root) || !path.is_file() {
        return Err("文件不在所选 Git 工作区内，或不是普通文件".into());
    }
    let metadata = std::fs::metadata(&path).map_err(|e| e.to_string())?;
    if metadata.len() > 1_048_576 {
        return Err("单个文本文件最大支持 1 MiB".into());
    }
    let bytes = std::fs::read(&path).map_err(|e| format!("读取文件失败: {e}"))?;
    let content = String::from_utf8(bytes).map_err(|_| "该文件不是 UTF-8 文本，未读取".to_string())?;
    Ok(serde_json::json!({
        "path": relative.to_string_lossy(),
        "size": metadata.len(),
        "content": content,
        "verification": "已由本机文件系统读取"
    }))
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
    if parsed.query().is_some() || parsed.fragment().is_some() {
        return Err("API 地址不能包含查询参数或片段，避免凭据进入普通配置".into());
    }
    Ok(parsed)
}

#[tauri::command]
async fn api_http_post_for_account(
    app: tauri::AppHandle,
    approvals: State<'_, NativeRequestApprovals>,
    url: String,
    account_id: Option<String>,
    body: serde_json::Value,
    timeout_ms: Option<u64>,
) -> Result<serde_json::Value, String> {
    let parsed = validate_api_url(&url)?;
    // Secret is resolved only inside the native process and never crosses IPC back to WebView.
    let api_key = match account_id {
        Some(id) => {
            let origin = parsed.origin().ascii_serialization();
            ensure_native_request_approval(app, approvals, id.clone(), origin).await?;
            Some(credential_store::get_api_credential_for_request(&id, &url)?)
        }
        None => None,
    };
    let timeout = std::time::Duration::from_millis(timeout_ms.unwrap_or(120_000).clamp(1_000, 300_000));
    let client = reqwest::Client::builder()
        .timeout(timeout)
        // Never forward credentials through redirects.
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "创建安全 HTTP 客户端失败".to_string())?;
    let mut request = client.post(parsed).json(&body);
    if let Some(key) = api_key.as_ref() {
        // Build a sensitive header value and zeroize the temporary plaintext buffer on drop.
        let mut authorization = zeroize::Zeroizing::new(String::with_capacity(key.len() + 7));
        authorization.push_str("Bearer ");
        authorization.push_str(key.as_str());
        let mut header = reqwest::header::HeaderValue::from_str(authorization.as_str())
            .map_err(|_| "无法构造安全认证头".to_string())?;
        header.set_sensitive(true);
        request = request.header(reqwest::header::AUTHORIZATION, header);
    }
    let response = request.send().await.map_err(|e| {
        if e.is_timeout() { format!("请求超时（{}秒）", timeout.as_secs()) }
        else { "连接 API 失败；请检查地址、网络和服务商状态".to_string() }
    })?;
    let status = response.status();
    let raw = response.text().await.map_err(|_| "读取 API 响应失败".to_string())?;
    let value: serde_json::Value = serde_json::from_str(&raw)
        .map_err(|_| format!("API 返回的不是有效 JSON（HTTP {status}）；响应内容已隐藏以防敏感信息泄露"))?;
    if !status.is_success() {
        // Do not surface provider error text: some gateways echo request headers or credentials.
        return Err(format!("API 返回 HTTP {status}；服务端错误详情已隐藏以保护凭据"));
    }
    Ok(value)
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            app.manage(NativeRequestApprovals::default());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![open_account_window, api_http_post_for_account, inspect_git_workspace, read_workspace_text_file, credential_store::set_api_credential, credential_store::delete_api_credential, credential_store::api_credential_status])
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
        assert!(validate_api_url("https://api.example.com/v1?key=secret").is_err());
        assert!(validate_api_url("https://api.example.com/v1#token").is_err());
        assert!(validate_api_url("ftp://example.com/file").is_err());
    }

    #[test]
    fn workspace_file_paths_must_be_relative_and_stay_inside_root() {
        assert!(super::validate_workspace_relative_path("src/main.rs").is_ok());
        assert!(super::validate_workspace_relative_path("").is_err());
        assert!(super::validate_workspace_relative_path("../outside.txt").is_err());
        assert!(super::validate_workspace_relative_path("/etc/passwd").is_err());
    }

    #[test]
    fn reads_real_git_metadata_and_workspace_text_files() {
        use std::process::Command;
        use std::time::{SystemTime, UNIX_EPOCH};
        let nonce = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let root = std::env::temp_dir().join(format!("workbench-git-test-{nonce}"));
        std::fs::create_dir_all(&root).unwrap();
        let git = |args: &[&str]| {
            let output = Command::new("git").args(args).current_dir(&root).output().unwrap();
            assert!(output.status.success(), "git {:?}: {}", args, String::from_utf8_lossy(&output.stderr));
        };
        git(&["init"]);
        git(&["config", "user.email", "workbench-test@example.invalid"]);
        git(&["config", "user.name", "Workbench Test"]);
        std::fs::write(root.join("README.md"), "initial\n").unwrap();
        git(&["add", "README.md"]);
        git(&["commit", "-m", "initial"]);
        std::fs::write(root.join("README.md"), "updated\n").unwrap();
        std::fs::write(root.join("deliverable.txt"), "verified text\n").unwrap();

        let root_text = root.to_string_lossy().to_string();
        let status = super::inspect_git_workspace(root_text.clone()).unwrap();
        assert_eq!(status["commitSha"].as_str().unwrap().len(), 40);
        assert_ne!(status["branch"].as_str().unwrap(), "HEAD");
        let changed = status["changedFiles"].as_array().unwrap();
        assert!(changed.iter().any(|v| v == "README.md"));
        assert!(changed.iter().any(|v| v == "deliverable.txt"));

        let file = super::read_workspace_text_file(root_text.clone(), "deliverable.txt".into()).unwrap();
        assert_eq!(file["content"], "verified text\n");
        assert!(super::read_workspace_text_file(root_text, "../outside.txt".into()).is_err());
        std::fs::remove_dir_all(root).unwrap();
    }
}
