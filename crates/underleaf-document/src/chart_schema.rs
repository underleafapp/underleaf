//! Chart fields are validated from the same schema as the editor and MCP.
use std::sync::LazyLock;

use jsonschema::{Draft, Validator, error::ValidationErrorKind};
use serde_json::Value;

use crate::schema::{Issue, S, received};

pub(crate) static CHART_SCHEMA: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../../packages/document-core/src/chart.schema.json")).expect("chart schema")
});

fn validator(schema: &Value) -> Validator {
    jsonschema::options().with_draft(Draft::Draft202012).build(schema).expect("valid chart schema")
}

pub fn barchart_node() -> S {
    static VALIDATOR: LazyLock<Validator> = LazyLock::new(|| validator(&CHART_SCHEMA));
    S::Shared(&CHART_SCHEMA, &VALIDATOR)
}

pub(crate) fn chart_field(field: &str) -> Option<S> {
    static TYPE: LazyLock<Validator> = LazyLock::new(|| validator(&CHART_SCHEMA["properties"]["chartType"]));
    static LABELS: LazyLock<Validator> = LazyLock::new(|| validator(&CHART_SCHEMA["properties"]["labels"]));
    static DATASETS: LazyLock<Validator> = LazyLock::new(|| validator(&CHART_SCHEMA["properties"]["datasets"]));
    let compiled = match field {
        "chartType" => &TYPE,
        "labels" => &LABELS,
        "datasets" => &DATASETS,
        _ => return None,
    };
    Some(S::Shared(&CHART_SCHEMA["properties"][field], compiled))
}

/// Keep the same field paths and wording as the other node schemas.
pub(crate) fn first_issue(source: &Value, validator: &Validator, value: Option<&Value>, prefix: &[String]) -> Option<Issue> {
    let type_error = |expected, value| format!("Invalid input: expected {expected}, received {}", received(value));
    let Some(value) = value else {
        return Some(Issue { path: prefix.to_vec(), message: type_error(source["type"].as_str().unwrap_or("unknown"), None), soft: false });
    };
    let error = validator.validate(value).err()?;
    let mut path = prefix.to_vec();
    path.extend((&error.instance_path).into_iter().map(|part| part.to_string()));
    let message = match &error.kind {
        ValidationErrorKind::Type { .. } => {
            let expected = source.pointer(error.schema_path.as_str()).and_then(Value::as_str).unwrap_or("unknown");
            type_error(expected, Some(&error.instance))
        }
        ValidationErrorKind::Required { property } => {
            let field = property.as_str().expect("required property name");
            path.push(field.into());
            let parent = error.schema_path.as_str().strip_suffix("/required").unwrap_or_default();
            let expected = source.pointer(parent).and_then(|parent| parent["properties"][field]["type"].as_str()).unwrap_or("unknown");
            type_error(expected, None)
        }
        ValidationErrorKind::Enum { options } => {
            let options = options.as_array().expect("chart enum options").iter().map(Value::to_string).collect::<Vec<_>>().join("|");
            format!("Invalid option: expected one of {options}")
        }
        ValidationErrorKind::AnyOf { .. } => "Invalid input".into(),
        _ => error.to_string(),
    };
    Some(Issue { path, message, soft: false })
}
