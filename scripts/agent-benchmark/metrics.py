#!/usr/bin/env python3
"""Summarise runs/<name>/<phase>.jsonl into metrics."""
import json, os, re, sys, pathlib, subprocess, collections
BENCH = pathlib.Path(__file__).resolve().parent
RUNS = pathlib.Path(os.environ.get("BENCH_RUNS", BENCH / "runs"))

ERR_RE = r"^! |LaTeX Error|Undefined control|Emergency stop|undefined references|Reference .* undefined|\"ok\":\s*false|\"error\"|INVALID|STALE_REVISION|VALIDATION"

TEX_ERR_RE = r"^! |LaTeX Error|Undefined control|Emergency stop|Warning: Reference .* undefined|Warning: Citation .* undefined"
LIGATURES = {"\ufb00": "ff", "\ufb01": "fi", "\ufb02": "fl", "\ufb03": "ffi", "\ufb04": "ffl"}

def parse(log):
    for line in open(log):
        if '"thread.started"' in line: return parse_codex(log)
    return parse_claude(log)

def parse_codex(log):
    """`codex exec --json`: items (mcp_tool_call, command_execution, agent_message) and turn.completed usage."""
    m = collections.Counter(); tools = collections.Counter(); errs = []
    for line in open(log):
        try: ev = json.loads(line)
        except Exception: continue
        t = ev.get("type")
        if t == "turn.completed":
            u = ev.get("usage", {})
            m["input_tokens"] += u.get("input_tokens", 0); m["cached_input_tokens"] += u.get("cached_input_tokens", 0)
            m["output_tokens"] += u.get("output_tokens", 0) + u.get("reasoning_output_tokens", 0)
        elif t == "turn.failed" or t == "error":
            m["is_error"] = 1
        if t != "item.completed": continue
        it = ev.get("item", {})
        kind = it.get("type")
        if kind == "agent_message": m["messages"] += 1; continue
        if kind == "reasoning": m["reasoning_items"] += 1; continue
        if kind == "mcp_tool_call":
            inp = it.get("arguments") or {}
            key = f"{it.get('tool')}:{inp.get('action', '') if isinstance(inp, dict) else ''}"
            out = json.dumps(it.get("result")) + json.dumps(it.get("error"))
            bad = it.get("status") == "failed" or it.get("error") or (it.get("result") or {}).get("isError") or re.search(ERR_RE, out, re.M)
        elif kind == "command_execution":
            cmd = it.get("command", ""); inp = {"command": cmd}
            words = [w for w in re.split(r"[\s'\"]+", cmd) if w and w not in ("/bin/zsh", "/bin/bash", "-lc", "-c", "bash", "zsh")]
            key = "shell:" + (words[0] if words else "")
            out = it.get("aggregated_output", "")
            # Shell output is only an error by exit code or a TeX failure, not by JSON it happens to print.
            bad = (it.get("exit_code") not in (0, None)) or re.search(TEX_ERR_RE, out, re.M)
        else:
            continue
        tools[key] += 1
        m["tool_input_chars"] += len(json.dumps(inp)); m["tool_output_chars"] += len(out)
        if bad:
            m["error_results"] += 1; errs.append((key, out[:300].replace("\n", " ")))
    # Codex reports no turn count: one model step per tool call, plus the final answer.
    m["turns"] = sum(tools.values()) + 1
    m["tool_calls"] = sum(tools.values())
    m["builds"] = sum(v for k, v in tools.items() if re.match(r"shell:(pdflatex|latexmk|xelatex|lualatex)|underleaf_render", k))
    m["writes"] = sum(v for k, v in tools.items() if re.match(r"underleaf_(document:create|apply)", k))
    m["cost_usd"] = 0
    wall = pathlib.Path(log).with_suffix(".wall")
    if wall.exists(): m["duration_s"] = float(wall.read_text())
    return m, tools, errs

def parse_claude(log):
    m = collections.Counter(); tools = collections.Counter(); errs = []
    calls = {}
    result = None
    for line in open(log):
        try: ev = json.loads(line)
        except Exception: continue
        t = ev.get("type")
        if t == "assistant":
            for c in ev["message"].get("content", []):
                if c.get("type") == "tool_use":
                    name = c["name"]; inp = c.get("input", {})
                    key = name
                    if name.startswith("mcp__underleaf__"):
                        key = name.replace("mcp__underleaf__", "") + ":" + str(inp.get("action", ""))
                    elif name == "Bash":
                        key = "Bash:" + inp.get("command", "").split()[0] if inp.get("command") else "Bash"
                    tools[key] += 1; calls[c["id"]] = (key, inp)
                    m["tool_input_chars"] += len(json.dumps(inp))
        elif t == "user":
            content = ev["message"].get("content", [])
            if isinstance(content, list):
                for c in content:
                    if c.get("type") == "tool_result":
                        txt = c.get("content")
                        txt = txt if isinstance(txt, str) else json.dumps(txt)
                        m["tool_output_chars"] += len(txt)
                        key = calls.get(c.get("tool_use_id"), ("?", {}))[0]
                        bad = c.get("is_error") or re.search(ERR_RE, txt, re.M)
                        if bad:
                            m["error_results"] += 1
                            errs.append((key, txt[:300].replace("\n", " ")))
        elif t == "result":
            result = ev
    if result:
        u = result.get("usage", {})
        m["turns"] = result.get("num_turns", 0)
        m["cost_usd"] = round(result.get("total_cost_usd", 0), 4)
        m["duration_s"] = round(result.get("duration_ms", 0) / 1000, 1)
        m["input_tokens"] = u.get("input_tokens", 0) + u.get("cache_creation_input_tokens", 0) + u.get("cache_read_input_tokens", 0)
        m["output_tokens"] = u.get("output_tokens", 0)
        m["is_error"] = int(bool(result.get("is_error")))
    m["tool_calls"] = sum(tools.values())
    m["builds"] = sum(v for k, v in tools.items() if re.match(r"Bash:(pdflatex|latexmk|xelatex|lualatex)|render:|underleaf_render", k))
    return m, tools, errs

