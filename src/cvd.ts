// Colour-vision deficiency simulation, on linear sRGB (DaltonLens's sRGB-adapted, public-domain matrices).
// Simulations show which colours can be confused; they are not a picture of what a person sees.
import { fromLinear, toLinear, mul, SPACES } from './spaces'
import type { Mat3, Rgb, Vec3 } from './types'

export type Vision = 'normal' | 'protan' | 'deutan' | 'tritan' | 'achroma'

/** Viénot, Brettel and Mollon 1999: protanopia and deuteranopia. */
const VIENOT_PROTAN: Mat3 = [[0.11238, 0.88762, 0], [0.11238, 0.88762, 0], [0.00401, -0.00401, 1]]
const VIENOT_DEUTAN: Mat3 = [[0.29275, 0.70725, 0], [0.29275, 0.70725, 0], [-0.02234, 0.02234, 1]]
/** Brettel, Viénot and Mollon 1997: tritanopia, two half-planes split by the plane with normal N. */
const TRITAN_1: Mat3 = [[1.01277, 0.13548, -0.14826], [-0.01243, 0.86812, 0.14431], [0.07589, 0.805, 0.11911]]
const TRITAN_2: Mat3 = [[0.93678, 0.18979, -0.12657], [0.06154, 0.81526, 0.1232], [-0.37562, 1.12767, 0.24796]]
const TRITAN_N: Vec3 = [0.03901, -0.02788, -0.01113]

export const CVD_MATRICES = { VIENOT_PROTAN, VIENOT_DEUTAN, TRITAN_1, TRITAN_2 } as const
/** The plane that picks which of the two tritan matrices applies (Brettel et al. 1997), for GPU copies of `simulate`. */
export const CVD_TRITAN_PLANE = TRITAN_N

const clip = (v: number) => Math.min(1, Math.max(0, v))

/**
 * How a colour may look with a colour-vision deficiency. `severity` 0 to 1 blends with normal vision in linear RGB
 * (a common approximation for anomalous trichromacy that has not been validated in experiments).
 * 'achroma' is luminance only, as a monochrome print would show it (rod vision differs: it makes reds much darker).
 */
export function simulate(rgb: Rgb, vision: Vision, severity = 1): Rgb {
  if (vision === 'normal' || severity <= 0) return rgb
  const l = toLinear([clip(rgb[0]), clip(rgb[1]), clip(rgb[2])])
  let s: Vec3
  if (vision === 'protan') s = mul(VIENOT_PROTAN, l)
  else if (vision === 'deutan') s = mul(VIENOT_DEUTAN, l)
  else if (vision === 'tritan') s = mul(l[0] * TRITAN_N[0] + l[1] * TRITAN_N[1] + l[2] * TRITAN_N[2] >= 0 ? TRITAN_1 : TRITAN_2, l)
  else { const y = 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2]; s = [y, y, y] }
  const k = Math.min(1, severity)
  return fromLinear([clip(k * s[0] + (1 - k) * l[0]), clip(k * s[1] + (1 - k) * l[1]), clip(k * s[2] + (1 - k) * l[2])])
}

/**
 * The grey with the same value (luminance, so the same CIELAB L*): the squint test, what a black-and-white photo shows.
 * OKLab L would not do: red would squint to #888888, but the grey with red's luminance is #7f7f7f.
 */
export function valueGray(rgb: Rgb): Rgb {
  const row = SPACES.srgb.toXyz[1]
  const l = toLinear(rgb)
  const y = Math.min(1, Math.max(0, row[0] * l[0] + row[1] * l[1] + row[2] * l[2]))
  return fromLinear([y, y, y])
}
