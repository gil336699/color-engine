import { describe, expect, it } from 'vitest'
import { blueDrift, gradient, gradientCheck, gradientHexes, mix, MIX_ORDER, toCssGradient, toSvgGradient } from './gradient'
import { rgbToOklch, toHex, parseHex } from './spaces'
import { fit } from './gamut'
import type { Oklch, Swatch } from './types'

const c = (hex: string): Oklch => rgbToOklch(parseHex(hex)!)
const hexOf = (p: Oklch) => toHex(fit(p, 'srgb'))
const black = c('#000000'), white = c('#ffffff'), red = c('#ff0000'), blue = c('#0000ff'), green = c('#00ff00')

describe('mix', () => {
  it('returns the ends exactly in every space', () => {
    for (const s of MIX_ORDER) {
      expect(mix(red, blue, 0, s)).toBe(red)
      expect(mix(red, blue, 1, s)).toBe(blue)
    }
  })
  it('sRGB blends the stored numbers: red and blue meet half way in each channel', () => {
    const m = fit(mix(red, blue, 0.5, 'srgb'), 'srgb')
    expect(m[0]).toBeCloseTo(0.5, 9)
    expect(m[1]).toBeCloseTo(0, 9)
    expect(m[2]).toBeCloseTo(0.5, 9)
  })
  it('linear light blends light: black and white meet at #bcbcbc, much lighter than the numbers’ middle', () => {
    expect(hexOf(mix(black, white, 0.5, 'linear'))).toBe('#bcbcbc')
  })
  it('OKLab meets black and white at L 0.5: #636363', () => {
    expect(hexOf(mix(black, white, 0.5, 'oklab'))).toBe('#636363')
  })
  it('OKLCH turns the short way round, both ways: hues 350 and 10 meet at 0, not 180', () => {
    for (const [ha, hb] of [[350, 10], [10, 350]] as const) {
      const m = mix({ l: 0.6, c: 0.15, h: ha }, { l: 0.6, c: 0.15, h: hb }, 0.5, 'oklch')
      expect(Math.min(m.h, 360 - m.h)).toBeLessThan(1e-9)
    }
  })
  it('linear light decodes first: black and mid grey #808080 meet at #5c5c5c (sRGB numbers give #404040)', () => {
    const grey = c('#808080')
    expect(hexOf(mix(black, grey, 0.5, 'linear'))).toBe('#5c5c5c')
    expect(hexOf(mix(black, grey, 0.5, 'srgb'))).toBe('#404040')
  })
  it('OKLCH: a grey end borrows the other end’s hue, so white to red stays red all the way', () => {
    for (const t of [0.25, 0.5, 0.75]) expect(mix(white, red, t, 'oklch').h).toBeCloseTo(red.h, 6)
  })
})

describe('gradient', () => {
  it('passes through every stop, evenly spaced', () => {
    const g = gradient([red, green, blue], 5, 'oklab')
    expect(g[0]).toBe(red)
    expect(hexOf(g[2]!)).toBe('#00ff00')
    expect(g[4]).toBe(blue)
  })
  it('one stop gives a flat gradient; none gives nothing', () => {
    expect(gradient([red], 3, 'oklab')).toHaveLength(3)
    expect(gradient([], 3, 'oklab')).toHaveLength(0)
  })
})

describe('gradientCheck', () => {
  it('steps measured in CIEDE2000: OKLab is more even than sRGB between hues', () => {
    const yellow = c('#ffff00')
    for (const [a, b] of [[red, green], [blue, yellow], [blue, white]] as const) {
      expect(gradientCheck([a, b], 'oklab').uneven).toBeLessThan(gradientCheck([a, b], 'srgb').uneven * 0.7)
    }
  })
  it('…but a plain grey ramp is more even in sRGB, whose gamma is close to perceived lightness', () => {
    expect(gradientCheck([black, white], 'srgb').uneven).toBeLessThan(gradientCheck([black, white], 'oklab').uneven)
  })
  it('red to green in sRGB comes out darker in the middle than a straight walk in value; linear comes out lighter', () => {
    expect(gradientCheck([red, green], 'srgb').bend).toBeLessThan(-8)
    expect(gradientCheck([red, green], 'linear').bend).toBeGreaterThan(1)
    expect(gradientCheck([black, white], 'linear').bend).toBeGreaterThan(20)
    // OKLab L is not CIELAB L* for vivid colours (note 09), so OKLCH is nearly, not exactly, straight in value.
    expect(Math.abs(gradientCheck([red, green], 'oklch').bend)).toBeLessThan(1.5)
  })
  it('blue to yellow passes near grey in OKLab; OKLCH keeps its chroma', () => {
    const yellow = c('#ffff00')
    expect(gradientCheck([blue, yellow], 'oklab').dip).toBeGreaterThan(0.1)
    expect(gradientCheck([blue, yellow], 'oklch').dip).toBeLessThan(1e-9)
  })
})

