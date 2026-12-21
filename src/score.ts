// Why a palette works, or does not: each check returns a number, a verdict, a plain sentence, its source and its
// evidence grade. Wording follows the research rules: "in lab studies", the population named, never "proven".
import { contrastRatio, luminance } from './contrast'
import { simulate, type Vision } from './cvd'
import { deltaEOK } from './difference'
import { fit } from './gamut'
import { parseHex, rgbToOklab, valueOf } from './spaces'
import type { Oklab, Rgb, Swatch } from './types'
import { HARMONY_MODELS, harmonyErrorNote, harmonyTestNote, harmonyWords, paletteHarmony, type HarmonyModel } from './harmony'
import { FEELING_POPULATION, FEELING_SOURCE, feelingWords, paletteFeeling } from './emotion'

export type Grade = 'A' | 'B' | 'C' | 'standard' | 'maths' | 'tradition'
export type Verdict = 'good' | 'fair' | 'weak' | 'info'
export type ReasonId = 'value-range' | 'value-steps' | 'distinct' | 'red-green' | 'tritan' | 'contrast' | 'hue-families' | 'harmony' | 'feeling'
export type Use = 'any' | 'paint' | 'design' | 'data'

export interface Reason {
  readonly id: ReasonId
  readonly label: string
  readonly value: number
  /** The value as shown, e.g. "11.8 : 1". */
  readonly text: string
  readonly verdict: Verdict
  readonly sentence: string
  readonly grade: Grade
  readonly source: string
  readonly population?: string
  /** The two colours the check is about, by index, when there are two. */
  readonly pair?: readonly [number, number]
}

/** One just-noticeable difference in ΔEOK (CSS Color 4). */
export const JND = 0.02

const rgbOf = (s: Swatch): Rgb => parseHex(s.hex) ?? fit(s.lch)
const steps = (d: number) => Math.round(d / JND)
const fmt = (v: number, d = 2) => v.toFixed(d)

/** Pairs a palette keeps close on purpose: a background and the surface of a card on it. */
const QUIET = new Set(['Background', 'Surface'])
const quietPair = (a: Swatch | undefined, b: Swatch | undefined) => !!a?.role && !!b?.role && a.role !== b.role && QUIET.has(a.role) && QUIET.has(b.role)

/** Options for `scorePalette`. */
export interface ScoreOptions {
  /** A diverging scale: the two sides share values on purpose, so value steps are checked within each side. */
  readonly diverging?: boolean
  /** Which harmony model to report (default: the universal model of Ou et al. 2018). */
  readonly harmony?: HarmonyModel
}

/** The closest pair under one kind of vision, leaving out pairs kept close on purpose. */
function closest(list: readonly Swatch[], vision: Vision): { d: number; pair: [number, number] } {
  const labs: Oklab[] = list.map((s) => rgbToOklab(simulate(rgbOf(s), vision)))
  let d = Infinity
  let pair: [number, number] = [0, 0]
  for (let i = 0; i < labs.length; i++) for (let j = i + 1; j < labs.length; j++) {
    if (quietPair(list[i], list[j])) continue
    const e = deltaEOK(labs[i] as Oklab, labs[j] as Oklab)
    if (e < d) { d = e; pair = [i, j] }
  }
  return { d, pair }
}

/** Hue families: chromatic colours (C ≥ 0.03) whose hues sit within 30° chains of each other. Neutrals do not count. */
export function hueFamilies(list: readonly Swatch[]): number {
  const hues = list.filter((s) => s.lch.c >= 0.03 && Number.isFinite(s.lch.h)).map((s) => s.lch.h).sort((a, b) => a - b)
  if (hues.length === 0) return 0
  if (hues.length === 1) return 1
  let gaps = 0
  for (let i = 0; i < hues.length; i++) {
    const a = hues[i] as number, b = i + 1 < hues.length ? (hues[i + 1] as number) : (hues[0] as number) + 360
    if (b - a > 30) gaps++
  }
  return Math.max(1, gaps)
}

const verdict = (v: number, good: number, fair: number): Verdict => (v >= good ? 'good' : v >= fair ? 'fair' : 'weak')

/**
 * Check a palette. `use` changes which checks matter (for example, hue count is not a fault in chart colours). Pairs a
 * palette keeps close on purpose (Background and Surface roles) are left out of the closeness checks.
 */
