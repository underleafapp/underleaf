//! Shared document-model constants loaded from `packages/document-core/src/model-constants.json`,
//! the single source of truth read directly by both Rust and TypeScript (matching `new-document.json`).

use std::sync::LazyLock;

use serde_json::Value;

pub struct SurfaceSpec {
    pub id: &'static str,
    pub dark: bool,
    pub bg: &'static str,
}

pub struct PresetSpec {
    pub id: &'static str,
    pub label: &'static str,
    pub tokens: Vec<&'static str>,
    pub font_size: f64,
    pub line_spacing: f64,
}

pub struct ModelConstants {
    pub default_theme_id: &'static str,
    pub min_accent_contrast: f64,
    pub surfaces: &'static [SurfaceSpec],
    pub surface_ids: &'static [&'static str],
    pub text_fonts: &'static [&'static str],
    pub body_fonts: &'static [&'static str],
    pub mono_fonts: &'static [&'static str],
    pub style_token_names: &'static [&'static str],
    pub token_enums: Vec<(&'static str, &'static [&'static str])>,
    pub presets: &'static [PresetSpec],
    pub chart_types: &'static [&'static str],
    pub entry_kinds: &'static [&'static str],
    pub citation_styles: &'static [&'static str],
    pub bibliography_entry_types: &'static [&'static str],
    pub theorem_kinds: &'static [&'static str],
    pub callout_variants: &'static [&'static str],
    pub paper_sizes: &'static [&'static str],
    pub element_types: &'static [&'static str],
    pub reference_target_kinds: Vec<(&'static str, &'static str)>,
    pub citation_key_pattern: &'static str,
    pub citation_key_rule: &'static str,
}

fn leak_str(s: &str) -> &'static str {
    Box::leak(s.to_owned().into_boxed_str())
}

fn leak_strings(value: &Value) -> &'static [&'static str] {
    let list: Vec<&'static str> = value.as_array().expect("string array").iter().map(|v| leak_str(v.as_str().expect("string"))).collect();
    Box::leak(list.into_boxed_slice())
}

