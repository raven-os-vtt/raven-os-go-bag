/**
 * RAVEN//OS Go-Bag — full-bag moves (0.2.0), single items into another Actor's bag (0.7.1).
 * Moves a bag and everything packed in it from one Actor to another (character, mook or Stash) as one journaled batch.
 *
 * Order, so nothing can be lost: 1. journal on the source Actor, 2. copy bag + contents to the target,
 * 3. verify the copies, 4. only then delete the originals, 5. clear the journal (in the background: the move is done).
 * A failure before step 4 is undone automatically (the copies are removed, the originals were never touched).
 *
 * RED-Core 0.93.2 rules this follows (read from its source):
 * - Things installed in an item (upgrades, programs, the ammo reference of a loaded gun) travel in the item's
 *   install tree (flags.cyberpunk-red-core.cprInstallTree) and RED rebuilds them on the target.
 * - A loaded gun points at its owner's spare ammo stack. RED never moves that stack with the gun: the gun arrives
 *   loaded and linked to an empty stack. Here: if the stack is packed in the same bag it moves with the bag and the
 *   gun is re-linked to it; if it is not in the bag it stays with its owner, as in RED.
 * - Deleting a gun together with its ammo stack is blocked by RED's deletion planner and by cpr-v13-fixes' ammo
 *   guard, so originals are deleted in two steps: everything except packed ammo stacks, then those stacks.
 */
import * as M from './model.js';
import { MOD, context, isBag, canPackFrom } from './adapter.js';

const JOURNAL = 'bagMove';
const SYS = () => game.system.id;
const listOf = (item) => [...(item?.system?.installedItems?.list ?? [])];
const treeOf = (item) => (typeof item?.recursiveGetAllInstalledItems === 'function' ? item.recursiveGetAllInstalledItems().filter(Boolean) : []);
const amountOf = (item) => (item?.system?.amount === undefined ? null : Number(item.system.amount));
const DEL = { unloadAmmo: false, deleteInstalled: true, rgbKeepTags: true };
const fail = (msg) => { throw new Error(msg); };
const resolve = (uuid) => { try { return fromUuidSync(uuid); } catch { return null; } };
let busy = false;
/** Journals being cleared after a finished move: actor uuid → promise. Such a journal is not an unfinished move. */
const clearing = new Map();
function clearLater(actor) {
  const p = clearJournal(actor).catch((e) => console.error(`[${MOD}] could not clear the move journal on ${actor.name}`, e)).finally(() => clearing.delete(actor.uuid));
  clearing.set(actor.uuid, p);
}

export const journalOf = (actor) => actor?.flags?.[MOD]?.[JOURNAL] ?? null;
const setJournal = (actor, j) => actor.update({ [`flags.${MOD}.${JOURNAL}`]: j }, { render: false });
const clearJournal = (actor) => actor.update({ [`flags.${MOD}.-=${JOURNAL}`]: null }, { render: false });

/**
 * What a move would do, without doing it. Throws with a plain reason if the move isn't allowed.
 * With `into` (a bag on the target) any item can move, straight into that bag; without it only a bag can.
 */
