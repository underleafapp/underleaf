import { LOCAL_AGENT_IDS, LOCAL_AGENT_NAMES, type LocalAgentId } from '@underleaf/contracts/agent/local-agent';

import type { AgentTurn, AgentTurnItem, TurnAttachment } from './local-agent-store';
import type { BlockChange, BlockNode, TurnReview } from './turn-changes';

/** One saved conversation with an agent about a document. */
export interface SavedChat {
  id: string;
  title: string;
  agent: LocalAgentId;
  /** The agent's own conversation id, so it can pick up where it left off. */
  resume?: string;
  createdAt: number;
  updatedAt: number;
  turns: AgentTurn[];
  /**
   * The conversation came from a file this app did not write (an imported `.uleaf`, or a chats file put beside
   * the document): it is shown, but never replayed or resumed, since the person may not have said any of it.
   */
  foreign?: true;
  /** What this version doesn't read in the saved chat (fields from a newer version, turns past the ones shown), written back as it was. */
  kept?: { fields: Record<string, unknown>; olderTurns: unknown[] };
}

/** What the file holds that this version doesn't show, so saving never drops it. */
export interface ChatFileExtras {
  /** Saved chats this version can't read (an agent it doesn't know), as they were. */
  chats: unknown[];
  /** Top-level fields it doesn't know. */
  fields: Record<string, unknown>;
}

const CHAT_KEYS = new Set(['id', 'title', 'agent', 'resume', 'createdAt', 'updatedAt', 'turns', 'foreign']);
const FILE_KEYS = new Set(['version', 'chats', 'sources', 'trusted', 'seal']);

export function parseChatExtras(raw: unknown): ChatFileExtras {
  if (!isRecord(raw)) return { chats: [], fields: {} };
  const fields = Object.fromEntries(Object.entries(raw).filter(([key]) => !FILE_KEYS.has(key)));
  const unread = Array.isArray(raw.chats) ? raw.chats.filter((entry) => parseChat(entry, true) === undefined) : [];
  // A chat from a file the app didn't seal stays marked when it is written back.
  const chats = trusted(raw) ? unread : unread.map((entry) => isRecord(entry) ? { ...entry, foreign: true } : entry);
  return { chats, fields };
}

/** What is kept beside the document (`.<name>.chats.json`, and `chats.json` inside a `.uleaf`). */
export interface ChatFile {
  version: 1;
  chats: SavedChat[];
  /** Folders the person added to the document as the agent's sources. */
  sources?: string[];
}

export const MAX_SOURCES = 20;

export const MAX_SAVED_CHATS = 50;
export const MAX_SAVED_TURNS = 200;
const TITLE_MAX = 48;

/** The chat's name: the first request, on one line, cut at a word. */
export function chatTitle(prompt: string): string {
  const line = prompt.replace(/\s+/g, ' ').trim();
  if (line.length <= TITLE_MAX) return line || 'New chat';
  const cut = line.slice(0, TITLE_MAX);
  const space = cut.lastIndexOf(' ');
  return `${(space > TITLE_MAX / 2 ? cut.slice(0, space) : cut).replace(/[\s,.;:]+$/, '')}…`;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown, max = 100_000): string | undefined => typeof value === 'string' ? value.slice(0, max) : undefined;
const time = (value: unknown): number | undefined => typeof value === 'number' && Number.isFinite(value) ? value : undefined;

function parseItem(raw: unknown): AgentTurnItem | undefined {
  if (!isRecord(raw)) return undefined;
  if (raw.kind === 'text') {
    const body = text(raw.text);
    return body === undefined ? undefined : { kind: 'text', text: body };
  }
  const step = isRecord(raw.step) ? raw.step : undefined;
  const id = text(step?.id, 200);
  const name = text(step?.name, 200);
  if (raw.kind !== 'step' || !step || id === undefined || name === undefined) return undefined;
  const action = text(step.action, 500);
  const error = text(step.error, 2000);
  // A step that never reported back before the app closed did not finish.
  const status = step.status === 'done' ? 'done' : 'failed';
  return { kind: 'step', step: { id, name, ...(action ? { action } : {}), status, ...(error ? { error } : {}) } };
}

const isNode = (value: unknown): value is BlockNode => isRecord(value);

