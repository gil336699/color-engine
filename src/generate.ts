// Palette generators. Every rule plans lightness first (value structure carries an image), then hue, then chroma as a
// share of what the gamut can hold at that lightness and hue, so nothing needs clipping. A recipe (rule + seed + a few
// numbers) always gives the same palette, in every app.
import { simulate } from './cvd'
import { deltaEOK } from './difference'
import { cMax, cusp, fit } from './gamut'
import { DEFAULT_PATH, moodFlow, type Station } from './mood'
import { namesFor } from './names'
import { mulberry32 } from './random'
import { isBlueHue, rgbToOklab, rgbToOklch, toHex, toeInv, valueOf } from './spaces'
import type { Gamut, Oklab, Oklch, Swatch } from './types'

/** 360° / φ²: the turn between sunflower seeds (Vogel 1979). Spreads hues evenly with no clumps. */
export const GOLDEN_ANGLE = 360 / ((1 + Math.sqrt(5)) / 2) ** 2

export type Rule = 'value-plan' | 'sunflower' | 'harmony' | 'data' | 'value-series' | 'accent' | 'chord' | 'mood'
export type HarmonyScheme = 'analogous' | 'complementary' | 'split' | 'triad' | 'square'
export type DataKind = 'categorical' | 'sequential' | 'diverging'
export type ChordType = 'power' | 'major' | 'minor' | 'sus2' | 'sus4' | 'dim' | 'aug' | 'maj7' | 'min7' | 'dom7'
/** How the 12 notes go round the hue wheel: the circle of fifths (Scriabin's order; related notes are neighbours) or one semitone per 30°. */
export type NoteCircle = 'fifths' | 'chromatic'

/** Chords as semitones above the root. */
export const CHORDS: Record<ChordType, { readonly name: string; readonly steps: readonly number[] }> = {
  power: { name: 'Fifth (power chord)', steps: [0, 7] },
  major: { name: 'Major', steps: [0, 4, 7] },
  minor: { name: 'Minor', steps: [0, 3, 7] },
  sus2: { name: 'Suspended 2nd', steps: [0, 2, 7] },
  sus4: { name: 'Suspended 4th', steps: [0, 5, 7] },
  dim: { name: 'Diminished', steps: [0, 3, 6] },
  aug: { name: 'Augmented', steps: [0, 4, 8] },
  maj7: { name: 'Major 7th', steps: [0, 4, 7, 11] },
  min7: { name: 'Minor 7th', steps: [0, 3, 7, 10] },
  dom7: { name: 'Dominant 7th', steps: [0, 4, 7, 10] },
}
export const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'] as const
/** The OKLCH hue of the note C: red, a convention (Scriabin's C was red too), so chord colours can carry note names. */
export const C_HUE = 29
const INTERVAL_NAMES = ['Root', 'Minor 2nd', 'Major 2nd', 'Minor 3rd', 'Major 3rd', '4th', 'Flat 5th', '5th', 'Sharp 5th', 'Major 6th', 'Minor 7th', 'Major 7th']
/** Where a note sits on the wheel, in 30° steps from C. */
const wheelStep = (semitone: number, circle: NoteCircle) => { const pc = ((semitone % 12) + 12) % 12; return circle === 'fifths' ? (pc * 7) % 12 : pc }
/** The note nearest a hue, as semitones above C. ×7 undoes itself mod 12, so the circle of fifths reads back the same way. */
export function noteOfHue(h: number, circle: NoteCircle = 'fifths'): number {
  const step = ((Math.round((h - C_HUE) / 30) % 12) + 12) % 12
  return circle === 'fifths' ? (step * 7) % 12 : step
}

export interface Recipe {
  readonly rule: Rule
  /** Any 32-bit integer. The same seed always gives the same palette. */
  readonly seed: number
  /** How many colours (the accent set always has 5 roles). */
  readonly n: number
  /** Base hue in OKLCH degrees; when missing, the seed picks it. */
  readonly hue?: number
  /** Value plan: how many hue families; missing means every colour gets its own hue. */
  readonly families?: number
  readonly scheme?: HarmonyScheme
  readonly data?: DataKind
  /** Value (CIELAB L*, 0 black to 100 white) of the lightest and the darkest colour. */
  readonly light?: number
  readonly dark?: number
  /** Share of the most chroma each colour can hold, 0 to 1. */
  readonly strength?: number
  /** Chord: which chord, the note order round the wheel, and the inversion (which note is the bass, so the darkest). */
  readonly chord?: ChordType
  readonly circle?: NoteCircle
  readonly inversion?: number
  /** Mood flow: the path through feeling, 1 to 4 stations of [warm, heavy, active] (Ou et al. 2018's scales). */
  readonly path?: readonly Station[]
}