export function scorePalette(list: readonly Swatch[], use: Use = 'any', opts: ScoreOptions = {}): Reason[] {
  const out: Reason[] = []
  if (list.length === 0) return out
  const name = (i: number) => list[i]?.name || `Colour ${i + 1}`
  const quiet = list.some((a, i) => list.some((b, j) => j > i && quietPair(a, b)))
  const quietNote = quiet ? ' Background and Surface are close on purpose, so they are left out.' : ''
  const values = list.map((s) => valueOf(s.lch))
  const hi = Math.max(...values), lo = Math.min(...values)

  out.push({
    id: 'value-range', label: 'Value range', value: hi - lo, text: `${Math.round(hi)} → ${Math.round(lo)}`,
    verdict: list.length < 2 ? 'info' : verdict(hi - lo, 50, 30),
    sentence: hi - lo >= 30
      ? `Values run from ${Math.round(hi)} to ${Math.round(lo)}. A wide light-to-dark range makes shapes read, and it was liked more in several studies.`
      : `Values only run from ${Math.round(hi)} to ${Math.round(lo)}. Shapes will be hard to read; widen the range from light to dark.`,
    grade: 'A', source: 'Livingstone 2002; Schloss & Palmer 2011; O\'Donovan et al. 2011',
  })

  if (list.length >= 2) {
    // A diverging scale is checked side by side: colours 0..mid and mid..end, in palette order.
    const mid = (list.length - 1) / 2
    const sides = opts.diverging && list.length >= 3
      ? [values.map((v, i) => ({ v, i })).filter(({ i }) => i <= mid), values.map((v, i) => ({ v, i })).filter(({ i }) => i >= mid)]
      : [values.map((v, i) => ({ v, i }))]
    let gap = Infinity
    let pair: [number, number] = [0, 0]
    for (const side of sides) {
      const order = [...side].sort((a, b) => b.v - a.v)
      for (let k = 0; k + 1 < order.length; k++) {
        const a = order[k], b = order[k + 1]
        if (a && b && !quietPair(list[a.i], list[b.i]) && a.v - b.v < gap) { gap = a.v - b.v; pair = [a.i, b.i] }
      }
    }
    if (!Number.isFinite(gap)) gap = 0
    out.push({
      id: 'value-steps', label: 'Value steps', value: gap, text: `${Math.round(gap)} apart`, verdict: verdict(gap, 8, 4), pair,
      sentence: (sides.length === 2
        ? gap >= 8
          ? `Each side steps in value: the closest two on one side, ${name(pair[0])} and ${name(pair[1])}, are ${Math.round(gap)} apart. The two sides mirror each other in value on purpose; their hues tell them apart.`
          : `On one side, ${name(pair[0])} and ${name(pair[1])} have almost the same value (${Math.round(gap)} apart). In grayscale they merge.`
        : gap >= 8
          ? `Every colour has its own value: the closest two, ${name(pair[0])} and ${name(pair[1])}, are ${Math.round(gap)} apart, so they stay apart in grayscale.`
          : `${name(pair[0])} and ${name(pair[1])} have almost the same value (${Math.round(gap)} apart). In grayscale, or with a squint, they merge.`) + quietNote,
      grade: 'A', source: 'Value structure: Livingstone 2002; ColorBrewer',
    })

    const n = closest(list, 'normal')
    out.push({
      id: 'distinct', label: 'Closest pair', value: n.d, text: fmt(n.d), verdict: verdict(n.d, 0.08, 0.04), pair: n.pair,
      sentence: `The closest pair, ${name(n.pair[0])} and ${name(n.pair[1])}, are ${fmt(n.d)} apart, about ${steps(n.d)} just-noticeable steps.${n.d < JND ? ' They are less than one just-noticeable step apart. Most people will see them as the same colour.' : n.d < 0.04 ? ' Side by side they can be told apart, but not in small marks or far apart.' : ''}${quietNote}`,
      grade: 'standard', source: 'ΔEOK, CSS Color 4 (one step ≈ 0.02)',
    })

    const d = closest(list, 'deutan'), p = closest(list, 'protan')
    const rg = d.d <= p.d ? { ...d, who: 'deuteranope' } : { ...p, who: 'protanope' }
    out.push({
      id: 'red-green', label: 'Red–green colour blind', value: rg.d, text: fmt(rg.d), verdict: verdict(rg.d, 0.08, 0.04), pair: rg.pair,
      sentence: rg.d >= 0.04
        ? `As a ${rg.who} may see it, the closest pair, ${name(rg.pair[0])} and ${name(rg.pair[1])}, are still ${fmt(rg.d)} apart.`
        : `A ${rg.who} may confuse ${name(rg.pair[0])} and ${name(rg.pair[1])} (only ${fmt(rg.d)} apart). Change one of them in value, not only in hue.`,
      grade: 'A', source: 'Simulation: Viénot, Brettel & Mollon 1999; practice: Tol 2021, Crameri et al. 2020',
      population: 'About 8 % of men of European ancestry, 4–6.5 % of men of Chinese and Japanese ancestry, and about 0.4 % of women',
    })

    const t = closest(list, 'tritan')
    out.push({
      id: 'tritan', label: 'Blue–yellow colour blind', value: t.d, text: fmt(t.d), verdict: t.d >= 0.04 ? 'info' : 'fair', pair: t.pair,
      sentence: `As a tritanope may see it, the closest pair, ${name(t.pair[0])} and ${name(t.pair[1])}, are ${fmt(t.d)} apart.`,
      grade: 'A', source: 'Simulation: Brettel, Viénot & Mollon 1997', population: 'Inherited forms are rare (about 1 in 10,000 or fewer); blue–yellow loss with age or eye disease is more common',
    })

    const lum = list.map((s) => luminance(rgbOf(s)))
    const li = lum.indexOf(Math.max(...lum)), di = lum.indexOf(Math.min(...lum))
    const ratio = contrastRatio(rgbOf(list[li] as Swatch), rgbOf(list[di] as Swatch))
    out.push({
      id: 'contrast', label: 'Text contrast', value: ratio, text: `${fmt(ratio, 1)} : 1`, pair: [di, li],
      verdict: use === 'paint' ? 'info' : verdict(ratio, 7, 4.5),
      sentence: ratio >= 4.5
        ? `${name(di)} text on ${name(li)} is ${fmt(ratio, 1)} : 1; body text needs 4.5 : 1${ratio >= 7 ? ', and 7 : 1 for the highest level' : ''}.`
        : `Even the darkest and lightest, ${name(di)} on ${name(li)}, reach only ${fmt(ratio, 1)} : 1. Body text needs 4.5 : 1.`,
      grade: 'standard', source: 'WCAG 2.2, success criteria 1.4.3 and 1.4.6',
    })
  }

  const fam = hueFamilies(list)
  if (list.length >= 3 && fam > 0) {
    out.push({
      id: 'hue-families', label: 'Hue families', value: fam, text: `${fam}`,
      verdict: use === 'data' ? 'info' : fam === 1 ? 'info' : fam <= 3 ? 'good' : fam === 4 ? 'fair' : 'weak',
      sentence: use === 'data'
        ? `${fam} hue families. In chart colours, many hues help tell categories apart.`
        : fam === 1
          ? 'One hue family, plus any neutrals: calm and unified. Kuler users rated one-hue themes a little lower than 2 or 3 hues.'
          : fam <= 3
            ? `${fam} hue families, plus any neutrals. On Adobe Kuler, themes with 2 or 3 hues were rated best.`
            : `${fam} hue families. On Adobe Kuler, themes with 2 or 3 hues were rated best, and with more hues ratings fell; try fewer.`,
      grade: 'B', source: 'O\'Donovan, Agarwala & Hertzmann 2011', population: 'Adobe Kuler users (the 2–3 hue result); about 1,000 MTurk raters, mostly from India and the USA',
    })
  }

  if (list.length >= 2) {
    const model = opts.harmony ?? 'ou2018'
    const h = paletteHarmony(list.map((c) => c.lch), model)
    const sign = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}`
    const [wi, wj] = h.worst.pair
    out.push({
      id: 'harmony', label: 'Predicted harmony', value: h.mean, text: sign(h.mean), pair: [wi, wj],
      // A soft score from lab ratings: it never gives a hard fail.
      verdict: h.mean > 0.15 ? 'good' : h.mean >= -0.15 ? 'info' : 'fair',
      sentence: (list.length === 2
        ? `${name(0)} with ${name(1)}: ${sign(h.mean)}, ${harmonyWords(h.mean)}.`
        : `Mean of ${h.pairs} pairs: ${sign(h.mean)}, ${harmonyWords(h.mean)}. Weakest pair: ${name(wi)} and ${name(wj)}, ${sign(h.worst.score)}.`)
        + (h.tested ? '' : ` ${harmonyTestNote(model, list.length)}`) + ` ${harmonyErrorNote(model)}`,
      grade: 'B', source: HARMONY_MODELS[model].source, population: HARMONY_MODELS[model].population,
    })
  }

  const f = paletteFeeling(list.map((c) => c.lch))
  const w = feelingWords(f)
  const signed = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}`
  out.push({
    id: 'feeling', label: 'Feels', value: f.active, text: [w.warm, w.heavy, w.active].filter((x) => !x.startsWith('neither')).join(', ') || 'in between', verdict: 'info',
    sentence: `On average it reads ${w.warm} (${signed(f.warm)}), ${w.heavy} (${signed(f.heavy)}) and ${w.active} (${signed(f.active)}).`
      + (f.chromaSpread > 40 ? ' With such different chromas, it may read a little warmer and more active than this.' : '')
      + (f.beyond ? ` ${f.beyond === 1 ? 'One colour is' : `${f.beyond} colours are`} more vivid than any test colour we could check (chroma above 85), so the reading is a rough guess.` : ''),
    grade: 'B', source: FEELING_SOURCE, population: `${FEELING_POPULATION}. Heavy–light agreed in every region tested; older viewers (over 60, in Taiwan) saw single colours as cooler and less active`,
  })
  return out
}
