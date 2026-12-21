// Gamut walls and gamut mapping in OKLCH.
//
// Along a line of constant lightness and hue, each linear RGB channel is a cubic in chroma:
//   lms' = L·(1,1,1) + C·k(h),  rgb_i = Σ_j W_ij · lms'_j³,  W = XYZ→linear RGB · LMS→XYZ
// The wall, cMax(L, h), is the first chroma where some channel leaves 0..1. Taking the first exit (not the last)
// keeps each slice in one piece: near sRGB blue the line leaves the gamut, dips out by about 0.008 and comes back
// at the blue corner, and that thin sliver is left outside the wall (CSS Color 4 research notes, section 5.4).
import { JND_OK, LMS_TO_XYZ, OKLAB_TO_LMS } from './constants'
import { linearToOklab, mul, mulMat, oklabToOklch, oklchToOklab, oklabToLinear, SPACES, fromLinear, toLinear } from './spaces'
import type { Gamut, Mat3, Oklch, Rgb, Vec3 } from './types'

const W: Record<Gamut, Mat3> = {
  srgb: mulMat(SPACES.srgb.fromXyz, LMS_TO_XYZ),
  p3: mulMat(SPACES.p3.fromXyz, LMS_TO_XYZ),
}

/** k(h): how lms' moves per unit chroma at hue h. */
function kOf(h: number): Vec3 {
  const r = (h * Math.PI) / 180, ca = Math.cos(r), sa = Math.sin(r)
  const K = OKLAB_TO_LMS
  return [K[0][1] * ca + K[0][2] * sa, K[1][1] * ca + K[1][2] * sa, K[2][1] * ca + K[2][2] * sa]
}

/** Cubic coefficients [a0, a1, a2, a3] of each linear channel in chroma, at lightness l and hue h. */
function channelCubics(l: number, h: number, gamut: Gamut): [number, number, number, number][] {
  const k = kOf(h), w = W[gamut]
  return [0, 1, 2].map((i) => {
    const row = w[i as 0 | 1 | 2]
    let a0 = 0, a1 = 0, a2 = 0, a3 = 0
    for (let j = 0; j < 3; j++) {
      const wj = row[j as 0 | 1 | 2], kj = k[j as 0 | 1 | 2]
      a0 += wj * l * l * l
      a1 += wj * 3 * l * l * kj
      a2 += wj * 3 * l * kj * kj
      a3 += wj * kj * kj * kj
    }
    return [a0, a1, a2, a3]
  })
}
const evalCubic = (c: [number, number, number, number], x: number) => ((c[3] * x + c[2]) * x + c[1]) * x + c[0]

/** Smallest x in (0, xMax] where any channel cubic crosses 0 or 1; xMax if none. Steps, then bisects to 1e-12. */
function firstExit(cubics: [number, number, number, number][], xMax: number): number {
  const out = (x: number) => cubics.some((c) => { const v = evalCubic(c, x); return v < 0 || v > 1 })
  const STEP = 0.0025
  let lo = 0
  let hi = -1
  for (let x = STEP; x <= xMax + 1e-12; x += STEP) {
    if (out(x)) { hi = x; break }
    lo = x
  }
  if (hi < 0) return xMax
  while (hi - lo > 1e-12) {
    const m = (lo + hi) / 2
    if (out(m)) hi = m
    else lo = m
  }
  return lo
}

/** The wall: the most chroma the gamut holds at this OKLab lightness and hue, along one unbroken line from grey. */
export function cMax(l: number, h: number, gamut: Gamut = 'srgb'): number {
  if (!(l > 0 && l < 1)) return 0
  return firstExit(channelCubics(l, h, gamut), 0.5)
}

/**
 * The cusp: the lightness where a hue holds the most chroma, and that chroma. Ottosson's method: at L = 1, find the
 * largest saturation S = C/L before any channel reaches 0; then L_cusp = ∛(1 / max channel), C_cusp = L_cusp · S.
 * Below the cusp the wall is an exact straight line to black (OKLab scales by the cube root).
 */