export const RULE_NAMES: Record<Rule, string> = {
  'value-plan': 'Value plan', sunflower: 'Sunflower', harmony: 'Harmony', data: 'Chart colours', 'value-series': 'Value series', accent: 'Accent set', chord: 'Chord', mood: 'Mood flow',
}

const norm = (h: number) => ((h % 360) + 360) % 360
/** Calmer near white and black, as paint and ink are (OKLab L). */
const calm = (l: number) => Math.max(0.25, 1 - ((l - 0.62) / 0.4) ** 2)
/**
 * A colour at a value (CIELAB L*, 0 to 100), a hue and a share of the wall's chroma. Value depends on chroma as well as
 * OKLab L (a vivid colour at the same L has a different luminance), so L is solved for: a few secant steps from the grey
 * guess, kept inside a bracket, to within 0.02 of the target. `shape` scales the chroma by lightness (calmer near white
 * and black) and `cap` limits it, both inside the solve, so the value still lands where it was planned.
 */
export function at(value: number, h: number, share: number, gamut: Gamut, shape?: (l: number) => number, cap = Infinity): Oklch {
  const hh = norm(h)
  const k = Math.min(1, Math.max(0, share))
  const target = Math.min(100, Math.max(0, value))
  const make = (l: number): Oklch => ({ l, c: Math.min(cap, cMax(l, hh, gamut) * k * (shape ? shape(l) : 1)), h: hh })
  const err = (l: number) => valueOf(make(l)) - target
  let lo = 0, hi = 1
  let a = toeInv(target / 100), fa = err(a)
  if (Math.abs(fa) < 0.02) return make(a)
  let b = Math.min(1, Math.max(0, a - fa / 100)), fb = err(b)
  for (let i = 0; i < 40 && Math.abs(fb) >= 0.02; i++) {
    if (fa < 0) lo = Math.max(lo, a); else hi = Math.min(hi, a)
    if (fb < 0) lo = Math.max(lo, b); else hi = Math.min(hi, b)
    let next = fb !== fa ? b - (fb * (b - a)) / (fb - fa) : (lo + hi) / 2
    if (!(next > lo && next < hi)) next = (lo + hi) / 2
    a = b; fa = fb
    b = next; fb = err(b)
  }
  return make(b)
}
const steps = (n: number, from: number, to: number) => Array.from({ length: n }, (_, i) => from + (to - from) * (n === 1 ? 0.5 : i / (n - 1)))

/** Fit a colour into the gamut and make a swatch of it (named later, with the whole palette). */
export function makeSwatch(p: Oklch, gamut: Gamut = 'srgb', name = '', role?: string): Swatch {
  const rgb = fit(p, gamut)
  const lch = rgbToOklch(rgb, gamut)
  const hex = toHex(gamut === 'srgb' ? rgb : fit(lch, 'srgb'))
  return role === undefined ? { lch, hex, name } : { lch, hex, name, role }
}

type Plan = { lch: Oklch; role?: string }[]

/**
 * With a base hue set, the seed no longer picks the hue, so it picks where the golden-angle walk starts and which way it
 * turns. Shuffle still gives new palettes, all built from the chosen hue.
 */
function walk(r: Recipe, rand: () => number, k: number): (i: number) => number {
  if (r.hue === undefined || k < 2) return (i) => i
  const start = Math.floor(rand() * k), dir = rand() < 0.5 ? -1 : 1
  return (i) => dir * ((i + start) % k)
}

function valuePlan(r: Recipe, base: number, rand: () => number, gamut: Gamut): Plan {
  const n = r.n, k = Math.max(1, Math.min(n, Math.round(r.families ?? n)))
  const share = r.strength ?? 0.6
  const step = walk(r, rand, k)
  return steps(n, r.light ?? 95, r.dark ?? 22).map((v, i) => {
    const family = step(k === n ? i : i % k)
    const jitter = k === n ? 0 : (rand() - 0.5) * 24
    return { lch: at(v, base + family * GOLDEN_ANGLE + jitter, share, gamut, calm) }
  })
}

