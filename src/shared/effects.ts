// Effects: a named set of dials (CSS custom properties) that an agent makes for a page and the user tunes in Hatch.
// The manifest has the same shape as a Projject project's tweaks.json, so a project's own dials load as an effect.
// No Electron import: main, renderer and the unit tests share this file.
import type { EffectValue, HatchEffect } from './types';

export type ParamType = 'range' | 'colour' | 'toggle' | 'select';
export const PARAM_TYPES: ParamType[] = ['range', 'colour', 'toggle', 'select'];

export interface EffectParam {
  /** The CSS custom property the dial writes, such as --type-base. */
  token: string;
  label: string;
  group: string;
  type: ParamType;
  /** A range dial's limits. */
  range?: { min: number; max: number; step: number };
  /** Appended to a range dial's number, such as px or ms. */
  unit?: string;
  /** A select dial's choices, each a CSS value. */
  options?: string[];
  /** Where the dial starts before anyone settles it. */
  default: EffectValue;
  /** The value the user last sent. The dial starts here when it has one. */
  settled?: EffectValue;
  /** One line on why the dial exists. */
  rationale?: string;
}

/** The IDEalize chat, or other agent, that made an effect and hears when the user sends it. */
export interface EffectOwner {
  /** Hatch's id for the agent, such as claude-code.hatch. */
  agent: string;
  /** What the interface shows, such as "Koo Millham · IDEalize". */
  label: string;
  /** The IDEalize chat's session id, when the agent works in IDEalize. */
  chat?: string;
}

export interface Effect {
  id: string;
  name: string;
  createdAt: string;
  params: EffectParam[];
  owner?: EffectOwner;
  project?: string;
  /** The project's tweaks.json this effect was read from. */
  source?: string;
  /** When the user last sent the effect's values. */
  sentAt?: string;
}

export const TOKEN = /^--[a-z0-9][a-z0-9-]{0,63}$/;
const HEX = /^#[0-9a-f]{6}$/i;
const MAX_PARAMS = 40;
/** The group a project's vision dials sit in, which the mixer lists first. */
export const THEME = 'Theme';

const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const finite = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);

/** Expands #abc to #aabbcc and lowercases a colour, or answers null for anything else. */
export function cleanHex(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(t)) return `#${t[1]}${t[1]}${t[2]}${t[2]}${t[3]}${t[3]}`;
  return HEX.test(t) ? t : null;
}

/** Holds a value to what its dial accepts, or answers null when it cannot be read as one. */
export function cleanValue(param: Pick<EffectParam, 'type' | 'range' | 'options'>, v: unknown): EffectValue | null {
  switch (param.type) {
    case 'range': {
      const n = finite(v);
      if (n === null || !param.range) return null;
      const { min, max, step } = param.range;
      const stepped = step > 0 ? Math.round((n - min) / step) * step + min : n;
      return Number(Math.min(max, Math.max(min, stepped)).toFixed(6));
    }
    case 'colour':
      return cleanHex(v);
    case 'toggle':
      return v === true || v === 1 || v === '1' || v === 'true' ? true : v === false || v === 0 || v === '0' || v === 'false' ? false : null;
    case 'select': {
      const s = typeof v === 'string' ? v : typeof v === 'number' ? String(v) : null;
      return s !== null && param.options?.includes(s) ? s : null;
    }
  }
}

/**
 * Reads the dials an agent or a tweaks.json sends. A dial that cannot work is left out and named in `problems`,
 * so the agent can fix it in its next call. Only token names and values come through: no script and no address.
 */
