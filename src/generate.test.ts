import { describe, expect, it } from 'vitest'
import { valueOf } from './spaces'
import { at, C_HUE, GOLDEN_ANGLE, generate, makeSwatch, noteOfHue, ruleNote, valuesOf, type Recipe } from './generate'
import { inGamut } from './gamut'
import { contrastRatio } from './contrast'
import { simulate } from './cvd'
import { deltaEOK } from './difference'
import { parseHex, rgbToOklab } from './spaces'
import type { Swatch } from './types'

const RULES: Recipe[] = [
  { rule: 'value-plan', seed: 255, n: 5 },
  { rule: 'value-plan', seed: 9, n: 6, families: 2 },
  { rule: 'sunflower', seed: 3, n: 8 },
  { rule: 'harmony', seed: 4, n: 5, scheme: 'triad' },
  { rule: 'data', seed: 5, n: 6, data: 'categorical' },
  { rule: 'data', seed: 6, n: 7, data: 'sequential' },
  { rule: 'data', seed: 7, n: 7, data: 'diverging' },
  { rule: 'value-series', seed: 8, n: 9 },
  { rule: 'accent', seed: 10, n: 5 },
]
const rgb = (s: Swatch) => parseHex(s.hex)!

describe('every rule', () => {
  for (const r of RULES) {
    it(`${r.rule} ${r.data ?? r.scheme ?? ''}: same seed, same palette; in gamut; named once each`, () => {
      const a = generate(r), b = generate(r)
      expect(a.map((s) => s.hex)).toEqual(b.map((s) => s.hex))
      expect(a.length).toBe(r.n)
      for (const s of a) expect(inGamut(s.lch, 'srgb', 1e-5)).toBe(true)
      expect(new Set(a.map((s) => s.name)).size).toBe(a.length)
      expect(generate({ ...r, seed: r.seed + 1 }).map((s) => s.hex)).not.toEqual(a.map((s) => s.hex))
      expect(ruleNote(r).sentence.length).toBeGreaterThan(20)
    })
  }
  it('Display P3 palettes may go past sRGB, and keep an sRGB hex', () => {
    const p3 = generate({ rule: 'sunflower', seed: 3, n: 8, strength: 1 }, 'p3')
    expect(p3.some((s) => !inGamut(s.lch, 'srgb'))).toBe(true)
    for (const s of p3) { expect(inGamut(s.lch, 'p3', 1e-5)).toBe(true); expect(s.hex).toMatch(/^#[0-9a-f]{6}$/) }
  })
})

describe('value plan', () => {
  it('values step evenly from light to dark, in CIELAB L*', () => {
    const v = valuesOf(generate({ rule: 'value-plan', seed: 255, n: 5 }))
    const gaps = v.slice(1).map((x, i) => (v[i] as number) - x)
    for (const g of gaps) expect(g).toBeCloseTo(((95 - 22) / 4), 1)
  })
  it('stays apart for a deuteranope (value carries it)', () => {
    const p = generate({ rule: 'value-plan', seed: 255, n: 5 })
    let d = Infinity
    for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++)
      d = Math.min(d, deltaEOK(rgbToOklab(simulate(rgb(p[i]!), 'deutan')), rgbToOklab(simulate(rgb(p[j]!), 'deutan'))))
    expect(d).toBeGreaterThan(0.1)
  })
  it('hue families: 2 families give hues in 2 groups', () => {
    const p = generate({ rule: 'value-plan', seed: 11, n: 6, families: 2, hue: 40 })
    const off = p.map((s) => ((s.lch.h - 40 + 540) % 360) - 180)
    for (const o of off) expect(Math.min(Math.abs(o), Math.abs(o - GOLDEN_ANGLE))).toBeLessThan(14)
  })
})

describe('rule notes match what the rule does', () => {
  it('value plan names its hue families', () => {
    const base: Recipe = { rule: 'value-plan', seed: 1, n: 6 }
    expect(ruleNote(base).sentence).toContain('golden angle, so neighbours')
    expect(ruleNote({ ...base, families: 1 }).sentence).toContain('one hue family')
    expect(ruleNote({ ...base, families: 3 }).sentence).toContain('cycle through 3 families')
  })
  it('diverging gets its own note: the two sides look alike in grayscale', () => {
    expect(ruleNote({ rule: 'data', seed: 1, n: 7, data: 'diverging' }).sentence).toContain('light middle')
    expect(ruleNote({ rule: 'data', seed: 1, n: 7, data: 'sequential' }).sentence).toContain('order still reads')
  })
})

describe('sunflower', () => {
  it('hues turn by the golden angle', () => {
    const p = generate({ rule: 'sunflower', seed: 3, n: 6, hue: 20, strength: 0.5 })
    // Every hue is the base plus a whole number of golden-angle turns, and each number from 0 to n−1 is used once.
    const turns = p.map((s) => {
      for (let m = -5; m <= 5; m++) if (Math.abs(((s.lch.h - (20 + m * GOLDEN_ANGLE)) % 360 + 540) % 360 - 180) < 0.5) return Math.abs(m)
      return -1
    })
    expect([...turns].sort()).toEqual([0, 1, 2, 3, 4, 5])
  })
  it('with a base hue set, Shuffle still changes the palette, built from that hue', () => {
    for (const rule of ['sunflower', 'value-plan'] as const) {
      const hexes = new Set([1, 2, 3, 4, 5, 6].map((seed) => generate({ rule, seed, n: 5, hue: 250 }).map((s) => s.hex).join()))
      expect(hexes.size).toBeGreaterThan(2)
      for (const seed of [1, 2, 3]) expect(generate({ rule, seed, n: 5, hue: 250 }).some((s) => Math.abs(((s.lch.h - 250 + 540) % 360) - 180) < 1)).toBe(true)
    }
  })
})

describe('chart colours', () => {
  it('6 categorical colours a deuteranope and a protanope can tell apart (ΔEOK ≥ 0.08)', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const p = generate({ rule: 'data', data: 'categorical', seed, n: 6 })
      for (const v of ['normal', 'deutan', 'protan'] as const) {
        let d = Infinity
        for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++)
          d = Math.min(d, deltaEOK(rgbToOklab(simulate(rgb(p[i]!), v)), rgbToOklab(simulate(rgb(p[j]!), v))))
        expect(d).toBeGreaterThan(0.08)
      }
    }
  })
  it('sequential lightness falls steadily', () => {
    const v = valuesOf(generate({ rule: 'data', data: 'sequential', seed: 6, n: 7 }))
    for (let i = 1; i < v.length; i++) expect(v[i]).toBeLessThan(v[i - 1] as number)
  })
  it('diverging is lightest and calmest in the middle', () => {
    const p = generate({ rule: 'data', data: 'diverging', seed: 7, n: 7 })
    expect(p[3]!.lch.l).toBeGreaterThan(p[0]!.lch.l)
    expect(p[3]!.lch.c).toBeLessThan(0.02)
  })
})

