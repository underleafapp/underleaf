use serde_json::Value;
use underleaf_agents::inline_ai::*;

fn golden() -> Value {
    serde_json::from_str(include_str!("inline-ai.json")).unwrap()
}

fn s(v: &Value) -> &str {
    v.as_str().unwrap()
}

#[test]
fn sanitizers_and_json_match_typescript() {
    let g = golden();
    for e in g["math"].as_array().unwrap() {
        assert_eq!(sanitize_math_result(s(&e["input"])), s(&e["output"]), "math {}", e["input"]);
    }
    for e in g["mermaid"].as_array().unwrap() {
        assert_eq!(sanitize_mermaid_result(s(&e["input"])), s(&e["output"]), "mermaid {}", e["input"]);
    }
    for e in g["json"].as_array().unwrap() {
        assert_eq!(extract_json(s(&e["input"])).unwrap_or(Value::Null), e["output"], "json {}", e["input"]);
    }
}

#[test]
fn structured_answers_match_typescript() {
    let g = golden();
    for (key, context) in [("table", "table"), ("chart", "chart")] {
        for e in g[key].as_array().unwrap() {
            let got = match parse_structured_output(context, s(&e["input"])) {
                Ok(data) => serde_json::json!({ "ok": true, "data": data }),
                Err(error) => serde_json::json!({ "ok": false, "error": error }),
            };
            assert_eq!(got, e["output"], "{key} {}", e["input"]);
        }
    }
}

#[test]
fn prompts_and_runs_match_typescript() {
    let g = golden();
    let p = g["prompt"].as_array().unwrap();
    assert_eq!(inline_ai_prompt("Do it", "Body"), s(&p[0]));
    assert_eq!(inline_ai_prompt("Do it", ""), s(&p[1]));
    for run in g["runs"].as_array().unwrap() {
        let r = &run["request"];
        let request = InlineAiRequest {
            text: r["text"].as_str().map(String::from),
            action: s(&r["action"]).to_string(),
            prompt: r["prompt"].as_str().map(String::from),
            context: r["context"].as_str().map(String::from),
        };
        let answers: Vec<String> = run["answers"].as_array().unwrap().iter().map(|a| s(a).to_string()).collect();
        let mut prompts = vec![];
        let outcome = run_inline_ai(&request, |prompt| {
            prompts.push(prompt.to_string());
            Ok(answers[prompts.len().min(answers.len()) - 1].clone())
        });
        let expected_prompts: Vec<&str> = run["prompts"].as_array().unwrap().iter().map(s).collect();
        assert_eq!(prompts, expected_prompts, "prompts {r}");
        match outcome {
            Ok(out) => {
                assert_eq!(out.result, s(&run["output"]["result"]), "{r}");
                assert_eq!(out.data, run["output"].get("data").cloned(), "{r}");
            }
            Err(e) => {
                assert_eq!(e.message, s(&run["error"]), "{r}");
                assert_eq!(e.status as u64, run["status"].as_u64().unwrap(), "{r}");
            }
        }
    }
}
