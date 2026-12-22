// Mood flow: a palette as a path through how colours feel. The three scales are Ou, Yuan, Sato et al. (2018): warm–cool,
// heavy–light and active–passive (see emotion.ts). A path of stations runs through that feeling space; colours are
// placed evenly along it, in order, like a film's colour script, and each one is solved back from its feeling:
//   1. heavy = 3.8 − 0.07 L*, so the lightness is exact;
//   2. at that lightness, a target activity is an ellipse in the a*b* plane (activity is distance from a yellowish grey);
//   3. warmth picks where on the ellipse: usually two hue answers, and the one nearest the colour before wins, so the
//      flow stays continuous.
// Some feelings can't be shown on a screen (very light and very passive, say): the nearest reachable colour is used and
// the colour says so. The inversion and its test vectors come from research note 17, section 7.5.
import { colourEmotion, type Feeling } from './emotion'
import { cMax } from './gamut'
import { labD65ToOklab, oklabToLabD65, oklabToOklch, oklchToOklab } from './spaces'
import type { Gamut, Lab, Oklch } from './types'

/** One station on a mood path: [warm, heavy, active], each on Ou's scales (roughly −3 to +3). */
export type Station = readonly [warm: number, heavy: number, active: number]

/** The default path: cool, light and calm, opening into warm, heavy and active (note 17's test path). */
export const DEFAULT_PATH: readonly Station[] = [[-1.5, -1.9, -0.7], [0, 0, 0.8], [1.2, 1.4, 1]]

/** How far a colour's own reading may miss its station before it counts as out of reach. */
export const MOOD_TOLERANCE = 0.15

export interface FeltColour {
  readonly lch: Oklch
  readonly target: Feeling
  /** What the colour really reads as, after any gamut fit. */
  readonly got: Feeling
  /** False when the feeling can't be shown in this gamut and the nearest colour stands in. */
  readonly reached: boolean
}

const TAU = Math.PI * 2
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const feelOf = (lab: Lab): Feeling => colourEmotion(lab)
const labOf = (p: Oklch): Lab => oklabToLabD65(oklchToOklab(p))
const miss = (a: Feeling, b: Feeling) => Math.max(Math.abs(a.warm - b.warm), Math.abs(a.heavy - b.heavy), Math.abs(a.active - b.active))

/** CIELAB L* for a heaviness, exactly (Ou 2018: heavy = 3.8 − 0.07 L*), kept inside what a screen can make. */
export const lstarForHeavy = (heavy: number): number => clamp((3.8 - heavy) / 0.07, 3, 98)

/**
 * The colour that reads as a feeling. `near` is a CIELAB [a*, b*] to stay close to: the colour before it on the path,
 * or the anchor hue for the first one.
 */
interface Candidate { lch: Oklch; got: Feeling; off: number; ab: [number, number] }

/** Every colour on the screen that could stand for a feeling: one per crossing of the warmth target round the activity
 *  ellipse at the feeling's lightness, pulled into the gamut (keep hue and lightness, give up chroma). */
function candidatesFor(t: Feeling, gamut: Gamut): Candidate[] {
  const L = lstarForHeavy(t.heavy)
  const R = (t.active + 3.4) / 0.067
  // At this lightness the activity ellipse may be empty: the feeling is more passive than any colour this light.
  const r = Math.sqrt(Math.max(0, R * R - (L - 50) ** 2))
  const at = (th: number): [number, number] => [-1 + (r / Math.sqrt(1.93)) * Math.cos(th), 9 + (r / Math.sqrt(1.05)) * Math.sin(th)]
  const warmGap = (th: number) => { const [a, b] = at(th); return feelOf([L, a, b]).warm - t.warm }
  // Where warmth meets the target round the ellipse: sample, then refine each crossing by bisection.
  const N = 360
  const roots: number[] = []
  let th0 = 0, g0 = warmGap(0)
  for (let k = 1; k <= N; k++) {
    const th1 = (k / N) * TAU, g1 = warmGap(th1)
    if ((g0 <= 0) !== (g1 <= 0)) {
      let lo = th0, hi = th1, glo = g0
      for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2, gm = warmGap(mid); if ((gm <= 0) === (glo <= 0)) { lo = mid; glo = gm } else hi = mid }
      roots.push((lo + hi) / 2)
    }
    th0 = th1; g0 = g1
  }
  // No crossing: the warmth can't be had at this lightness and activity; take the closest point instead.
  if (roots.length === 0) {
    let best = 0, bg = Infinity
    for (let k = 0; k < N; k++) { const th = (k / N) * TAU, g = Math.abs(warmGap(th)); if (g < bg) { bg = g; best = th } }
    roots.push(best)
  }
  return roots.map((th) => {
    let lch = oklabToOklch(labD65ToOklab([L, ...at(th)]))
    const h = Number.isFinite(lch.h) ? lch.h : 0
    const wall = cMax(lch.l, h, gamut)
    if (lch.c > wall) lch = { l: lch.l, c: wall * 0.999, h }
    const got = feelOf(labOf(lch))
    const lab = labOf(lch)
    return { lch, got, off: miss(got, t), ab: [lab[1], lab[2]] }
  })
}

