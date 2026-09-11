import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  CURRENT_DOCUMENT_SCHEMA_REVISION,
  UNDERLEAF_DOCUMENT_SCHEMA,
  createEmptyContent,
} from './schema';

describe('runtime-neutral document contract', () => {
  it('owns the V2 revision and validates the canonical empty document', () => {
    const content = createEmptyContent('contract-p');
    const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse({
      version: 2,
      schemaRevision: CURRENT_DOCUMENT_SCHEMA_REVISION,
      id: 'contract-doc',
      title: 'Untitled',
      content,
      variables: [],
      publishing: {},
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
    });

    expect(parsed.success).toBe(true);
  });

  it('has no imports from browser, Worker, or editor implementation layers', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'schema.ts'), 'utf8');

    expect(source).not.toMatch(/(?:@\/|\.\.\/)+(?:components|routes|hooks|editor|lib|functions|electron)/);
    expect(source).not.toContain('platejs');
  });
});
