// A Projject project keeps its dials in tweaks.json at its root (the tweak-harness skill). Hatch offers that file as an effect
// for a Hatch that shows the project or sits on a canvas attached to its folder, so a project's own dials need no agent step.
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { effectFromTweaks, type Effect } from '@shared/effects';
import { listProjects } from '../servers/manager';

const slug = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** The folder whose tweaks.json speaks for a page: the registered project the address belongs to, then the canvas's folder. */
async function folderFor(url: string, canvasFolder: string | null): Promise<string | null> {
  let host = '';
  let port = '';
  try {
    ({ hostname: host, port } = new URL(url));
  } catch {
    // An address Hatch cannot read belongs to no project.
  }
  const projects = await listProjects();
  const byHost = host.endsWith('.localhost') ? projects.find((p) => slug(p.name) === host.slice(0, -'.localhost'.length)) : undefined;
  const byPort = !byHost && (host === 'localhost' || host === '127.0.0.1') && port ? projects.find((p) => String(p.port) === port) : undefined;
  const project = byHost ?? byPort;
  if (project) return project.kind === 'file' ? dirname(project.folder) : project.folder;
  return canvasFolder;
}

/** The project's dials as an effect, or null when the page has no project or the project has no tweaks.json. */
export async function projectEffect(url: string, canvasFolder: string | null): Promise<Effect | null> {
  const folder = await folderFor(url, canvasFolder);
  if (!folder) return null;
  const file = join(folder, 'tweaks.json');
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
  return effectFromTweaks(raw, file, `fx_project_${slug(folder).slice(-60)}`, new Date().toISOString()).effect;
}
