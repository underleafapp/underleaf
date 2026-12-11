// Records inline AI's prompts, output cleanup and structured-answer checks from the TypeScript source:
//   bun crates/underleaf-agents/tests/gen-inline-ai.ts
import { writeFileSync } from "node:fs"
import { InlineAiError, inlineAiPrompt, runInlineAi, sanitizeMathResult, sanitizeMermaidResult } from "../../../packages/runtime-node/src/agent-host/inline-ai"
import { extractJson, parseStructuredOutput } from "../../../packages/runtime-node/src/agent-host/inline-ai-structured"

const math = ["```latex\n\\frac{a}{b}\n```", "$$x^2$$", "$x$", "\\[ y \\]", "\\( z \\)", "LaTeX: x+1", "Result: $$a$$", "plain", "$a$ and $b$", "  answer: \\frac12  "]
const mermaid = ["flowchart TD\nA-->B", "```mermaid\nflowchart TD\nA-->B\n```\nThis draws a flow.", "```\nA-->B```", "~~~mermaid\ngraph LR\nA-->B\n~~~", "`A-->B`", "  graph TD\nA-->B  "]
const json = ['{"a":1}', '```json\n{"a":1}\n```', 'Here is the table: {"headers":["a"],"rows":[["b"]]} hope it helps', "json: [1,2]", "Result: Table: {\"x\": 2}", "not json at all", "", "{broken", 'prefix {"a":{"b":"}"}} suffix', "[1,2,3] tail"]
const table = [
  '{"headers":["A","B"],"rows":[["1","2"],["3","4"]]}', '{"headers":[],"rows":[]}', '{}', '{"headers":["A","B"],"rows":[["1"]]}', '{"headers":"A"}', '{"headers":[1]}', '{"headers":["A"],"rows":"x"}',
  '{"headers":["A"],"rows":["x"]}', '{"headers":["A"],"rows":[[1]]}', `{"headers":["${"x".repeat(501)}"]}`, `{"headers":["A"],"rows":[["${"y".repeat(501)}"]]}`,
  `{"headers":[${Array.from({ length: 31 }, () => '"h"').join(",")}]}`, `{"rows":[${Array.from({ length: 201 }, () => '["a"]').join(",")}]}`, `{"headers":["A"],"rows":[[${Array.from({ length: 31 }, () => '"c"').join(",")}]]}`,
  '{"rows":[["a","b"],["c"]]}', '{"headers":["  A  "],"rows":[["  x "]]}', '[1]', 'null', '{"headers":null}',
]
const chart = [
  '{"title":"T","labels":["a","b"],"datasets":[{"label":"S","data":[1,2]}]}', '{"labels":["a"],"datasets":[{"label":"","data":[1]}]}', '{"labels":[],"datasets":[{"label":"S","data":[]}]}',
  '{"labels":["a"],"datasets":[]}', '{"labels":"a","datasets":[]}', '{"title":5,"labels":["a"],"datasets":[{"label":"S","data":[1]}]}', `{"title":"${"t".repeat(501)}","labels":["a"],"datasets":[{"label":"S","data":[1]}]}`,
  '{"labels":["a"],"datasets":"x"}', '{"labels":["a"],"datasets":["x"]}', '{"labels":["a"],"datasets":[{"label":3,"data":[1]}]}', '{"labels":["a"],"datasets":[{"label":"S","data":["1"]}]}',
  '{"labels":["a","b"],"datasets":[{"label":"S","data":[1]}]}', '{"labels":["a"],"datasets":[{"label":"S","data":[1e10]}]}', '{"labels":[1],"datasets":[{"label":"S","data":[1]}]}',
  `{"labels":[${Array.from({ length: 51 }, () => '"l"').join(",")}],"datasets":[{"label":"S","data":[1]}]}`, `{"labels":["a"],"datasets":[${Array.from({ length: 11 }, () => '{"label":"S","data":[1]}').join(",")}]}`,
  '{"labels":["a"],"datasets":[{"label":"S","data":[1],"extra":true}],"more":1}',
]
const complete = (answers: string[]) => { const prompts: string[] = []; let i = 0; return { prompts, fn: async (prompt: string) => { prompts.push(prompt); return answers[Math.min(i++, answers.length - 1)] } } }
const runs = [
  { request: { action: "rewrite", text: "Hello world" }, answers: ["  Hi world  "] },
  { request: { action: "grammar", text: "teh", context: "text" }, answers: ["the"] },
  { request: { action: "custom", prompt: "Make it rhyme", text: "roses" }, answers: ["noses"] },
  { request: { action: "custom", prompt: "Draw a flow", context: "mermaid" }, answers: ["```mermaid\nflowchart TD\nA-->B\n```"] },
  { request: { action: "optimize", text: "x=1", context: "code" }, answers: ["```js\nconst x = 1\n```"] },
  { request: { action: "rewrite", text: "x over y", context: "math" }, answers: ["$$\\frac{x}{y}$$"] },
  { request: { action: "rewrite", text: '{"headers":["A"],"rows":[["1"]]}', context: "table" }, answers: ['{"headers":["A"],"rows":[["2"]]}'] },
  { request: { action: "rewrite", text: '{"headers":["A"],"rows":[["1"]]}', context: "table" }, answers: ["nope", '{"headers":["A"],"rows":[["2"]]}'] },
  { request: { action: "rewrite", text: '{"headers":["A"],"rows":[["1"]]}', context: "table" }, answers: ["nope", "still nope"] },
  { request: { action: "rewrite", text: "not json", context: "table" }, answers: ["x"] },
  { request: { action: "rewrite", text: '{"title":"T","labels":["a"],"datasets":[{"label":"S","data":[1]}]}', context: "chart" }, answers: ['{"labels":["a"],"datasets":[{"label":"","data":[3]}]}'] },
  { request: { action: "bogus", text: "x" }, answers: ["x"] },
  { request: { action: "rewrite", text: "   " }, answers: ["x"] },
  { request: { action: "custom" }, answers: ["x"] },
]
const results = []
for (const run of runs) {
  const c = complete(run.answers)
  try { results.push({ ...run, output: await runInlineAi(run.request as never, c.fn, new AbortController().signal), prompts: c.prompts }) }
  catch (error) { results.push({ ...run, error: (error as Error).message, status: error instanceof InlineAiError ? error.status : 0, prompts: c.prompts }) }
}
writeFileSync(new URL("inline-ai.json", import.meta.url), `${JSON.stringify({
  math: math.map((input) => ({ input, output: sanitizeMathResult(input) })),
  mermaid: mermaid.map((input) => ({ input, output: sanitizeMermaidResult(input) })),
  json: json.map((input) => ({ input, output: extractJson(input) })),
  table: table.map((input) => ({ input, output: parseStructuredOutput("table", input) })),
  chart: chart.map((input) => ({ input, output: parseStructuredOutput("chart", input) })),
  prompt: [inlineAiPrompt("Do it", "Body"), inlineAiPrompt("Do it", "")],
  runs: results,
}, null, 2)}\n`)
console.log("recorded")
