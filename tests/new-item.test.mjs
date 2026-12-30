/** Something new for free (0.9.0): made once, where it was dropped, only when it fits; nothing is taken from anywhere. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
globalThis.foundry = { utils: { deepClone: (x) => structuredClone(x) } };
globalThis.game = { system: { id: 'cyberpunk-red-core' }, user: { isGM: false }, settings: { get: (m, k) => ({ capacityMode: 'body', bodyMultiplier: 5, equippedMultiplier: '0.33', includeUpgradeWeight: true, clothingPockets: true, stockWeights: true })[k] } };
const { MOD } = await import('../scripts/adapter.js'), { dataFor, makeNew } = await import('../scripts/new-item.js'), { lyingIn, looseOf } = await import('../scripts/bags-view.js'), { buildContext } = await import('../scripts/model.js');
const item = (id, weight, more = {}) => { const { flags = {}, system = {}, ...r } = more, o = { id, _id: id, name: id, type: 'gear', documentName: 'Item', ...r, system: { equipped: 'owned', ...system }, flags: { [MOD]: { weight: { value: weight }, ...flags } } }; o.toObject = () => { const { id: _, documentName, toObject, parent, ...raw } = o; return structuredClone(raw); }; return o; };
const bag = (id, capacity) => item(id, 1, { flags: { isContainer: true, containerData: { containerType: 'multi', capacity, weightReduction: 1 } } });
const place = (o, ...items) => { const a = { name: 'The Lockers', type: 'container', isOwner: true, documentName: 'Actor', flags: { 'cyberpunk-red-core': { 'players-create': true } }, calls: [], ...o }; a.items = Object.assign([...items], { get: (id) => a.items.find((i) => i.id === id) }); a.createEmbeddedDocuments = async (kind, list, opts) => { a.calls.push({ kind, list, opts }); const made = list.map((d, k) => ({ ...d, id: `new${a.items.length + k}` })); a.items.push(...made); return made; }; return a; };
const world = {}; globalThis.fromUuid = async (u) => world[u] ?? null;
const P = 'Compendium.cpr.gear.Item.pistol';
world[P] = item('pistol', 3, { type: 'weapon', system: { equipped: 'equipped' }, flags: { containedIn: 'old' }, folder: 'F', sort: 5, ownership: { default: 0 } });

test('the new one is itself, without where it was before', () => {
  const d = dataFor(world[P].toObject(), P, 'pack'); assert.deepEqual([d._id, d.folder, d.sort, d.ownership], [undefined, undefined, undefined, undefined]); assert.equal(d._stats.compendiumSource, P); assert.equal(d.flags[MOD].containedIn, 'pack'); assert.equal(d.system.equipped, 'carried');
  assert.equal(dataFor(world[P].toObject(), 'Item.abc').flags[MOD].containedIn, undefined); assert.equal(dataFor(world[P].toObject(), 'Item.abc')._stats, undefined);
});
test('on a bag: one new thing in that bag, and RED may not stack or mount it', async () => {
  const a = place({}, bag('pack', 10)), r = await makeNew(P, a, { into: 'pack' }); assert.equal(r.ok, true); assert.equal(a.calls.length, 1); assert.equal(a.calls[0].list.length, 1); assert.deepEqual(a.calls[0].opts, { CPRsplitStack: true, cprSkipMookAutoInstall: true }); assert.equal(a.items.at(-1).flags[MOD].containedIn, 'pack');
  assert.equal(world[P].flags[MOD].containedIn, 'old', 'the one it was made from is left alone');
});
test('on a Stash: one new thing, in no bag', async () => { const a = place({}), r = await makeNew(P, a); assert.equal(r.ok, true); assert.equal(a.items.length, 1); assert.equal(a.items[0].flags[MOD].containedIn, undefined); });
test('it does not fit, is no thing, or he may not: said why, and nothing is made', async () => {
  world.skill = item('Brawling', 0, { type: 'skill' }); world.his = item('coat', 1, { parent: { documentName: 'Actor' } });
  const full = place({}, bag('pouch', 2)), shop = place({ flags: {} }), theirs = place({ isOwner: false });
  for (const [u, a, into, why] of [[P, full, 'pouch', /full|too big/], [P, full, 'gone', /no longer/], ['skill', full, null, /isn't something/], ['nothing', full, null, /can't be found/], ['his', full, null, /can't be found/], [P, shop, null, /Players can't put new things/], [P, theirs, null, /can't change/]]) { const r = await makeNew(u, a, { into }); assert.equal(r.ok, false); assert.match(r.reason, why); assert.equal(a.calls.length, 0); }
  game.user.isGM = true; assert.equal((await makeNew(P, shop)).ok, true, 'a GM may'); game.user.isGM = false;
});
test('RED makes nothing: said so', async () => { const a = place({}); a.createEmbeddedDocuments = async () => []; const r = await makeNew(P, a); assert.equal(r.ok, false); assert.match(r.reason, /Nothing was changed/); });
test('a Stash shows everything that lies there; a character only what could go in a bag', () => {
  const s = (id, type, more = {}) => ({ id, name: id, type, installedList: [], flags: {}, ...more }), c = buildContext({ body: 10, installed: [], items: [s('arm', 'cyberware'), s('sword', 'program'), s('gun', 'weapon', { installedList: ['scope'] }), s('scope', 'itemUpgrade'), s('spare', 'itemUpgrade'), s('luck', 'skill')] }, {});
  assert.deepEqual(lyingIn(c).map((x) => x.id), ['arm', 'sword', 'gun', 'spare']); assert.deepEqual(looseOf(c).map((x) => x.id), ['gun']);
});
test('the page: what somebody has is moved, anything else is new, one at a time', () => {
  const page = readFileSync(new URL('../scripts/bags-page.js', import.meta.url), 'utf8'), t = readFileSync(new URL('../templates/bags.hbs', import.meta.url), 'utf8');
  assert.match(page, /item\?\.parent\?\.documentName === 'Actor' \? this\.#into\(item, h, b\) : this\.#fresh\(uuid, h, b\)/); assert.match(page, /this\.#making = this\.#making\.catch/); assert.equal((t.match(/\{\{#/g) ?? []).length, (t.match(/\{\{\//g) ?? []).length);
});
