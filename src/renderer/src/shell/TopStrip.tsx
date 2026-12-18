import { BackIcon, CheckIcon, ChevronDownIcon, CloseIcon, FeedbackIcon, FitIcon, ForwardIcon, LeftColumnIcon, MutedIcon, PlusIcon, ReleaseIcon, SettingsIcon, SoundIcon } from '../icons';
import { actions, activeTab, fitHatch, hatchLabel, loadStateOf, playingHatches, selectedHatch, tabLabel, useStore } from '../state/store';
import type { Hatch } from '@shared/types';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { pages } from '../canvas/webviews';
import { SoundButton } from '../canvas/HatchOverlay';
import { TitleAddress } from '../canvas/TitleAddress';

/**
 * One row: the left column's switch, the selected Hatch's page history, the canvas and the Hatch it shows (a menu of the canvas's Hatches),
 * the three controls that act on Hatches (new, Fit to view, close), then the mute, Feedback and Settings.
 */
export function TopStrip() {
  const tab = useStore(activeTab);
  const label = useStore((s) => tabLabel(s, activeTab(s)));
  const sidebarOpen = useStore((s) => s.workspace.sidebarOpen);
  const leftOpen = useStore((s) => s.workspace.leftOpen !== false);
  const panel = useStore((s) => s.panel);
  const hatch = useStore(selectedHatch);
  const load = useStore((s) => (hatch ? loadStateOf(s, hatch.id) : null));
  const fit = fitHatch(tab);
  const id = hatch?.id;
  const settings = sidebarOpen && panel === 'settings';
  const feedback = sidebarOpen && panel === 'feedback';

  return (
    <header className="top-strip">
      <button className="round quiet" aria-label={leftOpen ? 'Hide the left column' : 'Show the left column'} title={leftOpen ? 'Hide the left column' : 'Show the left column'} data-detail="Shows or hides your canvases, Hatches, projects and links." data-keys="⌘\" aria-expanded={leftOpen} onClick={actions.toggleLeft} data-testid="left-toggle">
        <LeftColumnIcon />
      </button>
      <div className="strip-nav" role="group" aria-label="Page history">
        <button className="round nav" aria-label="Back" title="Back" data-detail="Goes to the previous page in the selected Hatch." data-keys="⌘[" disabled={!id || !load?.canGoBack} onClick={() => id && pages.back(id)} data-testid="tool-back">
          <BackIcon />
        </button>
        <button className="round nav" aria-label="Forward" title="Forward" data-detail="Goes to the next page in the selected Hatch." data-keys="⌘]" disabled={!id || !load?.canGoForward} onClick={() => id && pages.forward(id)} data-testid="tool-forward">
          <ForwardIcon />
        </button>
      </div>
      <div className="strip-title" onContextMenu={(e) => actions.openContextMenu(e, tab.id, fit?.id ?? null)}>
        <strong data-testid="canvas-title">{label}</strong>
        <span className="strip-sep" aria-hidden="true">/</span>
        <HatchPicker hatches={tab.hatches} hatch={hatch} />
        {fit && <SoundButton hatch={fit} />}
      </div>
      <div className="strip-nav" role="group" aria-label="Hatches">
        <button className="round nav" aria-label="New Hatch" title="New Hatch" data-detail={fit ? 'Opens a page in a new Hatch, filling the view.' : 'Opens a page in a new Hatch on this canvas.'} data-keys="⌘N" onClick={actions.requestNewHatch} data-testid="strip-new-hatch">
          <PlusIcon size={14} />
        </button>
        <button className="round nav" aria-label={fit ? 'Leave Fit to view' : 'Fit to view'} title={fit ? 'Leave Fit to view' : 'Fit to view'} data-detail={fit ? 'Puts this Hatch back on the canvas at its own size.' : 'Fills the canvas with the selected Hatch.'} data-keys={fit ? '⌘F Esc' : '⌘F'} aria-pressed={!!fit} disabled={!hatch} onClick={() => hatch && actions.toggleFit(hatch.id)} data-testid={fit ? 'leave-fit' : 'strip-fit'}>
          {fit ? <ReleaseIcon size={14} /> : <FitIcon size={14} />}
        </button>
        <button className="round nav" aria-label="Close this Hatch" title="Close this Hatch" data-detail="Closes the selected Hatch. Reopen it with ⇧⌘T." data-keys="⌘W" disabled={!hatch} onClick={() => hatch && actions.closeHatch(hatch.id)} data-testid="strip-close">
          <CloseIcon size={12} />
        </button>
      </div>
      <div className="strip-space" />
      <MuteAll />
      <button className={`round quiet${feedback ? ' current' : ''}`} aria-label={feedback ? 'Close feedback' : 'Send feedback'} title={feedback ? 'Close feedback' : 'Send feedback'} data-detail="Tells the people who make Hatch what works and what does not, with a picture of the window." aria-pressed={feedback} onClick={() => actions.togglePanel('feedback')} data-testid="panel-feedback">
        <FeedbackIcon />
      </button>
      <button className={`round quiet${settings ? ' current' : ''}`} aria-label={settings ? 'Close Settings' : 'Settings'} title={settings ? 'Close Settings' : 'Settings'} data-detail="Holds the look, agent connections, Jev, sign-ins and where Hatch keeps its files." aria-pressed={settings} onClick={() => actions.togglePanel('settings')} data-testid="panel-settings">
        <SettingsIcon />
      </button>
    </header>
  );
}

