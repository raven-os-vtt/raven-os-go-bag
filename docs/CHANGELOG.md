# Changelog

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