export function planMove(source, bagId, target, { into = null } = {}) {
  if (!source || !target) fail('Go-Bag: missing character.');
  if (source.uuid === target.uuid) fail(into ? `It is already on ${target.name}.` : 'The bag is already there.');
  if (!source.isOwner) fail(`You don't own ${source.name}, so you can't take things from it.`);
  if (!target.isOwner) fail(`You don't own ${target.name}, so you can't put things there. Ask the GM to move it.`);
  if (!['character', 'mook', 'container'].includes(target.type)) fail(`${target.name} can't hold items.`);
  if (journalOf(source) && !clearing.has(source.uuid)) fail(`${source.name} has an unfinished bag move. Run Go-Bag recovery first.`);
  const bag = source.items.get(bagId);
  const ctx = context(source);
  const entry = ctx.bags.get(bagId);
  if (!bag) fail('That item is no longer there.');
  if (!entry && !into) fail('That item is not a bag.');
  if (into) { const fit = canPackFrom(bag, target, into); if (!fit.ok) fail(fit.reason); }
  if (bag.flags?.[MOD]?.compartment === true) fail(`${bag.name} is part of ${source.name} and stays with it. Take things out of it instead.`);
  // Everything inside the bag, to any depth (a jacket in the bag brings what is in its pockets).
  const inside = []; const parentBag = {};
  const walk = (id) => { for (const c of ctx.bags.get(id)?.contents ?? []) { inside.push(c.id); parentBag[c.id] = id; walk(c.id); } };
  walk(bagId);
  const contents = inside.map((id) => source.items.get(id)).filter(Boolean);
  const roots = [bag, ...contents];
  const rootIds = new Set(roots.map((r) => r.id));
  const withRoot = []; // installed children deleted with their root (RED rebuilds them on the target)
  const links = []; // { gunId, ammoId }: a packed gun loaded from a packed ammo stack
  const stays = []; // spare ammo stacks that are loaded in a packed gun but are not in the bag
  const expect = {};
  for (const root of roots) {
    if (root.system?.core) fail(`${root.name} is a core item and can't be moved.`);
    const kids = treeOf(root);
    let nonAmmo = 0;
    for (const kid of kids) {
      if (rootIds.has(kid.id)) {
        if (kid.type !== 'ammo') fail(`${kid.name} is installed in ${root.name} and also packed in the bag. Take it out of the bag first.`);
        if (listOf(root).includes(kid.id)) links.push({ gunId: root.id, ammoId: kid.id });
      } else if (kid.type === 'ammo') {
        if (Number(kid.system?.amount ?? 0) > 0) stays.push(kid.name); else withRoot.push(kid.id);
      } else { withRoot.push(kid.id); nonAmmo++; }
    }
    expect[root.id] = { name: root.name, type: root.type, amount: amountOf(root), mag: root.system?.magazine?.value ?? null, nonAmmo };
  }
  // A packed ammo stack that is loaded in a gun which stays behind would be unloaded by RED on delete.
  const moving = new Set([...rootIds, ...withRoot]);
  for (const root of roots) {
    if (root.type !== 'ammo') continue;
    const outside = source.items.filter((i) => !moving.has(i.id) && listOf(i).includes(root.id));
    if (outside.length) fail(entry ? `${root.name} is in the bag but loaded in ${outside.map((i) => i.name).join(', ')}, which isn't. Unload it, or pack the gun too.` : `${root.name} is loaded in ${outside.map((i) => i.name).join(', ')}. Unload it first.`);
  }
  const idMap = Object.fromEntries(roots.map((r) => [r.id, target.items.has(r.id) ? foundry.utils.randomID() : r.id]));
  return { bag, contents, roots, withRoot: [...new Set(withRoot)], links, stays: [...new Set(stays)], expect, idMap, parentBag, into, wasBag: !!entry };
}

function payloadFor(root, plan, bagId) {
  const data = root.toObject();
  data._id = plan.idMap[root.id];
  data.flags ??= {};
  delete data.flags.cprInstallTree;
  if (data.flags[SYS()]) delete data.flags[SYS()].cprInstallTree;
  if (listOf(root).length && typeof root.createInstalledObjectData === 'function') {
    const tree = root.createInstalledObjectData();
    if (tree?.length) foundry.utils.setProperty(data.flags, `${SYS()}.cprInstallTree`, foundry.utils.deepClone(tree));
  }
  data.flags[MOD] ??= {};
  if (root.id === bagId) {
    if (plan.into) data.flags[MOD].containedIn = plan.into; else delete data.flags[MOD].containedIn;
    if (plan.into && data.system?.equipped === 'equipped') data.system.equipped = 'carried'; // a packed item is never Equipped
  } else data.flags[MOD].containedIn = plan.idMap[plan.parentBag[root.id]];
  return data;
}

/** After RED rebuilt a gun's install tree, point the gun at the ammo stack that moved with the bag. */
async function relinkAmmo(target, plan, destBefore) {
  const createdRoots = new Set(Object.values(plan.idMap));
  for (const { gunId, ammoId } of plan.links) {
    const gun = target.items.get(plan.idMap[gunId]);
    const ammo = target.items.get(plan.idMap[ammoId]);
    if (!gun || !ammo) fail('A moved gun or its ammo is missing on the target.');
    const list = listOf(gun);
    const stale = list.filter((id) => id !== ammo.id && target.items.get(id)?.type === 'ammo');
    const next = [...new Set(list.map((id) => (stale.includes(id) ? ammo.id : id)))];
    if (!next.includes(ammo.id)) next.push(ammo.id);
    await gun.update({ 'system.installedItems.list': next });
    // Remove the empty placeholder stack RED created for this gun (never a stack that existed before or that we moved).
    const extras = stale.filter((id) => !destBefore.has(id) && !createdRoots.has(id)
      && Number(target.items.get(id)?.system?.amount ?? 0) === 0
      && !target.items.some((i) => listOf(i).includes(id)));
    if (extras.length) await target.deleteEmbeddedDocuments('Item', extras, DEL);
  }
}

