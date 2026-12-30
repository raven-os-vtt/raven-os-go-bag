/**
 * RAVEN//OS Go-Bag — model. Pure data and rules: no Foundry calls, so it is node-tested.
 *
 * Works on a "snapshot" of an actor (see adapter.snapshot):
 *   { body, installed: [ids installed in the actor itself], items: [ { id, name, type, equipped, amount, concealable,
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
export const isPhysical = (type) => !NON_PHYSICAL.has(type);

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
    // Pockets: the heaviest single item that fits (0 = no limit), and whether weapons must be concealable.
    maxItem: Math.max(0, num(raw.maxItem, 0)),
    // Heaviest bag that fits (pockets: 0.5, so a ChipVault goes in but a Carryall doesn't). Defaults to maxItem.
    maxBag: Math.max(0, num(raw.maxBag, num(raw.maxItem, 0))),
    concealableOnly: raw.concealableOnly === true,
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
  // Bags can sit inside bags (0.4.0). A tag counts unless it points at a missing bag or a non-bag, sits on an
  // installed item, or is part of a loop (a bag that would end up inside itself): those items are simply loose.
  const want = new Map();
  for (const item of snap.items) {
    const bagId = item.flags?.containedIn;
    if (!bagId || bagId === item.id || !bags.has(bagId) || isInstalledNonAmmo(ctx, item)) continue;
    want.set(item.id, bagId);
  }
  const looped = [];
  for (const id of want.keys()) {
    const seen = new Set(); let cur = want.get(id);
    while (cur && !seen.has(cur)) { if (cur === id) { looped.push(id); break; } seen.add(cur); cur = want.get(cur); }
  }
  for (const id of looped) want.delete(id);
  for (const item of snap.items) {
    const bagId = want.get(item.id);
    if (!bagId) continue;
    ctx.packedIn.set(item.id, bagId);
    bags.get(bagId).contents.push(item);
  }
  return ctx;
}

/** The bags an item sits in, innermost first. */
export function ancestors(ctx, id) {
  const out = []; let cur = ctx.packedIn.get(id);
  while (cur && !out.includes(cur)) { out.push(cur); cur = ctx.packedIn.get(cur); }
  return out;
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
 *   carried = the item's own weight before any bag reduction (a bag's contents are not included: see grossWeight);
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
  // Every bag around the item applies its reduction (a pocket inside a Carryall: 95% of 70%).
  for (const bagId of ancestors(ctx, item.id)) {
    const bag = ctx.bags.get(bagId);
    const r = bag.data.weightReduction;
    if (r !== 1) { unit *= r; reasons.push(r === 0 ? `In ${bag.item.name} (weightless)` : `In ${bag.item.name} (${Math.round(r * 100)}% weight)`); }
  }
  const result = { base, qty, unit, carried, total: unit * qty, reasons, hidden };
  if (useCache) ctx.cache.set(item.id, result);
  return result;
}

/** What an item takes up inside a bag: its own weight plus, for a bag, everything in it. No reductions. */
export function grossWeight(ctx, item, opts) {
  return computeItem(ctx, item, opts).carried + (ctx.bags.has(item.id) ? bagLoad(ctx, item.id) : 0);
}

/** Load inside a bag, measured before any weight reduction. Bags inside it count with their full contents. */
export function bagLoad(ctx, bagId) {
  const bag = ctx.bags.get(bagId);
  if (!bag) return 0;
  let load = 0;
  for (const item of bag.contents) load += grossWeight(ctx, item);
  return load;
}

