/**
 * RAVEN//OS Go-Bag — sheet layer for RED 0.93 (ApplicationV2 sheets, plain DOM, no jQuery).
 * Adds to the character sheet's Gear tab: a load bar, a Bags panel, a weight / bag badge on every row,
 * drag-onto-a-bag packing and a right-click menu. Adds weight and bag settings to the item sheet.
 */
import * as M from './model.js';
import { MOD, context, flagsOf, pack, unpack, dragData, esc } from './adapter.js';
import { moveBag } from './transfer.js';

const NON_PHYSICAL = new Set(['criticalInjury', 'netarch', 'role', 'skill']);
const warn = (r) => { if (r && !r.ok && r.reason) ui.notifications.warn(r.reason); return r; };
const barClass = (pct) => (pct > 100 ? 'over' : pct >= 70 ? 'high' : pct >= 40 ? 'mid' : 'low');

/* ---------------- character sheet ---------------- */

export function onRenderActorSheet(app, element) {
  try {
    const actor = app?.actor ?? app?.document;
    const root = element instanceof HTMLElement ? element : element?.[0];
    if (!actor || actor.documentName !== 'Actor' || !root) return;
    bindBagDrop(app, root);
    if (actor.type !== 'character') return;
    const gear = root.querySelector('.gear-tab-data');
    if (!gear) return;
    const ctx = context(actor);
    gear.querySelector('.rgb-panel')?.remove();
    gear.prepend(buildPanel(actor, ctx, app.isEditable));
    decorateRows(gear, ctx);
    bindOnce(app, root);
  } catch (e) { console.error(`[${MOD}] sheet render`, e); }
}

function buildPanel(actor, ctx, editable) {
  const w = M.actorWeight(ctx);
  const panel = document.createElement('div');
  panel.className = 'rgb-panel';
  const bags = M.bagSummaries(ctx);
  panel.innerHTML = `
    <div class="rgb-load ${barClass(w.percentage)}" data-tooltip="Carried weight / capacity">
      <span class="rgb-load-label">LOAD</span>
      <div class="rgb-bar"><div class="rgb-fill" style="width:${Math.min(100, w.percentage)}%"></div></div>
      <span class="rgb-load-num">${M.fmt(w.current)} / ${M.fmt(w.max)}${w.status === 'overweight' ? ' · OVER' : ''}</span>
    </div>
    ${bags.map((b) => {
      const pct = b.data.capacity > 0 ? Math.round((b.load / b.data.capacity) * 100) : 0;
      const rule = b.data.weightReduction === 1 ? '' : b.data.weightReduction === 0 ? ' · contents weightless' : ` · contents ${Math.round(b.data.weightReduction * 100)}% weight`;
      return `<div class="rgb-bag" data-rgb-bag="${esc(b.id)}">
        <div class="rgb-bag-head">
          <i class="fas fa-${esc(b.data.icon)}"></i>
          <a class="rgb-open" data-item-id="${esc(b.id)}">${esc(b.name)}</a>
          <span class="rgb-bag-meta">${esc(M.BAG_TYPES[b.data.bagType])}${rule}</span>
          <div class="rgb-bar small ${barClass(pct)}"><div class="rgb-fill" style="width:${Math.min(100, pct)}%"></div></div>
          <span class="rgb-load-num">${M.fmt(b.load)} / ${M.fmt(b.data.capacity)}</span>
        </div>
        <ol class="rgb-contents">${b.contents.length ? b.contents.map((c) => `<li>
            <a class="rgb-open" data-item-id="${esc(c.id)}">${esc(c.name)}${c.qty !== 1 ? ` ×${c.qty}` : ''}</a>
            <span class="rgb-w">${M.fmt(c.weight)}</span>
            ${editable ? `<a class="rgb-out" data-item-id="${esc(c.id)}" data-tooltip="Take out"><i class="fas fa-arrow-up-from-bracket"></i></a>` : ''}
          </li>`).join('') : `<li class="rgb-empty">Empty${editable ? ': drag an item here, or right-click an item' : ''}</li>`}</ol>
      </div>`;
    }).join('')}`;
  panel.addEventListener('click', (ev) => {
    const out = ev.target.closest('.rgb-out');
    if (out) { ev.preventDefault(); unpack(actor.items.get(out.dataset.itemId)); return; }
    const open = ev.target.closest('.rgb-open');
    if (open) { ev.preventDefault(); actor.items.get(open.dataset.itemId)?.sheet?.render(true); }
  });
  return panel;
}