function parseChanges(raw: unknown): BlockChange[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = raw.flatMap((entry): BlockChange[] => {
    if (!isRecord(entry) || typeof entry.id !== 'string' || typeof entry.index !== 'number') return [];
    if (entry.kind !== 'added' && entry.kind !== 'removed' && entry.kind !== 'changed') return [];
    if ((entry.kind !== 'added' && !isNode(entry.before)) || (entry.kind !== 'removed' && !isNode(entry.after))) return [];
    return [{
      id: entry.id, kind: entry.kind, index: entry.index,
      ...(isNode(entry.before) ? { before: entry.before } : {}),
      ...(isNode(entry.after) ? { after: entry.after } : {}),
      ...(typeof entry.prev === 'string' ? { prev: entry.prev } : {}),
    }];
  });
  return out.length > 0 ? out : undefined;
}

function parseOrder(raw: unknown): { before: string[]; after: string[] } | undefined {
  if (!isRecord(raw) || !Array.isArray(raw.before) || !Array.isArray(raw.after)) return undefined;
  const ids = (list: unknown[]) => list.filter((id): id is string => typeof id === 'string').slice(0, 20_000);
  return { before: ids(raw.before), after: ids(raw.after) };
}

function parseAttachments(raw: unknown): TurnAttachment[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = raw.slice(0, 50).flatMap((entry): TurnAttachment[] => {
    const name = isRecord(entry) ? text(entry.name, 512) : undefined;
    if (!isRecord(entry) || !name) return [];
    const url = text(entry.url, 4096);
    // Only a file kept beside the document is shown from disk.
    const safe = url && !url.includes('..') && !/^[a-z]+:|^[\\/]/i.test(url) ? url : undefined;
    return [{ name, kind: entry.kind === 'image' ? 'image' : 'file', ...(safe ? { url: safe } : {}) }];
  });
  return out.length > 0 ? out : undefined;
}

/** The document's source folders as saved, dropping anything that is not a path. */
/** Whether the app itself wrote this chats file (the engine checks its seal and says `trusted: false` otherwise). */
function trusted(raw: Record<string, unknown>): boolean {
  return raw.trusted !== false;
}

export function parseSources(raw: unknown): string[] {
  // Folders named by a file the app did not write are never handed to the agent.
  if (!isRecord(raw) || !Array.isArray(raw.sources) || !trusted(raw)) return [];
  const paths = raw.sources.flatMap((entry) => typeof entry === 'string' && entry.length > 0 && entry.length <= 4096 ? [entry] : []);
  return [...new Set(paths)].slice(0, MAX_SOURCES);
}

const REVIEWS: readonly TurnReview[] = ['pending', 'accepted', 'undone', 'partly-undone'];

function parseTurn(raw: unknown): AgentTurn | undefined {
  if (!isRecord(raw)) return undefined;
  const id = text(raw.id, 200);
  const prompt = text(raw.prompt);
  const agent = LOCAL_AGENT_IDS.find((candidate) => candidate === raw.agent);
  if (!id || prompt === undefined || !agent || !Array.isArray(raw.items)) return undefined;
  const status = raw.status === 'done' || raw.status === 'failed' || raw.status === 'cancelled' ? raw.status : 'cancelled';
  const selection = text(raw.selection, 200);
  const error = text(raw.error, 2000);
  const startedAt = time(raw.startedAt);
  const endedAt = time(raw.endedAt);
  const changes = parseChanges(raw.changes) ?? (raw.order || raw.settings ? [] : undefined);
  const order = parseOrder(raw.order);
  const settings = isRecord(raw.settings) && isRecord(raw.settings.before) && isRecord(raw.settings.after) ? { before: raw.settings.before, after: raw.settings.after } : undefined;
  const review = REVIEWS.find((candidate) => candidate === raw.review);
  const reviewNote = text(raw.reviewNote, 500);
  const decided = isRecord(raw.decided)
    ? Object.fromEntries(Object.entries(raw.decided).filter((entry): entry is [string, 'kept' | 'undone'] => entry[1] === 'kept' || entry[1] === 'undone'))
    : undefined;
  const attachments = parseAttachments(raw.attachments);
  return {
    id, agent, prompt, status,
    ...(changes ? { changes, review: review ?? 'pending' } : {}),
    ...(changes && order ? { order } : {}),
    ...(changes && settings ? { settings } : {}),
    ...(reviewNote ? { reviewNote } : {}),
    ...(changes && decided ? { decided } : {}),
    items: raw.items.flatMap((item) => parseItem(item) ?? []),
    ...(selection ? { selection } : {}),
    ...(attachments ? { attachments } : {}),
    ...(error ? { error } : {}),
    ...(startedAt !== undefined ? { startedAt } : {}),
    ...(endedAt !== undefined ? { endedAt } : {}),
  };
}

