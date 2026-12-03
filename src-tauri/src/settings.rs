use std::io;

use serde_json::{Map, Value};
use tauri::{App, AppHandle, Emitter, Manager, State, Url};

use crate::{logging, storage::Storage};

const SETTINGS_FILE: &str = "settings.json";
const SETTINGS_CHANGED: &str = "oi-table:settings-changed";
const THEME_KEY: &str = "theme";
const LOG_MAX_SIZE_KEY: &str = "logMaxSizeMib";
const EDITOR_DEFAULT_LANGUAGE_KEY: &str = "editorDefaultLanguage";
const PROBLEM_DOUBLE_COLUMN_KEY: &str = "problemDoubleColumn";
const LIBRARY_SERVER_URL_KEY: &str = "libraryServerUrl";
const SYSTEM_LANGUAGE: &str = "system";
const UI_LOCALES: &str = include_str!(concat!(env!("OUT_DIR"), "/ui-locales.txt"));
const FONT_PRESETS: &[&str] = &["system", "yahei", "serif", "monospace", "fira-code"];
pub const DEFAULT_LOG_MAX_SIZE_MIB: u32 = 5;

type Settings = Map<String, Value>;

enum Rule {
    UiLanguage,
    Keybindings,
    LibraryServerUrl,
    Choice {
        default: &'static str,
        alternatives: &'static [&'static [&'static str]],
    },
    Integer {
        default: u32,
        min: u64,
        max: u64,
    },
    Boolean {
        default: bool,
    },
}

const RULES: &[(&str, Rule)] = &[
    (
        THEME_KEY,
        Rule::Choice {
            default: "system",
            alternatives: &[&["light", "dark", "mint", "lavender"]],
        },
    ),
    ("uiLanguage", Rule::UiLanguage),
    ("keybindings", Rule::Keybindings),
    (
        "uiFont",
        Rule::Choice {
            default: "system",
            alternatives: &[FONT_PRESETS],
        },
    ),
    (
        "uiFontSize",
        Rule::Integer {
            default: 16,
            min: 12,
            max: 20,
        },
    ),
    (
        "editorFont",
        Rule::Choice {
            default: "fira-code",
            alternatives: &[FONT_PRESETS, &["interface"]],
        },
    ),
    (
        "editorFontSize",
        Rule::Integer {
            default: 13,
            min: 8,
            max: 40,
        },
    ),
    (
        "editorFontSizeMode",
        Rule::Choice {
            default: "custom",
            alternatives: &[&["interface"]],
        },
    ),
    (
        EDITOR_DEFAULT_LANGUAGE_KEY,
        Rule::Choice {
            default: "cpp",
            alternatives: &[&["python"]],
        },
    ),
    (PROBLEM_DOUBLE_COLUMN_KEY, Rule::Boolean { default: true }),
    (LIBRARY_SERVER_URL_KEY, Rule::LibraryServerUrl),
    (
        LOG_MAX_SIZE_KEY,
        Rule::Integer {
            default: DEFAULT_LOG_MAX_SIZE_MIB,
            min: 1,
            max: 100,
        },
    ),
];

fn normalize_library_server_url(value: &Value) -> Option<String> {
    let address = value.as_str()?.trim();
    if address.is_empty() {
        return Some(String::new());
    }
    let (scheme, remainder) = address.split_once("://")?;
    let authority = remainder.split('/').next()?;
    if !(scheme.eq_ignore_ascii_case("http") || scheme.eq_ignore_ascii_case("https"))
        || authority.is_empty()
        || authority.contains('@')
        || address.contains(['\\', '?', '#'])
        || address
            .chars()
            .any(|character| character.is_whitespace() || character.is_control())
    {
        return None;
    }
    let parsed = Url::parse(address).ok()?;
    parsed.host_str()?;
    Some(parsed.as_str().trim_end_matches('/').to_owned())
}

fn normalize(mut settings: Settings) -> Settings {
    for (key, rule) in RULES {
        let current = settings.get(*key);
        let fallback = match rule {
            Rule::UiLanguage => current
                .and_then(Value::as_str)
                .filter(|value| {
                    *value == SYSTEM_LANGUAGE || UI_LOCALES.lines().any(|locale| locale == *value)
                })
                .is_none()
                .then(|| Value::from(SYSTEM_LANGUAGE)),
            Rule::Keybindings => Some(Value::Object(
                current
                    .and_then(Value::as_object)
                    .into_iter()
                    .flatten()
                    .filter(|(_, value)| {
                        value.is_null()
                            || value.as_str().is_some_and(crate::shortcuts::valid_binding)
                    })
                    .map(|(id, binding)| (id.clone(), binding.clone()))
                    .collect(),
            )),
            Rule::LibraryServerUrl => Some(Value::from(
                current
                    .and_then(normalize_library_server_url)
                    .unwrap_or_default(),
            )),
            Rule::Choice {
                default,
                alternatives,
            } => {
                let valid = current.and_then(Value::as_str).is_some_and(|value| {
                    value == *default || alternatives.iter().any(|options| options.contains(&value))
                });
                (!valid).then(|| Value::from(*default))
            }
            Rule::Integer { default, min, max } => {
                let valid = current
                    .and_then(Value::as_u64)
                    .is_some_and(|value| (*min..=*max).contains(&value));
                (!valid).then(|| Value::from(*default))
            }
            Rule::Boolean { default } => current
                .and_then(Value::as_bool)
                .is_none()
                .then(|| Value::from(*default)),
        };
        if let Some(fallback) = fallback {
            settings.insert((*key).to_owned(), fallback);
        }
    }
    settings
}

fn log_max_size(settings: &Settings) -> u32 {
    settings
        .get(LOG_MAX_SIZE_KEY)
        .and_then(Value::as_u64)
        .and_then(|value| u32::try_from(value).ok())
        .unwrap_or(DEFAULT_LOG_MAX_SIZE_MIB)
}

pub(crate) fn library_server_url(storage: &Storage) -> io::Result<Option<Url>> {
    let saved = storage.read::<Settings>(SETTINGS_FILE)?.unwrap_or_default();
    Ok(saved
        .get(LIBRARY_SERVER_URL_KEY)
        .and_then(normalize_library_server_url)
        .and_then(|value| Url::parse(&value).ok()))
}

pub fn startup_log_limit(app: &App) -> io::Result<u32> {
    let storage = app.state::<Storage>();
    Ok(log_max_size(&read_settings(&storage, None, || {})?))
}

fn read_settings(
    storage: &Storage,
    legacy_theme: Option<String>,
    notify: impl FnOnce(),
) -> io::Result<Settings> {
    let Some(theme) = legacy_theme else {
        return Ok(normalize(storage.read(SETTINGS_FILE)?.unwrap_or_default()));
    };

    storage.with_write_lock(|| {
        if let Some(saved) = storage.read(SETTINGS_FILE)? {
            return Ok(normalize(saved));
        }

        let settings = normalize(Settings::from_iter([(
            THEME_KEY.to_owned(),
            Value::from(theme),
        )]));
        storage.write(SETTINGS_FILE, &settings)?;
        notify();
        Ok(settings)
    })
}

fn save_settings(
    storage: &Storage,
    changes: Settings,
    notify: impl FnOnce(Option<u32>),
) -> io::Result<()> {
    if let Some(value) = changes.get(LIBRARY_SERVER_URL_KEY) {
        if normalize_library_server_url(value).is_none() {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "Invalid library server URL",
            ));
        }
    }
    let log_limit_changed = changes.contains_key(LOG_MAX_SIZE_KEY);
    storage.with_write_lock(|| {
        let mut settings = storage.read::<Settings>(SETTINGS_FILE)?.unwrap_or_default();
        settings.extend(changes);
        let settings = normalize(settings);
        storage.write(SETTINGS_FILE, &settings)?;
        notify(log_limit_changed.then(|| log_max_size(&settings)));
        Ok(())
    })
}