export function parseParams(raw: unknown): { params: EffectParam[]; problems: string[] } {
  const params: EffectParam[] = [];
  const problems: string[] = [];
  if (!Array.isArray(raw)) return { params, problems: ['params must be a list of dials.'] };
  raw.slice(0, MAX_PARAMS).forEach((item, i) => {
    const where = `Dial ${i + 1}`;
    if (!item || typeof item !== 'object') return problems.push(`${where} is not an object.`);
    const p = item as Record<string, unknown>;
    const token = text(p.token, 66).toLowerCase();
    if (!TOKEN.test(token)) return problems.push(`${where}: token ${JSON.stringify(p.token)} must be a CSS custom property such as --type-base, in lower case.`);
    if (params.some((x) => x.token === token)) return problems.push(`${where}: ${token} appears twice, so the second is left out.`);
    const type = (p.type === 'color' ? 'colour' : p.type) as ParamType;
    if (!PARAM_TYPES.includes(type)) return problems.push(`${where} (${token}): type must be one of ${PARAM_TYPES.join(', ')}.`);
    const label = text(p.label, 60) || token.slice(2).replace(/-/g, ' ');
    const group = text(p.group, 40) || 'General';
    const base = { token, label, group, type, ...(text(p.rationale, 200) ? { rationale: text(p.rationale, 200) } : {}) };
    const rawRange = (p.range && typeof p.range === 'object' ? p.range : {}) as Record<string, unknown>;
    let param: EffectParam;
    if (type === 'range') {
      const min = finite(rawRange.min ?? p.min);
      const max = finite(rawRange.max ?? p.max);
      if (min === null || max === null || max <= min) return problems.push(`${where} (${token}): a range needs range.min below range.max.`);
      const step = finite(rawRange.step ?? p.step);
      const range = { min, max, step: step !== null && step > 0 ? step : (max - min) / 100 };
      const unit = text(p.unit, 8);
      if (unit && !/^[a-z%]+$/i.test(unit)) return problems.push(`${where} (${token}): unit ${JSON.stringify(unit)} must be letters or %, such as px, ms or %.`);
      const dflt = cleanValue({ type, range }, rawRange.default ?? p.default) ?? min;
      param = { ...base, type, range, default: dflt, ...(unit ? { unit } : {}) };
    } else if (type === 'select') {
      const options = Array.isArray(p.options) ? [...new Set(p.options.map((o) => (typeof o === 'string' || typeof o === 'number' ? String(o).slice(0, 80) : '')).filter(Boolean))].slice(0, 20) : [];
      if (options.length < 2) return problems.push(`${where} (${token}): a select needs two or more options.`);
      param = { ...base, type, options, default: cleanValue({ type, options }, p.default ?? rawRange.default) ?? options[0]! };
    } else if (type === 'colour') {
      param = { ...base, type, default: cleanHex(p.default ?? rawRange.default) ?? '#000000' };
    } else {
      param = { ...base, type, default: cleanValue({ type }, p.default ?? rawRange.default) ?? false };
    }
    const settled = p.settled === undefined || p.settled === null ? null : cleanValue(param, p.settled);
    params.push(settled === null ? param : { ...param, settled });
  });
  if (raw.length > MAX_PARAMS) problems.push(`An effect holds ${MAX_PARAMS} dials at most, so the rest are left out. Ten to fifteen well-chosen dials work best.`);
  return { params, problems };
}

/** Repairs effects.json. An effect with no working dial goes. */
export function repairEffects(raw: unknown): Effect[] {
  if (!Array.isArray(raw)) return [];
  const out: Effect[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const e = item as Record<string, unknown>;
    const id = text(e.id, 80);
    const { params } = parseParams(e.params);
    if (!id || !params.length || out.some((x) => x.id === id)) continue;
    const o = (e.owner && typeof e.owner === 'object' ? e.owner : null) as Record<string, unknown> | null;
    const owner = o && text(o.agent, 80) ? { agent: text(o.agent, 80), label: text(o.label, 120) || text(o.agent, 80), ...(text(o.chat, 120) ? { chat: text(o.chat, 120) } : {}) } : null;
    out.push({
      id,
      name: text(e.name, 80) || 'Effect',
      createdAt: text(e.createdAt, 40) || new Date(0).toISOString(),
      params,
      ...(owner ? { owner } : {}),
      ...(text(e.project, 80) ? { project: text(e.project, 80) } : {}),
      ...(text(e.source, 1000) ? { source: text(e.source, 1000) } : {}),
      ...(text(e.sentAt, 40) ? { sentAt: text(e.sentAt, 40) } : {}),
    });
  }
  return out;
}

/** Repairs the effects a saved Hatch carries: each effect's id and the values the user set, held to nothing but plain values. */
export function repairHatchEffects(raw: unknown): HatchEffect[] {
  if (!Array.isArray(raw)) return [];
  const out: HatchEffect[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const e = item as Record<string, unknown>;
    const id = text(e.id, 80);
    if (!id || out.some((x) => x.id === id)) continue;
    const values: Record<string, EffectValue> = {};
    if (e.values && typeof e.values === 'object') {
      for (const [k, v] of Object.entries(e.values as Record<string, unknown>)) {
        if (TOKEN.test(k) && (typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && v.length <= 80))) values[k] = v;
      }
    }
    out.push({ id, values });
  }
  return out;
}

/** The value a dial starts from: what the user last sent, or the effect's default. */
export const startValue = (p: EffectParam): EffectValue => p.settled ?? p.default;

/** A dial's current value on one Hatch. */
export function valueOf(p: EffectParam, values: Record<string, EffectValue> | undefined): EffectValue {
  const v = values?.[p.token];
  return v === undefined ? startValue(p) : (cleanValue(p, v) ?? startValue(p));
}

/** The text a dial writes into the CSS custom property. */
export function cssValue(p: EffectParam, v: EffectValue): string {
  if (p.type === 'toggle') return v ? '1' : '0';
  if (p.type === 'range') return `${v}${p.unit ?? ''}`;
  return String(v);
}

