//! Record blocks (`entry`): problem, key figures, timeline, memo, signatures,
//! resume and invoice, each laid out in Typst from its fields
//! (`packages/document-core/src/entry.ts`).

use std::fmt::Write as _;

use serde_json::Value;

use crate::convert::{Converter, MathSpan, color, data_url, lit, tex_to_typst};

fn field<'v>(node: &'v Value, key: &str) -> Option<&'v str> {
    node.get(key).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty())
}

fn items<'v>(node: &'v Value, key: &str) -> &'v [Value] {
    node.get(key).and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[])
}

/// Plain text with line breaks, as Typst content.
fn text(s: &str) -> String {
    let lines: Vec<String> = s.split('\n').map(lit).collect();
    format!("[#{}]", lines.join("#linebreak()#"))
}

/// A money amount from a field such as "2,400.50"; None when it is not a number.
fn number(s: &str) -> Option<f64> {
    s.replace([',', ' '], "").trim().parse::<f64>().ok().filter(|v| v.is_finite())
}

fn money(currency: &str, value: f64) -> String {
    let negative = value < 0.0;
    let cents = (value.abs() * 100.0).round() as u64;
    let whole = (cents / 100).to_string();
    let mut grouped = String::new();
    for (i, c) in whole.chars().enumerate() {
        if i > 0 && (whole.len() - i) % 3 == 0 {
            grouped.push(',');
        }
        grouped.push(c);
    }
    format!("{}{currency}{grouped}.{:02}", if negative { "−" } else { "" }, cents % 100)
}

impl<'a> Converter<'a> {
    /// Text with inline `$…$` math (problem fields).
    fn text_with_math(&mut self, s: &str) {
        self.out.push_str("#[");
        for (i, part) in s.split('$').enumerate() {
            if part.is_empty() {
                continue;
            }
            if i % 2 == 1 {
                if let Some(m) = tex_to_typst(part) {
                    let start = self.out.len();
                    write!(self.out, "${m}$").ok();
                    self.math.push(MathSpan { file_id: self.current_file_id, range: start..self.out.len(), tex: part.into(), block: false, node_id: None });
                    continue;
                }
                write!(self.out, "#raw({})", lit(part)).ok();
                continue;
            }
            let lines: Vec<String> = part.split('\n').map(lit).collect();
            write!(self.out, "#{}", lines.join("#linebreak()#")).ok();
        }
        self.out.push(']');
    }