function sunflower(r: Recipe, base: number, rand: () => number, gamut: Gamut): Plan {
  const top = r.light ?? 88, bottom = r.dark ?? 40, share = r.strength ?? 0.75
  const step = walk(r, rand, r.n)
  return Array.from({ length: r.n }, (_, i) => {
    const radius = Math.sqrt((i + 0.5) / r.n) // even area per seed, as in a sunflower head
    return { lch: at(top + (bottom - top) * radius, base + step(i) * GOLDEN_ANGLE, share, gamut) }
  })
}

export const SCHEME_OFFSETS: Record<HarmonyScheme, readonly number[]> = {
  analogous: [0, 30, -30, 60, -60], complementary: [0, 180], split: [0, 150, 210], triad: [0, 120, 240], square: [0, 90, 180, 270],
}

function harmony(r: Recipe, base: number, rand: () => number, gamut: Gamut): Plan {
  const offs = SCHEME_OFFSETS[r.scheme ?? 'analogous']
  const k = offs.length, start = Math.floor(rand() * k), share = r.strength ?? 0.65
  return steps(r.n, r.light ?? 92, r.dark ?? 25).map((v, i) => {
    const lap = Math.floor(i / k)
    return { lch: at(v, base + (offs[(i + start) % k] ?? 0) + (lap % 2 ? -1 : 1) * 8 * Math.ceil(lap / 2), share, gamut, calm) }
  })
}

/**
 * A chord as colours (research note 14). Voicing is value: the notes from the bass up get values from dark to light, so
 * lighter always sounds higher (the best-supported pairing of sight and sound). An inversion moves the lowest notes up an
 * octave, so another note becomes the bass and the darkest colour. Chroma is loudness. Hue as the note name is an
 * analogy with no evidence behind it: 30° per step, round the circle of fifths unless asked otherwise. More colours than
 * notes double the chord an octave up (same hues, lighter); fewer drop the top notes.
 */
function chordPlan(r: Recipe, base: number, gamut: Gamut): Plan {
  const tones = CHORDS[r.chord ?? 'major'].steps
  const circle = r.circle ?? 'fifths'
  const k = Math.max(0, Math.min(tones.length - 1, Math.round(r.inversion ?? 0)))
  const voiced = [...tones.slice(k), ...tones.slice(0, k).map((t) => t + 12)]
  const notes = Array.from({ length: r.n }, (_, j) => (voiced[j % voiced.length] ?? 0) + 12 * Math.floor(j / voiced.length))
  const rootNote = noteOfHue(base, circle)
  const vals = steps(r.n, r.dark ?? 22, r.light ?? 92)
  const share = r.strength ?? 0.7
  return notes.map((s, j) => {
    const pc = ((s % 12) + 12) % 12
    const octave = j >= voiced.length ? ' (octave up)' : ''
    return { lch: at(vals[j] ?? 50, base + 30 * wheelStep(s, circle), share, gamut, calm), role: `${INTERVAL_NAMES[pc] ?? 'Note'} · ${NOTE_NAMES[(rootNote + pc) % 12] ?? ''}${octave}` }
  })
}

/** Mood flow: colours along a path through feeling, each named by how it reads (only the scales it leans on). */
function moodPlan(r: Recipe, base: number, gamut: Gamut): Plan {
  const word = (v: number, hi: string, lo: string) => (v > 0.5 ? hi : v < -0.5 ? lo : '')
  return moodFlow(r.path ?? DEFAULT_PATH, r.n, gamut, base).map((c) => {
    const words = [word(c.got.warm, 'warm', 'cool'), word(c.got.heavy, 'heavy', 'light'), word(c.got.active, 'active', 'passive')].filter(Boolean)
    return { lch: c.lch, role: `${words.length ? words.join(', ') : 'neutral'}${c.reached ? '' : ' (closest reachable)'}` }
  })
}

/** Viewer-independent distance for picking chart colours: the smallest of normal, deutan and protan ΔEOK. */
function triple(p: Oklch, gamut: Gamut): [Oklab, Oklab, Oklab] {
  const rgb = fit(gamut === 'srgb' ? p : rgbToOklch(fit(p, gamut), gamut), 'srgb')
  return [rgbToOklab(rgb), rgbToOklab(simulate(rgb, 'deutan')), rgbToOklab(simulate(rgb, 'protan'))]
}
const tripleDistance = (a: [Oklab, Oklab, Oklab], b: [Oklab, Oklab, Oklab]) => Math.min(deltaEOK(a[0], b[0]), deltaEOK(a[1], b[1]), deltaEOK(a[2], b[2]))

