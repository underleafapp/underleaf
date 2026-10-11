import { z } from 'zod';
import { documentIntegrityIssues } from '@underleaf/contracts/document-integrity';

/**
 * Runtime-neutral V2 document contract.
 *
 * This module intentionally contains only data schemas, validation helpers,
 * and types. Browser/editor and Worker adapters may depend on it; it must not
 * depend on either runtime or on editor implementation modules.
 */
export const CURRENT_DOCUMENT_VERSION = 2 as const;
export const CURRENT_DOCUMENT_SCHEMA_REVISION = 2 as const;

export const VARIABLE_SCHEMA = z.object({
  key: z.string(),
  value: z.string(),
});

export type VariableDefinition = z.infer<typeof VARIABLE_SCHEMA>;

export const PUBLISHING_SCHEMA = z
  .object({
    pageNumbers: z.boolean().optional(),
    pageNumberStart: z.number().int().optional(),
    pageNumberOffset: z.number().int().optional(),
    header: z.boolean().optional(),
    footer: z.boolean().optional(),
    margin: z.enum(['compact', 'normal', 'wide']).optional(),
    paperSize: z.string().optional(),
    fontFamily: z.string().optional(),
    fontSize: z.number().positive().optional(),
    lineSpacing: z.number().positive().optional(),
    justify: z.boolean().optional(),
    headingNumbering: z.enum(['1', '1.1', '1.1.1', 'I', 'I.1', 'a', 'a.1']).optional(),
    coverPage: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

export type PublishingSettings = z.infer<typeof PUBLISHING_SCHEMA>;

export const CANONICAL_ELEMENT_TYPES = [
  'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'hr', 'pagebreak',
  'code_block', 'code_line', 'code_syntax', 'table', 'tr', 'td', 'th',
  'table_row', 'table_cell', 'table_header_cell', 'equation', 'inline_equation',
  'callout', 'toc', 'img', 'video', 'audio', 'file', 'media_embed', 'placeholder',
  'mermaid', 'drawing', 'barchart', 'toggle', 'column_group', 'column',
  'footnoteDefinition', 'footnoteReference', 'footnoteInput', 'footnote',
  'li', 'lic', 'a', 'date',
] as const;

export const ELEMENT_TYPE_SCHEMA = z.enum(CANONICAL_ELEMENT_TYPES);

export const DRAWING_STROKE_SCHEMA = z.object({
  id: z.number().finite(),
  pen: z.string().min(1),
  color: z.string().min(1),
  size: z.number().finite().positive(),
  opacity: z.number().finite().min(0).max(1),
  points: z.array(z.array(z.number().finite()).min(2).max(3)).min(1),
  erase: z.boolean().optional(),
}).passthrough();

export const DRAWING_NODE_DATA_SCHEMA = z.object({
  strokes: z.array(DRAWING_STROKE_SCHEMA),
  caption: z.string().optional(),
}).passthrough();

export const MERMAID_NODE_DATA_SCHEMA = z.object({
  source: z.string(),
  theme: z.enum(['default', 'neutral', 'forest', 'dark']).optional(),
  caption: z.string().optional(),
  width: z.number().finite().positive().optional(),
  align: z.enum(['center', 'left', 'right', 'justify']).optional(),
}).passthrough();

export const BARCHART_NODE_DATA_SCHEMA = z.object({
  title: z.string().optional(),
  labels: z.array(z.string()),
  datasets: z.array(z.object({
    label: z.string().optional(),
    data: z.array(z.number().finite()),
    color: z.string().optional(),
  }).passthrough()),
  caption: z.string().optional(),
}).passthrough();

export const EQUATION_NODE_DATA_SCHEMA = z.object({
  texExpression: z.string(),
}).passthrough();

export const CUSTOM_NODE_DATA_SCHEMAS: Record<string, z.ZodType<unknown>> = {
  drawing: DRAWING_NODE_DATA_SCHEMA,
  mermaid: MERMAID_NODE_DATA_SCHEMA,
  barchart: BARCHART_NODE_DATA_SCHEMA,
};

export const NODE_SPECIFIC_SCHEMAS: Record<string, z.ZodType<unknown>> = {
  ...CUSTOM_NODE_DATA_SCHEMAS,
  equation: EQUATION_NODE_DATA_SCHEMA,
  inline_equation: EQUATION_NODE_DATA_SCHEMA,
};

export const MAX_CONTENT_NODE_COUNT = 10_000;
export const MAX_CONTENT_DEPTH = 100;

interface PathNode {
  node: unknown;
  path: Array<string | number>;
}

export interface TreeValidationIssue {
  message: string;
  path: Array<string | number>;
}

export function findTreeBoundsIssue(
  value: unknown,
  limits: { maxNodes?: number; maxDepth?: number } = {},
): TreeValidationIssue | null {
  if (!Array.isArray(value)) return null;
  const maxNodes = limits.maxNodes ?? MAX_CONTENT_NODE_COUNT;
  const maxDepth = limits.maxDepth ?? MAX_CONTENT_DEPTH;
  const pending: Array<PathNode & { depth: number }> = value.map((node, index) => ({
    node,
    depth: 0,
    path: [index],
  }));
  let count = 0;
  while (pending.length > 0) {
    const current = pending.pop()!;
    count += 1;
    if (count > maxNodes) {
      return { message: `Content exceeds the maximum of ${maxNodes} nodes`, path: current.path };
    }
    if (current.depth > maxDepth) {
      return { message: `Content exceeds the maximum nesting depth of ${maxDepth}`, path: current.path };
    }
    if (!current.node || typeof current.node !== 'object') continue;
    const children = (current.node as { children?: unknown }).children;
    if (!Array.isArray(children)) continue;
    for (let index = children.length - 1; index >= 0; index -= 1) {
      pending.push({ node: children[index], depth: current.depth + 1, path: [...current.path, 'children', index] });
    }
  }
  return null;
}

export interface IdentityValidationIssue {
  id: string;
  path: Array<string | number>;
}

export function findDuplicateNodeIds(value: unknown): IdentityValidationIssue[] {
  if (!Array.isArray(value)) return [];
  const pending: PathNode[] = value.map((node, index) => ({ node, path: [index] })).reverse();
  const seen = new Map<string, Array<string | number>>();
  const duplicates: IdentityValidationIssue[] = [];
  while (pending.length > 0) {
    const current = pending.pop()!;
    if (!current.node || typeof current.node !== 'object') continue;
    const node = current.node as { id?: unknown; children?: unknown };
    if (typeof node.id === 'string') {
      if (seen.has(node.id)) duplicates.push({ id: node.id, path: [...current.path, 'id'] });
      else seen.set(node.id, current.path);
    }
    if (Array.isArray(node.children)) {
      for (let index = node.children.length - 1; index >= 0; index -= 1) {
        pending.push({ node: node.children[index], path: [...current.path, 'children', index] });
      }
    }
  }
  return duplicates;
}

export interface NodeSchemaIssue {
  path: Array<string | number>;
  message: string;
}

export function findNodeSchemaIssues(value: unknown): NodeSchemaIssue[] {
  if (!Array.isArray(value)) return [];
  const pending: PathNode[] = value.map((node, index) => ({ node, path: [index] })).reverse();
  const issues: NodeSchemaIssue[] = [];
  while (pending.length > 0) {
    const current = pending.pop()!;
    if (!current.node || typeof current.node !== 'object') continue;
    const node = current.node as { type?: unknown; children?: unknown; texExpression?: unknown };
    if ((node.type === 'equation' || node.type === 'inline_equation') && typeof node.texExpression !== 'string') {
      issues.push({ path: [...current.path, 'texExpression'], message: 'Equation nodes require a string texExpression' });
    }
    const schema = typeof node.type === 'string' ? NODE_SPECIFIC_SCHEMAS[node.type] : undefined;
    if (schema && node.type !== 'equation' && node.type !== 'inline_equation') {
      const result = schema.safeParse(current.node);
      if (!result.success) {
        for (const issue of result.error.issues) {
          const issuePath = issue.path.map((part) => typeof part === 'symbol' ? String(part) : part);
          issues.push({ path: [...current.path, ...issuePath], message: issue.message });
        }
      }
    }
    if (Array.isArray(node.children)) {
      for (let index = node.children.length - 1; index >= 0; index -= 1) {
        pending.push({ node: node.children[index], path: [...current.path, 'children', index] });
      }
    }
  }
  return issues;
}

export const PLATE_NODE_SCHEMA: z.ZodType<unknown> = z.lazy(() => z.union([
  z.object({ text: z.string() }).passthrough(),
  z.object({
    id: z.string().min(1).optional(),
    type: ELEMENT_TYPE_SCHEMA,
    children: z.array(PLATE_NODE_SCHEMA),
  }).passthrough(),
]));

export const CONTENT_ELEMENT_SCHEMA = z.object({
  id: z.string().min(1),
  type: ELEMENT_TYPE_SCHEMA,
  children: z.array(PLATE_NODE_SCHEMA),
}).passthrough();

export const CONTENT_SCHEMA = z.preprocess(
  (value, ctx) => {
    const integrity = documentIntegrityIssues(value);
    if (integrity.length) {
      for (const issue of integrity) ctx.addIssue({ code: z.ZodIssueCode.custom, ...issue });
      return z.NEVER;
    }
    const issue = findTreeBoundsIssue(value);
    if (issue) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [], message: issue.message });
      return z.NEVER;
    }
    return value;
  },
  z.array(CONTENT_ELEMENT_SCHEMA).superRefine((nodes, ctx) => {
    for (const duplicate of findDuplicateNodeIds(nodes)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: duplicate.path, message: 'Duplicate node id' });
    }
    for (const issue of findNodeSchemaIssues(nodes)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: issue.path, message: issue.message });
    }
  }),
);

