// Effects: an agent makes a set of dials for its page, the user tunes them in the Hatch tab while the page changes live, and Send
// puts the settled values in the agent's IDEalize inbox, or on its next Hatch reply when it has none (JJ, 18 Dec 2026).
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { expect, test, type ElectronApplication } from '@playwright/test';
import type { Workspace } from '@shared/types';
import { freshHome, launch, serveSite } from './helpers';

type Content = { type: string; text?: string };
interface CommCall { headers: Record<string, string | string[] | undefined>; body: { command: string; target?: string; body?: string; from?: string } }

async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<string> {
  const r = (await client.callTool({ name, arguments: args })) as { content: Content[]; isError?: boolean };
  const text = r.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');
  if (r.isError) throw new Error(text);
  return text;
}

/** Stands in for IDEalize's message service: it names the chat on list and accepts a note on send. */
function standInComm(): Promise<{ url: string; calls: CommCall[]; close(): void }> {
  const calls: CommCall[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c)).on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as CommCall['body'];
      calls.push({ headers: req.headers, body });
      // A chat's own key, or Hatch's key under Hatch's own name: IDEalize refuses every other pair.
      const asHatch = req.headers['x-idealize-session'] === 'app:hatch' && req.headers['x-idealize-key'] === 'h'.repeat(64);
      const asChat = req.headers['x-idealize-session'] === 'session-koo' && req.headers['x-idealize-key'] === 'k'.repeat(64);
      if (req.url !== '/idealize/comm' || !(asHatch || asChat)) return void res.writeHead(401).end('{"ok":false}');
      if (body.command === 'list')
        return void res.end(
          JSON.stringify({
            ok: true,
            sessions: [
              { id: 'session-koo', name: 'Koo Millham', title: 'next release', projectPath: '/Users/x/dev/Hatch' },
              { id: 'session-wan', name: 'Wan Sandage', title: 'effects', projectPath: '/Users/x/dev/IDEalize' },
              { id: 'app:hatch', name: 'Hatch', title: 'Hatch', role: 'app' },
            ],
          }),
        );
      res.end(JSON.stringify({ ok: true, info: 'delivered' }));
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, calls, close: () => server.close() })));
}

const pageStyle = (app: ElectronApplication, selector: string, property: string): Promise<string> =>
  app.evaluate(async ({ webContents }, [sel, prop]) => {
    const page = webContents.getAllWebContents().find((w) => w.getType() === 'webview')!;
    return page.executeJavaScript(`getComputedStyle(document.querySelector(${JSON.stringify(sel)}))[${JSON.stringify(prop)}]`, true) as Promise<string>;
  }, [selector, property] as const);

const workspaceOf = (home: string): Workspace => {
  try {
    return JSON.parse(readFileSync(join(home, 'workspace.json'), 'utf8')) as Workspace;
  } catch {
    return { tabs: [{ hatches: [] }] } as unknown as Workspace;
  }
};

const DIALS = [
  { token: '--type-base', label: 'Base size', group: 'Typography', type: 'range', range: { min: 12, max: 32, step: 1, default: 16 }, unit: 'px', rationale: 'Sets the size of every heading.' },
  { token: '--paper', label: 'Paper', group: 'Colour', type: 'colour', default: '#00438a' },
  { token: '--grain', label: 'Grain', group: 'Theme', type: 'toggle', default: true },
  { token: '--unused-dial', label: 'Fan angle', group: 'Theme', type: 'range', range: { min: 0, max: 30 } },
];