/** What the readout beside a dial says. */
export function readout(p: EffectParam, v: EffectValue): string {
  if (p.type === 'toggle') return v ? 'On' : 'Off';
  if (p.type === 'colour') return String(v).toUpperCase();
  return cssValue(p, v);
}

/** The custom properties a Hatch's effects write, in order, so a later effect's dial wins over an earlier one's. */
export function cssVarsFor(onHatch: HatchEffect[] | undefined, library: Effect[]): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const applied of onHatch ?? []) {
    const effect = library.find((e) => e.id === applied.id);
    for (const p of effect?.params ?? []) vars[p.token] = cssValue(p, valueOf(p, applied.values));
  }
  return vars;
}

/** The dials the user moved away from where they started. */
export function changedTokens(effect: Effect, values: Record<string, EffectValue> | undefined): string[] {
  return effect.params.filter((p) => valueOf(p, values) !== startValue(p)).map((p) => p.token);
}

/** The groups in the order the mixer shows them: Theme first, then the order the dials came in. */
export function groupsOf(effect: Effect): { name: string; params: EffectParam[] }[] {
  const names = [...new Set(effect.params.map((p) => p.group))];
  names.sort((a, b) => Number(b.startsWith(THEME)) - Number(a.startsWith(THEME)));
  return names.map((name) => ({ name, params: effect.params.filter((p) => p.group === name) }));
}

/** The note a Send puts in the effect's agent's inbox. The same contract as the tweak harness: these values, and nothing else. */
export function sendMessage(effect: Effect, values: Record<string, EffectValue> | undefined, page: { title: string; url: string }): string {
  const lines = effect.params.map((p) => `  ${p.token}: ${cssValue(p, valueOf(p, values))}`);
  return [
    `The user has sent these settings from Hatch for "${effect.name}" (${effect.id}), tuned on ${page.title ? `"${page.title}" ` : ''}${page.url}.`,
    'Apply exactly these token values, and change nothing else:',
    ...lines,
  ].join('\n');
}

/** The note a chat receives when the user connects it to an effect, so it knows what the user tunes and where the values will come. */
export function connectMessage(effect: Effect, page: { title: string; url: string }): string {
  return [
    `The user has connected you to the effect "${effect.name}" (${effect.id}) in Hatch, and is tuning it on ${page.title ? `"${page.title}" ` : ''}${page.url}.`,
    `Its dials write these CSS custom properties: ${effect.params.map((p) => p.token).join(', ')}. The page changes only where its CSS reads them with var(--token, value).`,
    'When the user presses Send, the settled values arrive in this inbox. get_effect reads the dials at any time.',
  ].join('\n');
}

/** A chat the user can connect an effect to. */
export interface ChatOption {
  id: string;
  /** The chat's agent name and its project, such as "Koo Millham · Hatch". */
  label: string;
  /** The chat's agent name, or its title when it has none. */
  name: string;
  project: string;
}

/**
 * The chats an "@agent or @project" field matches, best first: a name that starts with the words, then a project that does, then any
 * name or project that holds them. An empty field lists every chat.
 */
export function matchChats(chats: ChatOption[], query: string): ChatOption[] {
  const words = query.toLowerCase().replace(/@/g, ' ').split(/\s+/).filter(Boolean);
  if (!words.length) return chats;
  const rank = (c: ChatOption): number => {
    const name = c.name.toLowerCase();
    const project = c.project.toLowerCase();
    const both = `${name} ${project}`;
    if (!words.every((w) => both.includes(w))) return -1;
    const first = words.join(' ');
    if (name.startsWith(first)) return 3;
    if (project.startsWith(first)) return 2;
    return 1;
  };
  return chats
    .map((c, i) => ({ c, i, r: rank(c) }))
    .filter((x) => x.r >= 0)
    .sort((a, b) => b.r - a.r || a.i - b.i)
    .map((x) => x.c);
}

/** Reads a Projject tweaks.json as an effect. Its settled values become the effect's starting values. */
export function effectFromTweaks(raw: unknown, file: string, id: string, now: string): { effect: Effect | null; problems: string[] } {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const { params, problems } = parseParams(source.params);
  if (!params.length) return { effect: null, problems: problems.length ? problems : ['The file holds no dials.'] };
  const project = text(source.project, 80);
  return { effect: { id, name: project ? `${project} dials` : 'Project dials', createdAt: now, params, source: file, ...(project ? { project } : {}) }, problems };
}

/** Finds the CSS custom properties a stylesheet's text reads with var(). */
export function tokensIn(css: string, into: Set<string> = new Set()): Set<string> {
  for (const m of css.matchAll(/var\(\s*(--[a-zA-Z0-9_-]+)/g)) into.add(m[1]!.toLowerCase());
  return into;
}