fn load() -> ModelConstants {
    let raw: Value = serde_json::from_str(include_str!("../../../packages/document-core/src/model-constants.json"))
        .expect("model-constants.json is valid JSON");

    let surfaces_obj = raw["surfaces"].as_object().expect("surfaces");
    let surfaces: Vec<SurfaceSpec> = surfaces_obj
        .iter()
        .map(|(id, spec)| SurfaceSpec {
            id: leak_str(id),
            dark: spec["dark"].as_bool().expect("surface.dark"),
            bg: leak_str(spec["bg"].as_str().expect("surface.bg")),
        })
        .collect();
    let surface_ids: &'static [&'static str] = Box::leak(surfaces.iter().map(|s| s.id).collect::<Vec<_>>().into_boxed_slice());
    let surfaces: &'static [SurfaceSpec] = Box::leak(surfaces.into_boxed_slice());

    let text_fonts = leak_strings(&raw["textFonts"]);
    let heading_only: Vec<&str> = raw["headingOnlyFonts"].as_array().expect("headingOnlyFonts").iter().filter_map(Value::as_str).collect();
    let body_fonts: &'static [&'static str] = Box::leak(
        text_fonts.iter().copied().filter(|id| !heading_only.contains(id)).collect::<Vec<_>>().into_boxed_slice(),
    );
    let mono_fonts = leak_strings(&raw["monoFonts"]);
    let style_token_names = leak_strings(&raw["styleTokenNames"]);

    let token_enums: Vec<(&'static str, &'static [&'static str])> = raw["tokenEnums"]
        .as_object()
        .expect("tokenEnums")
        .iter()
        .map(|(key, values)| (leak_str(key), leak_strings(values)))
        .collect();

    let presets: Vec<PresetSpec> = raw["presets"]
        .as_array()
        .expect("presets")
        .iter()
        .map(|p| {
            let tokens = style_token_names
                .iter()
                .map(|name| leak_str(p["tokens"][*name].as_str().expect("preset token")))
                .collect();
            PresetSpec {
                id: leak_str(p["id"].as_str().expect("preset.id")),
                label: leak_str(p["label"].as_str().expect("preset.label")),
                tokens,
                font_size: p["fontSize"].as_f64().expect("preset.fontSize"),
                line_spacing: p["lineSpacing"].as_f64().expect("preset.lineSpacing"),
            }
        })
        .collect();

    let paper_sizes: &'static [&'static str] = Box::leak(
        raw["paperSizesMm"].as_object().expect("paperSizesMm").keys().map(|k| leak_str(k)).collect::<Vec<_>>().into_boxed_slice(),
    );
    let reference_target_kinds: Vec<(&'static str, &'static str)> = raw["referenceTargetKinds"]
        .as_object()
        .expect("referenceTargetKinds")
        .iter()
        .map(|(k, v)| (leak_str(k), leak_str(v.as_str().expect("reference target kind"))))
        .collect();

    ModelConstants {
        default_theme_id: leak_str(raw["defaultThemeId"].as_str().expect("defaultThemeId")),
        min_accent_contrast: raw["minAccentContrast"].as_f64().expect("minAccentContrast"),
        surfaces,
        surface_ids,
        text_fonts,
        body_fonts,
        mono_fonts,
        style_token_names,
        token_enums,
        presets: Box::leak(presets.into_boxed_slice()),
        chart_types: leak_strings(&crate::chart_schema::CHART_SCHEMA["properties"]["chartType"]["enum"]),
        entry_kinds: leak_strings(&raw["entryKinds"]),
        citation_styles: leak_strings(&raw["citationStyles"]),
        bibliography_entry_types: leak_strings(&raw["bibliographyEntryTypes"]),
        theorem_kinds: leak_strings(&raw["theoremKinds"]),
        callout_variants: leak_strings(&raw["calloutVariants"]),
        paper_sizes,
        element_types: leak_strings(&raw["elementTypes"]),
        reference_target_kinds,
        citation_key_pattern: leak_str(raw["citationKeyPattern"].as_str().expect("citationKeyPattern")),
        citation_key_rule: leak_str(raw["citationKeyRule"].as_str().expect("citationKeyRule")),
    }
}

pub static CONSTANTS: LazyLock<ModelConstants> = LazyLock::new(load);

pub fn token_enum(name: &str) -> Option<&'static [&'static str]> {
    CONSTANTS.token_enums.iter().find(|(k, _)| *k == name).map(|(_, v)| *v)
}

pub fn surface(id: &str) -> Option<&'static SurfaceSpec> {
    CONSTANTS.surfaces.iter().find(|s| s.id == id)
}

pub fn chart_types() -> &'static [&'static str] { CONSTANTS.chart_types }
pub fn entry_kinds() -> &'static [&'static str] { CONSTANTS.entry_kinds }
pub fn citation_styles() -> &'static [&'static str] { CONSTANTS.citation_styles }
pub fn bibliography_entry_types() -> &'static [&'static str] { CONSTANTS.bibliography_entry_types }
pub fn theorem_kinds() -> &'static [&'static str] { CONSTANTS.theorem_kinds }
pub fn callout_variants() -> &'static [&'static str] { CONSTANTS.callout_variants }
pub fn paper_sizes() -> &'static [&'static str] { CONSTANTS.paper_sizes }
pub fn element_types() -> &'static [&'static str] { CONSTANTS.element_types }
pub fn reference_target_kind(kind: &str) -> Option<&'static str> {
    CONSTANTS.reference_target_kinds.iter().find(|(k, _)| *k == kind).map(|(_, v)| *v)
}
pub fn citation_key_pattern() -> &'static str { CONSTANTS.citation_key_pattern }
pub fn citation_key_rule() -> &'static str { CONSTANTS.citation_key_rule }
