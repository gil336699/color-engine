import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { deltaE2000, deltaEOK, deltaEOK2, splitOK } from './difference'
import type { Lab } from './types'

const rows = readFileSync(new URL('../test-fixtures/sharma-ciede2000.txt', import.meta.url), 'utf8')
  .trim().split(/\r?\n/).filter((l) => /^-?\d/.test(l.trim())).map((l) => l.trim().split(/\s+/).map(Number))

describe('CIEDE2000 (Sharma, Wu and Dalal 2005, all 34 pairs)', () => {
  it('has all 34 pairs', () => expect(rows.length).toBe(34))
  rows.forEach((r, i) => {
    it(`pair ${i + 1}`, () => {
      const a = r.slice(0, 3) as unknown as Lab, b = r.slice(3, 6) as unknown as Lab
      expect(Math.abs(deltaE2000(a, b) - (r[6] as number))).toBeLessThan(1e-4)
      expect(Math.abs(deltaE2000(b, a) - (r[6] as number))).toBeLessThan(1e-4)
    })
  })
})

describe('ΔEOK', () => {
  it('is straight distance, and ΔEOK2 doubles a and b', () => {
    expect(deltaEOK([0.5, 0, 0], [0.5, 0.03, 0.04])).toBeCloseTo(0.05, 12)
    expect(deltaEOK2([0.5, 0, 0], [0.5, 0.03, 0.04])).toBeCloseTo(0.1, 12)
  })
  it('splits into lightness, chroma and hue', () => {
    const s = splitOK([0.5, 0.1, 0], [0.6, 0, 0.1])
    expect(s.dl).toBeCloseTo(0.1, 12)
    expect(s.dc).toBeCloseTo(0, 12)
    expect(s.dh).toBeCloseTo(Math.hypot(0.1, 0.1), 12)
  })
})