/**
 * Categorical chart colours: greedy farthest-point picking from a grid of hues and four values (L* 42 to 80, kept
 * visible on black and white in the spirit of Colorgorical), each new colour as far as it can be from the picked ones
 * for normal, deutan and protan viewers at once. Dark yellows (olive) are discounted, also in Colorgorical's spirit.
 *
 * Locked colours count as picked already, so the rest keep away from them too. The seed still picks the first new
 * colour, but only from the half of the grid farthest from the locked ones.
 *
 * With a press's `wall`, the grid holds only colours it can print. Fitting them to the press afterwards would pull
 * colours that were far apart on a screen close together.
 */
function categorical(r: Recipe, rand: () => number, gamut: Gamut, locked: readonly (Swatch | null | undefined)[], wall?: ChromaWall): Plan {
  const pool: { lch: Oklch; t: [Oklab, Oklab, Oklab]; tau: number }[] = []
  const share = r.strength ?? 0.85
  for (const v of [42, 55, 68, 80]) for (let h = 0; h < 360; h += 5) {
    const full = at(v, h, share, gamut, undefined, 0.24)
    const lch = wall ? { ...full, c: Math.min(full.c, wall(full.l, full.h)) } : full
    const tau = h > 70 && h < 138 && v < 60 ? 0.75 : 1
    pool.push({ lch, t: triple(lch, gamut), tau })
  }
  const held = locked.slice(0, r.n).flatMap((s) => (s ? [{ lch: s.lch, t: triple(s.lch, gamut), tau: 1 }] : []))
  let starts = pool
  if (held.length) {
    const gap = new Map(pool.map((q) => [q, q.tau * Math.min(...held.map((p) => tripleDistance(p.t, q.t)))]))
    starts = [...pool].sort((a, b) => (gap.get(b) ?? 0) - (gap.get(a) ?? 0)).slice(0, pool.length / 2)
  }
  const first = starts[Math.floor(rand() * starts.length)]
  if (!first) return []
  const picked = held.length < r.n ? [...held, first] : held
  while (picked.length < r.n) {
    let best = pool[0], score = -1
    for (const q of pool) {
      if (picked.includes(q)) continue
      let d = Infinity
      for (const p of picked) d = Math.min(d, tripleDistance(p.t, q.t))
      if (d * q.tau > score) { score = d * q.tau; best = q }
    }
    if (!best) break
    picked.push(best)
  }
  // Locked colours stay in their places; the new ones fill the others in the order they were picked.
  const fresh = picked.slice(held.length)
  let next = 0
  return Array.from({ length: r.n }, (_, i) => ({ lch: (locked[i] ?? fresh[next++] ?? first).lch }))
}

function sequential(r: Recipe, base: number, rand: () => number, gamut: Gamut): Plan {
  const turn = (rand() - 0.5) * 80 // a gentle hue turn along the ramp, as viridis-like maps use; lightness carries order
  const share = r.strength ?? 0.8
  return steps(r.n, r.light ?? 95, r.dark ?? 25).map((v, i) => {
    const t = r.n === 1 ? 0.5 : i / (r.n - 1)
    return { lch: at(v, base + turn * t, share, gamut, calm) }
  })
}

function diverging(r: Recipe, base: number, rand: () => number, gamut: Gamut): Plan {
  const other = base + 180 + (rand() - 0.5) * 40
  const share = r.strength ?? 0.8, mid = r.light ?? 95, end = r.dark ?? 35
  return Array.from({ length: r.n }, (_, i) => {
    const t = r.n === 1 ? 0.5 : i / (r.n - 1)
    const d = Math.abs(t - 0.5) * 2 // 0 in the middle, 1 at both ends
    return { lch: at(mid + (end - mid) * d, t < 0.5 ? base : other, share, gamut, (l) => Math.min(1, d * 1.6) * calm(l)) }
  })
}

/**
 * Painters: one hue in even value steps, light to dark. Lights lean warm and shadows cool by a few degrees. The warm lean
 * goes the short way to h 70, which for a blue base (`isBlueHue`, 250–290°) turns through purple. Blue already looks more
 * purple as it lightens (Hung & Berns 1995, still 10–33° in OKLab), so a blue base keeps its lights at the base hue.
 */
