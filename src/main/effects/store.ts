// The effects library on this Mac: ~/.hatch/effects.json. It stands in for the shared library until that service exists.
import { repairEffects, type Effect } from '@shared/effects';
import { dataFile } from '../paths';
import { push } from '../renderer-rpc';
import { JsonStore } from '../store/json-store';

export const effectsStore = new JsonStore<Effect[]>(dataFile('effects.json'), repairEffects);

/** Changes the library and shows the change in the interface. */
export async function updateEffects(change: (list: Effect[]) => Effect[]): Promise<Effect[]> {
  const list = await effectsStore.update(change);
  push('effects:state', list);
  return list;
}

/** Puts one effect in the library, replacing an effect with the same id. */
export const putEffect = (effect: Effect): Promise<Effect[]> => updateEffects((list) => [...list.filter((e) => e.id !== effect.id), effect]);
