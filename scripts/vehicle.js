/**
 * RAVEN//OS Go-Bag — vehicle cargo (0.7.0, Lawless 2026-12-21).
 *
 * Only promoted Pneuma Scene Tools vehicles hold cargo: a promoted vehicle is a permanent RED mook Actor with
 * flags.pneuma-scenetools.promotedVehicle (Scene Tools 2.0.5, vehicle-promotion.js). A placed, unpromoted vehicle is
 * a one-token copy whose items vanish with the token, so it gets nothing here.
 *
 * A vehicle's cargo lives in built-in compartments: ordinary bags (gear items) on the vehicle, marked
 * flags.<MOD>.compartment, that can't leave it or go inside anything. Sizes per vehicle kind are Lawless's
 * (2026-12-21); the GM changes them per vehicle on each compartment's item sheet.
 *
 * Anything that arrives on a vehicle (a drop, the Loadout Manager, a macro) is put in the first compartment with
 * room, right after it is created, by the user who created it. If nothing has room it stays loose on the vehicle
 * (nothing is lost) and that user is told. Cargo is never Equipped: RED equips everything dropped on an open mook
 * sheet, so on a vehicle, equipping a packed item keeps it Carried and in its compartment.
 * Who can use it: owners of the vehicle, as with Stashes. Nothing in RED's or Pneuma's files is changed.
 */
import * as M from './model.js';
import { MOD, snapshot, settings, pack } from './adapter.js';

const PNEUMA = 'pneuma-scenetools';
const SKIP_TYPES = new Set(['criticalInjury', 'netarch', 'role', 'skill', 'vehicle', 'cyberware']);

/** Compartments per vehicle kind (Lawless, 2026-12-21). Concealable = only concealable weapons fit. */
export const KINDS = Object.freeze({
  bike: { label: 'Bike', parts: [{ name: 'Saddlebags', capacity: 10, icon: 'fa:suitcase' }, { name: 'Under-seat', capacity: 1, concealableOnly: true, icon: 'fa:lock' }] },
  car: { label: 'Car', parts: [{ name: 'Trunk', capacity: 60, icon: 'fa:car' }, { name: 'Glovebox', capacity: 2, concealableOnly: true, icon: 'fa:lock' }] },
  van: { label: 'Van or truck', parts: [{ name: 'Cargo bay', capacity: 300, icon: 'fa:truck' }, { name: 'Glovebox', capacity: 2, concealableOnly: true, icon: 'fa:lock' }] },
  boat: { label: 'Boat', parts: [{ name: 'Hold', capacity: 60, icon: 'fa:ship' }] },
  gyro: { label: 'Gyrocopter', parts: [{ name: 'Cargo bay', capacity: 5, icon: 'fa:helicopter' }] },
  av: { label: 'AV', parts: [{ name: 'Cargo bay', capacity: 200, icon: 'fa:plane' }] },
});

export const isVehicle = (actor) => actor?.documentName === 'Actor' && actor.type === 'mook' && !actor.isToken
  && foundry.utils.getProperty(actor, `flags.${PNEUMA}.promotedVehicle`) === true;
export const isCompartment = (item) => item?.flags?.[MOD]?.compartment === true;
export const compartments = (actor) => (actor?.items ? actor.items.filter(isCompartment)
  .sort((a, b) => M.num(a.flags[MOD].order, 0) - M.num(b.flags[MOD].order, 0) || a.name.localeCompare(b.name)) : []);
/** Promoted vehicles this user owns (for the Loadout Manager's Stash list). */
export const vehiclesOf = (user = game.user) => game.actors.filter((a) => isVehicle(a) && a.testUserPermission(user, 'OWNER'));

/** A best guess at the kind, from the names Scene Tools and the GM gave it. The GM can pick another. */
export function guessKind(actor) {
  const vehicleItem = actor.items.find((i) => i.type === 'vehicle');
  const art = foundry.utils.getProperty(actor, `prototypeToken.flags.${PNEUMA}.vehicleArtworkCategory`);
  const text = [actor.name, vehicleItem?.name, art].filter(Boolean).join(' ').toLowerCase();
  if (/\b(gyro)/.test(text)) return 'gyro';
  if (/\b(av-?\d|aerodyne|aerozep|helicopter|copter|jet)\b/.test(text)) return 'av';
  if (/\b(boat|ship|yacht|jetski|jet ski|speedboat|hovercraft)\b/.test(text)) return 'boat';
  if (/\b(van|truck|lorry|bus|hauler|semi|pickup)\b/.test(text)) return 'van';
  // "CGC" is RED's Compact Groundcar (a Nomad's "Moto CGC" is still a car).
  if (/\b(cgc|groundcar|sedan|car)\b/.test(text)) return 'car';
  if (/\b(bike|motorcycle|cycle|moto|scooter|chopper)\b/.test(text)) return 'bike';
  return 'car';
}

