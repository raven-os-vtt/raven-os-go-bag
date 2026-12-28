/**
 * RAVEN//OS Go-Bag — sheet layer for RED 0.93 (ApplicationV2 sheets, plain DOM, no jQuery).
 * Adds to the character sheet's Gear tab: a load bar, a Bags panel, a weight / bag badge on every row,
 * drag-onto-a-bag packing and a right-click menu. Adds weight and bag settings to the item sheet.
 */
import * as M from './model.js';
import { MOD, context, flagsOf, ownFlags, isBag, pack, unpack, dragData, esc, unweighted, canPackFrom } from './adapter.js';
import { moveBag } from './transfer.js';
import { KINDS, isVehicle, isCompartment, compartments, guessKind, setupCompartments, isCargoCandidate, isLooseCargo, preferCompartment, stowLoose } from './vehicle.js';

const NON_PHYSICAL = new Set(['criticalInjury', 'netarch', 'role', 'skill']);
const warn = (r) => { if (r && !r.ok && r.reason) ui.notifications.warn(r.reason); return r; };
/** Character load: plain until over capacity, then yellow, orange at 2×, red at 3×. */
const loadClass = (pct) => (pct > 300 ? 'over3' : pct > 200 ? 'over2' : pct > 100 ? 'over1' : 'ok');

/* ---------------- character sheet ---------------- */

/** Which bags are folded shut, per browser (key: actorId.bagId). */
const FOLD_KEY = `${MOD}.folded`;
const folded = (() => { try { return new Set(JSON.parse(localStorage.getItem(FOLD_KEY) ?? '[]')); } catch { return new Set(); } })();
const saveFolded = () => { try { localStorage.setItem(FOLD_KEY, JSON.stringify([...folded])); } catch { /* storage unavailable: keep it for this session */ } };

export function onRenderActorSheet(app, element) {
  try {
    const actor = app?.actor ?? app?.document;
    const root = element instanceof HTMLElement ? element : element?.[0];
    if (!actor || actor.documentName !== 'Actor' || !root) return;
    bindBagDrop(app, root);
    if (actor.type === 'container') bindTake(app, root);
    // Characters: the Gear tab, with the LOAD bar. Stashes and other RED containers: the item list, no LOAD bar.
    // Promoted vehicles (mook sheet): a Cargo panel of our own, since RED's mook sheet lists gear as one line.
    const ctx = context(actor);
    const host = actor.type === 'character' ? root.querySelector('.gear-tab-data')
      : actor.type === 'container' ? root.querySelector('.container-sheet .right-content')
        : isVehicle(actor) ? buildCargo(app, root, actor, ctx) : null;
    if (!host) return;
    host.classList.add('rgb-host');
    host.querySelector('.rgb-panel')?.remove();
    if (actor.type === 'character') host.prepend(buildPanel(actor, ctx));
    decorateRows(host, ctx, actor, !!app.isEditable);
    bindOnce(app, root);
  } catch (e) { console.error(`[${MOD}] sheet render`, e); }
}

/* ---------------- vehicle cargo (0.7.0) ---------------- */

