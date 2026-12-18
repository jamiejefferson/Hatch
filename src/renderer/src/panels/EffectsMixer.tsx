import { useEffect, useRef, useState } from 'react';
import { changedTokens, groupsOf, matchChats, readout, startValue, valueOf, type ChatOption, type Effect, type EffectParam } from '@shared/effects';
import type { EffectValue, Hatch } from '@shared/types';
import { BackIcon, ChevronDownIcon, ChevronIcon, LockIcon } from '../icons';
import { actions, hatchLabel, useStore } from '../state/store';

/** When the effect was last sent, in words. */
export function sentAgo(at: string | undefined, now = Date.now()): string {
  if (!at) return '';
  const seconds = Math.max(0, (now - Date.parse(at)) / 1000);
  if (seconds < 60) return 'Sent just now';
  if (seconds < 3600) return `Sent ${Math.round(seconds / 60)} min ago`;
  return `Sent ${new Date(at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`;
}

/**
 * One effect's dials, in the Hatch tab below its tab row, while the page stays in view beside it. Each dial writes one CSS custom property
 * on the page, live. A double-click puts a dial back where it started. Send settles the values and delivers them to the effect's agent.
 */
export function EffectsMixer({ hatch, effect }: { hatch: Hatch; effect: Effect }) {
  const values = hatch.effects?.find((e) => e.id === effect.id)?.values ?? {};
  const read = useStore((s) => s.tokensRead[hatch.id]);
  const sending = useStore((s) => s.sending === effect.id);
  const changed = changedTokens(effect, values);
  const groups = groupsOf(effect);
  const [shut, setShut] = useState<string[]>([]);
  const set = (p: EffectParam, v: EffectValue): void => actions.setEffectValue(hatch.id, effect.id, p.token, v);
  const reset = (p: EffectParam): void => actions.resetEffectValue(hatch.id, effect.id, p.token);
  const sent = sentAgo(effect.sentAt);
  const [changing, setChanging] = useState(false);
  const connecting = !effect.owner || changing;

  return (
    <div className="mixer" data-testid="effects-mixer">
      <header className="mixer-head">
        <button className="round small quiet" aria-label="Back to the Hatch" title="Back to the Hatch" onClick={actions.closeMixer} data-testid="mixer-back">
          <BackIcon size={14} />
        </button>
        <h1 className="panel-title grow">{effect.name}</h1>
      </header>
      <p className="mixer-sub" data-testid="mixer-sub">
        On {hatchLabel(hatch)}
        {sent && ` · ${sent}`}
      </p>

      <div className="mixer-groups">
        {groups.map((g) => {
          const open = !shut.includes(g.name);
          return (
            <section key={g.name} className="mixer-group">
              <button className="mixer-fold" aria-expanded={open} onClick={() => setShut((s) => (open ? [...s, g.name] : s.filter((x) => x !== g.name)))} data-testid={`fold-${g.name}`}>
                {open ? <ChevronDownIcon size={12} /> : <ChevronIcon size={12} />}
                {g.name}
              </button>
              {open && g.params.map((p) => <Dial key={p.token} param={p} value={valueOf(p, values)} unread={read ? !read.includes(p.token) : false} onChange={(v) => set(p, v)} onReset={() => reset(p)} />)}
            </section>
          );
        })}
      </div>

      <footer className="mixer-foot">
        {connecting ? (
          <ConnectAgent hatchId={hatch.id} effectId={effect.id} current={effect.owner?.label ?? null} onDone={() => setChanging(false)} />
        ) : (
          <p className="agent-line" data-testid="mixer-agent">
            <span className="agent-badge" aria-hidden="true">
              {effect.owner!.label.slice(0, 1).toUpperCase()}
            </span>
            <span className="agent-name">{effect.owner!.label}</span>
            <span className="agent-state">Connected</span>
            <button className="text-button" title="Connect another agent" data-detail="Names another IDEalize chat to receive this effect's values." onClick={() => setChanging(true)} data-testid="mixer-change-agent">
              Change
            </button>
          </p>
        )}
        <button
          className="button primary wide"
          disabled={connecting || sending}
          data-detail={effect.owner ? `Settles these values and puts them in ${effect.owner.label}'s inbox, to build into the page.` : undefined}
          onClick={() => void actions.sendEffect(hatch.id, effect.id)}
          data-testid="mixer-send"
        >
          {sending ? 'Sending…' : effect.sentAt && !changed.length ? 'Send again' : 'Send'}
        </button>
      </footer>
    </div>
  );
}

/**
 * The mixer's foot for an effect with no agent, or one the user reconnects: an "@agent or @project" field that lists IDEalize's chats as
 * the user types, and Connect Agent, which makes the chosen chat the effect's owner.
 */
