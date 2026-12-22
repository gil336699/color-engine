// Gradients: blends between palette colours, and what the blend space does to them.
// The same two colours blend differently in different spaces. Gamma-encoded sRGB (what most apps and SVG use) takes a
// short cut that comes out dark and dull between different hues; linear light is physically right for light but looks
// too light; OKLab is a straight line in a perceptual space, so steps look even; OKLCH keeps chroma by turning the hue.
// The checks below measure each effect in numbers, so the app can show them rather than claim them.
import { deltaE2000 } from './difference'
import { fit } from './gamut'
import { oneLine, slugs, oklchCss, type ExportPalette } from './formats'
import { isBlueHue, linearToOklab, oklabToLab, oklabToOklch, oklchToOklab, toHex, toLinear, valueOf } from './spaces'
import type { Gamut, Hex, Lab, Oklch, Rgb } from './types'

export type MixSpace = 'srgb' | 'linear' | 'oklab' | 'oklch'

export const MIX_SPACES: Record<MixSpace, { readonly label: string; readonly css: string; readonly note: string }> = {
  srgb: { label: 'sRGB', css: 'srgb', note: 'Blends the stored numbers, as most apps and SVG do. Between different hues the middle comes out dark and dull; plain greys come out nearly even.' },
  linear: { label: 'Linear light', css: 'srgb-linear', note: 'Blends light itself, like two overlapping lamps. Physically right for light, but the middle looks too light.' },
  oklab: { label: 'OKLab', css: 'oklab', note: 'A straight line in a perceptual space: the most even steps for most pairs. Opposite hues still pass close to grey, and steps bunch near black.' },
  oklch: { label: 'OKLCH', css: 'oklch', note: 'Keeps chroma and turns the hue the short way round: no grey middle, but it passes through hues neither end has.' },
}

export const MIX_ORDER: readonly MixSpace[] = ['srgb', 'linear', 'oklab', 'oklch']

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const hasHue = (p: Oklch) => Number.isFinite(p.h) && p.c > 1e-4

/** One colour a fraction t of the way from a to b, blended in the given space. Ends are returned exactly. */
export function mix(a: Oklch, b: Oklch, t: number, space: MixSpace, gamut: Gamut = 'srgb'): Oklch {
  if (t <= 0) return a
  if (t >= 1) return b
  if (space === 'oklab') {
    const x = oklchToOklab(a), y = oklchToOklab(b)
    return oklabToOklch([lerp(x[0], y[0], t), lerp(x[1], y[1], t), lerp(x[2], y[2], t)])
  }
  if (space === 'oklch') {
    // A grey end has no hue of its own (CSS calls it powerless); it borrows the other end's, so the blend never swings.
    const ha = hasHue(a) ? a.h : hasHue(b) ? b.h : NaN
    const hb = hasHue(b) ? b.h : ha
    let d = hb - ha
    if (d > 180) d -= 360
    if (d < -180) d += 360
    const h = Number.isFinite(d) ? (((ha + d * t) % 360) + 360) % 360 : NaN
    return { l: lerp(a.l, b.l, t), c: lerp(a.c, b.c, t), h }
  }
  // RGB blends work on what the screen gets: the colours fitted into the gamut.
  const ra = fit(a, gamut), rb = fit(b, gamut)
  if (space === 'srgb') {
    const m: Rgb = [lerp(ra[0], rb[0], t), lerp(ra[1], rb[1], t), lerp(ra[2], rb[2], t)]
    return oklabToOklch(linearToOklab(toLinear(m), gamut))
  }
  const la = toLinear(ra), lb = toLinear(rb)
  return oklabToOklch(linearToOklab([lerp(la[0], lb[0], t), lerp(la[1], lb[1], t), lerp(la[2], lb[2], t)], gamut))
}

/** n colours along a gradient through the stops, which sit evenly from 0 to 1. */
export function gradient(stops: readonly Oklch[], n: number, space: MixSpace, gamut: Gamut = 'srgb'): Oklch[] {
  if (stops.length === 0) return []
  if (stops.length === 1) return Array.from({ length: Math.max(1, n) }, () => stops[0] as Oklch)
  const count = Math.max(2, Math.round(n))
  const seg = stops.length - 1
  return Array.from({ length: count }, (_, i) => {
    const t = (i / (count - 1)) * seg
    const k = Math.min(seg - 1, Math.floor(t))
    return mix(stops[k] as Oklch, stops[k + 1] as Oklch, t - k, space, gamut)
  })
}

