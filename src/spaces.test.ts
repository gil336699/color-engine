import { describe, expect, it } from 'vitest'
import { fromLinear, greyOf, isBlueHue, isHex, looksLikeIsRough, labToOklab, lightnessFor, looksLikeOf, mul, oklabToLab, oklabToRgb, parseHex, rgbToLab, rgbToLabD65, rgbToOklab, rgbToOklch, toHex, toLinear, valueOf, xyzToOklab } from './spaces'
import { LINEAR_SRGB_TO_XYZ, LINEAR_P3_TO_XYZ, XYZ_TO_LINEAR_SRGB } from './constants'
import type { Vec3 } from './types'

// The research notes' table (CSS Color 4 matrices, 6 decimals; Lab to 4).
const TABLE: [string, Vec3, Vec3, Vec3, number, Vec3][] = [
  // hex, XYZ D65, OKLab, (L, C, h), unused, Lab D50
  ['#ffffff', [0.950456, 1, 1.089058], [1, 0, 0], [1, 0, NaN], 0, [100, 0, 0]],
  ['#808080', [0.205166, 0.215861, 0.235085], [0.599871, 0, 0], [0.599871, 0, NaN], 0, [53.585, 0, 0]],
  ['#ff0000', [0.412391, 0.212639, 0.019331], [0.627955, 0.224863, 0.125846], [0.627955, 0.257683, 29.23388], 0, [54.2905, 80.8049, 69.891]],
  ['#00ff00', [0.357584, 0.715169, 0.119195], [0.86644, -0.233888, 0.179498], [0.86644, 0.294827, 142.495345], 0, [87.8185, -79.2711, 80.9946]],
  ['#0000ff', [0.180481, 0.072192, 0.950532], [0.452014, -0.032457, -0.311528], [0.452014, 0.313214, 264.052023], 0, [29.5683, 68.2874, -112.0297]],
  ['#ffff00', [0.769975, 0.927808, 0.138526], [0.967983, -0.071369, 0.19857], [0.967983, 0.211006, 109.769236], 0, [97.607, -15.7498, 93.3936]],
  ['#00ffff', [0.538065, 0.787361, 1.069727], [0.905399, -0.149444, -0.039398], [0.905399, 0.15455, 194.76896], 0, [90.666, -50.6565, -14.9617]],
  ['#ff00ff', [0.592872, 0.284831, 0.969863], [0.701674, 0.274566, -0.169156], [0.701674, 0.322491, 328.363415], 0, [60.1689, 93.5396, -60.5008]],
]
const close = (got: readonly number[], want: readonly number[], tol: number) =>
  got.forEach((g, i) => { const w = want[i] as number; if (Number.isNaN(w)) expect(Number.isNaN(g)).toBe(true); else expect(Math.abs(g - w)).toBeLessThanOrEqual(tol) })

describe('conversions match the CSS Color 4 table', () => {
  for (const [hex, xyz, oklab, lch, , lab] of TABLE) {
    it(hex, () => {
      const rgb = parseHex(hex)!
      close(mul(LINEAR_SRGB_TO_XYZ, toLinear(rgb)), xyz, 1e-6)
      close(rgbToOklab(rgb), oklab, 1e-6)
      const p = rgbToOklch(rgb)
      close([p.l, p.c, p.h], lch, 1e-5)
      close(rgbToLab(rgb), lab, 1e-4)
    })
  }
})

describe('round trips', () => {
  it('sRGB → OKLab → sRGB within 1e-10 on a grid', () => {
    let worst = 0
    for (let r = 0; r <= 10; r++) for (let g = 0; g <= 10; g++) for (let b = 0; b <= 10; b++) {
      const rgb: Vec3 = [r / 10, g / 10, b / 10]
      const back = oklabToRgb(rgbToOklab(rgb))
      worst = Math.max(worst, ...back.map((v, i) => Math.abs(v - (rgb[i] as number))))
    }
    expect(worst).toBeLessThan(1e-10)
  })
  it('CIELAB D50 → OKLab → CIELAB within 1e-9', () => {
    for (const lab of [[50, 20, -30], [90, -5, 60], [10, 3, 3]] as Vec3[]) close(oklabToLab(labToOklab(lab)), lab, 1e-9)
  })
  it('the sRGB matrices are inverses', () => {
    close(mul(XYZ_TO_LINEAR_SRGB, mul(LINEAR_SRGB_TO_XYZ, [0.2, 0.5, 0.9])), [0.2, 0.5, 0.9], 1e-12)
  })
})

