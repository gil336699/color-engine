// The palette file every app reads and writes, plus pasting colours in and sharing a palette as a link.
import type { Recipe } from './generate'
import { cleanPath } from './mood'
import { CHORDS, renamed } from './generate'
import { isHex, oklchToRgb, parseHex, rgbToOklch, toHex } from './spaces'
import { fit } from './gamut'
import type { Gamut, Hex, Swatch } from './types'
import { normalShares } from './composition'

export const PALETTE_SCHEMA = 'color-studio/palette'
export const PALETTE_VERSION = 1

export interface PaletteColor {
  readonly hex: Hex
  readonly name?: string
  readonly role?: string
  /** OKLCH (hue null when grey). Present when the colour is outside sRGB (Display P3), so it is kept exactly. */
  readonly oklch?: readonly [number, number, number | null]
  readonly locked?: boolean
  /** The colour's share of the picture (0..1). Kept only when every colour in the file has one. */
  readonly share?: number
}

export interface PaletteDoc {
  readonly schema: typeof PALETTE_SCHEMA
  readonly version: number
  readonly name: string
  readonly gamut: Gamut
  readonly colors: readonly PaletteColor[]
  readonly recipe?: Recipe
}

/** A read palette, with a note when something in it was left out (an unknown rule, colours past 64). */
export type Parsed = { ok: true; doc: PaletteDoc; note?: string } | { ok: false; error: string }

/** Most colours a palette holds. */
export const MAX_COLORS = 64

const RULES: readonly Recipe['rule'][] = ['value-plan', 'sunflower', 'harmony', 'data', 'value-series', 'accent', 'chord', 'mood']
const SCHEMES: readonly string[] = ['analogous', 'complementary', 'split', 'triad', 'square']
const DATA_KINDS: readonly string[] = ['categorical', 'sequential', 'diverging']
const num = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi

/**
 * A recipe from a file or link, checked field by field. A rule this version does not know (from a newer app) gives
 * no recipe: the colours still open as they are, and `unknown` names the rule for the message.
 */
export function cleanRecipe(raw: unknown): { recipe?: Recipe; unknown?: string } {
  if (!raw || typeof raw !== 'object') return {}
  const o = raw as Record<string, unknown>
  if (typeof o.rule !== 'string') return {}
  if (!RULES.includes(o.rule as Recipe['rule'])) return { unknown: o.rule.slice(0, 40) }
  if (!num(o.seed, 0, 2 ** 32) || !num(o.n, 1, MAX_COLORS)) return {}
  const r: Record<string, unknown> = { rule: o.rule, seed: Math.round(o.seed), n: Math.round(o.n) }
  if (num(o.hue, -1e6, 1e6)) r.hue = o.hue
  if (num(o.families, 1, MAX_COLORS)) r.families = Math.round(o.families)
  if (typeof o.scheme === 'string' && SCHEMES.includes(o.scheme)) r.scheme = o.scheme
  if (typeof o.data === 'string' && DATA_KINDS.includes(o.data)) r.data = o.data
  if (num(o.light, 0, 100)) r.light = o.light
  if (num(o.dark, 0, 100)) r.dark = o.dark
  if (num(o.strength, 0, 1)) r.strength = o.strength
  if (typeof o.chord === 'string' && Object.hasOwn(CHORDS, o.chord)) r.chord = o.chord
  if (o.circle === 'fifths' || o.circle === 'chromatic') r.circle = o.circle
  if (num(o.inversion, 0, 3)) r.inversion = Math.round(o.inversion)
  const path = cleanPath(o.path)
  if (path) r.path = path
  return { recipe: r as unknown as Recipe }
}

/** Does an OKLCH colour fit to the given hex in sRGB, within one step per channel? */
function agrees(hex: string, lch: { l: number; c: number; h: number }): boolean {
  const a = parseHex(hex), b = parseHex(toHex(fit(lch, 'srgb')))
  return !!a && !!b && a.every((v, i) => Math.abs(v - (b[i] as number)) <= 1.5 / 255)
}

const notes = (...list: (string | undefined)[]): { note?: string } => {
  const t = list.filter(Boolean).join(' ')
  return t ? { note: t } : {}
}
const unknownNote = (rule?: string) => (rule ? `This palette was made with a rule this version does not know (${rule}). Its colours are opened as they are.` : undefined)
const cutNote = (n: number) => (n > MAX_COLORS ? `Only the first ${MAX_COLORS} of ${n} colours were opened.` : undefined)

