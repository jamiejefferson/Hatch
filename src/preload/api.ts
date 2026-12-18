import type { Anchor, CommentStatus, PageComments } from '@shared/comments';
import type { BrowserProfile, ImportOutcome } from '@shared/cookie-import';
import type { SignInThrough } from '@shared/signin-through';
import type { FeedbackDetails, FeedbackInput } from '@shared/feedback';
import type { ConsentAnswer, ConsentRequest, SignIn } from '@shared/signins';
import type { ChatOption, Effect } from '@shared/effects';
import type { ActivityEntry, AgentAct, AgentWorkState, DialogState, EffectValue, Project, ProjectsState, ProjectState, SavedCanvas, SavedLink, Settings, Workspace } from '@shared/types';

export type Outcome<T> = { ok: true; value: T } | { ok: false; error: string };

export type MenuCommand =
  | 'new-hatch' | 'new-tab' | 'close-hatch' | 'duplicate-hatch' | 'close-tab' | 'reload-hatch' | 'back' | 'forward'
  | 'zoom-in' | 'zoom-out' | 'zoom-actual' | 'toggle-left' | 'toggle-sidebar' | 'previous-hatch' | 'next-hatch' | 'inspect-hatch' | 'deselect' | 'toggle-view' | 'toggle-fit' | 'undo' | 'redo' | 'select-all' | 'group' | 'show-guide' | 'send-feedback' | 'reopen-closed' | 'mute-all';

/** Messages the main process pushes to the interface. */
export interface Pushes {
  command: MenuCommand;
  'activity:event': ActivityEntry;
  'agents:work': AgentWorkState;
  /** An agent clicked, filled or hovered over an element, and the Hatch marks it for a moment. */
  'agent:act': AgentAct;
  /** The id of a Hatch whose page navigated, loaded or changed. */
  'page:changed': string;
  /** Hatch's window lost the keyboard to another app, so the next click in a page hands the keyboard back to it. */
  'window:blur': null;
  /** The window entered or left macOS full screen. */
  'window:fullscreen': boolean;
  /** A three-finger swipe across the trackpad, which macOS sends when "Swipe between pages" allows three fingers. */
  'window:swipe': 'left' | 'right';
  /** In full screen, how far the pointer sits from the window's left edge, up to 160 pixels. */
  'pointer:edge': number;
  /** A page started or stopped playing sound. */
  'page:audible': { hatchId: string; audible: boolean };
  /** The id of a Hatch whose page received the Esc key. */
  'page:escape': string;
  /** A page on the canvas tried to open a pop-up, which Hatch opens in Fit to view alone. */
  'popup:blocked': { hatchId: string; url: string };
  'dialog:state': { hatchId: string; dialog: DialogState | null };
  'projects:state': ProjectsState;
  'projects:log': { name: string; lines: string[] };
  'links:state': SavedLink[];
  /** The effects library on this Mac changed. */
  'effects:state': Effect[];
  /** The path of a comment file that changed, through Hatch or under it. */
  'comments:changed': string;
  'signins:state': SignIn[];
  'connection:state': ConnectionInfo;
  'consent:state': { hatchId: string; request: ConsentRequest | null };
  /** A page asked for a passkey, and Hatch offers to finish the sign-in in another browser. */
  'signin:through': SignInThrough;
  /** Hatch's browser extension brought a site's sign-in across. */
  'signin:arrived': { site: string };
  /** One line for the foot of the window, such as a download that has landed. */
  toast: string;
}

export interface ConnectionInfo {
  url: string | null;
  command: string;
  examples: string;
  busyPort: number | null;
  error: string | null;
  version: string;
}

export interface ActivityBoot {
  entries: ActivityEntry[];
  work: AgentWorkState;
  logPath: string;
  port: number | null;
}

