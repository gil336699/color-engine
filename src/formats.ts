// Export formats. Text formats return strings; Adobe's binary swatch files return bytes. Each keeps names and order.
import { parseHex, oklabToLab, oklchToOklab, toe } from './spaces'
import type { Gamut, Swatch } from './types'

export interface ExportPalette {
  readonly name: string
  readonly colors: readonly Swatch[]
  readonly gamut: Gamut
}

/** CMYK 0 to 1 for a swatch, when a print profile is chosen. */
export type CmykOf = (s: Swatch) => readonly [number, number, number, number] | null

/** A safe identifier: "Burnt sienna" → "burnt-sienna"; duplicates get -2, -3. */
export function slugs(list: readonly Swatch[]): string[] {
  const seen = new Map<string, number>()
  return list.map((s, i) => {
    const base = (s.name || `color-${i + 1}`).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `color-${i + 1}`
    const k = (seen.get(base) ?? 0) + 1
    seen.set(base, k)
    return k === 1 ? base : `${base}-${k}`
  })
}

/** CSS oklch() text: oklch(62.8% 0.258 29.23); grey hue is "none". */
export function oklchCss(s: Swatch): string {
  const h = Number.isFinite(s.lch.h) ? s.lch.h.toFixed(2) : 'none'
  return `oklch(${(s.lch.l * 100).toFixed(2)}% ${s.lch.c.toFixed(4)} ${h})`
}

/**
 * A name as one safe line for text files: no line breaks or control characters (a name could otherwise end a // comment
 * and run as code in a Tailwind config, or add a colour to a GIMP file), and no comment marks that would end a CSS
 * comment early.
 */
export function oneLine(text: string, max = 80): string {
  return text.replace(/[\p{Cc}\u2028\u2029]+/gu, ' ').replace(/\*\//g, '* /').replace(/\/\*/g, '/ *').replace(/\s+/g, ' ').trim().slice(0, max)
}

const header = (p: ExportPalette, c = '/*', e = ' */') => `${c} ${oneLine(p.name)} · Color Studio · ${p.colors.length} colours${e}\n`

/** CSS custom properties: hex for every browser, OKLCH where supported (exact for wide-gamut colours). */
export function toCss(p: ExportPalette, prefix = 'color'): string {
  const ids = slugs(p.colors)
  const hex = p.colors.map((s, i) => `  --${prefix}-${ids[i]}: ${s.hex};`).join('\n')
  const ok = p.colors.map((s, i) => `    --${prefix}-${ids[i]}: ${oklchCss(s)};`).join('\n')
  return `${header(p)}:root {\n${hex}\n}\n@supports (color: oklch(0% 0 0)) {\n  :root {\n${ok}\n  }\n}\n`
}

export function toScss(p: ExportPalette): string {
  const ids = slugs(p.colors)
  const vars = p.colors.map((s, i) => `$${ids[i]}: ${s.hex}; // ${oklchCss(s)}${s.role ? ` · ${s.role}` : ''}`).join('\n')
  const map = p.colors.map((s, i) => `  "${ids[i]}": ${s.hex}`).join(',\n')
  return `${header(p, '//', '')}${vars}\n\n$palette: (\n${map}\n);\n`
}

/** Tailwind CSS v4: an @theme block of --color-* variables. */
export function toTailwind4(p: ExportPalette): string {
  const ids = slugs(p.colors)
  return `${header(p)}@theme {\n${p.colors.map((s, i) => `  --color-${ids[i]}: ${oklchCss(s)};`).join('\n')}\n}\n`
}

/** Tailwind CSS v3: a config snippet with hex colours. */
export function toTailwind3(p: ExportPalette): string {
  const ids = slugs(p.colors)
  return `${header(p, '//', '')}module.exports = {\n  theme: {\n    extend: {\n      colors: {\n${p.colors.map((s, i) => `        '${ids[i]}': '${s.hex}',`).join('\n')}\n      },\n    },\n  },\n}\n`
}

/** Design Tokens (W3C DTCG format 2025.10): colours as OKLCH components with a hex fallback. */
export function toDtcg(p: ExportPalette): string {
  const ids = slugs(p.colors)
  const group: Record<string, unknown> = { $type: 'color', $description: `${p.name}, made with Color Studio` }
  p.colors.forEach((s, i) => {
    group[ids[i] as string] = {
      $value: { colorSpace: 'oklch', components: [round(s.lch.l, 5), round(s.lch.c, 5), Number.isFinite(s.lch.h) ? round(s.lch.h, 3) : 'none'], hex: s.hex },
      ...(s.role || s.name ? { $description: [s.name, s.role].filter(Boolean).join(' · ') } : {}),
    }
  })
  return `${JSON.stringify({ [slugs([{ ...p.colors[0]!, name: p.name }])[0] ?? 'palette']: group }, null, 2)}\n`
}

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d

/** GIMP / Inkscape / Krita palette. */
export function toGpl(p: ExportPalette): string {
  const rows = p.colors.map((s) => {
    const rgb = parseHex(s.hex) ?? [0, 0, 0]
    const b = rgb.map((v) => String(Math.round(v * 255)).padStart(3, ' '))
    return `${b.join(' ')}\t${oneLine(s.name || s.hex, 60)}`
  })
  return `GIMP Palette\nName: ${oneLine(p.name) || 'Palette'}\nColumns: ${Math.min(8, p.colors.length)}\n#\n${rows.join('\n')}\n`
}

/** Plain hex list, one per line, with names. */
export const toText = (p: ExportPalette): string => `${p.colors.map((s) => `${s.hex}  ${oneLine(s.name, 60)}${s.role ? ` (${oneLine(s.role, 60)})` : ''}`).join('\n')}\n`

class Bytes {
  private parts: number[] = []
  u8(v: number) { this.parts.push(v & 255); return this }
  u16(v: number) { return this.u8(v >> 8).u8(v) }
  u32(v: number) { return this.u16(v >>> 16).u16(v & 0xffff) }
  f32(v: number) { const b = new DataView(new ArrayBuffer(4)); b.setFloat32(0, v); for (let i = 0; i < 4; i++) this.u8(b.getUint8(i)); return this }
  ascii(s: string) { for (const ch of s) this.u8(ch.charCodeAt(0)); return this }
  utf16(s: string) { for (let i = 0; i < s.length; i++) this.u16(s.charCodeAt(i)); return this }
  get length() { return this.parts.length }
  bytes() { return Uint8Array.from(this.parts) }
}

/**
 * Adobe Swatch Exchange (.ase) for Illustrator, Photoshop, InDesign and Affinity: one group named after the palette.
 * RGB by default; CMYK when `cmyk` returns values (a print profile is chosen).
 */
export function toAse(p: ExportPalette, cmyk?: CmykOf): Uint8Array {
  const block = (type: number, body: Bytes) => new Bytes().u16(type).u32(body.length).bytes()
  const named = (name: string) => new Bytes().u16(name.length + 1).utf16(name).u16(0)
  const blocks: Uint8Array[] = []
  const g = named(p.name)
  blocks.push(concat(block(0xc001, g), g.bytes()))
  for (const s of p.colors) {
    const b = named(s.name || s.hex)
    const k = cmyk?.(s)
    if (k) { b.ascii('CMYK'); for (const v of k) b.f32(v) }
    else { b.ascii('RGB '); for (const v of parseHex(s.hex) ?? [0, 0, 0]) b.f32(v) }
    b.u16(2) // normal (process) colour
    blocks.push(concat(block(0x0001, b), b.bytes()))
  }
  blocks.push(block(0xc002, new Bytes()))
  return concat(new Bytes().ascii('ASEF').u16(1).u16(0).u32(blocks.length).bytes(), ...blocks)
}

/** Photoshop swatches (.aco), version 1 then version 2 with names, as Photoshop writes them. */
export function toAco(p: ExportPalette): Uint8Array {
  const b = new Bytes()
  const rgb16 = (s: Swatch) => (parseHex(s.hex) ?? [0, 0, 0]).map((v) => Math.round(v * 255) * 257)
  b.u16(1).u16(p.colors.length)
  for (const s of p.colors) { const [r, g, bl] = rgb16(s); b.u16(0).u16(r ?? 0).u16(g ?? 0).u16(bl ?? 0).u16(0) }
  b.u16(2).u16(p.colors.length)
  for (const s of p.colors) {
    const [r, g, bl] = rgb16(s)
    const name = s.name || s.hex
    b.u16(0).u16(r ?? 0).u16(g ?? 0).u16(bl ?? 0).u16(0).u32(name.length + 1).utf16(name).u16(0)
  }
  return b.bytes()
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0))
  let o = 0
  for (const x of parts) { out.set(x, o); o += x.length }
  return out
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * A swatch card as SVG at real size (mm): each colour with its name, hex, OKLCH, value and, if given, CMYK.
 * Text sits on white below each chip, so it reads whatever the colour.
 */
