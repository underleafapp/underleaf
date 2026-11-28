#!/usr/bin/env python3
"""Summarise runs/<name>/<phase>.jsonl into metrics."""
import json, os, re, sys, pathlib, subprocess, collections
BENCH = pathlib.Path(__file__).resolve().parent
RUNS = pathlib.Path(os.environ.get("BENCH_RUNS", BENCH / "runs"))

def parse(log):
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
                        bad = c.get("is_error") or re.search(r"^! |LaTeX Error|Undefined control|Emergency stop|undefined references|Reference .* undefined|\"ok\":\s*false|\"error\"|INVALID|STALE_REVISION|VALIDATION", txt, re.M)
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

def pdf_quality(pdf, doc="report", phase="write"):
    if not pathlib.Path(pdf).exists(): return {"pdf": 0}
    txt = subprocess.run(["pdftotext", pdf, "-"], capture_output=True, text=True).stdout
    flat = " ".join(txt.split()).lower()
    pages = subprocess.run(["pdfinfo", pdf], capture_output=True, text=True).stdout
    pg = int(re.search(r"Pages:\s+(\d+)", pages).group(1)) if "Pages" in pages else 0
    want = WANT[doc][phase]
    q = {"pdf": 1, "pages": pg, "unresolved_??": txt.count("??") + txt.count("[?]"),
         "elements_found": sum(1 for w in want if w.lower() in flat), "elements_wanted": len(want)}
    if doc == "resume" and phase == "edit": q["gpa_removed"] = int("gpa" not in flat)
    if doc in MAX_PAGES: q["fits_pages"] = int(pg <= MAX_PAGES[doc])
    return q

def pdf_ok(q):
    return int(q.get("pdf") == 1 and q.get("unresolved_??", 1) == 0 and q.get("fits_pages", 1) == 1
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
