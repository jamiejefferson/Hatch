import { join } from 'node:path';
import { app, BrowserWindow, clipboard, dialog, ipcMain, shell, webContents } from 'electron';
import { parseAddress } from '@shared/address';
import type { FeedbackInput } from '@shared/feedback';
import { THEMES, type SavedCanvas, type SavedLink, type Settings, type Theme, type Workspace } from '@shared/types';
import { cleanFolderName, putSavedCanvas, repairSavedCanvases } from '@shared/canvases';
import { newId, repairWorkspace } from '@shared/workspace';
import type { Anchor, CommentStatus } from '@shared/comments';
import { listActivity, logPath } from './agents/activity';
import { workState } from './agents/agents';
import { handleDialog, snapshot } from './cdp/actions';
import * as comments from './comments/store';
import { connectionInfo } from './connection';
import { answerConsent } from './credentials/fill';
import { repairActionButtons } from '@shared/action-buttons';
import { syncFolderCanvases, workFolders } from './project-canvas';
import { installSkill, skillState } from './skill';
import { defaultBrowserState, makeDefaultBrowser } from './default-browser';
import { captureForFeedback, feedbackDetails, sendFeedback } from './feedback/send';
import { importSignIn, listBrowserProfiles, openInBrowser } from './credentials/import-cookies';
import { signInThroughWhenReady } from './credentials/signin-through';
import { importBookmarks, listBookmarkProfiles } from './links/import-bookmarks';
import { addSignIn, listSignIns, removeSignIn, setAllow } from './credentials/store';
import { bindHatch, onPageBound, pageFor, setFitHatches } from './hatches/registry';
import { mcpPort } from './mcp/http';
import { copyForPaper } from './paper';
import { hatchHome } from './paths';
import { push } from './renderer-rpc';
import { logOf, projectsState, publish, register, remove, start, stop, update } from './servers/manager';
import { syncWatchers } from './servers/watch';
import { cleanFolder, linksFile, setFolders } from './store/folders';
import { hasKey, keyHint, keyProvider, setKey, testKey } from './jev/client';
import { suggest } from './search';
import { cleanValue, connectMessage, sendMessage, type ChatOption } from '@shared/effects';
import type { EffectValue } from '@shared/types';
import { deliver, listChats } from './effects/idealize';
import { projectEffect } from './effects/project';
import { effectsStore, putEffect, updateEffects } from './effects/store';
import { canvasesStore, linksStore, settingsStore, workspaceStore } from './store/stores';

