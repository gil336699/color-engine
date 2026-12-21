// Conversions between the colour spaces, through XYZ D65 (CSS Color 4 sample code). Functions are pure and work on
// out-of-gamut values too (the transfer curve is extended by symmetry), so gamut code can see how far out a colour is.
import {
  D50_TO_D65, D65_TO_D50, D50, D65, LAB_EPSILON, LAB_KAPPA, LINEAR_P3_TO_XYZ, LINEAR_SRGB_TO_XYZ, LMS_TO_OKLAB, LMS_TO_XYZ,
  OKLAB_TO_LMS, OKLCH_POWERLESS, XYZ_TO_LINEAR_P3, XYZ_TO_LINEAR_SRGB, XYZ_TO_LMS,
} from './constants'
import type { Gamut, Hex, Lab, Mat3, Oklab, Oklch, Rgb, Vec3 } from './types'

export function mul(m: Mat3, v: Vec3): Vec3 {
  return [
    m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
    m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
    m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
  ]
}
export function mulMat(a: Mat3, b: Mat3): Mat3 {
  const col = (j: 0 | 1 | 2): Vec3 => [b[0][j], b[1][j], b[2][j]]
  const row = (r: Vec3): Vec3 => {
    const c0 = col(0), c1 = col(1), c2 = col(2)
    return [r[0] * c0[0] + r[1] * c0[1] + r[2] * c0[2], r[0] * c1[0] + r[1] * c1[1] + r[2] * c1[2], r[0] * c2[0] + r[1] * c2[1] + r[2] * c2[2]]
  }
  return [row(a[0]), row(a[1]), row(a[2])]
}

// ---- Transfer curve (sRGB and Display P3), extended to negative values by symmetry ----

export function decode(v: number): number {
  const a = Math.abs(v)
  return a <= 0.04045 ? v / 12.92 : Math.sign(v) * ((a + 0.055) / 1.055) ** 2.4
}
export function encode(v: number): number {
  const a = Math.abs(v)
  return a > 0.0031308 ? Math.sign(v) * (1.055 * a ** (1 / 2.4) - 0.055) : 12.92 * v
}
export const toLinear = (rgb: Rgb): Vec3 => [decode(rgb[0]), decode(rgb[1]), decode(rgb[2])]
export const fromLinear = (lin: Vec3): Rgb => [encode(lin[0]), encode(lin[1]), encode(lin[2])]

// ---- RGB gamuts ----

export interface RgbSpace {
  readonly id: Gamut
  readonly toXyz: Mat3
  readonly fromXyz: Mat3
}
export const SPACES: Record<Gamut, RgbSpace> = {
  srgb: { id: 'srgb', toXyz: LINEAR_SRGB_TO_XYZ, fromXyz: XYZ_TO_LINEAR_SRGB },
  p3: { id: 'p3', toXyz: LINEAR_P3_TO_XYZ, fromXyz: XYZ_TO_LINEAR_P3 },
}

// ---- OKLab and OKLCH ----

export function xyzToOklab(xyz: Vec3): Oklab {
  const lms = mul(XYZ_TO_LMS, xyz)
  return mul(LMS_TO_OKLAB, [Math.cbrt(lms[0]), Math.cbrt(lms[1]), Math.cbrt(lms[2])])
}
export function oklabToXyz(lab: Oklab): Vec3 {
  const p = mul(OKLAB_TO_LMS, lab)
  return mul(LMS_TO_XYZ, [p[0] ** 3, p[1] ** 3, p[2] ** 3])
}

/** OKLCH from OKLab. Hue is NaN when chroma is at or below the CSS powerless limit. */
export function oklabToOklch(lab: Oklab): Oklch {
  const c = Math.hypot(lab[1], lab[2])
  const h = c <= OKLCH_POWERLESS ? NaN : (((Math.atan2(lab[2], lab[1]) * 180) / Math.PI) % 360 + 360) % 360
  return { l: lab[0], c, h }
}
/** OKLab from OKLCH. A missing hue (NaN) counts as 0, as CSS does. */
export function oklchToOklab(p: Oklch): Oklab {
  const h = Number.isNaN(p.h) ? 0 : (p.h * Math.PI) / 180
  return [p.l, p.c * Math.cos(h), p.c * Math.sin(h)]
}

export const linearToOklab = (lin: Vec3, gamut: Gamut = 'srgb'): Oklab => xyzToOklab(mul(SPACES[gamut].toXyz, lin))
export const oklabToLinear = (lab: Oklab, gamut: Gamut = 'srgb'): Vec3 => mul(SPACES[gamut].fromXyz, oklabToXyz(lab))

