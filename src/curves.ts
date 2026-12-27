// Curves: a palette read as four curves (value, hue, chroma, share), from its lightest colour to its darkest. A law says
// how the steps along a curve grow. The colours a palette starts from are never changed: the result is worked out from
// them each time, so a curve at strength 0, or taken off, gives them back exactly.
import { normalShares } from './composition'
import { cMax } from './gamut'
import { GOLDEN_ANGLE } from './generate'
import { lightnessFor, rgbToOklch, valueOf } from './spaces'
import type { Gamut, Oklch } from './types'

/**
 * own: as it was. same: every colour at one place. even: equal steps. exp: each step k times the last. fib: each step the
 * sum of the two before. light: each step keeps the same fraction of the light (Beer–Lambert, exact for one wavelength).
 * grow: small, large, small steps (an S-curve). wave: up and down. golden: hue turns 137.5° each time. scheme: hues from a
 * colour wheel's scheme.
 */
export type CurveLaw = 'own' | 'same' | 'even' | 'exp' | 'fib' | 'light' | 'grow' | 'wave' | 'golden' | 'scheme'
export type CurveChannel = 'value' | 'hue' | 'chroma' | 'share'
export type WheelKind = 'oklch' | 'painter' | 'screen'
export type WheelScheme = 'opposite' | 'neighbours' | 'triad' | 'split' | 'tetrad' | 'square'
export interface Curve {
  readonly law: CurveLaw
  /** How far toward the law: 0 as it was, 1 all the way. */
  readonly amt: number
  /** Where the curve starts (the lightest colour) and ends: value 0..100, chroma as a share of the wall 0..1, hue as degrees from the first hue. */
  readonly from: number
  readonly to: number
  /** Exponential: each step is this many times the last. Wave: half-waves per colour. */
  readonly k: number
  /** Crowd the steps at the other end. */
  readonly flip: boolean
}
export interface Curves {
  readonly value: Curve
  readonly hue: Curve & { readonly scheme: WheelScheme; readonly wheel: WheelKind }
  readonly chroma: Curve
  readonly share: Curve
}
export const CURVE_CHANNELS: readonly CurveChannel[] = ['value', 'hue', 'chroma', 'share']
/** The laws each property can follow. Light only falls through water, so 'light' is for value; an area cannot be a wave. */
export const CURVE_LAWS: Readonly<Record<CurveChannel, readonly CurveLaw[]>> = {
  value: ['own', 'same', 'even', 'light', 'grow', 'exp', 'fib', 'wave'],
  hue: ['own', 'same', 'even', 'golden', 'scheme', 'grow', 'exp', 'fib', 'wave'],
  chroma: ['own', 'same', 'even', 'grow', 'exp', 'fib', 'wave'],
  share: ['own', 'same', 'even', 'grow', 'exp', 'fib'],
}
export const WHEEL_SCHEMES: Readonly<Record<WheelScheme, readonly number[]>> = {
  opposite: [0, 180], neighbours: [0, 30, -30], triad: [0, 120, 240], split: [0, 150, 210], tetrad: [0, 60, 180, 240], square: [0, 90, 180, 270],
}
/** The golden ratio: what the steps of a Fibonacci run settle to, each over the last. */
export const PHI = (1 + Math.sqrt(5)) / 2
const flat = (from: number, to: number): Curve => ({ law: 'own', amt: 1, from, to, k: 1.6, flip: false })
export const NO_CURVES: Curves = { value: flat(92, 18), hue: { ...flat(0, 90), scheme: 'opposite', wheel: 'oklch' }, chroma: flat(0.2, 0.9), share: flat(0, 1) }
export const hasCurves = (c: Curves): boolean => CURVE_CHANNELS.some((k) => c[k].law !== 'own' && c[k].amt > 0)

