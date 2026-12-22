import { readFileSync } from 'node:fs'
import { lightnessFor } from './spaces'
import { describe, expect, it } from 'vitest'
import { forwardModel, parseCgats, printModel, readPressData } from './cmyk'
import { deltaE2000 } from './difference'
import { rgbToOklch } from './spaces'
import { mulberry32 } from './random'
import type { Lab } from './types'

const file = (n: string) => readFileSync(new URL(`../test-fixtures/print-data/${n}.txt`, import.meta.url), 'latin1')
const F51 = file('FOGRA51'), F52 = file('FOGRA52'), F39 = file('FOGRA39')

describe('reading press data', () => {
  it('parses all 1617 patches of every file (tabs and spaces)', () => {
    for (const t of [F51, F52, F39]) {
      const c = parseCgats(t)
      expect(c.rows.length).toBe(1617)
      expect(c.fields).toContain('LAB_L')
    }
    expect(parseCgats(F51).meta.ORIGINATOR).toMatch(/Fogra/)
  })
  it('explains a file that is not CMYK data', () => {
    expect(() => readPressData('BEGIN_DATA_FORMAT\nSAMPLE_ID RGB_R RGB_G RGB_B\nEND_DATA_FORMAT\nBEGIN_DATA\n1 0 0 0\nEND_DATA')).toThrow(/not CMYK press data/)
  })
})

describe('forward model (CMYK → Lab)', () => {
  for (const [name, text, meanMax] of [['FOGRA51', F51, 0.2], ['FOGRA52', F52, 0.2], ['FOGRA39', F39, 0.2]] as const) {
    it(`${name}: grid patches exactly; held-out patches mean ΔE2000 under ${meanMax}`, () => {
      const data = readPressData(text)
      const f = forwardModel(data)
      const grid = new Set<string>()
      const lv: Record<number, number[]> = { 0: [0, 10, 20, 30, 40, 55, 70, 85, 100], 20: [0, 10, 20, 40, 70, 100], 40: [0, 20, 40, 70, 100], 60: [0, 20, 40, 70, 100], 80: [0, 40, 70, 100], 100: [0, 40, 100] }
      for (const [k, levels] of Object.entries(lv)) for (const c of levels) for (const m of levels) for (const y of levels) grid.add(`${c},${m},${y},${k}`)
      const held: number[] = []
      for (const [key, lab] of data) {
        const [c, m, y, k] = key.split(',').map(Number) as [number, number, number, number]
        const got = f(c, m, y, k)
        if (grid.has(key)) got.forEach((v, i) => expect(v).toBeCloseTo(lab[i] as number, 9))
        else held.push(deltaE2000(got, lab))
      }
      const mean = held.reduce((a, b) => a + b, 0) / held.length
      expect(held.length).toBeGreaterThan(250)
      expect(mean).toBeLessThan(meanMax)
    })
  }
})

