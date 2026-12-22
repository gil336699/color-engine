import { describe, expect, it } from 'vitest'
import { generate } from './generate'
import { cleanRecipe, docShares, docSwatches, parsePalette, parseShare, shareHash, toDoc, PALETTE_SCHEMA } from './palette-file'
import { oklchToRgb, parseHex, rgbToOklch, toHex } from './spaces'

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
  it('keeps codes made only of letters in Coolors links, and reads #rgb and #rrggbbaa', () => {
    const hexes = (t: string) => { const p = parsePalette(t); return p.ok ? p.doc.colors.map((c) => c.hex) : p.error }
    expect(hexes('https://coolors.co/ffffff-000000-ff0000-00ff00-0000ff')).toEqual(['#ffffff', '#000000', '#ff0000', '#00ff00', '#0000ff'])
    expect(hexes('https://coolors.co/palette/eeeeee-dddddd-264653-abcdef')).toEqual(['#eeeeee', '#dddddd', '#264653', '#abcdef'])
    expect(hexes('#fff #0a8 #11223380')).toEqual(['#ffffff', '#00aa88', '#112233'])
    const p = parsePalette('#11223380 #445566')
    expect(p.ok && p.note).toMatch(/Transparency/)
    // A word made of a-f in a sentence is still not a colour.
    expect(hexes('the facade is #3a7bd5 and #123456')).toEqual(['#3a7bd5', '#123456'])
  })
  it('keeps GIMP colour names, and says when colours past 64 are left out', () => {
    const p = parsePalette('GIMP Palette\nName: X\n#\n236 239 242\tMist\n 87 150 129\tUntitled\n')
    expect(p.ok && p.doc.colors.map((c) => c.name)).toEqual(['Mist', undefined])
    const many = Array.from({ length: 70 }, (_, i) => `#${i.toString(16).padStart(2, '0')}3344`).join(' ')
    const q = parsePalette(many)
    expect(q.ok && q.doc.colors.length).toBe(64)
    expect(q.ok && q.note).toMatch(/first 64 of 70/)
  })
  it('words made of the letters a to f are not colours; images are refused', () => {
    const p = parsePalette('A decade of facade work, in #3a7bd5.')
    expect(p.ok && p.doc.colors.map((c) => c.hex)).toEqual(['#3a7bd5'])
    expect(parsePalette('We spent a decade on the facade.').ok).toBe(false)
    expect(parsePalette('#decade #facade').ok).toBe(true)
    const png = String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0) + ' #ffffff'
    const bad = parsePalette(png)
    expect(!bad.ok && bad.error).toMatch(/image/)
  })
  it('a rule from a newer version opens the colours, drops the recipe and says why', () => {
    const doc = { schema: PALETTE_SCHEMA, version: 1, name: 'New', gamut: 'srgb', colors: [{ hex: '#112233' }, { hex: '#ddeeff' }], recipe: { rule: 'gradient-map', seed: 1, n: 2 } }
    const p = parsePalette(JSON.stringify(doc))
    expect(p.ok).toBe(true)
    expect(p.ok && p.doc.recipe).toBeUndefined()
    expect(p.ok && p.note).toMatch(/gradient-map/)
    const link = parseShare(`#p=112233-ddeeff&r=${encodeURIComponent(JSON.stringify(doc.recipe))}`)
    expect(link?.colors.length).toBe(2)
    expect(link?.recipe).toBeUndefined()
    // A recipe with a bad field keeps only the good fields.
    const q = parsePalette(JSON.stringify({ ...doc, recipe: { rule: 'harmony', seed: 3, n: 2, scheme: 'wild', light: 300 } }))
    expect(q.ok && q.doc.recipe).toEqual({ rule: 'harmony', seed: 3, n: 2 })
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
  it('share links keep roles and locks', () => {
    const roled = list.map((s, i) => (i === 0 ? { ...s, role: 'accent' } : s))
    const doc = toDoc(roled, { locked: [true, false, true] })
    const back = parseShare(shareHash(doc))
    expect(back?.colors[0]?.role).toBe('accent')
    expect(back?.colors.map((c) => !!c.locked).slice(0, 3)).toEqual([true, false, true])
  })
  it('colour values in files are checked: impossible or contradicting OKLCH is dropped', () => {
    // The OKLCH list is written as raw text, as a file would hold it (1e999 reads as Infinity).
    const doc = (oklch: string) => `{"schema":"${PALETTE_SCHEMA}","version":1,"name":"X","gamut":"p3","colors":[{"hex":"#3a7bd5","oklch":${oklch}}]}`
    const kept = (oklch: unknown) => { const p = parsePalette(doc(typeof oklch === 'string' ? oklch : JSON.stringify(oklch))); return p.ok ? p.doc.colors[0]?.oklch !== undefined : 'error' }
    const real = rgbToOklch(parseHex('#3a7bd5')!)
    expect(kept([real.l, real.c, real.h])).toBe(true)
    expect(kept('[1e999, 0.1, 250]')).toBe(false)
    expect(kept([0.5, -0.1, 250])).toBe(false)
    expect(kept([0.9, 0.05, 90])).toBe(false)
  })
  it('GIMP: an empty name line is not filled from the next line, and RGBA rows keep clean names', () => {
    const p = parsePalette('GIMP Palette\nName:\nColumns: 2\n#\n10 20 30\tA\n')
    expect(p.ok && p.doc.name).not.toMatch(/Columns/)
    const q = parsePalette('GIMP Palette\nChannels: RGBA\nName: Y\n#\n10 20 30 255\tA\n')
    expect(q.ok && q.doc.colors[0]?.name).toBe('A')
  })
})

