# RAVEN//OS — Go-Bag: Weight & Bags (`raven-os-go-bag`)

Carry weight and stuffable bags for **Cyberpunk RED** (RED-Core) on **Foundry VTT V13**. Every item gets a weight, a LOAD bar shows what a character carries against BODY × 5, and bags actually hold things: pack gear into a backpack or a jacket's pockets, nest bags in bags, and move a full bag to another character or a Stash with everything still inside. No Item Piles.

- Foundry V13 (13.351), RED-Core 0.93.x.
- Details: [`docs/README.md`](docs/README.md) · changes: [`docs/CHANGELOG.md`](docs/CHANGELOG.md).
- API for other modules: `game.modules.get('raven-os-go-bag').api` (weight, bags, pack/unpack, moveBag). The hook `raven-os-go-bag.ready` fires once stock weights are loaded.

## Install

In Foundry: **Add-on Modules → Install Module**, paste this manifest URL:

```
https://github.com/raven-os-vtt/raven-os-go-bag/releases/latest/download/module.json
```

Updates then arrive through Foundry's normal **Update** button. (No release has been published yet.)

## Releases (for maintainers)

On GitHub: **Releases → Draft a new release**, new tag `v<version>` matching `version` in `module.json` (`v0.6.0` for `0.6.0`), then **Publish**. The Release workflow attaches `module.zip` and `module.json`. Tick **Set as a pre-release** for anything not yet tested: Foundry's Update button ignores pre-releases; a normal release becomes "latest" and reaches every server on Update.

## Credit

Go-Bag began as a fork of **MMuton's Cyberpunk RED Weight System** ([GitHub](https://github.com/MMuton/MMutons-Cyberpunk-Red-Weight-System)) and keeps its weight rules, flag layout and stock weight table (`data/default-weights.json`, MMuton's). The interface, bag moves, pockets, nesting and our own weight estimates (`data/extra-weights.json`) were rebuilt or added for Foundry V13. Thanks, MMuton.

Part of the RAVEN//OS modules by [raven-os-vtt](https://github.com/raven-os-vtt). Our own code is MIT licensed; MMuton's weight table is not covered by that license (see [`LICENSE`](LICENSE)).
