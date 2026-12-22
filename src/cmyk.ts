// CMYK from real press data. A press characterization file (CGATS / ISO 28178, the ISO 12642-2 target of 1617
// patches) lists ink percentages and the CIELAB colour a standard press prints for each. From it this module builds:
// - the forward model, CMYK → Lab: tetrahedral interpolation on each black level's C×M×Y grid, linear between black
//   levels, in Lab, after mapping each ink to its visual distance from paper (per-ink linearisation);
// - the separation, colour → CMYK: a medium grey-component-replacement black rule, then cyan, magenta and yellow solved
//   at that black, within the ink limit (TAC) and the maximum black;
// - the printable gamut in OKLab: the most chroma per lightness and hue band (segment maxima), as walls and a mesh.
// Lab is D50 relative colorimetric (paper = white), converted to OKLab through Bradford to D65, as CSS does.
// Everything is approximate: reference data are smoothed, and a real press drifts more than the model's error.
import { deltaE2000 } from './difference'
import { labToOklab, labToXyzD50, oklabToLab, oklabToOklch, oklchToOklab, xyzD50ToLab } from './spaces'
import { D50 } from './constants'
import type { Lab, Oklab, Oklch } from './types'

export type Cmyk = readonly [number, number, number, number]

export interface Cgats {
  readonly meta: Readonly<Record<string, string>>
  readonly fields: readonly string[]
  readonly rows: readonly (readonly number[])[]
}

/** Read a CGATS / ISO 28178 text file: header keywords, the data format and the data rows. Tabs or spaces, any line ends. */
export function parseCgats(text: string): Cgats {
  const meta: Record<string, string> = {}
  let fields: string[] = []
  const rows: number[][] = []
  let mode: 'head' | 'format' | 'data' = 'head'
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    if (line === 'BEGIN_DATA_FORMAT') { mode = 'format'; continue }
    if (line === 'END_DATA_FORMAT') { mode = 'head'; continue }
    if (line === 'BEGIN_DATA') { mode = 'data'; continue }
    if (line === 'END_DATA') { mode = 'head'; continue }
    if (mode === 'format') { fields = fields.concat(line.split(/\s+/)); continue }
    if (mode === 'data') {
      const parts = line.replace(/"/g, '').split(/[\s,;]+/)
      const nums = parts.map((p) => Number(p.replace(',', '.')))
      if (nums.length >= fields.length && nums.every((n) => Number.isFinite(n))) rows.push(nums)
      continue
    }
    const m = /^(\S+)\s+"?(.*?)"?$/.exec(line)
    if (m && m[1]) meta[m[1]] = m[2] ?? ''
  }
  return { meta, fields, rows }
}

const key = (c: number, m: number, y: number, k: number) => `${c},${m},${y},${k}`

/** The CMYK → Lab table of a file, duplicate patches averaged. Throws a plain message when the file is not usable. */
export function readPressData(text: string): Map<string, Lab> {
  const { fields, rows } = parseCgats(text)
  const at = (name: string) => fields.indexOf(name)
  const iC = at('CMYK_C'), iM = at('CMYK_M'), iY = at('CMYK_Y'), iK = at('CMYK_K'), iL = at('LAB_L'), iA = at('LAB_A'), iB = at('LAB_B')
  if ([iC, iM, iY, iK].some((i) => i < 0)) throw new Error('This file has no CMYK_C, CMYK_M, CMYK_Y and CMYK_K columns, so it is not CMYK press data.')
  if ([iL, iA, iB].some((i) => i < 0)) throw new Error('This file has no LAB_L, LAB_A and LAB_B columns. Color Studio needs CIELAB measurements.')
  const sums = new Map<string, { s: [number, number, number]; n: number }>()
  for (const r of rows) {
    const k = key(r[iC] as number, r[iM] as number, r[iY] as number, r[iK] as number)
    const e = sums.get(k) ?? { s: [0, 0, 0], n: 0 }
    e.s[0] += r[iL] as number; e.s[1] += r[iA] as number; e.s[2] += r[iB] as number; e.n++
    sums.set(k, e)
  }
  const out = new Map<string, Lab>()
  for (const [k, { s, n }] of sums) out.set(k, [s[0] / n, s[1] / n, s[2] / n])
  return out
}

