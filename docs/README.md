# RAVEN//OS — Go-Bag: Weight & Bags

Carry weight and stuffable bags for Cyberpunk RED (Foundry V13, RED-Core 0.93.x). No Item Piles.

Forked from **MMuton's Cyberpunk RED Weight System 2.4** (https://github.com/MMuton/MMutons-Cyberpunk-Red-Weight-System).
The weight rules and the stock weight table (`data/default-weights.json`) are MMuton's; the code was rebuilt for
RED 0.93's ApplicationV2 sheets. His vehicle-cargo support was dropped.

## What it does
- Items get a stock weight automatically (built-in table, by name). Set your own on the item sheet → Settings → RAVEN//OS Go-Bag.
- Gear tab: a LOAD bar (carried / capacity), a weight badge on each row, bag contents listed under the bag (fold with the chevron).
- Any item can be made a bag: capacity, what it holds, how much its contents weigh while inside.
- Pack: drag one of your items onto a bag, or right-click the item. Take out: the arrow on the item's badge,
  right-click, or drag the item anywhere else on the Gear tab.
- A packed item never moves: it stays an ordinary item on the character with a tag pointing at its bag.
- A packed item is never Equipped: packing an Equipped item makes it Carried; equipping a packed item takes it out.

## Moving a full bag (0.2.0)
Drag a packed bag onto another character, mook or Stash sheet: the bag and everything in it move together.
You must own both. What is in the bag stays in the bag: stacks are not merged into the receiver's loose stacks.
A packed gun arrives loaded with its upgrades; a spare ammo stack moves only if it is in the bag too.
If a move is interrupted: `game.modules.get('raven-os-go-bag').api.recoverMove(actor)` on the character it left.

## Not yet
- Loadout Manager link. Mook and Stash sheet display (bags work there, but show no panel).

## API
`game.modules.get('raven-os-go-bag').api`: `weight(actor)`, `itemWeight(item)`, `unitWeight(item)`, `bags(actor)`,
`bagOf(item)`, `canPack(item, bagId)`, `pack(item, bagId)`, `unpack(item)`, `check(actor)`, `repair(actor)`,
`applyDefaultWeights(actor, {overwrite})`, `moveBag(source, bagId, target)`,
`canMoveBag(source, bagId, target)`, `inspectMove(actor)`, `recoverMove(actor)`.

## Data
Flags under `flags.raven-os-go-bag`: `weight {value}`, `isContainer`, `containerData {containerType, capacity,
weightReduction, icon}`, `containedIn` (bag item id), `capacityBonus {value}`, `upgradeData`. Same shapes as MMuton's.
