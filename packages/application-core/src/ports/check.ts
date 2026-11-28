import type { Diagnostic } from "@underleaf/contracts/agent/results"

/**
 * The compile-free document check (refs, citations, equations, academic
 * profile), injected by runtimes that can import the exporter. May load lazily. Must be pure,
 * fast and deterministic, and return at most 500 diagnostics.
 */
export type DocumentChecker = (content: unknown, publishing: unknown) => Diagnostic[] | Promise<Diagnostic[]>