/** The Cargo panel on a promoted vehicle's mook sheet. Returns the list element (the host for rows and chips), or null. */
function buildCargo(app, root, actor, ctx) {
  const where = root.querySelector('.mook-special') ?? root.querySelector('.mook-details');
  if (!where) return null;
  where.querySelector('.rgb-cargo')?.remove();
  const comps = compartments(actor);
  const editable = !!app.isEditable;
  const panel = document.createElement('section');
  panel.className = 'rgb-cargo';
  let cap = 0; let load = 0;
  for (const c of comps) { cap += ctx.bags.get(c.id)?.data.capacity ?? 0; load += M.bagLoad(ctx, c.id); }
  const loose = actor.items.filter((i) => isLooseCargo(actor, i, ctx));
  // Rows: compartments, everything packed (any depth), then loose cargo. decorateRows nests them under their bags.
  const packed = actor.items.filter((i) => ctx.packedIn.has(i.id) && isCargoCandidate(i));
  const row = (item) => {
    const qty = M.quantity({ amount: item.system?.amount });
    const mount = !isCompartment(item) && !ctx.packedIn.has(item.id) && ['weapon', 'armor'].includes(item.type) && editable
      ? `<a class="rgb-mount" data-item-id="${item.id}" data-tooltip="Mount on the vehicle (Equip)" aria-label="Mount ${esc(item.name)}"><i class="fas fa-crosshairs"></i></a>` : '';
    return `<li class="item flexrow rgb-cargo-row${isCompartment(item) ? ' rgb-compartment' : ''}" data-item-id="${item.id}"${isCompartment(item) ? '' : ' draggable="true"'}>`
      + `<div class="item-name"><a class="name rgb-open" data-item-id="${item.id}"><img class="item-thumb" src="${esc(item.img)}" alt=""/> ${esc(item.name)}${qty !== 1 ? ` <span class="rgb-qty">×${M.fmt(qty)}</span>` : ''}</a>${mount}</div></li>`;
  };
  const kindOptions = Object.entries(KINDS).map(([k, v]) => `<option value="${k}" ${k === (actor.flags?.[MOD]?.vehicleKind ?? guessKind(actor)) ? 'selected' : ''}>${esc(v.label)}: ${v.parts.map((p) => `${p.name} ${p.capacity}`).join(', ')}</option>`).join('');
  panel.innerHTML = `
    <div class="rgb-cargo-head">
      <span class="rgb-cargo-title">Cargo</span>
      ${comps.length ? `<span class="rgb-cargo-sum" data-tooltip="Everything in the compartments / their combined size">${M.fmt(load)} / ${M.fmt(cap)}</span>` : ''}
    </div>
    ${comps.length ? '' : (game.user.isGM
    ? `<div class="rgb-cargo-setup"><select class="rgb-kind" aria-label="Vehicle kind">${kindOptions}</select><button type="button" class="rgb-btn rgb-setup">Add compartments</button></div>`
    : '<p class="rgb-cargo-note">No compartments yet. Ask the GM to set this vehicle\'s cargo up.</p>')}
    <ol class="items-list rgb-cargo-list">${[...comps, ...packed].map(row).join('')}${loose.length ? `<li class="rgb-cargo-sub">Not in a compartment</li>${loose.map(row).join('')}` : ''}</ol>
    ${loose.length && comps.length && editable ? '<div class="rgb-cargo-actions"><button type="button" class="rgb-btn rgb-stow">Put loose items away</button></div>' : ''}
    ${comps.length ? '<p class="rgb-cargo-note">Drop items on this sheet to stow them (onto a compartment to choose it). Drag a row to a character to take it.</p>' : ''}`;
  where.append(panel);
  const list = panel.querySelector('.rgb-cargo-list');
  panel.querySelector('.rgb-setup')?.addEventListener('click', (ev) => {
    ev.preventDefault();
    setupCompartments(actor, panel.querySelector('.rgb-kind').value).catch((e) => ui.notifications.error(e.message));
  });
  panel.querySelector('.rgb-stow')?.addEventListener('click', (ev) => { ev.preventDefault(); stowLoose(actor).catch((e) => ui.notifications.error(e.message)); });
  panel.addEventListener('click', (ev) => {
    const open = ev.target.closest('.rgb-open');
    const mount = ev.target.closest('.rgb-mount');
    if (mount) { ev.preventDefault(); ev.stopPropagation(); actor.items.get(mount.dataset.itemId)?.update({ 'system.equipped': 'equipped' }); return; }
    if (open && !ev.target.closest('.rgb-out, .rgb-toggle')) { ev.preventDefault(); actor.items.get(open.dataset.itemId)?.sheet.render(true); }
  });
  // Rows drag like RED's own rows (same drag data, so a drop on a character moves the item instead of copying it).
  for (const li of list.querySelectorAll('li.rgb-cargo-row[draggable="true"]')) {
    li.addEventListener('dragstart', (ev) => {
      if (!editable) { ev.preventDefault(); return; }
      if (typeof app._onDragStart === 'function') app._onDragStart.call(app, { currentTarget: li, target: ev.target, dataTransfer: ev.dataTransfer, type: 'dragstart' });
      else ev.dataTransfer.setData('text/plain', JSON.stringify({ type: 'Item', uuid: actor.items.get(li.dataset.itemId)?.uuid, system: { actorId: actor.id, tokenId: null, data: actor.items.get(li.dataset.itemId) } }));
      ev.stopPropagation();
    });
  }
  // An item from somewhere else dropped on a compartment row goes in that compartment if it fits (RED does the drop).
  list.addEventListener('drop', (ev) => {
    const bagEl = ev.target.closest('[data-rgb-bag]');
    if (!bagEl || !isCompartment(actor.items.get(bagEl.dataset.rgbBag))) return;
    const data = dragData(ev);
    if (data?.type === 'Item' && typeof data.uuid === 'string' && !data.uuid.startsWith(`${actor.uuid}.Item.`)) preferCompartment(actor, bagEl.dataset.rgbBag);
  }, true);
  return list;
}