export function cusp(h: number, gamut: Gamut = 'srgb'): { l: number; c: number } {
  const cubics = channelCubics(1, h, gamut)
  const below0 = (x: number) => cubics.some((c) => evalCubic(c, x) < 0)
  const STEP = 0.0025
  let lo = 0
  let hi = -1
  for (let x = STEP; x <= 2; x += STEP) {
    if (below0(x)) { hi = x; break }
    lo = x
  }
  if (hi < 0) return { l: 1, c: 0 }
  while (hi - lo > 1e-12) {
    const m = (lo + hi) / 2
    if (below0(m)) hi = m
    else lo = m
  }
  const s = lo
  const top = Math.max(...cubics.map((c) => evalCubic(c, s)))
  const l = Math.cbrt(1 / top)
  return { l, c: l * s }
}

/** True when every channel is within 0..1 (by eps, which allows round-trip error). */
export function inGamut(p: Oklch, gamut: Gamut = 'srgb', eps = 1e-6): boolean {
  const lin = oklabToLinear(oklchToOklab(p), gamut)
  return lin.every((v) => v >= -eps && v <= 1 + eps)
}

const clip01 = (v: Vec3): Vec3 => [Math.min(1, Math.max(0, v[0])), Math.min(1, Math.max(0, v[1])), Math.min(1, Math.max(0, v[2]))]

/** Where the ray from `a` toward `b` leaves the box lo..hi (slab method); null if it misses. */
function rayBox(a: Vec3, b: Vec3, lo: number, hi: number): Vec3 | null {
  let tNear = -Infinity
  let tFar = Infinity
  for (let i = 0; i < 3; i++) {
    const s = a[i as 0 | 1 | 2], d = b[i as 0 | 1 | 2] - s
    if (d !== 0) {
      const t1 = (lo - s) / d, t2 = (hi - s) / d
      tNear = Math.max(Math.min(t1, t2), tNear)
      tFar = Math.min(Math.max(t1, t2), tFar)
    } else if (s < lo || s > hi) return null
  }
  if (tNear > tFar || tFar < 0) return null
  const t = tNear < 0 ? tFar : tNear
  if (!Number.isFinite(t)) return null
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

export type FitMethod = 'raytrace' | 'minde' | 'clip'

/**
 * Bring an OKLCH colour into a gamut and return its encoded RGB (0..1). Colours already inside are unchanged.
 * - 'raytrace' (default, CSS Color 4 §14.2.5, Isaac Muse): cast a ray in linear RGB from the grey of the same
 *   lightness through the colour, take where it leaves the cube, put lightness and hue back, repeat up to 4 times.
 * - 'minde' (CSS's original): bisect chroma, but stop once clipping moves the colour less than one JND (0.02).
 * - 'clip': clip each channel (moves lightness and hue; only when asked).
 */
export function fit(p: Oklch, gamut: Gamut = 'srgb', method: FitMethod = 'raytrace'): Rgb {
  if (p.l >= 1) return [1, 1, 1]
  if (p.l <= 0) return [0, 0, 0]
  const lin = oklabToLinear(oklchToOklab(p), gamut)
  if (lin.every((v) => v >= 0 && v <= 1)) return fromLinear(lin)
  if (method === 'clip') return fromLinear(clip01(lin))
  if (method === 'minde') return fromLinear(minde(p, gamut))
  const anchor = oklabToLinear([p.l, 0, 0], gamut)
  const low = 1e-12, high = 1 - 1e-12
  let rgb = lin
  for (let i = 0; i < 4; i++) {
    if (i > 0) {
      const now = oklabToOklch(linearToOklab(rgb, gamut))
      rgb = oklabToLinear(oklchToOklab({ l: p.l, c: now.c, h: p.h }), gamut)
    }
    const hit = rayBox(anchor, rgb, low, high)
    if (!hit) break
    rgb = hit
  }
  return fromLinear(clip01(rgb))
}

function minde(p: Oklch, gamut: Gamut): Vec3 {
  const EPS = 0.0001
  const lab = (q: Oklch) => oklchToOklab(q)
  const dist = (x: Vec3, y: Vec3) => Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])
  let cur = p
  let clipped = clip01(oklabToLinear(lab(cur), gamut))
  if (dist(linearToOklab(clipped, gamut), lab(cur)) < JND_OK) return clipped
  let lo = 0
  let hi = p.c
  let minInGamut = true
  while (hi - lo > EPS) {
    cur = { ...p, c: (lo + hi) / 2 }
    const lin = oklabToLinear(lab(cur), gamut)
    if (minInGamut && lin.every((v) => v >= 0 && v <= 1)) { lo = cur.c; continue }
    clipped = clip01(lin)
    const e = dist(linearToOklab(clipped, gamut), lab(cur))
    if (e < JND_OK) {
      if (JND_OK - e < EPS) return clipped
      minInGamut = false
      lo = cur.c
    } else hi = cur.c
  }
  return clipped
}