export interface GradientCheck {
  /**
   * How uneven the steps are: the spread of step sizes over their mean (coefficient of variation), measured in
   * CIEDE2000, a ruler independent of every blend space (OKLab would score itself perfect). 0 is perfectly even.
   */
  readonly uneven: number
  /** The largest departure of value (0 to 100) from a straight walk between the stops' values; minus is darker. */
  readonly bend: number
  /** How far chroma falls below a straight walk between the stops' chroma (OKLCH units): the grey middle. */
  readonly dip: number
}

/** Measure a gradient: step evenness, value bend and grey dip, each against a straight walk between its stops. */
export function gradientCheck(stops: readonly Oklch[], space: MixSpace, gamut: Gamut = 'srgb', perSegment = 24): GradientCheck {
  if (stops.length < 2) return { uneven: 0, bend: 0, dip: 0 }
  let uneven = 0, bend = 0, dip = 0
  for (let k = 0; k + 1 < stops.length; k++) {
    const a = stops[k] as Oklch, b = stops[k + 1] as Oklch
    const va = valueOf(a), vb = valueOf(b)
    let prev: Lab | null = null
    const steps: number[] = []
    for (let i = 0; i <= perSegment; i++) {
      const t = i / perSegment
      const p = mix(a, b, t, space, gamut)
      const lab = oklabToLab(oklchToOklab(p))
      if (prev) steps.push(deltaE2000(prev, lab))
      prev = lab
      const dv = valueOf(p) - lerp(va, vb, t)
      if (Math.abs(dv) > Math.abs(bend)) bend = dv
      dip = Math.max(dip, lerp(a.c, b.c, t) - p.c)
    }
    const mean = steps.reduce((s, v) => s + v, 0) / steps.length
    const sd = Math.sqrt(steps.reduce((s, v) => s + (v - mean) ** 2, 0) / steps.length)
    if (mean > 1e-6) uneven = Math.max(uneven, sd / mean)
  }
  return { uneven, bend, dip }
}

/** Hex colours along the gradient, fitted to sRGB, for files and apps that only blend in sRGB. */
export function gradientHexes(stops: readonly Oklch[], n: number, space: MixSpace, gamut: Gamut = 'srgb'): Hex[] {
  return gradient(stops, n, space, gamut).map((p) => toHex(fit(p, 'srgb')))
}

export interface GradientOptions {
  readonly space?: MixSpace
  /** CSS angle in degrees: 90 runs left to right. */
  readonly angle?: number
  /** Samples for the sRGB copy that older browsers and SVG use. */
  readonly samples?: number
}

const pct = (i: number, n: number) => `${+((i / (n - 1)) * 100).toFixed(2)}%`

/**
 * CSS: a gradient that browsers blend in the chosen space (CSS Color 4), after a copy sampled into sRGB stops for older
 * browsers, which skip the line they cannot read and keep the one before it.
 */
export function toCssGradient(p: ExportPalette, o: GradientOptions = {}): string {
  const space = o.space ?? 'oklab', angle = o.angle ?? 90, samples = o.samples ?? 17
  if (p.colors.length < 2) return `/* ${oneLine(p.name)} · Color Studio: a gradient needs two colours or more. */\n`
  const stops = p.colors.map((s) => s.lch)
  const id = slugs([{ lch: stops[0] as Oklch, hex: '#000000', name: p.name }])[0] ?? 'palette'
  const hexes = gradientHexes(stops, samples, space, p.gamut)
  const fallback = hexes.map((h, i) => `${h} ${pct(i, hexes.length)}`).join(', ')
  const modern = p.colors.map((s, i) => `${oklchCss(s)} ${pct(i, p.colors.length)}`).join(', ')
  return `/* ${oneLine(p.name)} · Color Studio · gradient blended in ${MIX_SPACES[space].label} */\n`
    + `.gradient-${id} {\n`
    + `  /* Older browsers: ${samples} stops sampled along the same blend */\n`
    + `  background-image: linear-gradient(${angle}deg, ${fallback});\n`
    + `  background-image: linear-gradient(${angle}deg in ${MIX_SPACES[space].css}, ${modern});\n}\n`
}

