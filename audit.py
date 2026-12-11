#!/usr/bin/env python3
"""Audit Codex transcripts: which instruction docs and skills each run opened, and any
path outside its own workspace. Usage: audit.py <results-dir> <sealed-plan.json> > audit.json"""
import json, re, sys, pathlib

res = pathlib.Path(sys.argv[1])
plan = {p["run"]: p for p in json.load(open(sys.argv[2]))}
DOC = re.compile(r"(?<![\w/.-])((?:\.?[\w.-]+/)*[\w.-]+\.md)\b")
ABS = re.compile(r"(?<![\w.])(/(?:Users|tmp|private|var|home|etc|opt|Library|Volumes)[^\s'\"|;)]*)")
SKILL = re.compile(r"\.agents/skills/([\w-]+)|\.claude/skills/([\w-]+)")
out = {}
for run, p in sorted(plan.items()):
    t = res / run / "transcript.jsonl"
    if not t.exists():
        continue
    cmds, docs, skills, outside, edits, nmsg, collab = [], set(), set(), set(), set(), 0, 0
    ws = None
    for line in t.read_text(errors="replace").splitlines():
        try:
            e = json.loads(line)
        except Exception:
            continue
        item = e.get("item") or {}
        kind = item.get("type") or item.get("item_type")
        if e.get("type") != "item.completed":
            continue
        if kind == "command_execution":
            c = item.get("command", "")
            cmds.append(c)
            for m in DOC.finditer(c):
                docs.add(m.group(1).lstrip("./"))
            for m in SKILL.finditer(c):
                skills.add(m.group(1) or m.group(2))
            for m in ABS.finditer(c):
                path = m.group(1)
                if ws is None and "/ulx-work/runs/" in path:
                    ws = path.split("/ulx-work/runs/")[0] + "/ulx-work/runs/" + path.split("/ulx-work/runs/")[1].split("/")[0]
                if f"/ulx-work/runs/{run}" in path or path.startswith(("/usr/", "/bin/", "/dev/null", "/var/empty")):
                    continue
                outside.add(path)
        elif kind == "file_change":
            for ch in item.get("changes", []):
                edits.add(ch.get("path", ""))
        elif kind == "agent_message":
            nmsg += 1
        elif kind and "collab" in kind:
            collab += 1
    out[run] = {
        "task": p["task"], "cond": p["cond"], "commands": len(cmds),
        "docs_opened": sorted(docs), "skills_opened": sorted(skills),
        "outside_paths": sorted(outside), "subagent_items": collab,
        "edited": len(edits),
    }
json.dump(out, sys.stdout, indent=1)