/** The ISO 12642-2 layout: each black level has a full C×M×Y grid on its own levels. */
const CANDIDATES = [[0, 10, 20, 30, 40, 55, 70, 85, 100], [0, 10, 20, 40, 70, 100], [0, 20, 40, 70, 100], [0, 40, 70, 100], [0, 40, 100]]

interface Slice { k: number; levels: number[]; u: number[][] }

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const finite = (v: Lab) => v.every((x) => Number.isFinite(x))

/** CMYK (percent) → absolute CIELAB D50, from a press data table. */
export function forwardModel(data: Map<string, Lab>): (c: number, m: number, y: number, k: number) => Lab {
  const byK = new Map<number, Set<string>>()
  for (const s of data.keys()) {
    const [c, m, y, k] = s.split(',').map(Number) as [number, number, number, number]
    const set = byK.get(k) ?? new Set<string>()
    set.add(`${c},${m},${y}`)
    byK.set(k, set)
  }
  const paper = data.get(key(0, 0, 0, 0))
  if (!paper) throw new Error('This file has no paper patch (0, 0, 0, 0).')
  // Per-ink linearisation: each ink's single-ink ramp, as normalised ΔE76 from paper (kept increasing).
  const ramps = [0, 1, 2, 3].map((ch) => {
    const pts: [number, number][] = []
    for (const [s, lab] of data) {
      const v = s.split(',').map(Number)
      if (v.every((x, j) => j === ch || x === 0)) pts.push([v[ch] as number, Math.hypot(lab[0] - paper[0], lab[1] - paper[1], lab[2] - paper[2])])
    }
    pts.sort((a, b) => a[0] - b[0])
    for (let i = 1; i < pts.length; i++) (pts[i] as [number, number])[1] = Math.max((pts[i] as [number, number])[1], (pts[i - 1] as [number, number])[1] + 1e-6)
    const top = pts[pts.length - 1]?.[1] ?? 1
    return { xs: pts.map((p) => p[0]), ys: pts.map((p) => p[1] / top) }
  })
  if (ramps.some((r) => r.xs.length < 3 || r.xs[0] !== 0 || r.xs[r.xs.length - 1] !== 100)) throw new Error('This file lacks single-ink ramps from 0 to 100 %, so it does not follow the ISO 12642-2 layout.')
  const u = (ch: number, t: number) => {
    const { xs, ys } = ramps[ch] as { xs: number[]; ys: number[] }
    let i = 0
    while (i < xs.length - 2 && t >= (xs[i + 1] as number)) i++
    const x0 = xs[i] as number, x1 = xs[i + 1] as number
    return lerp(ys[i] as number, ys[i + 1] as number, (t - x0) / (x1 - x0))
  }
  const slices: Slice[] = []
  for (const k of [...byK.keys()].sort((a, b) => a - b)) {
    const set = byK.get(k) as Set<string>
    const lv = CANDIDATES.find((levels) => levels.every((a) => levels.every((b) => levels.every((c) => set.has(`${a},${b},${c}`)))))
    if (lv) slices.push({ k, levels: lv, u: [0, 1, 2].map((ch) => lv.map((t) => u(ch, t))) })
  }
  if (slices.length < 2 || slices[0]?.k !== 0 || slices[slices.length - 1]?.k !== 100) throw new Error('This file does not have full C×M×Y grids at black 0 % and 100 % (the ISO 12642-2 layout of 1617 patches).')
  const node = (c: number, m: number, y: number, k: number) => data.get(key(c, m, y, k)) as Lab
  const sliceEval = (s: Slice, cmy: [number, number, number]): Lab => {
    const idx: number[] = [], fr: number[] = []
    for (let ch = 0; ch < 3; ch++) {
      const t = cmy[ch] as number, lv = s.levels, uu = s.u[ch] as number[]
      let i = 0
      while (i < lv.length - 2 && t >= (lv[i + 1] as number)) i++
      const ut = u(ch, t)
      fr.push((ut - (uu[i] as number)) / ((uu[i + 1] as number) - (uu[i] as number)))
      idx.push(i)
    }
    const L = s.levels
    const V = (dc: number, dm: number, dy: number) => node(L[(idx[0] as number) + dc] as number, L[(idx[1] as number) + dm] as number, L[(idx[2] as number) + dy] as number, s.k)
    const [rx, ry, rz] = fr as [number, number, number]
    const c000 = V(0, 0, 0), c111 = V(1, 1, 1)
    let a: Lab, b: Lab, w: [number, number, number, number]
    // Tetrahedral interpolation (Kasson, Nin, Plouffe and Hafner 1995).
    if (rx >= ry && ry >= rz) { a = V(1, 0, 0); b = V(1, 1, 0); w = [1 - rx, rx - ry, ry - rz, rz] }
    else if (rx >= rz && rz >= ry) { a = V(1, 0, 0); b = V(1, 0, 1); w = [1 - rx, rx - rz, rz - ry, ry] }
    else if (rz >= rx && rx >= ry) { a = V(0, 0, 1); b = V(1, 0, 1); w = [1 - rz, rz - rx, rx - ry, ry] }
    else if (ry >= rx && rx >= rz) { a = V(0, 1, 0); b = V(1, 1, 0); w = [1 - ry, ry - rx, rx - rz, rz] }
    else if (ry >= rz && rz >= rx) { a = V(0, 1, 0); b = V(0, 1, 1); w = [1 - ry, ry - rz, rz - rx, rx] }
    else { a = V(0, 0, 1); b = V(0, 1, 1); w = [1 - rz, rz - ry, ry - rx, rx] }
    return [0, 1, 2].map((i) => w[0] * (c000[i] as number) + w[1] * (a[i] as number) + w[2] * (b[i] as number) + w[3] * (c111[i] as number)) as unknown as Lab
  }
  return (c, m, y, k) => {
    const cl = (v: number) => Math.min(100, Math.max(0, v))
    const cmy: [number, number, number] = [cl(c), cl(m), cl(y)]
    const kk = cl(k)
    let j = 0
    while (j < slices.length - 2 && kk >= (slices[j + 1] as Slice).k) j++
    const s0 = slices[j] as Slice, s1 = slices[j + 1] as Slice
    const p0 = sliceEval(s0, cmy), p1 = sliceEval(s1, cmy)
    const f = (u(3, kk) - u(3, s0.k)) / (u(3, s1.k) - u(3, s0.k))
    return [lerp(p0[0], p1[0], f), lerp(p0[1], p1[1], f), lerp(p0[2], p1[2], f)]
  }
}

