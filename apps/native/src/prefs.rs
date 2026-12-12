//! The app's own settings, as main keeps them: the appearance (light, dark or the
//! system's) and the window material (the platform's translucent material, or
//! opaque). Kept in <data dir>/Underleaf/settings.json.

use std::sync::Mutex;

use gpui::{App, Window};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Theme {
    Light,
    Dark,
    #[default]
    System,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Material {
    Translucent,
    #[default]
    Opaque,
}

#[derive(Clone, Debug, Default, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct Prefs {
    #[serde(default)]
    pub theme: Theme,
    /// Stored as `window`: the older `material` key (translucent by default) is left behind,
    /// so every window starts opaque until the person picks the material again.
    #[serde(default, rename = "window")]
    pub material: Material,
    /// The agents the person switched off (Settings > AI agents). All are on until then.
    #[serde(default)]
    pub agents_off: Vec<String>,
    /// Models hidden from the picker, as `agent/model`.
    #[serde(default)]
    pub models_off: Vec<String>,
    /// The assistant picked last, and each assistant's picked model and thinking level.
    #[serde(default)]
    pub agent: Option<String>,
    #[serde(default)]
    pub models: std::collections::BTreeMap<String, String>,
    #[serde(default)]
    pub efforts: std::collections::BTreeMap<String, String>,
}

static PREFS: Mutex<Option<Prefs>> = Mutex::new(None);

fn file() -> std::path::PathBuf {
    crate::home::user_data_dir().join("settings.json")
}

pub fn get() -> Prefs {
    let mut prefs = PREFS.lock().unwrap_or_else(|e| e.into_inner());
    prefs.get_or_insert_with(|| std::fs::read(file()).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()).clone()
}

/// Changes the settings, saves them and redraws every window in the new look.
pub fn set(cx: &mut App, change: impl FnOnce(&mut Prefs)) {
    let mut next = get();
    change(&mut next);
    *PREFS.lock().unwrap_or_else(|e| e.into_inner()) = Some(next.clone());
    let _ = std::fs::create_dir_all(crate::home::user_data_dir());
    let _ = std::fs::write(file(), serde_json::to_vec_pretty(&next).unwrap_or_default());
    for handle in cx.windows() {
        let _ = handle.update(cx, |_, window, cx| {
            apply_theme(window, cx);
            window.refresh();
        });
    }
}

/// Whether this platform has a window material to show (macOS's sidebar material, Windows 11's Mica).
pub fn has_material() -> bool {
    cfg!(any(target_os = "macos", target_os = "windows"))
}

/// Whether the editor's window shows the material around the page.
pub fn translucent() -> bool {
    has_material() && get().material == Material::Translucent
}

/// Light or dark: the chosen appearance, or the system's (`UNDERLEAF_THEME=light|dark` overrides both).
pub fn apply_theme(window: &mut Window, cx: &mut App) {
    let dark = match std::env::var("UNDERLEAF_THEME").as_deref() {
        Ok("dark") => true,
        Ok("light") => false,
        _ => match get().theme {
            Theme::Dark => true,
            Theme::Light => false,
            Theme::System => matches!(window.appearance(), gpui::WindowAppearance::Dark | gpui::WindowAppearance::VibrantDark),
        },
    };
    crate::theme::set_dark(dark);
    let mode = if dark { gpui_component::ThemeMode::Dark } else { gpui_component::ThemeMode::Light };
    gpui_component::Theme::change(mode, None, cx);
}

/// Whether the person left this agent on.
pub fn agent_on(id: &str) -> bool {
    !get().agents_off.iter().any(|a| a == id)
}

/// Whether this model shows in the picker.
pub fn model_on(agent: &str, model: &str) -> bool {
    let key = format!("{agent}/{model}");
    !get().models_off.contains(&key)
}