describe('print model', () => {
  const m = printModel(F51, { name: 'FOGRA51', tacPercent: 300, maxKPercent: 96 })
  it('dark colours get black ink, and a fitted colour always prints (a painter’s value-15 shadow)', () => {
    for (const h of [131, 161, 234, 30]) {
      for (const v of [10, 15]) {
        const p = { l: lightnessFor({ l: 0.3, c: 0.045, h }, v), c: 0.045, h }
        const s = m.separate(p)
        expect(s.cmyk[3], `hue ${h}, value ${v}: black`).toBeGreaterThan(0.8)
        expect(s.tac).toBeLessThanOrEqual(3 + 1e-6)
        const f = m.separate(m.fit(p))
        expect(f.fits, `hue ${h}, value ${v}: fitted colour prints`).toBe(true)
      }
    }
  })
  it('relative colorimetric: paper is white', () => {
    const l = m.lab([0, 0, 0, 0])
    expect(l[0]).toBeCloseTo(100, 6)
    expect(Math.hypot(l[1], l[2])).toBeLessThan(1e-6)
    expect(m.paper).toEqual([95, 1.5, -6])
  })
  it('printable colours separate back to themselves, within the ink limit and black maximum', () => {
    const r = mulberry32(7)
    let worst = 0
    for (let i = 0; i < 200; i++) {
      let q: [number, number, number, number] = [r(), r(), r(), r() * 0.96]
      const s = q[0] + q[1] + q[2] + q[3]
      if (s > 2.9) q = q.map((v) => (v * 2.9) / s) as [number, number, number, number]
      const want = m.oklab(q)
      const lch = { l: want[0], c: Math.hypot(want[1], want[2]), h: ((Math.atan2(want[2], want[1]) * 180) / Math.PI + 360) % 360 }
      const sep = m.separate(lch)
      expect(sep.tac).toBeLessThanOrEqual(3 + 1e-6)
      expect(sep.cmyk[3]).toBeLessThanOrEqual(0.96 + 1e-9)
      worst = Math.max(worst, deltaE2000(m.lab(sep.cmyk), m.lab(q) as Lab))
    }
    expect(worst).toBeLessThan(1)
  })
  it('a neutral grey uses black (medium GCR), not only C, M and Y', () => {
    const sep = m.separate({ l: 0.45, c: 0, h: NaN })
    expect(sep.cmyk[3]).toBeGreaterThan(0.2)
    expect(sep.fits).toBe(true)
  })
  it('sRGB blue will not print: flagged, and printed duller at the same hue', () => {
    const blue = rgbToOklch([0, 0, 1])
    const sep = m.separate(blue)
    expect(sep.fits).toBe(false)
    expect(sep.shift).toBeGreaterThan(10)
    expect(sep.printed.c).toBeLessThan(blue.c)
    expect(Math.abs(((sep.printed.h - blue.h + 540) % 360) - 180)).toBeLessThan(12)
  })
  it('the wall holds the printable colours and is smaller than sRGB for blue', () => {
    const r = mulberry32(3)
    let out = 0
    for (let i = 0; i < 400; i++) {
      const q: [number, number, number, number] = [r(), r(), r(), r() * 0.96]
      if (q[0] + q[1] + q[2] + q[3] > 3) continue
      const o = m.oklab(q)
      const c = Math.hypot(o[1], o[2]), h = ((Math.atan2(o[2], o[1]) * 180) / Math.PI + 360) % 360
      if (c > m.cMax(o[0], h) + 0.01) out++
    }
    expect(out).toBeLessThan(4)
    const blue = rgbToOklch([0, 0, 1])
    expect(m.cMax(blue.l, blue.h)).toBeLessThan(blue.c * 0.6)
    expect(m.lRange[1]).toBeGreaterThan(0.15)
  })
  it('the wall has no holes or spikes near paper white: faint tints of every hue print', () => {
    for (const l of [0.99, 0.975, 0.96]) {
      const cs = Array.from({ length: 90 }, (_, j) => m.cMax(l, j * 4))
      expect(cs.filter((c) => c === 0).length).toBe(0)
      // A 2 % yellow tint is about 0.01 chroma at L 0.99; a hue with nothing next to a hue with plenty is a sampling hole.
      expect(Math.min(...cs)).toBeGreaterThan(0.0005)
    }
  })

  it('the mesh is closed: every index is a vertex', () => {
    const g = m.mesh()
    expect(Math.max(...g.indices)).toBeLessThan(g.positions.length / 3)
  })
  it('FOGRA52 (uncoated) holds less chroma than FOGRA51 (coated)', () => {
    const u = printModel(F52, { name: 'FOGRA52', tacPercent: 300, maxKPercent: 96 })
    let a = 0, b = 0
    for (let h = 0; h < 360; h += 15) { a += m.cMax(0.6, h); b += u.cMax(0.6, h) }
    expect(b).toBeLessThan(a)
  })
})