function ConnectAgent({ hatchId, effectId, current, onDone }: { hatchId: string; effectId: string; current: string | null; onDone(): void }) {
  const [chats, setChats] = useState<ChatOption[] | null>(null);
  const [problem, setProblem] = useState('');
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<ChatOption | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  // IDEalize may hand Hatch its key after the mixer opens, and chats open and close, so a failed list tries again every two seconds
  // and the field asks afresh each time it takes the focus.
  const [ask, setAsk] = useState(0);
  useEffect(() => {
    let live = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    void window.hatch.listChats().then((r) => {
      if (!live) return;
      if (r.ok) {
        setChats(r.value);
        setProblem('');
      } else {
        setProblem(r.error);
        retry = setTimeout(() => setAsk((n) => n + 1), 2000);
      }
    });
    return () => {
      live = false;
      clearTimeout(retry);
    };
  }, [ask]);
  useEffect(() => {
    if (current) field.current?.focus();
  }, [current]);

  const matches = matchChats(chats ?? [], query).slice(0, 8);
  const pick = (c: ChatOption): void => {
    setPicked(c);
    setQuery(`@${c.label}`);
    setOpen(false);
  };
  const connect = async (): Promise<void> => {
    if (!picked || busy) return;
    setBusy(true);
    const done = await actions.connectEffect(hatchId, effectId, picked);
    setBusy(false);
    if (done) onDone();
  };

  return (
    <div className="connect-agent" data-testid="connect-agent">
      <p className="agent-line none" data-testid="mixer-agent">
        <span className="agent-badge none" aria-hidden="true">
          <LockIcon size={10} />
        </span>
        {current ? `Connected to ${current}. Name another agent to take its place.` : 'No agent connected'}
      </p>
      <div className="connect-row">
        <div className="connect-field">
          <input
            ref={field}
            role="combobox"
            aria-expanded={open && matches.length > 0}
            aria-controls="connect-options"
            aria-label="An IDEalize agent or project"
            placeholder="@agent or project…"
            value={query}
            disabled={!chats}
            onFocus={() => {
              setOpen(true);
              setAsk((n) => n + 1);
            }}
            onBlur={() => setTimeout(() => setOpen(false), 120)}
            onChange={(e) => {
              setQuery(e.target.value);
              setPicked(null);
              setActive(0);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') setActive((a) => Math.min(a + 1, matches.length - 1));
              else if (e.key === 'ArrowUp') setActive((a) => Math.max(a - 1, 0));
              else if (e.key === 'Enter') {
                if (picked) void connect();
                else if (matches[active]) pick(matches[active]!);
              } else if (e.key === 'Escape' && current) onDone();
              else return;
              e.preventDefault();
            }}
            data-testid="connect-field"
          />
          {open && matches.length > 0 && (
            <ul className="connect-options" id="connect-options" role="listbox" data-testid="connect-options">
              {matches.map((c, i) => (
                <li key={c.id} role="option" aria-selected={i === active} className={i === active ? 'active' : undefined} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(c)} data-testid={`connect-option-${c.id}`}>
                  <span className="agent-badge" aria-hidden="true">
                    {c.name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="option-name">{c.name}</span>
                  {c.project && <span className="option-project">{c.project}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
        <button className="button dark" disabled={!picked || busy} onClick={() => void connect()} data-testid="connect-agent-button">
          {busy ? 'Connecting…' : 'Connect Agent'}
        </button>
      </div>
      {problem && <p className="hint" data-testid="connect-problem">{problem}</p>}
      {chats && !chats.length && <p className="hint">IDEalize has no chats open. Start one, then come back to connect it.</p>}
      {chats && chats.length > 0 && open && !matches.length && <p className="hint">No IDEalize chat or project matches “{query.replace(/^@/, '')}”.</p>}
      {current && (
        <button className="text-button" onClick={onDone} data-testid="connect-cancel">
          Keep {current}
        </button>
      )}
    </div>
  );
}

function Dial({ param: p, value, unread, onChange, onReset }: { param: EffectParam; value: EffectValue; unread: boolean; onChange(v: EffectValue): void; onReset(): void }) {
  const moved = value !== startValue(p);
  const note = unread ? `This page does not read ${p.token}, so the dial changes nothing yet. Ask the agent to use var(${p.token}) in the page's CSS.` : (p.rationale ?? '');
  const label = (
    <span className={`dial-label${unread ? ' unread' : ''}`} title={note || undefined}>
      {p.label}
      {moved && <span className="changed-dot" role="img" aria-label="Moved from where it started" />}
      {unread && <span className="dial-unread">Not read by this page</span>}
    </span>
  );
  const testId = `dial-${p.token.slice(2)}`;

  if (p.type === 'colour') {
    return (
      <label className="dial dial-colour" onDoubleClick={onReset} data-testid={testId}>
        <input type="color" value={String(value)} onChange={(e) => onChange(e.target.value)} aria-label={`${p.label} colour`} />
        {label}
        <span className="mono dial-value">{readout(p, value)}</span>
      </label>
    );
  }
  if (p.type === 'toggle') {
    return (
      <button role="switch" aria-checked={value === true} className="switch-row dial-toggle" onClick={() => onChange(!value)} onDoubleClick={onReset} data-testid={testId}>
        {label}
        <span className="switch" aria-hidden="true" />
      </button>
    );
  }
  if (p.type === 'select') {
    return (
      <label className="dial dial-select" onDoubleClick={onReset} data-testid={testId}>
        {label}
        <select value={String(value)} onChange={(e) => onChange(e.target.value)} aria-label={p.label}>
          {p.options!.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      </label>
    );
  }
  const { min, max, step } = p.range!;
  const fill = `${((Number(value) - min) / (max - min)) * 100}%`;
  return (
    <div className="dial dial-range" onDoubleClick={onReset} data-testid={testId}>
      <div className="dial-row">
        {label}
        <span className="mono dial-value">{readout(p, value)}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={Number(value)} style={{ '--fill': fill } as React.CSSProperties} onChange={(e) => onChange(Number(e.target.value))} aria-label={p.label} aria-valuetext={readout(p, value)} />
    </div>
  );
}
