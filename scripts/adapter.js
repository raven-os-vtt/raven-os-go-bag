/**
 * RAVEN//OS Go-Bag — adapter. Every Foundry / RED-Core call lives here (RED 0.93.x on Foundry V13).
 * Packing never moves or copies an item: it only writes a tag (flags.<MOD>.containedIn) on it.
 */
import * as M from './model.js';

export const MOD = 'raven-os-go-bag';
const FLAG_KEYS = ['weight', 'isContainer', 'containerData', 'containedIn', 'capacityBonus', 'upgradeData', 'compartment', 'order'];
const setting = (key, fallback) => { try { return game.settings.get(MOD, key); } catch { return fallback; } };

export const settings = () => ({
  capacityMode: setting('capacityMode', 'body'),
  bodyMultiplier: setting('bodyMultiplier', 5),
  customCapacity: setting('customCapacity', 30),
  equippedMultiplier: Number(setting('equippedMultiplier', '0.33')),
  includeUpgradeWeight: setting('includeUpgradeWeight', true),
  excludeOwned: setting('excludeOwned', false),
});

/* ---- stock weights: MMuton's table, used for any item that has no value of its own ---- */
let TABLE = null; let TABLE_LOWER = null; const stockCache = new Map(); const srcCache = new Map(); const EXTRA_KEYS = new Set();
/** Drug-type items that are really a bottle or can of drink. */
const DRINK = /\b(beer|vodka|sake|liquor|alcohol|wine|whisk(e)?y|rum|tequila|gin|champagne)\b/i;
const WEAPON_TYPE_NAME = { medPistol: 'Medium Pistol', heavyPistol: 'Heavy Pistol', vHeavyPistol: 'Very Heavy Pistol', smg: 'SMG', heavySmg: 'Heavy SMG',
  shotgun: 'Shotgun', assaultRifle: 'Assault Rifle', sniperRifle: 'Sniper Rifle', bow: 'Bow', grenadeLauncher: 'Grenade Launcher', rocketLauncher: 'Rocket Launcher',
  lightMelee: 'Light Melee', medMelee: 'Medium Melee', heavyMelee: 'Heavy Melee', vHeavyMelee: 'Very Heavy Melee' };
export async function loadStockWeights() {
  if (TABLE) return TABLE;
  const data = await (await fetch(`modules/${MOD}/data/default-weights.json`)).json();
  // Our own additions (estimates for items MMuton's table lacks). His entries win where both exist.
  try {
    const extra = await (await fetch(`modules/${MOD}/data/extra-weights.json`)).json();
    for (const [k, v] of Object.entries(extra)) {
      if (k.startsWith('_')) continue;
      if (data[k] === undefined) { data[k] = v; EXTRA_KEYS.add(k.toLowerCase()); }
      // His entry exists but has no weight (e.g. Tech Bag: bag settings only): take just the weight from ours.
      else if (typeof data[k] === 'object' && data[k].weight === undefined) { data[k] = { ...data[k], weight: typeof v === 'number' ? v : v?.weight }; EXTRA_KEYS.add(k.toLowerCase()); }
    }
  } catch (e) { console.warn(`[${MOD}] extra-weights.json not loaded`, e); }
  TABLE_LOWER = new Map(Object.entries(data).map(([k, v]) => [k.toLowerCase(), v]));
  TABLE = data; stockCache.clear(); srcCache.clear();
  return TABLE;
}
const lookup = (name) => (name ? (TABLE[name] ?? TABLE_LOWER.get(String(name).toLowerCase())) : undefined);
const entryWeight = (e) => (typeof e === 'number' ? e : (e && typeof e === 'object' && e.weight !== undefined ? M.num(e.weight, 0) : null));
/**
 * Last resort: a weight by what kind of thing the item is, so nothing physical weighs nothing just because its
 * name is unknown. Values follow the stock table's own items of the same kind (RED core packs, 2026-12-19):
 * armor by Stopping Power, ammo by variety, clothing by slot, drugs, upgrades. Gear has no such rule.
 * Returns null when there is no rule (the item then shows as having no weight).
 */