function buildPanel(actor, ctx) {
  const w = M.actorWeight(ctx);
  const none = unweighted(actor);
  const panel = document.createElement('div');
  panel.className = 'rgb-panel';
  panel.innerHTML = `
    <div class="rgb-load ${loadClass(w.percentage)}" data-tooltip="Carried weight / capacity${w.percentage > 100 ? ` · ${M.fmt(w.current / w.max)}× capacity` : ''}">
      <span class="rgb-load-label">LOAD</span>
      <div class="rgb-bar"><div class="rgb-fill" style="width:${Math.min(100, w.percentage)}%"></div></div>
      <span class="rgb-load-num">${M.fmt(w.current)} / ${M.fmt(w.max)}${w.status === 'overweight' ? ' · OVER' : ''}</span>
      ${none.length ? `<span class="rgb-noweight" data-tooltip="No weight set (counts as 0): ${esc(none.join(', '))}. Set one on the item's Settings tab."><i class="fas fa-circle-question"></i> ${none.length}</span>` : ''}
    </div>`;
  return panel;
}

/**
 * Badges on every row, and each bag's contents moved under the bag's own row (the real rows, so RED's buttons,
 * drag and installed-item lists keep working). The bag row gets a chevron to fold its contents away.
 */
function decorateRows(gear, ctx, actor, editable) {
  const rows = new Map();
  for (const row of gear.querySelectorAll('li.item[data-item-id]')) if (!rows.has(row.dataset.itemId)) rows.set(row.dataset.itemId, row);
  for (const [id, row] of rows) {
    const item = ctx.byId.get(id);
    const nameEl = row.querySelector(':scope > .item-name') ?? row.querySelector('.item-name');
    if (!item || !nameEl || nameEl.querySelector('.rgb-badge')) continue;
    const w = M.computeItem(ctx, item);
    const bagId = ctx.packedIn.get(id);
    const bag = ctx.bags.get(id);
    if (bagId) row.classList.add('rgb-packed');
    if (bag) { row.dataset.rgbBag = id; row.dataset.rgbKind = bag.item.type === 'clothing' ? 'pockets' : 'bag'; }
    if (w.hidden && !bagId && !bag) continue;
    const badge = document.createElement('span');
    badge.className = 'rgb-badge';
    badge.dataset.tooltip = [`Weight ${M.fmt(w.total)}${w.qty !== 1 ? ` (${M.fmt(w.base)} each)` : ''}`, ...w.reasons].join(' · ');
    badge.textContent = M.fmt(w.total);
    if (w.total === 0) badge.classList.add('rgb-zero');
    nameEl.append(badge);
    if (bagId && editable) {
      // Take-out button next to the chip (not inside it), so the weight chip looks the same in and out of a bag.
      const out = document.createElement('a');
      out.className = 'rgb-out'; out.dataset.itemId = id;
      out.dataset.tooltip = `Take out of ${ctx.bags.get(bagId).item.name}`;
      out.setAttribute('aria-label', out.dataset.tooltip);
      out.innerHTML = '<i class="fas fa-arrow-up-from-bracket"></i>';
      nameEl.append(out);
    }
    if (bag) {
      // Its own chip, so anything that can hold something stands out in the list.
      const cap = document.createElement('span');
      cap.className = 'rgb-cap';
      cap.dataset.tooltip = `${bag.item.type === 'clothing' ? 'Pockets' : 'Bag'}: holds ${M.fmt(M.bagLoad(ctx, id))} of ${M.fmt(bag.data.capacity)}${bag.data.weightReduction !== 1 ? ` · contents count ${Math.round(bag.data.weightReduction * 100)}%` : ''}`;
      cap.innerHTML = `<i class="fas fa-${esc(bag.data.icon)}"></i> ${M.fmt(M.bagLoad(ctx, id))}/${M.fmt(bag.data.capacity)}`;
      badge.before(cap);
    }
  }
  for (const [bagId, bag] of ctx.bags) {
    const bagRow = rows.get(bagId);
    const nameEl = bagRow?.querySelector(':scope > .item-name') ?? bagRow?.querySelector('.item-name');
    if (!bagRow || !nameEl) continue;
    const key = `${actor.id}.${bagId}`;
    const shut = folded.has(key);
    const kids = [...bag.contents].sort((a, b) => a.name.localeCompare(b.name)).map((c) => rows.get(c.id)).filter(Boolean);
    const toggle = document.createElement('a');
    toggle.className = 'rgb-toggle';
    toggle.dataset.tooltip = kids.length ? `${kids.length} item(s) inside: click to ${shut ? 'show' : 'hide'}` : 'Empty: drag an item here, or right-click an item';
    toggle.innerHTML = `<i class="fa-solid fa-chevron-up fa-sm${shut ? ' fa-flip-vertical' : ''}"></i><span class="rgb-count">${kids.length}</span>`;
    (nameEl.querySelector('.rgb-cap') ?? nameEl.querySelector('.rgb-badge'))?.before(toggle);
    if (!kids.length) continue;
    const nest = document.createElement('ol');
    nest.className = `rgb-nest items-list${shut ? ' rgb-shut' : ''}`;
    for (const kid of kids) {
      kid.classList.remove('hide');
      // RED's drag listener on this row has already run; stop the event so the bag row's listener doesn't replace the data.
      kid.addEventListener('dragstart', (ev) => ev.stopPropagation());
      nest.append(kid);
    }
    bagRow.append(nest);
    toggle.addEventListener('click', (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      const nowShut = !nest.classList.contains('rgb-shut');
      nest.classList.toggle('rgb-shut', nowShut);
      toggle.querySelector('i').classList.toggle('fa-flip-vertical', nowShut);
      if (nowShut) folded.add(key); else folded.delete(key);
      saveFolded();
    });
  }
  gear.addEventListener('click', (ev) => {
    const out = ev.target.closest?.('.rgb-out');
    if (!out) return;
    ev.preventDefault(); ev.stopPropagation();
    unpack(actor.items.get(out.dataset.itemId));
  }, { once: false, capture: true, signal: (gear._rgbAbort = (gear._rgbAbort?.abort(), new AbortController())).signal });
}