# Strings each finished PDF must contain (for the edit pass, the edited values).
WANT = {
    "report": {
        "write": ["Platform Reliability Report", "Table 1", "Table 2", "Figure 1", "Figure 2", "Figure 3", "Figure 4", "Key takeaway", "Driver app", "Postmortem"],
        "edit": ["Q3 2026 (final)", "Search", "Communicate", "status page", "29 minutes", "Table 1", "Table 2", "Figure 4"],
    },
    "paper": {
        "write": ["Sparse Routing for Small Language Models", "Mei Lin", "Halden Institute", "Definition", "Lemma", "Proof", "Table 1", "Figure 1", "Figure 2", "Code is available on request", "Conditional computation is the key", "def route", "speed-up", "Release the code", "Switch Transformers", "Outrageously Large"],
        "edit": ["18.7", "MoE-16", "Expert 3", "GShard", "Ana Costa", "Corollary", "Doubling capacity"],
    },
    "resume": {
        "write": ["Jordan Alvarez", "Northwind Logistics", "Copperline Payments", "Tidewater Analytics", "University of Texas", "pgshift", "Kubernetes"],
        "edit": ["reliability roadmap", "Mar 2022", "Backend Contractor", "Dec 2018", "Rust"],
    },
}
MAX_PAGES = {"resume": 1}

def run_doc(d):
    """Which brief a run used (run.py writes it to <run>/doc)."""
    p = pathlib.Path(d) / "doc"
    return p.read_text().strip() if p.exists() else "report"

def pdf_text(pdf):
    """(text, pages) with poppler if installed, else pypdf."""
    import shutil
    if shutil.which("pdftotext"):
        txt = subprocess.run(["pdftotext", pdf, "-"], capture_output=True, text=True).stdout
        info = subprocess.run(["pdfinfo", pdf], capture_output=True, text=True).stdout
        return txt, int(re.search(r"Pages:\s+(\d+)", info).group(1)) if "Pages" in info else 0
    import pypdf
    r = pypdf.PdfReader(str(pdf))
    return "\n".join((pg.extract_text() or "") for pg in r.pages), len(r.pages)

def pdf_quality(pdf, doc="report", phase="write"):
    if not pathlib.Path(pdf).exists(): return {"pdf": 0}
    txt, pg = pdf_text(pdf)
    for lig, plain in LIGATURES.items(): txt = txt.replace(lig, plain)
    flat = " ".join(txt.split()).lower()
    want = WANT[doc][phase]
    q = {"pdf": 1, "pages": pg, "unresolved_??": txt.count("??") + txt.count("[?]"),
         "elements_found": sum(1 for w in want if w.lower() in flat), "elements_wanted": len(want)}
    # Silent defects: output a reader would see as broken, whatever the agent reported.
    lines = [" ".join(l.split()) for l in txt.splitlines()]
    q["defects"] = (
        sum(1 for l in lines if re.match(r"^(\d+(?:\.\d+)*)\s+\1\.?\s+\S", l))                      # "1 1 Introduction"
        + len(re.findall(r"\b(Figure|Table|Equation|Section|Lemma|Theorem)\s+\1\b", flat, re.I))        # "Table Table 1"
        + len(re.findall(r"∎\s*∎|∎[^∎]{0,40}∎", txt.replace("\n", " ")))                                     # two QED marks
    )
    if doc == "resume" and phase == "edit": q["gpa_removed"] = int("gpa" not in flat)
    if doc in MAX_PAGES: q["fits_pages"] = int(pg <= MAX_PAGES[doc])
    return q

def pdf_ok(q):
    return int(q.get("pdf") == 1 and q.get("unresolved_??", 1) == 0 and q.get("defects", 0) == 0 and q.get("fits_pages", 1) == 1
               and q.get("gpa_removed", 1) == 1 and q.get("elements_found") == q.get("elements_wanted"))

if __name__ == "__main__":
    for name in sys.argv[1:]:
        d = RUNS / name
        doc = run_doc(d)
        for ph in ["write", "edit"]:
            log = d / f"{ph}.jsonl"
            if not log.exists(): continue
            m, tools, errs = parse(log)
            q = pdf_quality(d / f"{doc}-{ph}.pdf", doc, ph)
            print(f"== {name} ({doc}) {ph}: {dict(m)} {q}")
            print("   tools:", dict(tools))
            for e in errs[:8]: print("   ERR", e)
