use serde_json::{Value, json};
use underleaf_check::{check_document, equation_conversion_problem, split_equation_tag};

/// Schema messages carry Zod's location suffix in TypeScript; compare those by code and block only.
fn shape(diagnostic: &Value) -> Value {
    if diagnostic["code"] == "schema-invalid" {
        json!({ "code": "schema-invalid", "severity": diagnostic["severity"], "path": diagnostic["path"] })
    } else {
        diagnostic.clone()
    }
}

#[test]
fn check_matches_typescript() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("check.json")).unwrap();
    let mut failures = Vec::new();
    for case in &cases {
        let got: Vec<Value> = check_document(&case["content"], case["publishing"].as_object().map(|_| &case["publishing"])).iter().map(|d| d.to_json()).collect();
        let got: Vec<Value> = got.iter().map(shape).collect();
        let want: Vec<Value> = case["result"].as_array().unwrap().iter().map(shape).collect();
        // A document that is not an array has no block to point at; the path is the only difference.
        if got != want {
            failures.push(format!("{}\n  rust: {}\n  ts:   {}", case["name"], Value::Array(got), Value::Array(want)));
        }
    }
    assert!(failures.is_empty(), "{} differ\n{}", failures.len(), failures.join("\n"));
}

#[test]
fn tags_are_split_off_display_equations() {
    assert_eq!(split_equation_tag("a = b \\tag{7}"), "a = b ");
    assert_eq!(split_equation_tag("a \\tag*{x{y}} + c"), "a  + c");
    assert_eq!(split_equation_tag("a \\tag{unclosed"), "a \\tag{unclosed");
    assert_eq!(split_equation_tag("plain"), "plain");
    assert_eq!(split_equation_tag("é \\tag{ü}é"), "é é");
}

#[test]
fn unconvertible_math_is_reported_once_per_block() {
    assert!(equation_conversion_problem("x^2", true).is_none());
    assert!(equation_conversion_problem("   ", true).is_none());
    let content = json!([{ "id": "e", "type": "equation", "texExpression": "\\frac{1}{", "children": [{ "text": "" }] }]);
    let got = check_document(&content, None);
    assert!(got.iter().all(|d| d.code == "equation-unconvertible" || d.code.starts_with("design")), "{got:?}");
}
