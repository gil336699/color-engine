import { describe, expect, it } from 'vitest'
import { applyCurves, cleanCurves, curveOrder, curvePlaces, CURVE_CHANNELS, CURVE_LAWS, curveSteps, curveValues, hasCurves, NO_CURVES, PHI, smallestValueStep, wheelAngle, wheelHue, type Curve, type Curves } from './curves'
import { cMax } from './gamut'
import { parseHex, rgbToOklch, valueOf } from './spaces'

const base = ['#f1ab5a', '#ef8e07', '#e18b30', '#a8814d', '#654a34', '#1d1301'].map((h) => rgbToOklch(parseHex(h)!))
const shares = [0.05, 0.03, 0.02, 0.19, 0.38, 0.33]
const on = (p: { [K in keyof Curves]?: Partial<Curves[K]> }): Curves => ({ value: { ...NO_CURVES.value, ...p.value }, hue: { ...NO_CURVES.hue, ...p.hue }, chroma: { ...NO_CURVES.chroma, ...p.chroma }, share: { ...NO_CURVES.share, ...p.share } })
const vals = (list: readonly { l: number; c: number; h: number }[]) => curveOrder(base).map((i) => valueOf(list[i]!))
const steps = (v: number[]) => v.slice(1).map((x, i) => v[i]! - x)

