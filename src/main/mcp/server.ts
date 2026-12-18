// The only file that imports the MCP SDK, so an SDK change touches one place.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { app } from 'electron';
import { z } from 'zod';
import { begin, end } from '../agents/activity';
import { agentFor, callEnded, callStarted, folderOf, identify, type Agent } from '../agents/agents';
import { HatchError } from '../cdp/session';
import { canAsk } from '../jev/client';
import { BRIEFING_HEAD, briefing } from './guide/brief';
import { noteWorkFolder } from '../project-canvas';
import { credentialOf, takeWaiting, type ChatCredential } from '../effects/idealize';
import { TOOLS } from './tools';
import type { Tool, ToolContext } from './tools/types';

const INSTRUCTIONS = briefing('unknown');
/**
 * An agent silent for this long has most likely started a new conversation, which has never seen the briefing.
 * finish_working does not count: an agent such as Hermes finishes after each batch of calls in one conversation,
 * and a briefing on every batch reads as noise (trial feedback, 24 Sep 2026).
 */
const BRIEF_AGAIN_MS = 30 * 60_000;

async function runTool(tool: Tool, args: Record<string, unknown>, agent: Agent, progress: (message: string) => void, chat: ChatCredential | null) {
  const intent = typeof args.intent === 'string' ? args.intent : '';
  const entry = begin({ agent: agent.id, tool: tool.name, summary: tool.summary ? tool.summary(args) : tool.name, intent, tabId: agent.tabId, hatchId: agent.hatchId });
  const where: { tabId: string | null; hatchId: string | null } = { tabId: agent.tabId, hatchId: agent.hatchId };
  const ctx: ToolContext = { agent, chat, progress, at: (tabId, hatchId) => Object.assign(where, { tabId, hatchId }) };
  // An agent's first call carries the briefing, whichever tool it is, so an agent app that hides the server's instructions still briefs its model.
  // Hatch remembers it by the agent's name, so a new connection under the same name is not briefed again.
  const brief = Date.now() - agent.lastCall > BRIEF_AGAIN_MS;
  callStarted(agent, intent);
  try {
    const result = await tool.run(args, ctx);
    const said = typeof result === 'string' ? result : result.text;
    // Values the user sent from an effect's mixer, which found no way into the agent's inbox, ride on its next reply.
    const sent = takeWaiting(agent.id, chat?.session ?? null);
    const withSent = sent.length ? `${said}\n\n${sent.join('\n\n')}` : said;
    const text = brief && tool.name !== 'finish_working' ? `${withSent}\n\n${BRIEFING_HEAD}\n${briefing((await canAsk()) ? 'on' : 'off')}` : withSent;
    end(entry, { ...where, note: said.split('\n')[0]?.slice(0, 200), detail: typeof result === 'string' ? undefined : result.activity });
    const content: ({ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string })[] = [];
    // Some agent apps drop image content, so the text always carries the saved file's path as well.
    if (typeof result !== 'string' && result.image) content.push({ type: 'image', data: result.image.base64, mimeType: result.image.mimeType });
    content.push({ type: 'text', text });
    return { content };
  } catch (error) {
    const message = error instanceof HatchError ? error.message : `Hatch hit an unexpected error in ${tool.name}: ${error instanceof Error ? error.message : String(error)}`;
    end(entry, { ...where, error: message });
    return { content: [{ type: 'text' as const, text: message }], isError: true };
  } finally {
    callEnded(agent, !!intent);
  }
}

function buildServer(agentId: string, folder: string | null, chat: ChatCredential | null): McpServer {
  const server = new McpServer({ name: 'hatch', title: 'Hatch', version: app.getVersion() }, { instructions: INSTRUCTIONS });
  for (const tool of TOOLS) {
    server.registerTool(
      tool.name,
      { description: tool.description, // Strict, so an argument a tool cannot use is refused. A dropped argument gives a plausible answer to a question nobody asked.
        inputSchema: z.object(tool.shape).strict(), annotations: { readOnlyHint: !!tool.readOnly, openWorldHint: true } },
      async (args, ctx) => {
        const token = ctx.mcpReq._meta?.progressToken;
        let step = 0;
        const progress = (message: string): void => {
          if (token === undefined) return;
          step += 1;
          void ctx.mcpReq.notify({ method: 'notifications/progress', params: { progressToken: token, progress: step, message } }).catch(() => {});
        };
        const agent = agentFor(agentId);
        if (folder) {
          agent.folder = folder;
          void noteWorkFolder(folder);
        }
        return runTool(tool, args as Record<string, unknown>, agent, progress, chat);
      },
    );
  }
  return server;
}

export interface McpEndpoint {
  handle(req: IncomingMessage, res: ServerResponse): void;
  close(): Promise<void>;
}

/** The SDK builds one server per request and keeps no sessions, so a Hatch restart leaves nothing stale for a connected agent. */
export function createEndpoint(): McpEndpoint {
  const handler = createMcpHandler((request) => buildServer(identify(request.requestInfo), folderOf(request.requestInfo), credentialOf(request.requestInfo)), { onerror: (e) => console.error('[mcp]', e.message) });
  const node = toNodeHandler(handler);
  return { handle: (req, res) => void node(req, res), close: () => handler.close() };
}
