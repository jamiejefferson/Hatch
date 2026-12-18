import { useState } from 'react';
import type { Rect } from '@shared/geometry';
import type { Hatch } from '@shared/types';
import { CloseIcon, FitIcon, MutedIcon, SoundIcon } from '../icons';
import { actions, hatchLabel, loadStateOf, useStore } from '../state/store';
import { startDrag } from './drag';
import { AgentView } from './AgentView';
import { CommentLayer } from './Comments';
import { ConsentNotice, PageDialog, PopupNotice, ViewRequestNotice } from './HatchNotices';
import { pages } from './webviews';
import { TitleAddress } from './TitleAddress';

interface Props {
  tabId: string;
  hatch: Hatch;
  /** The page's viewport in CSS pixels. */
  size: Rect;
  /** The same rectangle in screen pixels inside the canvas area. */
  screen: Rect;
  zoom: number;
  selected: boolean;
  /** Fit to view docks the header as a toolbar. */
  docked: boolean;
  /** The Hatch is one of several selected items. */
  inSelection?: boolean;
}

const BAR_MIN = 200;
/** Below this zoom the canvas is an overview, so the selected Hatch keeps its title and shows the bar only under the pointer. */
const BAR_ZOOM = 0.5;

/** The control bar stays on screen while part of its Hatch is, so its buttons remain reachable on a Hatch panned half out of view. */
function barBox(screen: Rect): { left: number; top: number; width: number } {
  const right = screen.x + Math.max(screen.width, BAR_MIN);
  const left = Math.min(Math.max(screen.x, 8), right - BAR_MIN);
  // A Hatch whose top edge has scrolled above the canvas keeps its bar at the canvas top, until the Hatch itself leaves.
  const top = Math.min(Math.max(screen.y - 34, 4), screen.y + screen.height - 34);
  return { left, top, width: right - left };
}

/** An unselected Hatch carries its title alone, cut to the Hatch's width on screen, so a zoomed-out canvas stays clear of controls. */
const labelBox = (screen: Rect): { left: number; top: number; width: number } => ({ left: screen.x, top: screen.y - 32, width: Math.max(screen.width, 24) });

/** The notice sits at the top left of its Hatch and stays inside the canvas area, so the sidebar never cuts off its buttons. */
function noticeBox(screen: Rect, canvasWidth: number): { left: number; top: number; width: number } {
  const width = Math.min(520, canvasWidth - 32);
  const left = Math.min(Math.max(screen.x + 16, 16), canvasWidth - width - 16);
  return { left, top: Math.max(screen.y, 8) + 12, width };
}

/**
 * A speaker beside a Hatch's title while its page plays sound, and while it is muted. A press mutes the Hatch or lets it play again.
 * While every page is muted, the speaker shows muted and a press lets every page play again.
 */
export function SoundButton({ hatch, size = 14, testId = `sound-${hatch.id}` }: { hatch: Hatch; size?: number; testId?: string }) {
  const audible = useStore((s) => s.audible[hatch.id] === true);
  const all = useStore((s) => s.workspace.muteAll === true);
  if (!audible && !hatch.muted) return null;
  const muted = all || hatch.muted === true;
  const label = all && !hatch.muted ? 'Let every page play sound' : hatch.muted ? 'Let this Hatch play sound' : 'Mute this Hatch';
  const detail = all && !hatch.muted ? 'Every page is muted. The speaker in the top bar mutes them all and lets them play again.' : undefined;
  return (
    <button className={`round small quiet sound${muted ? ' muted' : ''}`} aria-label={label} title={label} data-detail={detail} aria-pressed={muted} onClick={(e) => { e.stopPropagation(); if (all && !hatch.muted) actions.toggleMuteAll(); else actions.toggleMute(hatch.id); }} data-testid={testId}>
      {muted ? <MutedIcon size={size} /> : <SoundIcon size={size} />}
    </button>
  );
}