/** Fit an OKLCH colour and report what came out, as OKLCH, so a view can show where the wall moved it. */
export function fitted(p: Oklch, gamut: Gamut = 'srgb', method: FitMethod = 'raytrace'): { rgb: Rgb; lch: Oklch; moved: boolean } {
  const rgb = fit(p, gamut, method)
  const lch = oklabToOklch(linearToOklab(toLinear(rgb), gamut))
  return { rgb, lch, moved: !inGamut(p, gamut) }
}

/**
 * The gamut's surface in OKLab as a mesh, for a 3D view: each cube face on an n × n grid of encoded RGB (finer near
 * black, where OKLab stretches), converted point by point. RGB → OKLab is a continuous bijection, so the faces form
 * a closed shell with no triangulation step. Positions are (a, L, b) so lightness is up.
 */
export function gamutMesh(gamut: Gamut = 'srgb', n = 32): { positions: Float32Array; colors: Float32Array; indices: Uint32Array } {
  const faces: ((u: number, v: number) => Vec3)[] = [
    (u, v) => [1, u, v], (u, v) => [0, v, u], (u, v) => [v, 1, u], (u, v) => [u, 0, v], (u, v) => [u, v, 1], (u, v) => [v, u, 0],
  ]
  const per = (n + 1) * (n + 1)
  const positions = new Float32Array(6 * per * 3)
  const colors = new Float32Array(6 * per * 3)
  const indices = new Uint32Array(6 * n * n * 6)
  let p = 0, q = 0
  faces.forEach((face, f) => {
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
      const rgb = face(i / n, j / n)
      const lab = linearToOklab(toLinear(rgb), gamut)
      positions.set([lab[1], lab[0], lab[2]], p)
      colors.set(rgb, p)
      p += 3
    }
    const base = f * per
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const a = base + i * (n + 1) + j, b = a + 1, c = a + n + 1, d = c + 1
      indices.set([a, c, b, b, c, d], q)
      q += 6
    }
  })
  return { positions, colors, indices }
}

/** The wall of one hue's slice as points (chroma, lightness), white to black, for drawing an L–C view. */
export function sliceWall(h: number, gamut: Gamut = 'srgb', samples = 128): [number, number][] {
  const pts: [number, number][] = []
  for (let i = 0; i <= samples; i++) {
    const l = 1 - i / samples
    pts.push([cMax(l, h, gamut), l])
  }
  return pts
}

/** The wall of one lightness's disc as points (hue, chroma), for drawing a hue wheel at that lightness. */
export function discWall(l: number, gamut: Gamut = 'srgb', samples = 360): [number, number][] {
  return Array.from({ length: samples }, (_, i) => { const h = (i * 360) / samples; return [h, cMax(l, h, gamut)] as [number, number] })
}

/** Apply a 3×3 matrix to every point of a mesh (kept here so views do not need the matrix code). */
export const transformPoint = mul
