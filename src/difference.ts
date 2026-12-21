// How far apart two colours look.
import type { Lab, Oklab } from './types'

/** ΔEOK (CSS Color 4): straight distance in OKLab. One just-noticeable difference is about 0.02. */
export const deltaEOK = (a: Oklab, b: Oklab): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/** ΔEOK2 (CSS Color 4): a and b doubled, which agrees better with CIEDE2000 while staying simple. */
export const deltaEOK2 = (a: Oklab, b: Oklab): number => Math.hypot(a[0] - b[0], 2 * (a[1] - b[1]), 2 * (a[2] - b[2]))

/** ΔEOK split into lightness, chroma and hue parts, to say which one makes two colours differ. */
export function splitOK(a: Oklab, b: Oklab): { dl: number; dc: number; dh: number } {
  const ca = Math.hypot(a[1], a[2]), cb = Math.hypot(b[1], b[2])
  const dc = cb - ca
  const d2 = (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2 - dc * dc
  return { dl: b[0] - a[0], dc, dh: Math.sqrt(Math.max(0, d2)) }
}

const deg = Math.PI / 180
/** CIEDE2000 with kL = kC = kH = 1 (Sharma, Wu and Dalal 2005), on CIELAB. Symmetric. */
export function deltaE2000(x: Lab, y: Lab): number {
  const [L1, a1, b1] = x, [L2, a2, b2] = y
  const C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2)
  const Cbar7 = ((C1 + C2) / 2) ** 7
  const G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + 25 ** 7)))
  const ap1 = (1 + G) * a1, ap2 = (1 + G) * a2
  const Cp1 = Math.hypot(ap1, b1), Cp2 = Math.hypot(ap2, b2)
  const hp = (b: number, a: number) => (a === 0 && b === 0 ? 0 : ((Math.atan2(b, a) / deg) + 360) % 360)
  const hp1 = hp(b1, ap1), hp2 = hp(b2, ap2)
  const dL = L2 - L1, dC = Cp2 - Cp1
  let dh = 0
  if (Cp1 * Cp2 !== 0) {
    dh = hp2 - hp1
    if (dh > 180) dh -= 360
    else if (dh < -180) dh += 360
  }
  const dH = 2 * Math.sqrt(Cp1 * Cp2) * Math.sin((dh / 2) * deg)
  const Lbar = (L1 + L2) / 2, Cbar = (Cp1 + Cp2) / 2
  let hbar = hp1 + hp2
  if (Cp1 * Cp2 !== 0) {
    if (Math.abs(hp1 - hp2) <= 180) hbar = (hp1 + hp2) / 2
    else if (hp1 + hp2 < 360) hbar = (hp1 + hp2 + 360) / 2
    else hbar = (hp1 + hp2 - 360) / 2
  }
  const T = 1 - 0.17 * Math.cos((hbar - 30) * deg) + 0.24 * Math.cos(2 * hbar * deg) + 0.32 * Math.cos((3 * hbar + 6) * deg) - 0.2 * Math.cos((4 * hbar - 63) * deg)
  const dTheta = 30 * Math.exp(-(((hbar - 275) / 25) ** 2))
  const Cbar7p = Cbar ** 7
  const RC = 2 * Math.sqrt(Cbar7p / (Cbar7p + 25 ** 7))
  const SL = 1 + (0.015 * (Lbar - 50) ** 2) / Math.sqrt(20 + (Lbar - 50) ** 2)
  const SC = 1 + 0.045 * Cbar
  const SH = 1 + 0.015 * Cbar * T
  const RT = -Math.sin(2 * dTheta * deg) * RC
  return Math.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH))
}