// Lawless's values (weights doc, 2026-12-19): bullets 0.2 per 10, arrows 0.1, grenades and batteries 0.5.
const AMMO_VARIETY = { arrow: 0.1, battery: 0.5, grenade: 0.5, rocket: 2 };
const CLOTHING_TYPE = { bottoms: 0.2, footwear: 0.2, jacket: 0.2, top: 0.2, hats: 0.1, jewelry: 0.1, mirrorshades: 0.1, glasses: 0, contactLenses: 0 };
const bodyArmor = (sp) => (sp <= 4 ? 2 : sp <= 7 ? 4 : sp <= 11 ? 5 : sp <= 12 ? 6 : sp <= 13 ? 7 : sp <= 15 ? 8 : 10);
const headArmor = (sp) => (sp <= 4 ? 0.5 : sp <= 7 ? 1 : sp <= 12 ? 2 : sp <= 15 ? 3 : 4);
/**
 * Upgrades by what they are (0.3.7, bands agreed with Lawless 2026-12-19). RED's `system.type` says what the upgrade
 * fits (weapon, cyberdeck, clothing, gear, vehicle, cyberware); within weapon upgrades the name says the rest.
 */
function upgradeWeight(name, type) {
  const n = String(name ?? '');
  if (['vehicle', 'gear', 'cyberware', 'clothing'].includes(type)) return 0; // vehicle parts, HQ rooms, body mods, tailoring: not carried
  if (type === 'cyberdeck') return 0.1; // chips and wiring
  if (/underbarrel/i.test(n)) return /grapple/i.test(n) ? 0.5 : 1;
  if (/drum magazine/i.test(n)) return 0.5;
  if (/extended magazine/i.test(n)) return 0.3;
  if (/biolock|dna lock/i.test(n)) return 0.1;
  if (/rebuild|internals|\btrim\b|edges|\bcore\b|functionality|folding/i.test(n)) return 0; // reworks of the weapon itself, nothing added
  return 0.2; // sights, scopes, silencers, bayonets, Smartgun Link, straps…
}
function classWeight(item) {
  const s = item.system ?? {};
  switch (item.type) {
    case 'armor': {
      if (s.isShield) return 1;
      let w = 0; let any = false;
      if (s.isBodyLocation && s.bodyLocation?.sp !== undefined) { w += bodyArmor(M.num(s.bodyLocation.sp, 0)); any = true; }
      if (s.isHeadLocation && s.headLocation?.sp !== undefined) { w += headArmor(M.num(s.headLocation.sp, 0)); any = true; }
      return any ? w : null;
    }
    case 'ammo': return AMMO_VARIETY[s.variety] ?? 0.02;
    case 'clothing': return CLOTHING_TYPE[s.type] ?? 0.2;
    case 'itemUpgrade': return upgradeWeight(item.name, s.type);
    case 'cyberdeck': return 1;
    case 'weapon': return ['martialArts', 'unarmed'].includes(s.weaponType) ? 0 : s.weaponType === 'thrownWeapon' ? 0.5 : null;
    default: return null;
  }
}

/**
 * Stock values for an item, as flag data, or null. Order: exact name; the name without a trailing "(…)" note
 * (for ammo: that class's "(Basic)" rounds instead);
 * armor "<name> (Body)" + "<name> (Head)" for the locations it covers; a weapon's type (so a renamed or
 * exotic pistol weighs what its class weighs); finally a weight by kind of item (classWeight).
 */
