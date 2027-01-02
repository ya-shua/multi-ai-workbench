use zeroize::Zeroizing;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};

// L4 API credentials are stored only in the operating-system credential vault.
// Each secret is stored in the same protected vault record as the exact API origin it may access.

const SERVICE: &str = "io.github.multi-ai-workbench.api-credential.v1";
const MAX_ACCOUNT_ID_BYTES: usize = 128;
// Windows Credential Manager generic credential blobs are limited; leave room for origin metadata.
const MAX_SECRET_BYTES: usize = 2 * 1024;
// Keep origin metadata bounded so origin + secret fit Windows generic credential blobs.
const MAX_ORIGIN_BYTES: usize = 300;

fn validate_account_id(account_id: &str) -> Result<(), String> {
    let value = account_id.trim();
    if value.is_empty()
        || value.len() > MAX_ACCOUNT_ID_BYTES
        || !value.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err("账号 ID 不合法，凭据操作已拒绝".into());
    }
    Ok(())
}

fn entry(account_id: &str) -> Result<keyring::Entry, String> {
    validate_account_id(account_id)?;
    keyring::Entry::new(SERVICE, account_id.trim())
        .map_err(|_| "无法初始化系统凭据存储，请检查系统密钥库是否可用".to_string())
}

fn canonical_api_origin(raw: &str) -> Result<String, String> {
    let parsed = reqwest::Url::parse(raw).map_err(|_| "API 地址不合法，无法绑定凭据主机".to_string())?;
    let local_http = parsed.scheme() == "http"
        && matches!(parsed.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if parsed.scheme() != "https" && !local_http {
        return Err("凭据只允许绑定 HTTPS 主机；HTTP 仅允许本机 Ollama".into());
    }
    if !parsed.username().is_empty() || parsed.password().is_some()
        || parsed.query().is_some() || parsed.fragment().is_some()
    {
        return Err("API 地址不能包含嵌入式凭据、查询参数或片段".into());
    }
    let origin = parsed.origin().ascii_serialization();
    if origin.len() > MAX_ORIGIN_BYTES {
        return Err("API 主机地址过长，无法安全写入系统凭据库".into());
    }
    Ok(origin)
}

// One vault entry holds origin + newline + secret so binding metadata cannot drift
// across separate entries. The complete record is zeroized when it leaves scope.
fn decode_record(record: &str) -> Option<(&str, &str)> {
    record.split_once('\n')
}

#[tauri::command]
pub async fn set_api_credential(app: tauri::AppHandle, account_id: String, secret: String, api_url: String) -> Result<(), String> {
    validate_account_id(&account_id)?;
    let secret = Zeroizing::new(secret);
    if secret.trim().is_empty() || secret.len() > MAX_SECRET_BYTES || secret.contains('\r') || secret.contains('\n') {
        return Err("API Key 为空、包含换行或超过 2 KiB，未保存".into());
    }
    let origin = canonical_api_origin(&api_url)?;
    let dialog_app = app.clone();
    let prompt = format!(
        "即将把一个最高权限 API Key 保存到操作系统安全凭据库。\n\n账号：{}\n允许访问的 API 主机：{}\n\n请确认这是你主动配置的账号和可信服务商。Key 不会显示在此对话框中，也不会发送到其他主机。",
        account_id, origin
    );
    let approved = tauri::async_runtime::spawn_blocking(move || {
        dialog_app.dialog()
            .message(prompt)
            .title("确认保存最高权限 API Key")
            .buttons(MessageDialogButtons::OkCancelCustom("确认保存".into(), "取消".into()))
            .blocking_show()
    }).await.map_err(|_| "无法完成原生凭据授权确认".to_string())?;
    if !approved {
        return Err("用户取消了 API Key 保存；系统凭据库未修改".into());
    }
    store_api_credential(&account_id, secret.as_str(), &api_url)
}

fn store_api_credential(account_id: &str, raw_secret: &str, api_url: &str) -> Result<(), String> {
    validate_account_id(account_id)?;
    let secret = Zeroizing::new(raw_secret.to_string());
    if secret.trim().is_empty() || secret.len() > MAX_SECRET_BYTES || secret.contains('\r') || secret.contains('\n') {
        return Err("API Key 为空、包含换行或超过 2 KiB，未保存".into());
    }
    let origin = canonical_api_origin(api_url)?;
    let record = Zeroizing::new(format!("{origin}\n{}", secret.as_str()));
    let item = entry(account_id)?;
    item.set_password(record.as_str())
        .map_err(|_| "系统密钥库写入失败；未确认凭据已保存".to_string())?;
    let verified = Zeroizing::new(item.get_password()
        .map_err(|_| "凭据已写入但回读校验失败，请重新授权".to_string())?);
    let (verified_origin, verified_secret) = decode_record(verified.as_str())
        .ok_or_else(|| "系统密钥库记录格式不正确，请重新授权".to_string())?;
    if verified_origin != origin || verified_secret != secret.as_str() {
        return Err("系统密钥库回读校验不一致，请重新授权".into());
    }
    Ok(())
}

/// Internal native-only accessor. The secret never crosses IPC back to WebView.
pub(crate) fn get_api_credential_for_request(account_id: &str, api_url: &str) -> Result<Zeroizing<String>, String> {
    let expected_origin = canonical_api_origin(api_url)?;
    let item = entry(account_id)?;
    let record = Zeroizing::new(item.get_password().map_err(|error| match error {
        keyring::Error::NoEntry => "该账号尚未在系统密钥库中配置 API Key".to_string(),
        _ => "读取系统凭据失败；请检查系统密钥库是否已解锁".to_string(),
    })?);
    let (stored_origin, secret) = decode_record(record.as_str())
        .ok_or_else(|| "该账号的凭据缺少主机绑定信息，请重新输入 API Key".to_string())?;
    if stored_origin != expected_origin {
        return Err("API Key 已绑定到其他 API 主机；请重新授权后使用".into());
    }
    Ok(Zeroizing::new(secret.to_string()))
}

#[tauri::command]
pub fn delete_api_credential(account_id: String) -> Result<(), String> {
    let item = entry(&account_id)?;
    match item.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(_) => Err("系统密钥库删除凭据失败".into()),
    }
}