/** SVG at real size in mm. SVG blends in sRGB, so the bar carries enough stops to hold the chosen blend. */
export function toSvgGradient(p: ExportPalette, o: GradientOptions & { widthMm?: number; heightMm?: number } = {}): string {
  const space = o.space ?? 'oklab', samples = o.samples ?? 33
  const w = o.widthMm ?? 160, h = o.heightMm ?? 24, pad = 8
  const stops = p.colors.map((s) => s.lch)
  const hexes = stops.length >= 2 ? gradientHexes(stops, samples, space, p.gamut) : p.colors.map((s) => s.hex)
  const stopTags = hexes.map((c, i) => `<stop offset="${hexes.length > 1 ? +(i / (hexes.length - 1)).toFixed(4) : 0}" stop-color="${c}"/>`).join('')
  // Each stop is labelled on two lines (its name if it has one, then its hex), so neighbouring labels stay apart.
  const W = w + pad * 2, H = h + pad * 2 + 17
  const font = 'font-family="Helvetica Neue, Helvetica, Arial, sans-serif"'
  const ticks = p.colors.map((s, i) => {
    const x = pad + (p.colors.length > 1 ? (i / (p.colors.length - 1)) * w : 0)
    const anchor = i === 0 ? 'start' : i === p.colors.length - 1 ? 'end' : 'middle'
    return `<line x1="${x}" y1="${pad + 8 + h}" x2="${x}" y2="${pad + 10 + h}" stroke="#000" stroke-width="0.2"/>${s.name ? `<text x="${x}" y="${pad + 13.5 + h}" font-size="2.4" text-anchor="${anchor}">${esc(s.name)}</text>` : ''}<text x="${x}" y="${pad + (s.name ? 16.6 : 13.5) + h}" font-size="2.2" text-anchor="${anchor}" fill="#555">${s.hex.toUpperCase()}</text>`
  }).join('\n')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}" ${font}>\n`
    + `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="0">${stopTags}</linearGradient></defs>\n`
    + `<rect width="${W}" height="${H}" fill="#fff"/>\n`
    + `<text x="${pad}" y="${pad + 3}" font-size="4" font-weight="600">${esc(p.name)}</text>\n`
    + `<text x="${W - pad}" y="${pad + 3}" font-size="2.4" text-anchor="end" fill="#555">Blended in ${MIX_SPACES[space].label} · ${hexes.length} stops</text>\n`
    + `<rect x="${pad}" y="${pad + 8}" width="${w}" height="${h}" rx="1.5" fill="url(#g)" stroke="#0000001a" stroke-width="0.2"/>\n${ticks}\n</svg>\n`
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * A warning for gradients that take a vivid blue toward white or grey. Blue does not hold its hue there: at the same hue
 * angle it looks more and more purple (Hung & Berns 1995). OKLab halves the drift of CIELAB but still shows 10–33° toward
 * white and up to 13° toward grey; toward black it holds. Returns null when no segment does this.
 */
export function blueDrift(stops: readonly Oklch[]): string | null {
  const vividBlue = (p: Oklch) => p.c >= 0.2 && isBlueHue(p.h)
  for (let k = 0; k + 1 < stops.length; k++) {
    const a = stops[k] as Oklch, b = stops[k + 1] as Oklch
    for (const [blue, other] of [[a, b], [b, a]] as const) {
      if (!vividBlue(blue)) continue
      const paler = other.c < blue.c * 0.4 && valueOf(other) >= valueOf(blue) - 5
      if (paler) return 'Vivid blue can look purple as it fades toward white, even when the hue number stays the same: about 10–30° in OKLab, from Hung & Berns 1995 data. Toward grey the shift is smaller, up to about 13°. If the middle looks purple, add a stop of the blue you want there.'
    }
  }
  return null
}
