use tauri::Manager;
use windows::{
    core::{w, Result, HSTRING, PCWSTR},
    Data::Xml::Dom::XmlDocument,
    Foundation::TypedEventHandler,
    UI::Notifications::{NotificationSetting, ToastNotification, ToastNotificationManager},
    Win32::System::Registry::*,
};

// Unpackaged Windows apps need a named AUMID, including the debug executable
// which has no installer shortcut. Never write Windows notification preferences.
fn register_identity(id: &str, name: &str) -> Result<()> {
    let path = HSTRING::from(format!(r"Software\Classes\AppUserModelId\{id}"));
    let value: Vec<u8> = name.encode_utf16().chain([0]).flat_map(u16::to_le_bytes).collect();
    let mut key = HKEY::default();
    // SAFETY: the UTF-16 buffers outlive both calls and the handle is closed even on write failure.
    unsafe {
        RegCreateKeyExW(HKEY_CURRENT_USER, &path, None, PCWSTR::null(), REG_OPTION_NON_VOLATILE,
            KEY_SET_VALUE, None, &mut key, None).ok()?;
        let result = RegSetValueExW(key, w!("DisplayName"), None, REG_SZ, Some(&value));
        let _ = RegCloseKey(key);
        result.ok()
    }
}

fn toast_xml(title: &str, body: &str) -> String {
    let text = |s: &str| s.chars().filter(|c| !c.is_control() && !matches!(c, '\u{fffe}' | '\u{ffff}'))
        .take(240).collect::<String>().replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;");
    format!(r#"<toast><visual><binding template="ToastGeneric"><text>{}</text><text>{}</text></binding></visual></toast>"#, text(title), text(body))
}

fn valid_token(token: &str) -> bool {
    token.len() == 32 && token.bytes().all(|b| b.is_ascii_hexdigit())
}

fn diagnostic(stage: &'static str) -> impl FnOnce(windows::core::Error) -> String {
    move |error| format!("{stage}:0x{:08X}", error.code().0 as u32)
}

fn can_attempt(setting: Result<NotificationSetting>) -> std::result::Result<bool, String> {
    match setting {
        Ok(value) => Ok(value == NotificationSetting::Enabled),
        // A newly registered unpackaged sender may have no per-app setting yet.
        // Only ERROR_NOT_FOUND is indeterminate. Show still enforces Windows policy.
        Err(error) if error.code().0 as u32 == 0x80070490 => Ok(true),
        Err(error) => Err(diagnostic("settings")(error)),
    }
}

#[tauri::command]
pub fn desktop_notification(window: tauri::WebviewWindow, kind: String, body: String, token: String) -> std::result::Result<bool, String> {
    let id = &window.config().identifier;
    let (port, name) = match id.as_str() {
        "dev.unidea.devpilot.dev" => (14244, "DevPilot Dev"),
        "dev.unidea.devpilot" => (14243, "DevPilot"),
        _ => return Err("identity".into()),
    };
    if window.label() != "main" || window.url().map_err(|_| "origin")?.origin().ascii_serialization() != format!("http://127.0.0.1:{port}") {
        return Err("origin".into());
    }
    let title = match kind.as_str() {
        "check" => "",
        "approval" => "Approval needed",
        "question" => "Question from Codex",
        "failure" => "Codex run failed",
        "review" => "Ready for review",
        _ => return Err("kind".into()),
    };
    if !valid_token(&token) || body.len() > 4096 { return Err("input".into()); }
    register_identity(id, name).map_err(diagnostic("registration"))?;
    let notifier = ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(id.as_str())).map_err(diagnostic("notifier"))?;
    if !can_attempt(notifier.Setting())? { return Ok(false); }
    if kind == "check" { return Ok(true); }
    let xml = XmlDocument::new().map_err(diagnostic("document"))?;
    xml.LoadXml(&HSTRING::from(toast_xml(title, &body))).map_err(diagnostic("content"))?;
    let toast = ToastNotification::CreateToastNotification(&xml).map_err(diagnostic("toast"))?;
    // Request a banner even when the main window is focused. Windows policy still applies.
    toast.SetSuppressPopup(false).map_err(diagnostic("banner"))?;
    toast.Activated(&TypedEventHandler::new(move |_, _| {
        let window = window.clone();
        let token = token.clone();
        let _ = window.clone().run_on_main_thread(move || {
            let _ = window.unminimize();
            let _ = window.set_focus();
            // Only a validated random token crosses back. Story identifiers stay in Angular.
            let _ = window.eval(format!("window.dispatchEvent(new CustomEvent('devpilot-toast',{{detail:'{token}'}}))"));
        });
        Ok(())
    })).map_err(diagnostic("activation"))?;
    notifier.Show(&toast).map_err(diagnostic("delivery"))?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn missing_sender_setting_allows_first_attempt_but_denials_still_block() {
        use windows::core::{Error, HRESULT};
        let failure = |code: u32| Err(Error::from_hresult(HRESULT(code as i32)));
        assert_eq!(can_attempt(failure(0x80070490)), Ok(true));
        assert_eq!(can_attempt(failure(0x80070005)), Err("settings:0x80070005".into()));
        assert_eq!(can_attempt(Ok(NotificationSetting::Enabled)), Ok(true));
        for denied in [NotificationSetting::DisabledForApplication, NotificationSetting::DisabledForUser,
            NotificationSetting::DisabledByGroupPolicy, NotificationSetting::DisabledByManifest] {
            assert_eq!(can_attempt(Ok(denied)), Ok(false));
        }
    }

    #[test]
    fn notification_text_cannot_inject_actions() {
        let xml = toast_xml("Review", "a & b\0</text><actions/>");
        assert!(xml.contains("a &amp; b&lt;/text&gt;&lt;actions/&gt;"));
        assert!(!xml.contains("<actions"));
    }
    #[test]
    fn activation_accepts_only_hex_tokens() {
        assert!(valid_token(&"a".repeat(32)));
        assert!(!valid_token(&"'".repeat(32)));
        assert!(!valid_token("abc"));
    }
}
