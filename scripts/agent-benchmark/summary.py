#!/usr/bin/env python3
"""Aggregate runs: python3 summary.py label=run1,run2 label2=run3,..."""
import sys, statistics, json
from metrics import parse, pdf_quality, pdf_ok, run_doc, RUNS
rows = []
for arg in sys.argv[1:]:
    label, names = arg.split("=")
    for ph in ["write", "edit"]:
        vals = {k: [] for k in ["turns", "tool_calls", "error_results", "duration_s", "input_tokens", "output_tokens", "cost_usd", "builds", "writes", "tool_output_chars"]}
        ok = 0; n = 0
        for name in names.split(","):
            log = RUNS / name / f"{ph}.jsonl"
            if not log.exists(): continue
            doc = run_doc(RUNS / name)
            m, _, _ = parse(log); q = pdf_quality(RUNS / name / f"{doc}-{ph}.pdf", doc, ph); n += 1
            for k in vals: vals[k].append(m.get(k, 0))
            ok += pdf_ok(q)
        med = {k: statistics.median(v) for k, v in vals.items() if v}
        rows.append((label, ph, n, ok, med))
print(f"{'condition':12} {'phase':6} {'n':>2} {'pdfOK':>5} {'turns':>6} {'calls':>6} {'errors':>6} {'time s':>7} {'in tok':>9} {'out tok':>8} {'tool out':>9} {'cost $':>7}")
for label, ph, n, ok, m in rows:
    print(f"{label:12} {ph:6} {n:>2} {ok:>5} {m['turns']:>6} {m['tool_calls']:>6} {m['error_results']:>6} {m['duration_s']:>7} {int(m['input_tokens']):>9} {int(m['output_tokens']):>8} {int(m['tool_output_chars']):>9} {m['cost_usd']:>7.3f}")
