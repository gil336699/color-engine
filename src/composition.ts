// Composition ratio: how much of the picture each colour gets. In practice this matters as much as which colours:
// the same five colours read as calm or loud depending on their shares. Every app that shows a palette can carry shares.
// The uneven presets are designers' and painters' traditions, labelled so: no lab study shows one ratio is best.
import { valueOf } from './spaces'
import type { Oklch } from './types'

/** Fractions of the whole, one per colour, adding up to 1. */
export type Shares = readonly number[]

export type RatioId = 'equal' | '603010' | 'golden' | 'balance'

export interface RatioPreset {
  readonly id: RatioId
  readonly label: string
  /** What the preset does, and its standing (all uneven ones are tradition). */
  readonly note: string
  readonly grade: 'maths' | 'tradition'
  /** Shares for these colours, in the palette's own order. */
  readonly make: (colors: readonly Oklch[]) => number[]
}

const PHI = (1 + Math.sqrt(5)) / 2

/** Shares scaled to add up to 1. Bad entries (negative, not a number) count as 0; all-zero gives equal shares. */
export function normalShares(s: readonly number[], n = s.length): number[] {
  const v = Array.from({ length: n }, (_, i) => { const x = s[i]; return typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : 0 })
  const t = v.reduce((a, b) => a + b, 0)
  return t > 0 ? v.map((x) => x / t) : v.map(() => (n ? 1 / n : 0))
}

export const equalShares = (n: number): number[] => Array.from({ length: n }, () => 1 / Math.max(1, n))

/** Colours from most to least dominant: the one with the least chroma leads, the most vivid is the accent. */
export function dominanceOrder(colors: readonly Oklch[]): number[] {
  return colors.map((c, i) => ({ i, c: c.c })).sort((a, b) => a.c - b.c || a.i - b.i).map((o) => o.i)
}

/** 60 · 30 · 10 for three, and the same idea for more: one dominant, a supporting group, a small accent. */
export function sixtyThirtyTen(n: number): number[] {
  if (n <= 0) return []
  if (n === 1) return [1]
  if (n === 2) return [0.7, 0.3]
  const mid = n - 2
  return [0.6, ...Array.from({ length: mid }, () => 0.3 / mid), 0.1]
}

/** The smallest share a preset gives a colour: 2 %, so every colour can still be seen, painted and saved. */
export const SHARE_FLOOR = 0.02

/** Lifts shares under the floor to it and takes the difference from the others in proportion; still adds to 1. */
export function withFloor(shares: readonly number[], floor = SHARE_FLOOR): number[] {
  const n = shares.length
  if (n === 0) return []
  const f = Math.min(floor, 1 / n)
  const out = normalShares(shares)
  const low = new Set<number>()
  for (let pass = 0; pass < n; pass++) {
    out.forEach((v, i) => { if (v < f) low.add(i) })
    const free = 1 - f * low.size
    const rest = out.reduce((a, v, i) => (low.has(i) ? a : a + v), 0)
    let again = false
    out.forEach((v, i) => { if (low.has(i)) out[i] = f; else { out[i] = rest > 0 ? (v / rest) * free : free / (n - low.size); if ((out[i] as number) < f - 1e-12) again = true } })
    if (!again) break
  }
  return out
}

/**
 * Recursive golden split: the whole splits into 0.618 and 0.382, the smaller part splits the same way, and so on.
 * For three colours this gives 61.8 · 23.6 · 14.6, since φ⁻¹ + φ⁻³ + φ⁻⁴ = 1. With many colours the last parts get
 * tiny (φ⁻²² for 12), so every share is lifted to at least 2 %.
 */
export function goldenSplit(n: number): number[] {
  if (n <= 0) return []
  const out: number[] = []
  let rest = 1
  for (let i = 0; i < n - 1; i++) { out.push(rest / PHI); rest -= rest / PHI }
  out.push(rest)
  return withFloor(out)
}

/** Hands ranked shares out by dominance: the k-th share goes to the k-th most dominant colour. */
export function byDominance(colors: readonly Oklch[], ranked: readonly number[]): number[] {
  const out = new Array<number>(colors.length).fill(0)
  dominanceOrder(colors).forEach((idx, k) => { out[idx] = ranked[k] ?? 0 })
  return out
}

export const RATIO_PRESETS: readonly RatioPreset[] = [
  { id: 'equal', label: 'Equal', grade: 'maths', make: (c) => equalShares(c.length), note: 'Every colour gets the same room. Designers find it often looks busy, because nothing leads.' },
  {
    id: '603010', label: '60 · 30 · 10', grade: 'tradition', make: (c) => byDominance(c, sixtyThirtyTen(c.length)),
    note: 'A designers’ rule of thumb, not a lab finding: the calmest colour leads and the most vivid is a small accent.',
  },
  {
    id: 'golden', label: 'Golden split', grade: 'tradition', make: (c) => byDominance(c, goldenSplit(c.length)),
    note: 'Split the whole by the golden ratio, then split the smaller part again. Tradition: no study shows it beats other uneven ratios.',
  },
  {
    id: 'balance', label: 'Balanced by lightness', grade: 'tradition',
    make: (c) => normalShares(c.map((x) => 1 / Math.max(12, valueOf(x)))),
    note: 'Light colours get less room and dark ones more, so light and dark balance. Itten’s rule, after Goethe’s light values for pure hues (yellow 9, violet 3); the app uses value in their place. Tradition.',
  },
]

export const ratioPreset = (id: string): RatioPreset | undefined => RATIO_PRESETS.find((r) => r.id === id)

