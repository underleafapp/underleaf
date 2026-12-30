use serde_json::Value;
use underleaf_agents::commands::*;
use underleaf_agents::models::*;
use underleaf_agents::setup::*;
use underleaf_agents::Agent;

fn golden() -> Value {
    serde_json::from_str(include_str!("agents.json")).unwrap()
}

fn agent(value: &Value) -> Agent {
    Agent::parse(value.as_str().unwrap()).unwrap()
}

fn strings(value: &Value) -> Vec<String> {
    value.as_array().unwrap().iter().map(|v| v.as_str().unwrap().to_string()).collect()
}

#[test]
fn command_lines_match() {
    for case in golden()["arguments"].as_array().unwrap() {
        let input = &case["input"];
        let mcp = McpCommand { command: input["mcp"]["command"].as_str().unwrap().into(), args: strings(&input["mcp"]["args"]) };
        let options = ArgumentOptions { resume: input["resume"].as_str(), model: input["model"].as_str(), effort: input["effort"].as_str() };
        assert_eq!(agent_arguments(agent(&input["agent"]), &mcp, &options), strings(&case["output"]), "{input}");
    }
    for case in golden()["completionArguments"].as_array().unwrap() {
        assert_eq!(completion_arguments(agent(&case["agent"])), strings(&case["output"]));
    }
}

#[test]
fn prompts_match() {
    for case in golden()["prompts"].as_array().unwrap() {
        let request = &case["input"]["request"];
        let selection = request.get("selection").map(|s| Selection { text: s["text"].as_str().unwrap().into(), block_ids: strings(&s["blockIds"]) });
        let output = agent_prompt(request["prompt"].as_str().unwrap(), selection.as_ref(), request.get("resume").is_some(), case["input"]["file"].as_str().unwrap());
        assert_eq!(output, case["output"].as_str().unwrap(), "{request}");
    }
}

#[test]
fn output_lines_become_the_same_events() {
    for (name, kind) in [("claude", Agent::Claude), ("codex", Agent::Codex)] {
        for case in golden()[name].as_array().unwrap() {
            let events = parse_line(kind, case["line"].as_str().unwrap());
            assert_eq!(serde_json::to_value(&events).unwrap(), case["events"], "{}", case["line"]);
        }
    }
    assert!(parse_line(Agent::Claude, "not json").is_empty());
}

#[test]
fn completions_match() {
    for case in golden()["completions"].as_array().unwrap() {
        let result = completion_result(agent(&case["input"]["agent"]), case["input"]["output"].as_str().unwrap(), "Agent");
        match (&result, case.get("output")) {
            (Ok(text), Some(expected)) => assert_eq!(text, expected.as_str().unwrap()),
            (Err(message), None) => assert_eq!(message, case["error"].as_str().unwrap()),
            other => panic!("{other:?} for {case}"),
        }
    }
}

#[test]
fn model_names_versions_and_picks_match() {
    for case in golden()["claudeModelNames"].as_array().unwrap() {
        assert_eq!(claude_model_name(case["id"].as_str().unwrap()).map(Value::from).unwrap_or(Value::Null), case["name"]);
    }
    let versions = claude_versions(&serde_json::json!({ "additionalModelCostsCache": { "claude-opus-4-1": {}, "claude-opus-5": {}, "claude-sonnet-4-5": {} }, "additionalModelOptionsCache": [{ "value": "claude-haiku-5-5" }] }));
    let expected: std::collections::HashMap<String, String> = serde_json::from_value(golden()["claudeVersions"].clone()).unwrap();
    assert_eq!(versions, expected);
    let models: Vec<Model> = golden()["models"].as_array().unwrap().iter().map(|m| {
        let efforts = m["efforts"].as_array().unwrap().iter().map(|e| Choice { id: e["id"].as_str().unwrap().into(), label: e["label"].as_str().unwrap().into(), description: "".into(), group: None }).collect();
        Model { choice: Choice { id: m["id"].as_str().unwrap().into(), label: m["label"].as_str().unwrap().into(), description: "".into(), group: None }, efforts: Some(efforts) }
    }).collect();
    for case in golden()["picks"].as_array().unwrap() {
        let (model, effort) = pick_model(&models, case["model"].as_str(), case["effort"].as_str());
        assert_eq!(model.map(Value::from).unwrap_or(Value::Null), case["output"].get("model").cloned().unwrap_or(Value::Null), "{case}");
        assert_eq!(effort.map(Value::from).unwrap_or(Value::Null), case["output"].get("effort").cloned().unwrap_or(Value::Null), "{case}");
    }
}

