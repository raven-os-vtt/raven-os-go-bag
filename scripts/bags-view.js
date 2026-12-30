/**
 * bags-view.js — what the Bags page shows (0.8.0), worked out from the model's own context. No game calls and no rules of its own: what fits
 * where is M.canPack, what something weighs is the model's.
 */
import * as M from './model.js';

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** What is in there, counted: "3 things", and with a stack among them "1 stack · 9 items". */
export function countOf(items) { const n = items.length, all = items.reduce((a, i) => a + Math.max(1, Number(M.quantity(i)) || 1), 0); return !n ? 'Empty' : all === n ? plural(n, 'thing') : `${plural(n, 'stack')} · ${plural(all, 'item')}`; }
/** How full, for a bar: { pct, tone, text }. */
export function fill(load, capacity) {
  const pct = capacity > 0 ? Math.min(100, Math.round((load / capacity) * 100)) : load > 0 ? 100 : 0;
  return { pct, tone: load > capacity + 1e-9 ? 'red' : pct >= 90 ? 'amber' : 'cyan', text: `${M.fmt(M.round1(load))} of ${M.fmt(capacity)}`, used: `${M.fmt(M.round1(load))}/${M.fmt(capacity)}` };
}
/** Things on this Actor that are in no bag and could be: not installed, physical, no compartment. */
export const looseOf = (ctx) => ctx.snap.items.filter((i) => !ctx.packedIn.has(i.id) && !M.isInstalledNonAmmo(ctx, i) && !M.isInstalled(ctx, i) && i.flags?.compartment !== true && !SKIP.has(i.type));
const SKIP = new Set(['skill', 'role', 'cyberware', 'criticalInjury', 'program', 'netarch', 'itemUpgrade', 'vehicle', 'cprActiveEffect']);

/** One holder (a character, a vehicle, a Stash) as rows: its bags, biggest first, pockets last. */
export function rowsOf(ctx, holder) {
  return [...ctx.bags.values()].map(({ item, data, contents }) => {
    const load = M.bagLoad(ctx, item.id), part = item.flags?.compartment === true, pockets = item.type === 'clothing', f = fill(load, data.capacity), inside = ctx.packedIn.get(item.id);
    return { key: `${holder.id}/${item.id}`, id: item.id, holder: holder.id, name: item.name, img: item.img ?? '', icon: String(data.icon ?? 'box-open').replace(/^fa:/, ''), pockets, part, n: contents.length, count: countOf(contents), ...f, inside: inside ? ctx.byId.get(inside)?.name ?? null : null };
  }).sort((a, b) => (a.pockets - b.pockets) || (b.part - a.part) || a.name.localeCompare(b.name));
}
/** The bag in view. `add`: whether the things that would fit are shown. */
export function bagOne(ctx, holder, bagId, { add = false } = {}) {
  const bag = ctx.bags.get(bagId); if (!bag) return null;
  const { data } = bag, row = rowsOf(ctx, holder).find((r) => r.id === bagId), facts = [];
  facts.push(data.bagType === 'multi' ? 'Holds anything' : `Only ${M.BAG_TYPES[data.bagType].toLowerCase()}`);
  if (data.weightReduction < 1) facts.push(data.weightReduction === 0 ? 'What is in it weighs nothing' : `What is in it counts for ${Math.round(data.weightReduction * 100)}% of its weight`);
  if (data.maxItem > 0) facts.push(`Nothing heavier than ${M.fmt(data.maxItem)}`);
  if (data.concealableOnly) facts.push('Weapons have to be concealable');
  const line = (i) => ({ id: i.id, name: i.name, img: i.img ?? '', qty: M.quantity(i), weight: M.fmt(M.round1(M.grossWeight(ctx, i))), bag: ctx.bags.has(i.id) });
  /** Another bag here that would take it: only then is there a Move beside Take out. */
  const elsewhere = (i) => [...ctx.bags.keys()].some((id) => id !== bagId && id !== i.id && M.canPack(ctx, i, id).ok);
  const contents = [...bag.contents].sort((a, b) => a.name.localeCompare(b.name)).map((i) => ({ ...line(i), move: elsewhere(i) }));
  const tried = add ? looseOf(ctx).filter((i) => i.id !== bagId).map((i) => ({ ...line(i), can: M.canPack(ctx, i, bagId), worn: i.equipped === 'equipped' })) : [];
  const fits = tried.filter((x) => x.can.ok).sort((a, b) => (a.worn - b.worn) || a.name.localeCompare(b.name)), free = Math.max(0, data.capacity - M.bagLoad(ctx, bagId));
  return { ...row, facts, contents, add, fits, noFit: add && !fits.length, wont: tried.length - fits.length, free: M.fmt(M.round1(free)) };
}
/** Everything that lies in a Stash by itself: chrome and programs too, which nobody carries in a bag. */
export const lyingIn = (ctx) => ctx.snap.items.filter((i) => M.isPhysical(i.type) && !ctx.packedIn.has(i.id) && !M.isInstalled(ctx, i) && i.flags?.compartment !== true);
/** What is in no bag. */
export const looseRows = (ctx, { stash = false } = {}) => (stash ? lyingIn(ctx) : looseOf(ctx)).sort((a, b) => a.name.localeCompare(b.name)).map((i) => ({ id: i.id, name: i.name, img: i.img ?? '', qty: M.quantity(i), weight: M.fmt(M.round1(M.grossWeight(ctx, i))), worn: i.equipped === 'equipped' }));
