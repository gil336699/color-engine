import { describe, expect, it } from 'vitest'
import { generate } from './generate'
import { hueFamilies, scorePalette, type ReasonId } from './score'
import { docSwatches, parsePalette } from './palette-file'

const pal = (text: string) => { const p = parsePalette(text); if (!p.ok) throw new Error(p.error); return docSwatches(p.doc) }
const get = (r: ReturnType<typeof scorePalette>, id: ReasonId) => r.find((x) => x.id === id)!

describe('scores', () => {
  it('the value plan passes every check except hue count', () => {
    const r = scorePalette(generate({ rule: 'value-plan', seed: 255, n: 5 }))
    for (const id of ['value-range', 'value-steps', 'distinct', 'red-green', 'contrast'] as const) expect(get(r, id).verdict).toBe('good')
    expect(get(r, 'hue-families').value).toBeGreaterThan(3)
  })
  it('three mid greys fail value range, value steps and contrast', () => {
    const r = scorePalette(pal('#777777 #7a7a7a #7d7d7d'))
    expect(get(r, 'value-range').verdict).toBe('weak')
    expect(get(r, 'value-steps').verdict).toBe('weak')
    expect(get(r, 'contrast').verdict).toBe('weak')
  })
  it('red and green of one value: fine normally, weak for red–green colour blindness, and the sentence names them', () => {
    const r = scorePalette(pal('#c0392b #3a8a3a'))
    expect(get(r, 'distinct').verdict).toBe('good')
    expect(get(r, 'red-green').verdict).toBe('weak')
    expect(get(r, 'red-green').sentence).toMatch(/confuse/)
  })
  it('a closest pair below one just-noticeable step is called the same colour', () => {
    expect(get(scorePalette(pal('#777777 #787878 #202020')), 'distinct').sentence).toContain('same colour')
    expect(get(scorePalette(pal('#777777 #7f7f7f #202020')), 'distinct').sentence).not.toContain('same colour')
  })
  it('one hue family is not marked good: Kuler users rated it lower than 2 or 3', () => {
    const r = scorePalette(pal('#1d3557 #2f5fb3 #6a8ed8 #9cc9ea'))
    expect(get(r, 'hue-families').value).toBe(1)
    expect(get(r, 'hue-families').verdict).not.toBe('good')
  })
  it('an accent set is not faulted for its quiet background and surface', () => {
    const r = scorePalette(generate({ rule: 'accent', seed: 4, n: 5 }), 'design')
    for (const id of ['value-steps', 'distinct', 'red-green'] as const) expect(get(r, id).verdict).toBe('good')
    expect(get(r, 'distinct').sentence).toContain('on purpose')
  })
  it('a diverging scale is checked side by side: its mirrored values are not a fault', () => {
    const p = generate({ rule: 'data', data: 'diverging', seed: 3, n: 7 })
    expect(get(scorePalette(p, 'data'), 'value-steps').verdict).toBe('weak')
    const r = get(scorePalette(p, 'data', { diverging: true }), 'value-steps')
    expect(r.verdict).toBe('good')
    expect(r.sentence).toContain('mirror')
  })
  it('harmony: the mean of the pairs with the weakest pair named, and the 3-colour test limit said', () => {
    const r = get(scorePalette(pal('#264653 #2a9d8f #e9c46a #f4a261 #e76f51')), 'harmony')
    expect(r.value).toBeCloseTo(-0.3943, 2)
    expect(r.pair).toEqual([1, 4])
    expect(r.sentence).toContain('only with the 2006 model')
    expect(r.sentence).toContain('Weakest pair')
    expect(get(scorePalette(pal('#264653 #2a9d8f #e9c46a #f4a261 #e76f51'), 'any', { harmony: 'ou2006' }), 'harmony').sentence).toContain('up to three colours')
    expect(get(scorePalette(pal('#264653 #2a9d8f #e9c46a'), 'any', { harmony: 'ou2006' }), 'harmony').sentence).not.toContain('Averaging')
    expect(get(scorePalette(pal('#264653 #2a9d8f #e9c46a')), 'harmony').sentence).toContain('only with the 2006 model')
    expect(r.verdict).toBe('fair')
    const pair = get(scorePalette(pal('#a9c4ec #1f3b73')), 'harmony')
    expect(pair.value).toBeCloseTo(0.5258, 2)
    expect(pair.sentence).not.toContain('three colours')
    expect(pair.sentence).toContain('none is published')
    expect(get(scorePalette(pal('#a9c4ec #1f3b73'), 'any', { harmony: 'ou2006' }), 'harmony').value).toBeCloseTo(0.47, 2)
  })
  it('feeling: a palette of reds reads warm and active, pale tints read light', () => {
    expect(get(scorePalette(pal('#ff0000 #e2452f #c46a4c')), 'feeling').sentence).toMatch(/reads warm .*active/)
    expect(get(scorePalette(pal('#f4ebcc #e9edf0 #f4dcd0')), 'feeling').sentence).toContain('light')
  })
  it('every reason carries a source and a grade', () => {
    for (const x of scorePalette(generate({ rule: 'harmony', seed: 2, n: 5 }))) { expect(x.source.length).toBeGreaterThan(5); expect(x.grade).toBeTruthy() }
  })
  it('hue families ignore neutrals and join hues within 30°', () => {
    expect(hueFamilies(pal('#ffffff #000000 #808080'))).toBe(0)
    expect(hueFamilies(pal('#d9261c #e2452f #2b3caa'))).toBe(2)
  })
  it('chart use does not count many hues as a fault', () => {
    const r = scorePalette(generate({ rule: 'data', data: 'categorical', seed: 1, n: 6 }), 'data')
    expect(get(r, 'hue-families').verdict).toBe('info')
  })
})
