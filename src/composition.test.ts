import { describe, expect, it } from 'vitest'
import { byDominance, dominanceOrder, goldenSplit, moveBorder, normalShares, RATIO_PRESETS, ratioPreset, roundShares, sharesLabel, sixtyThirtyTen, solveWeights } from './composition'
import { valueOf } from './spaces'
import type { Oklch } from './types'

const pal: Oklch[] = [
  { l: 0.9, c: 0.02, h: 90 }, // calm light
  { l: 0.6, c: 0.18, h: 30 }, // the most vivid: the accent
  { l: 0.4, c: 0.08, h: 250 },
]

describe('composition ratio', () => {
  it('golden split: three colours give 61.8 · 23.6 · 14.6, and any count adds up to 1', () => {
    const g = goldenSplit(3)
    expect(g[0]).toBeCloseTo(0.618, 3)
    expect(g[1]).toBeCloseTo(0.236, 3)
    expect(g[2]).toBeCloseTo(0.146, 3)
    for (const n of [1, 2, 5, 8, 12]) expect(goldenSplit(n).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12)
    // Many colours: no colour vanishes (12 colours used to give six 0 % shares).
    for (const n of [8, 12]) expect(Math.min(...goldenSplit(n))).toBeGreaterThanOrEqual(0.02 - 1e-12)
    expect(Math.min(...roundShares(goldenSplit(12)))).toBeGreaterThanOrEqual(2)
  })
  it('60 · 30 · 10 spreads the middle share over the supporting colours', () => {
    expect(sixtyThirtyTen(3)).toEqual([0.6, 0.3, 0.1])
    expect(sixtyThirtyTen(5).map((v) => Math.round(v * 100))).toEqual([60, 10, 10, 10, 10])
  })
  it('the calmest colour leads and the most vivid is the accent', () => {
    expect(dominanceOrder(pal)).toEqual([0, 2, 1])
    expect(byDominance(pal, [0.6, 0.3, 0.1])).toEqual([0.6, 0.1, 0.3])
  })
  it('light balance gives light colours less room than dark ones', () => {
    const s = ratioPreset('balance')!.make(pal)
    expect(s[0]!).toBeLessThan(s[2]!)
    expect(valueOf(pal[0]!)).toBeGreaterThan(valueOf(pal[2]!))
  })
  it('every uneven preset is labelled tradition, and every preset adds up to 1', () => {
    for (const p of RATIO_PRESETS) {
      expect(p.grade).toBe(p.id === 'equal' ? 'maths' : 'tradition')
      expect(p.make(pal).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12)
    }
  })
  it('rounded shares always add up to 100, so a bar and its caption agree', () => {
    expect(roundShares(goldenSplit(8)).reduce((a, b) => a + b, 0)).toBe(100)
    expect(roundShares([1, 1, 1])).toEqual([34, 33, 33])
    // 14.6 rounds to 15 alone, but to 14 when the rest must still make 100.
    expect(sharesLabel([0.0549, 0.0897, 0.0897, 0.1459, 0.0897, 0.1459, 0.1459, 0.2383])).toBe('5 · 9 · 9 · 15 · 9 · 15 · 14 · 24')
  })
  it('normalShares drops bad values and falls back to equal shares', () => {
    expect(normalShares([2, 2])).toEqual([0.5, 0.5])
    expect(normalShares([NaN, -1, 0])).toEqual([1 / 3, 1 / 3, 1 / 3])
    expect(normalShares([1], 3)).toEqual([1, 0, 0])
  })
  it('moving a border changes only its two neighbours and never empties one', () => {
    const s = moveBorder([0.6, 0.3, 0.1], 0, 0.5)
    expect(s[0]).toBeCloseTo(0.5, 12); expect(s[1]).toBeCloseTo(0.4, 12); expect(s[2]).toBeCloseTo(0.1, 12)
    const far = moveBorder([0.6, 0.3, 0.1], 1, 2)
    expect(far[2]).toBeCloseTo(0.01, 12)
    expect(far[0]).toBeCloseTo(0.6, 12)
  })
  it('weights give each seed its target share of the samples', () => {
    const seeds = [[0, 0], [1, 0], [0, 1]]
    const samples: number[][] = []
    for (let i = 0; i <= 40; i++) for (let j = 0; j <= 40; j++) samples.push([i / 40, j / 40])
    const r = solveWeights(seeds, samples, [0.6, 0.3, 0.1])
    expect(r.worst).toBeLessThan(0.01)
    expect(r.got[0]).toBeCloseTo(0.6, 1)
    expect(r.got[2]).toBeCloseTo(0.1, 1)
    // Reported shares are the shares of the weights returned.
    const count = [0, 0, 0]
    for (const x of samples) {
      let bi = 0, bd = Infinity
      seeds.forEach((p, i) => { const d = (x[0]! - p[0]!) ** 2 + (x[1]! - p[1]!) ** 2 - r.w[i]!; if (d < bd) { bd = d; bi = i } })
      count[bi]!++
    }
    expect(count.map((c) => c / samples.length)).toEqual(r.got)
  })
})
