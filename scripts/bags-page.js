/**
 * bags-page.js — the Bags page (0.8.0): every bag, pocket and vehicle compartment a player can use, beside what is in one of them. An app in the
 * RAVEN//OS console while a player's interface is Deck; on the RED sheet Go-Bag works as before. Everything that moves something goes through the
 * same calls and the same checks as the sheet's menu (sheet.js), so nothing here can do what the sheet refuses.
 */
import { MOD, context, dragData, pack, unpack } from './adapter.js';
import { isVehicle, vehiclesOf } from './vehicle.js';
import { planMove } from './transfer.js';
import { actorWeight } from './model.js';
import { bagOne, fill, looseRows, rowsOf } from './bags-view.js';
import { menuEntries, moveAndTell, showMenu } from './sheet.js';
import { deckOn, deckStyle } from './deck.js';

export const PAGE = 'raven-os-go-bag-bags';
const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
let app = null, timer = null;

/** The character, then the vehicles and the Stashes of the Loadout Manager he may use. */
function holders(actor) {
  if (!actor) return [];
  const stashes = (() => { try { return game.modules.get('cpr-loadout-manager')?.api?.stashes?.(actor)?.map((s) => s.actor) ?? []; } catch { return []; } })();
  const more = [...(game.user.isGM ? [] : vehiclesOf()), ...stashes].filter((a, i, l) => a && a !== actor && a.testUserPermission(game.user, 'OBSERVER') && l.findIndex((x) => x.id === a.id) === i);
  return [actor, ...more].map((a) => ({ id: a.id, name: a.name, actor: a, mine: a === actor, car: isVehicle(a), can: a.isOwner }));
}

/** What is in no bag, named after where it is. */
const looseName = (h) => (h.mine ? `Loose on ${h.name.split(' ')[0]}` : `Loose in ${h.name}`);

