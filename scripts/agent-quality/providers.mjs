// Native function calling for each provider. Every provider sees the tools
// advertised by the same MCP server, and the runner executes each tool call.
const functionTools = (tools, schemaKey) => tools.map(({ name, description, inputSchema }) => ({
  name, description, [schemaKey]: inputSchema,
}))

const turn = (calls, text, appendResults) => ({ calls, text, appendResults })

function parseArguments(input) {
  try { return JSON.parse(input) } catch { return undefined }
}

async function request(provider, url, headers, body) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetch(url, {
      method: "POST", headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body), signal: AbortSignal.timeout(180_000),
    })
    if (response.ok) return response.json()
    await response.body?.cancel()
    if (attempt === 2 || (response.status !== 429 && response.status < 500)) {
      throw new Error(`${provider} API returned HTTP ${response.status}. Check the configured API key, model and quota.`)
    }
    await new Promise((resolve) => setTimeout(resolve, 2 ** attempt * 1000))
  }
}

export function claude(model, key, instructions, prompt, tools) {
  const messages = [{ role: "user", content: prompt }]
  return async () => {
    const answer = await request("Claude", "https://api.anthropic.com/v1/messages", {
      "x-api-key": key, "anthropic-version": "2023-06-01",
    }, { model, system: instructions, max_tokens: 16_384, tools: functionTools(tools, "input_schema"), messages })
    messages.push({ role: "assistant", content: answer.content })
    return turn(
      answer.content.filter((block) => block.type === "tool_use").map((block) => ({ id: block.id, name: block.name, input: block.input })),
      answer.content.filter((block) => block.type === "text").map((block) => block.text).join("\n"),
      (results) => messages.push({ role: "user", content: results.map(({ id, text, error }) => (
        { type: "tool_result", tool_use_id: id, content: text, is_error: error }
      )) }),
    )
  }
}

export function codex(model, key, instructions, prompt, tools) {
  const input = [{ role: "user", content: prompt }]
  return async () => {
    const answer = await request("Codex", "https://api.openai.com/v1/responses", {
      authorization: `Bearer ${key}`,
    }, {
      model, instructions, input, store: false, include: ["reasoning.encrypted_content"], max_output_tokens: 16_384,
      tools: functionTools(tools, "parameters").map((tool) => ({ ...tool, type: "function", strict: false })),
    })
    if (answer.status === "failed") throw new Error("Codex did not return a response.")
    input.push(...answer.output)
    return turn(
      answer.output.filter((item) => item.type === "function_call").map((item) => (
        { id: item.call_id, name: item.name, input: parseArguments(item.arguments) }
      )),
      answer.output.filter((item) => item.type === "message").flatMap((item) => (
        item.content.filter((part) => part.type === "output_text").map((part) => part.text)
      )).join("\n"),
      (results) => input.push(...results.map(({ id, text }) => ({ type: "function_call_output", call_id: id, output: text }))),
    )
  }
}

export function gemini(model, key, instructions, prompt, tools) {
  const contents = [{ role: "user", parts: [{ text: prompt }] }]
  return async () => {
    const answer = await request("Gemini", `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      "x-goog-api-key": key,
    }, {
      systemInstruction: { parts: [{ text: instructions }] }, contents, generationConfig: { maxOutputTokens: 16_384 },
      tools: [{ functionDeclarations: functionTools(tools, "parametersJsonSchema") }],
    })
    const content = answer.candidates?.[0]?.content
    if (!content) throw new Error("Gemini did not return a candidate.")
    contents.push(content)
    return turn(
      content.parts.filter((part) => part.functionCall).map(({ functionCall: call }) => (
        { id: call.id, name: call.name, input: call.args }
      )),
      content.parts.filter((part) => part.text && !part.thought).map((part) => part.text).join("\n"),
      (results) => contents.push({ role: "user", parts: results.map(({ id, name, text, error }) => (
        { functionResponse: { id, name, response: { text, error } } }
      )) }),
    )
  }
}

export function configuredProviders(env) {
  const definitions = [
    ["Claude", "ANTHROPIC_API_KEY", "CLAUDE_MODEL", "claude-sonnet-4-6", claude],
    ["Codex", "OPENAI_API_KEY", "CODEX_MODEL", "gpt-5.3-codex", codex],
    ["Gemini", "GEMINI_API_KEY", "GEMINI_MODEL", "gemini-2.5-pro", gemini],
  ]
  return definitions.map(([name, keyName, modelName, fallback, connect]) => {
    if (!env[keyName]) throw new Error(`Set ${keyName} to include ${name} in the release benchmark.`)
    return { name, model: env[modelName] || fallback, connect: connect.bind(null, env[modelName] || fallback, env[keyName]) }
  })
}