function parseChat(entry: unknown, sealed: boolean): SavedChat | undefined {
  if (!isRecord(entry) || !Array.isArray(entry.turns)) return undefined;
  const id = text(entry.id, 200);
  const agent = LOCAL_AGENT_IDS.find((candidate) => candidate === entry.agent);
  const shown = entry.turns.slice(-MAX_SAVED_TURNS);
  const turns = shown.flatMap((turn) => parseTurn(turn) ?? []);
  if (!id || !agent || turns.length === 0) return undefined;
  const foreign = !sealed || entry.foreign === true;
  const resume = !foreign && typeof entry.resume === 'string' && /^[A-Za-z0-9_][A-Za-z0-9_-]{0,127}$/.test(entry.resume) ? entry.resume : undefined;
  const updatedAt = time(entry.updatedAt) ?? turns.at(-1)?.endedAt ?? turns.at(-1)?.startedAt ?? 0;
  const fields = Object.fromEntries(Object.entries(entry).filter(([key]) => !CHAT_KEYS.has(key)));
  const olderTurns = entry.turns.slice(0, entry.turns.length - shown.length);
  return {
    id, agent, turns, updatedAt,
    title: text(entry.title, 200)?.trim() || chatTitle(turns[0]!.prompt),
    createdAt: time(entry.createdAt) ?? updatedAt,
    ...(resume ? { resume } : {}),
    ...(foreign ? { foreign: true as const } : {}),
    ...(Object.keys(fields).length > 0 || olderTurns.length > 0 ? { kept: { fields, olderTurns } } : {}),
  };
}

/** Reads what the file holds, dropping whatever is malformed. A turn that was still running when the app closed counts as stopped. */
export function parseChatFile(raw: unknown): SavedChat[] {
  if (!isRecord(raw) || !Array.isArray(raw.chats)) return [];
  const sealed = trusted(raw);
  return newestFirst(raw.chats.flatMap((entry) => parseChat(entry, sealed) ?? []));
}

export function newestFirst(chats: readonly SavedChat[]): SavedChat[] {
  return [...chats].sort((a, b) => b.updatedAt - a.updatedAt);
}

/** The file to write: every chat (none is dropped to fit a list), with what this version didn't read put back. */
export function toChatFile(chats: readonly SavedChat[], sources: readonly string[] = [], extras?: ChatFileExtras): ChatFile {
  const written = newestFirst(chats).map(({ kept, ...chat }) => kept
    ? { ...kept.fields, ...chat, turns: [...kept.olderTurns, ...chat.turns] } as SavedChat
    : chat);
  return {
    ...(extras?.fields ?? {}),
    version: 1,
    chats: [...written, ...((extras?.chats ?? []) as SavedChat[])],
    ...(sources.length > 0 ? { sources: sources.slice(0, MAX_SOURCES) } : {}),
  };
}

/** The path of the open file, from the page's `file:<path>` session id. */
export function chatFilePath(sessionId: string): string | undefined {
  return sessionId.startsWith('file:') ? sessionId.slice('file:'.length) : undefined;
}

const REPLAY_TURNS = 12;
const REPLAY_REPLY_MAX = 1000;
const REPLAY_MAX = 8000;

/**
 * An earlier conversation as plain text for an agent that cannot pick its own
 * thread back up: what was asked and what it answered, newest turns last.
 */
export function replayContext(turns: readonly AgentTurn[]): string {
  const pairs = turns.slice(-REPLAY_TURNS).map((turn) => {
    const reply = turn.items.flatMap((item) => item.kind === 'text' ? [item.text] : []).join('\n').trim();
    const clipped = reply.length > REPLAY_REPLY_MAX ? `${reply.slice(0, REPLAY_REPLY_MAX)}…` : reply;
    return `Request: ${turn.prompt.slice(0, 1000)}\n\n${LOCAL_AGENT_NAMES[turn.agent]}: ${clipped || '(made changes to the document)'}`;
  });
  // Older turns go first when the whole is too long.
  while (pairs.length > 1 && pairs.join('\n\n').length > REPLAY_MAX) pairs.shift();
  const lines = pairs;
  return lines.length ? `This continues an earlier conversation about this document. What was said so far:\n\n${lines.join('\n\n')}\n\nThe document may have changed since; read it again before editing.\n\nNew request: ` : '';
}