fn notify_settings_changed(app: &AppHandle) {
    if let Err(error) = app.emit(SETTINGS_CHANGED, ()) {
        log::warn!("Could not notify settings listeners: {error}");
    }
}

#[tauri::command]
pub fn get_system_languages() -> Vec<String> {
    sys_locale::get_locales().collect()
}

#[tauri::command]
pub async fn get_settings(
    app: AppHandle,
    storage: State<'_, Storage>,
    legacy_theme: Option<String>,
) -> Result<Settings, String> {
    read_settings(&storage, legacy_theme, || notify_settings_changed(&app)).map_err(|error| {
        log::warn!("Could not read settings ({:?})", error.kind());
        error.to_string()
    })
}

#[tauri::command]
pub async fn update_settings(
    app: AppHandle,
    storage: State<'_, Storage>,
    changes: Settings,
) -> Result<(), String> {
    save_settings(&storage, changes, |log_limit| {
        if let Some(size) = log_limit {
            if let Err(error) = logging::set_max_size_mib(size) {
                log::warn!("Could not apply the log size limit ({:?})", error.kind());
            }
        }
        notify_settings_changed(&app);
        log::info!("Settings saved");
    })
    .map_err(|error| {
        log::warn!("Could not save settings ({:?})", error.kind());
        error.to_string()
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn library_server_address_can_be_saved_and_cleared() -> io::Result<()> {
        let directory = tempfile::tempdir()?;
        let storage = Storage::new(directory.path().to_owned());
        assert_eq!(
            read_settings(&storage, None, || {})?[LIBRARY_SERVER_URL_KEY],
            ""
        );
        let changes = |value| Settings::from_iter([(LIBRARY_SERVER_URL_KEY.to_owned(), value)]);
        save_settings(
            &storage,
            changes(json!(" https://example.com/catalog/ ")),
            |_| {},
        )?;
        for invalid in [
            "file:///tmp",
            "localhost:8080",
            "https:///example.com",
            "http://admin@example.com",
            "https://example.com/?x=1",
        ] {
            let error =
                save_settings(&storage, changes(json!(invalid)), |_| unreachable!()).unwrap_err();
            assert_eq!(error.kind(), io::ErrorKind::InvalidInput);
        }
        let reopened = Storage::new(directory.path().to_owned());
        assert_eq!(
            read_settings(&reopened, None, || {})?[LIBRARY_SERVER_URL_KEY],
            "https://example.com/catalog"
        );
        save_settings(&reopened, changes(json!("")), |_| {})?;
        assert_eq!(
            read_settings(&reopened, None, || {})?[LIBRARY_SERVER_URL_KEY],
            ""
        );
        Ok(())
    }

    #[test]
    fn defaults_migration_and_partial_updates_share_one_settings_file() -> io::Result<()> {
        let directory = tempfile::tempdir()?;
        let storage = Storage::new(directory.path().to_owned());
        assert_eq!(
            read_settings(&storage, None, || unreachable!())?[THEME_KEY],
            "system"
        );
        assert_eq!(
            read_settings(&storage, Some("dark".into()), || {})?[THEME_KEY],
            "dark"
        );

        save_settings(
            &storage,
            serde_json::from_value(json!({
                "uiLanguage": "zh-CN",
                "uiFont": "monospace",
                "editorFont": "monospace",
                "editorDefaultLanguage": "python",
                "problemDoubleColumn": false,
                "editorPrefs": { "wordWrap": true, "extra": null },
            }))?,
            |log_limit| assert_eq!(log_limit, None),
        )?;
        save_settings(
            &storage,
            serde_json::from_value(json!({ "theme": "mint", "uiFontSize": 18 }))?,
            |log_limit| assert_eq!(log_limit, None),
        )?;

        let reopened = Storage::new(directory.path().to_owned());
        let settings = read_settings(&reopened, Some("dark".into()), || unreachable!())?;
        assert_eq!(settings[THEME_KEY], "mint");
        assert_eq!(settings["uiLanguage"], "zh-CN");
        assert_eq!(settings["uiFont"], "monospace");
        assert_eq!(settings["editorFont"], "monospace");
        assert_eq!(settings["uiFontSize"], 18);
        assert_eq!(settings[EDITOR_DEFAULT_LANGUAGE_KEY], "python");
        assert_eq!(settings[PROBLEM_DOUBLE_COLUMN_KEY], false);
        assert_eq!(
            settings["editorPrefs"],
            json!({ "wordWrap": true, "extra": null })
        );
        Ok(())
    }

    #[test]
    fn invalid_and_missing_values_use_the_rules_defaults() -> io::Result<()> {
        let directory = tempfile::tempdir()?;
        let storage = Storage::new(directory.path().to_owned());
        storage.write(
            SETTINGS_FILE,
            &json!({
                "theme": "dark",
                "uiLanguage": false,
                "uiFont": "interface",
                "uiFontSize": 17.5,
                "logMaxSizeMib": -1,
            }),
        )?;
        let loaded = read_settings(&storage, None, || unreachable!())?;
        assert_eq!(loaded[THEME_KEY], "dark");
        assert_eq!(loaded["uiLanguage"], "system");
        assert_eq!(loaded["uiFont"], "system");
        assert_eq!(loaded["uiFontSize"], 16);
        assert_eq!(loaded["editorFont"], "fira-code");
        assert_eq!(loaded["editorFontSize"], 13);
        assert_eq!(loaded["editorFontSizeMode"], "custom");
        assert_eq!(loaded[EDITOR_DEFAULT_LANGUAGE_KEY], "cpp");
        assert_eq!(loaded[PROBLEM_DOUBLE_COLUMN_KEY], true);
        assert_eq!(log_max_size(&loaded), DEFAULT_LOG_MAX_SIZE_MIB);

        save_settings(
            &storage,
            serde_json::from_value(json!({
                "uiLanguage": "en",
                "theme": "lavender",
                "uiFont": "fira-code",
                "uiFontSize": 20,
                "editorFont": "interface",
                "editorFontSize": 40,
                "editorFontSizeMode": "interface",
                "editorDefaultLanguage": "python",
                "logMaxSizeMib": 12,
            }))?,
            |log_limit| assert_eq!(log_limit, Some(12)),
        )?;
        let followed = read_settings(&storage, None, || unreachable!())?;
        assert_eq!(followed[THEME_KEY], "lavender");
        assert_eq!(followed["uiFont"], "fira-code");
        assert_eq!(followed["editorFont"], "interface");
        assert_eq!(followed["editorFontSize"], 40);
        assert_eq!(followed["editorFontSizeMode"], "interface");
        assert_eq!(followed[EDITOR_DEFAULT_LANGUAGE_KEY], "python");

        save_settings(
            &storage,
            serde_json::from_value(json!({
                "uiFontSize": 21,
                "editorFont": "invalid-preset",
                "editorFontSize": 41,
                "editorFontSizeMode": false,
                "editorDefaultLanguage": "javascript",
                "problemDoubleColumn": "true",
                "logMaxSizeMib": "12",
            }))?,
            |log_limit| assert_eq!(log_limit, Some(DEFAULT_LOG_MAX_SIZE_MIB)),
        )?;

        let saved = storage.read::<Settings>(SETTINGS_FILE)?.unwrap();
        assert_eq!(saved[THEME_KEY], "lavender");
        assert_eq!(saved["uiLanguage"], "en");
        assert_eq!(saved["uiFont"], "fira-code");
        assert_eq!(saved["uiFontSize"], 16);
        assert_eq!(saved["editorFont"], "fira-code");
        assert_eq!(saved["editorFontSize"], 13);
        assert_eq!(saved["editorFontSizeMode"], "custom");
        assert_eq!(saved[EDITOR_DEFAULT_LANGUAGE_KEY], "cpp");
        assert_eq!(saved[PROBLEM_DOUBLE_COLUMN_KEY], true);
        assert_eq!(saved[LOG_MAX_SIZE_KEY], DEFAULT_LOG_MAX_SIZE_MIB);
        Ok(())
    }

    #[test]
    fn keybindings_preserve_overrides_and_disabled_commands_until_reset() -> io::Result<()> {
        let directory = tempfile::tempdir()?;
        let storage = Storage::new(directory.path().to_owned());
        assert_eq!(
            read_settings(&storage, None, || {})?["keybindings"],
            json!({})
        );

        let bindings = json!({
            "editor.toggleBreakpoint": "Ctrl+Shift+F8",
            "workbench.toggleSidebar": null,
        });
        let mut incoming = bindings.clone();
        incoming["editor.invalidText"] = json!("A");
        incoming["editor.invalidKey"] = json!("F08");
        save_settings(
            &storage,
            serde_json::from_value(json!({ "keybindings": incoming }))?,
            |_| {},
        )?;
        save_settings(
            &storage,
            serde_json::from_value(json!({ "theme": "dark" }))?,
            |_| {},
        )?;
        let reopened = Storage::new(directory.path().to_owned());
        assert_eq!(
            read_settings(&reopened, None, || {})?["keybindings"],
            bindings
        );

        save_settings(
            &reopened,
            serde_json::from_value(json!({ "keybindings": {} }))?,
            |_| {},
        )?;
        assert_eq!(
            read_settings(&reopened, None, || {})?["keybindings"],
            json!({})
        );
        Ok(())
    }
}