/**
 * Any Actor sheet (character, mook, Stash): a packed bag dropped here from another Actor is moved with its contents
 * by Go-Bag instead of RED. Capture phase, so it runs before RED's own drop handler. Empty bags and ordinary items
 * are left to RED.
 */
function bindBagDrop(app, root) {
  if (root.dataset.rgbBagDrop) return;
  root.dataset.rgbBagDrop = '1';
  root.addEventListener('drop', (ev) => {
    const data = dragData(ev);
    if (data?.type !== 'Item' || typeof data.uuid !== 'string') return;
    let item = null;
    try { item = fromUuidSync(data.uuid); } catch { return; }
    const source = item?.parent;
    const target = app.actor ?? app.document;
    if (!source || source.documentName !== 'Actor' || !target || source.uuid === target.uuid) return;
    if (!isBag(item)) return;
    const packed = context(source).bags.get(item.id)?.contents.length ?? 0;
    if (!packed) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    moveAndTell(source, item, target);
  }, true);
}

const moving = new Set(); // item uuids on their way, so a double click doesn't start a second move
/** Move a bag with its contents (or any item into one of the target's bags) and say what happened. */
export function moveAndTell(source, item, target, { into = null } = {}) {
  const key = item.uuid;
  if (moving.has(key)) return;
  moving.add(key);
  const packed = context(source).bags.get(item.id)?.contents.length ?? 0;
  const where = into ? `${target.items.get(into)?.name} on ${target.name}` : target.name;
  if (packed) ui.notifications.info(`Moving ${item.name} and ${packed} packed item(s) to ${where}…`);
  return moveBag(source, item.id, target, { into }).then((r) => {
    const said = `${r.bag} moved to ${where}${r.moved.length ? ` with ${r.moved.length} item(s) inside` : ''}.${r.stays.length ? ` Spare ammo not in the bag stayed with ${source.name}: ${r.stays.join(', ')}.` : ''}`;
    ui.notifications.info(said); return said;
  }).catch((e) => { console.error(`[${MOD}] bag move`, e); ui.notifications.error(e.message, { permanent: true }); return e.message; })
    .finally(() => moving.delete(key));
}

