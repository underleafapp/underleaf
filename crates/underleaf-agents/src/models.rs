//! The models each agent offers on this computer, for the Agent panel's menu (`agent-host/agent-models.ts`).
//!
//! Claude takes its `--model` aliases, which always name the latest model of each family. Codex keeps
//! the list its account can use in `$CODEX_HOME/models_cache.json` (refreshed by Codex itself); a model
//! there also lists the thinking levels it takes. The default entry names what each agent is set to.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::LazyLock;

use regex::Regex;
use serde::Serialize;
use serde_json::Value;

use crate::acp::{ConfigKind, ConfigSelect};
use crate::Agent;

pub const DEFAULT_MODEL: &str = "default";

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Choice {
    pub id: String,
    pub label: String,
    pub description: String,
    /// The header the menu lists it under, when the agent has several providers (OpenCode).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Model {
    #[serde(flatten)]
    pub choice: Choice,
    /// Codex: the thinking levels this model takes. Claude has none to pick.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub efforts: Option<Vec<Choice>>,
}

fn choice(id: &str, label: &str, description: &str) -> Choice {
    Choice { id: id.into(), label: label.into(), description: description.into(), group: None }
}

fn plain(id: &str, label: &str, description: &str) -> Model {
    Model { choice: choice(id, label, description), efforts: None }
}

/// The environment the model lists are read from.
#[derive(Clone, Default)]
pub struct Env {
    pub home: Option<PathBuf>,
    pub claude_config_dir: Option<PathBuf>,
    pub codex_home: Option<PathBuf>,
    pub anthropic_model: Option<String>,
}

impl Env {
    pub fn from_process() -> Env {
        let var = |name: &str| std::env::var_os(name).filter(|v| !v.is_empty()).map(PathBuf::from);
        Env {
            home: var("HOME").or_else(|| var("USERPROFILE")),
            claude_config_dir: var("CLAUDE_CONFIG_DIR"),
            codex_home: var("CODEX_HOME"),
            anthropic_model: std::env::var("ANTHROPIC_MODEL").ok().filter(|v| !v.is_empty()),
        }
    }
}

/// `selects` are the model and thinking-level options an ACP agent reported on opening a session.
pub fn agent_models(agent: Agent, env: &Env, selects: &[ConfigSelect]) -> Vec<Model> {
    match agent {
        Agent::Antigravity | Agent::OpenCode => acp_models(agent, selects),
        Agent::Claude => claude_models(env),
        Agent::Codex => codex_models(env),
    }
}

/// The agent's own list: its `model` option, each model taking the thinking levels the agent offered. The
/// levels are those of the model it opened on, so a pick the model does not take is dropped when it runs.
fn acp_models(agent: Agent, selects: &[ConfigSelect]) -> Vec<Model> {
    let name = agent.name();
    let model = selects.iter().find(|s| s.kind == ConfigKind::Model);
    let efforts: Vec<Choice> = selects.iter().find(|s| s.kind == ConfigKind::Effort).map(|s| s.values.iter().map(|v| choice(&v.id, &v.name, &v.description)).collect()).unwrap_or_default();
    let with_efforts = |description: &str| (!efforts.is_empty()).then(|| with_default(efforts.clone(), description));
    let current = model.and_then(|m| m.values.iter().find(|v| v.id == m.current)).map(|v| v.name.clone());
    let mut all = vec![Model {
        choice: choice(DEFAULT_MODEL, "Default", &current.map(|n| format!("Your {name} setting: {n}")).unwrap_or_else(|| format!("Whatever {name} is set to"))),
        efforts: with_efforts(&format!("Whatever {name} is set to")),
    }];
    if let Some(model) = model {
        all.extend(model.values.iter().filter(|v| v.id.len() <= 128 && !v.id.is_empty()).map(|v| {
            let mut c = choice(&v.id, &v.name, &v.description);
            c.group = v.group.clone().or_else(|| provider_of(agent, &v.id, &v.name));
            Model { choice: c, efforts: with_efforts(&format!("Whatever {name} is set to")) }
        }));
    }
    all
}

/// OpenCode ids read `provider/model`; Antigravity names start with the family.
fn provider_of(agent: Agent, id: &str, name: &str) -> Option<String> {
    match agent {
        Agent::OpenCode => id.split_once('/').map(|(provider, _)| provider.to_string()),
        _ => name.split_whitespace().next().filter(|w| matches!(*w, "Gemini" | "Claude" | "GPT")).map(String::from),
    }
}

