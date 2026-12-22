/**
 * RAVEN//OS Go-Bag — house rules shared with the Loadout Manager (0.6.0, Lawless 2026-12-20).
 *
 * 1. Owned = Carried. RED gives every new physical item the state "owned" and its equip button cycles
 *    Owned → Carried → Equipped → Owned. With Go-Bag and the Loadout Manager there is no "owned but not on you":
 *    anything on a character (or mook) is on them. So an item that lands on one as Owned becomes Carried, and
 *    unequipping goes to Carried. Stashes and other containers keep their state (they never use Owned anyway).
 * 2. Bags never stack. RED merges a dropped item into a same-name stack (seen: a Stash holding "Carryall ×4").
 *    A bag must stay one item, so RED's stack check (`_canStackOnto`, on CPRActor and on CPRContainerActor, which
 *    does not inherit from it) is wrapped to say no when either side is a bag. Nothing in RED's files is edited.
 *    If RED renames the method, the wrap is skipped, the GM is told once, and everything else keeps working.
 */
import { MOD, isBag } from './adapter.js';

const WEARERS = new Set(['character', 'mook']);
const onWearer = (item) => item?.parent?.documentName === 'Actor' && WEARERS.has(item.parent.type);

export function registerRules() {
  // An item created on a character as Owned (dropped, bought, moved, made) starts Carried.
  Hooks.on('preCreateItem', (item) => {
    if (onWearer(item) && item.system?.equipped === 'owned') item.updateSource({ 'system.equipped': 'carried' });
  });
  // Anything that would set an item on a character to Owned (RED's unequip, a macro) sets it to Carried.
  Hooks.on('preUpdateItem', (item, changes) => {
    if (!onWearer(item)) return;
    if (foundry.utils.getProperty(changes, 'system.equipped') === 'owned') foundry.utils.setProperty(changes, 'system.equipped', 'carried');
  });
}

/** Wrap RED's stack check so bags never merge. Returns the names of the classes wrapped. */
export function guardBagStacking() {
  const classes = new Set();
  try { classes.add(CONFIG.Actor.documentClass); } catch { /* none */ }
  try { classes.add(new CONFIG.Actor.documentClass({ name: 'rgb', type: 'container' }).constructor); } catch { /* none */ }
  const wrapped = [];
  for (const C of classes) {
    if (!C || !Object.prototype.hasOwnProperty.call(C, '_canStackOnto') || typeof C._canStackOnto !== 'function') continue;
    if (C._canStackOnto.rgbBagGuard) { wrapped.push(C.name); continue; }
    const original = C._canStackOnto;
    const guard = function (templates, match, incoming, ...rest) {
      try { if (isBag(match) || isBag(incoming)) return false; } catch (e) { console.warn(`[${MOD}] bag stack check`, e); }
      return original.call(this, templates, match, incoming, ...rest);
    };
    guard.rgbBagGuard = true;
    C._canStackOnto = guard;
    wrapped.push(C.name);
  }
  if (wrapped.length < 2) {
    console.warn(`[${MOD}] bags-never-stack guard installed on ${wrapped.length} of 2 actor classes (${wrapped.join(', ') || 'none'})`);
    if (game.user?.isGM) ui.notifications.warn('Go-Bag: could not stop RED from stacking bags on every sheet (RED may have changed). Bags still work.');
  }
  return wrapped;
}

/**
 * GM clean-up, run by hand. Dry run by default: returns what it would change.
 * carryOwned: every Owned item on characters and mooks becomes Carried.
 * splitBagStacks: every bag with an amount over 1 (on any Actor) becomes that many single bags.
 */
export async function carryOwned({ apply = false } = {}) {
  const found = [];
  for (const actor of game.actors) {
    if (!WEARERS.has(actor.type)) continue;
    const ids = actor.items.filter((i) => i.system?.equipped === 'owned').map((i) => i.id);
    if (!ids.length) continue;
    found.push({ actor: actor.name, items: ids.map((id) => actor.items.get(id).name) });
    if (apply) await actor.updateEmbeddedDocuments('Item', ids.map((id) => ({ _id: id, 'system.equipped': 'carried' })));
  }
  return { applied: apply, actors: found.length, items: found.reduce((n, f) => n + f.items.length, 0), found };
}

export async function splitBagStacks({ apply = false } = {}) {
  const found = [];
  for (const actor of game.actors) {
    for (const item of actor.items) {
      const n = Number(item.system?.amount ?? 1);
      if (!(n > 1) || !isBag(item)) continue;
      found.push({ actor: actor.name, bag: item.name, amount: n });
      if (!apply) continue;
      const copy = item.toObject();
      delete copy._id;
      copy.system.amount = 1;
      if (copy.flags?.[MOD]) delete copy.flags[MOD].containedIn;
      // Make the new ones first, then shrink the original, so a failure never loses a bag.
      await actor.createEmbeddedDocuments('Item', Array.from({ length: n - 1 }, () => foundry.utils.deepClone(copy)), { CPRsplitStack: true });
      await item.update({ 'system.amount': 1 });
    }
  }
  return { applied: apply, stacks: found.length, found };
}
