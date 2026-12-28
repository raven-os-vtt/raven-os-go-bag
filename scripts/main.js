/**
 * RAVEN//OS Go-Bag 0.7.1 — entry point: settings, hooks, API.
 * Forked from MMuton's Cyberpunk RED Weight System 2.4 and rebuilt for Foundry V13 / RED-Core 0.93.
 */
import { deckStyle } from './deck.js';
import { closeBags, joinConsole, openBags, refreshBags } from './bags-page.js';
import * as M from './model.js';
import { MOD, context, flagsOf, isBag, pack, unpack, clearContents, repair, applyDefaultWeights, loadStockWeights, unweighted, weightSource } from './adapter.js';
import { onRenderActorSheet, onRenderItemSheet } from './sheet.js';
import { moveBag, planMove, inspectMove, recoverMove, journalOf } from './transfer.js';
import { registerRules, guardBagStacking, carryOwned, splitBagStacks } from './rules.js';
import { KINDS, registerVehicle, isVehicle, vehiclesOf, compartments, cargo, setupCompartments, guessKind, stowLoose } from './vehicle.js';

registerRules();
// Before the hooks below: on a vehicle, equipping a packed item keeps it packed (see vehicle.js).
registerVehicle();

const rerender = () => { for (const app of foundry.applications.instances.values()) if (app.document?.documentName === 'Actor') app.render(); };

Hooks.once('init', () => {
  const reg = (key, data) => game.settings.register(MOD, key, { scope: 'world', config: true, onChange: rerender, ...data });
  reg('capacityMode', { name: 'Carry capacity', hint: 'BODY × multiplier, or the same fixed number for everyone.', type: String, choices: { body: 'BODY × multiplier', custom: 'Fixed number' }, default: 'body' });
  reg('bodyMultiplier', { name: 'Capacity multiplier (BODY × N)', type: Number, default: 5, range: { min: 1, max: 10, step: 0.5 } });
  reg('customCapacity', { name: 'Fixed capacity', hint: 'Used when Carry capacity is set to Fixed number.', type: Number, default: 30 });
  reg('equippedMultiplier', { name: 'Equipped weapons and armor weigh', type: String, choices: { 1: 'Full weight', 0.5: 'Half', 0.33: 'One third', 0: 'Nothing' }, default: '0.33' });
  reg('includeUpgradeWeight', { name: 'Installed upgrades add their weight to the item', type: Boolean, default: true });
  reg('stockWeights', { name: 'Use stock weights', hint: 'Items without a weight of their own use the built-in tables (matched by name), then a weight for their kind (guns by weapon type, armor by SP, ammo by variety, clothing by slot). Stock bags such as the Carryall are bags automatically. A value set on an item always wins.', type: Boolean, default: true });
  reg('clothingPockets', { name: 'Clothing has pockets', hint: 'Jackets hold 3, bottoms 2, tops 0.5 (Nomad Leathers boots 0.5). Nothing heavier than 1 fits, weapons must be concealable, contents count 95%. Change one item on its Settings tab.', type: Boolean, default: true });
  // Hidden since 0.6.0: Owned = Carried on characters (Lawless, 2026-12-20), so this has nothing left to do.
  game.settings.register(MOD, 'excludeOwned', { scope: 'world', config: false, type: Boolean, default: false, onChange: rerender });
});