/** Add the kind's compartments to a vehicle (GM). Existing compartments are kept; only missing names are added. */
export async function setupCompartments(actor, kind = guessKind(actor)) {
  if (!game.user.isGM) throw new Error('Only the GM sets up a vehicle\'s compartments.');
  if (!isVehicle(actor)) throw new Error(`${actor?.name ?? 'That'} isn't a promoted Scene Tools vehicle. Promote it first (Scene Tools vehicle config).`);
  const def = KINDS[kind];
  if (!def) throw new Error(`Unknown vehicle kind "${kind}".`);
  const have = new Set(compartments(actor).map((c) => c.name));
  const data = def.parts.map((p, i) => ({ p, i })).filter(({ p }) => !have.has(p.name)).map(({ p, i }) => ({
    name: p.name, type: 'gear', img: 'icons/svg/chest.svg',
    system: { equipped: 'carried', description: { value: `<p>Part of ${foundry.utils.escapeHTML(actor.name)} (RAVEN//OS Go-Bag cargo). It stays with the vehicle.</p>` } },
    flags: { [MOD]: { compartment: true, order: i, weight: { value: 0 }, isContainer: true,
      containerData: { containerType: 'multi', capacity: p.capacity, weightReduction: 1, icon: p.icon ?? 'fa:box-open', maxItem: 0, maxBag: 0, concealableOnly: p.concealableOnly === true } } },
  }));
  await actor.update({ [`flags.${MOD}.vehicleKind`]: kind });
  if (data.length) await actor.createEmbeddedDocuments('Item', data, { cprSkipMookAutoInstall: true, rgbNoPlace: true });
  return compartments(actor).map((c) => c.name);
}

/** Summary for the sheet and the API: compartments with load and contents, and what is loose. */
export function cargo(actor) {
  const comps = compartments(actor);
  const ctx = M.buildContext(snapshot(actor), settings());
  const list = comps.map((c) => {
    const bag = ctx.bags.get(c.id);
    const load = M.bagLoad(ctx, c.id);
    return { id: c.id, name: c.name, capacity: bag?.data.capacity ?? 0, load: M.round1(load), free: M.round1(Math.max(0, (bag?.data.capacity ?? 0) - load)),
      concealableOnly: !!bag?.data.concealableOnly,
      contents: (bag?.contents ?? []).map((i) => ({ id: i.id, name: i.name, qty: M.quantity(i), weight: M.round1(M.grossWeight(ctx, i)) })) };
  });
  const loose = actor.items.filter((i) => isLooseCargo(actor, i, ctx)).map((i) => ({ id: i.id, name: i.name, qty: M.quantity({ amount: i.system?.amount }) }));
  return { vehicle: actor.name, kind: actor.flags?.[MOD]?.vehicleKind ?? null, compartments: list, loose };
}

/** A physical item that can be cargo: not a compartment, not part of the vehicle (chassis, vehicle stats). */
export const isCargoCandidate = (item) => !SKIP_TYPES.has(item.type) && !isCompartment(item)
  && !foundry.utils.getProperty(item, `flags.${PNEUMA}.armoredChassis`);
/** Cargo that isn't in a compartment: not packed, not installed, not mounted (Equipped). */
export function isLooseCargo(actor, item, ctx) {
  if (!isCargoCandidate(item)) return false;
  if (ctx.packedIn.has(item.id) || M.isInstalled(ctx, ctx.byId.get(item.id) ?? { id: item.id })) return false;
  if (item.system?.equipped === 'equipped') return false; // mounted weapons, the vehicle's own armor
  return true;
}

/* ---------------- automatic placement ---------------- */

/** Where a drop on a compartment row asked the next arrival to go: actorId → {id, until}. */
const preferred = new Map();
export const preferCompartment = (actor, compartmentId) => preferred.set(actor.id, { id: compartmentId, until: Date.now() + 5000 });

const queue = new Map(); // actorId → Set(itemId)
let timer = null;
function enqueue(item) {
  const set = queue.get(item.parent.id) ?? new Set();
  set.add(item.id); queue.set(item.parent.id, set);
  clearTimeout(timer);
  // Wait until RED has finished its own work on the new items (install trees, mook auto-equip).
  timer = setTimeout(() => { flush().catch((e) => console.error(`[${MOD}] vehicle cargo`, e)); }, 150);
}

