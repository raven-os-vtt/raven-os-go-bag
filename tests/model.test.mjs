import assert from 'node:assert/strict';
import * as M from '../scripts/model.js';

const S = { capacityMode: 'body', bodyMultiplier: 3, customCapacity: 30, equippedMultiplier: 0.33, includeUpgradeWeight: true, excludeOwned: false };
const it = (id, type, w, extra = {}) => ({ id, name: id, type, equipped: 'carried', amount: 1, installedList: [], ...extra, flags: { weight: { value: w }, ...(extra.flags || {}) } });
const bag = (id, cd = {}) => it(id, 'gear', 1, { flags: { isContainer: true, containerData: { containerType: 'multi', capacity: 10, weightReduction: 0.5, ...cd } } });
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };

t('plain total and capacity', () => {
  const ctx = M.buildContext({ body: 6, installed: [], items: [it('a', 'gear', 2), it('b', 'weapon', 3)] }, S);
  assert.deepEqual(M.actorWeight(ctx), { current: 5, max: 18, percentage: 28, status: 'normal' });
});
t('equipped weapon 1/3, worn clothing 0, stack x amount', () => {
  const ctx = M.buildContext({ body: 5, installed: [], items: [it('w', 'weapon', 3, { equipped: 'equipped' }), it('c', 'clothing', 2, { equipped: 'equipped' }), it('am', 'ammo', 0.1, { amount: 50 })] }, S);
  assert.equal(M.actorWeight(ctx).current, M.round1(0.99 + 5));
});
t('bag halves contents; bag load is pre-reduction', () => {
  const ctx = M.buildContext({ body: 5, installed: [], items: [bag('B'), it('m', 'gear', 4, { flags: { containedIn: 'B' } })] }, S);
  assert.equal(M.bagLoad(ctx, 'B'), 4);
  assert.equal(M.actorWeight(ctx).current, 3); // bag 1 + 4*0.5
  assert.equal(M.bagSummaries(ctx)[0].contents[0].id, 'm');
});
t('capacity check, type check, installed refused', () => {
  const items = [bag('B', { capacity: 5 }), bag('B2'), it('big', 'gear', 6), it('ok', 'gear', 5), it('drugbag', 'gear', 1, { flags: { isContainer: true, containerData: { containerType: 'drug', capacity: 5 } } }), it('d', 'drug', 1),
    it('gun', 'weapon', 2, { installedList: ['scope'] }), it('scope', 'itemUpgrade', 1)];
  const ctx = M.buildContext({ body: 5, installed: [], items }, S);
  const by = (id) => items.find((i) => i.id === id);
  assert.equal(M.canPack(ctx, by('big'), 'B').ok, false);
  assert.equal(M.canPack(ctx, by('ok'), 'B').ok, true);
  assert.equal(M.canPack(ctx, by('B2'), 'B').ok, true); // bags may nest since 0.4.0
  assert.equal(M.canPack(ctx, by('ok'), 'drugbag').ok, false);
  assert.equal(M.canPack(ctx, by('d'), 'drugbag').ok, true);
  assert.equal(M.canPack(ctx, by('scope'), 'B').ok, false);
  assert.equal(M.canPack(ctx, by('B'), 'B').ok, false);
  assert.equal(M.canPack(ctx, by('ok'), 'nope').ok, false);
});
t('equipped weapon is weighed as carried for packing', () => {
  const items = [bag('B', { capacity: 2 }), it('gun', 'weapon', 3, { equipped: 'equipped' })];
  const ctx = M.buildContext({ body: 5, installed: [], items }, S);
  assert.equal(M.canPack(ctx, items[1], 'B').ok, false); // 3 > 2 even though equipped counts 0.99
});
t('specialised bag makes contents weightless by default', () => {
  const ctx = M.buildContext({ body: 5, installed: [], items: [it('mb', 'gear', 1, { flags: { isContainer: true, containerData: { containerType: 'drug', capacity: 5 } } }), it('d', 'drug', 1, { amount: 3, flags: { containedIn: 'mb' } })] }, S);
  assert.equal(M.actorWeight(ctx).current, 1);
});
t('dangling tag does not count and is reported', () => {
  const ctx = M.buildContext({ body: 5, installed: [], items: [it('x', 'gear', 2, { flags: { containedIn: 'gone' } })] }, S);
  assert.equal(M.actorWeight(ctx).current, 2);
  assert.deepEqual(M.danglingTags(ctx), ['x']);
});
t('upgrades: counted on the host, weightless-when-attached, percent adjust; installed cyberware 0 + capacity bonus', () => {
  const items = [it('gun', 'weapon', 4, { installedList: ['s', 'p'] }), it('s', 'itemUpgrade', 1), it('p', 'itemUpgrade', 2, { flags: { upgradeData: { weightlessWhenAttached: true, additionalWeight: -25, additionalWeightPercent: true } } }),
    it('cw', 'cyberware', 6, { flags: { capacityBonus: { value: 5 } } })];
  const ctx = M.buildContext({ body: 5, installed: ['cw'], items }, S);
  assert.deepEqual(M.actorWeight(ctx), { current: 4, max: 20, percentage: 20, status: 'normal' }); // 4 + 1 - 1
});
t('excludeOwned, custom capacity, overweight', () => {
  const ctx = M.buildContext({ body: 5, installed: [], items: [it('a', 'gear', 9, { equipped: 'owned' }), it('b', 'gear', 12)] }, { ...S, excludeOwned: true, capacityMode: 'custom', customCapacity: 10 });
  assert.deepEqual(M.actorWeight(ctx), { current: 12, max: 10, percentage: 120, status: 'overweight' });
});
t('default-weight entries become flags', () => {
  assert.deepEqual(M.flagsFromDefault(0.5), { weight: { value: 0.5 } });
  const c = M.flagsFromDefault({ weight: 1, container: { type: 'ammo', capacity: 5, icon: 'fa:circle-stop' } });
  assert.equal(c.isContainer, true); assert.equal(c.containerData.weightReduction, 0); assert.equal(c.containerData.capacity, 5);
  assert.deepEqual(M.flagsFromDefault({ weight: 0.5, upgrade: { weightlessWhenAttached: true, additionalWeight: '-20%' } }).upgradeData, { weightlessWhenAttached: true, additionalWeight: -20, additionalWeightPercent: true });
  assert.deepEqual(M.flagsFromDefault({ weight: 6, capacityBonus: 5 }).capacityBonus, { value: 5 });
  assert.equal(M.flagsFromDefault('x'), null);
});
t('nested bags: reductions stack, inner load counts in the outer bag, loops ignored', () => {
  const pocket = it('J', 'clothing', 0.2, { flags: { containedIn: 'B', isContainer: true, containerData: { containerType: 'multi', capacity: 3, weightReduction: 0.95, maxItem: 1, concealableOnly: true } } });
  const items = [bag('B', { capacity: 4, weightReduction: 0.7 }), pocket, it('k', 'gear', 1, { flags: { containedIn: 'J' } })];
  const ctx = M.buildContext({ body: 5, installed: [], items }, S);
  assert.equal(M.bagLoad(ctx, 'J'), 1);
  assert.equal(M.round1(M.bagLoad(ctx, 'B') * 10) / 10, 1.2); // jacket 0.2 + its pocket contents 1
  assert.equal(M.actorWeight(ctx).current, M.round1(1 + 0.2 * 0.7 + 1 * 0.95 * 0.7));
  assert.deepEqual(M.ancestors(ctx, 'k'), ['J', 'B']);
  // a loop: X in Y, Y in X -> both loose, nothing lost
  const loop = [bag('X', { capacity: 9 }), bag('Y', { capacity: 9 })];
  loop[0].flags.containedIn = 'Y'; loop[1].flags.containedIn = 'X';
  const c2 = M.buildContext({ body: 5, installed: [], items: loop }, S);
  assert.equal(c2.packedIn.size, 0);
  assert.equal(M.actorWeight(c2).current, 2);
});
t('nested bags: no bag inside what it holds; outer bag must have room too', () => {
  const items = [bag('O', { capacity: 3, weightReduction: 1 }), bag('I', { capacity: 10, weightReduction: 1, }), it('a', 'gear', 1.5), it('b', 'gear', 1)];
  items[1].flags.containedIn = 'O';
  const ctx = M.buildContext({ body: 5, installed: [], items }, S);
  assert.equal(M.canPack(ctx, items[0], 'I').ok, false); // O holds I
  assert.equal(M.canPack(ctx, items[3], 'I').ok, true); // O: 1 (bag I) + 1 = 2 <= 3
  assert.equal(M.canPack(ctx, items[2], 'I').ok, true); // 1 + 1.5 = 2.5 fits
  items[3].flags.containedIn = 'I';
  const c2 = M.buildContext({ body: 5, installed: [], items }, S);
  assert.match(M.canPack(c2, items[2], 'I').reason, /^O is full/); // 1 + 1 + 1.5 > 3
  // moving b from I up into O doesn't count it twice
  assert.equal(M.canPack(c2, items[3], 'O').ok, true);
});
t('pockets: size limit ignores upgrades, concealable weapons only, small bags fit', () => {
  const J = it('J', 'clothing', 0.2, { equipped: 'equipped', flags: { isContainer: true, containerData: { containerType: 'multi', capacity: 3, weightReduction: 0.95, maxItem: 1, maxBag: 0.5, concealableOnly: true } } });
  const items = [J, it('hp', 'weapon', 1, { concealable: true, installedList: ['sg'] }), it('sg', 'itemUpgrade', 0.2), it('ar', 'weapon', 3, { concealable: false }),
    it('smg', 'weapon', 1, { concealable: false }), it('cv', 'gear', 0.5, { flags: { isContainer: true, containerData: { containerType: 'cyberware', capacity: 2 } } }), bag('big')];
  const ctx = M.buildContext({ body: 5, installed: [], items }, S);
  assert.equal(M.canPack(ctx, items[1], 'J').ok, true); // 1.2 with the upgrade, but its own weight is 1
  assert.match(M.canPack(ctx, items[3], 'J').reason, /too big/);
  assert.match(M.canPack(ctx, items[4], 'J').reason, /concealable/);
  assert.equal(M.canPack(ctx, items[5], 'J').ok, true);
  assert.match(M.canPack(ctx, items[6], 'J').reason, /too big a bag/); // a 1-weight bag (Carryall)
  items[1].flags.containedIn = 'J';
  const c2 = M.buildContext({ body: 5, installed: [], items }, S);
  assert.equal(M.round1(M.bagLoad(c2, 'J')), 1.2);
  assert.equal(M.actorWeight(c2).current, M.round1(0 + 1.2 * 0.95 + 3 + 1 + 0.5 + 1)); // worn jacket 0, pocket 95%
});
t('vehicle: compartment refused as content; first compartment with room chosen', () => {
  const comp = (id, cap, extra = {}) => it(id, 'gear', 0, { flags: { compartment: true, isContainer: true, containerData: { containerType: 'multi', capacity: cap, weightReduction: 1, ...extra } } });
  const items = [comp('trunk', 5), comp('glove', 2, { concealableOnly: true }), it('crate', 'gear', 4, { flags: { containedIn: 'trunk' } }),
    it('rope', 'gear', 0.5), it('rifle', 'weapon', 3, { concealable: false }), it('pistol', 'weapon', 1, { concealable: true }), it('anvil', 'gear', 9)];
  const ctx = M.buildContext({ body: 0, installed: [], items }, S);
  const by = (id) => items.find((i) => i.id === id);
  assert.equal(M.canPack(ctx, by('glove'), 'trunk').ok, false); // a compartment never goes inside anything
  assert.equal(M.chooseBag(ctx, by('rope'), ['trunk', 'glove']).id, 'trunk'); // 4 + 0.5 <= 5
  assert.equal(M.chooseBag(ctx, by('pistol'), ['trunk', 'glove']).id, 'trunk'); // 4 + 1 = 5 fits
  assert.equal(M.chooseBag(ctx, by('rifle'), ['trunk', 'glove']).id, null); // trunk full, glovebox needs concealable
  assert.equal(M.chooseBag(ctx, by('rifle'), ['trunk', 'glove']).reasons.length, 2);
  assert.equal(M.chooseBag(ctx, by('anvil'), ['trunk', 'glove']).id, null);
  assert.equal(M.chooseBag(ctx, by('pistol'), ['glove', 'trunk']).id, 'glove'); // preferred compartment first
});
t('fitsFrom: an item from a Stash into a bag on the character', () => {
  const bag = (id, cap, extra = {}, flags = {}) => it(id, 'gear', 1, { flags: { isContainer: true, containerData: { containerType: 'multi', capacity: cap, weightReduction: 1, ...extra }, ...flags } });
  const stash = { body: 0, installed: [], items: [it('rope', 'gear', 2), bag('sack', 10), it('brick', 'gear', 4, { flags: { containedIn: 'sack' } }), it('gun', 'weapon', 1, { concealable: true, installedList: ['scope'] }), it('scope', 'itemUpgrade', 1)] };
  const me = { body: 5, installed: [], items: [bag('rope', 5), it('kit', 'gear', 2, { flags: { containedIn: 'rope' } })] }; // same id as the rope in the Stash
  const fit = (id) => M.fitsFrom(stash, id, me, 'rope', S);
  assert.equal(fit('rope').ok, true); // 2 + 2 <= 5
  assert.equal(fit('sack').ok, false); // 2 + 1 + 4 > 5: contents count
  assert.match(fit('sack').reason, /full/);
  assert.equal(fit('scope').ok, false); // installed in the gun
  assert.equal(fit('gone').ok, false);
  assert.equal(M.fitsFrom(stash, 'rope', me, 'kit', S).ok, false); // not a bag
  assert.equal(me.items.length, 2); // nothing changed
});
console.log(`${n} tests passed`);