export function stockFor(item) {
  if (!TABLE || !item?.name) return null;
  const s = item.system ?? {};
  const key = `${item.type}|${item.name}|${s.weaponType ?? ''}|${s.isBodyLocation ? `b${s.bodyLocation?.sp ?? ''}` : ''}${s.isHeadLocation ? `h${s.headLocation?.sp ?? ''}` : ''}${s.isShield ? 's' : ''}|${s.variety ?? ''}|${['clothing', 'itemUpgrade'].includes(item.type) ? s.type ?? '' : ''}`;
  if (stockCache.has(key)) return stockCache.get(key);
  let out = null; let src = 'none';
  const tableSrc = (name) => (EXTRA_KEYS.has(String(name).toLowerCase()) ? 'our table' : 'stock table');
  const base = item.name.replace(/\s*\([^)]*\)\s*$/, '').trim();
  if (item.type === 'drug') {
    // Drugs weigh nothing (pills, sprays, patches), whatever a table says; a bottle or can of drink weighs 0.4.
    out = { weight: { value: DRINK.test(item.name) ? 0.4 : 0 } }; src = DRINK.test(item.name) ? 'rule: drink' : 'rule: drugs weigh nothing';
  }
  // Ammo, armor (not shields) and upgrades weigh by kind, whatever the tables say for that name (0.3.6):
  // one number per kind, set by Lawless. Other stock data for the name (e.g. an upgrade's capacity bonus) is kept.
  if (!out && (item.type === 'ammo' || item.type === 'itemUpgrade' || (item.type === 'armor' && !s.isShield))) {
    const w = classWeight(item);
    if (w !== null) { out = { ...(M.flagsFromDefault(lookup(item.name)) ?? {}), weight: { value: w } }; src = `rule: ${item.type} by kind`; }
  }
  if (!out) { out = M.flagsFromDefault(lookup(item.name)); if (out) src = tableSrc(item.name); }
  // Ammo named "<gun class> (<variant>)" must never fall back to the gun's own entry: use the class's Basic rounds.
  if (!out && base !== item.name) {
    const alt = item.type === 'ammo' ? `${base} (Basic)` : base;
    out = M.flagsFromDefault(lookup(alt)); if (out) src = `${tableSrc(alt)}: as "${alt}"`;
  }
  if (!out && item.type === 'armor') {
    const parts = [s.isBodyLocation ? entryWeight(lookup(`${base} (Body)`)) : null, s.isHeadLocation ? entryWeight(lookup(`${base} (Head)`)) : null].filter((v) => v !== null);
    if (parts.length) { out = { weight: { value: parts.reduce((a, b) => a + b, 0) } }; src = `stock table: as "${base}" body/head`; }
  }
  if (!out && item.type === 'weapon') { out = M.flagsFromDefault(lookup(WEAPON_TYPE_NAME[s.weaponType])); if (out) src = `rule: weapon type (${WEAPON_TYPE_NAME[s.weaponType]})`; }
  if (!out) { const w = classWeight(item); if (w !== null) { out = { weight: { value: w } }; src = `rule: ${item.type} by kind`; } }
  stockCache.set(key, out ?? null); srcCache.set(key, src);
  return out ?? null;
}
/** Where an item's weight comes from: "own", "stock table", "our table", "rule: …" or "none". */
export function weightSource(item) {
  if (item?.flags?.[MOD]?.weight !== undefined) return 'own (set on the item)';
  const s = item.system ?? {};
  stockFor(item);
  const key = `${item.type}|${item.name}|${s.weaponType ?? ''}|${s.isBodyLocation ? `b${s.bodyLocation?.sp ?? ''}` : ''}${s.isHeadLocation ? `h${s.headLocation?.sp ?? ''}` : ''}${s.isShield ? 's' : ''}|${s.variety ?? ''}|${['clothing', 'itemUpgrade'].includes(item.type) ? s.type ?? '' : ''}`;
  return srcCache.get(key) ?? 'none';
}

