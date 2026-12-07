use serde_json::Value;
use underleaf_document::function_expression::compile_expression;

#[test]
fn expressions_match_typescript() {
    let doc: Value = serde_json::from_str(include_str!("expressions.json")).unwrap();
    let xs: Vec<f64> = doc["xs"].as_array().unwrap().iter().map(|v| v.as_f64().unwrap()).collect();
    let mut failures = Vec::new();
    for case in doc["cases"].as_array().unwrap() {
        let source = case["source"].as_str().unwrap();
        match (compile_expression(source), case["ok"].as_bool().unwrap()) {
            (Err(e), false) => {
                if e != case["error"].as_str().unwrap() {
                    failures.push(format!("{source:?}: error {e:?} vs {}", case["error"]));
                }
            }
            (Ok(c), true) => {
                for (x, want) in xs.iter().zip(case["values"].as_array().unwrap()) {
                    let got = c.eval(*x);
                    let ok = match want {
                        Value::String(s) if s == "NaN" => got.is_nan(),
                        Value::String(s) if s == "Inf" => got == f64::INFINITY,
                        Value::String(s) if s == "-Inf" => got == f64::NEG_INFINITY,
                        v => (got - v.as_f64().unwrap()).abs() <= 1e-9 * v.as_f64().unwrap().abs().max(1.0),
                    };
                    if !ok {
                        failures.push(format!("{source:?} at {x}: {got} vs {want}"));
                    }
                }
            }
            (Ok(_), false) => failures.push(format!("{source:?}: rust accepted, ts: {}", case["error"])),
            (Err(e), true) => failures.push(format!("{source:?}: rust rejected {e:?}")),
        }
    }
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}
