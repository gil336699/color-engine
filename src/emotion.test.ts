import { describe, expect, it } from 'vitest'
import { colourEmotion, feelingWords, paletteFeeling } from './emotion'
import { labD65ToOklab, oklabToOklch, parseHex, rgbToLabD65, rgbToOklch } from './spaces'
import type { Lab } from './types'

// Test vectors from research note 08, section 3: CIELAB (D65 white) inputs, the 2018 models' outputs.
const VECTORS: [string, Lab, number, number, number][] = [
  ['vivid red (Ou 2004 colour 1)', [45.9, 61.7, 29.1], 2.611, 0.587, 2.603],
  ['blue (colour 4)', [49.6, -8.9, -33.2], -2.779, 0.328, -0.411],
  ['mid grey', [43.2, 0.3, 0.2], -0.871, 0.776, -2.634],
]

describe('colour emotion (Ou et al. 2018)', () => {
  it.each(VECTORS)('%s', (_, lab, warm, heavy, active) => {
    const f = colourEmotion(lab)
    expect(f.warm).toBeCloseTo(warm, 2)
    expect(f.heavy).toBeCloseTo(heavy, 2)
    expect(f.active).toBeCloseTo(active, 2)
  })
  it('sRGB colours, through CIELAB with the D65 white (note 08, 3.4)', () => {
    const f = (h: string) => colourEmotion(rgbToLabD65(parseHex(h)!))
    expect(f('#ff0000').warm).toBeCloseTo(4.46, 1)
    expect(f('#ff0000').active).toBeCloseTo(5.14, 1)
    expect(f('#0000ff').warm).toBeCloseTo(-2.68, 1)
    expect(f('#808080').warm).toBeCloseTo(-0.89, 2)
    expect(f('#808080').active).toBeCloseTo(-2.73, 1)
    expect(f('#000000').heavy).toBeCloseTo(3.8, 6)
  })
  it('a palette feels like the mean of its colours (red + blue pair, note 08, 3.3)', () => {
    const p = paletteFeeling(([[45.9, 61.7, 29.1], [49.6, -8.9, -33.2]] as Lab[]).map((l) => oklabToOklch(labD65ToOklab(l))))
    expect(p.warm).toBeCloseTo(-0.084, 2)
    expect(p.heavy).toBeCloseTo(0.457, 2)
    expect(p.active).toBeCloseTo(1.096, 2)
    expect(p.colors.length).toBe(2)
  })
  it('flags colours past the tested chroma and a wide chroma spread', () => {
    const p = paletteFeeling(['#0000ff', '#808080'].map((h) => rgbToOklch(parseHex(h)!)))
    expect(p.beyond).toBe(1)
    expect(p.chromaSpread).toBeGreaterThan(100)
    expect(feelingWords({ warm: 1, heavy: -1, active: 0 })).toEqual({ warm: 'warm', heavy: 'light', active: 'neither active nor passive' })
  })
})
