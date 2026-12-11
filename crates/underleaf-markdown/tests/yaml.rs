use serde_json::Value;
use underleaf_markdown::front_matter::{front_matter_yaml, parse_front_matter};

#[test]
fn yaml_matches_typescript() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("yaml.json")).unwrap();
    let mut failures = vec![];
    for case in &cases {
        let parsed = parse_front_matter(case.get("frontMatter"));
        let want_parsed = case.get("parsed").filter(|v| !v.is_null());
        if parsed.as_ref().map(|m| Value::Object(m.clone())).as_ref() != want_parsed {
            failures.push(format!("{} parsed: {:?} vs {:?}", case["name"], parsed, want_parsed));
        }
        let number = case.get("numberSections").and_then(Value::as_bool);
        for (quoted, key) in [(false, "plain"), (true, "quoted")] {
            let got = front_matter_yaml(parsed.as_ref(), number, case.get("coverPage"), case.get("maxPages"), quoted);
            if got != case[key].as_str().unwrap() {
                failures.push(format!("{} {key}:\n got: {got}\nwant: {}", case["name"], case[key].as_str().unwrap()));
            }
        }
    }
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}