    pub(crate) fn entry(&mut self, node: &'a Value) {
        let kind = field(node, "kind").unwrap_or("problem");
        let variant = field(node, "variant");
        let accent = color(&self.theme.accent);
        let muted = color(self.theme.surface.muted);
        let rule = color(self.theme.surface.rule);
        let label = self.label(node);
        match kind {
            "problem" => {
                let boxed = variant == Some("boxed");
                write!(
                    self.out,
                    "#block(width: 100%, above: 1em, below: 1em, breakable: true{})[",
                    if boxed { format!(", stroke: 0.6pt + {rule}, radius: {}pt, inset: 0.9em", self.theme.radius) } else { String::new() }
                )
                .ok();
                self.out.push_str("#counter(\"underleaf-problem\").step()#strong[Problem #context counter(\"underleaf-problem\").display()");
                if let Some(t) = field(node, "title") {
                    write!(self.out, " #{}", lit(&format!("({t})"))).ok();
                }
                self.out.push_str(".] ");
                if let Some(q) = field(node, "question") {
                    self.text_with_math(q);
                }
                if let Some(sol) = field(node, "solution") {
                    self.out.push_str("\n\n#emph[Solution.] ");
                    self.text_with_math(sol);
                }
                write!(self.out, "]{label}\n\n").ok();
            }
            "stats" => {
                let figures = items(node, "figures");
                if figures.is_empty() {
                    return;
                }
                if let Some(t) = field(node, "title") {
                    write!(self.out, "#block(below: 0.5em, text(size: 0.9em, fill: {muted}, {}))\n", lit(t)).ok();
                }
                let cards = variant == Some("cards");
                write!(self.out, "#grid(columns: ({},), column-gutter: 1em", vec!["1fr"; figures.len()].join(", ")).ok();
                for f in figures {
                    let cell = format!(
                        "[#text(size: 2em, weight: \"bold\", fill: {accent}, {})#linebreak()#text(size: 0.9em, fill: {muted}, {})]",
                        lit(field(f, "value").unwrap_or("")),
                        lit(field(f, "label").unwrap_or(""))
                    );
                    if cards {
                        write!(self.out, ", block(width: 100%, fill: {}, radius: {}pt, inset: 0.9em, {cell})", color(&self.theme.accent_soft), self.theme.radius).ok();
                    } else {
                        write!(self.out, ", {cell}").ok();
                    }
                }
                write!(self.out, "){label}\n\n").ok();
            }
            "timeline" => {
                let milestones = items(node, "milestones");
                if let Some(t) = field(node, "title") {
                    write!(self.out, "#block(below: 0.5em, text(size: 0.9em, fill: {muted}, {}))\n", lit(t)).ok();
                }
                if variant == Some("compact") {
                    write!(self.out, "#grid(columns: ({},), column-gutter: 0.8em", vec!["1fr"; milestones.len().max(1)].join(", ")).ok();
                    for m in milestones {
                        write!(
                            self.out,
                            ", block(width: 100%, stroke: (top: 2pt + {accent}), inset: (top: 0.5em))[#strong({})#linebreak()#text(size: 0.92em, {})]",
                            lit(field(m, "date").unwrap_or("")),
                            lit(field(m, "event").unwrap_or(""))
                        )
                        .ok();
                    }
                    write!(self.out, "){label}\n\n").ok();
                } else {
                    write!(self.out, "#grid(columns: (auto, auto, 1fr), column-gutter: 0.8em, row-gutter: 0.7em").ok();
                    for m in milestones {
                        write!(
                            self.out,
                            ", strong({}), circle(radius: 0.28em, fill: {accent}), text({})",
                            lit(field(m, "date").unwrap_or("")),
                            lit(field(m, "event").unwrap_or(""))
                        )
                        .ok();
                    }
                    write!(self.out, "){label}\n\n").ok();
                }
            }
            "memo" => {
                let boxed = variant == Some("boxed");
                write!(self.out, "#block(width: 100%, below: 1.4em{})[", if boxed { format!(", stroke: 0.6pt + {rule}, inset: 1em, radius: {}pt", self.theme.radius) } else { String::new() }).ok();
                write!(self.out, "#text(font: {}, size: 1.8em, weight: \"bold\", {})\n#v(0.6em)\n", lit(self.theme.heading_family), lit(field(node, "title").unwrap_or("Memorandum"))).ok();
                self.out.push_str("#grid(columns: (auto, 1fr), column-gutter: 1.2em, row-gutter: 0.55em");
                for (key, name) in [("to", "To"), ("from", "From"), ("cc", "Cc"), ("date", "Date"), ("subject", "Subject")] {
                    if let Some(v) = field(node, key) {
                        write!(self.out, ", strong({}), {}", lit(&format!("{name}:")), text(v)).ok();
                    }
                }
                write!(self.out, ")\n#v(0.6em)\n#line(length: 100%, stroke: 0.8pt + {})]{label}\n\n", color(self.theme.surface.ink)).ok();
            }
            "signature" => {
                let signers = items(node, "signers");
                let date_line = node.get("dateLine").and_then(Value::as_bool).unwrap_or(false);
                if let Some(t) = field(node, "title") {
                    write!(self.out, "#block(below: 1em, {})\n", lit(t)).ok();
                }
                let stacked = variant == Some("stacked");
                let columns = if stacked { 1 } else { signers.len().clamp(1, 3) };
                write!(self.out, "#block(breakable: false, above: 1.6em, grid(columns: ({},), column-gutter: 2.5em, row-gutter: 2em", vec!["1fr"; columns].join(", ")).ok();
                for (i, s) in signers.iter().enumerate() {
                    let image = match field(s, "image").and_then(data_url) {
                        Some((bytes, ext)) => {
                            let h = blake3::hash(&bytes).to_hex();
                            let path = format!("/images/signature-{}-{i}.{ext}", &h[..16]);
                            self.files.push((path.clone(), typst::foundations::Bytes::new(bytes)));
                            format!("image({}, height: 3em, fit: \"contain\")", lit(&path))
                        }
                        None => "v(3em)".into(),
                    };
                    write!(
                        self.out,
                        ", block(width: {})[#{image}\n#line(length: 100%, stroke: 0.6pt + {})\n#strong({})#linebreak()#text(size: 0.9em, fill: {muted}, {}){}]",
                        if stacked { "60%" } else { "100%" },
                        color(self.theme.surface.ink),
                        lit(field(s, "name").unwrap_or("")),
                        lit(field(s, "role").unwrap_or("")),
                        if date_line { format!("#v(1.6em)#line(length: 60%, stroke: 0.6pt + {})#text(size: 0.85em, fill: {muted}, \"Date\")", color(self.theme.surface.ink)) } else { String::new() }
                    )
                    .ok();
                }
                write!(self.out, ")){label}\n\n").ok();
            }
            "resume" => self.resume(node, &label),
            "invoice" => self.invoice(node, &label),
            // A page of its own, set as the cover setting is; the page call starts and ends a page, so it sits wherever the block does.
            "cover" => crate::convert::cover(self, node, "", false),
            _ => self.diag("entry-unknown", format!("Unknown record kind {kind}."), Some(node)),
        }
    }