/** Whole percentages that add up to 100 (largest remainder), so every place that shows a share agrees. */
export function roundShares(s: Shares): number[] {
  if (!s.length) return []
  const raw = normalShares(s).map((v) => v * 100)
  const fl = raw.map(Math.floor)
  let left = 100 - fl.reduce((a, b) => a + b, 0)
  const order = raw.map((v, i) => ({ i, f: v - Math.floor(v) })).sort((a, b) => b.f - a.f || a.i - b.i)
  for (const o of order) { if (left <= 0) break; fl[o.i] = (fl[o.i] ?? 0) + 1; left-- }
  return fl
}

/** "60 · 30 · 10" from shares. */
export const sharesLabel = (s: Shares): string => roundShares(s).join(' · ')

/**
 * Moves the border after colour `i` to `x` (0..1 along the whole bar), keeping every other border where it is.
 * Each colour keeps at least `min` of the whole, so no colour can be dragged to nothing.
 */
export function moveBorder(s: Shares, i: number, x: number, min = 0.01): number[] {
  const v = normalShares(s)
  if (i < 0 || i >= v.length - 1) return v
  let left = 0
  for (let k = 0; k < i; k++) left += v[k] ?? 0
  const pair = (v[i] ?? 0) + (v[i + 1] ?? 0)
  const lo = left + Math.min(min, pair / 2), hi = left + pair - Math.min(min, pair / 2)
  const at = Math.min(hi, Math.max(lo, x))
  const out = [...v]
  out[i] = at - left
  out[i + 1] = pair - (at - left)
  return out
}

// ---- Weighted territories that match shares ------------------------------------------------------------------------
// A power diagram gives each sample to argmin |x − p|² − w. Raising a seed's weight grows its territory, so the weights
// are nudged until each seed owns its share of the samples: a capacity-constrained power diagram.

export interface WeightSolve {
  /** One power weight per seed. */
  readonly w: number[]
  /** The share each seed really got. */
  readonly got: number[]
  readonly iterations: number
  /** The largest gap between a target and what was got. */
  readonly worst: number
}

const dist2 = (a: readonly number[], b: readonly number[]): number => {
  let s = 0
  for (let k = 0; k < a.length; k++) { const d = (a[k] ?? 0) - (b[k] ?? 0); s += d * d }
  return s
}

/** Power weights that give each seed its target share of the samples, in any number of dimensions. */
export function solveWeights(seeds: readonly (readonly number[])[], samples: readonly (readonly number[])[], target: Shares,
  opts: { iterations?: number; tol?: number; start?: readonly number[] } = {}): WeightSolve {
  const n = seeds.length
  const iters = opts.iterations ?? 60
  const tol = opts.tol ?? 0.004
  // The mean nearest-seed distance squared sets the weight scale, so the step size is the same in any space.
  let D2 = 0
  for (let i = 0; i < n; i++) {
    let best = Infinity
    for (let j = 0; j < n; j++) if (j !== i) best = Math.min(best, dist2(seeds[i] ?? [], seeds[j] ?? []))
    D2 += Number.isFinite(best) ? best : 0
  }
  D2 = n > 1 && D2 > 0 ? D2 / n : 1
  const w = opts.start && opts.start.length === n ? [...opts.start] : new Array<number>(n).fill(0)
  const got = new Array<number>(n).fill(0)
  const tgt = normalShares(target, n)
  const m = samples.length || 1
  // Each seed has its own gain: it shrinks when that seed's error changes sign (an overshoot) and grows a little while
  // the error keeps its sign, so coarse layouts with seeds on the edge settle instead of swinging.
  const gain = new Array<number>(n).fill(2)
  const last = new Array<number>(n).fill(0)
  let worst = 1, it = 0
  // Shares move in steps as a border crosses a row of samples, so the loop can hover near the target. The best weights
  // seen are the ones returned.
  let best = { w: [...w], worst: Infinity }
  for (; it < iters; it++) {
    got.fill(0)
    for (const x of samples) {
      let bi = 0, bd = Infinity
      for (let i = 0; i < n; i++) { const d = dist2(x, seeds[i] ?? []) - (w[i] ?? 0); if (d < bd) { bd = d; bi = i } }
      got[bi] = (got[bi] ?? 0) + 1
    }
    worst = 0
    for (let i = 0; i < n; i++) {
      const a = (got[i] ?? 0) / m
      const e = (tgt[i] ?? 0) - a
      worst = Math.max(worst, Math.abs(e))
      const prev = last[i] ?? 0
      if (prev !== 0 && Math.sign(prev) !== Math.sign(e)) gain[i] = (gain[i] ?? 2) * 0.5
      else if (prev !== 0) gain[i] = Math.min(4, (gain[i] ?? 2) * 1.15)
      last[i] = e
    }
    if (worst < best.worst) best = { w: [...w], worst }
    if (worst < tol) break
    for (let i = 0; i < n; i++) w[i] = (w[i] ?? 0) + (gain[i] ?? 2) * (last[i] ?? 0) * D2
  }
  w.splice(0, n, ...best.w)
  // The shares for the final weights (the loop may have stepped them after its last count).
  got.fill(0)
  for (const x of samples) {
    let bi = 0, bd = Infinity
    for (let i = 0; i < n; i++) { const d = dist2(x, seeds[i] ?? []) - (w[i] ?? 0); if (d < bd) { bd = d; bi = i } }
    got[bi] = (got[bi] ?? 0) + 1
  }
  const share = got.map((g) => g / m)
  worst = Math.max(0, ...share.map((a, i) => Math.abs((tgt[i] ?? 0) - a)))
  return { w, got: share, iterations: it, worst }
}