function valueSeries(r: Recipe, base: number, gamut: Gamut): Plan {
  const warm = 70, cool = 265, share = r.strength ?? 0.7
  const blue = isBlueHue(base)
  const shift = 8, lightShift = blue ? 0 : shift
  const toward = (from: number, to: number, amount: number) => {
    const d = ((to - from + 540) % 360) - 180
    return from + Math.sign(d) * Math.min(Math.abs(d), amount)
  }
  return steps(r.n, r.light ?? 95, r.dark ?? 18).map((v, i) => {
    const t = r.n === 1 ? 0.5 : i / (r.n - 1)
    const h = t < 0.5 ? toward(base, warm, lightShift * (1 - 2 * t)) : toward(base, cool, shift * (2 * t - 1))
    return { lch: at(v, h, share, gamut), role: `Value ${Math.round(v)}` }
  })
}

/** Designers: tinted neutrals, a main colour and one loud accent opposite in hue; text passes WCAG AAA on the background. */
function accentSet(base: number, strength: number, gamut: Gamut): Plan {
  const accentHue = norm(base + 180)
  const k = cusp(accentHue, gamut)
  const accentL = Math.min(0.78, Math.max(0.6, k.l))
  return [
    { lch: { l: 0.975, c: 0.008, h: norm(base) }, role: 'Background' },
    { lch: { l: 0.92, c: 0.018, h: norm(base) }, role: 'Surface' },
    { lch: { ...at(48, base, 0.84 * strength, gamut) }, role: 'Main' },
    { lch: { l: accentL, c: cMax(accentL, accentHue, gamut) * strength, h: accentHue }, role: 'Accent' },
    { lch: { l: 0.24, c: 0.02, h: norm(base) }, role: 'Text' },
  ]
}

/** The most chroma at an OKLab lightness and hue, such as a press model's `cMax`. */
export type ChromaWall = (l: number, h: number) => number

/**
 * Make a palette from a recipe. Colours at locked positions stay as they are; the rest come from the recipe, and every
 * colour gets a plain name (locked colours keep theirs). `wall` keeps categorical chart colours inside what a press can
 * print, because their distances are the point; other rules can be fitted to the press afterwards.
 */
export function generate(r: Recipe, gamut: Gamut = 'srgb', locked: readonly (Swatch | null | undefined)[] = [], wall?: ChromaWall): Swatch[] {
  const rand = mulberry32(r.seed)
  const drawn = rand() * 360
  let base = r.hue ?? drawn
  // An accent set keeps its roles around a locked colour: the main colour's hue, or the hue opposite the accent.
  const lockedHue = (i: number) => { const h = locked[i]?.lch.h; return h !== undefined && Number.isFinite(h) ? h : undefined }
  if (r.rule === 'accent') base = lockedHue(2) ?? (lockedHue(3) !== undefined ? norm((lockedHue(3) as number) + 180) : base)
  const n = Math.max(1, Math.min(32, Math.round(r.n)))
  const rr = { ...r, n }
  let plan: Plan
  switch (r.rule) {
    case 'value-plan': plan = valuePlan(rr, base, rand, gamut); break
    case 'sunflower': plan = sunflower(rr, base, rand, gamut); break
    case 'harmony': plan = harmony(rr, base, rand, gamut); break
    case 'data':
      plan = r.data === 'sequential' ? sequential(rr, base, rand, gamut) : r.data === 'diverging' ? diverging(rr, base, rand, gamut) : categorical(rr, rand, gamut, locked, wall)
      break
    case 'value-series': plan = valueSeries(rr, base, gamut); break
    case 'accent': plan = accentSet(base, r.strength ?? 0.95, gamut); break
    case 'chord': plan = chordPlan(rr, base, gamut); break
    case 'mood': plan = moodPlan(rr, base, gamut); break
  }
  const made = plan.map((p, i) => locked[i] ?? makeSwatch(p.lch, gamut, '', p.role))
  return renamed(made, locked)
}

/** Give every unlocked swatch a plain name, each used once in the palette. */
export function renamed(list: readonly Swatch[], locked: readonly (Swatch | null | undefined)[] = []): Swatch[] {
  const keep = list.map((s, i) => (locked[i] ? s.name : ''))
  const free = list.map((s, i) => ({ s, i })).filter(({ i }) => !keep[i])
  const names = namesFor(free.map(({ s }) => s.lch), keep.filter(Boolean))
  const out = [...list]
  free.forEach(({ s, i }, j) => { out[i] = { ...s, name: names[j] ?? s.name } })
  return out
}