test('an agent makes an effect, the user tunes it live, and Send puts the values in the agent’s inbox', async () => {
  const site = await serveSite();
  const comm = await standInComm();
  const home = freshHome();
  const { app, win } = await launch(home);
  const { url } = JSON.parse(readFileSync(join(home, 'server.json'), 'utf8'));
  const koo = new Client({ name: 'koo', version: '1.0.0' });
  await koo.connect(new StreamableHTTPClientTransport(new URL(`${url}?agent=koo`), { requestInit: { headers: { 'x-idealize-session': 'session-koo', 'x-idealize-key': 'k'.repeat(64), 'x-idealize-host': comm.url } } }));
  const scout = new Client({ name: 'scout', version: '1.0.0' });
  await scout.connect(new StreamableHTTPClientTransport(new URL(`${url}?agent=scout`)));
  try {
    await call(koo, 'navigate', { to: `${site.url}/tokens.html` });
    const created = await call(koo, 'create_effect', { name: 'Blueprint paper', params: DIALS });
    const id = /Created effect (fx_\w+)/.exec(created)?.[1];
    expect(id).toBeTruthy();
    // The reply names the dial the page does not read, so the agent can wire it in the same turn.
    expect(created).toContain('The page reads none of these tokens yet, so their dials change nothing: --unused-dial.');
    expect(created).toContain('arrive in this chat’s inbox');
    // Hatch named the chat by asking IDEalize, with the chat's own key.
    expect(comm.calls[0]?.body.command).toBe('list');
    expect(comm.calls[0]?.headers['x-idealize-session']).toBe('session-koo');

    // The Hatch tab lists the effect under the page's own details, with its agent.
    await win.getByTestId('left-canvases').click();
    await win.getByTestId('hatch-list').locator('li .row-main').first().click();
    const row = win.getByTestId(`effect-row-${id}`);
    await expect(row).toContainText('Blueprint paper');
    await expect(row).toContainText('Koo Millham · Hatch · Connected');

    // The mixer takes the tab's place below the tab row, with the Theme group first.
    await row.click();
    const mixer = win.getByTestId('effects-mixer');
    await expect(mixer.locator('.mixer-fold')).toHaveText(['Theme', 'Typography', 'Colour']);
    await expect(win.getByTestId('panel-hatch')).toHaveAttribute('aria-selected', 'true');
    await expect(win.getByTestId('dial-unused-dial')).toContainText('Not read by this page');
    await expect(win.getByTestId('dial-type-base')).not.toContainText('Not read by this page');
    await expect(win.getByTestId('mixer-agent')).toContainText('Koo Millham · Hatch');

    // Each dial changes the page live.
    expect(await pageStyle(app, 'h1', 'fontSize')).toBe('32px');
    await win.getByTestId('dial-type-base').locator('input').fill('24');
    await expect(win.getByTestId('dial-type-base')).toContainText('24px');
    await expect.poll(() => pageStyle(app, 'h1', 'fontSize')).toBe('48px');
    await win.getByTestId('dial-grain').click();
    await expect.poll(() => pageStyle(app, '.grain', 'opacity')).toBe('0');
    await win.getByTestId('dial-paper').locator('input').fill('#112233');
    await expect.poll(() => pageStyle(app, 'body', 'backgroundColor')).toBe('rgb(17, 34, 51)');

    // A double-click puts a dial back where it started.
    await win.getByTestId('dial-paper').dblclick();
    await expect.poll(() => pageStyle(app, 'body', 'backgroundColor')).toBe('rgb(0, 67, 138)');

    // The values last through a reload of the page and are saved with the workspace.
    await win.getByTestId('tool-reload').click();
    await expect.poll(() => pageStyle(app, 'h1', 'fontSize')).toBe('48px');
    await expect.poll(() => workspaceOf(home).tabs[0]!.hatches[0]?.effects?.[0]?.values['--type-base']).toBe(24);

    // The agent reads the values the dials hold now, before the user sends them.
    expect(await call(koo, 'get_effect', { effect: id })).toContain('--type-base  Typography / Base size, range 12–32px: 24px');

    // Send settles the values and puts them in the chat's own inbox.
    await win.getByTestId('mixer-send').click();
    await expect(win.locator('.toast')).toHaveText('Sent to Koo Millham · Hatch.');
    const sent = comm.calls.find((c) => c.body.command === 'send')!;
    expect(sent.body.target).toBe('session-koo');
    expect(sent.body.body).toContain('Apply exactly these token values, and change nothing else:');
    expect(sent.body.body).toContain('  --type-base: 24px');
    expect(sent.body.body).toContain('  --grain: 0');
    await expect(win.getByTestId('mixer-send')).toHaveText('Send again');
    await expect(win.getByTestId('mixer-sub')).toContainText('Sent just now');
    const library = JSON.parse(readFileSync(join(home, 'effects.json'), 'utf8')) as { params: { token: string; settled?: unknown }[] }[];
    expect(library[0]!.params.find((p) => p.token === '--type-base')!.settled).toBe(24);
    // The page keeps its look: the settled values are the dials' new start.
    expect(await pageStyle(app, 'h1', 'fontSize')).toBe('48px');

    // An agent outside IDEalize hears a send on its next Hatch reply.
    // The second agent works on the same canvas, beside the first page.
    await call(scout, 'open_hatch', { to: `${site.url}/tokens.html`, canvas: workspaceOf(home).tabs[0]!.id });
    const second = await call(scout, 'create_effect', { name: 'Card fan', params: [{ token: '--space-unit', label: 'Padding', group: 'Space', type: 'range', range: { min: 0, max: 64, step: 4, default: 24 }, unit: 'px' }] });
    const secondId = /Created effect (fx_\w+)/.exec(second)![1]!;
    expect(second).toContain('arrive with your next Hatch reply');
    await win.getByTestId('mixer-back').click();
    await win.getByTestId('hatch-list').locator('li .row-main').nth(1).click();
    await win.getByTestId(`effect-row-${secondId}`).click();
    await win.getByTestId('dial-space-unit').locator('input').fill('40');
    await win.getByTestId('mixer-send').click();
    await expect(win.locator('.toast')).toHaveText('scout receives these values with its next Hatch reply.');
    const reply = await call(scout, 'list_effects');
    expect(reply).toContain('"Card fan"');
    expect(reply).toContain('  --space-unit: 40px');
    // The values ride on one reply alone.
    expect(await call(scout, 'list_effects')).not.toContain('Apply exactly these token values');

    // An effect from the library goes on another page from the Hatch tab, and comes off with its minus.
    await win.getByTestId('mixer-back').click();
    await win.getByTestId('add-effect').click();
    await win.getByTestId(`add-effect-${id}`).click();
    await expect(mixer).toBeVisible();
    await win.getByTestId('mixer-back').click();
    await win.getByTestId(`effect-remove-${id}`).click();
    await expect(win.getByTestId(`effect-row-${id}`)).toHaveCount(0);
  } finally {
    await koo.close();
    await scout.close();
    await app.close();
    comm.close();
    await site.close();
  }
});

