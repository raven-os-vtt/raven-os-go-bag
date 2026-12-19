/**
 * RAVEN//OS Go-Bag — model. Pure data and rules: no Foundry calls, so it is node-tested.
 *
 * Works on a "snapshot" of an actor (see adapter.snapshot):
 *   { body, installed: [ids installed in the actor itself], items: [ { id, name, type, equipped, amount,
 *     installedList: [ids installed in this item], flags: { weight, isContainer, containerData, containedIn,
 *     capacityBonus, upgradeData } } ] }
 * and a settings object:
 *   { capacityMode: 'body'|'custom', bodyMultiplier, customCapacity, equippedMultiplier, includeUpgradeWeight, excludeOwned }
 *
 * Weight rules are the ones from MMuton's Cyberpunk RED Weight System 2.4 (vehicle rules dropped).
 */

export const BAG_TYPES = Object.freeze({
  multi: 'Any gear', ammo: 'Ammo', armor: 'Armor', clothing: 'Clothing', cyberdeck: 'Cyberdecks', cyberware: 'Cyberware',
  drug: 'Drugs', gear: 'Gear', upgrade: 'Upgrades', program: 'Programs', weapon: 'Weapons',
});
const CATEGORIES = Object.keys(BAG_TYPES).filter((k) => k !== 'multi');
const TYPE_TO_CATEGORY = { itemUpgrade: 'upgrade' };
const NON_PHYSICAL = new Set(['criticalInjury', 'netarch', 'role', 'skill']);

