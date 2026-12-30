import { LOCAL_AGENT_IDS, LOCAL_AGENT_NAMES, type LocalAgentId } from '@underleaf/contracts/agent/local-agent';
import { z } from 'zod';

import type { AgentTurn } from './local-agent-store';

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

const FILE_KEYS = new Set(['version', 'chats', 'sources', 'trusted', 'seal']);

export function parseChatExtras(raw: unknown): ChatFileExtras {
  if (!isRecord(raw)) return { chats: [], fields: {} };
  const fields = Object.fromEntries(Object.entries(raw).filter(([key]) => !FILE_KEYS.has(key)));
  const unread = Array.isArray(raw.chats) ? raw.chats.filter((entry) => !readableChat.safeParse(entry).success) : [];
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
const record = z.custom<Record<string, unknown>>(isRecord);
const list = z.custom<unknown[]>(Array.isArray);
const text = (max = 100_000, min = 0) => z.string().min(min).transform((value) => value.slice(0, max));
const optionalText = (max: number) => text(max, 1).optional().catch(undefined);
const time = z.number().optional().catch(undefined);
const identity = { id: text(200, 1), agent: z.enum(LOCAL_AGENT_IDS) };

// Zod keeps a key when a malformed optional field falls back to undefined.
function omitMissing<T extends Record<string, unknown>>(parsed: T): T {
  for (const key of Object.keys(parsed)) if (parsed[key] === undefined) delete parsed[key];
  return parsed;
}

// Recover each entry independently, even when its siblings are unreadable.
function valid<T>(schema: z.ZodType<T>) {
  return (entries: unknown[]) => entries.flatMap((entry) => {
    const result = schema.safeParse(entry);
    return result.success ? [result.data] : [];
  });
}

const item = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), text: text() }),
  z.object({
    kind: z.literal('step'),
    step: z.object({
      id: text(200), name: text(200), action: optionalText(500), error: optionalText(2000),
      // A step that never reported back before the app closed did not finish.
      status: z.enum(['done', 'failed']).catch('failed'),
    }).transform((step) => omitMissing(step)),
  }),
]);

const change = z.object({
  id: z.string(), index: z.custom<number>((value) => typeof value === 'number'), kind: z.enum(['added', 'removed', 'changed']),
  before: record.optional().catch(undefined), after: record.optional().catch(undefined),
  prev: z.string().optional().catch(undefined),
}).refine(({ kind, before, after }) => (kind === 'added' || !!before) && (kind === 'removed' || !!after))
  .transform((entry) => omitMissing(entry));

const ids = list.transform((values) => values.filter((id) => typeof id === 'string').slice(0, 20_000));
const order = z.object({ before: ids, after: ids });
const settings = z.object({ before: record, after: record });
const decisions = record.transform((values) => Object.fromEntries(
  Object.entries(values).filter((entry): entry is [string, 'kept' | 'undone'] => entry[1] === 'kept' || entry[1] === 'undone'),
));

const attachment = z.object({
  name: text(512, 1),
  kind: z.enum(['image', 'file']).catch('file'),
  // Only a file kept beside the document is shown from disk.
  url: text(4096, 1).refine((url) => !url.includes('..') && !/^[a-z]+:|^[\\/]/i.test(url)).optional().catch(undefined),
}).transform((file) => omitMissing(file));
const attachments = list.transform((entries) => entries.slice(0, 50)).transform(valid(attachment)).refine((files) => files.length > 0);
const sourcePaths = valid(z.string().min(1).max(4096));

/** Whether the app itself wrote this chats file (the engine checks its seal and says `trusted: false` otherwise). */
function trusted(raw: Record<string, unknown>): boolean {
  return raw.trusted !== false;
}

/** The document's source folders as saved, dropping anything that is not a path. */
export function parseSources(raw: unknown): string[] {
  // Folders named by a file the app did not write are never handed to the agent.
  if (!isRecord(raw) || !Array.isArray(raw.sources) || !trusted(raw)) return [];
  return [...new Set(sourcePaths(raw.sources))].slice(0, MAX_SOURCES);
}

const requiredTurn = z.object({ ...identity, prompt: text(), items: list });
const turn = requiredTurn.extend({
  items: list.transform(valid(item)),
  status: z.enum(['done', 'failed', 'cancelled']).catch('cancelled'),
  selection: optionalText(200), error: optionalText(2000), reviewNote: optionalText(500),
  startedAt: time, endedAt: time, attachments: attachments.optional().catch(undefined),
  changes: list.transform(valid(change)).optional().catch(undefined),
  order: order.optional().catch(undefined), settings: settings.optional().catch(undefined),
  review: z.enum(['pending', 'accepted', 'undone', 'partly-undone']).catch('pending'),
  decided: decisions.optional().catch(undefined),
}).transform(({ changes = [], order, settings, review, decided, ...rest }): AgentTurn => {
  if (!changes.length && !order && !settings) return omitMissing(rest);
  return omitMissing({ ...rest, changes, review, decided, order, settings });
});

const chat = z.object({
  ...identity, turns: list, title: optionalText(200), updatedAt: time, createdAt: time,
  foreign: z.unknown().optional(),
  resume: z.string().regex(/^[A-Za-z0-9_][A-Za-z0-9_-]{0,127}$/).optional().catch(undefined),
});
const CHAT_KEYS = new Set(Object.keys(chat.shape));
// Classify unread chats without decoding all their items and changes a second time.
const readableChat = chat.refine(({ turns }) => turns.slice(-MAX_SAVED_TURNS).some((entry) => requiredTurn.safeParse(entry).success));

function parseChat(entry: unknown, sealed: boolean): SavedChat | undefined {
  if (!isRecord(entry)) return undefined;
  const parsed = chat.safeParse(entry).data;
  if (!parsed) return undefined;
  const turns = valid(turn)(parsed.turns.slice(-MAX_SAVED_TURNS));
  if (!turns.length) return undefined;
  const foreign = !sealed || parsed.foreign === true;
  const updatedAt = parsed.updatedAt ?? turns.at(-1)?.endedAt ?? turns.at(-1)?.startedAt ?? 0;
  const fields = Object.fromEntries(Object.entries(entry).filter(([key]) => !CHAT_KEYS.has(key)));
  const olderTurns = parsed.turns.slice(0, -MAX_SAVED_TURNS);
  return {
    id: parsed.id, agent: parsed.agent, turns, updatedAt,
    title: parsed.title?.trim() || chatTitle(turns[0]!.prompt),
    createdAt: parsed.createdAt ?? updatedAt,
    ...(!foreign && parsed.resume ? { resume: parsed.resume } : {}),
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
  return pairs.length ? `This continues an earlier conversation about this document. What was said so far:\n\n${pairs.join('\n\n')}\n\nThe document may have changed since; read it again before editing.\n\nNew request: ` : '';
}
