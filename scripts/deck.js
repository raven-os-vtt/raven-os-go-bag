/**
 * deck.js — the Deck look (0.8.0, Interface Core 0.21+): one player's choice. While it runs, Go-Bag's Deck stylesheet is added (every rule in it
 * sits under html.ros-deck) and the Bags page is an app in the console. Without it, or when Deck gives up, Go-Bag looks as it always did.
 */
import { MOD } from './adapter.js';

const CORE = 'raven-os-interface-core', FILE = 'styles/go-bag-deck.css';
/** Bumped with every change to the stylesheet, so no browser keeps an old copy. */
const BUILD = '1';
export const deckOn = () => !!game.modules.get(CORE)?.api?.deck?.on;
export function deckStyle(doc = globalThis.document) {
  if (!deckOn() || !doc?.head || doc.head.querySelector(`link[data-raven-go-bag="${FILE}"]`)) return;
  const link = doc.createElement('link'); link.rel = 'stylesheet'; link.dataset.ravenGoBag = FILE;
  link.href = `${foundry.utils.getRoute(`modules/${MOD}/${FILE}`)}?v=${game.modules.get(MOD).version}-${BUILD}`; doc.head.append(link);
}
