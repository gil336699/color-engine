import { describe, expect, it } from 'vitest'
import { generate } from './generate'
import { oklchCss, oneLine, slugs, toAco, toAse, toCss, toDtcg, toGpl, toScss, toSvgCard, toTailwind3, toTailwind4, type ExportPalette } from './formats'
import { parsePalette } from './palette-file'

const p: ExportPalette = { name: 'Dusk', gamut: 'srgb', colors: generate({ rule: 'value-plan', seed: 255, n: 5 }) }
const u16 = (b: Uint8Array, o: number) => (b[o]! << 8) | b[o + 1]!
const u32 = (b: Uint8Array, o: number) => ((b[o]! << 24) >>> 0) + (b[o + 1]! << 16) + (b[o + 2]! << 8) + b[o + 3]!

describe('exports', () => {
  it('slugs are safe and unique', () => {
    expect(slugs([{ ...p.colors[0]!, name: 'Burnt sienna' }, { ...p.colors[1]!, name: 'Burnt sienna' }])).toEqual(['burnt-sienna', 'burnt-sienna-2'])
  })
  it('CSS has hex for every browser and OKLCH where supported', () => {
    const css = toCss(p)
    expect(css).toContain(`: ${p.colors[0]!.hex};`)
    expect(css).toContain('@supports (color: oklch(0% 0 0))')
    expect(css).toContain(oklchCss(p.colors[0]!))
    expect(toTailwind4(p)).toMatch(/@theme \{\n {2}--color-[a-z-]+: oklch\(/)
  })
  it('grey hue is written as none', () => {
    expect(oklchCss({ lch: { l: 0.5, c: 0, h: NaN }, hex: '#636363', name: 'Grey' })).toBe('oklch(50.00% 0.0000 none)')
  })
  it('DTCG tokens parse and carry OKLCH components and hex', () => {
    const j = JSON.parse(toDtcg(p)) as Record<string, Record<string, { $value: { colorSpace: string; components: number[]; hex: string } }>>
    const g = j.dusk!
    const first = Object.values(g).find((v) => typeof v === 'object' && v && '$value' in v)!
    expect(first.$value.colorSpace).toBe('oklch')
    expect(first.$value.components).toHaveLength(3)
    expect(first.$value.hex).toBe(p.colors[0]!.hex)
  })
  it('GIMP palette reads back into the same colours', () => {
    const back = parsePalette(toGpl(p))
    expect(back.ok && back.doc.colors.map((c) => c.hex)).toEqual(p.colors.map((c) => c.hex))
  })
  it('ASE: header, block count, group, RGB entries', () => {
    const b = toAse(p)
    expect(String.fromCharCode(...b.slice(0, 4))).toBe('ASEF')
    expect(u16(b, 4)).toBe(1)
    expect(u32(b, 8)).toBe(p.colors.length + 2)
    expect(u16(b, 12)).toBe(0xc001)
    // Walk every block: lengths must add up to the file.
    let o = 12, n = 0
    while (o < b.length) { o += 6 + u32(b, o + 2); n++ }
    expect(o).toBe(b.length)
    expect(n).toBe(p.colors.length + 2)
  })
  it('ASE writes CMYK when given', () => {
    const b = toAse(p, () => [0.1, 0.2, 0.3, 0.4])
    expect(new TextDecoder().decode(b)).toContain('CMYK')
  })
  it('ACO: version 1 then version 2 with names', () => {
    const b = toAco(p)
    const n = p.colors.length
    expect(u16(b, 0)).toBe(1)
    expect(u16(b, 2)).toBe(n)
    const v2 = 4 + n * 10
    expect(u16(b, v2)).toBe(2)
    expect(u16(b, v2 + 2)).toBe(n)
    const names = p.colors.reduce((s, c) => s + 10 + 4 + (c.name.length + 1) * 2, 0)
    expect(b.length).toBe(v2 + 4 + names)
  })
  it('the SVG card is at real size in mm and names every colour', () => {
    const svg = toSvgCard(p)
    expect(svg).toMatch(/width="[\d.]+mm"/)
    for (const c of p.colors) expect(svg).toContain(c.name)
  })
})

describe('names are safe in text files', () => {
  const evil = { ...p, name: "Dusk\nconsole.log('INJECTED')// */ body{display:none} /*" }
  it('a name cannot end a comment or start a new line', () => {
    for (const text of [toCss(evil), toScss(evil), toTailwind3(evil), toTailwind4(evil), toGpl(evil)]) {
      // The whole name stays on the one line that holds it.
      const line = text.split('\n').find((l) => l.includes('Dusk')) ?? ''
      expect(line).toContain('INJECTED')
      expect(text).not.toMatch(/^console\.log/m)
      expect(text.split('*/').length).toBeLessThanOrEqual(text.split('/*').length)
    }
    expect(oneLine('a\r\nb\u2028c */ d')).toBe('a b c * / d')
  })
  it('accented names keep their letters in ids', () => {
    expect(slugs([{ ...p.colors[0]!, name: "Café crème" }])[0]).toBe('cafe-creme')
  })
})