/** Can this item go into this bag? Packed items are never Equipped, so an Equipped item is weighed as Carried. */
export function canPack(ctx, item, bagId) {
  const bag = ctx.bags.get(bagId);
  if (!bag) return { ok: false, reason: 'That item is not a bag.' };
  if (item.id === bagId) return { ok: false, reason: "A bag can't go inside itself." };
  const chain = [bagId, ...ancestors(ctx, bagId)];
  if (chain.includes(item.id)) return { ok: false, reason: `${bag.item.name} is inside ${item.name}; a bag can't go inside something it holds.` };
  if (NON_PHYSICAL.has(item.type)) return { ok: false, reason: `${item.name} isn't a physical item.` };
  if (item.flags?.compartment === true) return { ok: false, reason: `${item.name} is part of the vehicle and can't go inside anything.` };
  if (isInstalledNonAmmo(ctx, item)) return { ok: false, reason: `${item.name} is installed in something; uninstall it first.` };
  if (!bag.data.allowed.includes(categoryOf(item))) return { ok: false, reason: `${bag.item.name} only holds: ${BAG_TYPES[bag.data.bagType]}.` };
  // Size limit (pockets): the item's own weight, without installed upgrades or, for a bag, its contents.
  if (bag.data.maxItem > 0 && baseWeight(item) > bag.data.maxItem + 1e-9) {
    return { ok: false, reason: `${item.name} is too big for ${bag.item.name} (nothing heavier than ${fmt(bag.data.maxItem)}).` };
  }
  if (isBag(item) && bag.data.maxBag > 0 && baseWeight(item) > bag.data.maxBag + 1e-9) {
    return { ok: false, reason: `${item.name} is too big a bag for ${bag.item.name} (no bag heavier than ${fmt(bag.data.maxBag)}).` };
  }
  if (bag.data.concealableOnly && item.type === 'weapon' && item.concealable === false) {
    return { ok: false, reason: `${item.name} isn't concealable, so it doesn't fit in ${bag.item.name}.` };
  }
  const weight = grossWeight(ctx, item, { asIfEquipped: item.equipped === 'equipped' ? 'carried' : item.equipped });
  const now = grossWeight(ctx, item);
  const inside = ancestors(ctx, item.id);
  // The bag itself and every bag around it must have room (the item's current weight doesn't count twice).
  for (const id of chain) {
    const b = ctx.bags.get(id);
    const load = bagLoad(ctx, id) - (inside.includes(id) ? now : 0);
    if (load + weight > b.data.capacity + 1e-9) {
      return { ok: false, reason: `${b.item.name} is full (${fmt(load + weight)} / ${fmt(b.data.capacity)}).` };
    }
  }
  return { ok: true };
}

/**
 * Vehicle cargo (0.7.0): the first of these bags (in the order given) that can take the item.
 * @returns {{id:string|null, reasons:string[]}} id null when none has room; reasons, one per bag tried.
 */
export function chooseBag(ctx, item, bagIds) {
  const reasons = [];
  for (const id of bagIds) {
    const r = canPack(ctx, item, id);
    if (r.ok) return { id, reasons };
    reasons.push(r.reason);
  }
  return { id: null, reasons };
}

/**
 * Would an item from another Actor (with whatever is packed or installed in it) fit in one of this Actor's bags?
 * Works on a copy of the target's snapshot with the incoming items added under ids of their own.
 */
export function fitsFrom(sourceSnap, itemId, targetSnap, bagId, settings) {
  const src = buildContext(sourceSnap, settings);
  const root = src.byId.get(itemId);
  if (!root) return { ok: false, reason: 'That item is gone.' };
  if (isInstalledNonAmmo(src, root)) return { ok: false, reason: `${root.name} is installed in something; uninstall it first.` };
  const incoming = new Map();
  const add = (item, parentId) => {
    if (!item || incoming.has(item.id)) return;
    incoming.set(item.id, { ...item, id: `in:${item.id}`, installedList: (item.installedList ?? []).map((id) => `in:${id}`),
      flags: { ...item.flags, containedIn: parentId ? `in:${parentId}` : undefined } });
    for (const id of item.installedList ?? []) add(src.byId.get(id), null);
    for (const c of src.bags.get(item.id)?.contents ?? []) { incoming.delete(c.id); add(c, item.id); }
  };
  add(root, null);
  const ctx = buildContext({ ...targetSnap, items: [...targetSnap.items, ...incoming.values()] }, settings);
  return canPack(ctx, ctx.byId.get(`in:${itemId}`), bagId);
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
    contents: [...contents].sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ id: c.id, name: c.name, qty: quantity(c), weight: round1(grossWeight(ctx, c)) })),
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