/** The sizes of m steps (or, for shares, of m areas), smallest first unless the law says otherwise. */
export function curveSteps(law: CurveLaw, m: number, k = 1.6): number[] {
  const g = Array.from({ length: Math.max(0, m) }, (_, i) => (law === 'exp' ? k ** i : law === 'grow' ? Math.sin((Math.PI * (i + 0.5)) / m) : 1))
  if (law === 'fib') for (let i = 2; i < m; i++) g[i] = (g[i - 1] ?? 1) + (g[i - 2] ?? 1)
  return g
}
/** n places from 0 to 1 along a curve. */
export function curvePlaces(law: CurveLaw, n: number, k = 1.6, flip = false): number[] {
  if (n < 1) return []
  if (n === 1 || law === 'same') return Array.from({ length: n }, () => 0)
  if (law === 'wave') return Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos(Math.PI * i * k)).map((x) => (flip ? 1 - x : x))
  const g = curveSteps(law, n - 1, k), sum = g.reduce((a, b) => a + b, 0)
  let t = 0
  const p = [0, ...g.map((x) => (t += x) / sum)]
  p[n - 1] = 1
  return flip ? p.map((x) => 1 - x).reverse() : p
}
const lightOf = (v: number) => (v > 8 ? ((v + 16) / 116) ** 3 : v / 903.3)
const valueOfLight = (y: number) => (y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y)
/** The values a curve gives n colours, from the first to the last. */
export function curveValues(c: Curve, n: number): number[] {
  if (c.law === 'light') {
    // A floor just above black: a fixed fraction of the light never reaches none.
    const a = lightOf(Math.max(1, c.from)), b = lightOf(Math.max(1, c.to))
    return Array.from({ length: n }, (_, i) => valueOfLight(a * (b / a) ** (n < 2 ? 0 : i / (n - 1))))
  }
  return curvePlaces(c.law, n, c.k, c.flip).map((p) => c.from + (c.to - c.from) * p)
}

// ---- Wheels: the same turn lands on different hues on a painter's, a screen's and the OKLCH wheel ----
const wrap = (h: number) => ((h % 360) + 360) % 360
/** Painter's red–yellow–blue wheel to a screen (HSV) wheel, degrees. */
const RYB: readonly (readonly [number, number])[] = [[0, 0], [60, 30], [120, 58], [180, 120], [240, 225], [300, 280], [360, 360]]
let SCREEN: (readonly [number, number])[] | null = null
/** Screen (HSV) hue to OKLCH hue, from the pure screen hues, kept rising. */
function screenTable() {
  if (SCREEN) return SCREEN
  const out: [number, number][] = []
  let last = -Infinity
  for (let h = 0; h <= 360; h += 10) {
    const f = (n: number) => { const k = (n + h / 60) % 6; return 1 - Math.max(0, Math.min(k, 4 - k, 1)) }
    let o = rgbToOklch([f(5), f(3), f(1)]).h
    while (o < last - 180) o += 360
    last = Math.max(last + 0.01, o)
    out.push([h, last])
  }
  out[out.length - 1] = [360, (out[0]?.[1] ?? 0) + 360]
  SCREEN = out
  return out
}
function lerpTable(t: readonly (readonly [number, number])[], x: number, from: 0 | 1): number {
  const to = from === 0 ? 1 : 0
  for (let i = 1; i < t.length; i++) {
    const a = t[i - 1]!, b = t[i]!
    if (x <= b[from]) return a[to] + ((x - a[from]) / (b[from] - a[from] || 1)) * (b[to] - a[to])
  }
  return t[t.length - 1]?.[to] ?? 0
}
/** An OKLCH hue as an angle on a wheel. */
export function wheelAngle(hue: number, wheel: WheelKind): number {
  if (wheel === 'oklch') return wrap(hue)
  const t = screenTable(), h0 = t[0]?.[1] ?? 0
  const screen = lerpTable(t, h0 + wrap(hue - h0), 1)
  return wheel === 'screen' ? wrap(screen) : wrap(lerpTable(RYB, wrap(screen), 1))
}
/** The OKLCH hue at an angle on a wheel. */
export function wheelHue(angle: number, wheel: WheelKind): number {
  if (wheel === 'oklch') return wrap(angle)
  return wrap(lerpTable(screenTable(), wheel === 'screen' ? wrap(angle) : lerpTable(RYB, wrap(angle), 0), 0))
}

export interface CurveOptions {
  readonly gamut?: Gamut
  /** The most chroma at a lightness and hue (the press, when printing); the gamut's wall when missing. */
  readonly wall?: (l: number, h: number) => number
  /** Colours that must not move. They keep their place in the order. */
  readonly locked?: readonly boolean[]
}
/** The order the curves run in: lightest first; equal values keep their order in the palette. */
export function curveOrder(colors: readonly Oklch[]): number[] {
  const v = colors.map(valueOf)
  return colors.map((_, i) => i).sort((a, b) => (v[b] ?? 0) - (v[a] ?? 0) || a - b)
}
const shortWay = (a: number, b: number) => ((((b - a) % 360) + 540) % 360) - 180