const r4 = (v: number) => Math.round(v * 1e4) / 1e4

/** A palette as a file. */
export function toDoc(list: readonly Swatch[], o: { name?: string; gamut?: Gamut; recipe?: Recipe; locked?: readonly boolean[]; shares?: readonly number[] } = {}): PaletteDoc {
  const gamut = o.gamut ?? 'srgb'
  const shares = o.shares && o.shares.length === list.length ? normalShares(o.shares) : null
  const colors = list.map((s, i): PaletteColor => {
    const wide = gamut !== 'srgb' && toHex(oklchToRgb(s.lch)) !== s.hex
    return {
      hex: s.hex,
      ...(s.name ? { name: s.name } : {}),
      ...(s.role ? { role: s.role } : {}),
      ...(wide ? { oklch: [r4(s.lch.l), r4(s.lch.c), Number.isFinite(s.lch.h) ? r4(s.lch.h) : null] as const } : {}),
      ...(o.locked?.[i] ? { locked: true } : {}),
      ...(shares ? { share: r4(shares[i] ?? 0) } : {}),
    }
  })
  return { schema: PALETTE_SCHEMA, version: PALETTE_VERSION, name: o.name ?? 'Palette', gamut, colors, ...(o.recipe ? { recipe: o.recipe } : {}) }
}

/** The swatches in a file. Colours without a name get one. */
export function docSwatches(doc: PaletteDoc): Swatch[] {
  const list = doc.colors.map((c): Swatch => {
    const lch = c.oklch ? { l: c.oklch[0], c: c.oklch[1], h: c.oklch[2] ?? NaN } : rgbToOklch(parseHex(c.hex) ?? [0, 0, 0])
    return { lch, hex: c.hex, name: c.name ?? '', ...(c.role ? { role: c.role } : {}) }
  })
  return renamed(list, list.map((s) => (s.name ? s : null)))
}

const docOf = (hexes: string[], name = 'Pasted palette', names: readonly string[] = []): PaletteDoc => ({
  schema: PALETTE_SCHEMA, version: PALETTE_VERSION, name, gamut: 'srgb',
  colors: hexes.slice(0, MAX_COLORS).map((h, i) => ({ hex: h.toLowerCase() as Hex, ...(names[i] ? { name: names[i].slice(0, 60) } : {}) })),
})

function checkDoc(o: Record<string, unknown>): Parsed {
  if (typeof o.version !== 'number' || o.version < 1) return { ok: false, error: 'This palette file has no version number, so it cannot be read safely.' }
  if (o.version > PALETTE_VERSION) return { ok: false, error: `This palette was made by a newer Color Studio (file version ${o.version}). Update the app to open it.` }
  if (!Array.isArray(o.colors) || o.colors.length === 0) return { ok: false, error: 'This palette file has no colours in it.' }
  const colors: PaletteColor[] = []
  for (const c of o.colors as unknown[]) {
    const cc = c as Record<string, unknown> | null
    if (!cc || !isHex(cc.hex)) return { ok: false, error: 'A colour in this file has no valid hex value (like #3a7bd5).' }
    const w: unknown[] | null = Array.isArray(cc.oklch) ? (cc.oklch as unknown[]) : null
    // OKLCH is kept only when it is a real colour that agrees with the hex (its sRGB fit is the hex, within a step).
    const ok = !!w && w.length === 3 && num(w[0], 0, 1) && num(w[1], 0, 0.5) && (w[2] === null || num(w[2], -1e4, 1e4))
      && agrees(cc.hex as string, { l: w[0] as number, c: w[1] as number, h: typeof w[2] === 'number' ? w[2] : NaN })
    colors.push({
      hex: cc.hex.toLowerCase() as Hex,
      ...(typeof cc.name === 'string' ? { name: cc.name.slice(0, 60) } : {}),
      ...(typeof cc.role === 'string' ? { role: cc.role.slice(0, 60) } : {}),
      ...(ok && w ? { oklch: [w[0] as number, w[1] as number, typeof w[2] === 'number' ? w[2] : null] as const } : {}),
      ...(cc.locked === true ? { locked: true } : {}),
      ...(num(cc.share, 0, 1) ? { share: cc.share } : {}),
    })
  }
  const gamut: Gamut = o.gamut === 'p3' ? 'p3' : 'srgb'
  const { recipe, unknown } = cleanRecipe(o.recipe)
  return {
    ok: true,
    doc: { schema: PALETTE_SCHEMA, version: PALETTE_VERSION, name: typeof o.name === 'string' ? o.name.slice(0, 80) : 'Palette', gamut, colors: wholeShares(colors.slice(0, MAX_COLORS)), ...(recipe ? { recipe } : {}) },
    ...notes(unknownNote(unknown), cutNote(colors.length)),
  }
}