/** One honest line about the rule itself, with its evidence grade, for the "why" panel. */
export function ruleNote(r: Recipe): { sentence: string; grade: 'A' | 'B' | 'C' | 'maths' | 'tradition' } {
  switch (r.rule) {
    case 'value-plan': {
      const k = r.families === undefined ? r.n : Math.max(1, Math.min(r.n, Math.round(r.families)))
      const hues = k >= r.n ? 'Hues turn by the golden angle, so neighbours in value differ in hue.'
        : k === 1 ? 'All colours share one hue family.'
          : `Hues cycle through ${k} families, spaced by the golden angle.`
      return { sentence: `Value carries shape and depth, so values are planned first and step evenly from light to dark. ${hues}`, grade: 'A' }
    }
    case 'sunflower': return { sentence: 'Spread by the golden angle, the turn between seeds in a sunflower head (Vogel 1979). Hues never clump, for any number of colours, though even in hue angle is not the same as equally different to the eye. It does not make them prettier by itself.', grade: 'maths' }
    case 'harmony': return { sentence: `${(r.scheme ?? 'analogous')[0]?.toUpperCase()}${(r.scheme ?? 'analogous').slice(1)} is a colour-wheel tradition. In lab studies, similar hues with a clear light–dark step were rated most harmonious. In two screen studies, strong opposite hues and triads were rated lower than neighbouring hues; muted opposites can still work, and one large Budapest study rated near-opposite pairs well. Split and square sets were not tested. Opposite hues do make a colour stand out.`, grade: r.scheme === 'analogous' || r.scheme === undefined ? 'B' : 'tradition' }
    case 'data': return r.data === 'categorical' || r.data === undefined
      ? { sentence: 'Each new colour is picked to be far from the others, for normal and red–green colour-blind viewers at once. Colorgorical picks far-apart colours in a similar way; Paul Tol checks colour-blind views.', grade: 'A' }
      : r.data === 'diverging'
        ? { sentence: 'Two hues meet at a light middle, and lightness falls toward both ends, as in ColorBrewer\'s diverging sets. In grayscale the two sides look alike, so the hues tell them apart.', grade: 'A' }
        : { sentence: 'Lightness changes steadily, so order still reads in grayscale, as ColorBrewer and viridis do.', grade: 'A' }
    case 'value-series': return { sentence: 'Warm light, cool shadow: lights lean toward orange and shadows toward blue. It follows daylight (sun warm, sky blue) but flips under other light.'
      + (isBlueHue(r.hue ?? mulberry32(r.seed)() * 360) ? ' With a blue base the lights keep the base hue: at a fixed hue angle, blue looks more purple as it moves toward white (data: Hung & Berns 1995). OKLab halves this drift but does not remove it (our check of their data).' : ''), grade: 'B' }
    case 'chord': return { sentence: `${CHORDS[r.chord ?? 'major'].name} chord as colours. The lowest note is the darkest and each note up is lighter: people across many studies match higher pitch to lighter colours. The Muted to vivid slider is the volume: more vivid for louder, with some support. Hue as the note name is an analogy, not a finding${(r.circle ?? 'fifths') === 'fifths' ? '; round the circle of fifths, related notes sit on neighbouring hues (Scriabin’s order)' : ''}.`, grade: 'C' }
    case 'mood': return { sentence: 'A path through how colours read: warm to cool, heavy to light, active to passive, in order, like a film’s colour script. Heaviness follows value exactly; warmth and activity pick hue and chroma. The scales are from Ou et al. (2018). They describe how people label colours, not how they feel. They were fitted to British, Chinese and Japanese viewers and tested on colour pairs with 10 groups from 9 countries, Taiwan included. For a pair, the reading was close to the mean of the two colours; the app uses the mean for longer palettes too.', grade: 'B' }
    case 'accent': return { sentence: 'Mostly quiet neutrals with one loud accent opposite in hue: the accent draws the eye because it is the one different thing. The 60-30-10 split is a rule of thumb that no study supports.', grade: 'tradition' }
  }
}

/** Values (CIELAB L*) of a palette, for value strips and the squint view. */
export const valuesOf = (list: readonly Swatch[]): number[] => list.map((s) => valueOf(s.lch))
