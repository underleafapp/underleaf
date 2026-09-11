import { DEEPSEEK_BASE_URL, type Env, type Provider } from "./types"
import { getDefaultModel } from "./model-selection"
import { withAuxTimeout, createCallSignal, AUX_CALL_TIMEOUT_MS } from "./timeouts"

export interface VerificationResult {
  ok: boolean
  issues: string[]
}

/**
 * Critic pass: verify the finished document against the user's request using
 * the provider's cheap model. Returns issues the agent must fix before
 * complete() is accepted. Fails open (ok:true) on unparseable output so the
 * critic can never brick a session.
 */
export async function verifyDocumentState(
  provider: Provider,
  env: Env,
  userRequest: string,
  changesSummary: string,
  contentSummary: string,
  apiKey: string,
  signal?: AbortSignal,
  onUsage?: (tokens: number) => void,
): Promise<VerificationResult> {
  const modelName = getDefaultModel(provider, true, env)

  const prompt = [
    "You are the final quality checker for a Plate-native document-editing assistant. Documents are Slate/Plate JSON compiled to a PDF.",
    "",
    "USER REQUEST:",
    userRequest.slice(0, 2000),
    "",
    "CHANGES MADE THIS TURN:",
    changesSummary.slice(0, 4000),
    "",
    "FINAL DOCUMENT (Plate node summaries):",
    contentSummary.slice(0, 8000),
    "",
    "Check whether the changes fully satisfy the user's request. Flag ONLY concrete, verifiable problems:",
    "- Requested items that are entirely missing (user asked for a table, chart, section, edit, etc. that does not exist in the final document)",
    "- The agent completed with NO changes at all when the request was a document task",
    "- Existing facts that were dropped or altered: numbers, dates, names, units, and code must be preserved exactly unless the user explicitly asked to change them",
    "- Explicit ordering instructions ignored (e.g., 'at the end', 'before X', 'after Y')",
    "- Math written as LaTeX (backslashes like \\frac, \\alpha) instead of Typst (frac(), alpha)",
    "- Content that contradicts or ignores the request",
    "- Duplicated content",
    "- Obviously wrong values (wrong numbers, names, or facts)",
    "Ignore cosmetic differences, wording choices, and anything not verifiable from the summaries.",
    "",
    "Reply with EXACTLY one line, either:",
    "VERIFY_OK",
    "or:",
    "VERIFY_FAIL: <issue 1>; <issue 2>; ...",
  ].join("\n")

  let text = ""
  try {
    if (provider === "openai" || provider === "deepseek") {
      const isDeepSeek = provider === "deepseek"
      const { default: OpenAI } = await import("openai")
      const openai = new OpenAI({ apiKey, ...(isDeepSeek ? { baseURL: DEEPSEEK_BASE_URL } : {}) })
      const call = createCallSignal(signal, AUX_CALL_TIMEOUT_MS)
      try {
        const completion = await openai.chat.completions.create({
          model: modelName,
          messages: [{ role: "system", content: prompt }],
          temperature: 0,
          ...(isDeepSeek
            ? { max_tokens: 500, extra_body: { thinking: { type: "disabled" } } }
            : { max_completion_tokens: 500 }),
        }, { signal: call.signal })
        text = completion.choices[0]?.message?.content || ""
        onUsage?.(completion.usage?.total_tokens ?? 0)
      } finally {
        call.cleanup()
      }
    } else {
      const { GoogleGenAI } = await import("@google/genai")
      const ai = new GoogleGenAI({ apiKey })
      const response = await withAuxTimeout(ai.models.generateContent({
        model: modelName,
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        config: { temperature: 0, maxOutputTokens: 500 },
      }), signal)
      text = response.text || ""
      onUsage?.(response.usageMetadata?.totalTokenCount ?? 0)
    }
  } catch (err: unknown) {
    const details = err as { name?: unknown; code?: unknown } | null
    if (details?.name === "AbortError" || details?.name === "MODEL_TIMEOUT" || details?.code === "AGENT_ABORTED" || details?.code === "MODEL_TIMEOUT") return { ok: true, issues: [] }
    throw err
  }

  const trimmed = text.trim()
  if (/^VERIFY_OK/i.test(trimmed)) return { ok: true, issues: [] }

  const failMatch = trimmed.match(/^VERIFY_FAIL:\s*(.+)/is)
  if (failMatch && failMatch[1]?.trim()) {
    const issues = failMatch[1].split(";").map(s => s.trim()).filter(Boolean).slice(0, 5)
    return { ok: false, issues }
  }

  return { ok: true, issues: [] }
}

