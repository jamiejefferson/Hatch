import { describe, expect, it } from 'vitest';
import { changedTokens, cleanValue, connectMessage, cssVarsFor, effectFromTweaks, groupsOf, matchChats, parseParams, repairEffects, repairHatchEffects, sendMessage, tokensIn, valueOf, type Effect } from '@shared/effects';
import { repairHatch } from '@shared/workspace';

const dials = [
  { token: '--type-base', label: 'Base size', group: 'Typography', type: 'range', range: { min: 14, max: 24, step: 0.5, default: 16 }, unit: 'px', settled: 17 },
  { token: '--grain', label: 'Grain', group: 'Theme', type: 'toggle', default: true },
  { token: '--ink', label: 'Ink', group: 'Colour', type: 'color', default: '#ABC' },
  { token: '--ease', label: 'Ease', group: 'Motion', type: 'select', options: ['ease-out', 'linear'], default: 'linear' },
];

const effect = (): Effect => ({ id: 'fx_1', name: 'Blueprint paper', createdAt: '2026-12-18T00:00:00Z', params: parseParams(dials).params });

describe('effect dials', () => {
  it('reads the tweak harness shape, with colour spelt either way', () => {
    const { params, problems } = parseParams(dials);
    expect(problems).toEqual([]);
    expect(params.map((p) => [p.token, p.type, p.default])).toEqual([
      ['--type-base', 'range', 16],
      ['--grain', 'toggle', true],
      ['--ink', 'colour', '#aabbcc'],
      ['--ease', 'select', 'linear'],
    ]);
    expect(params[0]!.settled).toBe(17);
  });

  it('leaves out a dial that cannot work and says why', () => {
    const { params, problems } = parseParams([
      { token: 'type-base', type: 'range', range: { min: 0, max: 1 } },
      { token: '--a', type: 'range', range: { min: 4, max: 2 } },
      { token: '--b', type: 'script' },
      { token: '--c', type: 'range', range: { min: 0, max: 10 }, unit: 'px;color:red' },
      { token: '--d', type: 'select', options: ['one'] },
      { token: '--e', type: 'toggle' },
      { token: '--e', type: 'toggle' },
    ]);
    expect(params.map((p) => p.token)).toEqual(['--e']);
    expect(problems).toHaveLength(6);
    expect(problems[0]).toMatch(/CSS custom property/);
    expect(problems[3]).toMatch(/unit/);
  });

  it('holds values to their dial', () => {
    const [range, toggle, colour, select] = parseParams(dials).params;
    expect(cleanValue(range!, 99)).toBe(24);
    expect(cleanValue(range!, 16.3)).toBe(16.5);
    expect(cleanValue(range!, '15')).toBe(15);
    expect(cleanValue(toggle!, 0)).toBe(false);
    expect(cleanValue(colour!, 'red')).toBeNull();
    expect(cleanValue(colour!, '#FFF')).toBe('#ffffff');
    expect(cleanValue(select!, 'bounce')).toBeNull();
  });

  it('writes CSS values, and a later effect wins a shared token', () => {
    const a = effect();
    const b: Effect = { ...a, id: 'fx_2', params: parseParams([{ token: '--type-base', type: 'range', range: { min: 10, max: 30 }, unit: 'rem', default: 2 }]).params };
    expect(cssVarsFor([{ id: 'fx_1', values: { '--grain': false } }], [a, b])).toEqual({ '--type-base': '17px', '--grain': '0', '--ink': '#aabbcc', '--ease': 'linear' });
    expect(cssVarsFor([{ id: 'fx_1', values: {} }, { id: 'fx_2', values: { '--type-base': 12 } }], [a, b])['--type-base']).toBe('12rem');
    expect(cssVarsFor([{ id: 'gone', values: {} }], [a])).toEqual({});
  });

  it('starts a dial at its settled value and marks the ones the user moved', () => {
    const e = effect();
    expect(valueOf(e.params[0]!, {})).toBe(17);
    expect(valueOf(e.params[0]!, { '--type-base': 'nonsense' })).toBe(17);
    expect(changedTokens(e, { '--type-base': 17 })).toEqual([]);
    expect(changedTokens(e, { '--type-base': 20, '--grain': true })).toEqual(['--type-base']);
  });

  it('lists the Theme group first', () => {
    expect(groupsOf(effect()).map((g) => g.name)).toEqual(['Theme', 'Typography', 'Colour', 'Motion']);
  });

  it('writes the note a Send delivers with every value', () => {
    const text = sendMessage(effect(), { '--type-base': 20 }, { title: 'Pricing', url: 'http://pricing.localhost:4282/' });
    expect(text).toContain('Apply exactly these token values, and change nothing else:');
    expect(text).toContain('  --type-base: 20px');
    expect(text).toContain('  --grain: 1');
    expect(text).toContain('"Pricing"');
  });

  it('repairs the library and the values a Hatch saves', () => {
    expect(repairEffects([{ id: 'fx_1', name: 'A', params: dials, owner: { agent: 'koo', label: 'Koo · IDEalize', chat: 'session-1' } }, { id: 'fx_2', params: [] }, 'x'])).toHaveLength(1);
    expect(repairHatchEffects([{ id: 'fx_1', values: { '--a': 2, 'b': 3, '--c': { x: 1 } } }, { id: 'fx_1' }])).toEqual([{ id: 'fx_1', values: { '--a': 2 } }]);
    expect(repairHatch({ url: 'https://a.test/', effects: [{ id: 'fx_1', values: { '--a': 1 } }] })?.effects).toEqual([{ id: 'fx_1', values: { '--a': 1 } }]);
    expect(repairHatch({ url: 'https://a.test/' })).not.toHaveProperty('effects');
  });

  it('reads a project tweaks.json as an effect', () => {
    const { effect: e } = effectFromTweaks({ project: 'Indy', params: dials }, '/p/tweaks.json', 'fx_project_indy', 'now');
    expect(e?.name).toBe('Indy dials');
    expect(e?.source).toBe('/p/tweaks.json');
    expect(effectFromTweaks({}, '/p/tweaks.json', 'x', 'now').effect).toBeNull();
  });

  it('finds the tokens a stylesheet reads', () => {
    expect([...tokensIn(':root{--a:1} body{margin:var(--space-unit, 4px);color:var( --Ink)}')]).toEqual(['--space-unit', '--ink']);
  });
});

