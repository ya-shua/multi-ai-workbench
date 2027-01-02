use zeroize::Zeroizing;

//! OS-backed credential storage. Secrets are scoped to a stable account ID.
//! This module is a backend foundation; callers must migrate all persistence and
//! request paths before claiming end-to-end secure credential handling.

const SERVICE: &str = "io.github.multi-ai-workbench.api-credential.v1";
const MAX_ACCOUNT_ID_BYTES: usize = 128;
const MAX_SECRET_BYTES: usize = 16 * 1024;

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

/// Store a credential and verify it can immediately be read back.
/// The secret is never returned to the frontend or included in errors.
#[tauri::command]
pub fn set_api_credential(account_id: String, secret: String) -> Result<(), String> {
    let secret = Zeroizing::new(secret);
    if secret.trim().is_empty() || secret.len() > MAX_SECRET_BYTES {
        return Err("API Key 为空或超过 16 KiB，未保存".into());
    }
    let item = entry(&account_id)?;
    item.set_password(secret.as_str())
        .map_err(|_| "系统密钥库写入失败；未确认凭据已保存".to_string())?;
    let verified = Zeroizing::new(item.get_password()
        .map_err(|_| "凭据已写入但回读校验失败，请勿关闭应用；请重新授权".to_string())?);
    if verified.as_str() != secret.as_str() {
        return Err("系统密钥库回读校验不一致，请重新授权".into());
    }
    Ok(())
}

/// Internal native-only accessor. This function is deliberately not a Tauri command:
/// secret material must never be returned to the WebView.
pub(crate) fn get_api_credential_for_request(account_id: &str) -> Result<Zeroizing<String>, String> {
    let item = entry(account_id)?;
    item.get_password().map(Zeroizing::new).map_err(|error| match error {
        keyring::Error::NoEntry => "该账号尚未在系统密钥库中配置 API Key".to_string(),
        _ => "读取系统凭据失败；请检查系统密钥库是否已解锁".to_string(),
    })
}

/// Delete only the credential bound to this exact stable account ID.
#[tauri::command]
pub fn delete_api_credential(account_id: String) -> Result<(), String> {
    let item = entry(&account_id)?;
    match item.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(_) => Err("系统密钥库删除凭据失败".into()),
    }
}

/// Report presence only. Never return secret material to the frontend.
#[tauri::command]
pub fn api_credential_status(account_id: String) -> Result<bool, String> {
    let item = entry(&account_id)?;
    match item.get_password() {
        Ok(_) => Ok(true),
        Err(keyring::Error::NoEntry) => Ok(false),
        Err(_) => Err("无法读取系统密钥库状态；请检查系统密钥库是否已解锁".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::validate_account_id;

    #[test]
    fn accepts_stable_account_identifiers() {
        assert!(validate_account_id("account_01-A").is_ok());
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn windows_credential_manager_round_trip() {
        use super::{api_credential_status, delete_api_credential, get_api_credential_for_request, set_api_credential};
        use std::time::{SystemTime, UNIX_EPOCH};

        let nonce = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let account_id = format!("ci-test-{nonce}");
        let secret = "ci-only-secret-not-a-real-provider-key";

        set_api_credential(account_id.clone(), secret.to_string()).unwrap();
        assert_eq!(api_credential_status(account_id.clone()).unwrap(), true);
        assert_eq!(get_api_credential_for_request(&account_id).unwrap(), secret);
        delete_api_credential(account_id.clone()).unwrap();
        assert_eq!(api_credential_status(account_id).unwrap(), false);
    }

    #[test]
    fn rejects_empty_long_or_path_like_identifiers() {
        assert!(validate_account_id("").is_err());
        assert!(validate_account_id("../other-account").is_err());
        assert!(validate_account_id("account/child").is_err());
        assert!(validate_account_id(&"a".repeat(129)).is_err());
    }
}