function decorateRows(gear, ctx) {
  for (const row of gear.querySelectorAll('li.item[data-item-id]')) {
    const item = ctx.byId.get(row.dataset.itemId);
    if (!item || row.querySelector(':scope > .item-name .rgb-badge')) continue;
    const w = M.computeItem(ctx, item);
    const bagId = ctx.packedIn.get(item.id);
    const bag = ctx.bags.get(item.id);
    if (w.hidden && !bagId && !bag) continue;
    const badge = document.createElement('span');
    badge.className = 'rgb-badge';
    const tip = [`Weight ${M.fmt(w.total)}${w.qty !== 1 ? ` (${M.fmt(w.base)} each)` : ''}`, ...w.reasons].join(' · ');
    badge.dataset.tooltip = tip;
    badge.innerHTML = `${bag ? `<i class="fas fa-${esc(bag.data.icon)}"></i> ${M.fmt(M.bagLoad(ctx, item.id))}/${M.fmt(bag.data.capacity)} · ` : ''}${bagId ? `<i class="fas fa-box-archive"></i> ${esc(ctx.bags.get(bagId).item.name)} · ` : ''}${M.fmt(w.total)}`;
    if (bagId) row.classList.add('rgb-packed');
    if (bag) row.dataset.rgbBag = item.id;
    row.querySelector(':scope > .item-name')?.append(badge);
  }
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
    if (item.flags?.[MOD]?.isContainer !== true) return;
    const packed = context(source).bags.get(item.id)?.contents.length ?? 0;
    if (!packed) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    ui.notifications.info(`Moving ${item.name} and ${packed} packed item(s) to ${target.name}…`);
    moveBag(source, item.id, target).then((r) => {
      ui.notifications.info(`${r.bag} moved to ${target.name} with ${r.moved.length} item(s) inside.${r.stays.length ? ` Spare ammo not in the bag stayed with ${source.name}: ${r.stays.join(', ')}.` : ''}`);
    }).catch((e) => { console.error(`[${MOD}] bag move`, e); ui.notifications.error(e.message, { permanent: true }); });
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
    const gear = ev.target.closest?.('.gear-tab-data');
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
    const bagEl = ev.target.closest?.('.gear-tab-data [data-rgb-bag]');
    root.querySelectorAll('.rgb-drop').forEach((el) => { if (el !== bagEl) el.classList.remove('rgb-drop'); });
    if (bagEl) { bagEl.classList.add('rgb-drop'); ev.preventDefault(); }
  }, true);
  for (const evName of ['dragend', 'drop', 'dragleave']) {
    root.addEventListener(evName, (ev) => { if (evName !== 'dragleave' || !root.contains(ev.relatedTarget)) root.querySelectorAll('.rgb-drop').forEach((el) => el.classList.remove('rgb-drop')); });
  }
  root.addEventListener('contextmenu', (ev) => {
    if (!app.isEditable) return;
    const row = ev.target.closest?.('.gear-tab-data li.item[data-item-id]');
    if (!row) return;
    const actor = actorOf();
    const item = actor.items.get(row.dataset.itemId);
    if (!item) return;
    const entries = menuEntries(actor, item);
    if (!entries.length) return;
    ev.preventDefault(); ev.stopPropagation();
    showMenu(ev.clientX, ev.clientY, item.name, entries);
  });
}

function menuEntries(actor, item) {
  const ctx = context(actor);
  const snap = ctx.byId.get(item.id);
  if (!snap || ctx.bags.has(item.id)) return [];
  const current = ctx.packedIn.get(item.id);
  const entries = [];
  if (current) entries.push({ icon: 'arrow-up-from-bracket', label: `Take out of ${ctx.bags.get(current).item.name}`, run: () => unpack(item) });
  for (const [bagId, bag] of ctx.bags) {
    if (bagId === current) continue;
    const check = M.canPack(ctx, snap, bagId);
    entries.push({ icon: bag.data.icon, label: `${current ? 'Move to' : 'Put in'} ${bag.item.name}`, disabled: !check.ok, hint: check.reason, run: () => pack(item, bagId).then(warn) });
  }
  return entries;
}

let openMenu = null;
function closeMenu() { openMenu?.abort(); openMenu = null; document.querySelector('.rgb-menu')?.remove(); }
function showMenu(x, y, title, entries) {
  closeMenu();
  const menu = document.createElement('div');
  menu.className = 'rgb-menu';
  menu.setAttribute('role', 'menu');
  menu.innerHTML = `<div class="rgb-menu-title">${esc(title)}</div>${entries.map((e, i) => `<button type="button" role="menuitem" data-i="${i}" ${e.disabled ? 'disabled' : ''} ${e.hint ? `data-tooltip="${esc(e.hint)}"` : ''}><i class="fas fa-${esc(e.icon)}"></i> ${esc(e.label)}</button>`).join('')}`;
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
    html += row('Weight', numInput('weight', M.num(f.weight?.value, 0)), 'Weight of one of these, in units.');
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
      }
    }
    list.insertAdjacentHTML('beforeend', html);
    if (!editable) return;
    const F = `flags.${MOD}`;
    for (const el of list.querySelectorAll('[data-rgb]')) {
      el.addEventListener('change', (ev) => {
        ev.stopPropagation(); // keep RED's submit-on-change form out of it; these fields are not part of its form data
        const key = el.dataset.rgb; const v = el.type === 'checkbox' ? el.checked : el.value;
        const cd = { containerType: bag.bagType, capacity: bag.capacity, weightReduction: bag.weightReduction, icon: f.containerData?.icon ?? 'fa:box-open' };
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
        else if (key === 'bag.reduction') update = { [`${F}.containerData`]: { ...cd, weightReduction: Math.min(1, Math.max(0, M.num(v, 100) / 100)) } };
        if (update) item.update(update);
      });
    }
  } catch (e) { console.error(`[${MOD}] item sheet render`, e); }
}