/**
 * Read colours from text: a Color Studio file, a JSON list of hex codes, a GIMP palette, CSS, a Coolors link, or any
 * text with hex codes in it. Bad input gets a plain message and changes nothing.
 */
export function parsePalette(text: string): Parsed {
  const t = text.trim()
  if (!t) return { ok: false, error: 'Nothing to read. Paste hex codes like #3a7bd5, a palette file or a Coolors link.' }
  // Images and other binary files read as text are full of control characters (a PNG starts with \x89PNG and NULs).
  let control = 0
  for (let i = 0; i < Math.min(t.length, 4096); i++) {
    const c = t.charCodeAt(i)
    if (c <= 8 || (c >= 14 && c <= 31) || c === 0xfffd) control++
  }
  if (/^\uFFFD?PNG/.test(t) || control > 8) return { ok: false, error: 'This looks like an image or another binary file. Color Studio opens palette files, CSS, GIMP palettes and text with hex codes.' }
  if (t.startsWith('{') || t.startsWith('[')) {
    try {
      const j = JSON.parse(t) as unknown
      if (Array.isArray(j) && j.every((x) => typeof x === 'string' && parseHex(x))) return { ok: true, doc: docOf(j.map((x: string) => toHex(parseHex(x) as [number, number, number]))), ...notes(cutNote(j.length)) }
      if (j && typeof j === 'object' && (j as Record<string, unknown>).schema === PALETTE_SCHEMA) return checkDoc(j as Record<string, unknown>)
    } catch { /* not JSON: fall through to text */ }
  }
  if (/^GIMP Palette/.test(t)) {
    const name = /^Name:[ \t]*(\S.*)$/m.exec(t)?.[1]?.trim()
    const rgba = /^Channels:[ \t]*RGBA/m.test(t)
    const hexes: string[] = [], names: string[] = []
    for (const line of t.split(/\r?\n/)) {
      const m = (rgba ? /^\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})\s+\d{1,3}(?:\s+(.*))?$/ : /^\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})(?:\s+(.*))?$/).exec(line)
      if (!m) continue
      hexes.push(toHex([Number(m[1]) / 255, Number(m[2]) / 255, Number(m[3]) / 255]))
      const label = (m[4] ?? '').trim()
      names.push(label && label !== 'Untitled' && !/^#?[0-9a-f]{6}$/i.test(label) ? label : '')
    }
    if (hexes.length) return { ok: true, doc: docOf(hexes, name, names), ...notes(cutNote(hexes.length)) }
  }
  // Links (coolors.co/…, coolors.co/palette/…) lose their address first, so only the codes after the last / are left.
  const u = t.replace(/https?:\/\/(?:[^\s/]+\/)+/gi, ' ')
  // #rrggbbaa (alpha dropped), #rrggbb or a bare rrggbb, and the short #rgb.
  const HEX = /#[0-9a-f]{8}\b|(?:#|\b)[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi
  const found = u.match(HEX) ?? []
  // A bare six-letter word made only of a–f ("decade", "facade") is a word, not a colour, unless the text is nothing
  // but hex codes. With a # or a digit in it, it is a colour.
  const onlyHex = u.replace(HEX, '').replace(/[\s,;\-"'[\]()]/g, '') === ''
  const kept = found.filter((h) => h.startsWith('#') || /\d/.test(h) || onlyHex)
  const long = (h: string) => {
    const x = h.replace('#', '').toLowerCase()
    return `#${x.length === 3 ? x.replace(/./g, (c) => c + c) : x.slice(0, 6)}`
  }
  const hexes = kept.map(long).filter((h) => isHex(h))
  if (hexes.length === 0) return { ok: false, error: 'No colours found. Paste hex codes like #3a7bd5, a palette file or a Coolors link.' }
  const alpha = kept.some((h) => h.length === 9) ? 'Transparency (the last two digits of #rrggbbaa) was left out: a palette colour is solid.' : undefined
  return { ok: true, doc: docOf(hexes), ...notes(cutNote(hexes.length), alpha) }
}

/** A palette as the text after # in a link: colours, name, gamut, wide colours and the recipe. */
export function shareHash(doc: PaletteDoc): string {
  const q = new URLSearchParams()
  q.set('p', doc.colors.map((c) => c.hex.slice(1)).join('-'))
  if (doc.name) q.set('n', doc.name)
  if (doc.gamut !== 'srgb') q.set('g', doc.gamut)
  const wide = doc.colors.map((c) => (c.oklch ? `${c.oklch[0]},${c.oklch[1]},${c.oklch[2] ?? ''}` : '')).join(';')
  if (wide.replace(/;/g, '')) q.set('o', wide)
  const names = doc.colors.map((c) => (c.name ?? '').replace(/~/g, '-')).join('~')
  if (names.replace(/~/g, '')) q.set('c', names)
  const roles = doc.colors.map((c) => c.role ?? '').join('~')
  if (roles.replace(/~/g, '')) q.set('ro', roles)
  if (doc.colors.some((c) => c.locked)) q.set('k', doc.colors.map((c) => (c.locked ? '1' : '0')).join(''))
  if (doc.recipe) q.set('r', JSON.stringify(doc.recipe))
  const sh = docShares(doc)
  if (sh) q.set('w', sh.map((v) => Math.round(v * 1000) / 1000).join(','))
  return q.toString()
}

/** Read a shared link's hash (with or without the leading #). Null when it holds no palette. */
export function parseShare(hash: string): PaletteDoc | null {
  const q = new URLSearchParams(hash.replace(/^#/, ''))
  const p = q.get('p')
  if (!p) return null
  const hexes = p.split('-').map((h) => `#${h.toLowerCase()}`)
  if (!hexes.length || !hexes.every(isHex)) return null
  const wide = (q.get('o') ?? '').split(';')
  const names = (q.get('c') ?? '').split('~')
  const roles = (q.get('ro') ?? '').split('~')
  const locks = q.get('k') ?? ''
  const weights = (q.get('w') ?? '').split(',').map((x) => (x.trim() === '' ? NaN : Number(x)))
  let recipe: Recipe | undefined
  try { recipe = cleanRecipe(JSON.parse(q.get('r') ?? 'null')).recipe } catch { recipe = undefined }
  const colors = hexes.slice(0, MAX_COLORS).map((hex, i): PaletteColor => {
    const w = wide[i]?.split(',').map((x) => (x === '' ? null : Number(x)))
    const ok = w && w.length === 3 && typeof w[0] === 'number' && typeof w[1] === 'number' && Number.isFinite(w[0]) && Number.isFinite(w[1])
    return {
      hex: hex as Hex,
      ...(names[i] ? { name: names[i]!.slice(0, 60) } : {}),
      ...(roles[i] ? { role: roles[i]!.slice(0, 60) } : {}),
      ...(locks[i] === '1' ? { locked: true } : {}),
      ...(ok ? { oklch: [w[0] as number, w[1] as number, typeof w[2] === 'number' && Number.isFinite(w[2]) ? w[2] : null] as const } : {}),
      ...(num(weights[i], 0, 1) ? { share: weights[i] as number } : {}),
    }
  })
  return { schema: PALETTE_SCHEMA, version: PALETTE_VERSION, name: (q.get('n') ?? 'Shared palette').slice(0, 80), gamut: q.get('g') === 'p3' ? 'p3' : 'srgb', colors: wholeShares(colors), ...(recipe ? { recipe } : {}) }
}

/**
 * Shares are all or nothing: kept, scaled to add up to 1, only when every colour has one and they add up to more than 0.
 * A file with shares on some colours only (hand-edited, or cut at 64 colours) opens with none.
 */
function wholeShares(colors: PaletteColor[]): PaletteColor[] {
  const all = colors.length > 0 && colors.every((c) => typeof c.share === 'number')
  const total = all ? colors.reduce((a, c) => a + (c.share ?? 0), 0) : 0
  if (all && total > 0) return colors.map((c) => ({ ...c, share: (c.share ?? 0) / total }))
  return colors.map((c) => { if (c.share === undefined) return c; const { share: _drop, ...rest } = c; void _drop; return rest })
}

/** The shares in a file, one per colour, or null when it has none. */
export function docShares(doc: PaletteDoc): number[] | null {
  return doc.colors.length && doc.colors.every((c) => typeof c.share === 'number') ? normalShares(doc.colors.map((c) => c.share ?? 0)) : null
}

/** sRGB fallback for any OKLCH colour, for formats that only take hex. */
export const hexOf = (s: Swatch): Hex => s.hex ?? toHex(fit(s.lch))