/** Everything Hatch draws around a page. It sits above the canvas and never scales, so it stays crisp at every zoom. */
export function HatchOverlay({ tabId, hatch, screen, zoom, selected, docked, inSelection }: Props) {
  const [hover, setHover] = useState(false);
  const [editing, setEditing] = useState(false);
  const load = useStore((s) => loadStateOf(s, hatch.id));
  const work = useStore((s) => s.work.hatches[hatch.id]);
  const working = work !== undefined;
  const act = useStore((s) => s.acts[hatch.id]);
  const request = useStore((s) => s.viewRequests[hatch.id]);
  const dialog = useStore((s) => s.dialogs[hatch.id]);
  const consent = useStore((s) => s.consents[hatch.id]);
  const popup = useStore((s) => s.popups[hatch.id]);
  const viewport = useStore((s) => s.viewport);
  const id = hatch.id;

  const resize = (axis: 'x' | 'y' | 'both') => (e: React.PointerEvent) => {
    e.stopPropagation();
    startDrag(e, {
      cursor: axis === 'x' ? 'ew-resize' : axis === 'y' ? 'ns-resize' : 'nwse-resize',
      onMove: (dx, dy) => actions.resizeHatch(id, axis === 'y' ? hatch.width : hatch.width + dx / zoom, axis === 'x' ? hatch.height : hatch.height + dy / zoom),
    });
  };

  const move = (e: React.PointerEvent): void => {
    if (docked || (e.target as HTMLElement).closest('button')) return;
    // Shift-click adds this Hatch to the selection, or takes it out.
    if (e.shiftKey && e.button === 0) {
      e.preventDefault();
      return actions.toggleSelected(id);
    }
    // Cmd-drag, or Option-drag as in Figma, leaves this Hatch, or the selection it sits in, in place and drags a copy.
    if (e.metaKey || e.altKey) {
      const copy = actions.beginCopy(id);
      return startDrag(e, {
        cursor: 'copy',
        onMove: (dx, dy) => copy.to(dx / zoom, dy / zoom),
        onEnd: (moved) => {
          copy.end(moved);
          if (!moved) actions.select(id);
        },
      });
    }
    // A click on the title, with no drag, turns it into the page's link.
    const onTitle = (e.target as HTMLElement).closest('.hatch-title') !== null;
    // The selection moves together when this Hatch is part of it, and a group moves as one. A locked group stays put.
    const drag = actions.beginMove(id);
    startDrag(e, {
      cursor: drag ? 'grabbing' : 'not-allowed',
      onMove: (dx, dy) => drag?.to(dx / zoom, dy / zoom),
      onEnd: (moved) => {
        drag?.end(moved);
        if (moved) return;
        actions.select(id);
        if (onTitle) setEditing(true);
      },
    });
  };

  const run = (run: () => void) => (): void => {
    actions.select(id);
    run();
  };

  const menu = (e: React.MouseEvent): void => actions.openContextMenu(e, tabId, id);
  // A bar wider than its Hatch would sit over the Hatch beside it.
  const compact = zoom < BAR_ZOOM || screen.width < BAR_MIN;

  // The title row holds the two controls that act on the frame itself: always on the selected Hatch, and under the pointer on any other. Page tools sit in the toolbar.
  const title = <TitleAddress hatch={hatch} editing={editing} onDone={() => setEditing(false)} />;
  const header = docked ? null : (selected && !compact) || hover || editing ? (
    <div className={`hatch-bar${selected ? ' selected' : ''}`} style={barBox(screen)} onPointerDown={move} onPointerLeave={() => setHover(false)} onContextMenu={menu} data-testid={`header-${id}`}>
      {working && <span className="working-dot" role="status" aria-label="An agent is working in this Hatch" />}
      {title}
      <SoundButton hatch={hatch} />
      <button className="round small quiet" aria-label="Fit to view" title="Fit to view" data-detail="Fills the canvas with this page. Swipe sideways with two fingers to go back or forward." data-keys="⌘F" aria-pressed={false} onClick={run(() => actions.toggleFit(id))} data-testid="fit-toggle">
        <FitIcon size={14} />
      </button>
      <button className="round small quiet" aria-label="Close this Hatch" title="Close this Hatch" data-detail="Closes the page. Reopen it with ⇧⌘T." data-keys="⌘W" onClick={() => actions.closeHatch(id)} data-testid={`bar-close-${id}`}>
        <CloseIcon size={12} />
      </button>
    </div>
  ) : (
    <div className={`hatch-label${selected ? ' selected' : ''}`} style={labelBox(screen)} onPointerDown={move} onPointerEnter={() => setHover(true)} onContextMenu={menu} data-testid={`header-${id}`}>
      {working && <span className="working-dot" role="status" aria-label="An agent is working in this Hatch" />}
      {title}
      <SoundButton hatch={hatch} />
    </div>
  );

  const box = { left: screen.x, top: screen.y, width: screen.width, height: screen.height };

  return (
    <>
      {header}
      {(!docked || working) && (
        <div className={`hatch-border${selected && !docked ? ' selected' : ''}${inSelection && !docked ? ' in-selection' : ''}${working ? ' working' : ''}`} style={box} data-testid={working ? `in-use-${id}` : inSelection ? `in-selection-${id}` : undefined}>
          {working && (
            <span className="sparkle" aria-hidden="true" data-testid={`sparkle-${id}`}>
              <svg viewBox="0 0 16 16" width="16" height="16">
                <path d="M8 0 Q8.9 7.1 16 8 Q8.9 8.9 8 16 Q7.1 8.9 0 8 Q7.1 7.1 8 0Z" fill="currentColor" />
              </svg>
            </span>
          )}
        </div>
      )}
      {act && hatch.view === 'page' && (
        <div className="hatch-layer agent-act-layer" style={box}>
          <div key={act.at} className={`agent-act ${act.kind}`} style={{ left: act.box.x * zoom - 4, top: act.box.y * zoom - 4, width: act.box.width * zoom + 8, height: act.box.height * zoom + 8 }} data-testid={`agent-act-${id}`} />
        </div>
      )}
      {work && (
        <div className="in-use" style={{ left: screen.x + 12, top: screen.y + screen.height - 44, maxWidth: Math.max(160, screen.width - 24) }} role="status" data-testid={`in-use-chip-${id}`}>
          <span className="working-dot" aria-hidden="true" />
          <strong>{work.agent} is using this Hatch</strong>
          {(work.doing || work.intent) && <span className="in-use-doing">{work.doing || work.intent}</span>}
        </div>
      )}
      {hatch.view === 'agent' && (
        <div className="hatch-layer" style={box}>
          <AgentView hatchId={id} />
        </div>
      )}
      {!load.error && <CommentLayer hatch={hatch} screen={screen} zoom={zoom} />}
      {load.error && hatch.view === 'page' && (
        <div className="hatch-error" style={box} role="alert">
          <strong>This page did not load</strong>
          <span className="mono">{load.error.url}</span>
          <span>{load.error.description}</span>
          <button className="button" onClick={run(() => pages.navigate(id, load.error!.url))}>
            Try again
          </button>
        </div>
      )}
      {dialog && (
        <div className="hatch-layer" style={box}>
          <PageDialog dialog={dialog} />
        </div>
      )}
      {consent && (
        <div className="notice-anchor" style={noticeBox(screen, viewport.width)}>
          <ConsentNotice request={consent} />
        </div>
      )}
      {popup && !docked && !consent && !request && (
        <div className="notice-anchor" style={noticeBox(screen, viewport.width)}>
          <PopupNotice hatchId={id} />
        </div>
      )}
      {request && !consent && (
        <div className="notice-anchor" style={noticeBox(screen, viewport.width)}>
          <ViewRequestNotice request={request} switched={request.view === hatch.view} page={hatchLabel(hatch)} />
        </div>
      )}
      {selected && !docked && (
        <>
          <div className="handle handle-x" style={{ left: screen.x + screen.width - 2, top: screen.y + screen.height / 2 - 24 }} onPointerDown={resize('x')} role="separator" aria-label="Drag to change the width" data-testid="handle-x" />
          <div className="handle handle-y" style={{ left: screen.x + screen.width / 2 - 24, top: screen.y + screen.height - 2 }} onPointerDown={resize('y')} role="separator" aria-label="Drag to change the height" data-testid="handle-y" />
          <div className="handle handle-xy" style={{ left: screen.x + screen.width - 5, top: screen.y + screen.height - 5 }} onPointerDown={resize('both')} role="separator" aria-label="Drag to change the size" data-testid="handle-xy" />
        </>
      )}
    </>
  );
}
