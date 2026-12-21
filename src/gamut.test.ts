import { describe, expect, it } from 'vitest'
import { cMax, cusp, fit, gamutMesh, inGamut, sliceWall } from './gamut'
import { rgbToOklch, toHex } from './spaces'

describe('cusps and walls (research notes, section 5.4, CSS matrices)', () => {
  const CUSPS: ['srgb' | 'p3', number, number, number, number][] = [
    ['srgb', 0, 0.647704, 0.262574, 0.20952],
    ['srgb', 30, 0.632284, 0.253583, 0.191512],
    ['srgb', 110, 0.967348, 0.211185, 0.152819],
    ['srgb', 150, 0.873999, 0.240697, 0.192778],
    ['srgb', 264, 0.492824, 0.28579, 0.156424],
    ['srgb', 330, 0.697294, 0.317837, 0.314],
    ['p3', 30, 0.654209, 0.293224, 0.243122],
    ['p3', 150, 0.853621, 0.327989, 0.268963],
    ['p3', 264, 0.468104, 0.321956, 0.169386],
  ]
  for (const [g, h, lc, cc, c07] of CUSPS) {
    it(`${g} hue ${h}`, () => {
      const k = cusp(h, g)
      expect(k.l).toBeCloseTo(lc, 5)
      expect(k.c).toBeCloseTo(cc, 5)
      expect(cMax(0.7, h, g)).toBeCloseTo(c07, 5)
    })
  }

  it('below the cusp the wall is a straight line to black (OKLab scales by the cube root)', () => {
    for (const h of [10, 75, 140, 200, 250, 300]) {
      const k = cusp(h)
      for (const t of [0.25, 0.5, 0.9]) expect(cMax(k.l * t, h) / (k.l * t)).toBeCloseTo(k.c / k.l, 6)
    }
  })

  it('primaries sit at their cusps (red and green)', () => {
    const red = rgbToOklch([1, 0, 0]), green = rgbToOklch([0, 1, 0])
    expect(cusp(red.h).c).toBeCloseTo(red.c, 5)
    expect(cusp(green.h).l).toBeCloseTo(green.l, 5)
  })

  it('near sRGB blue the wall is the first exit: pure blue sits in a thin sliver beyond it', () => {
    const blue = rgbToOklch([0, 0, 1])
    // The line from grey at blue's lightness and hue leaves sRGB well before the corner.
    expect(cMax(blue.l, blue.h)).toBeLessThan(blue.c - 0.03)
    // Yet blue itself is in the gamut.
    expect(inGamut(blue)).toBe(true)
  })

  it('walls are inside the gamut and just past them is not', () => {
    for (const h of [0, 60, 120, 180, 240, 300]) for (const l of [0.2, 0.5, 0.8]) {
      const c = cMax(l, h)
      expect(inGamut({ l, c: c * 0.999999, h })).toBe(true)
      expect(inGamut({ l, c: c + 1e-4, h }, 'srgb', 0)).toBe(false)
    }
  })
})

describe('gamut mapping (CSS Color 4 examples, Color.js 0.7.1)', () => {
  it('ray trace keeps lightness and hue', () => {
    expect(toHex(fit({ l: 0.7, c: 0.4, h: 30 }))).toBe('#ff6551')
    expect(toHex(fit({ l: 0.5, c: 0.4, h: 264 }))).toBe('#033fff')
    expect(toHex(fit({ l: 0.9, c: 0.3, h: 140 }))).toBe('#89ff6d')
  })
  it('MINDE matches the CSS binary search', () => {
    expect(toHex(fit({ l: 0.7, c: 0.4, h: 30 }, 'srgb', 'minde'))).toBe('#ff5843')
    expect(toHex(fit({ l: 0.5, c: 0.4, h: 264 }, 'srgb', 'minde'))).toBe('#0033ff')
    expect(toHex(fit({ l: 0.9, c: 0.3, h: 140 }, 'srgb', 'minde'))).toBe('#62ff30')
  })
  it('clip clips', () => {
    expect(toHex(fit({ l: 0.7, c: 0.4, h: 30 }, 'srgb', 'clip'))).toBe('#ff0000')
  })
  it('leaves in-gamut colours unchanged, maps white and black', () => {
    expect(toHex(fit(rgbToOklch([0.2, 0.4, 0.6])))).toBe('#336699')
    expect(fit({ l: 1.2, c: 0.1, h: 30 })).toEqual([1, 1, 1])
    expect(fit({ l: -0.1, c: 0.1, h: 30 })).toEqual([0, 0, 0])
  })
})

describe('views', () => {
  it('the mesh has six faces of n × n quads', () => {
    const m = gamutMesh('srgb', 8)
    expect(m.positions.length).toBe(6 * 81 * 3)
    expect(m.indices.length).toBe(6 * 64 * 6)
    expect(Math.max(...m.indices)).toBeLessThan(6 * 81)
  })
  it('a slice wall runs from white to black', () => {
    const w = sliceWall(30, 'srgb', 16)
    expect(w[0]).toEqual([0, 1])
    expect(w[16]).toEqual([0, 0])
  })
})