describe('shares in files and links', () => {
  const sw = [{ l: 0.9, c: 0.02, h: 90 }, { l: 0.5, c: 0.1, h: 30 }, { l: 0.3, c: 0.05, h: 250 }].map((lch) => ({ lch, hex: toHex(oklchToRgb(lch)), name: '' }))
  it('a file keeps the shares, scaled to add up to 1', () => {
    const doc = toDoc(sw, { shares: [6, 3, 1] })
    const back = parsePalette(JSON.stringify(doc))
    expect(back.ok).toBe(true)
    if (!back.ok) return
    const got = docShares(back.doc) ?? []
    ;[0.6, 0.3, 0.1].forEach((v, i) => expect(got[i]).toBeCloseTo(v, 12))
  })
  it('a file with shares on only some colours opens with none', () => {
    const doc = toDoc(sw, { shares: [6, 3, 1] })
    const broken = { ...doc, colors: doc.colors.map((c, i) => (i === 1 ? { hex: c.hex } : c)) }
    const back = parsePalette(JSON.stringify(broken))
    expect(back.ok && docShares(back.doc)).toBe(null)
    expect(back.ok && back.doc.colors.some((c) => 'share' in c)).toBe(false)
  })
  it('a file from 0.1 with no shares still opens', () => {
    const back = parsePalette(JSON.stringify(toDoc(sw)))
    expect(back.ok && docShares(back.doc)).toBe(null)
  })
  it('a share link carries the shares', () => {
    const doc = toDoc(sw, { shares: [0.618, 0.236, 0.146] })
    const back = parseShare(shareHash(doc))
    expect(back && docShares(back)?.map((v) => Math.round(v * 1000))).toEqual([618, 236, 146])
  })
})


describe('chord recipes in files and links', () => {
  it('keep their chord, note circle and inversion', () => {
    const recipe = { rule: 'chord' as const, seed: 5, n: 4, chord: 'min7' as const, circle: 'chromatic' as const, inversion: 2 }
    const colors = generate(recipe)
    const doc = toDoc(colors, { recipe })
    const back = parsePalette(JSON.stringify(doc))
    expect(back.ok && back.doc.recipe).toEqual(recipe)
    expect(parseShare(shareHash(doc))?.recipe).toEqual(recipe)
  })
  it('drop chord fields that make no sense, and keep the rest', () => {
    const r = cleanRecipe({ rule: 'chord', seed: 1, n: 3, chord: 'toString', circle: 'spiral', inversion: 9 }).recipe
    expect(r).toEqual({ rule: 'chord', seed: 1, n: 3 })
  })
})
