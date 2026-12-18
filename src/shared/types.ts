// The workspace model shared by the main process and the renderer.

export type TemplateId = 'fit' | 'desktop' | 'laptop' | 'tablet' | 'tablet-landscape' | 'mobile' | 'custom';

export interface Hatch {
  id: string;
  /** The address the Hatch shows now. */
  url: string;
  title: string;
  /** Position on the canvas in canvas pixels. */
  x: number;
  y: number;
  /** Page viewport in CSS pixels. Fit to view keeps these as the size to restore. */
  width: number;
  height: number;
  template: TemplateId;
  /** What the Hatch displays. The agent always reads the agent view, whatever this says. */
  view: HatchView;
  /** The user muted this Hatch's sound. Absent means it plays. */
  muted?: boolean;
  /** The action button that opened this Hatch. A second press of the button returns to it. */
  action?: string;
  /** The effects on this page, in the order they apply, each with the values the user set. A later effect's dial wins. */
  effects?: HatchEffect[];
}

/** A dial's value: a number for a range, a #rrggbb colour or an option for a select, true or false for a toggle. */
export type EffectValue = number | string | boolean;

/** An effect from the library applied to one Hatch, with the values the user moved its dials to. */
export interface HatchEffect {
  id: string;
  values: Record<string, EffectValue>;
}

export type HatchView = 'page' | 'agent';

/** A post-it on a canvas. It holds a thought about the canvas as a whole, where a comment pins one to an element of a page. */
export interface Note {
  id: string;
  text: string;
  /** Top left corner in canvas pixels. */
  x: number;
  y: number;
  /** 'user', or the name of the agent that added it. Only the user changes a note's words. */
  author: string;
  /** When the note was made, as an ISO date. The Comments tab lists notes and comments in this order. */
  createdAt: string;
  /** The Hatch this note belongs to. It moves with that Hatch and travels with it through every arrangement. */
  attachedTo?: string;
}

/** A named set of Hatches and free notes that moves and arranges as one. Attached notes come with their Hatch. */
export interface Group {
  id: string;
  name: string;
  /** Hatch and note ids. A note attached to a member Hatch belongs through its Hatch and is not listed. */
  members: string[];
  /** The user, or an agent, cannot move or arrange a locked group's items. */
  locked?: boolean;
}

/**
 * What a context link names: a fixed set of Hatches and notes, and the prompt the user wrote for it, if any.
 * The ids never follow a later selection or a change to a group. The pages themselves stay live.
 */
export interface CanvasContext {
  id: string;
  members: string[];
  prompt?: string;
  createdAt: string;
}

export interface Tab {
  id: string;
  /** The name the user gave this canvas. Without one, the tab takes its project's name. */
  name?: string;
  hatches: Hatch[];
  selectedHatchId: string | null;
  pan: { x: number; y: number };
  zoom: number;
  /** The canvas's notes. An older workspace lacks them. */
  notes?: Note[];
  groups?: Group[];
  /** Context links the user copied from this canvas, the newest last. */
  contexts?: CanvasContext[];
  /** The pinned copy of this canvas in canvases.json, which follows the canvas while it is open and stays when it closes. */
  savedId?: string;
  /** The working folder this canvas belongs to, an absolute path. An agent working in that folder, or inside it, works here. One canvas per folder. */
  folder?: string;
}

export interface Workspace {
  version: 1;
  tabs: Tab[];
  activeTabId: string;
  sidebarOpen: boolean;
  /** The left column, which lists canvases, Hatches, projects and links. An older workspace lacks it and shows the column. */
  leftOpen?: boolean;
  /** The pages the user's Hatches showed lately, newest first, which New Hatch offers. An older workspace lacks it. */
  recent?: RecentPage[];
  /** The user muted every page at once. Absent means each Hatch follows its own mute. */
  muteAll?: boolean;
}

/** A page a Hatch showed. */
export interface RecentPage {
  url: string;
  title: string;
}

export interface SavedLink {
  id: string;
  name: string;
  url: string;
  /** The folder the user filed this link under. Absent for a link at the top of the list. */
  folder?: string;
}

/** A canvas the user saved: its Hatches with their places and sizes, and where the view sat. Opening it makes a new tab. */
export interface SavedCanvas {
  id: string;
  name: string;
  /** When the user saved it, as an ISO date. */
  savedAt: string;
  hatches: Hatch[];
  pan: { x: number; y: number };
  zoom: number;
  notes?: Note[];
  groups?: Group[];
  /** The working folder the canvas belonged to when it was pinned. */
  folder?: string;
}

export interface Settings {
  /** The page a new Hatch opens. Empty means Hatch asks. */
  newHatchPage: string;
  /** When an agent asks to switch a Hatch's view, Hatch asks the user first. */
  askBeforeViewSwitch: boolean;
  /** Agents may run their own script in pages. */
  allowEvaluate: boolean;
  /** Agents may name an element in plain words, and Hatch sends the page's outline to TypeSafe to find it. */
  describeElements: boolean;
  /** Comment pins show on every Hatch. */
  showComments: boolean;
  /** The user has finished or skipped the guide, so it stays away until Help opens it again. */
  guideSeen: boolean;
  /** The user has seen the note that says agents can hand a goal to Jev. */
  jevRunSeen: boolean;
  /** The folder that holds links.json. Empty means Hatch's own data folder. */
  linksFolder: string;
  /** The folder that holds one folder of comment files per site. Empty means Hatch's own data folder. Project comments stay inside their project. */
  commentsFolder: string;
  /** Hatch's own interface follows the Mac, or stays light or dark. Pages keep their own look. */
  theme: Theme;
  /** While the left column is shut, the toolbar hides behind a handle at the left edge and slides out while the pointer rests there. */
  toolbarAtEdge: boolean;
  /** The user's action buttons, in toolbar order. */
  actionButtons: ActionButton[];
}

