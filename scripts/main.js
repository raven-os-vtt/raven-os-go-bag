/**
 * RAVEN//OS Go-Bag 0.2.0 — entry point: settings, hooks, API.
 * Forked from MMuton's Cyberpunk RED Weight System 2.4 and rebuilt for Foundry V13 / RED-Core 0.93.
 */
import * as M from './model.js';
import { MOD, context, flagsOf, pack, unpack, clearContents, repair, applyDefaultWeights } from './adapter.js';
import { onRenderActorSheet, onRenderItemSheet } from './sheet.js';
import { moveBag, planMove, inspectMove, recoverMove, journalOf } from './transfer.js';

const rerender = () => { for (const app of foundry.applications.instances.values()) if (app.document?.documentName === 'Actor') app.render(); };

Hooks.once('init', () => {
  const reg = (key, data) => game.settings.register(MOD, key, { scope: 'world', config: true, onChange: rerender, ...data });
  reg('capacityMode', { name: 'Carry capacity', hint: 'BODY × multiplier, or the same fixed number for everyone.', type: String, choices: { body: 'BODY × multiplier', custom: 'Fixed number' }, default: 'body' });
  reg('bodyMultiplier', { name: 'Capacity multiplier (BODY × N)', type: Number, default: 3, range: { min: 1, max: 10, step: 0.5 } });
  reg('customCapacity', { name: 'Fixed capacity', hint: 'Used when Carry capacity is set to Fixed number.', type: Number, default: 30 });
  reg('equippedMultiplier', { name: 'Equipped weapons and armor weigh', type: String, choices: { 1: 'Full weight', 0.5: 'Half', 0.33: 'One third', 0: 'Nothing' }, default: '0.33' });
  reg('includeUpgradeWeight', { name: 'Installed upgrades add their weight to the item', type: Boolean, default: true });
  reg('excludeOwned', { name: 'Items marked Owned weigh nothing', hint: 'Treats Owned as "left at home".', type: Boolean, default: false });
});

Hooks.once('ready', () => {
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
    check: (actor) => M.danglingTags(context(need(actor))),
    /** Move a bag and everything packed in it to another Actor. */
    moveBag: (source, bagId, target) => moveBag(need(source), need(bagId), need(target)),
    /** Dry run: throws with the reason if the move isn't allowed. */
    canMoveBag: (source, bagId, target) => { try { planMove(source, bagId, target); return { ok: true }; } catch (e) { return { ok: false, reason: e.message }; } },
    inspectMove, recoverMove,
  });
  // Tell an owner about a bag move that was interrupted (e.g. the browser closed mid-move).
  const stuck = game.actors.filter((a) => a.isOwner && journalOf(a));
  if (stuck.length) ui.notifications.warn(`Go-Bag: an unfinished bag move on ${stuck.map((a) => a.name).join(', ')}. Fix it with game.modules.get('${MOD}').api.recoverMove(actor), or ask the GM.`, { permanent: true });
  console.info(`[${MOD}] ${game.modules.get(MOD).version} ready.`);
});

Hooks.on('renderActorSheetV2', onRenderActorSheet);
Hooks.on('renderItemSheetV2', onRenderItemSheet);

// GM tool in the character sheet's header menu: stock weights for this character's items.
Hooks.on('getHeaderControlsActorSheetV2', (app, controls) => {
  const actor = app?.document ?? app?.actor;
  if (!game.user.isGM || actor?.type !== 'character') return;
  if (app.options?.actions && !app.options.actions.rgbDefaults) {
    app.options.actions.rgbDefaults = async function () {
      const a = this.document ?? this.actor;
      const r = await applyDefaultWeights(a);
      ui.notifications.info(`Go-Bag: set weights on ${r.updated.length} item(s) of ${a.name}; ${r.unmatched.length} had no stock weight.`);
      if (r.unmatched.length) console.info(`[${MOD}] no stock weight for:`, r.unmatched);
    };
  }
  if (!controls.some((c) => c.action === 'rgbDefaults')) controls.push({ action: 'rgbDefaults', icon: 'fas fa-weight-hanging', label: 'Go-Bag: apply stock weights', visible: true });
});

// A copied or moved item keeps its tag only if its bag exists on the new owner (or the caller says the bag is coming too).
Hooks.on('preCreateItem', (item, data, options) => {
  const bagId = item.flags?.[MOD]?.containedIn;
  if (!bagId || options?.rgbKeepTags) return;
  const bag = item.parent?.items?.get(bagId);
  if (bag && bag.flags?.[MOD]?.isContainer === true && item.flags?.[MOD]?.isContainer !== true) return;
  item.updateSource({ [`flags.${MOD}.-=containedIn`]: null });
});

// Equipping a packed item takes it out of its bag. An item that becomes a bag can't stay packed.
Hooks.on('preUpdateItem', (item, changes) => {
  if (item.flags?.[MOD]?.containedIn === undefined) return;
  const f = foundry.utils.getProperty(changes, `flags.${MOD}`) ?? {};
  if ('containedIn' in f || '-=containedIn' in f) return;
  const equipping = foundry.utils.getProperty(changes, 'system.equipped') === 'equipped' && item.system?.equipped !== 'equipped';
  if (equipping || f.isContainer === true) foundry.utils.setProperty(changes, `flags.${MOD}.-=containedIn`, null);
});

// A bag that stops being a bag, or is deleted, lets go of its contents (they stay on the character, untouched).
Hooks.on('updateItem', (item, changes, options, userId) => {
  if (userId !== game.user.id || item.parent?.documentName !== 'Actor') return;
  const f = foundry.utils.getProperty(changes, `flags.${MOD}`);
  if (f && (f.isContainer === false || '-=isContainer' in f)) clearContents(item.parent, item.id).catch((e) => console.warn(`[${MOD}] clear contents`, e));
});
Hooks.on('deleteItem', (item, options, userId) => {
  if (userId !== game.user.id || options?.rgbKeepTags || item.parent?.documentName !== 'Actor') return;
  if (item.flags?.[MOD]?.isContainer !== true) return;
  clearContents(item.parent, item.id).catch((e) => console.warn(`[${MOD}] clear contents`, e));
});