describe('Ottosson table, XYZ → OKLab (3 decimals)', () => {
  it('matches', () => {
    close(xyzToOklab([0.95, 1, 1.089]), [1, 0, 0], 1e-3)
    close(xyzToOklab([1, 0, 0]), [0.45, 1.236, -0.019], 1e-3)
    close(xyzToOklab([0, 1, 0]), [0.922, -0.671, 0.263], 1e-3)
    close(xyzToOklab([0, 0, 1]), [0.153, -1.415, -0.449], 1e-3)
  })
})

describe('Display P3', () => {
  it('P3 red is outside sRGB: (1.093066, −0.226742, −0.150135) as encoded sRGB', () => {
    close(fromLinear(mul(XYZ_TO_LINEAR_SRGB, mul(LINEAR_P3_TO_XYZ, [1, 0, 0]))), [1.093066, -0.226742, -0.150135], 1e-6)
  })
})

describe('hex', () => {
  it('parses and prints', () => {
    expect(toHex(parseHex('#3A7BD5')!)).toBe('#3a7bd5')
    expect(parseHex('nope')).toBeNull()
    expect(isHex('#abcdef')).toBe(true)
    expect(isHex('abcdef')).toBe(false)
  })
})

describe('value is CIELAB L*, and how light a colour looks (note 09)', () => {
  const lch = (hex: string) => rgbToOklch(parseHex(hex)!)
  it('value is CIELAB L* with the D65 white', () => {
    expect(valueOf(lch('#ff0000'))).toBeCloseTo(53.24, 2)
    expect(valueOf(lch('#0000ff'))).toBeCloseTo(32.30, 2)
    expect(valueOf(lch('#777777'))).toBeCloseTo(50.03, 2)
    for (const hex of ['#3f9a7d', '#d9b44a', '#7a4fa0']) expect(valueOf(lch(hex))).toBeCloseTo(rgbToLabD65(parseHex(hex)!)[0], 6)
  })
  it('looks-like lightness (Fairchild & Pirrotta 1991) matches the worked values', () => {
    expect(looksLikeOf(lch('#ff0000'))).toBeCloseTo(69.62, 1)
    expect(looksLikeOf(lch('#ffff00'))).toBeCloseTo(97.82, 1)
    expect(looksLikeOf(lch('#00ff00'))).toBeCloseTo(92.52, 1)
    expect(looksLikeOf(lch('#00a651'))).toBeCloseTo(69.06, 1)
    expect(looksLikeOf(lch('#777777'))).toBeCloseTo(valueOf(lch('#777777')), 6)
  })
  it('looks-like is marked rough outside the tested colours (L* 30 to 72, chroma up to 87)', () => {
    expect(looksLikeIsRough(lch('#0000ff'))).toBe(true) // chroma 134
    expect(looksLikeIsRough(lch('#000080'))).toBe(true) // value 13
    expect(looksLikeIsRough(lch('#c0504d'))).toBe(false)
    expect(looksLikeIsRough(lch('#777777'))).toBe(false)
  })
  it('one vivid-blue range, 250 to 290 degrees, for the gradient warning and the value series', () => {
    expect(isBlueHue(264)).toBe(true)
    expect(isBlueHue(-96)).toBe(true)
    expect(isBlueHue(249)).toBe(false)
    expect(isBlueHue(291)).toBe(false)
    expect(isBlueHue(NaN)).toBe(false)
  })
  it('the grey of a colour has its value', () => {
    for (const hex of ['#ff0000', '#0000ff', '#3f9a7d']) expect(valueOf(greyOf(lch(hex)))).toBeCloseTo(valueOf(lch(hex)), 6)
  })
})

describe('lightnessFor', () => {
  it('finds the OKLab L that gives a colour its value, keeping chroma and hue', () => {
    for (const v of [20, 50, 85]) expect(valueOf({ l: lightnessFor({ l: 0.5, c: 0.15, h: 30 }, v), c: 0.15, h: 30 })).toBeCloseTo(v, 2)
  })
})
