// Predicted colour harmony from the two published models with checked formulas:
//   Ou, Yuan, Sato et al. (2018), Eq. 5, p. 744: the universal model (CHU), fitted to 166 people in 7 groups.
//   Ou & Luo (2006), Eq. 11, p. 200: the two-colour model (CH), signs as reprinted in Ou et al. (2011), Appendix B, p. 367.
// Both take CIELAB relative to the D65 white. A palette scores as the mean of its pairs (Ou et al. 2011, Eq. 1 and 4).
// The authors tested that averaging only with the 2006 model, on sets of up to three colours; the 2018 model was fitted
// on pairs only. Grade B: lab ratings of flat colour pairs on a grey screen.
// Szabó et al. (2010) is not implemented: its printed formulas cannot be read reliably (research note 07, section 5.2).
// The 2011 rule for pairs that do not touch (Eq. 6–7) is left out: it is named in patent family US 8,427,498.
import { oklabToLabD65, oklchToOklab } from './spaces'
import type { Lab, Oklch } from './types'

export type HarmonyModel = 'ou2018' | 'ou2006'

const DEG = Math.PI / 180
const sinD = (x: number) => Math.sin(x * DEG)

/** The CIELAB differences the Ou models use, all ≥ 0. ΔH*ab is the CIELAB hue difference, which grows with chroma. */
export function pairDiffs(c1: Lab, c2: Lab): { dL: number; dC: number; dH: number; Lsum: number } {
  const C1 = Math.hypot(c1[1], c1[2]), C2 = Math.hypot(c2[1], c2[2])
  const dC = Math.abs(C1 - C2)
  const da = c1[1] - c2[1], db = c1[2] - c2[2]
  return { dL: Math.abs(c1[0] - c2[0]), dC, dH: Math.sqrt(Math.max(0, da * da + db * db - dC * dC)), Lsum: c1[0] + c2[0] }
}

/** The four terms of the universal model and their sum. Each term is a plain-language reason. */
export interface Ou2018 { readonly score: number; readonly hue: number; readonly chroma: number; readonly step: number; readonly light: number }

/** Ou et al. (2018), Eq. 5: hue difference, chroma difference, light–dark step, and how light the pair is overall. */
export function ouUniversal2018(c1: Lab, c2: Lab): Ou2018 {
  const { dL, dC, dH, Lsum } = pairDiffs(c1, c2)
  const hue = -0.7 * Math.tanh(-0.7 + 0.04 * dH)
  const chroma = -0.3 * Math.tanh(-1.1 + 0.05 * dC)
  const step = 0.4 * Math.tanh(-0.8 + 0.05 * dL)
  const light = 0.3 + 0.6 * Math.tanh(-4.2 + 0.028 * Lsum)
  return { score: hue + chroma + step + light, hue, chroma, step, light }
}

/** The terms of Ou & Luo (2006): chromatic effect, lightness effect (sum and step) and hue effect (liked hues). */
export interface Ou2006 { readonly score: number; readonly HC: number; readonly HL: number; readonly HLsum: number; readonly HdL: number; readonly HH: number }

/** Ou & Luo (2006), Eq. 11. The hue effect scores each colour's own hue (blue up, red down, light yellow up, khaki down). */
export function ouLuo2006(c1: Lab, c2: Lab): Ou2006 {
  const { dL, dC, dH, Lsum } = pairDiffs(c1, c2)
  const HC = 0.04 + 0.53 * Math.tanh(0.8 - 0.045 * Math.sqrt(dH * dH + (dC / 1.46) ** 2))
  const HLsum = 0.28 + 0.54 * Math.tanh(-3.88 + 0.029 * Lsum)
  const HdL = 0.14 + 0.15 * Math.tanh(-2 + 0.2 * dL)
  const hsy = (c: Lab) => {
    const C = Math.hypot(c[1], c[2])
    let h = Math.atan2(c[2], c[1]) / DEG // a grey (a = b = 0) gets h = 0, as in the note's test vectors
    if (h < 0) h += 360
    const EC = 0.5 + 0.5 * Math.tanh(-2 + 0.5 * C)
    const HS = -0.08 - 0.14 * sinD(h + 50) - 0.07 * sinD(2 * h + 90)
    const t = (90 - h) / 10 // in (−27, 9], so exp(t − eᵗ) cannot overflow
    const EY = ((0.22 * c[0] - 12.8) / 10) * Math.exp(t - Math.exp(t))
    return EC * (HS + EY)
  }
  const HL = HLsum + HdL, HH = hsy(c1) + hsy(c2)
  return { score: HC + HL + HH, HC, HL, HLsum, HdL, HH }
}