function verify(target, plan, bagId) {
  for (const root of plan.roots) {
    const exp = plan.expect[root.id];
    const copy = target.items.get(plan.idMap[root.id]);
    if (!copy) fail(`${exp.name} did not arrive.`);
    if (copy.type !== exp.type || copy.name !== exp.name) fail(`${exp.name} arrived as something else.`);
    if (exp.amount !== null && amountOf(copy) !== exp.amount) fail(`${exp.name} arrived with the wrong amount (${amountOf(copy)} instead of ${exp.amount}).`);
    if (exp.mag !== null && (copy.system?.magazine?.value ?? null) !== exp.mag) fail(`${exp.name} arrived with the wrong magazine count.`);
    const nonAmmo = treeOf(copy).filter((k) => k.type !== 'ammo').length;
    if (nonAmmo !== exp.nonAmmo) fail(`${exp.name} arrived with ${nonAmmo} installed item(s) instead of ${exp.nonAmmo}.`);
    if (root.id === bagId) {
      if (plan.wasBag && !isBag(copy)) fail(`${exp.name} arrived but is no longer a bag.`);
      if (plan.into && (copy.flags?.[MOD]?.containedIn !== plan.into || !target.items.has(plan.into))) fail(`${exp.name} arrived outside the bag.`);
    }
    else if (copy.flags?.[MOD]?.containedIn !== plan.idMap[plan.parentBag[root.id]]) fail(`${exp.name} arrived outside the bag.`);
  }
  for (const { gunId, ammoId } of plan.links) {
    if (!listOf(target.items.get(plan.idMap[gunId])).includes(plan.idMap[ammoId])) fail('A moved gun is not linked to its ammo.');
  }
}

/** Remove the copies made on the target (roots and whatever RED rebuilt inside them). Originals are untouched. */
async function removeCopies(target, newRootIds) {
  const roots = newRootIds.map((id) => target.items.get(id)).filter(Boolean);
  const ids = new Set(roots.map((r) => r.id));
  for (const r of roots) for (const k of treeOf(r)) if (k.type !== 'ammo' || Number(k.system?.amount ?? 0) === 0) ids.add(k.id);
  const all = [...ids].filter((id) => target.items.has(id));
  const ammo = all.filter((id) => target.items.get(id).type === 'ammo' && newRootIds.includes(id));
  const rest = all.filter((id) => !ammo.includes(id));
  if (rest.length) await target.deleteEmbeddedDocuments('Item', rest, DEL);
  const left = ammo.filter((id) => target.items.has(id));
  if (left.length) await target.deleteEmbeddedDocuments('Item', left, DEL);
}

async function deleteOriginals(source, firstIds, ammoIds) {
  const first = firstIds.filter((id) => source.items.has(id));
  if (first.length) await source.deleteEmbeddedDocuments('Item', first, DEL);
  const second = ammoIds.filter((id) => source.items.has(id));
  if (second.length) await source.deleteEmbeddedDocuments('Item', second, DEL);
}

/**
 * Move a bag and its contents, or with `into` any item straight into a bag on the target. Resolves to { bag, moved: [names], stays: [names] }.
 * Throws with a plain message if the move is refused or fails; says whether anything was changed.
 */