export type DocumentContent = z.infer<typeof CONTENT_SCHEMA>;

export const DOCUMENT_SNAPSHOT_DATA_SCHEMA = z.object({
  content: CONTENT_SCHEMA,
  title: z.string().max(500),
  publishing: PUBLISHING_SCHEMA,
  variables: z.array(VARIABLE_SCHEMA),
}).superRefine((data, ctx) => {
  for (const issue of documentIntegrityIssues(data)) ctx.addIssue({ code: z.ZodIssueCode.custom, ...issue });
});

export const UNDERLEAF_DOCUMENT_SCHEMA = z.object({
  version: z.literal(CURRENT_DOCUMENT_VERSION),
  schemaRevision: z.literal(CURRENT_DOCUMENT_SCHEMA_REVISION),
  id: z.string().min(1),
  title: z.string().max(500),
  content: CONTENT_SCHEMA,
  variables: z.array(VARIABLE_SCHEMA).default([]),
  publishing: PUBLISHING_SCHEMA.default({}),
  createdAt: z.string(),
  updatedAt: z.string(),
}).superRefine((document, ctx) => {
  for (const issue of documentIntegrityIssues(document)) ctx.addIssue({ code: z.ZodIssueCode.custom, ...issue });
});

export type UnderleafDocument = z.infer<typeof UNDERLEAF_DOCUMENT_SCHEMA>;

export function createEmptyContent(initialId = 'initial-p') {
  return [{ id: initialId, type: 'p' as const, children: [{ text: '' }] }];
}

export function toIsoTimestamp(): string {
  return new Date().toISOString();
}