#[tauri::command]
pub fn api_credential_status(account_id: String, api_url: String) -> Result<bool, String> {
    let expected_origin = canonical_api_origin(&api_url)?;
    let item = entry(&account_id)?;
    match item.get_password() {
        Ok(value) => {
            let record = Zeroizing::new(value);
            Ok(decode_record(record.as_str())
                .map(|(origin, secret)| origin == expected_origin && !secret.is_empty())
                .unwrap_or(false))
        }
        Err(keyring::Error::NoEntry) => Ok(false),
        Err(_) => Err("无法读取系统密钥库状态；请检查系统密钥库是否已解锁".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::{canonical_api_origin, decode_record, validate_account_id};

    #[test]
    fn accepts_stable_account_identifiers() {
        assert!(validate_account_id("account_01-A").is_ok());
    }

    #[test]
    fn binds_credentials_to_exact_api_origin() {
        assert_eq!(canonical_api_origin("https://api.example.com/v1/chat/completions").unwrap(), "https://api.example.com");
        assert_eq!(canonical_api_origin("https://api.example.com/other").unwrap(), "https://api.example.com");
        assert_ne!(canonical_api_origin("https://api.example.com").unwrap(), canonical_api_origin("https://evil.example").unwrap());
        assert_eq!(canonical_api_origin("http://localhost:11434/api/chat").unwrap(), "http://localhost:11434");
        assert!(canonical_api_origin("http://192.168.1.5:11434").is_err());
        assert!(canonical_api_origin("https://api.example.com/?key=x").is_err());
        let long_host = format!("https://{}.example", "a".repeat(300));
        assert!(canonical_api_origin(&long_host).is_err());
    }

    #[test]
    fn rejects_unbound_or_malformed_credential_records() {
        assert!(decode_record("legacy-plaintext-key").is_none());
        assert_eq!(decode_record("https://api.example.com\nsecret"), Some(("https://api.example.com", "secret")));
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn windows_credential_manager_round_trip_and_origin_binding() {
        use super::{api_credential_status, delete_api_credential, get_api_credential_for_request, store_api_credential};
        use std::time::{SystemTime, UNIX_EPOCH};

        let nonce = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let account_id = format!("ci-test-{nonce}");
        let secret = "ci-only-secret-not-a-real-provider-key";
        let api_url = "https://api.example.test/v1";

        store_api_credential(&account_id, secret, api_url).unwrap();
        assert!(api_credential_status(account_id.clone(), api_url.to_string()).unwrap());
        assert!(!api_credential_status(account_id.clone(), "https://attacker.example/v1".to_string()).unwrap());
        assert_eq!(get_api_credential_for_request(&account_id, api_url).unwrap().as_str(), secret);
        assert!(get_api_credential_for_request(&account_id, "https://attacker.example/v1").is_err());
        delete_api_credential(account_id.clone()).unwrap();
        assert!(!api_credential_status(account_id, api_url.to_string()).unwrap());
    }

    #[test]
    fn rejects_empty_long_or_path_like_identifiers() {
        assert!(validate_account_id("").is_err());
        assert!(validate_account_id("../other-account").is_err());
        assert!(validate_account_id("account/child").is_err());
        assert!(validate_account_id(&"a".repeat(129)).is_err());
    }
}