describe('curves give the palette back', () => {
  it('with no curve, and with every law at strength 0', () => {
    expect(applyCurves(base, shares, NO_CURVES)).toEqual({ colors: base, shares })
    for (const k of CURVE_CHANNELS) for (const law of CURVE_LAWS[k]) {
      const c = on({ [k]: { law, amt: 0 } })
      expect(hasCurves(c), `${k} ${law}`).toBe(false)
      expect(applyCurves(base, shares, c), `${k} ${law}`).toEqual({ colors: base, shares })
    }
  })
  it('never changes the colours it was given', () => {
    const copy = structuredClone(base)
    applyCurves(base, shares, on({ value: { law: 'fib' }, hue: { law: 'golden' }, chroma: { law: 'exp' }, share: { law: 'exp' } }))
    expect(base).toEqual(copy)
  })
})
describe('value curves', () => {
  const run = (v: Partial<Curve>) => vals(applyCurves(base, shares, on({ value: v })).colors)
  it('land on their values within half a step', () => {
    for (const law of ['same', 'even', 'light', 'grow', 'exp', 'fib', 'wave'] as const) {
      const c = on({ value: { law } }), want = curveValues(c.value, 6)
      run({ law }).forEach((v, i) => expect(Math.abs(v - want[i]!), `${law} ${i}`).toBeLessThan(0.5))
    }
  })
  it('even: equal steps; exponential: each step k times the last; Fibonacci: the sum of the two before', () => {
    const e = steps(curveValues(on({ value: { law: 'even' } }).value, 6)); e.forEach((x) => expect(x).toBeCloseTo(e[0]!, 9))
    const x = steps(curveValues(on({ value: { law: 'exp', k: 2 } }).value, 6)); for (let i = 1; i < x.length; i++) expect(x[i]! / x[i - 1]!).toBeCloseTo(2, 9)
    const f = steps(curveValues(on({ value: { law: 'fib' } }).value, 8)); for (let i = 2; i < f.length; i++) expect(f[i]!).toBeCloseTo(f[i - 1]! + f[i - 2]!, 9)
    const long = curveSteps('fib', 20); expect(long[19]! / long[18]!).toBeCloseTo(PHI, 6)
  })
  it('water depth: every step keeps the same fraction of the light', () => {
    const y = curveValues(on({ value: { law: 'light' } }).value, 7).map((v) => (v > 8 ? ((v + 16) / 116) ** 3 : v / 903.3))
    const r = y.slice(1).map((q, i) => q / y[i]!); r.forEach((q) => expect(q).toBeCloseTo(r[0]!, 9))
  })
  it('turned round, the small steps are at the other end', () => {
    const p = curvePlaces('exp', 6, 2), q = curvePlaces('exp', 6, 2, true)
    expect(p[1]!).toBeLessThan(0.1); expect(1 - q[4]!).toBeCloseTo(p[1]!, 9); expect([q[0], q[5]]).toEqual([0, 1])
  })
  it('keeps the order, light to dark, whatever came before', () => {
    // Level then Even steps used to shuffle the colours: from one base it cannot.
    const v = run({ law: 'even' }); steps(v).forEach((d) => expect(d).toBeGreaterThan(0))
  })
  it('knows the smallest step', () => { expect(smallestValueStep(applyCurves(base, null, on({ value: { law: 'even', from: 90, to: 20 } })).colors)).toBeCloseTo(14, 0) })
})
describe('hue, chroma and shares', () => {
  it('golden angle turns 137.5° each time; same is one hue', () => {
    const o = curveOrder(base), g = applyCurves(base, null, on({ hue: { law: 'golden' } })).colors
    for (let j = 1; j < 5; j++) expect(((g[o[j]!]!.h - g[o[j - 1]!]!.h) % 360 + 360) % 360).toBeCloseTo(137.508, 1)
    const s = applyCurves(base, null, on({ hue: { law: 'same' } })).colors; s.forEach((p) => expect(p.h).toBeCloseTo(s[0]!.h, 6))
  })
  it('the opposite depends on the wheel, and each wheel reads back', () => {
    const at = (w: 'oklch' | 'painter' | 'screen') => wheelHue(wheelAngle(29, w) + 180, w)
    expect(at('screen')).toBeGreaterThan(185); expect(at('screen')).toBeLessThan(205) // red: cyan
    expect(at('painter')).toBeGreaterThan(130); expect(at('painter')).toBeLessThan(155) // red: green
    for (const w of ['oklch', 'painter', 'screen'] as const) for (let h = 0; h < 360; h += 15) expect(Math.abs(((wheelHue(wheelAngle(h, w), w) - h + 540) % 360) - 180), `${w} ${h}`).toBeLessThan(0.6)
  })
  it('every colour stays inside the wall', () => {
    for (const law of CURVE_LAWS.chroma) for (const hue of CURVE_LAWS.hue) for (const p of applyCurves(base, null, on({ chroma: { law, from: 1, to: 0.4 }, hue: { law: hue }, value: { law: 'even' } })).colors) expect(p.c, `${law} ${hue}`).toBeLessThanOrEqual(cMax(p.l, p.h, 'srgb') + 1e-3)
  })
  it('shares add up to 1 and keep their ranking', () => {
    for (const law of CURVE_LAWS.share) {
      const s = applyCurves(base, shares, on({ share: { law, k: 2 } })).shares!
      expect(s.reduce((a, b) => a + b, 0), law).toBeCloseTo(1, 9)
      if (law === 'exp' || law === 'even' || law === 'fib') { expect(s.indexOf(Math.max(...s)), law).toBe(4); expect(s[2], law).toBeCloseTo(Math.min(...s), 9) } // Fibonacci starts 1, 1: a tie
    }
  })
})
describe('locks, greys and small palettes', () => {
  it('a locked colour does not move, and the others go round it', () => {
    const locked = [false, true, false, false, false, false]
    const r = applyCurves(base, null, on({ value: { law: 'even' }, hue: { law: 'golden' }, chroma: { law: 'exp' } }), { locked }).colors
    expect(r[1]).toEqual(base[1]); expect(r[0]).not.toEqual(base[0])
  })
  it('greys and two colours work', () => {
    const grey = [{ l: 0.9, c: 0, h: NaN }, { l: 0.3, c: 0, h: NaN }]
    for (const k of CURVE_CHANNELS) for (const law of CURVE_LAWS[k]) for (const p of applyCurves(grey, null, on({ [k]: { law } })).colors) { expect(Number.isFinite(p.l)).toBe(true); expect(Number.isFinite(p.c)).toBe(true) }
  })
})
describe('curves from a file', () => {
  it('read back what was written, and refuse what is damaged or unknown', () => {
    const c = on({ value: { law: 'light', amt: 0.5 }, hue: { law: 'scheme', scheme: 'triad', wheel: 'painter' } })
    expect(cleanCurves(JSON.parse(JSON.stringify(c)))).toEqual(c)
    for (const bad of [null, 3, { value: { law: 'nope' } }, { value: { ...c.value, amt: 9 } }, { value: { ...c.value, k: NaN } }, { share: { ...c.share, law: 'light' } }, { hue: { ...c.hue, scheme: 'toString' } }]) expect(cleanCurves(bad)).toBeNull()
  })
})