export const num = (v, fallback = 0) => {
  if (v === null || v === undefined || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
export const round1 = (v) => Math.round(v * 10) / 10;
export const fmt = (v) => { if (v > 0 && v < 0.095) return String(Math.round(v * 100) / 100); const r = round1(v).toFixed(1); return r.endsWith('.0') ? r.slice(0, -2) : r; };
export const categoryOf = (item) => TYPE_TO_CATEGORY[item.type] || item.type;
export const isBag = (item) => item?.flags?.isContainer === true;
export const baseWeight = (item) => Math.max(0, num(item?.flags?.weight?.value, 0));
export const quantity = (item) => Math.max(0, num(item?.amount, 1));

/** Normalised bag settings from the item's flags. */
export function bagData(item) {
  const raw = item?.flags?.containerData || {};
  const bagType = BAG_TYPES[raw.containerType] ? raw.containerType : 'multi';
  return {
    bagType,
    capacity: Math.max(0, num(raw.capacity, 50)),
    // Fraction of the contents' weight that still counts (1 = full weight, 0 = weightless).
    weightReduction: Math.min(1, Math.max(0, num(raw.weightReduction, bagType === 'multi' ? 1 : 0))),
    allowed: bagType === 'multi' ? CATEGORIES : [bagType],
    icon: String(raw.icon || 'fa:box-open').replace(/^fa:/, ''),
  };
}

/** Index the snapshot: who is installed where, which items are bags, what is packed in what. */
export function buildContext(snap, settings) {
  const byId = new Map(snap.items.map((i) => [i.id, i]));
  const parentOf = new Map();
  for (const item of snap.items) for (const id of item.installedList ?? []) if (!parentOf.has(id)) parentOf.set(id, item.id);
  const actorInstalled = new Set(snap.installed ?? []);
  const bags = new Map();
  for (const item of snap.items) if (isBag(item)) bags.set(item.id, { item, data: bagData(item), contents: [] });
  const ctx = { snap, settings, byId, parentOf, actorInstalled, bags, packedIn: new Map(), cache: new Map() };
  for (const item of snap.items) {
    const bagId = item.flags?.containedIn;
    if (!bagId || bagId === item.id) continue;
    const bag = bags.get(bagId);
    // A tag that points at a missing bag, at a non-bag, or sits on a bag or an installed item does not count.
    if (!bag || bags.has(item.id) || isInstalledNonAmmo(ctx, item)) continue;
    ctx.packedIn.set(item.id, bagId);
    bag.contents.push(item);
  }
  return ctx;
}

export const isInstalled = (ctx, item) => ctx.actorInstalled.has(item.id) || ctx.parentOf.has(item.id);
export const isInstalledNonAmmo = (ctx, item) => item.type !== 'ammo' && isInstalled(ctx, item);

function upgradeWeight(ctx, item) {
  let total = 0; const names = [];
  for (const id of item.installedList ?? []) {
    const up = ctx.byId.get(id);
    if (up?.type !== 'itemUpgrade') continue;
    const data = up.flags?.upgradeData || {};
    let add = 0;
    if (!data.weightlessWhenAttached) add += baseWeight(up) * quantity(up);
    const adj = num(data.additionalWeight, 0);
    add += data.additionalWeightPercent ? baseWeight(item) * adj / 100 : adj;
    if (add !== 0) { total += add; names.push(up.name); }
  }
  return { total, names };
}

/**
 * Weight of one item.
 * @returns {{base:number, qty:number, unit:number, carried:number, total:number, reasons:string[], hidden:boolean}}
 *   carried = weight before any bag reduction (what counts against a bag's capacity);
 *   total = what counts against the character's capacity.
 */
export function computeItem(ctx, item, { asIfEquipped } = {}) {
  const useCache = asIfEquipped === undefined;
  if (useCache && ctx.cache.has(item.id)) return ctx.cache.get(item.id);
  const { settings } = ctx;
  const equipped = asIfEquipped ?? item.equipped;
  const base = baseWeight(item); const qty = quantity(item);
  const reasons = []; let unit = base; let hidden = base <= 0;

  if (NON_PHYSICAL.has(item.type)) { unit = 0; hidden = true; }
  else if (settings.excludeOwned && equipped === 'owned') { unit = 0; hidden = true; }
  else if (item.type === 'cyberware' && isInstalled(ctx, item)) { unit = 0; reasons.push('Installed (weightless)'); }
  else if (item.type === 'itemUpgrade' && ctx.parentOf.has(item.id)) {
    const parent = ctx.byId.get(ctx.parentOf.get(item.id));
    unit = 0; hidden = false;
    reasons.push(`Installed in ${parent?.name || 'item'}${settings.includeUpgradeWeight ? ' (counted there)' : ''}`);
  } else if (item.type === 'clothing' && equipped === 'equipped') { unit = 0; reasons.push('Worn (weightless)'); }
  else {
    if (settings.includeUpgradeWeight) {
      const up = upgradeWeight(ctx, item);
      if (up.total !== 0) {
        unit = Math.max(0, unit + up.total); hidden = false;
        reasons.push(`${up.total > 0 ? '+' : ''}${fmt(up.total)} from ${up.names.join(', ')}`);
      }
    }
    if ((item.type === 'weapon' || item.type === 'armor') && equipped === 'equipped') {
      const m = num(settings.equippedMultiplier, 1);
      if (m !== 1) { unit *= m; reasons.push(m === 0 ? 'Equipped (weightless)' : `Equipped (×${m})`); }
    }
  }
  const carried = unit * qty;
  const bagId = ctx.packedIn.get(item.id);
  if (bagId) {
    const bag = ctx.bags.get(bagId);
    const r = bag.data.weightReduction;
    if (r !== 1) { unit *= r; reasons.push(r === 0 ? `In ${bag.item.name} (weightless)` : `In ${bag.item.name} (${Math.round(r * 100)}% weight)`); }
  }
  const result = { base, qty, unit, carried, total: unit * qty, reasons, hidden };
  if (useCache) ctx.cache.set(item.id, result);
  return result;
}

/** Load inside a bag, measured before the bag's weight reduction. */
export function bagLoad(ctx, bagId, excludeItemId = null) {
  const bag = ctx.bags.get(bagId);
  if (!bag) return 0;
  let load = 0;
  for (const item of bag.contents) if (item.id !== excludeItemId) load += computeItem(ctx, item).carried;
  return load;
}

/** Can this item go into this bag? Packed items are never Equipped, so an Equipped item is weighed as Carried. */
export function canPack(ctx, item, bagId) {
  const bag = ctx.bags.get(bagId);
  if (!bag) return { ok: false, reason: 'That item is not a bag.' };
  if (item.id === bagId) return { ok: false, reason: "A bag can't go inside itself." };
  if (isBag(item)) return { ok: false, reason: "Bags can't go inside other bags." };
  if (NON_PHYSICAL.has(item.type)) return { ok: false, reason: `${item.name} isn't a physical item.` };
  if (isInstalledNonAmmo(ctx, item)) return { ok: false, reason: `${item.name} is installed in something; uninstall it first.` };
  if (!bag.data.allowed.includes(categoryOf(item))) return { ok: false, reason: `${bag.item.name} only holds: ${BAG_TYPES[bag.data.bagType]}.` };
  const weight = computeItem(ctx, item, { asIfEquipped: item.equipped === 'equipped' ? 'carried' : item.equipped }).carried;
  const load = bagLoad(ctx, bagId, item.id);
  if (load + weight > bag.data.capacity + 1e-9) {
    return { ok: false, reason: `${bag.item.name} is full (${fmt(load + weight)} / ${fmt(bag.data.capacity)}).` };
  }
  return { ok: true };
}

export function maxCapacity(ctx) {
  const s = ctx.settings;
  const base = s.capacityMode === 'custom' ? num(s.customCapacity, 30) : num(ctx.snap.body, 10) * num(s.bodyMultiplier, 3);
  let bonus = 0;
  for (const item of ctx.snap.items) {
    if (item.type !== 'cyberware' || !isInstalled(ctx, item)) continue;
    const v = num(item.flags?.capacityBonus?.value, 0);
    if (v > 0) bonus += v;
  }
  return base + bonus;
}

/** {current, max, percentage, status} — same shape MMuton's module returned, so the Loadout Manager can read it. */
export function actorWeight(ctx) {
  let total = 0;
  for (const item of ctx.snap.items) total += computeItem(ctx, item).total;
  const max = maxCapacity(ctx);
  const pct = max > 0 ? (total / max) * 100 : (total > 0 ? 999 : 0);
  return { current: round1(total), max: round1(max), percentage: Math.round(pct), status: pct > 100 ? 'overweight' : 'normal' };
}

/** One entry per bag: its settings, load and contents (sorted by name). */
export function bagSummaries(ctx) {
  return [...ctx.bags.values()].map(({ item, data, contents }) => ({
    id: item.id, name: item.name, data,
    load: round1(bagLoad(ctx, item.id)),
    contents: [...contents].sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ id: c.id, name: c.name, qty: quantity(c), weight: round1(computeItem(ctx, c).carried) })),
  })).sort((a, b) => a.name.localeCompare(b.name));
}