class BagsPage extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = { id: PAGE, classes: ['ros', 'rgb-page'], tag: 'div', window: { title: 'RAVEN//OS — Bags', icon: 'fas fa-suitcase', resizable: true }, position: { width: 900, height: 640 },
    actions: { pick: BagsPage.#pick, back: BagsPage.#back, sheet: BagsPage.#sheet, item: BagsPage.#item, out: BagsPage.#out, put: BagsPage.#put, more: BagsPage.#more, add: BagsPage.#add, move: BagsPage.#move, open: BagsPage.#openHolder } };
  static PARTS = { main: { template: `modules/${MOD}/templates/bags.hbs`, scrollable: ['.rgp-list', '.rgp-pane'] } };
  actorId = null; sel = null; open = false; add = false; status = ''; lost = false;

  get actor() { return game.actors.get(this.actorId) ?? null; }
  #holder(id) { return holders(this.actor).find((h) => h.id === id) ?? null; }
  async _prepareContext() {
    const actor = this.actor; if (!actor) return { none: true };
    const all = holders(actor).map((h) => ({ ...h, ctx: context(h.actor) })), pic = (h, r) => ({ ...r, img: h.actor.items.get(r.id)?.img ?? '' });
    const groups = all.map((h) => ({ name: h.mine ? `On ${h.name.split(' ')[0]}` : h.name, mine: h.mine, car: h.car, id: h.id, rows: rowsOf(h.ctx, h).map((r) => pic(h, r)), loose: { key: `${h.id}/loose`, n: h.mine || h.car ? looseRows(h.ctx).length : 0, name: looseName(h) } })).filter((g) => g.mine || g.rows.length);
    const keys = groups.flatMap((g) => [...g.rows.map((r) => r.key), ...(g.loose.n ? [g.loose.key] : [])]);
    if (this.sel && !keys.includes(this.sel)) { this.sel = null; this.lost = true; this.open = false; } // gone: nothing is picked, so no button lands under the cursor
    if (!this.sel && !this.lost) this.sel = groups[0]?.rows.find((r) => r.n && !r.pockets)?.key ?? groups[0]?.rows[0]?.key ?? null;
    for (const g of groups) { for (const r of g.rows) r.sel = r.key === this.sel; g.loose.sel = g.loose.key === this.sel; }
    const [hid, bid] = (this.sel ?? '/').split('/'), h = all.find((x) => x.id === hid), w = actorWeight(all[0].ctx); let one = null, loose = null;
    if (h && bid === 'loose') loose = { holder: h.id, name: looseName(h), can: h.can, rows: looseRows(h.ctx).map((r) => pic(h, r)) };
    else if (h) { one = bagOne(h.ctx, h, bid, { add: this.add }); if (one) Object.assign(one, pic(h, one), { can: h.can, where: `${h.mine ? 'On' : 'In'} ${h.name}${one.inside ? `, inside ${one.inside}` : ''}`, contents: one.contents.map((r) => pic(h, r)), fits: one.fits.map((r) => pic(h, r)),
      to: !h.can || one.part ? [] : all.filter((t) => t.id !== h.id && t.can).map((t) => { try { planMove(h.actor, bid, t.actor); return { id: t.id, name: t.name }; } catch (e) { return { id: t.id, name: t.name, why: e.message }; } }) }); }
    return { name: actor.name.split(' ')[0], weight: { ...fill(w.current, w.max), over: w.current > w.max }, groups, one, loose, open: this.open && !!(one || loose), status: this.status, pick: this.lost ? 'Pick a bag on the left.' : 'No bag yet. Put one on your sheet, or tick "Is a bag" on an item.' };
  }
  _onRender(context_, options) {
    super._onRender?.(context_, options); const root = this.element; deckStyle(root.ownerDocument);
    for (const row of root.querySelectorAll('[data-item][draggable]')) row.addEventListener('dragstart', (ev) => { const it = this.#itemOf(row); if (it) ev.dataTransfer.setData('text/plain', JSON.stringify(it.toDragData())); });
    for (const zone of root.querySelectorAll('[data-into]')) {
      zone.addEventListener('dragover', (ev) => { ev.preventDefault(); ev.stopPropagation(); zone.classList.add('drop'); });
      zone.addEventListener('dragleave', (ev) => { if (!zone.contains(ev.relatedTarget)) zone.classList.remove('drop'); });
      zone.addEventListener('drop', (ev) => { ev.preventDefault(); ev.stopPropagation(); zone.classList.remove('drop'); this.#dropped(ev, zone.dataset.into); });
    }
    root.querySelector('select[data-move]')?.addEventListener('change', (ev) => { root.querySelector('[data-action="move"]').disabled = !ev.target.value; });
  }
  #itemOf(el) { return this.#holder(el.dataset.holder)?.actor.items.get(el.dataset.item) ?? null; }
  #say(text) { this.status = text; this.render(); }
  async #into(item, holderId, bagId) {
    const h = this.#holder(holderId); if (!h || !item) return;
    if (!h.can || !item.parent?.isOwner) return this.#say(`You can't change what is in there.`);
    if (item.parent !== h.actor) { if (bagId === 'loose') return this.#say('Drop it on a bag.'); moveAndTell(item.parent, item, h.actor, { into: bagId }); return; }
    if (bagId === 'loose') { const r = await unpack(item); return this.#say(r.ok ? `${item.name} is in no bag now.` : r.reason); }
    const r = await pack(item, bagId); this.#say(r.ok ? `${item.name} is in ${h.actor.items.get(bagId)?.name}.` : r.reason);
  }
  #dropped(ev, into) {
    const data = dragData(ev); if (data?.type !== 'Item' || typeof data.uuid !== 'string') return;
    let item = null; try { item = fromUuidSync(data.uuid); } catch { /* not one of ours */ } if (item?.parent?.documentName !== 'Actor') return this.#say('Only things a character, a vehicle or a Stash has can go in a bag.');
    const [h, b] = into.split('/'); return this.#into(item, h, b);
  }
  static #pick(ev, el) { Object.assign(this, { sel: el.dataset.key, open: true, add: false, status: '', lost: false }); this.render(); }
  static #back() { this.open = false; this.render(); }
  static #sheet() { this.actor?.sheet.render(true); }
  static #openHolder(ev, el) { this.#holder(el.dataset.holder)?.actor.sheet.render(true); }
  static #item(ev, el) { this.#itemOf(el)?.sheet.render(true); }
  static async #out(ev, el) { const it = this.#itemOf(el); if (it) { const r = await unpack(it); this.#say(r.ok ? `${it.name} is in no bag now.` : r.reason); } }
  static #put(ev, el) { return this.#into(this.#itemOf(el), el.dataset.holder, el.dataset.bag); }
  static #more(ev, el) { const it = this.#itemOf(el); if (!it) return; const all = menuEntries(it.parent, it), entries = el.dataset.only === 'move' ? all.filter((e) => e.cls === 'cyan') : all, b = el.getBoundingClientRect(); if (!entries.length) return this.#say(`No other bag here can hold ${it.name}.`); showMenu(b.left, b.bottom + 4, it.name, entries); }
  static #add() { this.add = !this.add; this.render(); }
  static #move(ev, el) { const h = this.#holder(el.dataset.holder), t = this.#holder(this.element.querySelector('select[data-move]')?.value), it = h?.actor.items.get(el.dataset.item); if (!t || !it) return; const go = moveAndTell(h.actor, it, t.actor); if (!go) return; Object.assign(this, { status: `Moving ${it.name} to ${t.name}…`, sel: null, lost: true, open: false }); this.render(); go.then((said) => { if (app?.rendered) this.#say(said); }); }
}

/** Open the page for a character (default: your own). */
export function openBags(actor = game.user.character, bagId = null) {
  if (!actor) { ui.notifications.info('Go-Bag: no character to show.'); return null; }
  app ??= new BagsPage(); if (app.actorId !== actor.id) Object.assign(app, { actorId: actor.id, sel: null, lost: false }); if (bagId) Object.assign(app, { sel: `${actor.id}/${bagId}`, open: true, lost: false });
  deckStyle(); app.render({ force: true }); return app;
}
/** Something on an Actor changed: redraw once, when the page is open. */
export function refreshBags() { if (!app?.rendered) return; clearTimeout(timer); timer = setTimeout(() => { if (app?.rendered) app.render(); }, 120); }
/** An app in the console, on Deck only. */
export function joinConsole() {
  const hub = game.modules.get('raven-os-interface-core')?.api?.console; if (!deckOn() || !hub?.register) return;
  hub.register({ id: PAGE, dock: PAGE, label: 'Bags', icon: 'fa-solid fa-suitcase', order: 32, when: ({ isGM, actor }) => !isGM && !!actor, open: ({ actor }) => openBags(actor) });
}
export const closeBags = () => { if (app?.rendered) app.close(); game.modules.get('raven-os-interface-core')?.api?.console?.unregister?.(PAGE); };
