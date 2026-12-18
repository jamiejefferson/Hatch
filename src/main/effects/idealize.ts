// Delivers a sent effect to the IDEalize chat connected to it.
// IDEalize gives the Hatch command it starts a key of Hatch's own (IDEALIZE_HATCH_KEY, with IDEALIZE_HOST), and the stdio shim forwards
// both. That key opens IDEalize's message service for two commands alone: list the chats, and send one a note labelled "Hatch".
// Inside an IDEalize chat the command also inherits the chat's own session id and key. A chat may put a note in its own inbox, so
// Hatch falls back to that key for the chat's own inbox alone, and never uses it to list or reach another chat.
// Hatch keeps every key in memory and never writes one down.
import { basename } from 'node:path';
import type { ChatOption, EffectOwner } from '@shared/effects';

/** The name IDEalize's message service knows Hatch by. */
export const HATCH_SESSION = 'app:hatch';

export interface ChatCredential {
  session: string;
  key: string;
  /** IDEalize's own address on this Mac. */
  host: string;
}

/** The latest credential each chat sent, by session id. */
const chats = new Map<string, ChatCredential>();
/** Sent values that found no way into an inbox, by chat session or agent id, for the agent's next reply. */
const waiting = new Map<string, string[]>();

/** Hatch's own key, from the latest Hatch command IDEalize started. */
let hatchLink: ChatCredential | null = null;

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

/** IDEalize's address, when it sits on this Mac. A host off this Mac is refused, so a key never leaves it. */
function loopback(raw: string | null | undefined): string | null {
  try {
    const url = new URL((raw ?? '').replace(/\/+$/, ''));
    return /^https?:$/.test(url.protocol) && LOOPBACK.has(url.hostname) ? url.origin : null;
  } catch {
    return null;
  }
}

/**
 * Reads the keys a request carries. Hatch's own key, when present, replaces the one it held. The chat's credential comes back for
 * the tools, which record the chat that made an effect.
 */
export function credentialOf(request: Request | undefined): ChatCredential | null {
  const hatchHost = loopback(request?.headers.get('x-idealize-hatch-host'));
  const hatchKey = request?.headers.get('x-idealize-hatch-key') ?? '';
  // IDEalize run with no launch token leaves its message service open and gives no key.
  if (hatchHost && (hatchKey === '' || /^[\w-]{16,256}$/.test(hatchKey))) hatchLink = { session: HATCH_SESSION, key: hatchKey, host: hatchHost };
  const session = request?.headers.get('x-idealize-session') ?? '';
  const key = request?.headers.get('x-idealize-key') ?? '';
  const host = loopback(request?.headers.get('x-idealize-host'));
  if (!host || !/^[\w.-]{1,128}$/.test(session) || !/^[\w-]{16,256}$/.test(key)) return null;
  const credential = { session, key, host };
  chats.set(session, credential);
  return credential;
}

/** True when IDEalize has handed Hatch its own key, so the user can connect an effect to any chat. */
export const reachesIdealize = (): boolean => hatchLink !== null;

/** For the tests alone: forgets every key. */
export function forgetKeys(): void {
  hatchLink = null;
  chats.clear();
}

interface Session { id: string; name?: string; title?: string; projectPath?: string; role?: string }
interface CommReply { ok?: boolean; error?: string; info?: string; sessions?: Session[] }

async function comm(credential: ChatCredential, body: Record<string, unknown>): Promise<CommReply> {
  const response = await fetch(`${credential.host}/idealize/comm`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-idealize-auth': '1', 'x-idealize-session': credential.session, ...(credential.key ? { 'x-idealize-key': credential.key } : {}) },
    body: JSON.stringify(credential.session === HATCH_SESSION ? body : { ...body, from: credential.session }),
    signal: AbortSignal.timeout(4000),
  });
  const text = await response.text();
  try {
    return JSON.parse(text) as CommReply;
  } catch {
    return { ok: false, error: `IDEalize answered ${response.status}.` };
  }
}

const optionOf = (s: Session): ChatOption => {
  const name = s.name || s.title || s.id;
  const project = s.projectPath ? basename(s.projectPath) : '';
  return { id: s.id, name, project, label: [name, project].filter(Boolean).join(' · ') };
};

/** The owner an effect records for the chat that made it: its name and project when IDEalize says, its session id otherwise. */
export async function ownerFor(agentId: string, credential: ChatCredential | null): Promise<EffectOwner> {
  if (!credential) return { agent: agentId, label: agentId };
  let label = '';
  try {
    const me = (await comm(hatchLink ?? credential, { command: 'list' })).sessions?.find((s) => s.id === credential.session);
    if (me) label = optionOf(me).label;
  } catch {
    // IDEalize did not answer, so the chat keeps the agent's own name.
  }
  return { agent: agentId, label: label || agentId, chat: credential.session };
}

/** Every IDEalize chat, through Hatch's own key. Hatch never lists chats with a chat's key. */
export async function listChats(): Promise<ChatOption[]> {
  if (!hatchLink) throw new Error('Hatch has no way into IDEalize yet. Open IDEalize, which starts Hatch’s connection to its chats.');
  let reply: CommReply;
  try {
    reply = await comm(hatchLink, { command: 'list' });
  } catch {
    throw new Error('IDEalize did not answer. Open IDEalize, then try again.');
  }
  if (!reply.ok) throw new Error(`IDEalize refused the list of chats: ${reply.error ?? 'no reason given'}.`);
  return (reply.sessions ?? []).filter((s) => s.id !== HATCH_SESSION && s.role !== 'app').map(optionOf);
}

/**
 * Puts a sent effect in its chat's inbox. When the chat's credential is missing or IDEalize does not answer,
 * the values wait for the agent's next call to Hatch, whose reply carries them.
 */
export async function deliver(owner: EffectOwner, text: string): Promise<'inbox' | 'next-reply'> {
  if (owner.chat && hatchLink) {
    try {
      // IDEalize labels a note from Hatch's own key "Hatch" and wakes the chat.
      if ((await comm(hatchLink, { command: 'send', target: owner.chat, body: text })).ok) return 'inbox';
    } catch {
      // IDEalize has closed or moved, so the chat's own key comes next.
    }
  }
  const credential = owner.chat ? chats.get(owner.chat) : undefined;
  if (credential) {
    try {
      const reply = await comm(credential, { command: 'send', target: credential.session, body: `From Hatch: ${text}` });
      if (reply.ok) return 'inbox';
    } catch {
      // IDEalize has closed or moved, so the values wait for the next reply.
    }
  }
  const key = owner.chat ?? owner.agent;
  waiting.set(key, [...(waiting.get(key) ?? []), text].slice(-10));
  return 'next-reply';
}

/** Sent values that wait for this agent or chat, which its reply carries. Taking them empties the queue. */
export function takeWaiting(agentId: string, chat: string | null): string[] {
  const out: string[] = [];
  for (const key of [chat, agentId]) {
    if (!key || !waiting.has(key)) continue;
    out.push(...waiting.get(key)!);
    waiting.delete(key);
  }
  return out;
}
