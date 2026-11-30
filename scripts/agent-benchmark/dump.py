#!/usr/bin/env python3
"""Print a Codex run's tool calls and results: python3 dump.py runs/<name>/<phase>.jsonl [chars]"""
import json, sys
n = int(sys.argv[2]) if len(sys.argv) > 2 else 600
for l in open(sys.argv[1]):
    try: e = json.loads(l)
    except Exception: continue
    if e.get("type") != "item.completed": continue
    it = e["item"]
    if it["type"] == "mcp_tool_call":
        print("MCP", it["tool"], json.dumps(it.get("arguments"))[:n])
        r = it.get("result") or {}
        txt = (r.get("content") or [{}])[0].get("text", "") if r else json.dumps(it.get("error"))
        print("  ->", txt[:n])
    elif it["type"] == "command_execution": print("SH", it["command"][:200], it.get("exit_code"))
    elif it["type"] == "agent_message": print("SAY", it["text"][:300])