describe('painter and designer sets', () => {
  it('value series: even values, warm light and cool shadow', () => {
    const p = generate({ rule: 'value-series', seed: 1, n: 9, hue: 150 })
    expect(p[0]!.role).toBe('Value 95')
    const d0 = ((p[0]!.lch.h - 150 + 540) % 360) - 180, d8 = ((p[8]!.lch.h - 150 + 540) % 360) - 180
    expect(d0).toBeLessThan(0) // toward orange (70°)
    expect(d8).toBeGreaterThan(0) // toward blue (265°)
  })
  it('accent set keeps its roles around a locked accent, and Calm to vivid changes it', () => {
    const first = generate({ rule: 'accent', seed: 4, n: 5 })
    const accent = first[3]!
    const again = generate({ rule: 'accent', seed: 99, n: 5 }, 'srgb', [null, null, null, accent, null])
    const opposite = ((again[2]!.lch.h - accent.lch.h + 540) % 360) - 180
    expect(Math.abs(Math.abs(opposite) - 180)).toBeLessThan(2)
    const calm = generate({ rule: 'accent', seed: 4, n: 5, strength: 0.4 })
    expect(calm[3]!.lch.c).toBeLessThan(first[3]!.lch.c * 0.6)
  })
  it('accent set: text passes AAA on the background; the accent is the loudest colour', () => {
    const p = generate({ rule: 'accent', seed: 10, n: 5 })
    expect(p.map((s) => s.role)).toEqual(['Background', 'Surface', 'Main', 'Accent', 'Text'])
    expect(contrastRatio(rgb(p[4]!), rgb(p[0]!))).toBeGreaterThan(7)
    expect(Math.max(...p.map((s) => s.lch.c))).toBe(p[3]!.lch.c)
  })
})

describe('locks', () => {
  it('locked colours stay, with their names; the rest change with the seed', () => {
    const a = generate({ rule: 'value-plan', seed: 1, n: 5 })
    const locked = [null, a[1], null, null, a[4]]
    const b = generate({ rule: 'value-plan', seed: 2, n: 5 }, 'srgb', locked)
    expect(b[1]).toEqual(a[1])
    expect(b[4]).toEqual(a[4])
    expect(b[0]!.hex).not.toBe(a[0]!.hex)
    expect(new Set(b.map((s) => s.name)).size).toBe(5)
  })
  it('makeSwatch fits a colour past the wall back inside', () => {
    const s = makeSwatch({ l: 0.5, c: 0.4, h: 264 })
    expect(s.hex).toBe('#033fff')
  })
})

