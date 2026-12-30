/**
 * RAVEN//OS Go-Bag — a new item, for free (0.9.0). An item dragged from the search on Ctrl+Space (Quick Insert), a compendium or the sidebar onto a
 * bag or a Stash on the Bags page: a new one is made there. Nothing is taken from anywhere, nothing is paid, and nothing is written unless it fits.
 *
 * RED 0.93.2 rules this follows (read from its source):
 * - Who may put new things in a container is the container's own setting ("players-create"); RED checks it in its window, so it is checked here too.
 * - CPRsplitStack: RED would add it to a stack of the same name while a sheet is open, and the bag it was dropped on would be forgotten.
 * - cprSkipMookAutoInstall: a vehicle is a mook, and RED would mount what lands on one while its sheet is open.
 * - Upgrades and programs that belong to the item are made with it by RED itself.
 */
import * as M from './model.js';
import { MOD, canPackFrom, isBag } from './adapter.js';

const no = (reason) => ({ ok: false, reason });
/** The data of the new one: itself, without where it was before. */
export function dataFor(raw, uuid, into = null) {
  const data = foundry.utils.deepClone(raw); for (const k of ['_id', 'folder', 'sort', 'ownership']) delete data[k];
  if (uuid.startsWith('Compendium.')) data._stats = { ...(data._stats ?? {}), compendiumSource: uuid };
  const mine = { ...(data.flags?.[MOD] ?? {}) }; delete mine.containedIn; delete mine.compartment; if (into) mine.containedIn = into;
  data.flags = { ...(data.flags ?? {}), [MOD]: mine }; if (!Object.keys(mine).length) delete data.flags[MOD];
  if (data.system?.equipped === 'equipped') data.system.equipped = 'carried'; // nothing new is worn or held yet
  return data;
}
/** May he, does it exist, does it fit? { ok, doc } or { ok: false, reason }. */
export async function lookAt(uuid, target, into = null) {
  if (!target?.isOwner) return no("You can't change what is in there.");
  if (target.type === 'container' && !game.user.isGM && target.flags?.[game.system.id]?.['players-create'] !== true) return no(`Players can't put new things in ${target.name}. A GM can allow it on its sheet.`);
  let doc = null; try { doc = await fromUuid(uuid); } catch { /* gone, or not his to see */ }
  if (doc?.documentName !== 'Item' || doc.parent) return no("That item can't be found.");
  if (!M.isPhysical(doc.type) || doc.system?.core) return no(`${doc.name} isn't something that can lie in a bag or a Stash.`);
  if (into) { const bag = target.items.get(into); if (!bag || !isBag(bag)) return no('That bag is no longer there.'); const fit = canPackFrom(doc, target, into); if (!fit.ok) return fit; }
  return { ok: true, doc };
}
/** Make it there. `into`: a bag on `target`; without it, it lies there in no bag. { ok, item } or { ok: false, reason }. */
export async function makeNew(uuid, target, { into = null } = {}) {
  const seen = await lookAt(uuid, target, into); if (!seen.ok) return seen;
  const [item] = await target.createEmbeddedDocuments('Item', [dataFor(seen.doc.toObject(), uuid, into)], { CPRsplitStack: true, cprSkipMookAutoInstall: true });
  return item?.id ? { ok: true, item } : no(`${seen.doc.name} could not be made there. Nothing was changed.`);
}
