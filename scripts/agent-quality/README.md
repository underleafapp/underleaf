# Agent quality on release builds

The Linux x64 release job runs a ten-page report with charts and a targeted table correction through the packaged MCP server. It gives Claude, Codex and Gemini the same prompts, server instructions, guides and tool schemas. The models act through provider APIs, with each tool call going to Underleaf over MCP. The run uses fresh local documents and a separate config directory for each attempt.

The grader checks saved document blocks, Underleaf diagnostics and PDF text by page. A successful task earns two points and one more if it stays within its expected tool-call count. The JSON report records models, task successes, total and failed tool calls, and broken outputs. The release job requires both tasks to pass with each provider and compares each provider's score with the latest published score. Its first passing run sets the baseline for later releases.

Set the repository's `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` and `GEMINI_API_KEY` Actions secrets. Optionally pin other model IDs via the `AGENT_QUALITY_CLAUDE_MODEL`, `AGENT_QUALITY_CODEX_MODEL` and `AGENT_QUALITY_GEMINI_MODEL` repository variables.

Run against a packaged build with Node 24, `pdftotext`, and the same provider keys in your environment.

```sh
node scripts/agent-quality/run.mjs --binary desktop/Underleaf/underleaf-mcp --out test-results/agent-quality.json
```

Pass `--baseline <previous agent-quality.json>` to compare to a published release.
