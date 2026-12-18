import { z } from 'zod';
import { cssValue, parseParams, valueOf, type Effect, type EffectParam } from '@shared/effects';
import type { HatchEffect } from '@shared/types';
import { hatchFor, inTabQueue } from '../../agents/agents';
import { newId } from '@shared/workspace';
import { HatchError } from '../../cdp/session';
import { ownerFor } from '../../effects/idealize';
import { effectsStore, putEffect } from '../../effects/store';
import { askGuest, pageFor } from '../../hatches/registry';
import { callInterface } from '../../renderer-rpc';
import { hatch, intent, tool } from './types';

// Effects: a set of dials (CSS custom properties) an agent makes for the page it builds. The user tunes them in the Hatch tab and
// presses Send, which puts the settled values in the agent's inbox. Agents create, read and apply effects; the user alone sends (JJ, 18 Dec 2026).

const dial = z
  .object({
    token: z.string().describe('The CSS custom property the dial writes on the page root, such as --type-base. The page must read it with var(--type-base, 16px).'),
    label: z.string().optional().describe('What the user sees, such as "Base size".'),
    group: z.string().optional().describe('Motion, Typography, Space, Shape, Colour, Component:<name>, or Theme for the vision dials. Theme lists first.'),
    type: z.enum(['range', 'colour', 'toggle', 'select']),
    range: z.object({ min: z.number(), max: z.number(), step: z.number().optional(), default: z.number().optional() }).optional().describe('A range dial’s limits and start.'),
    unit: z.string().optional().describe('Appended to a range value, such as px, ms, rem or %.'),
    options: z.array(z.string()).optional().describe('A select dial’s choices, each a CSS value.'),
    default: z.union([z.number(), z.string(), z.boolean()]).optional().describe('Where the dial starts: a #rrggbb colour, an option, or true or false. A range starts at range.default.'),
    rationale: z.string().optional().describe('One line on what the dial serves.'),
  })
  .strict();

interface HatchEffects {
  url: string;
  title: string;
  effects: HatchEffect[];
}

/** The tokens of an effect that the page does not read, which change nothing until the page uses them. */
async function unread(hatchId: string, params: EffectParam[]): Promise<string[] | null> {
  const page = pageFor(hatchId);
  if (!page) return null;
  const read = await askGuest<string[]>(page.guest, 'tokens-read', null);
  if (!read) return null;
  return params.map((p) => p.token).filter((t) => !read.includes(t));
}

const wiring = (missing: string[] | null): string =>
  missing === null
    ? ''
    : missing.length
      ? `\nThe page reads none of these tokens yet, so their dials change nothing: ${missing.join(', ')}. Use each in the page's CSS with a fallback, such as var(${missing[0]}, <value>), and the dial takes hold.`
      : '\nThe page reads every token, so each dial changes the page live.';

const describe = (e: Effect, values?: Record<string, unknown>): string =>
  [
    `${e.id}  ${JSON.stringify(e.name)}${e.owner ? `, made by ${e.owner.label}` : ''}${e.project ? `, project ${e.project}` : ''}${e.sentAt ? `, last sent ${e.sentAt}` : ''}`,
    ...e.params.map((p) => `  ${p.token}  ${p.group} / ${p.label}, ${p.type}${p.range ? ` ${p.range.min}–${p.range.max}${p.unit ?? ''}` : ''}${p.options ? ` [${p.options.join(', ')}]` : ''}: ${cssValue(p, valueOf(p, values as never))}${p.settled !== undefined ? ` (settled ${cssValue(p, p.settled)})` : ''}`),
  ].join('\n');

