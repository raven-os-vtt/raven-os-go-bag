/**
 * deck.js — the RAVEN//OS look. With Interface Core there, Go-Bag's second stylesheet is added (every rule in it sits under html.ros-deck) and the
 * Bags page is an app in the console. Without Interface Core, Go-Bag stands on its own in its plain look (styles/go-bag.css).
 */
import { MOD } from './adapter.js';

const CORE = 'raven-os-interface-core', FILE = 'styles/go-bag-deck.css';
/** Bumped with every change to the stylesheet, so no browser keeps an old copy. */
const BUILD = '1';
/** Is Interface Core there and running? */
export const deckOn = () => !!game.modules.get(CORE)?.api?.deck?.on;
export function deckStyle(doc = globalThis.document) {
  if (!deckOn() || !doc?.head || doc.head.querySelector(`link[data-raven-go-bag="${FILE}"]`)) return;
  const link = doc.createElement('link'); link.rel = 'stylesheet'; link.dataset.ravenGoBag = FILE;
  link.href = `${foundry.utils.getRoute(`modules/${MOD}/${FILE}`)}?v=${game.modules.get(MOD).version}-${BUILD}`; doc.head.append(link);
}
