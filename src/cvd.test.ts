import { describe, expect, it } from 'vitest'
import { CVD_MATRICES, simulate, valueGray } from './cvd'
import { deltaEOK } from './difference'
import { parseHex, rgbToLabD65, rgbToOklab, toHex } from './spaces'

describe('colour-vision deficiency simulation', () => {
  it('every matrix row sums to 1, so white stays white', () => {
    for (const m of Object.values(CVD_MATRICES)) for (const row of m) expect(row[0] + row[1] + row[2]).toBeCloseTo(1, 4)
    for (const v of ['protan', 'deutan', 'tritan', 'achroma'] as const) {
      simulate([1, 1, 1], v).forEach((c) => expect(c).toBeCloseTo(1, 3))
      expect(simulate([0, 0, 0], v)).toEqual([0, 0, 0])
    }
  })
  it('red and green move much closer for a deuteranope', () => {
    const r = parseHex('#d9261c')!, g = parseHex('#5aa24a')!
    const normal = deltaEOK(rgbToOklab(r), rgbToOklab(g))
    const deutan = deltaEOK(rgbToOklab(simulate(r, 'deutan')), rgbToOklab(simulate(g, 'deutan')))
    expect(deutan).toBeLessThan(normal * 0.5)
  })
  it('blue and yellow stay apart for a deuteranope but not as gray', () => {
    const b = parseHex('#2b3caa')!, y = parseHex('#f2e14a')!
    expect(deltaEOK(rgbToOklab(simulate(b, 'deutan')), rgbToOklab(simulate(y, 'deutan')))).toBeGreaterThan(0.3)
  })
  it('runs on linear light: pure red for a deuteranope is (0.577, 0.577, 0), not the darker (0.293, 0.293, 0)', () => {
    const d = simulate([1, 0, 0], 'deutan')
    expect(d[0]).toBeCloseTo(0.5773, 3)
    expect(d[1]).toBeCloseTo(0.5773, 3)
    expect(d[2]).toBeCloseTo(0, 6)
  })
  it('severity 0 is normal vision; works in linear light (mid grey stays put)', () => {
    expect(simulate([0.3, 0.6, 0.2], 'protan', 0)).toEqual([0.3, 0.6, 0.2])
    simulate([0.5, 0.5, 0.5], 'deutan').forEach((c) => expect(c).toBeCloseTo(0.5, 3))
  })
  it('the squint grey keeps luminance, so the same CIELAB L* (note 09)', () => {
    const c = parseHex('#3f9a7d')!
    expect(rgbToLabD65(valueGray(c))[0]).toBeCloseTo(rgbToLabD65(c)[0], 6)
    expect(toHex(valueGray(parseHex('#ff0000')!))).toBe('#7f7f7f')
    expect(toHex(valueGray(parseHex('#0000ff')!))).toBe('#4c4c4c')
  })
})