    fn resume(&mut self, node: &Value, label: &str) {
        let ink = color(self.theme.surface.ink);
        self.out.push_str("#block(width: 100%)[#set par(spacing: 0.5em, leading: 0.5em)\n");
        write!(self.out, "#align(center)[#text(size: 2.2em, weight: \"bold\", {})", lit(field(node, "name").unwrap_or(""))).ok();
        let links = items(node, "links");
        if !links.is_empty() {
            self.out.push_str("#linebreak()#text(size: 0.95em)[");
            for (i, l) in links.iter().enumerate() {
                if i > 0 {
                    self.out.push_str("#h(0.4em)#\"|\"#h(0.4em)");
                }
                let text = lit(field(l, "label").unwrap_or(""));
                match field(l, "url").filter(|u| u.starts_with("http") || u.starts_with("mailto:")) {
                    Some(url) => write!(self.out, "#link({}, underline({text}))", lit(url)).ok(),
                    None => write!(self.out, "#{text}").ok(),
                };
            }
            self.out.push(']');
        }
        self.out.push_str("]\n");
        for section in items(node, "sections") {
            if let Some(t) = field(section, "title") {
                write!(self.out, "#v(0.5em)#block(width: 100%, stroke: (bottom: 0.6pt + {ink}), inset: (bottom: 0.2em), below: 0.5em, smallcaps(text(size: 1.2em, {})))\n", lit(t)).ok();
            }
            for e in items(section, "entries") {
                let mut title = format!("strong({})", lit(field(e, "title").unwrap_or("")));
                if let Some(tags) = field(e, "tags") {
                    title = format!("[#{title} #\"|\" #emph({})]", lit(tags));
                }
                write!(self.out, "#grid(columns: (1fr, auto), row-gutter: 0.35em, {title}, {}", lit(field(e, "titleRight").unwrap_or(""))).ok();
                if field(e, "subtitle").is_some() || field(e, "subtitleRight").is_some() {
                    write!(self.out, ", emph({}), emph(text(size: 0.92em, {}))", lit(field(e, "subtitle").unwrap_or("")), lit(field(e, "subtitleRight").unwrap_or(""))).ok();
                }
                self.out.push_str(")\n");
                let bullets: Vec<&str> = items(e, "bullets").iter().filter_map(Value::as_str).map(str::trim).filter(|b| !b.is_empty()).collect();
                if !bullets.is_empty() {
                    self.out.push_str("#list(tight: true, spacing: 0.35em");
                    for b in bullets {
                        write!(self.out, ", {}", text(b)).ok();
                    }
                    self.out.push_str(")\n");
                }
                self.out.push_str("#v(0.3em)\n");
            }
            for line in items(section, "lines") {
                write!(self.out, "#block(below: 0.3em)[#strong({}): #{}]\n", lit(field(line, "label").unwrap_or("")), lit(field(line, "value").unwrap_or(""))).ok();
            }
        }
        write!(self.out, "]{label}\n\n").ok();
    }

