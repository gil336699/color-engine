// Contrast for text and UI: WCAG 2.2, the measure laws and audits use.
import type { Rgb } from './types'

const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)

/** WCAG 2.2 relative luminance of an encoded sRGB colour (0 to 1). */
export const luminance = (rgb: Rgb): number => 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2])

/** WCAG contrast ratio, 1 to 21, order free. Compare unrounded values with the thresholds. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = luminance(a), lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** Which WCAG 2.2 checks a ratio passes: AA text 4.5, AA large text and UI parts 3, AAA text 7. */
export function wcagChecks(ratio: number): { aa: boolean; aaLarge: boolean; aaa: boolean; ui: boolean } {
  return { aa: ratio >= 4.5, aaLarge: ratio >= 3, aaa: ratio >= 7, ui: ratio >= 3 }
}

/** Black or white text, whichever has more WCAG contrast on this background. */
export function textOn(bg: Rgb): { rgb: Rgb; ratio: number } {
  const w = contrastRatio(bg, [1, 1, 1]), k = contrastRatio(bg, [0, 0, 0])
  return w >= k ? { rgb: [1, 1, 1], ratio: w } : { rgb: [0, 0, 0], ratio: k }
}