export function toSvgCard(p: ExportPalette, o: { cmyk?: CmykOf; chipMm?: number } = {}): string {
  const chip = o.chipMm ?? 30, gap = 4, pad = 8, textH = o.cmyk ? 22 : 18
  const n = p.colors.length
  const w = pad * 2 + n * chip + (n - 1) * gap, h = pad * 2 + 8 + chip + textH
  const font = 'font-family="Helvetica Neue, Helvetica, Arial, sans-serif"'
  const items = p.colors.map((s, i) => {
    const x = pad + i * (chip + gap), y = pad + 8
    const lab = oklabToLab(oklchToOklab(s.lch))
    const k = o.cmyk?.(s)
    const lines = [
      `<text x="${x}" y="${y + chip + 5}" font-size="3.2" font-weight="600">${esc(s.name || s.hex)}</text>`,
      `<text x="${x}" y="${y + chip + 9.5}" font-size="2.5">${s.hex.toUpperCase()} · value ${Math.round(toe(s.lch.l) * 100)}</text>`,
      `<text x="${x}" y="${y + chip + 13.5}" font-size="2.2" fill="#555">${esc(oklchCss(s))}</text>`,
      `<text x="${x}" y="${y + chip + 17.5}" font-size="2.2" fill="#555">Lab ${lab.map((v) => v.toFixed(1)).join(' ')}</text>`,
      ...(k ? [`<text x="${x}" y="${y + chip + 21.5}" font-size="2.2" fill="#555">CMYK ${k.map((v) => Math.round(v * 100)).join(' ')}</text>`] : []),
    ]
    return `<rect x="${x}" y="${y}" width="${chip}" height="${chip}" rx="1.5" fill="${s.hex}" stroke="#0000001a" stroke-width="0.2"/>\n${lines.join('\n')}`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}" ${font}>\n<rect width="${w}" height="${h}" fill="#fff"/>\n<text x="${pad}" y="${pad + 3}" font-size="4" font-weight="600">${esc(p.name)}</text>\n${items.join('\n')}\n</svg>\n`
}