/* ---------------- RED container sheets: taking things out (0.7.1) ---------------- */

/** Who RED's container window hands things to: "Trade with", else the player's own character (RED's own rule). */
function partnerOf(app) {
  const id = app.tradePartnerId || (game.user.isGM ? null : game.user.character?.id);
  return id ? game.actors.get(id) ?? null : null;
}
const redFlag = (actor, key) => actor.flags?.[game.system.id]?.[key] === true;

/**
 * RED's hand icon ("Take all") and the shop's cart move one item, so a packed bag would leave its contents behind.
 * Where things are free, Go-Bag moves the bag with everything in it. Where they cost money the sale is stopped, since
 * RED only charges for the bag itself. Empty bags, other items and endless stock are left to RED. Capture phase, so it
 * runs before RED's own click handler.
 */
function bindTake(app, root) {
  if (root.dataset.rgbTake) return;
  root.dataset.rgbTake = '1';
  root.addEventListener('click', (ev) => {
    const button = ev.target.closest?.('a.item-action[data-action-type="purchase"]');
    const source = app.actor ?? app.document;
    const item = button && source.items.get(button.closest('[data-item-id]')?.dataset.itemId);
    if (!item || !isBag(item) || redFlag(source, 'infinite-stock')) return;
    if (!context(source).bags.get(item.id)?.contents.length) return;
    const free = redFlag(source, 'items-free');
    const target = partnerOf(app);
    if (free && !target) return; // RED asks for a "Trade with" character
    ev.preventDefault(); ev.stopImmediatePropagation();
    if (!free) { ui.notifications.warn(`${item.name} still has things in it, and the price is for the empty bag. Take them out first.`); return; }
    moveAndTell(source, item, target);
  }, true);
}

