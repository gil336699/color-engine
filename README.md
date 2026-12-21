# color-engine

The colour maths shared by [Color Studio](https://gil336699.github.io/color-studio/) and the other studios (Voronoi Studio, Line Growth, Molecule Studio…). Plain TypeScript, no dependencies, deterministic: a recipe and a seed always give the same palette in every app.

## What it does

- **Conversions** through XYZ D65 with the CSS Color 4 matrices: sRGB, Display P3, OKLab, OKLCH, CIELAB (D50 with Bradford, and D65 for the Ou models). Value is CIELAB L*, what a black-and-white photo and Munsell value measure; `looksLikeOf` adds how light a vivid colour looks (Fairchild & Pirrotta 1991).
- **Gamut walls**: the most chroma a lightness and hue can hold (`cMax`), cusps, a 3D mesh of the gamut, and gamut mapping by CSS ray trace, MINDE or clipping.
- **Colour difference**: ΔEOK, ΔEOK2 and CIEDE2000 (all 34 of Sharma's test pairs).
- **Colour-vision deficiency**: Viénot (protan, deutan) and Brettel (tritan) on linear sRGB, plus luminance grey and a value grey for the squint test.
- **Contrast**: WCAG 2.2.
- **Generators**: value plan, sunflower (golden angle), harmony schemes, chart colours (categorical, sequential, diverging), a painter's value series and a designer's accent set. Locks keep chosen colours.
- **Print CMYK** from Fogra's measured press data (FOGRA51, FOGRA52, FOGRA39): CMYK to Lab, separation with medium GCR and an ink limit, and the printable gamut as walls and a mesh. Approximate; proof with your printer's profile.
- **Gradients** blended in sRGB, linear light, OKLab or OKLCH, with checks of what each blend does (value bend, grey dip, step evenness in CIEDE2000), and CSS and SVG gradient files.
- **Scores with reasons**: every check returns a sentence, its source and its evidence grade.
- **Files**: a versioned palette file, paste-anything parsing, share links, and exports (CSS, SCSS, Tailwind 3 and 4, DTCG tokens, GIMP, ASE, ACO, SVG swatch card).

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