export const effectTools = [
  tool({
    name: 'create_effect',
    description:
      'Makes an effect: a set of dials for the page you are building, which the user tunes in the Hatch tab while the page changes live. Each dial writes one CSS custom property on the page root, so give the page its design values as tokens with fallbacks, such as var(--motion-unit, 180ms). Ten to fifteen dials an art director would reach for beat fifty raw ones, and a Theme group holds the dials that make this design its own. The effect attaches to your current Hatch, and you are its agent: when the user presses Send, the settled values arrive in your inbox, or with your next Hatch reply. Call list_effects first, since an existing effect may fit.',
    shape: { name: z.string().min(1).max(80), params: z.array(dial).min(1).max(40), project: z.string().max(80).optional(), hatch, intent },
    summary: (a) => `create_effect ${a.name}`,
    async run(a, ctx) {
      const { tabId, hatchId } = await hatchFor(ctx.agent, a.hatch);
      if (!hatchId) throw new HatchError('Open a page first: an effect attaches to a Hatch. Call navigate or open_hatch.');
      ctx.at(tabId, hatchId);
      const { params, problems } = parseParams(a.params);
      if (!params.length) throw new HatchError(`None of the dials can work:\n${problems.join('\n')}`);
      const effect: Effect = { id: newId('fx'), name: a.name.trim(), createdAt: new Date().toISOString(), params, owner: await ownerFor(ctx.agent.id, ctx.chat), ...(a.project ? { project: a.project.trim() } : {}) };
      await putEffect(effect);
      await inTabQueue(tabId, () => callInterface('attachEffect', { hatchId, effectId: effect.id }));
      const missing = await unread(hatchId, params);
      return [
        `Created effect ${effect.id} with ${params.length} dial${params.length === 1 ? '' : 's'} and attached it to Hatch ${hatchId}. The Hatch tab lists it, and the user tunes it there.`,
        problems.length ? `Left out:\n${problems.join('\n')}` : '',
        ctx.chat ? 'When the user presses Send, the settled values arrive in this chat’s inbox.' : 'When the user presses Send, the settled values arrive with your next Hatch reply.',
        wiring(missing).trim(),
      ]
        .filter(Boolean)
        .join('\n');
    },
  }),
  tool({
    name: 'list_effects',
    description: 'Lists the effects in the library on this Mac, each with its dials and who made it. Read it before create_effect, since an existing effect may fit the page, and apply_effect puts one on a Hatch.',
    shape: { query: z.string().max(80).optional().describe('Words that the effect’s name, project or tokens hold.'), intent },
    readOnly: true,
    async run(a) {
      const words = (a.query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
      const all = await effectsStore.read();
      const found = all.filter((e) => words.every((w) => `${e.name} ${e.project ?? ''} ${e.params.map((p) => `${p.token} ${p.label}`).join(' ')}`.toLowerCase().includes(w)));
      if (!found.length) return all.length ? `No effect matches ${JSON.stringify(a.query)}. The library holds ${all.length}.` : 'The library holds no effects yet. Make one with create_effect.';
      return found.map((e) => describe(e)).join('\n\n');
    },
  }),
  tool({
    name: 'get_effect',
    description: 'Reads one effect: its dials, the values the user last sent, and the values its dials hold on your current Hatch now, which the user may have moved without sending.',
    shape: { effect: z.string().describe('The effect id, such as fx_…'), hatch, intent },
    readOnly: true,
    async run(a, ctx) {
      const effect = (await effectsStore.read()).find((e) => e.id === a.effect);
      if (!effect) throw new HatchError(`No effect has the id ${a.effect}. Call list_effects to see them.`);
      const { tabId, hatchId } = await hatchFor(ctx.agent, a.hatch);
      ctx.at(tabId, hatchId);
      const on = hatchId ? await callInterface<HatchEffects>('hatchEffects', { hatchId }) : null;
      const applied = on?.effects.find((e) => e.id === effect.id);
      return applied
        ? `On Hatch ${hatchId}, with the values its dials hold now:\n${describe(effect, applied.values)}`
        : `${describe(effect)}\nThe effect is not on your current Hatch. apply_effect puts it there.`;
    },
  }),
  tool({
    name: 'apply_effect',
    description: 'Puts an effect from the library on a Hatch, so the user can tune it there, and may set some of its dials. A dial you set changes the page at once.',
    shape: { effect: z.string().describe('The effect id, such as fx_…'), values: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])).optional().describe('Dial values by token, such as {"--type-base": 17}.'), hatch, intent },
    summary: (a) => `apply_effect ${a.effect}`,
    async run(a, ctx) {
      const effect = (await effectsStore.read()).find((e) => e.id === a.effect);
      if (!effect) throw new HatchError(`No effect has the id ${a.effect}. Call list_effects to see them.`);
      const { tabId, hatchId } = await hatchFor(ctx.agent, a.hatch);
      if (!hatchId) throw new HatchError('Open a page first: an effect attaches to a Hatch.');
      ctx.at(tabId, hatchId);
      const unknown = Object.keys(a.values ?? {}).filter((t) => !effect.params.some((p) => p.token === t));
      if (unknown.length) throw new HatchError(`The effect has no dial for ${unknown.join(', ')}. Its tokens are ${effect.params.map((p) => p.token).join(', ')}.`);
      await inTabQueue(tabId, () => callInterface('attachEffect', { hatchId, effectId: effect.id, values: a.values ?? {} }));
      const missing = await unread(hatchId, effect.params);
      return `Applied ${effect.id} ${JSON.stringify(effect.name)} to Hatch ${hatchId}.${wiring(missing)}`;
    },
  }),
];
