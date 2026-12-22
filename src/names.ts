// Plain colour names, in painters' and designers' words, so a palette reads "Mist, Peach, Jade" instead of hex.
// Our own list: generic words and pigment names, no Pantone, RAL or NCS data.
import { deltaEOK } from './difference'
import { oklchToOklab, parseHex, rgbToOklab } from './spaces'
import type { Oklab, Oklch } from './types'

const LIST: readonly [string, string][] = [
  // Light neutrals
  ['Paper', '#f7f5f0'], ['Mist', '#e9edf0'], ['Linen', '#efe6d8'], ['Ivory', '#f3edd7'], ['Bone', '#e3dac9'],
  ['Pearl', '#e8e4df'], ['Fog', '#d4d8dc'], ['Silver', '#c0c3c7'], ['Shell', '#f4dcd0'], ['Cream', '#f4ebcc'],
  // Mid and dark neutrals
  ['Ash', '#b8b6b2'], ['Stone', '#a39e96'], ['Greige', '#b5aa9c'], ['Putty', '#c9bba3'], ['Taupe', '#8b7d70'],
  ['Pewter', '#8e9196'], ['Steel', '#6b829a'], ['Slate', '#5d6875'], ['Storm', '#4a5866'], ['Graphite', '#4b4c50'],
  ['Charcoal', '#333438'], ['Ink', '#1d2026'], ['Lamp black', '#141414'],
  // Earths
  ['Sand', '#d8c39d'], ['Tan', '#d2b48c'], ['Khaki', '#b5a77a'], ['Camel', '#c19a6b'], ['Caramel', '#c4853f'],
  ['Raw sienna', '#c27a3a'], ['Burnt sienna', '#a0522d'], ['Raw umber', '#6f5a46'], ['Burnt umber', '#5a3728'],
  ['Umber', '#3f342b'], ['Sepia', '#5e4630'], ['Walnut', '#6b4a35'], ['Cocoa', '#5b3a2e'], ['Chestnut', '#8a4b32'],
  ['Rust', '#a8431f'], ['Terracotta', '#c46a4c'], ['Brick', '#9c3d2e'], ['Oxblood', '#5e1f1e'],
  // Reds and pinks
  ['Vermilion', '#e2452f'], ['Scarlet', '#d9261c'], ['Crimson', '#b3203a'], ['Alizarin', '#8f1d2c'], ['Wine', '#6a1f33'],
  ['Berry', '#8a2549'], ['Raspberry', '#b0275a'], ['Rose', '#d9667b'], ['Pink', '#f0a1b8'], ['Blush', '#eab3b5'],
  ['Coral', '#ef7a60'], ['Salmon', '#f29a7f'], ['Peach', '#f2c0a2'], ['Apricot', '#f5b57a'], ['Dusty rose', '#d8a09a'],
  // Oranges and yellows
  ['Cadmium orange', '#f0782a'], ['Tangerine', '#f58b2a'], ['Amber', '#e5a01e'], ['Ochre', '#c8902f'],
  ['Mustard', '#c9a227'], ['Gold', '#d4af37'], ['Honey', '#e2b05a'], ['Saffron', '#f2b51c'],
  ['Cadmium yellow', '#f5c911'], ['Lemon', '#f2e14a'], ['Butter', '#f3e2a0'], ['Straw', '#e7d38a'],
  // Greens
  ['Chartreuse', '#b3cf3a'], ['Lime', '#8fc742'], ['Leaf', '#5aa24a'], ['Fern', '#4f8a3f'], ['Moss', '#6b7d3a'],
  ['Olive', '#7a7a35'], ['Olive drab', '#5f6538'], ['Green', '#22b14c'], ['Bright green', '#2ee85a'], ['Sage', '#9caf88'], ['Celadon', '#b1cdb0'], ['Mint', '#a8dcc0'], ['Seafoam', '#9fd9c9'],
  ['Jade', '#3f9a7d'], ['Emerald', '#1f9a64'], ['Viridian', '#2e7a66'], ['Phthalo green', '#164e3f'],
  ['Pine', '#2f5443'], ['Forest', '#2e4a2e'],
  // Dark greens and olives: darks sit close together, so without these a dark green would be called Umber or Ink.
  ['Dark olive', '#383d1e'], ['Black olive', '#30342a'], ['Deep forest', '#1e3016'], ['Bottle green', '#1b3a28'], ['Peat', '#2e281b'],
  // Cyans and blues
  ['Teal', '#2a8586'], ['Steel blue', '#377a9b'], ['Cyan', '#00b8d4'], ['Bright cyan', '#19e6f0'], ['Electric blue', '#2a3cff'], ['Turquoise', '#3fb8b0'], ['Aqua', '#7fd3d8'], ['Ice', '#dbeaf2'], ['Sky', '#9cc9ea'],
  ['Cerulean', '#2a8bc7'], ['Azure', '#3a7fe0'], ['Cornflower', '#6a8ed8'], ['Cobalt', '#2f5fb3'],
  ['Ultramarine', '#2b3caa'], ['Denim', '#3e5f8a'], ['Prussian blue', '#1c3552'], ['Navy', '#1f2a4f'],
  ['Periwinkle', '#9aa6e0'], ['Powder blue', '#aedcef'], ['Iris', '#7468e6'],
  // Purples
  ['Indigo', '#34306f'], ['Lavender', '#c6b7e2'], ['Wisteria', '#a58fcf'], ['Lilac', '#c9a6d6'], ['Violet', '#6b4a9c'],
  ['Amethyst', '#8a5bb5'], ['Dioxazine', '#4b2c78'], ['Plum', '#6e3159'], ['Aubergine', '#3e2234'], ['Mauve', '#b28aa5'],
  ['Orchid', '#c86fb5'], ['Magenta', '#c2287f'], ['Fuchsia', '#d6339c'], ['Electric violet', '#8a2be2'], ['Bright magenta', '#ee22dd'],
]