/// The flags-ready pick: a model and effort the agent lists, else nothing (its own setting).
pub fn pick_model(models: &[Model], model: Option<&str>, effort: Option<&str>) -> (Option<String>, Option<String>) {
    let picked = model.filter(|m| *m != DEFAULT_MODEL).and_then(|m| models.iter().find(|c| c.choice.id == m));
    let efforts: &[Choice] = picked.or(models.first()).and_then(|m| m.efforts.as_deref()).unwrap_or(&[]);
    let level = effort.filter(|e| *e != DEFAULT_MODEL && efforts.iter().any(|c| c.id == *e));
    (picked.map(|m| m.choice.id.clone()), level.map(String::from))
}

fn read_json(path: &std::path::Path) -> Option<Value> {
    serde_json::from_str(&std::fs::read_to_string(path).ok()?).ok()
}

static CLAUDE_MODEL_ID: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^claude-(opus|sonnet|haiku|fable)-(\d+)(?:-(\d{1,2}))?(?:\[[a-z0-9]+\])?$").unwrap());

/// "claude-haiku-5-5" → "Haiku 5.5".
pub fn claude_model_name(id: &str) -> Option<String> {
    let found = CLAUDE_MODEL_ID.captures(id)?;
    let family = &found[1];
    let mut name = format!("{}{} {}", family[..1].to_uppercase(), &family[1..], &found[2]);
    if let Some(minor) = found.get(3) {
        name.push('.');
        name.push_str(minor.as_str());
    }
    Some(name)
}

/// The newest version of each family Claude knows about, from the model ids it caches in `~/.claude.json`.
pub fn claude_versions(state: &Value) -> HashMap<String, String> {
    let Some(map) = state.as_object() else { return HashMap::new() };
    let mut ids: Vec<String> = map.get("additionalModelCostsCache").and_then(Value::as_object).map(|o| o.keys().cloned().collect()).unwrap_or_default();
    if let Some(options) = map.get("additionalModelOptionsCache").and_then(Value::as_array) {
        ids.extend(options.iter().filter_map(|o| o.get("value").and_then(Value::as_str).map(String::from)));
    }
    let mut newest: HashMap<String, (u64, u64)> = HashMap::new();
    for id in ids {
        let Some(found) = CLAUDE_MODEL_ID.captures(&id) else { continue };
        let version = (found[2].parse().unwrap_or(0), found.get(3).and_then(|m| m.as_str().parse().ok()).unwrap_or(0));
        let entry = newest.entry(found[1].to_string()).or_insert(version);
        if version > *entry {
            *entry = version;
        }
    }
    newest.into_iter().map(|(family, (major, minor))| (family, if minor > 0 { format!("{major}.{minor}") } else { major.to_string() })).collect()
}

fn claude_models(env: &Env) -> Vec<Model> {
    let home = env.home.clone().unwrap_or_default();
    let config = env.claude_config_dir.clone().unwrap_or_else(|| home.join(".claude"));
    let settings = read_json(&config.join("settings.json"));
    let state = read_json(&if env.claude_config_dir.is_some() { config.join(".claude.json") } else { home.join(".claude.json") });
    let versions = state.as_ref().map(claude_versions).unwrap_or_default();
    // `claude --effort` takes these; Haiku has no thinking level to pick.
    let levels = || with_default(["low", "medium", "high", "xhigh", "max"].iter().map(|e| choice(e, &effort_label(e), "")).collect(), "Whatever Claude is set to");
    let mut families = vec![("opus", "Opus", "Most capable, for hard edits", true), ("sonnet", "Sonnet", "Fast and capable", true), ("haiku", "Haiku", "Quickest, for small changes", false)];
    // The newest family is only offered once this Claude knows it.
    if versions.contains_key("fable") {
        families.insert(0, ("fable", "Fable", "The newest and most capable", true));
    }
    let aliases: Vec<Model> = families
        .iter()
        .map(|(id, label, description, thinks)| Model {
            choice: choice(id, &versions.get(*id).map(|v| format!("{label} {v}")).unwrap_or_else(|| label.to_string()), description),
            efforts: thinks.then(levels),
        })
        .collect();
    let configured = env.anthropic_model.clone().or_else(|| settings.as_ref().and_then(|s| s.get("model")).and_then(Value::as_str).map(String::from));
    let name = configured.as_ref().map(|c| claude_model_name(c).or_else(|| aliases.iter().find(|a| c.starts_with(&a.choice.id)).map(|a| a.choice.label.clone())).unwrap_or_else(|| c.clone()));
    let mut models = vec![Model { efforts: Some(levels()), ..plain(DEFAULT_MODEL, "Default", &name.map(|n| format!("Your Claude setting: {n}")).unwrap_or_else(|| "Whatever Claude is set to".into())) }];
    models.extend(aliases);
    models
}