    fn invoice(&mut self, node: &Value, label: &str) {
        let currency = node.get("currency").and_then(Value::as_str).unwrap_or("$");
        let muted = color(self.theme.surface.muted);
        let ink = color(self.theme.surface.ink);
        self.out.push_str("#block(width: 100%)[");
        write!(self.out, "#grid(columns: (1fr, auto), text(size: 2em, weight: \"bold\", fill: {}, {})", color(&self.theme.accent), lit(field(node, "title").unwrap_or("Invoice"))).ok();
        self.out.push_str(", align(right, grid(columns: 2, column-gutter: 0.8em, row-gutter: 0.4em, align: (right, left)");
        for (key, name) in [("number", "Invoice no."), ("issued", "Issued"), ("due", "Due")] {
            if let Some(v) = field(node, key) {
                write!(self.out, ", text(fill: {muted}, {}), {}", lit(name), lit(v)).ok();
            }
        }
        self.out.push_str(")))\n#v(1.5em)\n");
        write!(self.out, "#grid(columns: (1fr, 1fr), column-gutter: 2em, [#text(size: 0.85em, fill: {muted}, \"From\")#linebreak()#{}], [#text(size: 0.85em, fill: {muted}, \"Billed to\")#linebreak()#{}])\n#v(1.5em)\n", text(field(node, "from").unwrap_or("")), text(field(node, "billTo").unwrap_or(""))).ok();
        let mut subtotal = 0.0;
        write!(
            self.out,
            "#table(columns: (1fr, auto, auto, auto), stroke: (x, y) => (bottom: if y == 0 {{ 0.8pt + {ink} }} else {{ 0.4pt + {} }}), inset: (x: 0.4em, y: 0.5em), align: (left, right, right, right), table.header(strong(\"Description\"), strong(\"Qty\"), strong(\"Unit price\"), strong(\"Amount\"))",
            color(self.theme.surface.rule)
        )
        .ok();
        for item in items(node, "items") {
            let description = field(item, "description").unwrap_or("");
            let quantity = field(item, "quantity").unwrap_or("");
            let price = field(item, "price").unwrap_or("");
            if description.is_empty() && quantity.is_empty() && price.is_empty() {
                continue;
            }
            let amount = match (number(quantity).or(Some(1.0).filter(|_| quantity.is_empty())), number(price)) {
                (Some(q), Some(p)) => {
                    subtotal += q * p;
                    money(currency, q * p)
                }
                _ => String::new(),
            };
            write!(self.out, ", {}, {}, {}, {}", text(description), lit(quantity), lit(&number(price).map(|p| money(currency, p)).unwrap_or_else(|| price.into())), lit(&amount)).ok();
        }
        self.out.push_str(")\n");
        let tax_rate = field(node, "taxRate").and_then(number).filter(|r| *r != 0.0);
        let tax = tax_rate.map(|r| subtotal * r / 100.0).unwrap_or(0.0);
        self.out.push_str("#align(right, grid(columns: 2, column-gutter: 1.5em, row-gutter: 0.5em, align: right");
        write!(self.out, ", text(fill: {muted}, \"Subtotal\"), {}", lit(&money(currency, subtotal))).ok();
        if let Some(r) = tax_rate {
            write!(self.out, ", text(fill: {muted}, {}), {}", lit(&format!("Tax ({r}%)")), lit(&money(currency, tax))).ok();
        }
        write!(self.out, ", strong(\"Total\"), strong({})))\n", lit(&money(currency, subtotal + tax))).ok();
        if let Some(n) = field(node, "notes") {
            write!(self.out, "#v(2em)\n#text(size: 0.9em, fill: {muted}, {})\n", text(n)).ok();
        }
        write!(self.out, "]{label}\n\n").ok();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_money() {
        assert_eq!(money("$", 2400.0), "$2,400.00");
        assert_eq!(money("€", 1234567.891), "€1,234,567.89");
        assert_eq!(money("$", 0.5), "$0.50");
        assert_eq!(number("2,400.50"), Some(2400.5));
    }
}