test('a project’s tweaks.json offers its dials on a canvas attached to the project', async () => {
  const site = await serveSite();
  const home = freshHome();
  const folder = join(home, 'indy');
  const { mkdirSync, writeFileSync } = await import('node:fs');
  mkdirSync(folder);
  writeFileSync(join(folder, 'tweaks.json'), JSON.stringify({ project: 'Indy', params: [{ token: '--type-base', label: 'Base size', group: 'Typography', type: 'range', range: { min: 12, max: 32, step: 1, default: 16 }, unit: 'px', settled: 20 }] }));
  const { app, win } = await launch(home);
  const { url } = JSON.parse(readFileSync(join(home, 'server.json'), 'utf8'));
  // An agent working in the folder opens its page on the folder's canvas.
  const agent = new Client({ name: 'builder', version: '1.0.0' });
  await agent.connect(new StreamableHTTPClientTransport(new URL(`${url}?agent=builder&folder=${encodeURIComponent(folder)}`)));
  try {
    await call(agent, 'navigate', { to: `${site.url}/tokens.html` });
    // The folder's canvas is the second one in the list.
    await win.getByTestId('left-canvases').click();
    await win.getByTestId('canvas-list').locator('li .row-main').nth(1).click();
    await win.getByTestId('hatch-list').locator('li .row-main').first().click();
    await win.getByTestId('add-effect').click();
    await win.getByTestId('add-project-effect').click();
    await expect(win.getByTestId('effects-mixer')).toContainText('Indy dials');
    // The project's settled value is where the dial starts, and the page follows it.
    await expect(win.getByTestId('dial-type-base')).toContainText('20px');
    await expect.poll(() => pageStyle(app, 'h1', 'fontSize')).toBe('40px');
    // Nobody made these dials, so Send waits for an agent, and with no key of its own Hatch cannot list IDEalize's chats.
    await expect(win.getByTestId('mixer-send')).toBeDisabled();
    await expect(win.getByTestId('connect-problem')).toHaveText('Hatch has no way into IDEalize yet. Open IDEalize, which starts Hatch’s connection to its chats.');
  } finally {
    await agent.close();
    await app.close();
    await site.close();
  }
});