fn effort_label(effort: &str) -> String {
    match effort {
        "none" => "None",
        "minimal" => "Minimal",
        "low" => "Low",
        "medium" => "Medium",
        "high" => "High",
        "xhigh" => "Extra high",
        "max" => "Max",
        "ultra" => "Ultra",
        other => other,
    }
    .to_string()
}

fn with_default(efforts: Vec<Choice>, description: &str) -> Vec<Choice> {
    let mut all = vec![choice(DEFAULT_MODEL, "Default", description)];
    all.extend(efforts);
    all
}

fn codex_efforts(levels: Option<&Value>) -> Vec<Choice> {
    let Some(levels) = levels.and_then(Value::as_array) else { return vec![] };
    levels
        .iter()
        .filter_map(Value::as_object)
        .filter_map(|level| {
            let effort = level.get("effort").and_then(Value::as_str).filter(|e| !e.is_empty() && e.len() <= 16 && e.bytes().all(|b| b.is_ascii_lowercase()))?;
            Some(choice(effort, &effort_label(effort), level.get("description").and_then(Value::as_str).unwrap_or_default()))
        })
        .collect()
}

/// A top-level `key = "value"` from a TOML file (before the first table).
fn toml_string(source: &str, key: &str) -> Option<String> {
    let top = Regex::new(r"(?m)^\s*\[").unwrap().split(source).next().unwrap_or_default().to_string();
    let found = Regex::new(&format!(r#"(?m)^\s*{key}\s*=\s*["']([^"']+)["']"#)).ok()?.captures(&top)?;
    Some(found[1].to_string())
}

fn codex_models(env: &Env) -> Vec<Model> {
    let home = env.codex_home.clone().unwrap_or_else(|| env.home.clone().unwrap_or_default().join(".codex"));
    let cache = read_json(&home.join("models_cache.json"));
    let config = std::fs::read_to_string(home.join("config.toml")).unwrap_or_default();
    let mut listed: Vec<&serde_json::Map<String, Value>> = cache.as_ref().and_then(|c| c.get("models")).and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_object).collect()).unwrap_or_default();
    listed.retain(|entry| entry.get("slug").and_then(Value::as_str).is_some() && entry.get("visibility").and_then(Value::as_str) == Some("list"));
    listed.sort_by(|a, b| a.get("priority").and_then(Value::as_f64).unwrap_or(0.0).total_cmp(&b.get("priority").and_then(Value::as_f64).unwrap_or(0.0)));
    let models: Vec<Model> = listed
        .iter()
        .map(|entry| {
            let slug = entry["slug"].as_str().unwrap_or_default();
            let efforts = codex_efforts(entry.get("supported_reasoning_levels"));
            let label = entry.get("display_name").and_then(Value::as_str).filter(|n| !n.trim().is_empty()).unwrap_or(slug);
            Model { choice: choice(slug, label, entry.get("description").and_then(Value::as_str).unwrap_or_default()), efforts: (!efforts.is_empty()).then(|| with_default(efforts, "Whatever Codex is set to")) }
        })
        .collect();
    let configured_model = toml_string(&config, "model");
    let configured_effort = toml_string(&config, "model_reasoning_effort");
    let current = configured_model.as_ref().and_then(|m| models.iter().find(|model| model.choice.id == *m));
    let name = current.map(|c| c.choice.label.clone()).or(configured_model);
    let default_efforts: Vec<Choice> = match current {
        Some(model) => model.efforts.as_ref().map(|e| e[1..].to_vec()).unwrap_or_default(),
        None if models.is_empty() => vec![choice("low", "Low", "Answers fastest"), choice("medium", "Medium", "A middle ground"), choice("high", "High", "Thinks longer before it edits")],
        None => models.first().and_then(|m| m.efforts.as_ref()).map(|e| e[1..].to_vec()).unwrap_or_default(),
    };
    let effort_name = configured_effort.map(|e| effort_label(&e));
    let mut all = vec![Model {
        choice: choice(DEFAULT_MODEL, "Default", &name.map(|n| format!("Your Codex setting: {n}")).unwrap_or_else(|| "Whatever Codex is set to".into())),
        efforts: Some(with_default(default_efforts, &effort_name.map(|n| format!("Your Codex setting: {n}")).unwrap_or_else(|| "Whatever Codex is set to".into()))),
    }];
    all.extend(models);
    all
}
