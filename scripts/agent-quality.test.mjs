import assert from "node:assert/strict"
import { test } from "node:test"
import { regressions, summarize, SUITE_VERSION } from "./agent-quality/run.mjs"
import { claude, codex, gemini } from "./agent-quality/providers.mjs"

test("successful tasks earn an efficiency point and release scores cannot fall", () => {
  const run = { provider: "Claude", model: "fixture", failedCalls: 0, success: true, broken: false }
  const results = [
    { ...run, task: "report-with-charts", calls: 2 },
    { ...run, task: "fix-table", calls: 2 },
  ]
  const report = { suiteVersion: SUITE_VERSION, totals: summarize(results) }
  assert.equal(report.totals.Claude.score, 6)
  assert.deepEqual(regressions(report), [])

  results[1].calls = 3
  const slower = { suiteVersion: SUITE_VERSION, totals: summarize(results) }
  assert.deepEqual(regressions(slower, report), ["Claude scored 5, down from 6."])

  results[1].success = false
  results[1].broken = true
  assert.deepEqual(regressions({ ...report, totals: summarize(results) }), [
    "Claude passed 1 of 2 tasks.", "Claude produced 1 broken output(s).",
  ])
})

test("all three APIs receive the real schema and round-trip a tool result", async (t) => {
  const tools = [{ name: "underleaf_read", description: "Read a document", inputSchema: { type: "object" } }]
  const input = { action: "document_read" }
  const result = { id: "call_1", name: "underleaf_read", text: "Markdown from Underleaf", error: false }

  for (const scenario of [
    {
      name: "Claude", connect: claude,
      call: { content: [{ type: "tool_use", name: result.name, id: result.id, input }] },
      end: { content: [{ type: "text", text: "Done" }] },
      schema: (body) => body.tools[0].input_schema,
      output: (body) => body.messages.at(-1).content[0].content,
    },
    {
      name: "Codex", connect: codex,
      call: { output: [{ type: "function_call", call_id: result.id, name: result.name, arguments: JSON.stringify(input) }] },
      end: { output: [{ type: "message", content: [{ type: "output_text", text: "Done" }] }] },
      schema: (body) => body.tools[0].parameters,
      output: (body) => body.input.at(-1).output,
    },
    {
      name: "Gemini", connect: gemini,
      call: { candidates: [{ content: { role: "model", parts: [{ functionCall: { id: result.id, name: result.name, args: input }, thoughtSignature: "keep" }] } }] },
      end: { candidates: [{ content: { role: "model", parts: [{ text: "Done" }] } }] },
      schema: (body) => body.tools[0].functionDeclarations[0].parametersJsonSchema,
      output: (body) => {
        assert.equal(body.contents.at(-2).parts[0].thoughtSignature, "keep")
        return body.contents.at(-1).parts[0].functionResponse.response.text
      },
    },
  ]) {
    await t.test(scenario.name, async (caseTest) => {
      let requests = 0
      caseTest.mock.method(globalThis, "fetch", async (_url, { body }) => {
        const payload = JSON.parse(body)
        assert.deepEqual(scenario.schema(payload), tools[0].inputSchema)
        if (requests++ === 0) return Response.json(scenario.call)
        assert.equal(scenario.output(payload), result.text)
        return Response.json(scenario.end)
      })
      const next = scenario.connect("fixture", "fixture", "Instructions", "Read the document", tools)
      const step = await next()
      assert.deepEqual(step.calls, [{ id: result.id, name: result.name, input }])
      step.appendResults([result])
      assert.equal((await next()).text, "Done")
    })
  }
})