const shownFirst = (c: Candidate) => (c.off <= MOOD_TOLERANCE ? 0 : 1000 * c.off)
const felt = (c: Candidate, t: Feeling): FeltColour => ({ lch: c.lch, target: t, got: c.got, reached: c.off <= MOOD_TOLERANCE })

/** The colour that reads as a feeling. Of the screen colours that reach it, the one nearest `near` (a*, b*); when none
 *  does, the one that comes closest. Heaviness sets L* exactly, so value always lands. */
export function colourForFeeling(t: Feeling, gamut: Gamut, near: readonly [number, number]): FeltColour {
  const best = candidatesFor(t, gamut).reduce((x, y) => {
    const cx = shownFirst(x) + Math.hypot(x.ab[0] - near[0], x.ab[1] - near[1]) / 1000
    const cy = shownFirst(y) + Math.hypot(y.ab[0] - near[0], y.ab[1] - near[1]) / 1000
    return cy < cx ? y : x
  })
  return felt(best, t)
}

/** n feelings evenly spaced along a path of stations (by distance in feeling space), in order. */
export function samplePath(path: readonly Station[], n: number): Feeling[] {
  const pts = path.length ? path : DEFAULT_PATH
  const f = (s: Station): Feeling => ({ warm: s[0], heavy: s[1], active: s[2] })
  if (pts.length === 1 || n <= 1) {
    const s = pts.length === 1 || n > 1 ? (pts[0] as Station) : (pts[Math.floor((pts.length - 1) / 2)] as Station)
    return Array.from({ length: Math.max(1, n) }, () => f(s))
  }
  const seg = pts.slice(1).map((s, i) => { const p = pts[i] as Station; return Math.hypot(s[0] - p[0], s[1] - p[1], s[2] - p[2]) })
  const total = seg.reduce((x, y) => x + y, 0)
  const out: Feeling[] = []
  for (let j = 0; j < n; j++) {
    let d = (total * j) / (n - 1), i = 0
    while (i < seg.length - 1 && d > (seg[i] as number)) { d -= seg[i] as number; i++ }
    const p = pts[i] as Station, q = pts[i + 1] as Station, len = seg[i] as number
    const u = len > 0 ? Math.min(1, d / len) : 0
    out.push({ warm: p[0] + (q[0] - p[0]) * u, heavy: p[1] + (q[1] - p[1]) * u, active: p[2] + (q[2] - p[2]) * u })
  }
  return out
}

/** The whole flow: n colours along the path, each continuing from the one before. `anchorHue` (OKLCH) picks the side. */
export function moodFlow(path: readonly Station[], n: number, gamut: Gamut, anchorHue: number): FeltColour[] {
  const targets = samplePath(path, n)
  const steps = targets.map((t) => candidatesFor(t, gamut))
  const a0 = labOf({ l: 0.7, c: 0.12, h: anchorHue })
  // The whole flow is chosen at once (Viterbi): reaching each feeling comes first, then small steps between neighbours,
  // then starting near the base hue. So a flow stays one family when it can, and changes family only where it must.
  const dist = (p: readonly [number, number], q: readonly [number, number]) => Math.hypot(p[0] - q[0], p[1] - q[1])
  let cost = (steps[0] ?? []).map((c) => shownFirst(c) + dist(c.ab, [a0[1], a0[2]]) * 0.25)
  const back: number[][] = []
  for (let k = 1; k < steps.length; k++) {
    const prev = steps[k - 1] as Candidate[], cur = steps[k] as Candidate[]
    const from: number[] = []
    cost = cur.map((c) => {
      let best = Infinity, arg = 0
      prev.forEach((p, j) => { const v = (cost[j] as number) + dist(p.ab, c.ab); if (v < best) { best = v; arg = j } })
      from.push(arg)
      return best + shownFirst(c)
    })
    back.push(from)
  }
  let i = cost.reduce((bi, v, j) => (v < (cost[bi] as number) ? j : bi), 0)
  const out: FeltColour[] = []
  for (let k = steps.length - 1; k >= 0; k--) {
    out.push(felt((steps[k] as Candidate[])[i] as Candidate, targets[k] as Feeling))
    if (k > 0) i = (back[k - 1] as number[])[i] as number
  }
  return out.reverse()
}

/** Keep a path a link can carry: 2 to 4 stations, each scale within ±3.5, rounded to 0.1. */
export function cleanPath(v: unknown): Station[] | undefined {
  if (!Array.isArray(v)) return undefined
  const out: Station[] = []
  for (const s of v.slice(0, 4)) {
    if (!Array.isArray(s) || s.length !== 3 || !s.every((x) => typeof x === 'number' && Number.isFinite(x))) return undefined
    const r = (x: number) => Math.round(clamp(x, -3.5, 3.5) * 10) / 10
    out.push([r(s[0] as number), r(s[1] as number), r(s[2] as number)])
  }
  // A path needs two stations; one would give n copies of the same colour.
  return out.length >= 2 ? out : undefined
}