Hooks.once('ready', () => {
  // Other modules (the Loadout Manager) wait for this hook: stock bags and weights are known from here on.
  loadStockWeights().then(() => { rerender(); Hooks.callAll(`${MOD}.ready`, game.modules.get(MOD).api); })
    .catch((e) => console.error(`[${MOD}] stock weights failed to load`, e));
  guardBagStacking();
  const need = (v) => { if (!v) throw new Error(`[${MOD}] missing argument`); return v; };
  game.modules.get(MOD).api = Object.freeze({
    version: game.modules.get(MOD).version,
    /** {current, max, percentage, status} */
    weight: (actor) => M.actorWeight(context(need(actor))),
    /** Weight this item adds to its owner's load right now. */
    itemWeight: (item) => (item?.parent ? M.computeItem(context(item.parent), context(item.parent).byId.get(item.id)).total : M.baseWeight({ flags: flagsOf(item) }) * M.quantity({ amount: item?.system?.amount })),
    unitWeight: (item) => M.baseWeight({ flags: flagsOf(item) }),
    /** [{id, name, data, load, contents:[{id,name,qty,weight}]}] */
    bags: (actor) => M.bagSummaries(context(need(actor))),
    bagOf: (item) => item?.flags?.[MOD]?.containedIn ?? null,
    canPack: (item, bagId) => { const ctx = context(need(item?.parent)); return M.canPack(ctx, ctx.byId.get(item.id), bagId); },
    pack, unpack, repair, applyDefaultWeights,
    /** Names of physical items with no weight (own or stock). */
    unweighted: (actor) => unweighted(need(actor)),
    isBag,
    /** Where an item's weight comes from (own / stock table / our table / rule / none). */
    weightSource,
    check: (actor) => M.danglingTags(context(need(actor))),
    /** Move a bag and everything packed in it to another Actor. */
    moveBag: (source, bagId, target) => moveBag(need(source), need(bagId), need(target)),
    /** Dry run: throws with the reason if the move isn't allowed. */
    canMoveBag: (source, bagId, target) => { try { planMove(source, bagId, target); return { ok: true }; } catch (e) { return { ok: false, reason: e.message }; } },
    inspectMove, recoverMove,
    /** GM clean-up, dry run unless {apply: true}: Owned items on characters and mooks → Carried. */
    carryOwned: (opts) => carryOwned(opts),
    /** GM clean-up, dry run unless {apply: true}: split stacked bags (Carryall ×4) into single bags. */
    splitBagStacks: (opts) => splitBagStacks(opts),
    /* ---- vehicle cargo (0.7.0): promoted Scene Tools vehicles hold cargo in built-in compartments ---- */
    /** Is this a promoted Scene Tools vehicle (the only kind that holds cargo)? */
    isVehicle,
    /** Promoted vehicles a user owns (default: you). For listing next to Stashes. */
    vehicles: (user) => vehiclesOf(user ?? game.user),
    /** {vehicle, kind, compartments:[{id,name,capacity,load,free,concealableOnly,contents}], loose:[{id,name,qty}]} */
    cargo: (actor) => cargo(need(actor)),
    /** The vehicle's compartment items, in order. */
    compartments: (actor) => compartments(need(actor)),
    /** Vehicle kinds and their compartments. */
    vehicleKinds: () => foundry.utils.deepClone(KINDS),
    guessKind: (actor) => guessKind(need(actor)),
    /** GM: add a kind's compartments to a promoted vehicle. */
    setupCompartments: (actor, kind) => setupCompartments(need(actor), kind),
    /** Put loose cargo in the first compartment with room. */
    stowLoose: (actor) => stowLoose(need(actor)),
    /** The Bags page (0.8.0): every bag beside what is in one of them. Offered in the console on Deck. */
    openBags: (actor, bagId) => openBags(actor, bagId),
  });
  // Tell an owner about a bag move that was interrupted (e.g. the browser closed mid-move).
  const stuck = game.actors.filter((a) => a.isOwner && journalOf(a));
  if (stuck.length) ui.notifications.warn(`Go-Bag: an unfinished bag move on ${stuck.map((a) => a.name).join(', ')}. Fix it with game.modules.get('${MOD}').api.recoverMove(actor), or ask the GM.`, { permanent: true });
  console.info(`[${MOD}] ${game.modules.get(MOD).version} ready.`);
});

Hooks.on('renderActorSheetV2', onRenderActorSheet);
Hooks.on('renderItemSheetV2', onRenderItemSheet);

// A copied or moved item keeps its tag only if its bag exists on the new owner (or the caller says the bag is coming too).
Hooks.on('preCreateItem', (item, data, options) => {
  const bagId = item.flags?.[MOD]?.containedIn;
  if (!bagId || options?.rgbKeepTags) return;
  const bag = item.parent?.items?.get(bagId);
  if (bag && isBag(bag)) return;
  item.updateSource({ [`flags.${MOD}.-=containedIn`]: null });
});

// Equipping a packed item takes it out of its bag.
Hooks.on('preUpdateItem', (item, changes) => {
  if (item.flags?.[MOD]?.containedIn === undefined) return;
  const f = foundry.utils.getProperty(changes, `flags.${MOD}`) ?? {};
  if ('containedIn' in f || '-=containedIn' in f) return;
  const equipping = foundry.utils.getProperty(changes, 'system.equipped') === 'equipped' && item.system?.equipped !== 'equipped';
  if (equipping) foundry.utils.setProperty(changes, `flags.${MOD}.-=containedIn`, null);
});

// A bag that stops being a bag, or is deleted, lets go of its contents (they stay on the character, untouched).
Hooks.on('updateItem', (item, changes, options, userId) => {
  if (userId !== game.user.id || item.parent?.documentName !== 'Actor') return;
  const f = foundry.utils.getProperty(changes, `flags.${MOD}`);
  if (f && (f.isContainer === false || '-=isContainer' in f)) clearContents(item.parent, item.id).catch((e) => console.warn(`[${MOD}] clear contents`, e));
});
Hooks.on('deleteItem', (item, options, userId) => {
  if (userId !== game.user.id || options?.rgbKeepTags || item.parent?.documentName !== 'Actor') return;
  if (!isBag(item)) return;
  clearContents(item.parent, item.id).catch((e) => console.warn(`[${MOD}] clear contents`, e));
});

/* ---- Deck (0.8.0) ---- */
Hooks.once('ready', () => { deckStyle(); joinConsole(); });
for (const h of ['createItem', 'updateItem', 'deleteItem', 'updateActor']) Hooks.on(h, () => refreshBags());
Hooks.on(`${MOD}.ready`, () => refreshBags());
Hooks.on('raven-os-interface-core.deckStopped', () => closeBags()); // the page is Deck's own; the sheet has everything it does
