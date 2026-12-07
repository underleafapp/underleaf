import { describe, expect, it } from 'vitest';

import { isTopLevelOnlyBlock, scoreSlashItem } from './slash-node';

describe('slash menu ranking', () => {
  const table = { label: 'Table', keywords: ['table', 'grid', 'rows', 'columns'] };
  const todo = { label: 'To-do list', keywords: ['checklist', 'task', 'checkbox', 'todo', '[]'] };
  const reference = { label: 'Reference', keywords: ['reference', 'ref', 'figure', 'table'] };

  it('puts a name that starts with the query above a keyword match', () => {
    expect(scoreSlashItem(table, 'ta')).toBeGreaterThan(scoreSlashItem(todo, 'ta'));
    expect(scoreSlashItem(table, 'table')).toBeGreaterThan(scoreSlashItem(reference, 'table'));
  });

  it('matches words inside a name and ignores case', () => {
    expect(scoreSlashItem({ label: 'Numbered list' }, 'LIST')).toBe(80);
  });

  it('keeps everything while nothing is typed and drops what does not match', () => {
    expect(scoreSlashItem(table, '  ')).toBeGreaterThan(0);
    expect(scoreSlashItem(table, 'zzz')).toBe(0);
  });
});

describe('slash menu inside a table cell', () => {
  it('hides blocks that only live at the top level', () => {
    for (const value of ['table', 'code_block', 'toc', 'mermaid', 'barchart', 'plot', 'drawing', 'pagebreak', 'entry:invoice']) {
      expect(isTopLevelOnlyBlock(value)).toBe(true);
    }
    expect(isTopLevelOnlyBlock('p')).toBe(false);
    expect(isTopLevelOnlyBlock('ul')).toBe(false);
  });
});