/** The icons an action button may wear, in the order the picker shows them. */
export const ACTION_ICONS = ['web', 'spreadsheet', 'document', 'slides', 'mail', 'calendar', 'chat', 'video', 'folder', 'design', 'code', 'chart', 'tasks', 'ai', 'music', 'photos', 'shop', 'map', 'cloud', 'book', 'star', 'bolt', 'home', 'people', 'bell', 'search', 'link', 'bookmark', 'lock', 'terminal', 'database', 'server', 'bug', 'branch', 'news', 'mic', 'camera', 'phone', 'heart', 'flag', 'clock', 'wallet', 'card', 'briefcase', 'send', 'coffee', 'game', 'gift', 'inbox', 'board', 'pencil', 'tv', 'health', 'school'] as const;
export type ActionIcon = (typeof ACTION_ICONS)[number];

/** A button in the toolbar that opens a web app the user reaches for often, such as their spreadsheets, in Fit to view. */
export interface ActionButton {
  id: string;
  name: string;
  /** What the user typed: a link, a hatch: project address or a site's name. It resolves when the button is pressed. */
  url: string;
  icon: ActionIcon;
}

export type Theme = 'system' | 'light' | 'dark';
export const THEMES: Theme[] = ['system', 'light', 'dark'];

export const DEFAULT_SETTINGS: Settings = { newHatchPage: '', askBeforeViewSwitch: true, allowEvaluate: false, describeElements: false, showComments: true, guideSeen: false, jevRunSeen: false, linksFolder: '', commentsFolder: '', theme: 'system', toolbarAtEdge: true, actionButtons: [] };

/** One step of a jev_run, as the Activity panel lists it. */
export interface TraceLine { step: number; action: string; detail: string; confidence: number }
/** What a tool adds to its Activity entry: a result line, a trace the user can open, and what the call cost. */
export interface ActivityDetail { result: string; trace?: TraceLine[]; costUsd?: number }

export interface ActivityEntry {
  id: string;
  time: number;
  agent: string;
  tool: string;
  /** The call in a few words, such as `fill e9`. */
  summary: string;
  intent: string;
  status: 'running' | 'done' | 'failed';
  ms?: number;
  error?: string;
  note?: string;
  detail?: ActivityDetail;
  tabId?: string | null;
  hatchId?: string | null;
}

/** Which tabs and Hatches an agent is working in right now. */
export interface AgentWorkState {
  tabs: Record<string, { agent: string; intent: string }>;
  /** Each Hatch an agent is using, with who uses it, the purpose the agent gave and the step a run has reached. */
  hatches: Record<string, { agent: string; intent: string; doing: string }>;
}

/** One action an agent took on a page, which the interface marks on the Hatch for a moment. The box is in the page's own pixels. */
export interface AgentAct {
  hatchId: string;
  kind: 'click' | 'fill' | 'hover';
  ref: string;
  box: { x: number; y: number; width: number; height: number };
}

/** What the main process reads from the interface before it routes an agent's call. */
export interface InterfaceState {
  activeTabId: string;
  tabs: { id: string; /** The canvas as the tab strip names it: the user's name, its folder's name, its project's name, or Canvas N. */ label: string; /** The working folder the canvas belongs to, if any. */ folder?: string; selectedHatchId: string | null; hatches: Pick<Hatch, 'id' | 'url' | 'title' | 'width' | 'height' | 'template' | 'view'>[] }[];
}

export interface ViewRequest {
  hatchId: string;
  view: HatchView;
  reason: string;
  agent: string;
}

export interface DialogState {
  hatchId: string;
  kind: 'alert' | 'confirm' | 'prompt' | 'beforeunload';
  message: string;
  defaultText: string;
}

// ---- local projects ----

export type ProjectKind = 'server' | 'folder' | 'file';
export type ProjectStatus = 'stopped' | 'starting' | 'running' | 'failed';

/** What projects.json stores. */
export interface Project {
  name: string;
  /** The project folder, or the HTML file for a single-file project. */
  folder: string;
  kind: ProjectKind;
  /** The dev command, for a project with a dev server. */
  command: string;
  /** The port Hatch starts this project on, every time. */
  port: number;
  /** Open on the port itself, for sign-in redirects tied to one address. */
  direct: boolean;
  framework: string;
}

export interface ProjectState extends Project {
  status: ProjectStatus;
  /** The port the project answers on now, which differs from `port` when someone else started it. */
  livePort: number | null;
  startedByHatch: boolean;
  /** The link a Hatch loads for this project. */
  url: string;
}

/** A dev server Hatch found running that belongs to no registered project. */
export interface FoundServer {
  folder: string;
  port: number;
  command: string;
}

export interface ProjectsState {
  projects: ProjectState[];
  found: FoundServer[];
  proxyPort: number | null;
}
