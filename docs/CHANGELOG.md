# Changelog

## 0.9.0 (2026-12-30, clean-up; released with everything since 0.7.1)
- **Something new, for free.** Drag an item from the search on Ctrl+Space (Quick Insert), a compendium or the sidebar onto a bag or a Stash on the Bags page: a new one is made there. The bag's own limits count, and nothing is made when it does not fit. Nothing is taken from anywhere and nothing is paid. What a character, a vehicle or a Stash already has is still moved, never copied.
- A linked Stash has a place of its own on the Bags page, also without a bag in it: what lies there by itself.
- Goes with Interface Core 0.26.0, where Deck is the only look. Without Interface Core Go-Bag works as before, in its plain look.

## 0.8.1 (2026-12-28, Deck polish, branch `deck`, not released)
The Bags page on Deck.
- **Move…** stands beside Take out when another bag would take the thing. It was behind ⋮.
- A stack is counted as one ("1 stack · 9 items"), and how full a bag is reads as capacity ("0/2 used").
- What is in no bag is named after where it is: "Loose in the car (1)".

## 0.8.0 (2026-12-28, Deck 04, branch `deck`, not released)
- **Bags page**, on Deck only: an app in the RAVEN//OS console with every bag, pocket, vehicle compartment and linked Stash bag beside what is in one of them. Take out, put in, move to another bag, move a whole bag; drag and drop works too. It uses the same calls and checks as the sheet's menu. `api.openBags(actor, bagId)`.
- **Deck look** for the load bar, the chips, the menu and the vehicle cargo panel on RED's sheets. Classic is unchanged.

## 0.7.1 (2026-12-24) — bags come out of a Stash with everything in them
- Fix: RED's hand icon ("Take all") in a Stash or other free container moved a packed bag without its contents, which stayed behind loose. Go-Bag now moves the bag with everything in it, the same safe move as dragging.
- In a shop that charges money, a packed bag can't be bought: RED only charges for the bag itself. The buyer is told to have it emptied first.
- Right-click on an item in a Stash first offers the bags of the character it is handed to ("Take to …": "Trade with" in the Stash window, else your own character), then the bags inside the Stash ("Stays in …").
- Moves are quicker: three waits for the server instead of five for an ordinary bag. Order and safety are the same.

## 0.7.0 (2026-12-21) — vehicle cargo
- Promoted Pneuma Scene Tools vehicles hold cargo in built-in compartments (Lawless's sizes): bike Saddlebags 10 + Under-seat 1; car Trunk 60 + Glovebox 2; van or truck Cargo bay 300 + Glovebox 2; boat Hold 60; gyrocopter Cargo bay 5; AV Cargo bay 200. Under-seat and Glovebox take only concealable weapons. The GM adds them from the vehicle's sheet (kind guessed from its name) and changes a size on the compartment's item sheet. Placed vehicles that aren't promoted get nothing (their items vanish with the token).
- Anything that arrives on the vehicle goes into the first compartment with room (or the one it was dropped on). If nothing fits it stays loose in the vehicle and you are told. Cargo is never Equipped (RED equips whatever is dropped on a mook sheet).
- Cargo panel on the vehicle's sheet: compartments with their load, contents nested under them, loose items, take-out arrows, right-click "Put in", a Mount button for loose weapons and armor, and rows you drag to a character to take an item (a real move, like RED's own rows).
- Compartments stay with their vehicle: they can't be dragged away, packed, or deleted by players.
- API for the Loadout Manager: `isVehicle`, `vehicles(user)`, `cargo(actor)`, `compartments(actor)`, `vehicleKinds()`, `guessKind(actor)`, `setupCompartments(actor, kind)` (GM), `stowLoose(actor)`.