/** The sheet's root element survives re-renders, so the delegated listeners are bound once per window. */
function bindOnce(app, root) {
  if (root.dataset.rgbBound) return;
  root.dataset.rgbBound = '1';
  const actorOf = () => app.actor ?? app.document;
  const ownItem = (ev) => {
    const data = dragData(ev);
    if (data?.type !== 'Item' || typeof data.uuid !== 'string') return null;
    const actor = actorOf();
    if (!data.uuid.startsWith(`${actor.uuid}.Item.`)) return null;
    return actor.items.get(data.uuid.split('.').pop()) ?? null;
  };
  // Capture phase: runs before RED's own drop handler, and only takes over drops of this character's own items.
  root.addEventListener('drop', (ev) => {
    root.querySelectorAll('.rgb-drop').forEach((el) => el.classList.remove('rgb-drop'));
    if (!app.isEditable) return;
    const gear = ev.target.closest?.('.rgb-host');
    if (!gear) return;
    const item = ownItem(ev);
    if (!item) return;
    const bagEl = ev.target.closest('[data-rgb-bag]');
    const bagId = bagEl?.dataset.rgbBag;
    const current = item.flags?.[MOD]?.containedIn;
    if (bagId && bagId !== item.id) {
      ev.preventDefault(); ev.stopImmediatePropagation();
      if (bagId !== current) pack(item, bagId).then(warn);
    } else if (current && !bagId) {
      ev.preventDefault(); ev.stopImmediatePropagation();
      unpack(item);
    }
  }, true);
  root.addEventListener('dragover', (ev) => {
    const bagEl = ev.target.closest?.('.rgb-host [data-rgb-bag]');
    root.querySelectorAll('.rgb-drop').forEach((el) => { if (el !== bagEl) el.classList.remove('rgb-drop'); });
    if (bagEl) { bagEl.classList.add('rgb-drop'); ev.preventDefault(); }
  }, true);
  for (const evName of ['dragend', 'drop', 'dragleave']) {
    root.addEventListener(evName, (ev) => { if (evName !== 'dragleave' || !root.contains(ev.relatedTarget)) root.querySelectorAll('.rgb-drop').forEach((el) => el.classList.remove('rgb-drop')); });
  }
  root.addEventListener('contextmenu', (ev) => {
    if (!app.isEditable) return;
    const row = ev.target.closest?.('.rgb-host li.item[data-item-id]');
    if (!row) return;
    const actor = actorOf();
    const item = actor.items.get(row.dataset.itemId);
    if (!item) return;
    const entries = menuEntries(actor, item);
    if (!entries.length && !takeEntries(app, actor, item).length) return;
    ev.preventDefault(); ev.stopPropagation();
    showMenu(ev.clientX, ev.clientY, item.name, actor.type === 'container' ? containerEntries(app, actor, item, entries) : entries);
  });
}

export function menuEntries(actor, item) {
  if (isCompartment(item)) return [];
  const ctx = context(actor);
  const snap = ctx.byId.get(item.id);
  if (!snap) return [];
  const current = ctx.packedIn.get(item.id);
  const entries = [];
  if (current) entries.push({ icon: 'arrow-up-from-bracket', label: `Take out of ${ctx.bags.get(current).item.name}`, run: () => unpack(item) });
  for (const [bagId, bag] of ctx.bags) {
    if (bagId === current || bagId === item.id) continue;
    const check = M.canPack(ctx, snap, bagId);
    // Only offer what could work, or what is merely full: no line for pockets that can't take it, bags of the
    // wrong kind, or a bag that sits inside this one.
    if (!check.ok && (bag.item.type === 'clothing' || !bag.data.allowed.includes(M.categoryOf(snap)) || M.ancestors(ctx, bagId).includes(item.id))) continue;
    entries.push({ icon: bag.data.icon, cls: 'cyan', label: `${current ? 'Move to' : 'Put in'} ${bag.item.name}`, disabled: !check.ok, hint: check.reason, run: () => pack(item, bagId).then(warn) });
  }
  return entries;
}

/** Lines that take an item out of a free container, straight into a bag of the character it is handed to. */
function takeEntries(app, source, item) {
  if (source.type !== 'container' || !redFlag(source, 'items-free') || redFlag(source, 'infinite-stock')) return [];
  const target = partnerOf(app);
  if (!target?.isOwner || !source.isOwner || target.uuid === source.uuid) return [];
  const snap = context(source).byId.get(item.id);
  const entries = [];
  for (const [bagId, bag] of context(target).bags) {
    const check = canPackFrom(item, target, bagId);
    // As in menuEntries: only what could work, or what is merely full.
    if (!check.ok && (bag.item.type === 'clothing' || !bag.data.allowed.includes(M.categoryOf(snap)) || M.isInstalledNonAmmo(context(source), snap))) continue;
    entries.push({ icon: bag.data.icon, cls: 'cyan', label: `Put in ${bag.item.name}`, disabled: !check.ok, hint: check.reason, run: () => moveAndTell(source, item, target, { into: bagId }) });
  }
  return entries.length ? [{ heading: `Take to ${target.name}` }, ...entries] : [];
}

/** A container's menu: the character's own bags first, then the bags inside the container. */
function containerEntries(app, source, item, inside) {
  const take = takeEntries(app, source, item);
  return [...take, ...(inside.length ? [{ heading: `Stays in ${source.name}` }, ...inside] : [])];
}

