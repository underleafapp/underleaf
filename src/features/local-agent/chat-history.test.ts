import { describe, expect, it } from 'vitest';

import { chatFilePath, chatTitle, parseChatExtras, parseChatFile, parseSources, replayContext, toChatFile, type SavedChat } from './chat-history';
import type { AgentTurn } from './local-agent-store';

const turn = (id: string, prompt: string, reply: string, status: AgentTurn['status'] = 'done'): AgentTurn => ({
  id, agent: 'claude', prompt, status, items: [{ kind: 'text', text: reply }],
});

describe('chatTitle', () => {
  it('uses the first request, cut at a word', () => {
    expect(chatTitle('  Fix the\n typo  ')).toBe('Fix the typo');
    expect(chatTitle('Rewrite the introduction so that it opens with the problem and not the method')).toBe('Rewrite the introduction so that it opens with…');
    expect(chatTitle('   ')).toBe('New chat');
  });
});

describe('saved chats', () => {
  const chat: SavedChat = { id: 'a', title: 'Fix', agent: 'codex', resume: 'sess_1', createdAt: 1, updatedAt: 5, turns: [turn('t1', 'Fix', 'Done.')] };

  it('round-trips through the file shape, newest first', () => {
    const older: SavedChat = { ...chat, id: 'b', updatedAt: 2 };
    const file = toChatFile([older, chat]);
    expect(file.chats.map((c) => c.id)).toEqual(['a', 'b']);
    expect(parseChatFile(JSON.parse(JSON.stringify(file)))).toEqual(file.chats);
  });

  it('writes back what this version does not read: other agents, new fields, old turns, every chat', () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ id: `c${i}`, title: 'x', agent: 'claude', createdAt: i, updatedAt: i, turns: [turn(`t${i}`, 'Hi', 'Hello')] }));
    const longChat = { ...many[0], id: 'long', turns: Array.from({ length: 250 }, (_, i) => turn(`l${i}`, 'q', 'a')), future: { x: 1 } };
    const raw = { version: 1, chats: [...many, longChat, { id: 'z', agent: 'future-agent', turns: [{ id: 'q' }] }], later: true, trusted: true };
    const read = JSON.parse(JSON.stringify(toChatFile(parseChatFile(raw), [], parseChatExtras(raw))));
    expect(read.chats).toHaveLength(62);
    expect(read.later).toBe(true);
    const long = read.chats.find((c: { id: string }) => c.id === 'long');
    expect(long.turns).toHaveLength(250);
    expect(long.future).toEqual({ x: 1 });
    expect(read.chats.some((c: { agent: string }) => c.agent === 'future-agent')).toBe(true);
  });

  it('drops what is malformed and settles turns that never finished', () => {
    const running = { ...turn('t2', 'Go', ''), status: 'running', items: [{ kind: 'step', step: { id: 's', name: 'underleaf_apply', status: 'running' } }] };
    const parsed = parseChatFile({ version: 1, chats: [
      { ...chat, turns: [running] },
      { id: 'x', agent: 'nobody', turns: [turn('t', 'p', 'r')] },
      { id: 'y', agent: 'claude', turns: [] },
      'junk',
    ] });
    expect(parsed).toHaveLength(1);
    expect(parsed[0]!.turns[0]).toMatchObject({ status: 'cancelled', items: [{ kind: 'step', step: { status: 'failed' } }] });
    expect(parseChatFile(null)).toEqual([]);
    expect(parseChatFile({ chats: 3 })).toEqual([]);
    expect(parseChatFile({ chats: [{ ...chat, resume: 'bad id!' }] })[0]!.resume).toBeUndefined();
  });
});

describe('replayContext', () => {
  it('writes the earlier requests and answers as text', () => {
    const text = replayContext([turn('1', 'Shorten it', 'Shortened.'), { ...turn('2', 'Add a table', ''), items: [] }]);
    expect(text).toContain('Request: Shorten it');
    expect(text).toContain('Claude: Shortened.');
    expect(text).toContain('(made changes to the document)');
    expect(text.endsWith('New request: ')).toBe(true);
    expect(replayContext([])).toBe('');
  });

  it('keeps the newest turns when it is long', () => {
    const turns = Array.from({ length: 12 }, (_, i) => turn(String(i), `Request ${i}`, 'x'.repeat(2000)));
    const text = replayContext(turns);
    expect(text.length).toBeLessThan(9000);
    expect(text).toContain('Request 11');
    expect(text).not.toContain('Request 0\n');
  });
});

describe('chatFilePath', () => {
  it('reads the path from a file session id', () => {
    expect(chatFilePath('file:Guide.underleaf')).toBe('Guide.underleaf');
    expect(chatFilePath('abc')).toBeUndefined();
  });
});

describe('the conversation list in the store', () => {
  it('puts the open chat away on a new chat and brings it back', async () => {
    const { useLocalAgentStore } = await import('./local-agent-store');
    const store = useLocalAgentStore;
    store.setState({ liveSessionId: 'file:A.underleaf', turns: [{ ...turn('t1', 'Fix it', 'Done.'), startedAt: 1, endedAt: 2 }], chatId: 'one', chatCreatedAt: 1, resume: 'r1', chats: [] });
    const first = store.getState().chatId;
    store.getState().reset();
    expect(store.getState().turns).toEqual([]);
    expect(store.getState().chatId).not.toBe(first);
    expect(store.getState().chats.map((c) => [c.id, c.title, c.resume])).toEqual([['one', 'Fix it', 'r1']]);
    store.getState().openChat('one');
    expect(store.getState().turns).toHaveLength(1);
    expect(store.getState().restored).toBe(true);
    expect(store.getState().chats).toEqual([]);
    store.getState().deleteChat('one');
    expect(store.getState().turns).toEqual([]);
  });
});

describe('attachments and sources in the file', () => {
  it('keeps the files a turn carried and the document folders, and drops unsafe ones', () => {
    const withFiles: AgentTurn = { ...turn('t1', 'Place these', 'Done.'), attachments: [{ name: 'scan.png', kind: 'image', url: 'Heart.assets/attachments/a1-scan.png' }, { name: 'notes.md', kind: 'file' }] };
    const file = toChatFile([{ id: 'a', title: 'Place', agent: 'claude', createdAt: 1, updatedAt: 2, turns: [withFiles] }], ['/research/heart']);
    const read = JSON.parse(JSON.stringify(file));
    expect(parseChatFile(read)[0]!.turns[0]!.attachments).toEqual(withFiles.attachments);
    expect(parseSources(read)).toEqual(['/research/heart']);
    expect(toChatFile([])).not.toHaveProperty('sources');
    const hostile = { ...read, sources: ['/a', '/a', 7, ''] };
    hostile.chats[0].turns[0].attachments = [{ name: 'x.png', kind: 'image', url: '../../etc/passwd' }, { name: 'y.png', kind: 'image', url: 'https://evil.test/y.png' }, { kind: 'image' }];
    expect(parseSources(hostile)).toEqual(['/a']);
    expect(parseChatFile(hostile)[0]!.turns[0]!.attachments).toEqual([{ name: 'x.png', kind: 'image' }, { name: 'y.png', kind: 'image' }]);
  });
});
