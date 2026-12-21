// How colours feel: the three colour-emotion scales of Ou, Yuan, Sato et al. (2018), Eq. 1–3, p. 742 (checked against
// the printed page). Fitted to single colours by British, Chinese and Japanese observers and tested on colour pairs with
// 10 groups of people from 9 countries, Taiwan included (Table 4, p. 740). A palette feels like the mean of its colours (additivity, Ou et al. 2004 Part II, p. 296;
// the 2018 pair test, Table 4). Input is CIELAB with the D65 white.
// Liking, tense–relaxed and masculine–feminine are left out on purpose: they differ by culture, age or gender.
import { labD65Of } from './harmony'
import type { Lab, Oklch } from './types'

const DEG = Math.PI / 180

/**
 * Warm (+) to cool (−), heavy (+) to light (−), active (+) to passive (−). Zero is not a defined neutral point (the scales
 * come from Torgerson's method, one per group); read the sign as a direction. Greys read slightly cool (−0.89).
 */
export interface Feeling { readonly warm: number; readonly heavy: number; readonly active: number }

/** Ou et al. (2018): the three scales for one colour. */
export function colourEmotion(lab: Lab): Feeling {
  const [L, a, b] = lab
  const C = Math.hypot(a, b)
  const h = Math.atan2(b, a) / DEG
  const warm = -0.89 + 0.052 * C * (Math.cos((h - 50) * DEG) + 0.16 * Math.cos((2 * h - 350) * DEG))
  const heavy = 3.8 - 0.07 * L
  const active = -3.4 + 0.067 * Math.sqrt((L - 50) ** 2 + 1.93 * (a + 1) ** 2 + 1.05 * (b - 9) ** 2)
  return { warm, heavy, active }
}

export interface PaletteFeeling extends Feeling {
  /** Each colour's own feeling, in palette order. */
  readonly colors: readonly Feeling[]
  /** Spread of CIELAB chroma (max − min). Ou et al. (2012) found big chroma differences read a little warmer and more active than the mean says. */
  readonly chromaSpread: number
  /** Colours past C* 85: more vivid than any test colour we could check, so the reading is a rough guess. */
  readonly beyond: number
}

/** A palette's feeling: the mean of its colours on each scale, with the checks that say when to trust it less. */
export function paletteFeeling(colors: readonly Oklch[]): PaletteFeeling {
  const labs = colors.map(labD65Of)
  const each = labs.map(colourEmotion)
  const mean = (k: keyof Feeling) => (each.length ? each.reduce((s, f) => s + f[k], 0) / each.length : 0)
  const chroma = labs.map((l) => Math.hypot(l[1], l[2]))
  return {
    warm: mean('warm'), heavy: mean('heavy'), active: mean('active'), colors: each,
    chromaSpread: chroma.length ? Math.max(...chroma) - Math.min(...chroma) : 0,
    beyond: chroma.filter((c) => c > 85).length,
  }
}

/** Plain words for a scale value. The ±0.5 bands are this app's choice, not the paper's. */
export function feelingWords(f: Feeling): { warm: string; heavy: string; active: string } {
  const pick = (v: number, hi: string, lo: string, mid: string) => (v > 0.5 ? hi : v < -0.5 ? lo : mid)
  return {
    warm: pick(f.warm, 'warm', 'cool', 'neither warm nor cool'),
    heavy: pick(f.heavy, 'heavy', 'light', 'neither heavy nor light'),
    active: pick(f.active, 'active', 'passive', 'neither active nor passive'),
  }
}

export const FEELING_SOURCE = 'Ou, Yuan, Sato et al. 2018 (colour emotion models); palette as the mean of its colours (Ou et al. 2004)'
export const FEELING_POPULATION = 'Fitted to British, Chinese and Japanese observers. Tested on colour pairs with 10 groups of people from 9 countries, Taiwan included'