/** Encoded RGB (0 to 1) of a gamut to OKLab. */
export const rgbToOklab = (rgb: Rgb, gamut: Gamut = 'srgb'): Oklab => linearToOklab(toLinear(rgb), gamut)
/** OKLab to encoded RGB of a gamut, not clipped: channels outside 0 to 1 mean the colour is outside the gamut. */
export const oklabToRgb = (lab: Oklab, gamut: Gamut = 'srgb'): Rgb => fromLinear(oklabToLinear(lab, gamut))
export const rgbToOklch = (rgb: Rgb, gamut: Gamut = 'srgb'): Oklch => oklabToOklch(rgbToOklab(rgb, gamut))
export const oklchToRgb = (p: Oklch, gamut: Gamut = 'srgb'): Rgb => oklabToRgb(oklchToOklab(p), gamut)

// ---- CIELAB D50 (CSS lab(); print characterization data is D50 too) ----

export function xyzD50ToLab(xyz: Vec3): Lab {
  const f = (t: number) => (t > LAB_EPSILON ? Math.cbrt(t) : (LAB_KAPPA * t + 16) / 116)
  const fx = f(xyz[0] / D50[0]), fy = f(xyz[1] / D50[1]), fz = f(xyz[2] / D50[2])
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)]
}
export function labToXyzD50(lab: Lab): Vec3 {
  const fy = (lab[0] + 16) / 116, fx = lab[1] / 500 + fy, fz = fy - lab[2] / 200
  const inv = (f: number) => (f ** 3 > LAB_EPSILON ? f ** 3 : (116 * f - 16) / LAB_KAPPA)
  const yr = lab[0] > LAB_KAPPA * LAB_EPSILON ? ((lab[0] + 16) / 116) ** 3 : lab[0] / LAB_KAPPA
  return [inv(fx) * D50[0], yr * D50[1], inv(fz) * D50[2]]
}
/**
 * CIELAB relative to the D65 white, with no adaptation. The harmony and emotion models (Ou et al.) were fitted to colours
 * measured on D65-like displays, so they take this Lab, not the D50 Lab above (which would move harmony scores by up to
 * 0.13 and warm–cool by up to 0.7 for blues).
 */
export function xyzD65ToLab(xyz: Vec3): Lab {
  const f = (t: number) => (t > LAB_EPSILON ? Math.cbrt(t) : (LAB_KAPPA * t + 16) / 116)
  const fx = f(xyz[0] / D65[0]), fy = f(xyz[1] / D65[1]), fz = f(xyz[2] / D65[2])
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)]
}
export function labD65ToXyz(lab: Lab): Vec3 {
  const fy = (lab[0] + 16) / 116, fx = fy + lab[1] / 500, fz = fy - lab[2] / 200
  const inv = (t: number) => (t ** 3 > LAB_EPSILON ? t ** 3 : (116 * t - 16) / LAB_KAPPA)
  const yr = lab[0] > LAB_KAPPA * LAB_EPSILON ? fy ** 3 : lab[0] / LAB_KAPPA
  return [inv(fx) * D65[0], yr * D65[1], inv(fz) * D65[2]]
}
export const oklabToLabD65 = (lab: Oklab): Lab => xyzD65ToLab(oklabToXyz(lab))
export const labD65ToOklab = (lab: Lab): Oklab => xyzToOklab(labD65ToXyz(lab))
export const rgbToLabD65 = (rgb: Rgb, gamut: Gamut = 'srgb'): Lab => xyzD65ToLab(mul(SPACES[gamut].toXyz, toLinear(rgb)))
export const xyzD65ToD50 = (xyz: Vec3): Vec3 => mul(D65_TO_D50, xyz)
export const xyzD50ToD65 = (xyz: Vec3): Vec3 => mul(D50_TO_D65, xyz)
export const rgbToLab = (rgb: Rgb, gamut: Gamut = 'srgb'): Lab => xyzD50ToLab(xyzD65ToD50(mul(SPACES[gamut].toXyz, toLinear(rgb))))
export const labToOklab = (lab: Lab): Oklab => xyzToOklab(xyzD50ToD65(labToXyzD50(lab)))
export const oklabToLab = (lab: Oklab): Lab => xyzD50ToLab(xyzD65ToD50(oklabToXyz(lab)))

// ---- Hex ----