export interface Separation {
  /** Inks, 0 to 1 each. */
  readonly cmyk: Cmyk
  /** The colour as printed (relative colorimetric), in OKLCH. */
  readonly printed: Oklch
  /** True when the colour is inside the press gamut and prints within ΔE2000 1. */
  readonly fits: boolean
  /** ΔE2000 between the wanted colour and the print. */
  readonly shift: number
  /** Total ink, 0 to 4 (3 = 300 %). */
  readonly tac: number
}

export interface PrintModel {
  readonly name: string
  /** Ink limit, as a sum of inks 0 to 4 (3 = 300 %). */
  readonly tac: number
  readonly maxK: number
  /** Paper as measured (absolute CIELAB D50). */
  readonly paper: Lab
  /** Lightest and darkest printable OKLab lightness (relative: paper is 1). */
  readonly lRange: readonly [number, number]
  /** Inks 0 to 1 → CIELAB D50, relative colorimetric (paper = white). */
  lab(cmyk: Cmyk): Lab
  oklab(cmyk: Cmyk): Oklab
  /** The printable wall: most chroma at OKLab lightness l and hue h. 0 outside the printable lightness range. */
  cMax(l: number, h: number): number
  /** The nearest printable colour: lightness clamped to the printable range, same hue, chroma cut to the wall. */
  fit(p: Oklch): Oklch
  /** Inks for a colour, with the black rule and the ink limit. Out-of-gamut colours are fitted first. */
  separate(p: Oklch): Separation
  /** The printable solid as a mesh in OKLab, positions (a, L, b) like gamutMesh. */
  mesh(): { positions: Float32Array; indices: Uint32Array }
}

export interface PrintOptions {
  readonly name: string
  /** Ink limit in percent, e.g. 300. */
  readonly tacPercent: number
  /** Maximum black in percent, e.g. 96. */
  readonly maxKPercent: number
  /** Where black starts on the grey component, 0 to 1 (medium GCR: 0.15). */
  readonly blackStart?: number
}