/** The palette with its curves on. Colours keep their places in the list. `shares` null stays null while share is as it was. */
export function applyCurves(base: readonly Oklch[], shares: readonly number[] | null, c: Curves, o: CurveOptions = {}): { colors: Oklch[]; shares: number[] | null } {
  const n = base.length, colors = [...base], gamut = o.gamut ?? 'srgb'
  const wallAt = o.wall ?? ((l: number, h: number) => cMax(l, h, gamut))
  const order = curveOrder(base)
  const on = (k: CurveChannel) => c[k].law !== 'own' && c[k].amt > 0
  const h0 = order.map((i) => base[i]!).find((p) => Number.isFinite(p.h) && p.c > 0.01)?.h ?? 0
  if (on('value') || on('hue') || on('chroma')) {
    const v0 = base.map(valueOf)
    const vs = curveValues(c.value, n), hs = curvePlaces(c.hue.law, n, c.hue.k, c.hue.flip), cs = curvePlaces(c.chroma.law, n, c.chroma.k, c.chroma.flip)
    const offs = WHEEL_SCHEMES[c.hue.scheme], a0 = wheelAngle(h0, c.hue.wheel)
    order.forEach((i, j) => {
      const p = base[i]!
      if (o.locked?.[i]) return
      const h1 = Number.isFinite(p.h) ? p.h : h0
      let h = h1
      if (on('hue')) {
        const to = c.hue.law === 'golden' ? h0 + j * GOLDEN_ANGLE : c.hue.law === 'same' ? h0 : c.hue.law === 'scheme' ? wheelHue(a0 + (offs[j % offs.length] ?? 0), c.hue.wheel) : h0 + c.hue.from + (c.hue.to - c.hue.from) * (hs[j] ?? 0)
        h = wrap(h1 + shortWay(h1, to) * Math.min(1, c.hue.amt))
      }
      const v = on('value') ? v0[i]! + (vs[j]! - v0[i]!) * Math.min(1, c.value.amt) : v0[i]!
      let l = p.l, ch = p.c
      // Value depends a little on chroma, and the wall on value: a few rounds settle both.
      for (let k = 0; k < 5; k++) {
        l = lightnessFor({ l, c: ch, h }, v)
        const wall = Math.max(0, wallAt(l, h))
        const want = on('chroma') ? p.c + (wall * (c.chroma.from + (c.chroma.to - c.chroma.from) * (cs[j] ?? 0)) - p.c) * Math.min(1, c.chroma.amt) : p.c
        ch = Math.min(want, wall)
      }
      colors[i] = { l, c: ch, h: ch < 1e-4 && !Number.isFinite(p.h) ? NaN : h }
    })
  }
  if (!on('share')) return { colors, shares: shares ? [...shares] : null }
  // Shares keep their ranking: the biggest colour stays the biggest, whatever the law.
  const s0 = shares ? normalShares(shares) : base.map(() => 1 / Math.max(1, n))
  const rank = s0.map((_, i) => i).sort((a, b) => s0[a]! - s0[b]! || a - b)
  const g = c.share.law === 'even' ? rank.map((_, j) => j + 1) : curveSteps(c.share.law, n, c.share.k), sum = g.reduce((a, b) => a + b, 0)
  const next = [...s0]
  rank.forEach((i, j) => { next[i] = s0[i]! + (g[j]! / sum - s0[i]!) * Math.min(1, c.share.amt) })
  return { colors, shares: normalShares(next) }
}

/** The smallest value step between neighbours, light to dark. */
export function smallestValueStep(colors: readonly Oklch[]): number {
  const v = colors.map(valueOf).sort((a, b) => a - b)
  return v.length < 2 ? Infinity : Math.min(...v.slice(1).map((x, i) => x - v[i]!))
}

// ---- Reading curves back from a file or link ----
const num = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
/** Curves from outside, checked field by field; null when any is not one this version knows. */
export function cleanCurves(raw: unknown): Curves | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const one = (k: CurveChannel): Curve | null => {
    const x = o[k]
    if (x === undefined) return NO_CURVES[k]
    if (!x || typeof x !== 'object') return null
    const q = x as Record<string, unknown>, lim = k === 'value' ? [0, 100] : k === 'hue' ? [-720, 720] : [0, 1]
    if (!CURVE_LAWS[k].includes(q.law as CurveLaw) || !num(q.amt, 0, 1) || !num(q.from, lim[0]!, lim[1]!) || !num(q.to, lim[0]!, lim[1]!) || !num(q.k, 0.1, 6) || typeof q.flip !== 'boolean') return null
    return { law: q.law as CurveLaw, amt: q.amt, from: q.from, to: q.to, k: q.k, flip: q.flip }
  }
  const value = one('value'), hue = one('hue'), chroma = one('chroma'), share = one('share')
  if (!value || !hue || !chroma || !share) return null
  const h = (o.hue ?? NO_CURVES.hue) as Record<string, unknown>
  if (!Object.hasOwn(WHEEL_SCHEMES, String(h.scheme)) || !['oklch', 'painter', 'screen'].includes(String(h.wheel))) return null
  return { value, hue: { ...hue, scheme: h.scheme as WheelScheme, wheel: h.wheel as WheelKind }, chroma, share }
}
