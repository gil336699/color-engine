import { describe, expect, it } from 'vitest'
import { colourEmotion } from './emotion'
import { generate, ruleNote } from './generate'
import { cleanPath, colourForFeeling, DEFAULT_PATH, lstarForHeavy, moodFlow, samplePath, type FeltColour } from './mood'
import { cleanRecipe } from './palette-file'
import { oklabToLabD65, oklchToOklab, toHex } from './spaces'
import { fit } from './gamut'

const labOf = (p: Parameters<typeof oklchToOklab>[0]) => oklabToLabD65(oklchToOklab(p))
const f = (warm: number, heavy: number, active: number) => ({ warm, heavy, active })

describe('mood flow: colours solved from how they feel (Ou et al. 2018)', () => {
  it('heaviness gives the lightness exactly', () => {
    expect(lstarForHeavy(0)).toBeCloseTo(3.8 / 0.07, 10)
    expect(lstarForHeavy(-1.9)).toBeCloseTo(81.43, 2)
  })
  it("matches note 17's test vectors and reads back on target", () => {
    const vectors: [ReturnType<typeof f>, [number, number, number]][] = [
      [f(-1.5, -1.9, -0.7), [81.4, 2.9, -15.0]],
      [f(-0.8, -1.0, 0.0), [68.6, 24.9, -20.9]],
      [f(0.0, 0.0, 0.8), [54.3, 39.4, -17.8]],
      [f(0.8, 0.8, 1.5), [42.9, 49.6, -9.5]],
      [f(1.2, 1.4, 1.0), [34.3, 44.9, 6.3]],
    ]
    for (const [t, lab] of vectors) {
      const c = colourForFeeling(t, 'srgb', [lab[1], lab[2]])
      const got = labOf(c.lch)
      expect(Math.abs(got[0] - lab[0])).toBeLessThan(0.6)
      expect(Math.hypot(got[1] - lab[1], got[2] - lab[2])).toBeLessThan(1.5)
      const back = colourEmotion(got)
      expect(Math.abs(back.warm - t.warm)).toBeLessThan(0.03)
      expect(Math.abs(back.heavy - t.heavy)).toBeLessThan(0.03)
      expect(Math.abs(back.active - t.active)).toBeLessThan(0.03)
      expect(c.reached).toBe(true)
    }
  })
  it('a feeling no screen can show is flagged, not faked', () => {
    // Very light and very passive: more passive than any colour at L* 90 can be.
    const c = colourForFeeling(f(-0.5, -2.5, -2.0), 'srgb', [0, 0])
    expect(c.reached).toBe(false)
  })
  it('samples a path evenly, ends on its first and last stations', () => {
    const s = samplePath(DEFAULT_PATH, 5)
    expect(s).toHaveLength(5)
    expect(s[0]).toEqual(f(...DEFAULT_PATH[0]!))
    expect(s[4]?.warm).toBeCloseTo(DEFAULT_PATH[2]![0], 10)
    expect(s[4]?.heavy).toBeCloseTo(DEFAULT_PATH[2]![1], 10)
  })
  it('the flow stays on one branch: neighbours are close, never a jump across the wheel', () => {
    // With a teal anchor the nearest-to-anchor answer would jump branch half way (about 87 apart); continuity keeps
    // each colour near the one before instead.
    for (const anchor of [330, 195, 210]) {
      const fl = moodFlow(DEFAULT_PATH, 9, 'srgb', anchor)
      for (let i = 1; i < fl.length; i++) {
        const a = labOf(fl[i - 1]!.lch), b = labOf(fl[i]!.lch)
        expect(Math.hypot(a[1] - b[1], a[2] - b[2])).toBeLessThan(30)
      }
    }
    const flow = moodFlow(DEFAULT_PATH, 7, 'srgb', 330)
    for (let i = 1; i < flow.length; i++) {
      const a = labOf(flow[i - 1]!.lch), b = labOf(flow[i]!.lch)
      expect(Math.hypot(a[1] - b[1], a[2] - b[2])).toBeLessThan(30)
    }
    // Light to heavy along the default path: values fall.
    const L = flow.map((c) => labOf(c.lch)[0])
    for (let i = 1; i < L.length; i++) expect(L[i]!).toBeLessThan(L[i - 1]! + 0.5)
  })
  it('reaches every feeling on the default path, whatever the base hue (a far branch cut back to the wall would not)', () => {
    for (let h = 0; h < 360; h += 10) {
      const fl = moodFlow(DEFAULT_PATH, 5, 'srgb', h)
      expect(fl.every((c) => c.reached), `base hue ${h}`).toBe(true)
      expect((fl[4] as FeltColour).got.active).toBeGreaterThan(0.85)
    }
  })

  it('is a rule like the others: in palettes, files and links, with an honest note', () => {
    const p = generate({ rule: 'mood', seed: 7, n: 5, path: DEFAULT_PATH }, 'srgb')
    expect(p).toHaveLength(5)
    expect(p.every((s) => toHex(fit(s.lch, 'srgb')) === s.hex)).toBe(true)
    expect(p[0]?.role).toMatch(/cool|light|passive/)
    expect(cleanRecipe({ rule: 'mood', seed: 1, n: 4, path: [[-1.53, -1.9, -0.7], [9, 0, 0]] }).recipe?.path).toEqual([[-1.5, -1.9, -0.7], [3.5, 0, 0]])
    expect(cleanPath([[1, 2]])).toBeUndefined()
    // One station would make every colour the same.
    expect(cleanPath([[1, 0, 0]])).toBeUndefined()
    expect(cleanPath([[1, 0, 0], [-1, 1, 0]])).toHaveLength(2)
    const note = ruleNote({ rule: 'mood', seed: 1, n: 3 })
    expect(note.grade).toBe('B')
    expect(note.sentence).toContain('Ou et al. (2018)')
  })
})