## 0.6.1 (2026-12-21) — under the RAVEN//OS umbrella
- Colours come from RAVEN//OS Interface Core's tokens when it is installed (`var(--ros-red, #ff4655)` and so on). Same values, so nothing looks different; a future change to the shared palette reaches Go-Bag too. Interface Core is recommended, not required.
- Checked: Go-Bag's LOAD bar, chips, bag boxes and take-out arrows keep their look under Pneuma Visual Tools' window skin and Interface Core's Turn all on (they sit inside RED's sheet, which those restyle on purpose); its right-click menu sits outside any window.

## 0.6.0 (2026-12-20)
- Owned = Carried (Lawless): an item that lands on a character or mook as Owned becomes Carried, and unequipping
  goes to Carried instead of Owned. Stashes keep their state. The "Items marked Owned weigh nothing" setting is
  hidden (nothing left for it to do).
- Bags never stack: RED no longer merges a bag into a same-name stack, on characters, mooks or Stashes.
- Hook `raven-os-go-bag.ready` (with the API) once stock weights and stock bags are known.
- GM clean-up, dry run unless `{apply: true}`: `api.carryOwned()` (existing Owned items on characters and
  mooks → Carried) and `api.splitBagStacks()` (Carryall ×4 → four Carryalls).

## 0.5.4 (2026-12-20)
- Fix: on ammo and drug rows the weight chip and take-out arrow dropped below the name. They now sit on the row like everywhere else.

## 0.5.3 (2026-12-19)
- Stash sheets: weight chips line up inside bags too, and names get more room.
- Right-click menu: no line for a bag of the wrong kind or a bag that sits inside the item.

## 0.5.2 (2026-12-19)
- Weight chips inside a bag or pocket line up with the chips outside it. Rows inside a bag no longer push
  their action icons onto a second line on a narrow sheet.

## 0.5.1 (2026-12-19)
- Weight chips are neutral (no red edge) and look the same in and out of a bag; the take-out arrow sits next to
  the chip. Chips line up down the list. A weight of 0 is dimmed.
- Bags and pockets get a cyan box around the whole entry, contents included, instead of a bar on the edge.
- LOAD lettering follows the bar: white under capacity, then yellow, orange, red.
- Fix: on Stash sheets a bag row's amount ran into the price.

## 0.5.0 (2026-12-19)
- RAVEN//OS house style: LOAD bar, weight chips, right-click menu and the item-sheet heading use the neon HUD look
  of the Loadout Manager (red chrome, cyan for storage).
- Bags and pockets stand out in the list: a cyan bar and tint on the row and a cyan capacity chip (4.4/20).
  Pockets get the same, quieter.
- Stashes (RED containers): weight chips and bag contents nested under their bag, as on a character's Gear tab.
  No LOAD bar there.
- The right-click menu no longer lists pockets that can't take the item.

## 0.4.3 (2026-12-19)
- Title is now "RAVEN//OS — Go-Bag: Weight & Bags". The module ID stays `raven-os-go-bag`, so no data changes.

## 0.4.2 (2026-12-19)
- Bag rows and nested rows give the item name more room (the description column gives way).

## 0.4.1 (2026-12-19)
- Pockets take no bag heavier than 0.5: a ChipVault fits, a Carryall doesn't.

## 0.4.0 (2026-12-19)
- Bags can go inside bags, to any depth. A bag can't go inside itself or something it holds. An inner bag counts
  with everything in it toward the outer bag's capacity; weight reductions stack. Moving the outer bag to another
  Actor moves everything inside it.
