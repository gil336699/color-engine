import { describe, expect, it } from 'vitest'
import { deltaEOK } from './difference'
import { COLOR_NAMES, colorOfName, nameOf, namesFor, strays } from './names'
import { oklchToOklab, parseHex, rgbToOklch } from './spaces'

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
      const p = rgbToOklch([r / 255, g / 255, b / 255])
      total++
      if (deltaEOK(oklchToOklab(p), oklchToOklab(colorOfName(nameOf(p))!)) > 0.1) far++
    }
    // 15 % of an even sRGB grid was more than 0.10 (plain ΔEOK) from its name before the gaps were filled, and 5 % after the
    // first round of filling.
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


describe('a name says the colour’s own hue', () => {
  const grid: string[] = []
  for (let r = 0; r <= 255; r += 17) for (let g = 0; g <= 255; g += 17) for (let b = 0; b <= 255; b += 17) grid.push('#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join(''))
  const under = (name: string) => colorOfName(name.replace(/ \d+$/, ''))!

  it('every name is the name of its own colour', () => { for (const n of COLOR_NAMES) expect(nameOf(colorOfName(n)!)).toBe(n) })
  it('teals, a purple and dull browns are no longer greys (found on real pictures)', () => {
    for (const [hex, name] of [['#006a7a', /teal|petrol/i], ['#004c63', /petrol|blue/i], ['#8f76a3', /heather|purple/i], ['#91704f', /mocha/i], ['#7a1fa0', /purple/i]] as const) expect(nameOf(lch(hex)), hex).toMatch(name)
  })
  it('every grey from black to white has a grey’s name', () => {
    for (let v = 0; v <= 255; v++) { const n = nameOf(lch('#' + v.toString(16).padStart(2, '0').repeat(3))); expect(colorOfName(n)!.c, `${v}: ${n}`).toBeLessThan(0.02) }
    expect(nameOf(lch('#808080'))).toBe('Grey'); expect(nameOf(lch('#ffffff'))).toBe('White'); expect(nameOf(lch('#000000'))).toBe('Black')
  })
  it('one screen colour in 200 at most has a name of another hue', () => {
    const wrong = grid.filter((h) => strays(lch(h), under(nameOf(lch(h))), 35))
    expect(wrong.length / grid.length).toBeLessThan(0.005)
  })
  it('a second choice keeps the hue: when Sage is taken, a green is not called Turquoise', () => {
    const irises = ['#dcd7d0', '#bdbeb5', '#8dab9a', '#6baa84', '#6a848a', '#446891', '#455c6c', '#22313f'].map(lch), names = namesFor(irises)
    expect(names).toContain('Sage'); expect(names[3]).toBe('Jade')
    names.forEach((n, i) => expect(strays(irises[i]!, under(n)), n).toBe(false))
    // Eight of one hue: numbers are allowed, another hue's name is not.
    const blues = Array.from({ length: 8 }, (_, i) => ({ l: 0.35 + i * 0.05, c: 0.11, h: 255 })), said = namesFor(blues)
    expect(new Set(said).size).toBe(8); said.forEach((n, i) => { if (!/\d/.test(n)) expect(strays(blues[i]!, under(n)), n).toBe(false) })
  })
  it('knows when a name strays', () => {
    const teal = lch('#006a7a'), grey = lch('#808080')
    expect(strays(teal, lch('#4a5866'))).toBe(true); expect(strays(teal, lch('#2a8586'))).toBe(false)
    expect(strays(grey, lch('#6f5a46'))).toBe(true); expect(strays(grey, lch('#8b7d70'))).toBe(false)
    // Either side of 0°: 350 and 10 are neighbours.
    expect(strays({ l: 0.6, c: 0.2, h: 350 }, { l: 0.6, c: 0.2, h: 10 })).toBe(false)
  })
})