describe('gradient files', () => {
  const sw = (hex: string, name: string): Swatch => ({ lch: c(hex), hex: hex as Swatch['hex'], name })
  const p = { name: 'Dusk', gamut: 'srgb' as const, colors: [sw('#1d3557', 'Navy'), sw('#e63946', 'Coral'), sw('#f1faee', 'Mist')] }
  it('CSS: an sRGB copy first, then the real blend for browsers that read it', () => {
    const css = toCssGradient(p, { space: 'oklab', samples: 9 })
    const lines = css.split('\n').filter((l) => l.includes('background-image'))
    expect(lines).toHaveLength(2)
    expect(lines[0]!.match(/#[0-9a-f]{6}/g)).toHaveLength(9)
    expect(lines[1]).toContain('90deg in oklab')
    expect(lines[1]).toContain('oklch(')
    expect(css).toContain('.gradient-dusk')
  })
  it('CSS for one colour says why there is no gradient', () => {
    expect(toCssGradient({ ...p, colors: p.colors.slice(0, 1) })).toContain('needs two colours')
  })
  it('SVG: real size in mm, and the sampled stops match the blend', () => {
    const svg = toSvgGradient(p, { space: 'oklab', samples: 5 })
    expect(svg).toContain('width="176mm"')
    const stops = [...svg.matchAll(/stop-color="(#[0-9a-f]{6})"/g)].map((m) => m[1])
    expect(stops).toEqual(gradientHexes(p.colors.map((s) => s.lch), 5, 'oklab'))
    expect(stops[0]).toBe('#1d3557')
    expect(stops[4]).toBe('#f1faee')
  })
  it('SVG labels: each hex once, with the name above it only when the colour has one', () => {
    const named = { ...p, colors: p.colors.map((c, i) => ({ ...c, name: i === 0 ? 'Navy' : '' })) }
    const svg = toSvgGradient(named, { space: 'oklab' })
    for (const c of named.colors) expect(svg.split(c.hex.toUpperCase()).length - 1).toBe(1)
    expect(svg).toContain('>Navy</text>')
    expect(svg).not.toMatch(/#[0-9a-f]{6} #[0-9A-F]{6}/)
  })
})

describe('blueDrift (Hung & Berns 1995)', () => {
  const lch = (hex: string) => rgbToOklch(parseHex(hex)!)
  it('warns for vivid blue toward white or grey, not toward black or for other hues', () => {
    expect(blueDrift([lch('#0000ff'), lch('#ffffff')])).toMatch(/purple/)
    expect(blueDrift([lch('#ffffff'), lch('#2f5fe0'), lch('#808080')])).toMatch(/purple/)
    expect(blueDrift([lch('#0000ff'), lch('#000020')])).toBeNull()
    expect(blueDrift([lch('#ff0000'), lch('#ffffff')])).toBeNull()
    expect(blueDrift([lch('#8090b0'), lch('#ffffff')])).toBeNull()
  })
  it('only vivid blues near the measured one trigger it (chroma 0.2 or more, 250 to 290 degrees)', () => {
    expect(blueDrift([lch('#3050c0'), lch('#ffffff')])).toBeNull() // chroma 0.18
    expect(blueDrift([{ l: 0.5, c: 0.22, h: 245 }, lch('#ffffff')])).toBeNull()
    expect(blueDrift([{ l: 0.5, c: 0.22, h: 255 }, lch('#ffffff')])).toMatch(/toward white/)
  })
})