let openMenu = null;
function closeMenu() { openMenu?.abort(); openMenu = null; document.querySelector('.rgb-menu')?.remove(); }
export function showMenu(x, y, title, entries) {
  closeMenu();
  const menu = document.createElement('div');
  menu.className = 'rgb-menu';
  menu.setAttribute('role', 'menu');
  menu.innerHTML = `<div class="rgb-menu-title">${esc(title)}</div>${entries.map((e, i) => (e.heading ? `<div class="rgb-menu-head">${esc(e.heading)}</div>` : `<button type="button" role="menuitem" class="${e.cls ?? ''}" data-i="${i}" ${e.disabled ? 'disabled' : ''} ${e.hint ? `data-tooltip="${esc(e.hint)}"` : ''}><i class="fas fa-${esc(e.icon)}"></i> ${esc(e.label)}</button>`)).join('')}${entries.some((e) => e.heading) ? '' : '<p>Packing only tags the item. It stays on this sheet.</p>'}`;
  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - r.width - 4))}px`;
  menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - r.height - 4))}px`;
  menu.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-i]');
    if (!b || b.disabled) return;
    closeMenu(); entries[Number(b.dataset.i)].run();
  });
  openMenu = new AbortController();
  const { signal } = openMenu;
  setTimeout(() => {
    document.addEventListener('pointerdown', (ev) => { if (!menu.contains(ev.target)) closeMenu(); }, { signal, capture: true });
    document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') closeMenu(); }, { signal });
    document.addEventListener('wheel', () => closeMenu(), { signal, passive: true });
  }, 0);
}

/* ---------------- item sheet ---------------- */