- Clothing has pockets: jackets hold 3, bottoms 2, tops 0.5, Nomad Leathers footwear 0.5; other clothing none.
  Pockets take nothing heavier than 1 (the item's own weight, without upgrades), only concealable weapons, and
  their contents count 95%. They work worn or carried. World setting "Clothing has pockets" (on).
- Bag settings on the item sheet: "Largest item that fits" and "Weapons must be concealable".

## 0.3.7 (2026-12-19)
- Upgrades weigh by what they are instead of 0.2 each: underbarrel weapons 1 (grapple gun 0.5), drum magazines
  0.5, extended magazines 0.3, cyberdeck upgrades and biolocks 0.1, other weapon attachments (Smartgun Link,
  scopes, silencers, bayonets) 0.2; rebuilds and reworks of the weapon itself 0; vehicle, HQ/gear, clothing and
  cyberware upgrades 0.

## 0.3.6 (2026-12-19)
- Lawless's weights (weights doc): bullets, shells, slugs and paintballs 0.02 each (0.2 per 10); arrows 0.1;
  grenades and batteries 0.5; item upgrades 0.2; body armor by SP 2 / 4 / 5 / 6 / 7 / 8 / 10.
- Ammo, armor (not shields) and upgrades now weigh by kind even when the stock table names them, so one number
  covers every item of the kind. A weight typed on the item still wins.
- Weights under 0.1 show two decimals (a single round shows 0.02, not 0).

## 0.3.5 (2026-12-19)
- Drinks stored as drug items (beer, liquor, alcohol, vodka, sake, wine…) weigh 0.4. Other drugs stay at 0.
- `api.weightSource(item)` says where an item's weight comes from.

## 0.3.4 (2026-12-19)
- Drugs weigh nothing (every item of type "drug", including the stock table's 0.2 entries). A weight typed on
  the item still wins.

## 0.3.3 (2026-12-19)
- Weight audit of every physical item in the world and its item packs (1,481 distinct items; 621 had no weight).
- New `data/extra-weights.json`: estimated weights for 236 gear items MMuton's table lacks (ours; edit freely).
- Weight by kind for anything still unknown: armor by SP, ammo by variety, clothing by slot, drugs 0.2,
  upgrades 0.5, cyberdecks 1; martial arts and unarmed 0.

## 0.3.2 (2026-12-19)
- Carry capacity default is now BODY × 5 (was × 3).
- LOAD bar colours: neutral up to capacity, yellow when over, orange at 2× capacity, red at 3×.

## 0.3.1 (2026-12-19)
- Fix: ammo not in the stock table (e.g. "Very Heavy Pistol (Expansive - Rework)") took the weight of the gun it
  is named after (2 per round). It now uses that class's Basic rounds (0.1 per round).

## 0.3.0 (2026-12-19)
- Stock weights apply by themselves: an item with no weight of its own uses the built-in table (by name; then the
  name without a trailing "(…)"; armor by location; weapons by weapon type). Stock bags (Carryall, Medtech Bag…)
  are bags automatically. A value set on the item always wins. World setting "Use stock weights" (on).
- Bag contents are shown under the bag's own row and can be folded away with the chevron (remembered per browser).
  The separate Bags panel is gone; the LOAD bar stays and shows how many items have no weight.
- The GM header button "apply stock weights" is removed (no longer needed); `api.applyDefaultWeights` remains.

## 0.2.0 (2026-12-19)
- Full-bag moves: a packed bag dropped on another character, mook or Stash moves with everything inside it
  (`transfer.js`). Journaled: copy, verify, then remove the originals; a failure before removal is undone.
- Contents stay their own stacks inside the bag (never merged into the receiver's loose stacks).
- A packed gun arrives loaded, with its upgrades. A spare ammo stack moves only if it is packed in the bag too.
- Needs ownership of both Actors (a player can move a bag to and from a Stash they own).
- API: `moveBag`, `canMoveBag`, `inspectMove`, `recoverMove`.

## 0.1.0 (2026-12-19)
- First build. Fork of MMuton's Cyberpunk RED Weight System 2.4, rebuilt for Foundry V13 / RED-Core 0.93.2.
- Weight rules moved into a pure, node-tested model. Sheet layer rewritten for ApplicationV2 (no jQuery).
- New module ID `raven-os-go-bag`. Vehicle cargo dropped. Two-State Equipping replaced by a fixed rule
  (packed items are never Equipped) that needs no patch to RED's sheet.
