import { describe, expect, it } from 'vitest'
import { COLOR_NAMES, nameOf, namesFor, nearestName } from './names'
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
  it('fills the gaps that gave wrong names: dark olive, steel blue, vivid cyan and magenta', () => {
    expect(nameOf(lch('#66693e'))).toBe('Olive drab')
    expect(nameOf(lch('#377a9b'))).toBe('Steel blue')
    expect(nameOf(lch('#00ffff'))).not.toBe('Seafoam')
    expect(nameOf(lch('#ff00ff'))).not.toBe('Fuchsia')
    let far = 0, total = 0
    for (let r = 0; r <= 255; r += 17) for (let g = 0; g <= 255; g += 17) for (let b = 0; b <= 255; b += 17) {
      total++
      if (nearestName(rgbToOklch([r / 255, g / 255, b / 255])).d > 0.1) far++
    }
    // 15 % of an even sRGB grid was more than 0.10 from any name before the gaps were filled.
    expect(far / total).toBeLessThan(0.05)
  })
  it('a colour whose next free name is far off keeps its best name with a number', () => {
    expect(namesFor([lch('#3f9a7d'), lch('#409b7e')])).toEqual(['Jade', 'Jade 2'])
    expect(namesFor([lch('#2f5fb3'), lch('#1943cd')])[1]).not.toBe('Violet')
  })
})

describe('dark colours keep their hue in their names', () => {
  it('a dark green and a dark olive are named as greens, not as browns or black', () => {
    const green = nameOf(rgbToOklch(parseHex('#213011') ?? [0, 0, 0]))
    const olive = nameOf(rgbToOklch(parseHex('#323728') ?? [0, 0, 0]))
    expect(['Umber', 'Ink', 'Charcoal', 'Lamp black']).not.toContain(green)
    expect(['Umber', 'Ink', 'Charcoal', 'Lamp black']).not.toContain(olive)
    expect(green).toMatch(/forest|green|olive|pine/i)
    expect(olive).toMatch(/olive|green|moss/i)
  })
})

