import { describe, expect, it } from 'vitest'
import { harmonyErrorNote, harmonyTestNote, harmonyWords, ouLuo2006, ouUniversal2018, paletteHarmony, pairHarmony } from './harmony'
import { labD65ToOklab, oklabToLabD65, oklabToOklch, parseHex, rgbToLabD65, rgbToOklch } from './spaces'
import type { Lab } from './types'

// Test vectors from research note 07, section 9: CIELAB inputs (D65 white), CH (Ou & Luo 2006) and CHU (Ou et al. 2018).
// The first pair is worked by hand in the note; the others come from the 2006 paper's own colours (Table I, p. 194).
const VECTORS: [string, Lab, Lab, number, number][] = [
  ['pale blue + dark blue', [80.6, -1.9, -24.3], [35.0, -1.4, -24.1], 0.8667, 0.8664],
  ['vivid red + vivid cyan', [35.0, 46.4, 23.2], [34.6, -17.8, -8.9], -0.9607, -1.3538],
  ['vivid yellow + vivid blue', [79.2, 2.6, 61.3], [35.8, -2.4, -33.4], -0.0402, -0.5819],
  ['pale yellow + dark yellow', [79.4, 1.4, 25.2], [34.0, 1.1, 24.3], 0.4284, 0.8503],
  ['white + black (measured)', [100.0, -0.1, 0.3], [2.3, -0.1, -0.4], 0.566, 0.8276],
  ['light greyish blue + white', [80.0, -0.9, -12.0], [100.0, -0.1, 0.3], 1.3648, 1.2812],
  ['vivid red + dark yellow', [35.0, 46.4, 23.2], [34.0, 1.1, 24.3], -1.159, -1.0625],
  ['dull green + dull purple', [56.6, -19.5, 12.6], [57.3, 19.3, -12.3], -0.6364, -0.75],
  ['pale red + pale cyan', [79.8, 21.9, 10.9], [80.0, -13.3, -5.9], 0.0235, -0.109],
  ['greyish orange + dark greyish orange', [56.6, 6.2, 11.1], [34.1, 6.1, 10.7], 0.1482, 0.5265],
]

describe('harmony models (Ou & Luo 2006; Ou et al. 2018)', () => {
  it.each(VECTORS)('%s matches the papers to ±0.0005', (_, a, b, ch, chu) => {
    expect(Math.abs(ouLuo2006(a, b).score - ch)).toBeLessThan(0.0005)
    expect(Math.abs(ouUniversal2018(a, b).score - chu)).toBeLessThan(0.0005)
    // A pair scores the same either way round.
    expect(ouUniversal2018(b, a).score).toBeCloseTo(ouUniversal2018(a, b).score, 12)
  })
  it('the hand-worked terms of the first pair', () => {
    const a: Lab = [80.6, -1.9, -24.3], b: Lab = [35.0, -1.4, -24.1]
    const u = ouUniversal2018(a, b), o = ouLuo2006(a, b)
    expect(u.hue).toBeCloseTo(0.4143, 3)
    expect(u.chroma).toBeCloseTo(0.2389, 3)
    expect(u.step).toBeCloseTo(0.3606, 3)
    expect(u.light).toBeCloseTo(-0.1474, 3)
    expect(o.HC).toBeCloseTo(0.385, 3)
    expect(o.HL).toBeCloseTo(0.3089, 3)
    expect(o.HH).toBeCloseTo(0.1728, 3)
  })
  it('hex inputs use CIELAB with the D65 white (note 07, 9.4)', () => {
    const lab = (h: string) => rgbToLabD65(parseHex(h)!)
    const [L, a, b] = lab('#1f3b73')
    expect(L).toBeCloseTo(25.734, 2)
    expect(a).toBeCloseTo(10.208, 2)
    expect(b).toBeCloseTo(-35.401, 2)
    expect(Math.abs(pairHarmony(lab('#ffffff'), lab('#000000'), 'ou2006') - 0.546)).toBeLessThan(0.002)
    expect(Math.abs(pairHarmony(lab('#ffffff'), lab('#000000'), 'ou2018') - 0.8318)).toBeLessThan(0.002)
    expect(Math.abs(pairHarmony(lab('#f5e6c8'), lab('#d9c29b'), 'ou2006') - 1.434)).toBeLessThan(0.002)
    expect(Math.abs(pairHarmony(lab('#ff7f0e'), lab('#1f77b4'), 'ou2018') - -1.0374)).toBeLessThan(0.002)
  })
  it('a palette is the mean of its pairs, with its weakest pair (three blues and five colours, note 07, 9.5)', () => {
    const fromLab = (l: Lab) => oklabToOklch(labD65ToOklab(l))
    const labs: Lab[] = [[80.6, -1.9, -24.3], [57.6, -2.0, -24.4], [35.0, -1.4, -24.1]]
    const blues = paletteHarmony(labs.map(fromLab), 'ou2006')
    expect(blues.mean).toBeCloseTo(0.9147, 3)
    expect(blues.worst.pair).toEqual([1, 2])
    expect(blues.tested).toBe(true)
    const five = paletteHarmony(['#264653', '#2a9d8f', '#e9c46a', '#f4a261', '#e76f51'].map((h) => rgbToOklch(parseHex(h)!)))
    expect(five.mean).toBeCloseTo(-0.3943, 2)
    expect(five.worst.pair).toEqual([1, 4])
    expect(five.pairs).toBe(10)
    expect(five.tested).toBe(false)
  })
  it('averaging was tested only with the 2006 model, up to three colours; the 2018 model only on pairs (Ou et al. 2011)', () => {
    const fromLab = (l: Lab) => oklabToOklch(labD65ToOklab(l))
    const three = ([[80.6, -1.9, -24.3], [57.6, -2.0, -24.4], [35.0, -1.4, -24.1]] as Lab[]).map(fromLab)
    expect(paletteHarmony(three, 'ou2006').tested).toBe(true)
    expect(paletteHarmony(three, 'ou2018').tested).toBe(false)
    expect(paletteHarmony(three.slice(0, 2), 'ou2018').tested).toBe(true)
    expect(paletteHarmony([...three, three[0]!], 'ou2006').tested).toBe(false)
    expect(harmonyTestNote('ou2018', 3)).toContain('only with the 2006 model')
    expect(harmonyTestNote('ou2006', 4)).toContain('up to three colours')
    expect(harmonyTestNote('ou2006', 3)).toBe('')
    expect(harmonyTestNote('ou2018', 2)).toBe('')
    expect(harmonyErrorNote('ou2018')).toContain('2006 model')
    expect(harmonyErrorNote('ou2006')).not.toContain('2006')
  })
  it('D65 Lab round trips through OKLab', () => {
    const back = oklabToLabD65(labD65ToOklab([57.6, -2.0, -24.4]))
    expect(back[0]).toBeCloseTo(57.6, 9)
    expect(back[2]).toBeCloseTo(-24.4, 9)
  })
  it('words follow the bands', () => {
    expect(harmonyWords(-0.9)).toBe('clearly disharmonious')
    expect(harmonyWords(0)).toBe('neutral')
    expect(harmonyWords(0.9)).toBe('clearly harmonious')
  })
})
