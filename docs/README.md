# RAVEN//OS — Go-Bag

Carry weight and stuffable bags for Cyberpunk RED (Foundry V13, RED-Core 0.93.x). No Item Piles.

Forked from **MMuton's Cyberpunk RED Weight System 2.4** (https://github.com/MMuton/MMutons-Cyberpunk-Red-Weight-System).
The weight rules and the stock weight table (`data/default-weights.json`) are MMuton's; the code was rebuilt for
RED 0.93's ApplicationV2 sheets. His vehicle-cargo support was dropped.

## What it does (0.1.0)
- Every item can have a weight (item sheet → Settings → RAVEN//OS Go-Bag).
- Gear tab: a LOAD bar (carried / capacity), a weight badge on each row.
- Any item can be made a bag: capacity, what it holds, how much its contents weigh while inside.
- Pack: drag one of your items onto a bag, or right-click the item. Take out: the button in the Bags panel,
  right-click, or drag the item anywhere else on the Gear tab.
- A packed item never moves: it stays an ordinary item on the character with a tag pointing at its bag.
- A packed item is never Equipped: packing an Equipped item makes it Carried; equipping a packed item takes it out.
- GM: sheet header menu → "Go-Bag: apply stock weights" fills in weights by item name.

## Not in 0.1.0
- Moving a full bag (bag + contents) to another character or a Stash. Today the bag moves alone and its contents
  stay behind, untagged. Nothing is lost.
- Loadout Manager link. Mook and Stash sheet display.

## API
`game.modules.get('raven-os-go-bag').api`: `weight(actor)`, `itemWeight(item)`, `unitWeight(item)`, `bags(actor)`,
`bagOf(item)`, `canPack(item, bagId)`, `pack(item, bagId)`, `unpack(item)`, `check(actor)`, `repair(actor)`,
`applyDefaultWeights(actor, {overwrite})`.

## Data
Flags under `flags.raven-os-go-bag`: `weight {value}`, `isContainer`, `containerData {containerType, capacity,
weightReduction, icon}`, `containedIn` (bag item id), `capacityBonus {value}`, `upgradeData`. Same shapes as MMuton's.
