# color-engine

The colour maths shared by [Color Studio](https://gil336699.github.io/color-studio/) and the other studios (Voronoi Studio, Line Growth, Molecule Studio…). Plain TypeScript, no dependencies, deterministic: a recipe and a seed always give the same palette in every app.

## What it does

- **Conversions** through XYZ D65 with the CSS Color 4 matrices: sRGB, Display P3, OKLab, OKLCH, CIELAB (D50 with Bradford, and D65 for the Ou models). Value is CIELAB L*, what a black-and-white photo shows and about Munsell value × 10; `looksLikeOf` adds how light a vivid colour looks (Fairchild & Pirrotta 1991), and `looksLikeIsRough` says when that is only an estimate.
- **Gamut walls**: the most chroma a lightness and hue can hold (`cMax`), cusps, a 3D mesh of the gamut, and gamut mapping by CSS ray trace, MINDE or clipping.
- **Colour difference**: ΔEOK, ΔEOK2 and CIEDE2000 (all 34 of Sharma's test pairs).
- **Colour-vision deficiency**: Viénot (protan, deutan) and Brettel (tritan) on linear sRGB, with the matrices exported for shaders, plus a value grey (same luminance, so the same L*) for the squint test.
- **Contrast**: WCAG 2.2.
- **Generators**: value plan, sunflower (golden angle), harmony schemes, chart colours (categorical, sequential, diverging), a painter's value series, a designer's accent set, chords (lightness as pitch, chroma as loudness) and mood flow. Locks keep chosen colours.
- **Mood flow** (`moodFlow`, `colourForFeeling`): the colour that reads as a given warm–cool, heavy–light and active–passive feeling (Ou et al. 2018, inverted: L* from heaviness, then the activity ellipse and warmth in a*b*), and palettes that follow a path of feelings, each colour flagged when it can only come near.
- **Composition**: share presets (equal, 60 · 30 · 10, golden split, light balance; the last three labelled as traditions), whole-number shares that add to 100, and moving the border between two shares.
- **Print CMYK** from Fogra's measured press data (FOGRA51, FOGRA52, FOGRA39): CMYK to Lab, separation with medium GCR and an ink limit, and the printable gamut as walls and a mesh. Approximate; proof with your printer's profile.
- **Curves**: value, hue, chroma and share as four curves over a palette (even, water depth, growth, exponential, Fibonacci, wave, golden angle, wheel schemes). The starting colours are never changed.
- **Gradients** blended in sRGB, linear light, OKLab or OKLCH, with checks of what each blend does (value bend, grey dip, step evenness in CIEDE2000), a warning when vivid blue fades toward white (Hung & Berns 1995), and CSS and SVG gradient files.
- **Predicted harmony** of every pair and the palette mean: Ou et al. (2018) universal model and Ou & Luo (2006), in CIELAB with the D65 white. The tests match values computed from the papers' formulas and colours to 0.0005. `harmonyTestNote` says when a palette is bigger than the sets a model was tested on.
- **Colour feeling**: warm–cool, heavy–light and active–passive (Ou et al. 2018, Eqs. 1–3), per colour and for the palette.
- **Scores with reasons**: every check returns a sentence, its source and its evidence grade.
- **Files**: a versioned palette file (it keeps shares and mood paths; 0.1 files still open), paste-anything parsing, share links, and exports (CSS, SCSS, Tailwind 3 and 4, DTCG tokens, GIMP, ASE, ACO, Procreate swatches, SVG swatch card).

## Use it in an app

```bash
git submodule add https://github.com/gil336699/color-engine vendor/color-engine
```

```ts
import { generate, scorePalette } from '../vendor/color-engine/src'

const palette = generate({ rule: 'value-plan', seed: 255, n: 5 })
const reasons = scorePalette(palette)
```

Pin the submodule to a tag. In the app, ESLint ignores `vendor/`, Vitest excludes `vendor/**`, and CI checks out with `submodules: true`.

## Develop

```bash
npm install
npm test
npm run lint
npm run build
```

MIT licence.