/** Tags that no longer point at a bag on this actor (reported by the integrity check; they simply don't count). */
export function danglingTags(ctx) {
  return ctx.snap.items.filter((i) => i.flags?.containedIn && !ctx.packedIn.has(i.id)).map((i) => i.id);
}

/**
 * Turn one default-weights entry (a number, or {weight, container, upgrade, capacityBonus}) into flag data.
 */
export function flagsFromDefault(entry) {
  if (typeof entry === 'number') return { weight: { value: entry } };
  if (!entry || typeof entry !== 'object') return null;
  const out = {};
  if (entry.weight !== undefined) out.weight = { value: num(entry.weight, 0) };
  if (entry.container) {
    const c = entry.container; const bagType = BAG_TYPES[c.type] ? c.type : 'multi';
    out.isContainer = true;
    out.containerData = {
      containerType: bagType, capacity: Math.max(0, num(c.capacity, 50)),
      weightReduction: bagType === 'multi' ? Math.min(1, Math.max(0, num(c.reduction, 1))) : 0,
      icon: String(c.icon || 'fa:box-open'),
    };
  }
  if (entry.upgrade) {
    const m = String(entry.upgrade.additionalWeight ?? '0').trim().replace(',', '.').match(/^([+-]?(?:\d+\.?\d*|\.\d+))\s*(%?)$/);
    out.upgradeData = { weightlessWhenAttached: !!entry.upgrade.weightlessWhenAttached, additionalWeight: m ? Number(m[1]) : 0, additionalWeightPercent: !!(m && m[2]) };
  }
  if (num(entry.capacityBonus, 0) > 0) out.capacityBonus = { value: num(entry.capacityBonus, 0) };
  return Object.keys(out).length ? out : null;
}