/**
 * The selected Hatch's name with a marker that opens a menu of the canvas's Hatches. A pick selects that Hatch and brings it into view,
 * or swaps it in Fit to view. The menu also turns the name into the page's link.
 */
function HatchPicker({ hatches, hatch }: { hatches: Hatch[]; hatch: Hatch | null }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState({ left: 0, top: 0 });

  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const box = button.current.getBoundingClientRect();
    setSpot({ left: box.left, top: box.bottom + 6 });
    (menu.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]') ?? menu.current?.querySelector('button'))?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = (): void => setOpen(false);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  // A Hatch that closes or changes takes an open link field with it.
  useEffect(() => setEditing(false), [hatch?.id]);

  if (editing && hatch) return <TitleAddress hatch={hatch} editing onDone={() => setEditing(false)} />;

  const count = hatches.length;
  const place = hatch ? hatches.findIndex((h) => h.id === hatch.id) + 1 : 0;
  const name = hatch ? hatchLabel(hatch) : count === 0 ? 'No Hatches yet' : `${count} ${count === 1 ? 'Hatch' : 'Hatches'}`;
  const pick = (run: () => void) => (): void => {
    setOpen(false);
    run();
  };
  const onKey = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...(menu.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
  };

  return (
    <>
      <button
        ref={button}
        className="hatch-picker"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={hatch ? `${name}, Hatch ${place} of ${count}. Choose another Hatch` : `${name}. Choose a Hatch`}
        title={hatch ? `Hatch ${place} of ${count}` : 'Choose a Hatch'}
        data-detail="Lists the Hatches on this canvas. ⌥⌘← and ⌥⌘→ step through them."
        disabled={count === 0}
        onClick={() => setOpen((o) => !o)}
        data-testid="hatch-picker"
      >
        <span data-testid="hatch-picker-name">{name}</span>
        <ChevronDownIcon size={12} />
      </button>
      {open && (
        <div className="menu-scrim" onPointerDown={() => setOpen(false)} onContextMenu={(e) => e.preventDefault()}>
          <div ref={menu} className="menu hatch-menu" role="menu" aria-label="Hatches on this canvas" style={spot} onPointerDown={(e) => e.stopPropagation()} onKeyDown={onKey} data-testid="hatch-menu">
            {hatches.map((h) => (
              <button key={h.id} role="menuitemradio" aria-checked={h.id === hatch?.id} onClick={pick(() => actions.goToHatch(h.id))} data-testid={`hatch-menu-${h.id}`}>
                <span className="hatch-menu-name">{hatchLabel(h)}</span>
                {h.id === hatch?.id && <CheckIcon size={14} />}
              </button>
            ))}
            {hatch && (
              <>
                <hr />
                <button role="menuitem" onClick={pick(() => setEditing(true))} data-testid="hatch-menu-link">
                  Change this page's link…
                </button>
              </>
            )}
            <p className="menu-hint">⌥⌘← and ⌥⌘→ step through the Hatches.</p>
          </div>
        </div>
      )}
    </>
  );
}

/**
 * A speaker that mutes every page on every canvas at once. It shows while any page has played sound, and while the mute is on,
 * and its tooltip names the pages playing, so the user can find them in the Hatches list.
 */
function MuteAll() {
  const all = useStore((s) => s.workspace.muteAll === true);
  const heard = useStore((s) => Object.keys(s.audible).length > 0);
  const playing = useStore((s) => playingHatches(s).map(({ tab, hatch }) => `${hatchLabel(hatch)} (${tabLabel(s, tab)})`).join(', '));
  if (!all && !heard) return null;
  const label = all ? 'Let every page play sound' : 'Mute every page';
  const detail = all ? 'Every page on every canvas is muted. A Hatch you muted on its own stays muted.' : playing ? `Playing now: ${playing}.` : 'Mutes every page on every canvas at once.';
  return (
    <button className={`round quiet sound${all ? ' muted' : ''}`} aria-label={label} title={label} data-detail={detail} data-keys="⇧⌘M" aria-pressed={all} onClick={actions.toggleMuteAll} data-testid="mute-all">
      {all ? <MutedIcon /> : <SoundIcon />}
    </button>
  );
}
