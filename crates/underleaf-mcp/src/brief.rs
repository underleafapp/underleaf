//! Content-first authoring. Expand once, before creation, into ordinary editable
//! V2 blocks. Never recompose a user's existing document on open or export.
use crate::{
    actions::complete_document,
    export_pdf::{self, RenderOptions},
};
use serde::Deserialize;
use serde_json::{Value, json};
use underleaf_document::UnderleafDocument;
use underleaf_service::contracts::AgentError;
use uuid::Uuid;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Brief {
    title: String,
    intent: Option<String>,
    audience: Option<String>,
    pages: Option<u16>,
    decision: Option<String>,
    summary: Option<String>,
    highlight: Option<String>,
    #[serde(default)]
    metrics: Vec<Metric>,
    comparison: Option<Comparison>,
    chart: Option<Chart>,
    #[serde(default)]
    sections: Vec<Section>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Metric {
    value: String,
    label: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Comparison {
    title: String,
    headers: Vec<String>,
    rows: Vec<Vec<String>>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Chart {
    title: String,
    labels: Vec<String>,
    values: Vec<f64>,
    #[serde(rename = "yAxisLabel", alias = "unit")]
    unit: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Section {
    heading: String,
    text: String,
}

fn invalid(message: impl Into<String>) -> AgentError {
    AgentError::new("INVALID_INPUT", format!("Brief: {}", message.into()))
}

fn block(kind: &str, children: Vec<Value>) -> Value {
    json!({"id":Uuid::new_v4().to_string(),"type":kind,"children":children})
}

fn text(kind: &str, value: &str) -> Value {
    block(kind, vec![json!({"text":value})])
}

fn columns(left: Vec<Value>, right: Vec<Value>, split: u8) -> Value {
    let mut a = block("column", left);
    let mut b = block("column", right);
    a["width"] = json!(format!("{split}%"));
    b["width"] = json!(format!("{}%", 100 - split));
    block("column_group", vec![a, b])
}

impl Comparison {
    fn blocks(&self) -> Vec<Value> {
        let row = |cells: &[String], kind| {
            block(
                "tr",
                cells
                    .iter()
                    .enumerate()
                    .map(|(i, cell)| {
                        let mut p = text("p", cell);
                        p["align"] = json!(if i == 0 { "left" } else { "right" });
                        block(kind, vec![p])
                    })
                    .collect(),
            )
        };
        let mut rows = vec![row(&self.headers, "th")];
        rows.extend(self.rows.iter().map(|cells| row(cells, "td")));
        vec![text("h3", &self.title), block("table", rows)]
    }
}

impl Chart {
    fn blocks(&self) -> Vec<Value> {
        let mut chart = text("barchart", "");
        // Directly labeled bars have no value axis. Keep its units in the
        // editable heading, including when the series is moved into a column.
        let title = match self.unit.as_deref().map(str::trim) {
            Some(unit) if !unit.is_empty() && !self.title.contains(unit) => {
                format!("{} ({unit})", self.title)
            }
            _ => self.title.clone(),
        };
        chart["chartType"] = json!("horizontalBar");
        chart["labels"] = json!(self.labels);
        chart["datasets"] = json!([{"label":title,"data":self.values}]);
        chart["showValues"] = json!(true);
        chart["showGrid"] = json!(false);
        vec![text("h3", &title), chart]
    }
}

impl Brief {
    fn validate(&self) -> Result<(), AgentError> {
        if self.title.trim().is_empty() || self.title.chars().count() > 500 {
            return Err(invalid("Give a title of 1–500 characters."));
        }
        if !matches!(
            self.intent.as_deref(),
            None | Some("decision-memo" | "report" | "proposal" | "technical" | "lesson")
        ) {
            return Err(invalid(
                "Use intent decision-memo, report, proposal, technical or lesson.",
            ));
        }
        if self.pages.is_some_and(|n| !(1..=999).contains(&n)) {
            return Err(invalid("pages must be between 1 and 999."));
        }
        if self.metrics.len() > 4
            || self.metrics.iter().any(|m| {
                m.label.trim().is_empty()
                    || m.value.trim().is_empty()
                    || m.value.chars().count() > 16
            })
        {
            return Err(invalid(
                "Use up to four metrics with a label and short value (16 characters maximum).",
            ));
        }
        if let Some(t) = &self.comparison
            && (!(2..=8).contains(&t.headers.len())
                || t.rows.is_empty()
                || t.rows.len() > 40
                || t.rows.iter().any(|r| r.len() != t.headers.len()))
        {
            return Err(invalid(
                "Use 2–8 comparison headers and 1–40 rows with one string per header.",
            ));
        }
        if let Some(c) = &self.chart
            && (!(2..=12).contains(&c.labels.len())
                || c.labels.len() != c.values.len()
                || c.labels.iter().any(|l| l.trim().is_empty()))
        {
            return Err(invalid(
                "Use 2–12 nonempty chart labels and one numeric value per label.",
            ));
        }
        if self.sections.len() > 60
            || self
                .sections
                .iter()
                .any(|s| s.heading.trim().is_empty() || s.text.trim().is_empty())
        {
            return Err(invalid("Use up to 60 sections with a heading and text."));
        }
        Ok(())
    }

    fn compose(&self, stacked: bool, tight: bool) -> Result<Value, AgentError> {
        let mut content = Vec::new();
        if let Some(decision) = &self.decision {
            content.push(block(
                "p",
                vec![
                    json!({"text":"Recommendation. ","bold":true}),
                    json!({"text":decision}),
                ],
            ));
        }
        if let Some(summary) = &self.summary {
            content.push(text("p", summary));
        }
        if !self.metrics.is_empty() {
            let mut stats = text("entry", "");
            stats["kind"] = json!("stats");
            stats["figures"] = Value::Array(
                self.metrics
                    .iter()
                    .map(|m| json!({"value":m.value,"label":m.label}))
                    .collect(),
            );
            content.push(stats);
        }
        let table = self
            .comparison
            .as_ref()
            .map(Comparison::blocks)
            .unwrap_or_default();
        let mut chart = self.chart.as_ref().map(Chart::blocks).unwrap_or_default();
        let mut highlight = self.highlight.as_ref().map(|h| text("blockquote", h));
        let section = |s: &Section| vec![text("h3", &s.heading), text("p", &s.text)];
        let mut remaining = self.sections.as_slice();
        let compact_chart = !stacked && self.chart.as_ref().is_some_and(|c| c.labels.len() <= 4);
        let compact_table = self
            .comparison
            .as_ref()
            .is_some_and(|t| t.headers.len() <= 3 && t.rows.len() <= 6);
        if compact_chart && compact_table {
            content.push(columns(table, chart, 54));
        } else {
            content.extend(table);
            // A wide comparison needs its own row, but its chart can still
            // share the next row with a takeaway or short explanation.
            if compact_chart {
                if self
                    .highlight
                    .as_ref()
                    .is_some_and(|h| h.chars().count() <= 280)
                {
                    content.push(columns(
                        std::mem::take(&mut chart),
                        vec![highlight.take().unwrap()],
                        46,
                    ));
                } else if highlight.is_none()
                    && let Some((first, rest)) = remaining.split_first()
                    && first.text.chars().count() <= 240
                {
                    content.push(columns(std::mem::take(&mut chart), section(first), 46));
                    remaining = rest;
                }
            }
            content.extend(chart);
        }
        content.extend(highlight);
        while let Some((first, rest)) = remaining.split_first() {
            if !stacked
                && let Some((second, tail)) = rest.split_first()
                && first.text.chars().count().max(second.text.chars().count()) <= 350
                && first.text.len().abs_diff(second.text.len()) < 150
            {
                content.push(columns(section(first), section(second), 50));
                remaining = tail;
            } else {
                content.extend(section(first));
                remaining = rest;
            }
        }
        if content.is_empty() {
            return Err(invalid(
                "Add a decision, summary, metrics, comparison, chart or sections.",
            ));
        }
        let (label, accent, heading_font) = match self.intent.as_deref() {
            Some("report") => ("Report", "#244f88", "source-serif-4"),
            Some("technical") => ("Technical brief", "#285866", "ibm-plex-sans"),
            Some("proposal") => ("Proposal", "#813f29", "source-serif-4"),
            Some("lesson") => ("Lesson", "#594392", "inter"),
            _ => ("Decision memo", "#006b60", "source-serif-4"),
        };
        let subtitle = self
            .audience
            .as_ref()
            .map_or_else(|| label.to_owned(), |a| format!("{label}   /   {a}"));
        let mut publishing = json!({
            "theme":"memo", "frontMatter":{"title":self.title,"subtitle":subtitle},
            "fontSize":if tight {11} else {12}, "lineSpacing":1, "margin":if tight {"compact"} else {"normal"}, "pageNumbers":self.pages != Some(1),
            "style":{"accent":accent,"bodyFont":"source-sans-3","headingFont":heading_font,
                "headingColor":"accent","tableStyle":"lined","corners":"square",
                "spacing":if tight {"tight"} else {"normal"}}
        });
        if let Some(n) = self.pages {
            publishing["maxPages"] = json!(n);
        }
        let doc = complete_document(
            &json!({"title":self.title,"content":content,"publishing":publishing}),
        );
        UnderleafDocument::parse(doc.clone()).map_err(invalid)?;
        Ok(doc)
    }
}

/// Only new, self-contained briefs are measured here. No user-supplied paths,
/// external assets, or writes to the destination during layout trials.
pub fn prepare(value: &Value) -> Result<(Value, Value), AgentError> {
    prepare_with_id(value, None)
}

fn prepare_with_id(value: &Value, first_id: Option<&Value>) -> Result<(Value, Value), AgentError> {
    if value.to_string().len() > 250_000 {
        return Err(invalid("Use Markdown for drafts over 250 KB."));
    }
    let brief: Brief = serde_json::from_value(value.clone()).map_err(|e| invalid(e.to_string()))?;
    brief.validate()?;
    let compose = |stacked, tight| -> Result<Value, AgentError> {
        let mut doc = brief.compose(stacked, tight)?;
        if let Some(id) = first_id {
            doc["content"][0]["id"] = id.clone();
        }
        Ok(doc)
    };
    let base = compose(false, false)?;
    let Some(target) = brief.pages else {
        return Ok((base, Value::Null));
    };
    let work = tempfile::tempdir().map_err(|e| AgentError::new("EXPORT_FAILED", e.to_string()))?;
    let mut best = None;
    let mut tried = 0;
    let has_columns = base["content"]
        .as_array()
        .unwrap()
        .iter()
        .any(|b| b["type"] == "column_group");
    for (stacked, tight) in [(false, false), (false, true), (true, false), (true, true)] {
        if stacked && !has_columns {
            break;
        }
        let doc = if tried == 0 {
            base.clone()
        } else {
            compose(stacked, tight)?
        };
        let options = RenderOptions {
            quality: true,
            layout_only: true,
            skip_pdf: true,
            use_warm: true,
            ..Default::default()
        };
        let measured = export_pdf::render_with_options(
            &brief.title,
            doc.clone(),
            &work.path().join("brief.underleaf"),
            &work.path().join("trial.pdf"),
            options,
            &|_| {},
        );
        let print = match measured {
            Ok(p) => p,
            Err(e) => return Ok((base, json!({"measured":false,"message":e.message}))),
        };
        let q = &print.layout["quality"];
        let (Some(errors), Some(warnings)) = (q["errors"].as_u64(), q["warnings"].as_u64()) else {
            return Ok((
                base,
                json!({"measured":false,"message":"Update the desktop printer for quality checks."}),
            ));
        };
        if print.page_count == 0 || q["truncated"] == true || !q["issues"].is_array() {
            return Ok((
                base,
                json!({"measured":false,"message":"Incomplete layout report. Inspect the PDF before use."}),
            ));
        }
        let excess = print.page_count.saturating_sub(target.into());
        let score = (print.problems.len(), errors, excess, warnings);
        tried += 1;
        if best.as_ref().is_none_or(|(prior, _, _)| score < *prior) {
            let report = json!({"measured":true,"pageCount":print.page_count,"targetMet":excess == 0,
                "issues":q["issues"],"problems":print.problems,"stacked":stacked,"tight":tight});
            best = Some((score, doc, report));
        }
        if score == (0, 0, 0, 0) {
            break;
        }
    }
    let (_, doc, mut report) = best.expect("the initial composition is always measured");
    report["trials"] = json!(tried);
    Ok((doc, report))
}

/// Desktop agents cannot create files. Only compose into a genuinely blank
/// page, using the same revision check, atomic write and undo path as edits.
pub fn apply(
    rt: &crate::Runtime,
    input: serde_json::Map<String, Value>,
) -> Result<Value, AgentError> {
    let path = crate::actions::path_of(&input);
    let snapshot = rt.capture(&path)?;
    underleaf_service::read::check_read_revision(&snapshot, input.get("expectedRevision"))?;
    let current = &snapshot.document;
    if current.content.len() != 1
        || current.content[0]["type"] != "p"
        || current.content[0]["children"] != json!([{"text":""}])
        || [
            "frontMatter",
            "coverPage",
            "headerText",
            "footerText",
            "watermark",
        ]
        .iter()
        .any(|key| current.publishing.contains_key(*key))
    {
        return Err(invalid(
            "compose_brief needs a blank document. Edit existing content with insert_markdown or operations.",
        ));
    }
    let (doc, report) = prepare_with_id(&input["brief"], current.content[0].get("id"))?;
    let mut state = UnderleafDocument::parse(doc).map_err(invalid)?.state();
    state.variables = current.variables.clone();
    let operations = json!([{"name":"replaceDocumentState","args":{"state":state}}]);
    let mut answer = crate::actions::apply_with_measurement(rt, &input, operations, Some(&state))?;
    if answer["ok"] == true && !report.is_null() {
        answer["layout"] = report;
    }
    Ok(answer)
}