export function registerIpc(): void {
  ipcMain.handle('workspace:load', () => workspaceStore.read());
  ipcMain.handle('workspace:save', async (_e, workspace: Workspace) => {
    const repaired = repairWorkspace(workspace);
    await workspaceStore.write(repaired);
    void syncFolderCanvases(repaired);
  });

  ipcMain.handle('search:suggest', (_e, text: string) => suggest(String(text ?? '')));
  ipcMain.handle('links:list', () => linksStore.read());
  ipcMain.handle('links:add', (_e, link: { name: string; url: string; folder?: string }) =>
    linksStore.update((links) => {
      if (links.some((l) => l.url === link.url)) return links;
      const folder = cleanFolderName(link.folder);
      const saved: SavedLink = { id: newId('link'), name: String(link.name).trim() || link.url, url: String(link.url), ...(folder ? { folder } : {}) };
      return [...links, saved];
    }),
  );
  ipcMain.handle('links:remove', (_e, id: string) => linksStore.update((links) => links.filter((l) => l.id !== id)));
  // Moves one link into a folder. An empty folder name takes it back to the top of the list.
  ipcMain.handle('links:move', (_e, id: string, folder: string) =>
    linksStore.update((links) =>
      links.map(({ folder: _old, ...l }) => {
        if (l.id !== id) return _old ? { ...l, folder: _old } : l;
        const clean = cleanFolderName(folder);
        return clean ? { ...l, folder: clean } : l;
      }),
    ),
  );
  // Renames a folder for every link in it. An empty new name empties the folder into the top of the list.
  ipcMain.handle('links:rename-folder', (_e, from: string, to: string) =>
    linksStore.update((links) =>
      links.map(({ folder, ...l }) => {
        if (folder !== from) return folder ? { ...l, folder } : l;
        const clean = cleanFolderName(to);
        return clean ? { ...l, folder: clean } : l;
      }),
    ),
  );

  ipcMain.handle('canvases:list', () => canvasesStore.read());
  ipcMain.handle('canvases:save', (_e, saved: SavedCanvas) => {
    const [clean] = repairSavedCanvases([saved]);
    if (!clean) throw new Error('Give the canvas a name before you save it.');
    return canvasesStore.update((list) => putSavedCanvas(list, clean));
  });
  ipcMain.handle('canvases:remove', (_e, id: string) => canvasesStore.update((list) => list.filter((c) => c.id !== id)));

  ipcMain.handle('settings:get', () => settingsStore.read());
  ipcMain.handle('settings:set', async (_e, settings: Partial<Settings>) => {
    const linksBefore = await linksStore.read();
    const fileBefore = linksFile();
    // The interface sends the fields that changed, and every other field keeps its saved value.
    const page = String(settings.newHatchPage ?? '').trim();
    const parsed = page ? parseAddress(page) : null;
    const newHatchPage = parsed?.ok && parsed.kind === 'url' ? parsed.url : parsed?.ok ? page : '';
    return settingsStore.update((current) => ({
      newHatchPage: typeof settings.newHatchPage === 'string' ? newHatchPage : current.newHatchPage,
      askBeforeViewSwitch: typeof settings.askBeforeViewSwitch === 'boolean' ? settings.askBeforeViewSwitch : current.askBeforeViewSwitch,
      allowEvaluate: typeof settings.allowEvaluate === 'boolean' ? settings.allowEvaluate : current.allowEvaluate,
      describeElements: typeof settings.describeElements === 'boolean' ? settings.describeElements : current.describeElements,
      showComments: typeof settings.showComments === 'boolean' ? settings.showComments : current.showComments,
      guideSeen: current.guideSeen || settings.guideSeen === true,
      jevRunSeen: current.jevRunSeen || settings.jevRunSeen === true,
      linksFolder: typeof settings.linksFolder === 'string' ? cleanFolder(settings.linksFolder) : current.linksFolder,
      commentsFolder: typeof settings.commentsFolder === 'string' ? cleanFolder(settings.commentsFolder) : current.commentsFolder,
      theme: THEMES.includes(settings.theme as Theme) ? (settings.theme as Theme) : current.theme,
      toolbarAtEdge: typeof settings.toolbarAtEdge === 'boolean' ? settings.toolbarAtEdge : current.toolbarAtEdge,
      actionButtons: Array.isArray(settings.actionButtons) ? repairActionButtons(settings.actionButtons) : current.actionButtons,
    })).then(async (saved) => {
      // The links file may have moved, so the interface reads the list again. Comments read fresh on every call.
      setFolders(saved);
      // A newly chosen folder that holds no links yet takes the list the user already has.
      if (linksFile() !== fileBefore && linksBefore.length > 0 && (await linksStore.read()).length === 0) await linksStore.write(linksBefore);
      push('links:state', await linksStore.read());
      return saved;
    });
  });
  ipcMain.handle('folder:pick', async (event, title: string) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const options = { title: String(title), buttonLabel: 'Choose', properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[] };
    const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    return picked.canceled ? null : (picked.filePaths[0] ?? null);
  });

  ipcMain.handle('work-folders:list', () => workFolders());

  ipcMain.handle('clipboard:copy', (_e, text: string) => clipboard.writeText(String(text)));
  ipcMain.handle('clipboard:paper', (_e, html: string) => copyForPaper(String(html)));

  // Errors reach the interface as text, so a panel can show them beside the field that caused them.
  const safely = <A extends unknown[], T>(work: (...args: A) => Promise<T>) => async (_e: unknown, ...args: A): Promise<{ ok: true; value: T } | { ok: false; error: string }> => {
    try {
      return { ok: true, value: await work(...args) };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
  ipcMain.handle('effects:list', () => effectsStore.read());
  ipcMain.handle('effects:project', (_e, url: string, folder: string | null) => projectEffect(String(url), typeof folder === 'string' ? folder : null));
  ipcMain.handle(
    'effects:add-project',
    safely(async (url: string, folder: string | null) => {
      const effect = await projectEffect(String(url), typeof folder === 'string' ? folder : null);
      if (!effect) throw new Error('This page’s project has no tweaks.json, or the file holds no dials.');
      // The file is the project's own record, so the library copy keeps the owner and send date it already had.
      const kept = (await effectsStore.read()).find((e) => e.id === effect.id);
      await putEffect({ ...effect, ...(kept?.owner ? { owner: kept.owner } : {}), ...(kept?.sentAt ? { sentAt: kept.sentAt } : {}) });
      return effect.id;
    }),
  );
  // Send is the user's alone: no agent tool reaches it. The values settle in the library, then go to the agent that made the effect.
  ipcMain.handle(
    'effects:send',
    safely(async (send: { effectId: string; values: Record<string, EffectValue>; page: { title: string; url: string } }) => {
      const effect = (await effectsStore.read()).find((e) => e.id === send.effectId);
      if (!effect) throw new Error('That effect has left the library.');
      if (!effect.owner) throw new Error('No agent is connected to this effect, so there is nobody to send it to.');
      const settled = { ...effect, params: effect.params.map((p) => ({ ...p, settled: cleanValue(p, send.values?.[p.token]) ?? p.settled ?? p.default })), sentAt: new Date().toISOString() };
      await updateEffects((list) => list.map((e) => (e.id === settled.id ? settled : e)));
      const via = await deliver(effect.owner, sendMessage(settled, {}, { title: String(send.page?.title ?? ''), url: String(send.page?.url ?? '') }));
      return { via, to: effect.owner.label };
    }),
  );

  // Connect Agent: the user names any IDEalize chat, which becomes the effect's owner and hears what it is now tuning.
  ipcMain.handle('effects:chats', safely(() => listChats()));
  ipcMain.handle(
    'effects:connect',
    safely(async (connect: { effectId: string; chat: ChatOption; page: { title: string; url: string } }) => {
      const chat = (await listChats()).find((c) => c.id === connect.chat?.id);
      if (!chat) throw new Error('That chat has closed in IDEalize. Choose another.');
      const effect = (await effectsStore.read()).find((e) => e.id === connect.effectId);
      if (!effect) throw new Error('That effect has left the library.');
      const owner = { agent: chat.id, label: chat.label, chat: chat.id };
      await updateEffects((list) => list.map((e) => (e.id === effect.id ? { ...e, owner } : e)));
      const via = await deliver(owner, connectMessage(effect, { title: String(connect.page?.title ?? ''), url: String(connect.page?.url ?? '') }));
      return { via, to: chat.label };
    }),
  );

  ipcMain.handle('projects:state', () => projectsState(true));
  ipcMain.handle('projects:pick', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const options = { title: 'Add a project', message: 'Choose a project folder, or one HTML file.', buttonLabel: 'Add', properties: ['openDirectory', 'openFile'] as ('openDirectory' | 'openFile')[], filters: [{ name: 'Web pages', extensions: ['html', 'htm'] }] };
    const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    return picked.canceled ? null : (picked.filePaths[0] ?? null);
  });
  ipcMain.handle('projects:add', safely(async (folder: string) => {
    const project = await register({ folder });
    await syncWatchers();
    return project;
  }));
  ipcMain.handle('projects:update', safely(async (name: string, change: Parameters<typeof update>[1]) => {
    const project = await update(name, change);
    await syncWatchers();
    return project;
  }));
  ipcMain.handle('projects:remove', safely(async (name: string) => {
    await remove(name);
    await syncWatchers();
  }));
  // The interface never waits for a server to come up. The state push tells it when the port opens.
  ipcMain.handle('projects:start', safely(async (name: string) => (await start(name, 0)).state));
  ipcMain.handle('projects:stop', safely((name: string) => stop(name)));
  ipcMain.handle('projects:log', (_e, name: string) => logOf(name));
  ipcMain.handle('projects:refresh', () => publish(true));

  // The interface names a page by its link. The store finds the file, so the interface never handles a path.
  ipcMain.handle('comments:read', safely((url: string) => comments.read(url)));
  ipcMain.handle('comments:add', safely(async (url: string, input: { anchor: Anchor; label: string; text: string }) => (await comments.add(url, { ...input, author: 'user' })).page));
  ipcMain.handle('comments:reply', safely(async (url: string, id: string, text: string) => comments.reply(await comments.read(url), id, text, 'user')));
  ipcMain.handle('comments:status', safely(async (url: string, id: string, status: CommentStatus) => comments.setStatus(await comments.read(url), id, status === 'resolved' ? 'resolved' : 'open')));
  ipcMain.handle('comments:seen', safely(async (url: string, id: string) => comments.markSeen(await comments.read(url), id)));
  ipcMain.handle('comments:edit', safely(async (url: string, id: string, index: number, text: string) => comments.editMessage(await comments.read(url), id, Number(index), text)));
  ipcMain.handle('comments:remove', safely(async (url: string, id: string) => comments.removeThread(await comments.read(url), id)));

  // A password travels one way: from the form to the main process. No handler returns one.
  ipcMain.handle('signins:list', () => listSignIns());
  ipcMain.handle('signins:add', safely((input: { site: string; username: string; password: string }) => addSignIn(input)));
  ipcMain.handle('signins:remove', safely((id: string) => removeSignIn(String(id))));
  ipcMain.handle('signins:allow', safely((id: string, allow: 'ask' | 'always') => setAllow(String(id), allow)));
  // Cookies travel from the other browser's file into Hatch's session inside the main process. The interface learns the count alone.
  ipcMain.handle('signins:browsers', () => listBrowserProfiles());
  ipcMain.handle('links:browsers', () => listBookmarkProfiles());
  ipcMain.handle('links:import', safely((profileId: string) => importBookmarks(String(profileId))));
  ipcMain.handle('signins:through', (_e, hatchId: string) => signInThroughWhenReady(String(hatchId)));
  ipcMain.handle('signins:open-in', safely((url: string, profileId: string) => openInBrowser(String(url), String(profileId))));
  ipcMain.handle('signins:import', safely((pageUrl: string, profileId: string) => importSignIn(String(pageUrl), String(profileId))));
  // The key goes in and never comes back out. The interface learns only whether Hatch holds one.
  ipcMain.handle('jev:has-key', () => hasKey());
  ipcMain.handle('jev:set-key', safely((key: string) => setKey(String(key))));
  ipcMain.handle('jev:key-hint', () => keyHint());
  ipcMain.handle('jev:provider', () => keyProvider());
  ipcMain.handle('jev:test', safely(() => testKey()));
  ipcMain.handle('consent:answer', (_e, hatchId: string, answer: 'once' | 'always' | 'refuse') => answerConsent(String(hatchId), answer === 'once' || answer === 'always' ? answer : 'refuse'));

  ipcMain.handle('connection:info', () => connectionInfo());
  ipcMain.handle('connection:examples', () => shell.openPath(connectionInfo().examples));
  ipcMain.handle('data:open-folder', () => shell.openPath(hatchHome()));
  // The browser extension ships inside the app. Finder shows the folder, which the user loads unpacked in their browser.
  ipcMain.handle('extension:reveal', () => {
    const folder = app.isPackaged ? join(process.resourcesPath, 'browser-extension') : join(app.getAppPath(), 'browser-extension');
    shell.showItemInFolder(join(folder, 'manifest.json'));
  });

  ipcMain.handle('skill:state', () => skillState());
  ipcMain.handle('skill:install', safely(async () => installSkill()));
  ipcMain.handle('browser:state', () => defaultBrowserState());
  ipcMain.handle('window:is-full-screen', (e) => BrowserWindow.fromWebContents(e.sender)?.isFullScreen() ?? false);
  ipcMain.handle('browser:make-default', () => makeDefaultBrowser());

  ipcMain.handle('feedback:details', () => feedbackDetails());
  ipcMain.handle('feedback:capture', (event) => captureForFeedback(event.sender));
  ipcMain.handle('feedback:send', safely((input: FeedbackInput) => sendFeedback(input)));

  ipcMain.handle('activity:list', () => ({ entries: listActivity(), work: workState(), logPath: logPath(), port: mcpPort() }));
  ipcMain.handle('activity:open-log', () => shell.showItemInFolder(logPath()));

  // The agent view a Hatch displays is the same string snapshot returns to an agent.
  ipcMain.handle('agent-view:read', async (_e, hatchId: string) => {
    const page = pageFor(hatchId);
    if (!page) return 'This page is still opening.';
    try {
      return await snapshot(page);
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  });
  ipcMain.handle('dialog:answer', async (_e, hatchId: string, accept: boolean, text?: string) => {
    const page = pageFor(hatchId);
    if (page?.dialog) await handleDialog(page, accept, text).catch(() => {});
  });

  onPageBound((page) => {
    let timer: NodeJS.Timeout | null = null;
    page.onChanged(() => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        push('page:changed', page.hatchId);
      }, 300);
    });
    page.onDialog(() => {
      const d = page.dialog;
      push('dialog:state', { hatchId: page.hatchId, dialog: d ? { hatchId: page.hatchId, kind: d.kind, message: d.message, defaultText: d.defaultText } : null });
    });
  });

  ipcMain.on('hatch:fit', (_event, ids: string[]) => setFitHatches(Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : []));

  ipcMain.on('hatch:bind', (event, hatchId: string, webContentsId: number) => {
    const guest = webContents.fromId(webContentsId);
    // Only a guest of the window that sent the message may bind.
    if (guest && guest.hostWebContents === event.sender) bindHatch(hatchId, guest);
  });
}