#[test]
fn install_login_and_links_match() {
    let helpers = |c: &str| Some(format!("/bin/{c}"));
    let none = |_: &str| None;
    for case in golden()["install"].as_array().unwrap() {
        let kind = agent(&case["agent"]);
        let windows = case["platform"] == "win32";
        let with: Vec<Vec<String>> = case["withHelpers"].as_array().unwrap().iter().map(strings).collect();
        let without: Vec<Vec<String>> = case["withoutHelpers"].as_array().unwrap().iter().map(strings).collect();
        assert_eq!(install_commands(kind, windows, Some("/home/p"), &helpers), with, "{case}");
        assert_eq!(install_commands(kind, windows, Some("/home/p"), &none), without, "{case}");
    }
    for case in golden()["login"].as_array().unwrap() {
        assert_eq!(login_command(agent(&case["agent"]), "/bin/x"), strings(&case["output"]));
    }
    for case in golden()["links"].as_array().unwrap() {
        assert_eq!(links_in(case["line"].as_str().unwrap()), strings(&case["output"]));
    }
}

#[test]
fn claude_takes_a_model_and_a_thinking_level() {
    let mcp = McpCommand { command: "m".into(), args: vec![] };
    let args = agent_arguments(Agent::Claude, &mcp, &ArgumentOptions { model: Some("sonnet"), effort: Some("high"), ..Default::default() });
    let at = args.iter().position(|a| a == "--model").unwrap();
    assert_eq!(&args[at..at + 4], ["--model", "sonnet", "--effort", "high"]);
}

#[test]
fn opencode_installs_and_runs_over_acp() {
    use underleaf_agents::setup::install_commands;
    assert_eq!(Agent::parse("opencode"), Some(Agent::OpenCode));
    assert!(Agent::OpenCode.uses_acp());
    let commands = install_commands(Agent::OpenCode, false, Some("/h"), &|_| None);
    assert!(commands[0].join(" ").contains("opencode.ai"));
}

#[test]
fn claude_partial_deltas_stream_without_duplicating_final_text() {
    let mut state = LineStream::default();
    let start = r#"{"type":"stream_event","event":{"type":"message_start"}}"#;
    let delta1 = r#"{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"Hello "}}}"#;
    let delta2 = r#"{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"world"}}}"#;
    let final_msg = r#"{"type":"assistant","message":{"content":[{"type":"text","text":"Hello world"},{"type":"tool_use","id":"t1","name":"mcp__underleaf__underleaf_read","input":{"action":"document_read"}}]}}"#;
    assert!(parse_line_with_state(Agent::Claude, start, &mut state).is_empty());
    assert_eq!(serde_json::to_value(parse_line_with_state(Agent::Claude, delta1, &mut state)).unwrap(), serde_json::json!([{"type": "text", "text": "Hello "}]));
    assert_eq!(serde_json::to_value(parse_line_with_state(Agent::Claude, delta2, &mut state)).unwrap(), serde_json::json!([{"type": "text", "text": "world", "append": true}]));
    assert_eq!(
        serde_json::to_value(parse_line_with_state(Agent::Claude, final_msg, &mut state)).unwrap(),
        serde_json::json!([{"type": "tool", "id": "t1", "name": "underleaf_read", "action": "document_read"}])
    );
    // Without partial events, the full assistant text block is still emitted.
    let no_stream = parse_line_with_state(Agent::Claude, final_msg, &mut state);
    assert_eq!(no_stream.len(), 2);
}
