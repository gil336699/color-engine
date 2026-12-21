import { describe, expect, it } from 'vitest'
import { COLOR_NAMES, nameOf, namesFor } from './names'
import { parseHex, rgbToOklch } from './spaces'

const lch = (h: string) => rgbToOklch(parseHex(h)!)
describe('colour names', () => {
  it('names are unique and plain', () => {
    expect(new Set(COLOR_NAMES).size).toBe(COLOR_NAMES.length)
    for (const n of COLOR_NAMES) expect(n).toMatch(/^[A-Z][a-z]+( [a-z]+)?$/)
  })
  it('an anchor colour gets its own name', () => {
    expect(nameOf(lch('#3f9a7d'))).toBe('Jade')
    expect(nameOf(lch('#e9edf0'))).toBe('Mist')
  })
  it('a palette never repeats a name, and taken names are skipped', () => {
    const names = namesFor([lch('#3f9a7d'), lch('#409b7e'), lch('#3e997c')])
    expect(new Set(names).size).toBe(3)
    expect(names[0]).toBe('Jade')
    expect(namesFor([lch('#3f9a7d')], ['Jade'])[0]).not.toBe('Jade')
  })
})