describe('value targets (note 09)', () => {
  it('a vivid colour lands on its planned value, however much chroma it has', () => {
    for (const h of [0, 30, 110, 145, 200, 264, 320]) for (const v of [30, 55, 80]) {
      expect(valueOf(at(v, h, 1, 'srgb'))).toBeCloseTo(v, 1)
      expect(valueOf(at(v, h, 0.7, 'p3', (l) => 1 - l / 2))).toBeCloseTo(v, 1)
    }
  })
  it('a blue value series keeps its lights at the base hue; shadows still lean cool', () => {
    const s = generate({ rule: 'value-series', seed: 1, n: 7, hue: 264, strength: 0.7 })
    expect(s[0]!.lch.h).toBeCloseTo(264, 0)
    const warm = generate({ rule: 'value-series', seed: 1, n: 7, hue: 30, strength: 0.7 })
    expect(warm[0]!.lch.h).toBeGreaterThan(33)
    // Below 250 the warm lean turns toward cyan, not purple, so the lights lean as usual.
    const cyanward = generate({ rule: 'value-series', seed: 1, n: 7, hue: 240, strength: 0.7 })
    expect(cyanward[0]!.lch.h).toBeLessThan(237)
  })
  it('the value-series note says why a blue base keeps its lights at the base hue', () => {
    expect(ruleNote({ rule: 'value-series', seed: 1, n: 7, hue: 264 }).sentence).toContain('blue base')
    expect(ruleNote({ rule: 'value-series', seed: 1, n: 7, hue: 30 }).sentence).not.toContain('blue base')
  })
})

describe('chord', () => {
  const base = { rule: 'chord' as const, seed: 1, hue: C_HUE, strength: 0.6 }
  const hueOf = (sw: { lch: { h: number } }) => Math.round(sw.lch.h)
  it('voices a major triad from dark (root) to light, round the circle of fifths', () => {
    const p = generate({ ...base, n: 3, chord: 'major' })
    // C major on the fifths circle: C at 29°, E four fifths round (+120°), G one fifth round (+30°).
    expect(p.map(hueOf)).toEqual([29, 149, 59])
    expect(p.map((c) => c.role)).toEqual(['Root · C', 'Major 3rd · E', '5th · G'])
    const v = p.map((c) => valueOf(c.lch))
    expect(v[0]).toBeLessThan(v[1] ?? 0)
    expect(v[1]).toBeLessThan(v[2] ?? 0)
  })
  it('an inversion makes another note the bass, so the darkest colour', () => {
    const p = generate({ ...base, n: 3, chord: 'major', inversion: 1 })
    expect(p[0]?.role).toBe('Major 3rd · E')
    expect(hueOf(p[0]!)).toBe(149)
    expect(p[2]?.role).toBe('Root · C')
  })
  it('the chromatic circle puts one semitone per 30°', () => {
    const p = generate({ ...base, n: 3, chord: 'minor', circle: 'chromatic' })
    expect(p.map(hueOf)).toEqual([29, 119, 239])
    expect(p.map((c) => c.role)).toEqual(['Root · C', 'Minor 3rd · E♭', '5th · G'])
  })
  it('more colours than notes double the chord an octave up: same hue, lighter', () => {
    const p = generate({ ...base, n: 5, chord: 'major' })
    expect(hueOf(p[3]!)).toBe(hueOf(p[0]!))
    expect(valueOf(p[3]!.lch)).toBeGreaterThan(valueOf(p[0]!.lch))
    expect(p[3]?.role).toBe('Root · C (octave up)')
  })
  it('names the root from any hue, and reads the fifths circle back the same way', () => {
    expect(noteOfHue(C_HUE)).toBe(0)
    expect(noteOfHue(C_HUE + 30)).toBe(7) // one fifth round: G
    expect(noteOfHue(C_HUE + 30, 'chromatic')).toBe(1) // one semitone round: C♯
    expect(noteOfHue(C_HUE + 360 + 4)).toBe(0)
  })
  it('says hue as note name is an analogy', () => {
    expect(ruleNote({ ...base, n: 3 }).sentence).toMatch(/analogy, not a finding/)
    expect(ruleNote({ ...base, n: 3 }).grade).toBe('C')
  })
})
