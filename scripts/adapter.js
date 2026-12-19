/**
 * RAVEN//OS Go-Bag — adapter. Every Foundry / RED-Core call lives here (RED 0.93.x on Foundry V13).
 * Packing never moves or copies an item: it only writes a tag (flags.<MOD>.containedIn) on it.
 */
import * as M from './model.js';

export const MOD = 'raven-os-go-bag';
const FLAG_KEYS = ['weight', 'isContainer', 'containerData', 'containedIn', 'capacityBonus', 'upgradeData'];
const setting = (key, fallback) => { try { return game.settings.get(MOD, key); } catch { return fallback; } };

export const settings = () => ({
  capacityMode: setting('capacityMode', 'body'),
  bodyMultiplier: setting('bodyMultiplier', 3),
  customCapacity: setting('customCapacity', 30),
  equippedMultiplier: Number(setting('equippedMultiplier', '0.33')),
  includeUpgradeWeight: setting('includeUpgradeWeight', true),
  excludeOwned: setting('excludeOwned', false),
});

export const flagsOf = (item) => {
  const f = item?.flags?.[MOD] ?? {};
  return Object.fromEntries(FLAG_KEYS.filter((k) => f[k] !== undefined).map((k) => [k, f[k]]));
};

/** Plain-data picture of an actor for the model. */
export function snapshot(actor) {
  return {
    body: actor.system?.stats?.body?.value ?? 10,
    installed: [...(actor.system?.installedItems?.list ?? [])],
    items: actor.items.map((i) => ({
      id: i.id, name: i.name, type: i.type, equipped: i.system?.equipped, amount: i.system?.amount,
      installedList: [...(i.system?.installedItems?.list ?? [])], flags: flagsOf(i),
    })),
  };
}
export const context = (actor) => M.buildContext(snapshot(actor), settings());

/** Untrack an Equipped, tracked armor the way RED's own equip button does. */
async function untrackArmor(item) {
  const actor = item.parent;
  if (item.type !== 'armor' || !item.system?.isTracked || typeof actor?.updateTrackedArmor !== 'function') return;
  const loc = item.system.isHeadLocation ? 'head' : item.system.isBodyLocation ? 'body' : item.system.isShield ? 'shield' : null;
  if (loc) await actor.updateTrackedArmor(loc);
}

/**
 * Put an item into a bag on the same actor. Returns {ok, reason?}.
 * A packed item is never Equipped: an Equipped item becomes Carried (with anything installed in it).
 */
export async function pack(item, bagId) {
  const actor = item?.parent;
  if (!actor || actor.documentName !== 'Actor') return { ok: false, reason: 'Only items on a character can be packed.' };
  const ctx = context(actor);
  const snapItem = ctx.byId.get(item.id);
  const check = M.canPack(ctx, snapItem, bagId);
  if (!check.ok) return check;
  const updates = [{ _id: item.id, [`flags.${MOD}.containedIn`]: bagId }];
  if (item.system?.equipped === 'equipped') {
    await untrackArmor(item);
    updates[0]['system.equipped'] = 'carried';
    const installed = typeof item.recursiveGetAllInstalledItems === 'function' ? item.recursiveGetAllInstalledItems() : [];
    for (const child of installed) {
      if (child?.id && child.system?.equipped === 'equipped') updates.push({ _id: child.id, 'system.equipped': 'carried' });
    }
  }
  await actor.updateEmbeddedDocuments('Item', updates);
  return { ok: true };
}

/** Take an item out of its bag (clears the tag; the item stays where it is, in the state it is in). */
export async function unpack(item) {
  if (!item?.parent || item.flags?.[MOD]?.containedIn === undefined) return { ok: true };
  await item.update({ [`flags.${MOD}.-=containedIn`]: null });
  return { ok: true };
}

/** Clear every tag on this actor that points at the given bag (used when a bag stops being a bag or is deleted). */
export async function clearContents(actor, bagId) {
  const updates = actor.items.filter((i) => i.flags?.[MOD]?.containedIn === bagId).map((i) => ({ _id: i.id, [`flags.${MOD}.-=containedIn`]: null }));
  if (updates.length) await actor.updateEmbeddedDocuments('Item', updates);
  return updates.length;
}

/** Clear tags that don't point at a bag on this actor. Returns the names of the items that were fixed. */
export async function repair(actor) {
  const ctx = context(actor);
  const ids = M.danglingTags(ctx);
  if (ids.length) await actor.updateEmbeddedDocuments('Item', ids.map((id) => ({ _id: id, [`flags.${MOD}.-=containedIn`]: null })));
  return ids.map((id) => ctx.byId.get(id)?.name);
}

let defaultsCache = null;
export async function defaultWeights() {
  if (!defaultsCache) defaultsCache = await (await fetch(`modules/${MOD}/data/default-weights.json`)).json();
  return defaultsCache;
}

/**
 * Give this actor's items the stock weights / bag settings by exact item name (case-insensitive).
 * Never touches an item that already has a weight unless overwrite is true. Never changes what is packed where.
 * @returns {{updated: string[], unmatched: string[]}}
 */
export async function applyDefaultWeights(actor, { overwrite = false } = {}) {
  const table = await defaultWeights();
  const lower = new Map(Object.entries(table).map(([k, v]) => [k.toLowerCase(), v]));
  const updates = []; const updated = []; const unmatched = [];
  for (const item of actor.items) {
    if (['criticalInjury', 'netarch', 'role', 'skill'].includes(item.type)) continue;
    const have = flagsOf(item);
    const entry = table[item.name] ?? lower.get(item.name.toLowerCase());
    const flags = M.flagsFromDefault(entry);
    if (!flags) { if (!have.weight) unmatched.push(item.name); continue; }
    const u = { _id: item.id };
    if (flags.weight && (overwrite || !have.weight)) u[`flags.${MOD}.weight`] = flags.weight;
    if (flags.isContainer && (overwrite || have.isContainer === undefined)) { u[`flags.${MOD}.isContainer`] = true; u[`flags.${MOD}.containerData`] = flags.containerData; }
    if (flags.upgradeData && (overwrite || !have.upgradeData)) u[`flags.${MOD}.upgradeData`] = flags.upgradeData;
    if (flags.capacityBonus && (overwrite || !have.capacityBonus)) u[`flags.${MOD}.capacityBonus`] = flags.capacityBonus;
    if (Object.keys(u).length > 1) { updates.push(u); updated.push(item.name); }
  }
  if (updates.length) await actor.updateEmbeddedDocuments('Item', updates);
  return { updated, unmatched };
}

export const dragData = (event) => {
  try { return foundry.applications.ux.TextEditor.implementation.getDragEventData(event); } catch { return null; }
};
export const esc = (t) => foundry.utils.escapeHTML(String(t ?? ''));
