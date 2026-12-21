import { describe, expect, it } from 'vitest'
import { contrastRatio, textOn, wcagChecks } from './contrast'
import { parseHex } from './spaces'

const hex = (h: string) => parseHex(h)!
describe('WCAG 2.2 contrast', () => {
  it('matches the reference values', () => {
    expect(contrastRatio(hex('#767676'), hex('#ffffff'))).toBeCloseTo(4.5422, 4)
    expect(contrastRatio(hex('#777777'), hex('#ffffff'))).toBeCloseTo(4.4781, 4)
    expect(contrastRatio(hex('#000000'), hex('#ffffff'))).toBeCloseTo(21, 10)
    expect(contrastRatio(hex('#ffffff'), hex('#000000'))).toBeCloseTo(21, 10)
  })
  it('compares unrounded values with the thresholds', () => {
    expect(wcagChecks(contrastRatio(hex('#767676'), hex('#ffffff'))).aa).toBe(true)
    expect(wcagChecks(contrastRatio(hex('#777777'), hex('#ffffff'))).aa).toBe(false)
  })
  it('picks black or white text', () => {
    expect(textOn(hex('#ffff00')).rgb).toEqual([0, 0, 0])
    expect(textOn(hex('#1d2026')).rgb).toEqual([1, 1, 1])
  })
})