test('the stdio command hands Hatch the IDEalize chat it runs in, finding IDEalize’s address in its file', async () => {
  const { mkdirSync, writeFileSync } = await import('node:fs');
  const { StdioClientTransport } = await import('@modelcontextprotocol/client/stdio');
  const site = await serveSite();
  const comm = await standInComm();
  const home = freshHome();
  const dsh = join(home, 'dsh');
  mkdirSync(join(dsh, 'idealize'), { recursive: true });
  writeFileSync(join(dsh, 'idealize', 'comm-host.json'), JSON.stringify({ url: comm.url }));
  const { app } = await launch(home);
  const { DSH_IDEALIZE_HOST: _host, ...env } = process.env;
  const agent = new Client({ name: 'stdio-agent', version: '1.0.0' });
  await agent.connect(new StdioClientTransport({ command: process.execPath, args: [join(process.cwd(), 'out/main/hatch-mcp.js')], env: { ...env, HATCH_HOME: home, HATCH_AGENT: 'claude-code', DSH_HOME: dsh, DSH_SESSION_ID: 'session-koo', DSH_IDEALIZE_KEY: 'k'.repeat(64) } as Record<string, string> }));
  try {
    await call(agent, 'navigate', { to: `${site.url}/tokens.html` });
    const created = await call(agent, 'create_effect', { name: 'Blueprint paper', params: DIALS.slice(0, 1) });
    expect(created).toContain('arrive in this chat’s inbox');
    expect(comm.calls[0]?.headers['x-idealize-session']).toBe('session-koo');
    const library = JSON.parse(readFileSync(join(home, 'effects.json'), 'utf8')) as { owner: { chat: string; label: string } }[];
    expect(library[0]!.owner).toMatchObject({ chat: 'session-koo', label: 'Koo Millham · Hatch' });
  } finally {
    await agent.close();
    await app.close();
    comm.close();
    await site.close();
  }
});

