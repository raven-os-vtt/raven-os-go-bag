# RAVEN//OS — Go-Bag: Weight & Bags

Carry weight and bags that actually hold things, for **Cyberpunk RED** (RED-Core) on **Foundry VTT V13**. Every item gets a weight, a LOAD bar shows what a character carries against BODY × 5, and you can pack gear into a backpack or a jacket's pockets and hand the whole bag to someone else. No Item Piles.

![A character's Gear tab with the LOAD bar, weight chips, and a backpack with its contents nested under it](.github/images/go-bag-gear-tab.png)

## What it does

- **Weights without setup:** items get a stock weight by name from a built-in table. Change any of them on the item sheet.
- **LOAD bar** on the Gear tab, with a weight chip on every row.
- **Bags and pockets:** any item can be a bag with a capacity. Drag gear onto it or right-click → Put in bag. Contents show nested under the bag.
- **Bags in bags**, and clothing with pockets.
- **Move a full bag** to another character, a mook or a Stash and everything inside goes with it. A packed gun arrives loaded with its upgrades.
- **Stashes too:** RED container sheets show weights and bag contents the same way.
- **Vehicle cargo** (0.7.0+): vehicles promoted with Pneuma Scene Tools get compartments (trunk, glovebox, saddlebags, cargo bay) and a Cargo panel. Scene Tools is optional; without it this part simply stays off.
- **API for other modules:** `game.modules.get('raven-os-go-bag').api` (weight, bags, pack/unpack, moveBag). The hook `raven-os-go-bag.ready` fires once stock weights are loaded.

## Requirements

- Foundry VTT **V13** (built and tested on 13.351).
- Cyberpunk RED-Core **0.93.x** (tested on 0.93.2).
- Nothing else is required. Pairs with [RAVEN//OS — Loadout Manager](https://github.com/raven-os-vtt/cpr-loadout-manager), which shows bags and load in its gear-up window.

## Install

In Foundry: **Add-on Modules → Install Module**, paste this manifest URL, then enable the module in your world:

```
https://github.com/raven-os-vtt/raven-os-go-bag/releases/latest/download/module.json
```

Updates arrive through Foundry's normal **Update** button.

## More

- Details, data and API notes: [`docs/README.md`](docs/README.md)
- Changes: [`docs/CHANGELOG.md`](docs/CHANGELOG.md)
- Found a bug or have an idea? [Open an issue](https://github.com/raven-os-vtt/raven-os-go-bag/issues).

## Credit

Go-Bag began as a fork of **MMuton's Cyberpunk RED Weight System** ([GitHub](https://github.com/MMuton/MMutons-Cyberpunk-Red-Weight-System)) and keeps its weight rules, flag layout and stock weight table (`data/default-weights.json`, MMuton's). The interface, bag moves, pockets, nesting, vehicle cargo and our own weight estimates (`data/extra-weights.json`) were rebuilt or added for Foundry V13. Thanks, MMuton.

## For maintainers

Releases are made on GitHub: **Releases → Draft a new release**, new tag `v<version>` matching `version` in `module.json`, then **Publish**. The Release workflow attaches `module.zip` and `module.json`. Anything not yet tested goes out as a **pre-release**, which Foundry's Update button ignores.

---

Part of the [RAVEN//OS modules](https://github.com/raven-os-vtt). Our own code is MIT licensed; MMuton's weight table is not covered by that license (see [`LICENSE`](LICENSE)).
Unofficial fan-made module. Not affiliated with or endorsed by R. Talsorian Games, the Cyberpunk RED-Core system team, or Foundry VTT.