/** The pair score of a model. */
export const pairHarmony = (a: Lab, b: Lab, model: HarmonyModel = 'ou2018'): number => (model === 'ou2018' ? ouUniversal2018(a, b) : ouLuo2006(a, b)).score

/** CIELAB (D65 white) of an OKLCH colour, for the harmony models. */
export const labD65Of = (p: Oklch): Lab => oklabToLabD65(oklchToOklab(Number.isFinite(p.h) ? p : { ...p, c: 0, h: 0 }))

export interface PaletteHarmony {
  /** Mean of all pair scores (Ou et al. 2011). NaN with fewer than two colours. */
  readonly mean: number
  /** The lowest pair: a diagnostic, not a score (no paper tested the minimum). */
  readonly worst: { readonly score: number; readonly pair: readonly [number, number] }
  readonly best: { readonly score: number; readonly pair: readonly [number, number] }
  /** Pair scores, symmetric, NaN on the diagonal. */
  readonly matrix: readonly (readonly number[])[]
  readonly pairs: number
  /** Whether a set this size was tested: averaging pairs only with the 2006 model, up to three colours; the 2018 model on pairs only. */
  readonly tested: boolean
}

/** Score a palette: every pair, the mean, the weakest and strongest pairs. 32 colours are 496 pairs, well under a millisecond. */
export function paletteHarmony(colors: readonly Oklch[], model: HarmonyModel = 'ou2018'): PaletteHarmony {
  const labs = colors.map(labD65Of)
  const n = labs.length
  const matrix = Array.from({ length: n }, () => new Array<number>(n).fill(NaN))
  let sum = 0, count = 0
  let worst = { score: Infinity, pair: [0, 0] as [number, number] }, best = { score: -Infinity, pair: [0, 0] as [number, number] }
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const s = pairHarmony(labs[i] as Lab, labs[j] as Lab, model)
    ;(matrix[i] as number[])[j] = s
    ;(matrix[j] as number[])[i] = s
    sum += s
    count++
    if (s < worst.score) worst = { score: s, pair: [i, j] }
    if (s > best.score) best = { score: s, pair: [i, j] }
  }
  return { mean: count ? sum / count : NaN, worst, best, matrix, pairs: count, tested: model === 'ou2006' ? n <= 3 : n <= 2 }
}

/** What to say when a palette is bigger than the sets a model was tested on; empty when it was tested. */
export function harmonyTestNote(model: HarmonyModel, n: number): string {
  if (model === 'ou2006') return n <= 3 ? '' : 'Averaging pairs was tested on sets of up to three colours.'
  return n <= 2 ? '' : 'Averaging pairs was tested only with the 2006 model, on three colours.'
}

/** The error sentence: 0.25 is the 2006 model's error (residual RMS about 0.26, Ou & Luo 2006, Table III); none is published for 2018. */
export const harmonyErrorNote = (model: HarmonyModel): string => model === 'ou2006'
  ? 'Differences under 0.25 are within the model\'s error.'
  : 'Differences under 0.25 are within the 2006 model\'s error; none is published for this one.'

/** Words for a harmony score. The bands are this app's choice, not the papers'; see `harmonyErrorNote` for the error. */
export function harmonyWords(score: number): string {
  return score < -0.5 ? 'clearly disharmonious' : score < -0.15 ? 'slightly disharmonious' : score <= 0.15 ? 'neutral' : score <= 0.5 ? 'slightly harmonious' : 'clearly harmonious'
}

/** Who each model was fitted to, for the population line. */
export const HARMONY_MODELS: Record<HarmonyModel, { readonly label: string; readonly source: string; readonly population: string }> = {
  ou2018: {
    label: 'Universal (7 groups)',
    source: 'Ou, Yuan, Sato et al. 2018 (universal model); pairs averaged as in Ou et al. 2011',
    population: '166 people in 7 groups (Chinese, Taiwanese, Thai, Spanish, Argentinian, Iranian, Hungarian), judging flat colour pairs on a grey screen; fitted, r = 0.64 to 0.82 by group',
  },
  ou2006: {
    label: 'Chinese students (2006)',
    source: 'Ou & Luo 2006; pairs averaged as in Ou et al. 2011',
    population: '17 Chinese students in the UK, most of them colour-science students; checked on 12 people (r = 0.75) and, averaged over pairs, on 51 to 64 British and American people for three-colour sets (r = 0.71 to 0.89)',
  },
}