test('Connect Agent names any IDEalize chat, through the key IDEalize hands the Hatch command it starts', async () => {
  const { mkdirSync, writeFileSync } = await import('node:fs');
  const { StdioClientTransport } = await import('@modelcontextprotocol/client/stdio');
  const site = await serveSite();
  const comm = await standInComm();
  const home = freshHome();
  const folder = join(home, 'indy');
  mkdirSync(folder);
  writeFileSync(join(folder, 'tweaks.json'), JSON.stringify({ project: 'Indy', params: [{ token: '--type-base', label: 'Base size', group: 'Typography', type: 'range', range: { min: 12, max: 32, step: 1, default: 16 }, unit: 'px' }] }));
  // IDEalize starts the Hatch command before Hatch opens. It makes no call, so the command hands the key over by itself once Hatch runs.
  const { DSH_SESSION_ID: _s, DSH_IDEALIZE_KEY: _k, DSH_IDEALIZE_HOST: _h, DSH_HOME: _d, ...env } = process.env;
  const idealize = new Client({ name: 'idealize', version: '1.0.0' });
  await idealize.connect(new StdioClientTransport({ command: process.execPath, args: [join(process.cwd(), 'out/main/hatch-mcp.js')], env: { ...env, HATCH_HOME: home, HATCH_AGENT: 'idealize', IDEALIZE_HATCH_KEY: 'h'.repeat(64), IDEALIZE_HOST: comm.url } as Record<string, string> }));
  const { app, win } = await launch(home);
  const { url } = JSON.parse(readFileSync(join(home, 'server.json'), 'utf8'));
  const builder = new Client({ name: 'builder', version: '1.0.0' });
  await builder.connect(new StreamableHTTPClientTransport(new URL(`${url}?agent=builder&folder=${encodeURIComponent(folder)}`)));
  try {
    await call(builder, 'navigate', { to: `${site.url}/tokens.html` });
    await win.getByTestId('left-canvases').click();
    await win.getByTestId('canvas-list').locator('li .row-main').nth(1).click();
    await win.getByTestId('hatch-list').locator('li .row-main').first().click();
    await win.getByTestId('add-effect').click();
    await win.getByTestId('add-project-effect').click();

    // The foot offers Connect Agent, and the field lists IDEalize's chats as the user types, Hatch itself left out.
    await expect(win.getByTestId('mixer-agent')).toHaveText('No agent connected');
    await expect(win.getByTestId('mixer-send')).toBeDisabled();
    await expect(win.getByTestId('connect-agent-button')).toBeDisabled();
    await win.getByTestId('connect-field').click();
    await expect(win.getByTestId('connect-options').getByRole('option')).toHaveCount(2);
    await win.getByTestId('connect-field').fill('@koo');
    await expect(win.getByTestId('connect-options').getByRole('option')).toHaveText(['KKoo MillhamHatch']);
    await win.getByTestId('connect-field').press('Enter');
    await expect(win.getByTestId('connect-field')).toHaveValue('@Koo Millham · Hatch');
    await win.getByTestId('connect-agent-button').click();

    // The chat hears about the effect from Hatch, under Hatch's own name.
    await expect(win.locator('.toast')).toHaveText('Connected Koo Millham · Hatch, which has a note about this effect.');
    const intro = comm.calls.find((c) => c.body.command === 'send')!;
    expect(intro.headers['x-idealize-session']).toBe('app:hatch');
    expect(intro.body.target).toBe('session-koo');
    expect(intro.body.body).toContain('The user has connected you to the effect "Indy dials"');
    expect(intro.body.body).toContain('--type-base');
    await expect(win.getByTestId('mixer-agent')).toContainText('Koo Millham · Hatch');

    // Send reaches the chat the user named.
    await win.getByTestId('dial-type-base').locator('input').fill('22');
    await win.getByTestId('mixer-send').click();
    await expect(win.locator('.toast')).toHaveText('Sent to Koo Millham · Hatch.');
    const sent = comm.calls.filter((c) => c.body.command === 'send').at(-1)!;
    expect(sent.headers['x-idealize-session']).toBe('app:hatch');
    expect(sent.body.body).toContain('  --type-base: 22px');
    expect(sent.body.body?.startsWith('From Hatch')).toBe(false);

    // Change hands the effect to another chat, and Keep leaves it where it was.
    await win.getByTestId('mixer-change-agent').click();
    await expect(win.getByTestId('mixer-agent')).toHaveText('Connected to Koo Millham · Hatch. Name another agent to take its place.');
    await win.getByTestId('connect-cancel').click();
    await expect(win.getByTestId('mixer-agent')).toContainText('Koo Millham · HatchConnected');
    await win.getByTestId('mixer-change-agent').click();
    await win.getByTestId('connect-field').fill('idealize');
    await win.getByTestId('connect-option-session-wan').click();
    await win.getByTestId('connect-agent-button').click();
    await expect(win.getByTestId('mixer-agent')).toContainText('Wan Sandage · IDEalize');
    expect(comm.calls.filter((c) => c.body.command === 'send').at(-1)!.body.target).toBe('session-wan');
    const library = JSON.parse(readFileSync(join(home, 'effects.json'), 'utf8')) as { owner?: { chat: string } }[];
    expect(library[0]!.owner?.chat).toBe('session-wan');
  } finally {
    await builder.close();
    await idealize.close();
    await app.close();
    comm.close();
    await site.close();
  }
});