export interface HatchApi {
  loadWorkspace(): Promise<Workspace>;
  saveWorkspace(workspace: Workspace): Promise<void>;
  /** Google's suggestions for what the user typed in the New Hatch box, or none when the service does not answer. */
  suggest(text: string): Promise<string[]>;
  listEffects(): Promise<Effect[]>;
  /** Settles an effect's values in the library and delivers them to the agent that made it. */
  sendEffect(send: { effectId: string; values: Record<string, EffectValue>; page: { title: string; url: string } }): Promise<Outcome<{ via: 'inbox' | 'next-reply'; to: string }>>;
  /** Every IDEalize chat, through Hatch's own key, which IDEalize hands the Hatch command it starts. */
  listChats(): Promise<Outcome<ChatOption[]>>;
  /** Makes the chat the effect's owner and sends it a note that names the effect, its page and its tokens. */
  connectEffect(connect: { effectId: string; chat: ChatOption; page: { title: string; url: string } }): Promise<Outcome<{ via: 'inbox' | 'next-reply'; to: string }>>;
  /** The page's project dials from its tweaks.json, or null when it has none. */
  projectEffect(url: string, folder: string | null): Promise<Effect | null>;
  /** Puts the page's project dials in the library, and answers their effect's id. */
  addProjectEffect(url: string, folder: string | null): Promise<Outcome<string>>;
  listLinks(): Promise<SavedLink[]>;
  addLink(link: { name: string; url: string; folder?: string }): Promise<SavedLink[]>;
  removeLink(id: string): Promise<SavedLink[]>;
  /** Files a link under a folder. An empty folder name takes it back to the top of the list. */
  moveLink(id: string, folder: string): Promise<SavedLink[]>;
  renameLinkFolder(from: string, to: string): Promise<SavedLink[]>;
  savedCanvases(): Promise<SavedCanvas[]>;
  /** Saves a canvas. One with the same name is replaced. */
  saveCanvas(saved: SavedCanvas): Promise<SavedCanvas[]>;
  removeSavedCanvas(id: string): Promise<SavedCanvas[]>;
  getSettings(): Promise<Settings>;
  setSettings(settings: Partial<Settings>): Promise<Settings>;
  /** Whether Hatch holds a Jev key. The key itself never comes back to the interface. */
  hasJevKey(): Promise<boolean>;
  /** Saves the key, or removes it when the text is empty. */
  setJevKey(key: string): Promise<{ ok: true; value: boolean } | { ok: false; error: string }>;
  /** The last four characters of the saved key. The rest of the key never comes back to the interface. */
  jevKeyHint(): Promise<string>;
  /** Which service the saved key belongs to. Empty when Hatch holds no key. */
  jevProvider(): Promise<'typesafe' | 'openrouter' | ''>;
  /** Asks Jev one small question with the saved key. */
  testJev(): Promise<{ ok: true; value: true } | { ok: false; error: string }>;
  copyText(text: string): Promise<void>;
  /** Puts an element's markup on the clipboard in the form Paper pastes as editable layers. Resolves to the payload's length. */
  copyForPaper(html: string): Promise<number>;
  /** Tells the main process which guest belongs to which Hatch. */
  bindHatch(hatchId: string, webContentsId: number): void;
  /** Opens the macOS folder chooser. Resolves null when the user cancels. */
  pickFolder(title: string): Promise<string | null>;
  /** Folders a canvas may attach to: those agents worked in lately, then registered projects' folders. */
  workFolders(): Promise<string[]>;
  /** Tells the main process which Hatches sit in Fit to view, where pop-ups open. */
  setFitHatches(ids: string[]): void;
  projects(): Promise<ProjectsState>;
  /** Opens the macOS picker and returns the chosen folder or HTML file. */
  pickProject(): Promise<string | null>;
  addProject(folder: string): Promise<Outcome<ProjectState>>;
  updateProject(name: string, change: Partial<Pick<Project, 'name' | 'command' | 'port' | 'direct'>>): Promise<Outcome<ProjectState>>;
  removeProject(name: string): Promise<Outcome<void>>;
  startProject(name: string): Promise<Outcome<ProjectState>>;
  stopProject(name: string): Promise<Outcome<void>>;
  projectLog(name: string): Promise<string[]>;
  refreshProjects(): Promise<void>;
  comments(url: string): Promise<Outcome<PageComments>>;
  addComment(url: string, input: { anchor: Anchor; label: string; text: string }): Promise<Outcome<PageComments>>;
  replyComment(url: string, id: string, text: string): Promise<Outcome<PageComments>>;
  setCommentStatus(url: string, id: string, status: CommentStatus): Promise<Outcome<PageComments>>;
  markCommentSeen(url: string, id: string): Promise<Outcome<PageComments>>;
  editComment(url: string, id: string, index: number, text: string): Promise<Outcome<PageComments>>;
  removeComment(url: string, id: string): Promise<Outcome<PageComments>>;
  signIns(): Promise<SignIn[]>;
  addSignIn(input: { site: string; username: string; password: string }): Promise<Outcome<SignIn[]>>;
  removeSignIn(id: string): Promise<Outcome<SignIn[]>>;
  setSignInAllow(id: string, allow: SignIn['allow']): Promise<Outcome<SignIn[]>>;
  /** The browser profiles on this Mac whose cookies Hatch can read. */
  browserProfiles(): Promise<BrowserProfile[]>;
  /** Copies the cookies for the page's site from that profile into Hatch's session. macOS asks the user for the browser's Keychain key first. */
  importSignIn(pageUrl: string, profileId: string): Promise<Outcome<ImportOutcome>>;
  /** The page a Hatch began signing in from, for signing in through another browser. Null when the Hatch shows no web page. */
  signInThrough(hatchId: string): Promise<SignInThrough | null>;
  /** Opens a page in that browser profile. */
  openInBrowser(url: string, profileId: string): Promise<Outcome<{ browser: string }>>;
  /** Browser profiles that hold favourites. */
  bookmarkProfiles(): Promise<BrowserProfile[]>;
  /** Adds a profile's favourites to Links, skipping addresses Links already holds. */
  importBookmarks(profileId: string): Promise<Outcome<{ browser: string; added: number; skipped: number; links: SavedLink[] }>>;
  answerConsent(hatchId: string, answer: ConsentAnswer): Promise<void>;
  connection(): Promise<ConnectionInfo>;
  openSetupExamples(): Promise<string>;
  /** Shows the browser extension's folder in Finder, ready to load unpacked in Chrome, Arc, Brave or Edge. */
  revealExtension(): Promise<void>;
  openDataFolder(): Promise<string>;
  /** Whether the /hatch skill sits in the Claude Code and Codex skill folders, matching this version of Hatch. */
  skillState(): Promise<'installed' | 'missing' | 'outdated'>;
  /** Copies the /hatch skill into ~/.claude/skills and ~/.agents/skills, replacing an older copy. */
  installSkill(): Promise<Outcome<'installed' | 'missing' | 'outdated'>>;
  /** Whether Hatch is the Mac's default browser. 'unavailable' in a checkout, where macOS knows no Hatch app. */
  defaultBrowser(): Promise<'default' | 'other' | 'unavailable'>;
  /** Whether Hatch's window is in macOS full screen. */
  isFullScreen(): Promise<boolean>;
  /** Asks macOS to make Hatch the default browser. macOS confirms with the user, so the state may change a moment later. */
  makeDefaultBrowser(): Promise<'default' | 'other' | 'unavailable'>;
  feedbackDetails(): Promise<FeedbackDetails>;
  /** Captures Hatch's window for the feedback form and resolves to a data URL for the preview. Null when the capture fails. */
  captureForFeedback(): Promise<string | null>;
  /** Resolves 'saved' when the service is out of reach. Hatch keeps the feedback and sends it the next time it opens. */
  sendFeedback(input: FeedbackInput): Promise<Outcome<'sent' | 'saved'>>;
  activity(): Promise<ActivityBoot>;
  openLog(): Promise<void>;
  /** The agent view of a Hatch: the exact string an agent's snapshot returns. */
  readAgentView(hatchId: string): Promise<string>;
  answerDialog(hatchId: string, accept: boolean, text?: string): Promise<void>;
  on<K extends keyof Pushes>(channel: K, listener: (payload: Pushes[K]) => void): () => void;
  /** Answers the main process when it asks the interface to change the workspace for an agent. */
  serve(handler: (method: string, params: unknown) => unknown): void;
  /** False when the tests run Hatch with a hidden window, so they skip the start-up sequence. HATCH_INTRO=1 brings it back. */
  intro: boolean;
  /** False when HATCH_GUIDE=0, which the tests set so the guide never covers the interface they drive. */
  guide: boolean;
}