const L_BINS = 50, H_BINS = 90

/** Build a print model from a press characterization file. */
export function printModel(text: string, o: PrintOptions): PrintModel {
  const data = readPressData(text)
  const fwd = forwardModel(data)
  const paper = data.get(key(0, 0, 0, 0)) as Lab
  const tac = o.tacPercent / 100, maxK = o.maxKPercent / 100, start = o.blackStart ?? 0.15
  // Relative colorimetric (ICC): scale XYZ by white / paper, so paper maps to L* 100.
  const pw = labToXyzD50(paper)
  const sx = D50[0] / pw[0], sy = D50[1] / pw[1], sz = D50[2] / pw[2]
  const rel = (lab: Lab): Lab => { const x = labToXyzD50(lab); return xyzD50ToLab([x[0] * sx, x[1] * sy, x[2] * sz]) }
  const lab = (q: Cmyk): Lab => rel(fwd(q[0] * 100, q[1] * 100, q[2] * 100, q[3] * 100))
  const oklab = (q: Cmyk): Oklab => labToOklab(lab(q))

  // Printable gamut: sample the faces of the ink domain (an ink at 0 or full, black at 0 or its maximum, or the ink
  // limit), and keep the most chroma per lightness and hue band.
  const best = new Float64Array(L_BINS * H_BINS)
  let lMin = 1
  const add = (q: Cmyk) => {
    if (q[0] + q[1] + q[2] + q[3] > tac + 1e-9) return
    const p = oklabToOklch(oklab(q))
    lMin = Math.min(lMin, p.l)
    if (!Number.isFinite(p.h)) return
    const li = Math.min(L_BINS - 1, Math.max(0, Math.floor(p.l * L_BINS)))
    const hi = Math.min(H_BINS - 1, Math.floor((p.h / 360) * H_BINS))
    const i = li * H_BINS + hi
    if (p.c > (best[i] as number)) best[i] = p.c
  }
  // Steps crowd toward zero ink (a power curve), so the faint tints near paper white are sampled too.
  const N = 24
  const g = Array.from({ length: N + 1 }, (_, i) => Math.pow(i / N, 1.7))
  for (const a of g) for (const b of g) for (const c of g) {
    for (const e of [0, 1]) { add([e, a, b, c * maxK]); add([a, e, b, c * maxK]); add([a, b, e, c * maxK]) }
    for (const kk of [0, maxK]) add([a, b, c, kk])
    const y = tac - a - b - c * maxK
    if (y >= 0 && y <= 1) add([a, b, y, c * maxK])
  }
  // Fill bands no sample reached (between filled ones of the same hue), so the wall has no holes.
  const wall = new Float64Array(best)
  for (let h = 0; h < H_BINS; h++) {
    let prev = -1
    for (let l = 0; l < L_BINS; l++) {
      if ((wall[l * H_BINS + h] as number) > 0) {
        if (prev >= 0 && l - prev > 1) for (let m = prev + 1; m < l; m++) wall[m * H_BINS + h] = lerp(wall[prev * H_BINS + h] as number, wall[l * H_BINS + h] as number, (m - prev) / (l - prev))
        prev = l
      }
    }
  }
  // Then fill bands no sample reached around each lightness ring (hue is circular), so the wall has no spikes.
  for (let l = 0; l < L_BINS; l++) {
    const row = (h: number) => wall[l * H_BINS + (((h % H_BINS) + H_BINS) % H_BINS)] as number
    const filled: number[] = []
    for (let h = 0; h < H_BINS; h++) if (row(h) > 0) filled.push(h)
    if (filled.length < 3 || filled.length === H_BINS) continue
    for (let f = 0; f < filled.length; f++) {
      const a = filled[f] as number, b0 = filled[(f + 1) % filled.length] as number
      const b = b0 > a ? b0 : b0 + H_BINS
      for (let m = a + 1; m < b; m++) wall[l * H_BINS + (m % H_BINS)] = lerp(row(a), row(b), (m - a) / (b - a))
    }
  }
  const lRange: [number, number] = [1, lMin]
  const cMax = (l: number, h: number): number => {
    if (!(l > lMin && l < 1)) return 0
    const hh = ((((Number.isFinite(h) ? h : 0) % 360) + 360) % 360) / 360 * H_BINS - 0.5
    const ll = l * L_BINS - 0.5
    const h0 = Math.floor(hh), l0 = Math.max(0, Math.min(L_BINS - 2, Math.floor(ll)))
    const fh = hh - h0, fl = Math.min(1, Math.max(0, ll - l0))
    const at = (li: number, hi: number) => wall[li * H_BINS + (((hi % H_BINS) + H_BINS) % H_BINS)] as number
    const v = lerp(lerp(at(l0, h0), at(l0, h0 + 1), fh), lerp(at(l0 + 1, h0), at(l0 + 1, h0 + 1), fh), fl)
    // Near paper and black the wall closes to grey.
    const taper = Math.min(1, (1 - l) / 0.01, (l - lMin) / 0.004)
    return Math.max(0, v * taper)
  }
  // Onto the sampled wall: keep hue and lightness, give up chroma. Separation targets this; `fit` below checks it prints.
  const toWall = (p: Oklch): Oklch => {
    const l = Math.min(0.999, Math.max(lMin + 0.002, p.l))
    const w = cMax(l, p.h)
    return { l, c: Math.min(p.c, w), h: p.h }
  }

  // Separation: solve C, M, Y at a fixed K by Newton steps on the forward model (it is piecewise linear).
  const solveCmy = (target: Lab, k: number, init: [number, number, number]): { q: [number, number, number, number]; err: number } => {
    let x: [number, number, number] = [...init]
    let err = Infinity
    for (let it = 0; it < 30; it++) {
      const f0 = lab([x[0], x[1], x[2], k])
      const r: [number, number, number] = [f0[0] - target[0], f0[1] - target[1], f0[2] - target[2]]
      err = Math.hypot(r[0], r[1], r[2])
      if (err < 0.02) break
      const J: number[][] = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
      for (let j = 0; j < 3; j++) {
        const d = x[j]! > 0.99 ? -1e-3 : 1e-3
        const xp: [number, number, number] = [...x]
        xp[j] = (xp[j] as number) + d
        const f1 = lab([xp[0], xp[1], xp[2], k])
        for (let i = 0; i < 3; i++) (J[i] as number[])[j] = ((f1[i] as number) - (f0[i] as number)) / d
      }
      const dx = solve3(J, [-r[0], -r[1], -r[2]])
      if (!dx) break
      const big = Math.max(Math.abs(dx[0]), Math.abs(dx[1]), Math.abs(dx[2]))
      const s = big > 0.25 ? 0.25 / big : 1
      x = [clamp01(x[0] + dx[0] * s), clamp01(x[1] + dx[1] * s), clamp01(x[2] + dx[2] * s)]
    }
    return { q: [x[0], x[1], x[2], k], err }
  }
  const blackFor = (grey: number) => maxK * Math.pow(Math.min(1, Math.max(0, (grey - start) / (1 - start))), 1.3)

  const separate = (p: Oklch): Separation => {
    const wanted = oklabToLab(oklchToOklab(p))
    const inGamut = p.l > lMin && p.l < 1 && p.c <= cMax(p.l, p.h) + 1e-3
    const target = oklabToLab(oklchToOklab(inGamut ? p : toWall(p)))
    // Black from the rule, on the grey component of the black-free solution; too dark for that, start at full black.
    const s0 = solveCmy(target, 0, [0.3, 0.3, 0.3])
    const kRule = s0.err < 0.5 ? blackFor(Math.min(s0.q[0], s0.q[1], s0.q[2])) : maxK
    // Then the nearest black level whose C, M and Y match within the ink limit (real separators search the same way).
    const ks = [kRule]
    for (let k = 0; k <= maxK + 1e-9; k += 0.02) ks.push(Math.min(maxK, k))
    ks.sort((a, b) => Math.abs(a - kRule) - Math.abs(b - kRule))
    type Sol = { q: [number, number, number, number]; err: number }
    // Over the ink limit: trim C, M and Y evenly, and measure what that really prints.
    const within = (s: Sol): Sol => {
      const sum = s.q[0] + s.q[1] + s.q[2] + s.q[3]
      if (sum <= tac + 1e-6) return s
      const f = Math.max(0, (tac - s.q[3]) / Math.max(1e-9, s.q[0] + s.q[1] + s.q[2]))
      const q: [number, number, number, number] = [s.q[0] * f, s.q[1] * f, s.q[2] * f, s.q[3]]
      const got = lab(q)
      return { q, err: Math.hypot(got[0] - target[0], got[1] - target[1], got[2] - target[2]) }
    }
    let pick: Sol | null = null
    let closest: Sol = within(s0)
    for (const k of ks) {
      // Two starts: from the black-free answer less the black, and from a mid grey (near black the first can stall).
      for (const init of [[s0.q[0] - k, s0.q[1] - k, s0.q[2] - k], [0.6, 0.5, 0.5]] as const) {
        const s = within(solveCmy(target, k, [Math.max(0, init[0]), Math.max(0, init[1]), Math.max(0, init[2])]))
        if (s.err < 0.3) { pick = s; break }
        if (s.err < closest.err) closest = s
      }
      if (pick) break
    }
    // No black level matched: the nearest that keeps to the ink limit. The colour is flagged.
    const q = (pick ?? closest).q
    const printedLab = lab(q)
    const shift = deltaE2000(wanted, printedLab)
    // It prints when what the press makes is within ΔE2000 1 of the colour asked for.
    return { cmyk: q, printed: oklabToOklch(labToOklab(printedLab)), fits: shift <= 1, shift, tac: q[0] + q[1] + q[2] + q[3] }
  }

  // Into the printable gamut: onto the wall, and when the press still cannot make that exactly (near paper or black the
  // sampled wall is a little generous), what the press makes there instead. A fitted colour always prints.
  const fit = (p: Oklch): Oklch => {
    const w = toWall(p)
    const s = separate(w)
    return s.fits ? w : s.printed
  }

  const mesh = () => {
    const rings = 40, around = 90
    const positions: number[] = [0, 1, 0]
    const ls = Array.from({ length: rings }, (_, i) => lerp(0.995, lMin + 0.004, i / (rings - 1)))
    for (const l of ls) for (let j = 0; j < around; j++) {
      const h = (j / around) * 360, c = cMax(l, h), r = (h * Math.PI) / 180
      positions.push(c * Math.cos(r), l, c * Math.sin(r))
    }
    positions.push(0, lMin, 0)
    const top = 0, bottom = 1 + rings * around
    const idx: number[] = []
    const v = (i: number, j: number) => 1 + i * around + (j % around)
    for (let j = 0; j < around; j++) idx.push(top, v(0, j + 1), v(0, j))
    for (let i = 0; i < rings - 1; i++) for (let j = 0; j < around; j++) idx.push(v(i, j), v(i, j + 1), v(i + 1, j), v(i, j + 1), v(i + 1, j + 1), v(i + 1, j))
    for (let j = 0; j < around; j++) idx.push(bottom, v(rings - 1, j), v(rings - 1, j + 1))
    return { positions: Float32Array.from(positions), indices: Uint32Array.from(idx) }
  }

  if (!finite(lab([0, 0, 0, 0])) || !finite(lab([1, 1, 1, maxK]))) throw new Error('This file gives colours that are not numbers.')
  return { name: o.name, tac, maxK, paper, lRange, lab, oklab, cMax, fit, separate, mesh }
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

function solve3(J: number[][], b: [number, number, number]): [number, number, number] | null {
  const [a, bb, c] = J[0] as [number, number, number], [d, e, f] = J[1] as [number, number, number], [g, h, i] = J[2] as [number, number, number]
  const det = a * (e * i - f * h) - bb * (d * i - f * g) + c * (d * h - e * g)
  if (Math.abs(det) < 1e-12) return null
  const [x, y, z] = b
  return [
    (x * (e * i - f * h) - bb * (y * i - f * z) + c * (y * h - e * z)) / det,
    (a * (y * i - f * z) - x * (d * i - f * g) + c * (d * z - y * g)) / det,
    (a * (e * z - y * h) - bb * (d * z - y * g) + x * (d * h - e * g)) / det,
  ]
}

/** The credit line Fogra's terms ask for, and the label the UI shows in CMYK mode. */
export const FOGRA_NOTICE = 'Contains FOGRA characterization data by Fogra (www.fogra.org), distributed unmodified. FOGRAxx names identify the data only; this does not imply certification, approval or endorsement by Fogra.'