describe('connecting a chat', () => {
  const chats = [
    { id: 'a', name: 'Wan Sandage', project: 'Hatch', label: 'Wan Sandage · Hatch' },
    { id: 'b', name: 'Koo Millham', project: 'IDEalize', label: 'Koo Millham · IDEalize' },
    { id: 'c', name: 'R2-D2', project: 'Koolio', label: 'R2-D2 · Koolio' },
  ];
  it('matches a name before a project, and an @ changes nothing', () => {
    expect(matchChats(chats, '@koo').map((c) => c.id)).toEqual(['b', 'c']);
    expect(matchChats(chats, 'hatch').map((c) => c.id)).toEqual(['a']);
    expect(matchChats(chats, '@koo idealize').map((c) => c.id)).toEqual(['b']);
    expect(matchChats(chats, '')).toHaveLength(3);
    expect(matchChats(chats, '@nobody')).toEqual([]);
  });
  it('tells the chat which tokens its page must read', () => {
    const effect = { id: 'fx_1', name: 'Blueprint paper', createdAt: '', params: [{ token: '--paper', label: 'Paper', group: 'Colour', type: 'colour' as const, default: '#00438a' }] };
    const note = connectMessage(effect, { title: 'Blueprint | Acme', url: 'http://x/' });
    expect(note).toContain('connected you to the effect "Blueprint paper" (fx_1)');
    expect(note).toContain('--paper');
  });
});
