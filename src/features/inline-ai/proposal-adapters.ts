import deepEqual from "fast-deep-equal"

export interface TextProposal {
  original: string
  proposed: string
}

export interface MermaidProposal extends TextProposal {
  preview: string
}

export interface StructuredProposal extends TextProposal {
  data: Record<string, unknown>
}

export function textProposal(original: string, proposed: unknown): TextProposal | null {
  return typeof proposed === "string" && proposed && proposed !== original
    ? { original, proposed }
    : null
}

export function mermaidProposal(original: string, proposed: string, preview: string): MermaidProposal | null {
  const text = textProposal(original, proposed)
  return text ? { ...text, preview } : null
}

export function structuredProposal(
  original: string,
  current: Record<string, unknown>,
  data: unknown,
  display: (value: Record<string, unknown>) => string,
  normalize: (value: Record<string, unknown>) => Record<string, unknown> = (value) => value,
): StructuredProposal | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null
  const value = data as Record<string, unknown>
  if (deepEqual(normalize(value), normalize(current))) return null
  return { original, proposed: display(value), data: value }
}
