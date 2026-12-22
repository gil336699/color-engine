import { describe, expect, it } from 'vitest'
import { generate, makeSwatch } from './generate'
import { crc32, oklchCss, oneLine, PROCREATE_MAX, rgbToHsb, slugs, toAco, toAse, toCss, toDtcg, toGpl, toProcreate, toScss, toSvgCard, toTailwind3, toTailwind4, type ExportPalette } from './formats'
import { parsePalette } from './palette-file'

import { parseHex, rgbToOklch } from './spaces'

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

describe('Procreate swatches', () => {
  const readZip = (z: Uint8Array) => {
    const dv = new DataView(z.buffer, z.byteOffset, z.byteLength)
    const end = z.length - 22
    expect(dv.getUint32(end, true)).toBe(0x06054b50)
    const count = dv.getUint16(end + 10, true), cdAt = dv.getUint32(end + 16, true)
    const out: { name: string; data: Uint8Array; crc: number }[] = []
    let o = cdAt
    for (let i = 0; i < count; i++) {
      expect(dv.getUint32(o, true)).toBe(0x02014b50)
      const crc = dv.getUint32(o + 16, true), size = dv.getUint32(o + 24, true), nl = dv.getUint16(o + 28, true), at = dv.getUint32(o + 42, true)
      const name = new TextDecoder().decode(z.subarray(o + 46, o + 46 + nl))
      expect(dv.getUint32(at, true)).toBe(0x04034b50)
      expect(dv.getUint16(at + 8, true)).toBe(0)
      const ln = dv.getUint16(at + 26, true), lx = dv.getUint16(at + 28, true)
      out.push({ name, data: z.subarray(at + 30 + ln + lx, at + 30 + ln + lx + size), crc })
      o += 46 + nl
    }
    return out
  }
  it('crc32 gives the standard check value', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
    expect(crc32(new Uint8Array())).toBe(0)
  })
  it('writes a ZIP holding Swatches.json with the palette as hue, saturation and brightness', () => {
    const colors = ['#ff0000', '#00ff00', '#0000ff', '#808080', '#ffffff'].map((h) => makeSwatch(rgbToOklch(parseHex(h)!), 'srgb'))
    const files = readZip(toProcreate({ name: 'Dusk', colors, gamut: 'srgb' }))
    expect(files.map((f) => f.name)).toEqual(['Swatches.json'])
    expect(crc32(files[0]!.data)).toBe(files[0]!.crc)
    const json = JSON.parse(new TextDecoder().decode(files[0]!.data))
    expect(json).toHaveLength(1)
    expect(json[0].name).toBe('Dusk')
    const sw = json[0].swatches as { hue: number; saturation: number; brightness: number; alpha: number; colorSpace: number }[]
    expect(sw).toHaveLength(5)
    expect(sw[0]).toEqual({ hue: 0, saturation: 1, brightness: 1, alpha: 1, colorSpace: 0 })
    expect(sw[1]!.hue).toBeCloseTo(1 / 3, 5)
    expect(sw[2]!.hue).toBeCloseTo(2 / 3, 5)
    expect(sw[3]!.saturation).toBe(0)
    expect(sw[3]!.brightness).toBeCloseTo(128 / 255, 5)
    expect(sw[4]).toMatchObject({ saturation: 0, brightness: 1 })
  })
  it('keeps at most 30 swatches', () => {
    const colors = Array.from({ length: 34 }, (_, i) => makeSwatch({ l: 0.3 + i * 0.015, c: 0.05, h: i * 10 }, 'srgb'))
    const json = JSON.parse(new TextDecoder().decode(readZip(toProcreate({ name: '', colors, gamut: 'srgb' }))[0]!.data))
    expect(json[0].swatches).toHaveLength(PROCREATE_MAX)
    expect(json[0].name).toBe('Color Studio')
  })
  it('rgbToHsb covers every hue sector', () => {
    expect(rgbToHsb([1, 1, 0])[0]).toBeCloseTo(1 / 6, 9)
    expect(rgbToHsb([0, 1, 1])[0]).toBeCloseTo(3 / 6, 9)
    expect(rgbToHsb([1, 0, 1])[0]).toBeCloseTo(5 / 6, 9)
    expect(rgbToHsb([1, 0, 0.5])[0]).toBeCloseTo(11 / 12, 9)
    expect(rgbToHsb([0, 0, 0])).toEqual([0, 0, 0])
  })
})
