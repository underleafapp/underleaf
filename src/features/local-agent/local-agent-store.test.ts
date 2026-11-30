import { describe, expect, it } from 'vitest';

import { agentStepLabel } from './agent-step-label';
import { createLineSplitter } from './local-agent-client';
import { applyAgentEvent, type AgentTurn } from './local-agent-store';

const turn: AgentTurn = { id: 't', agent: 'claude', prompt: 'Fix it', items: [], status: 'running' };

describe('applyAgentEvent', () => {
  it('records text and steps in order, then settles the turn', () => {
    let next = applyAgentEvent(turn, { type: 'tool', id: 'a', name: 'underleaf_read', action: 'document_read' });
    next = applyAgentEvent(next, { type: 'tool-result', id: 'a', ok: true });
    next = applyAgentEvent(next, { type: 'tool', id: 'b', name: 'underleaf_apply' });
    next = applyAgentEvent(next, { type: 'text', text: 'Fixed the typo.' });
    next = applyAgentEvent(next, { type: 'done', ok: true });
    expect(next.status).toBe('done');
    expect(next.items).toEqual([
      { kind: 'step', step: { id: 'a', name: 'underleaf_read', action: 'document_read', status: 'done' } },
      // Still running when the turn ended: it finished with the turn.
      { kind: 'step', step: { id: 'b', name: 'underleaf_apply', status: 'done' } },
      { kind: 'text', text: 'Fixed the typo.' },
    ]);
  });

  it('keeps failures and cancellation apart', () => {
    const failedStep = applyAgentEvent(applyAgentEvent(turn, { type: 'tool', id: 'a', name: 'underleaf_apply' }), { type: 'tool-result', id: 'a', ok: false, error: 'STALE_REVISION' });
    expect(failedStep.items[0]).toEqual({ kind: 'step', step: { id: 'a', name: 'underleaf_apply', status: 'failed', error: 'STALE_REVISION' } });
    expect(applyAgentEvent(turn, { type: 'done', ok: false, error: 'Not signed in' })).toMatchObject({ status: 'failed', error: 'Not signed in' });
    expect(applyAgentEvent(turn, { type: 'done', ok: false, cancelled: true }).status).toBe('cancelled');
  });
});

describe('createLineSplitter', () => {
  it('holds a partial line until the rest arrives', () => {
    const lines = createLineSplitter();
    expect(lines.push('{"type":"text"')).toEqual([]);
    expect(lines.push(',"text":"a"}\n{"type":"done"')).toEqual(['{"type":"text","text":"a"}']);
    expect(lines.push(',"ok":true}\n\n')).toEqual(['{"type":"done","ok":true}']);
    expect(lines.push('{"tail":1}')).toEqual([]);
    expect(lines.end()).toEqual(['{"tail":1}']);
  });
});

describe('agentStepLabel', () => {
  it('names steps in plain words, by tense', () => {
    expect(agentStepLabel({ id: '1', name: 'underleaf_read', action: 'document_read', status: 'running' })).toBe('Reading the document…');
    expect(agentStepLabel({ id: '1', name: 'underleaf_read', action: 'document_check_against', status: 'done' })).toBe('Checked the document');
    expect(agentStepLabel({ id: '1', name: 'underleaf_apply', status: 'failed' })).toBe('Edited the document');
    expect(agentStepLabel({ id: '1', name: 'shell', action: 'cat SKILL.md', status: 'done' })).toBe('Ran cat SKILL.md');
    expect(agentStepLabel({ id: '1', name: 'mystery', action: 'x', status: 'done' })).toBe('mystery · x');
  });
});

describe('turn timing and step summaries', () => {
  it('stamps when a turn settles', () => {
    expect(applyAgentEvent({ ...turn, startedAt: 1_000 }, { type: 'done', ok: true }, 15_000)).toMatchObject({ status: 'done', startedAt: 1_000, endedAt: 15_000 });
  });

  it('names step kinds and folds repeated steps into one summary', async () => {
    const { agentStepKind } = await import('./agent-step-label');
    const { stepSummary } = await import('./agent-turn');
    expect(agentStepKind({ name: 'underleaf_read', action: 'document_check_against' })).toBe('check');
    expect(agentStepKind({ name: 'underleaf_apply' })).toBe('edit');
    expect(agentStepKind({ name: 'shell' })).toBe('shell');
    const steps = [
      { id: '1', name: 'underleaf_read', action: 'document_read', status: 'done' as const },
      { id: '2', name: 'underleaf_apply', status: 'done' as const },
      { id: '3', name: 'underleaf_apply', status: 'done' as const },
    ];
    expect(stepSummary(steps)).toBe('Read the document · Edited the document ×2');
  });
});
