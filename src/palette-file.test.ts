import { describe, expect, it } from 'vitest'
import { generate } from './generate'
import { docSwatches, parsePalette, parseShare, shareHash, toDoc, PALETTE_SCHEMA } from './palette-file'

describe('palette file', () => {
  const list = generate({ rule: 'value-plan', seed: 255, n: 5 })
  it('round trips through JSON with names, recipe and locks', () => {
    const doc = toDoc(list, { name: 'Dusk', recipe: { rule: 'value-plan', seed: 255, n: 5 }, locked: [false, true] })
    const back = parsePalette(JSON.stringify(doc))
    expect(back.ok).toBe(true)
    if (!back.ok) return
    expect(back.doc.name).toBe('Dusk')
    expect(back.doc.colors[1]?.locked).toBe(true)
    expect(back.doc.recipe?.seed).toBe(255)
    expect(docSwatches(back.doc).map((s) => s.hex)).toEqual(list.map((s) => s.hex))
    expect(docSwatches(back.doc).map((s) => s.name)).toEqual(list.map((s) => s.name))
  })
  it('keeps wide-gamut colours exactly', () => {
    const p3 = generate({ rule: 'sunflower', seed: 3, n: 8, strength: 1 }, 'p3')
    const doc = toDoc(p3, { gamut: 'p3' })
    expect(doc.colors.some((c) => c.oklch)).toBe(true)
    const back = docSwatches(doc)
    back.forEach((s, i) => expect(s.lch.c).toBeCloseTo(p3[i]!.lch.c, 3))
  })
  it('reads hex text, Coolors links, JSON lists and GIMP palettes', () => {
    const hexes = (t: string) => { const p = parsePalette(t); return p.ok ? p.doc.colors.map((c) => c.hex) : p.error }
    expect(hexes('#ECEFF2, deaca1;  #579681')).toEqual(['#eceff2', '#deaca1', '#579681'])
    expect(hexes('https://coolors.co/eceff2-deaca1-579681')).toEqual(['#eceff2', '#deaca1', '#579681'])
    expect(hexes('["#eceff2", "#deaca1"]')).toEqual(['#eceff2', '#deaca1'])
    expect(hexes('GIMP Palette\nName: X\n#\n236 239 242\tMist\n 87 150 129\tJade\n')).toEqual(['#eceff2', '#579681'])
  })
  it('bad input gets a plain message', () => {
    const bad = (t: string) => { const p = parsePalette(t); return p.ok ? '' : p.error }
    expect(bad('hello')).toMatch(/No colours found/)
    expect(bad('')).toMatch(/Nothing to read/)
    expect(bad(JSON.stringify({ schema: PALETTE_SCHEMA, version: 9, colors: [{ hex: '#000000' }] }))).toMatch(/newer Color Studio/)
    expect(bad(JSON.stringify({ schema: PALETTE_SCHEMA, version: 1, colors: [{ hex: 'red' }] }))).toMatch(/valid hex/)
  })
  it('share links round trip', () => {
    const doc = toDoc(list, { name: 'Dusk & dawn', recipe: { rule: 'value-plan', seed: 255, n: 5 } })
    const back = parseShare(`#${shareHash(doc)}`)
    expect(back?.name).toBe('Dusk & dawn')
    expect(back?.colors.map((c) => c.hex)).toEqual(doc.colors.map((c) => c.hex))
    expect(back?.colors.map((c) => c.name)).toEqual(doc.colors.map((c) => c.name))
    expect(back?.recipe).toEqual(doc.recipe)
    expect(parseShare('#x=1')).toBeNull()
  })
})