async function flush() {
  const jobs = [...queue.entries()]; queue.clear();
  for (const [actorId, ids] of jobs) {
    const actor = game.actors.get(actorId);
    if (!actor || !isVehicle(actor) || !actor.isOwner) continue;
    const comps = compartments(actor);
    if (!comps.length) continue;
    const pref = preferred.get(actorId);
    const prefId = pref && pref.until > Date.now() && actor.items.has(pref.id) ? pref.id : null;
    preferred.delete(actorId);
    const order = [prefId, ...comps.map((c) => c.id)].filter((id, i, a) => id && a.indexOf(id) === i);
    const left = [];
    // Bigger things first, so a pistol doesn't take the room a rifle needed in a small compartment.
    const items = [...ids].map((id) => actor.items.get(id)).filter(Boolean).sort((a, b) => weightOf(actor, b) - weightOf(actor, a));
    for (const item of items) {
      const ctx = M.buildContext(snapshot(actor), settings());
      // Anything new and physical goes in, Equipped or not (RED equips whatever is dropped on an open mook sheet).
      if (!isCargoCandidate(item) || ctx.packedIn.has(item.id) || M.isInstalled(ctx, ctx.byId.get(item.id))) continue;
      const choice = M.chooseBag(ctx, ctx.byId.get(item.id), order);
      const r = choice.id ? await pack(item, choice.id) : { ok: false };
      if (r.ok) continue;
      left.push(item.name);
      // New and loose: RED's mook auto-equip would make it look mounted. Arrivals are Carried; the GM mounts on purpose.
      if (item.system?.equipped === 'equipped') await item.update({ 'system.equipped': 'carried' });
    }
    if (left.length) ui.notifications.warn(`${actor.name}: no room in ${comps.map((c) => c.name).join(' or ')} for ${left.join(', ')}. ${left.length === 1 ? 'It stays' : 'They stay'} loose in the vehicle.`);
  }
}
function weightOf(actor, item) {
  try { const ctx = M.buildContext(snapshot(actor), settings()); return M.grossWeight(ctx, ctx.byId.get(item.id)); } catch { return 0; }
}

export function registerVehicle() {
  // A compartment never leaves its vehicle (a drag to a character, a copy into a Stash).
  Hooks.on('preCreateItem', (item, data, options) => {
    if (!isCompartment(item) || isVehicle(item.parent)) return;
    if (item.parent?.documentName !== 'Actor') return; // the Items sidebar may hold a copy
    ui.notifications.warn(`${item.name} is part of a vehicle and stays with it.`);
    return false;
  });
  // Players can't delete a compartment (the GM can; its contents then stay loose on the vehicle).
  Hooks.on('preDeleteItem', (item, options) => {
    if (!isCompartment(item) || game.user.isGM || !isVehicle(item.parent)) return;
    ui.notifications.warn(`${item.name} is part of ${item.parent.name}. Ask the GM to remove it.`);
    return false;
  });
  // Cargo is never Equipped: equipping a packed item on a vehicle (RED's auto-equip on mook sheets) keeps it Carried
  // and packed. Registered before main.js's "equipping takes it out of its bag" hook, which then sees no equip.
  Hooks.on('preUpdateItem', (item, changes) => {
    if (!isVehicle(item.parent) || item.flags?.[MOD]?.containedIn === undefined) return;
    const f = foundry.utils.getProperty(changes, `flags.${MOD}`) ?? {};
    if ('containedIn' in f || '-=containedIn' in f) return;
    if (foundry.utils.getProperty(changes, 'system.equipped') === 'equipped') foundry.utils.setProperty(changes, 'system.equipped', 'carried');
  });
  // Place what arrives. Bags moved with their contents arrive as one batch; the bag itself is placed once all of it is there.
  Hooks.on('createItem', (item, options, userId) => {
    if (userId !== game.user.id || options?.rgbNoPlace || !isVehicle(item.parent)) return;
    if (!isCargoCandidate(item) || item.flags?.[MOD]?.containedIn) return;
    enqueue(item);
  });
}

/** Put loose cargo away now (GM or owner): everything loose goes into the first compartment with room. */
export async function stowLoose(actor) {
  const ctx = M.buildContext(snapshot(actor), settings());
  for (const item of actor.items) if (isLooseCargo(actor, item, ctx)) { const set = queue.get(actor.id) ?? new Set(); set.add(item.id); queue.set(actor.id, set); }
  await flush();
  return cargo(actor);
}