export function onRenderItemSheet(app, element) {
  try {
    const item = app?.item ?? app?.document;
    if (!item || item.documentName !== 'Item' || NON_PHYSICAL.has(item.type)) return;
    const root = element instanceof HTMLElement ? element : element?.[0];
    const list = root?.querySelector('.item-settings-grid ol.items-list');
    if (!list || list.querySelector('.rgb-setting')) return;
    const f = flagsOf(item);
    const editable = !!app.isEditable;
    const bag = M.bagData({ flags: f });
    const dis = editable ? '' : 'disabled';
    const row = (label, control, hint = '') => `<li class="item flexrow rgb-setting"><div class="item flexrow setting-name text-nowrap"${hint ? ` data-tooltip="${esc(hint)}"` : ''}>${label}</div><div class="item flexrow setting-value text-nowrap item-end">${control}</div></li>`;
    const numInput = (key, value, extra = '') => `<input type="number" data-rgb="${key}" value="${esc(value)}" min="0" step="any" ${extra} ${dis}/>`;
    const check = (key, on) => `<input type="checkbox" data-rgb="${key}" ${on ? 'checked' : ''} ${dis}/>`;
    let html = `<li class="rgb-setting rgb-sep"><hr/><span>RAVEN//OS Go-Bag</span></li>`;
    const stockOnly = ownFlags(item).weight === undefined && f.weight !== undefined;
    html += row(`Weight${stockOnly ? ' <span class="rgb-stock">(stock)</span>' : ''}`, numInput('weight', M.num(f.weight?.value, 0)), stockOnly ? 'Stock weight from the built-in table. Type a number to give this item its own.' : 'Weight of one of these, in units.');
    if (item.type === 'cyberware') html += row('Carry capacity bonus', numInput('capacityBonus', M.num(f.capacityBonus?.value, 0)), 'Added to the owner\'s capacity while installed.');
    if (item.type === 'itemUpgrade') {
      html += row('Weightless when attached', check('up.weightless', f.upgradeData?.weightlessWhenAttached));
      html += row('Weight change to the host item', `<input type="text" data-rgb="up.adjust" value="${esc(`${M.num(f.upgradeData?.additionalWeight, 0)}${f.upgradeData?.additionalWeightPercent ? '%' : ''}`)}" ${dis}/>`, 'A number of units, or a percentage such as -20%.');
    }
    if (item.type !== 'itemUpgrade' && item.type !== 'ammo' && item.type !== 'program') {
      html += row('Is a bag (holds items)', check('isBag', f.isContainer === true));
      if (f.isContainer === true) {
        html += row('Holds', `<select data-rgb="bag.type" ${dis}>${Object.entries(M.BAG_TYPES).map(([k, v]) => `<option value="${k}" ${k === bag.bagType ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`);
        html += row('Bag capacity', numInput('bag.capacity', bag.capacity), 'How much weight fits inside, before any reduction.');
        html += row('Contents count as (% of weight)', numInput('bag.reduction', Math.round(bag.weightReduction * 100), 'max="100" step="5"'), '100 = full weight, 50 = half, 0 = weightless while inside.');
        html += row('Largest item that fits', numInput('bag.maxItem', bag.maxItem), 'Heaviest single item that fits (its own weight, without upgrades). 0 = no limit. Pockets use 1.');
        html += row('Weapons must be concealable', check('bag.concealable', bag.concealableOnly), 'Pockets: only weapons RED marks as concealable fit.');
      }
    }
    list.insertAdjacentHTML('beforeend', html);
    if (!editable) return;
    const F = `flags.${MOD}`;
    for (const el of list.querySelectorAll('[data-rgb]')) {
      el.addEventListener('change', (ev) => {
        ev.stopPropagation(); // keep RED's submit-on-change form out of it; these fields are not part of its form data
        const key = el.dataset.rgb; const v = el.type === 'checkbox' ? el.checked : el.value;
        const cd = { containerType: bag.bagType, capacity: bag.capacity, weightReduction: bag.weightReduction, icon: f.containerData?.icon ?? 'fa:box-open', maxItem: bag.maxItem, maxBag: bag.maxBag, concealableOnly: bag.concealableOnly };
        const up = { weightlessWhenAttached: !!f.upgradeData?.weightlessWhenAttached, additionalWeight: M.num(f.upgradeData?.additionalWeight, 0), additionalWeightPercent: !!f.upgradeData?.additionalWeightPercent };
        let update = null;
        if (key === 'weight') update = { [`${F}.weight`]: { value: Math.max(0, M.num(v, 0)) } };
        else if (key === 'capacityBonus') update = { [`${F}.capacityBonus`]: { value: Math.max(0, M.num(v, 0)) } };
        else if (key === 'up.weightless') update = { [`${F}.upgradeData`]: { ...up, weightlessWhenAttached: v } };
        else if (key === 'up.adjust') {
          const m = String(v).trim().replace(',', '.').match(/^([+-]?(?:\d+\.?\d*|\.\d+))\s*(%?)$/);
          if (!m) { ui.notifications.warn('Use a number, or a percentage such as -20%.'); el.value = '0'; return; }
          update = { [`${F}.upgradeData`]: { ...up, additionalWeight: Number(m[1]), additionalWeightPercent: !!m[2] } };
        } else if (key === 'isBag') update = v ? { [`${F}.isContainer`]: true, [`${F}.containerData`]: cd } : { [`${F}.isContainer`]: false };
        else if (key === 'bag.type') update = { [`${F}.containerData`]: { ...cd, containerType: v, weightReduction: v === 'multi' ? 1 : 0 } };
        else if (key === 'bag.capacity') update = { [`${F}.containerData`]: { ...cd, capacity: Math.max(0, M.num(v, 0)) } };
        else if (key === 'bag.maxItem') update = { [`${F}.containerData`]: { ...cd, maxItem: Math.max(0, M.num(v, 0)), maxBag: Math.min(bag.maxBag, Math.max(0, M.num(v, 0))) } };
        else if (key === 'bag.concealable') update = { [`${F}.containerData`]: { ...cd, concealableOnly: !!v } };
        else if (key === 'bag.reduction') update = { [`${F}.containerData`]: { ...cd, weightReduction: Math.min(1, Math.max(0, M.num(v, 100) / 100)) } };
        if (update) item.update(update);
      });
    }
  } catch (e) { console.error(`[${MOD}] item sheet render`, e); }
}