const ANCHORS: readonly { name: string; lab: Oklab }[] = LIST.map(([name, hex]) => ({ name, lab: rgbToOklab(parseHex(hex) ?? [0, 0, 0]) }))

/** All the names the engine knows, in list order. */
export const COLOR_NAMES: readonly string[] = LIST.map(([n]) => n)

const labOf = (p: Oklch): Oklab => oklchToOklab(p)

/** The nearest plain name for a colour and how far it is from that name's colour (ΔEOK). */
export function nearestName(p: Oklch): { name: string; d: number } {
  const lab = labOf(p)
  let name = ANCHORS[0]?.name ?? 'Colour', d = Infinity
  for (const a of ANCHORS) { const e = deltaEOK(lab, a.lab); if (e < d) { d = e; name = a.name } }
  return { name, d }
}

/** The nearest plain name for a colour (by ΔEOK). */
export const nameOf = (p: Oklch): string => nearestName(p).name

/** How much farther than its best name a colour's next free name may be before it gets a number instead. */
export const NAME_SLACK = 0.04

/**
 * Names for a whole palette, each used once: the colour with the clearest match picks first, and the others take
 * their next nearest name. Keeps a palette from reading "Jade, Jade". When the next free name is far off (a strong
 * blue would become "Violet"), the colour keeps its best name with a number instead: "Cobalt 2".
 */
export function namesFor(colors: readonly Oklch[], taken: Iterable<string> = []): string[] {
  const labs = colors.map(labOf)
  const ranked = labs.map((lab) => ANCHORS.map((a) => ({ name: a.name, d: deltaEOK(lab, a.lab) })).sort((x, y) => x.d - y.d))
  const order = ranked.map((r, i) => ({ i, d: r[0]?.d ?? 0 })).sort((x, y) => x.d - y.d)
  const used = new Set<string>(taken)
  const out: string[] = new Array<string>(colors.length).fill('')
  for (const { i } of order) {
    const list = ranked[i] ?? []
    const best = list[0]
    const free = list.find((r) => !used.has(r.name))
    let pick = free && best && free.d - best.d <= NAME_SLACK ? free.name : ''
    if (!pick) {
      const root = best?.name ?? 'Colour'
      let k = 2
      while (used.has(`${root} ${k}`)) k++
      pick = `${root} ${k}`
    }
    used.add(pick)
    out[i] = pick
  }
  return out
}