/** The item's own Go-Bag values (flags), without stock values. */
export const ownFlags = (item) => {
  const f = item?.flags?.[MOD] ?? {};
  return Object.fromEntries(FLAG_KEYS.filter((k) => f[k] !== undefined).map((k) => [k, f[k]]));
};
/**
 * Pockets (0.4.0): clothing holds a little, by clothing type. Same for every style, except Nomad Leathers boots.
 * Nothing heavier than 1 fits (no bag heavier than 0.5), weapons must be concealable, contents count 95%. Lawless's numbers, 2026-12-19.
 */
const POCKETS = { jacket: 3, bottoms: 2, top: 0.5 };
export function pocketData(item) {
  if (item?.type !== 'clothing' || !setting('clothingPockets', true)) return null;
  const s = item.system ?? {};
  const capacity = POCKETS[s.type] ?? (s.type === 'footwear' && s.style === 'nomadLeathers' ? 0.5 : 0);
  if (!capacity) return null;
  return { containerType: 'multi', capacity, weightReduction: 0.95, icon: s.type === 'footwear' ? 'fa:shoe-prints' : 'fa:shirt', maxItem: 1, maxBag: 0.5, concealableOnly: true };
}
/** The values in force for an item: its own, with stock values filling in whatever it doesn't set itself. */
export const flagsOf = (item) => {
  const own = ownFlags(item);
  const out = { ...own };
  const stock = setting('stockWeights', true) ? stockFor(item) : null;
  if (stock) {
    if (own.weight === undefined && stock.weight) out.weight = stock.weight;
    if (own.isContainer === undefined && stock.isContainer) { out.isContainer = true; out.containerData = own.containerData ?? stock.containerData; }
    if (own.upgradeData === undefined && stock.upgradeData) out.upgradeData = stock.upgradeData;
    if (own.capacityBonus === undefined && stock.capacityBonus) out.capacityBonus = stock.capacityBonus;
  }
  if (out.isContainer === undefined) {
    const pockets = pocketData(item);
    if (pockets) { out.isContainer = true; out.containerData = own.containerData ?? pockets; }
  }
  return out;
};
export const isBag = (item) => flagsOf(item).isContainer === true;

/** Plain-data picture of an actor for the model. */
export function snapshot(actor) {
  return {
    body: actor.system?.stats?.body?.value ?? 10,
    installed: [...(actor.system?.installedItems?.list ?? [])],
    items: actor.items.map((i) => ({
      id: i.id, name: i.name, type: i.type, equipped: i.system?.equipped, amount: i.system?.amount, concealable: i.system?.concealable?.concealable,
      installedList: [...(i.system?.installedItems?.list ?? [])], flags: flagsOf(i),
    })),
  };
}
export const context = (actor) => M.buildContext(snapshot(actor), settings());

/** Would this item (on another Actor, or on none yet) fit in that bag of the target? */
export const canPackFrom = (item, target, bagId) => M.fitsFrom(snapshot(item.parent ?? { items: [item] }), item.id, snapshot(target), bagId, settings());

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

/**
 * Write the stock values onto this actor's items as their own values (only where an item has none, unless overwrite).
 * Not needed for normal use (stock values apply by themselves); useful before editing them per item.
 * @returns {{updated: string[], unmatched: string[]}}
 */
export async function applyDefaultWeights(actor, { overwrite = false } = {}) {
  await loadStockWeights();
  const updates = []; const updated = []; const unmatched = [];
  for (const item of actor.items) {
    if (['criticalInjury', 'netarch', 'role', 'skill'].includes(item.type)) continue;
    const have = ownFlags(item);
    const flags = stockFor(item);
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
/** Names of this actor's physical items that have neither their own weight nor a stock weight. */
export function unweighted(actor) {
  return actor.items.filter((i) => !['criticalInjury', 'netarch', 'role', 'skill', 'cyberware', 'program', 'vehicle'].includes(i.type) && flagsOf(i).weight === undefined).map((i) => i.name).sort();
}

export const dragData = (event) => {
  try { return foundry.applications.ux.TextEditor.implementation.getDragEventData(event); } catch { return null; }
};
export const esc = (t) => foundry.utils.escapeHTML(String(t ?? ''));
