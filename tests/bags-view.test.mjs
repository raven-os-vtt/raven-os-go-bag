/** The Bags page (0.8.0): shows what the model says and offers only what it allows. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as M from '../scripts/model.js';
import { bagOne, countOf, fill, looseOf, rowsOf } from '../scripts/bags-view.js';

const S = { capacityMode: 'body', bodyMultiplier: 3, customCapacity: 30, equippedMultiplier: 1, includeUpgradeWeight: true, excludeOwned: false };
const it = (id, weight, more = {}) => ({ id, name: more.name ?? id, type: more.type ?? 'gear', equipped: more.equipped ?? 'carried', amount: more.amount ?? 1, concealable: true, installedList: [], flags: { weight: { value: weight }, ...(more.flags ?? {}) } });
const bag = (id, capacity, more = {}) => it(id, 1, { ...more, flags: { isContainer: true, containerData: { containerType: 'multi', capacity, weightReduction: 1, icon: 'fa:box-open', maxItem: more.maxItem ?? 0 }, ...(more.flags ?? {}) } });
const ctx = (...items) => M.buildContext({ body: 10, installed: [], items }, S), H = { id: 'A' };

test('a bag shows how full it is, what is in it and how much is free', () => {
  const c = ctx(bag('pack', 10), it('rifle', 4, { flags: { containedIn: 'pack' } }), it('rope', 1)), one = bagOne(c, H, 'pack');
  assert.deepEqual([one.text, one.pct, one.free, one.contents.map((x) => x.id), one.n], ['4 of 10', 40, '6', ['rifle'], 1]);
  assert.deepEqual(looseOf(c).map((x) => x.id), ['pack', 'rope']);
});
test('only what the model lets in is offered, and the rest is counted', () => {
  const c = ctx(bag('pocket', 2, { maxItem: 1 }), it('knife', 1), it('rifle', 4), it('skill', 0, { type: 'skill' })), one = bagOne(c, H, 'pocket', { add: true });
  assert.deepEqual([one.fits.map((x) => x.id), one.wont], [['knife'], 1]); for (const x of one.fits) assert.ok(M.canPack(c, c.byId.get(x.id), 'pocket').ok);
  assert.equal(bagOne(c, H, 'gone'), null);
});
test('rows: pockets come last, a bag in a bag says where, and nearly full is amber', () => {
  const c = ctx(bag('coat', 2, { type: 'clothing' }), bag('pack', 10), bag('pouch', 2, { flags: { containedIn: 'pack', isContainer: true, weight: { value: 1 }, containerData: { containerType: 'multi', capacity: 2, weightReduction: 1 } } }));
  const r = rowsOf(c, H); assert.deepEqual(r.map((x) => x.id), ['pack', 'pouch', 'coat']); assert.equal(r[1].inside, 'pack');
  assert.deepEqual([fill(9.5, 10).tone, fill(3, 10).tone, fill(11, 10).tone], ['amber', 'cyan', 'red']);
});
test('the second stylesheet reaches only what wears our look', () => {
  const css = readFileSync(new URL('../styles/go-bag-deck.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of css.matchAll(/(?:^|[}{])\s*([^{}@]+)\{/g)) if (m[1].trim()) assert.ok(m[1].trim().startsWith('html.ros-deck'), m[1]);
});
test('a stack is counted as a stack, and capacity never looks like a count', () => {
  const c = ctx(bag('glovebox', 2), bag('trunk', 40), it('smokes', 0, { amount: 9, flags: { containedIn: 'glovebox', weight: { value: 0 } } })), row = rowsOf(c, H).find((r) => r.id === 'glovebox');
  assert.deepEqual([row.count, row.used], ['1 stack · 9 items', '0/2']); assert.deepEqual([countOf([]), countOf([{ amount: 1 }]), countOf([{}, {}])], ['Empty', '1 thing', '2 things']);
});
test('Move is offered only when another bag would take it', () => {
  const smokes = it('smokes', 1, { flags: { containedIn: 'a', weight: { value: 1 } } }); assert.equal(bagOne(ctx(bag('a', 5), bag('b', 5), smokes), H, 'a').contents[0].move, true);
  assert.equal(bagOne(ctx(bag('a', 5), smokes), H, 'a').contents[0].move, false); assert.equal(bagOne(ctx(bag('a', 5), bag('b', 5, { maxItem: .5 }), smokes), H, 'a').contents[0].move, false);
});