export async function moveBag(source, bagId, target, { into = null } = {}) {
  if (busy) fail('Another bag move is still running.');
  busy = true;
  try {
    await clearing.get(source.uuid);
    const plan = planMove(source, bagId, target, { into });
    const destBefore = new Set(target.items.map((i) => i.id));
    const newRootIds = plan.roots.map((r) => plan.idMap[r.id]);
    const ammoRoots = plan.roots.filter((r) => r.type === 'ammo').map((r) => r.id);
    const firstIds = [...plan.roots.filter((r) => r.type !== 'ammo').map((r) => r.id), ...plan.withRoot];
    const journal = { version: 1, phase: 'moving', sourceUuid: source.uuid, targetUuid: target.uuid, bagName: plan.bag.name,
      newRootIds, mustGo: [...plan.roots.map((r) => r.id), ...plan.withRoot.filter((id) => source.items.get(id)?.type !== 'ammo')],
      firstIds, ammoIds: ammoRoots, started: Date.now() };
    await setJournal(source, journal);
    try {
      const payloads = plan.roots.map((r) => payloadFor(r, plan, bagId));
      await target.createEmbeddedDocuments('Item', payloads, { keepId: true, CPRsplitStack: true, createInstalled: true, cprSkipMookAutoInstall: true, rgbKeepTags: true });
      await relinkAmmo(target, plan, destBefore);
      verify(target, plan, bagId);
      for (const r of plan.roots) if (!source.items.has(r.id)) fail(`${r.name} disappeared from ${source.name} during the move.`);
    } catch (err) {
      // Nothing has been deleted yet: undo the copies and report.
      try { await removeCopies(target, newRootIds); await clearJournal(source); }
      catch (undoErr) { console.error(`[${MOD}] undo failed`, undoErr); fail(`${err.message} The move stopped and could not be undone cleanly: ${source.name} still has everything, but check ${target.name} for copies. Run Go-Bag recovery.`); }
      fail(`${err.message} Nothing was moved.`);
    }
    // No second journal write here: recovery goes by which copies and originals exist, never by a phase.
    try {
      await deleteOriginals(source, firstIds, ammoRoots);
      const left = journal.mustGo.filter((id) => source.items.has(id));
      if (left.length) fail(`${left.length} original item(s) are still on ${source.name}.`);
    } catch (err) {
      console.error(`[${MOD}] move interrupted while removing originals`, err);
      fail(`${plan.bag.name} arrived on ${target.name}, but removing the originals from ${source.name} was interrupted (${err.message}). Run Go-Bag recovery before moving anything else.`);
    }
    clearLater(source);
    return { bag: plan.bag.name, moved: plan.contents.map((c) => c.name), stays: plan.stays };
  } finally { busy = false; }
}

/** Read-only look at an unfinished move. */
export function inspectMove(source) {
  const j = journalOf(source);
  if (!j || clearing.has(source.uuid)) return { status: 'clean' };
  const target = resolve(j.targetUuid);
  const copies = target ? j.newRootIds.filter((id) => target.items.has(id)).length : 0;
  const originals = j.mustGo.filter((id) => source.items.has(id)).length;
  return { status: 'unfinished', phase: j.phase, bag: j.bagName, target: target?.name ?? '(gone)', copies, copiesExpected: j.newRootIds.length, originals, originalsExpected: j.mustGo.length };
}

/**
 * Finish or undo an unfinished move. Only two automatic outcomes:
 * every copy is on the target → remove the remaining originals; every original is still on the source → remove the copies.
 * Anything else is left alone and reported.
 */
export async function recoverMove(source) {
  await clearing.get(source.uuid);
  const j = journalOf(source);
  if (!j) return { status: 'clean', message: 'No unfinished bag move.' };
  const target = resolve(j.targetUuid);
  if (!target) return { status: 'manual', message: 'The other character no longer exists. Nothing was changed.' };
  if (!source.isOwner || !target.isOwner) return { status: 'manual', message: 'You need to own both characters to recover.' };
  const info = inspectMove(source);
  if (info.copies === info.copiesExpected) {
    await deleteOriginals(source, j.firstIds, j.ammoIds);
    if (j.mustGo.some((id) => source.items.has(id))) return { status: 'manual', message: `Could not remove every original from ${source.name}. Nothing else was changed.` };
    await clearJournal(source);
    return { status: 'finished', message: `${j.bagName} is on ${target.name}; the leftover originals were removed from ${source.name}.` };
  }
  if (info.originals === info.originalsExpected) {
    await removeCopies(target, j.newRootIds);
    await clearJournal(source);
    return { status: 'undone', message: `${j.bagName} is back to how it was on ${source.name}; the partial copies were removed from ${target.name}.` };
  }
  return { status: 'manual', message: `Both sides are incomplete (${info.copies}/${info.copiesExpected} copies, ${info.originals}/${info.originalsExpected} originals). Nothing was changed; check both inventories by hand.` };
}