const HEX = /^#?([0-9a-f]{6})$/i
export const isHex = (s: unknown): s is Hex => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s)
/** '#rrggbb' (or 'rrggbb') to RGB 0 to 1; null when the text is not a 6-digit hex colour. */
export function parseHex(s: string): Rgb | null {
  const m = HEX.exec(s.trim())
  if (!m || m[1] === undefined) return null
  const n = parseInt(m[1], 16)
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}
/** RGB 0 to 1 to '#rrggbb', clamped. Only call it on colours already fitted to the gamut you mean. */
export function toHex(rgb: Rgb): Hex {
  const b = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')
  return `#${b(rgb[0])}${b(rgb[1])}${b(rgb[2])}`
}

// ---- Value (measured lightness) and how light a colour looks ----

const K1 = 0.206, K2 = 0.03, K3 = (1 + K1) / (1 + K2)
/**
 * Ottosson's toe: OKLab L to L_r, close to CIELAB L* / 100 for greys (within about 1 above L* 20, 2–3 off near black). It is the starting guess when a generator
 * solves for a value, and the ruler for 3D heights; for colours, use `valueOf`.
 */
export const toe = (l: number): number => 0.5 * (K3 * l - K1 + Math.sqrt((K3 * l - K1) ** 2 + 4 * K2 * K3 * l))
/** Inverse of `toe`: L_r back to OKLab L. */
export const toeInv = (lr: number): number => (lr * lr + K1 * lr) / (K3 * (lr + K2))

/** Relative luminance Y (white = 1) of any OKLCH colour, inside a gamut or not. */
export const luminanceOf = (p: Oklch): number => oklabToXyz(oklchToOklab(p))[1]
/** CIELAB L* from luminance: 116 ∛Y − 16, linear near black (CIE 015:2018, p. 28). */
export const lstarOfY = (y: number): number => (y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : (y * 24389) / 27)
/**
 * A colour's value on a 0 to 100 scale: CIELAB L*, what a black-and-white photo shows and what Munsell value measures
 * (value ≈ L* / 10, within about 0.1 of a step for greys and real chips). It depends on luminance only, by design.
 */
export const valueOf = (p: Oklch): number => lstarOfY(luminanceOf(p))
/**
 * How light a colour looks beside greys (the Helmholtz–Kohlrausch effect): vivid colours look lighter than their value.
 * Strongest for blues, purples and magentas, then reds; weakest for yellow. Fairchild & Pirrotta (1991), Eqs. 7, 9 and
 * 10, in CIELAB with the D65 white: L** = L* + (2.5 − 0.025 L*)(0.116 |sin((h − 90°) / 2)| + 0.085) C*. Fitted on tiles
 * near L* 60 and tested on Munsell papers of L* 30–72 and chroma up to 87; beyond that (see `looksLikeIsRough`) it is
 * an estimate.
 */
export function looksLikeOf(p: Oklch): number {
  const [L, a, b] = oklabToLabD65(oklchToOklab(p))
  const c = Math.hypot(a, b)
  const h = Math.atan2(b, a)
  return L + (2.5 - 0.025 * L) * (0.116 * Math.abs(Math.sin((h - Math.PI / 2) / 2)) + 0.085) * c
}
/** True when "looks like" is a rough estimate: darker (L* < 30) or more vivid (C* > 90) than the colours it was tested on. */
export function looksLikeIsRough(p: Oklch): boolean {
  const [L, a, b] = oklabToLabD65(oklchToOklab(p))
  return L < 30 || Math.hypot(a, b) > 90
}
/**
 * Vivid-blue hues in OKLCH, 250° to 290°: Hung & Berns' blue (h 266) and sRGB blue (264), with room either side. Blue
 * looks more purple as it lightens at the same hue angle; the gradient warning and the value series share this range.
 */
export const isBlueHue = (h: number): boolean => Number.isFinite(h) && ((h % 360) + 360) % 360 >= 250 && ((h % 360) + 360) % 360 <= 290
/** The grey with the same value (luminance) as a colour, as OKLCH. A grey's OKLab L is ∛Y. */
export const greyOf = (p: Oklch): Oklch => ({ l: Math.cbrt(Math.max(0, luminanceOf(p))), c: 0, h: NaN })
/** The OKLab L that gives a colour a value (L*), keeping its chroma and hue: bisection, to within 0.01 of the value. */
export function lightnessFor(p: Oklch, value: number): number {
  const target = Math.min(100, Math.max(0, value))
  let lo = 0, hi = 1
  for (let i = 0; i < 40 && hi - lo > 1e-6; i++) {
    const mid = (lo + hi) / 2
    if (valueOf({ ...p, l: mid }) < target) lo = mid; else hi = mid
  }
  return (lo + hi) / 2
}
