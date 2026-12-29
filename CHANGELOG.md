# Changelog

## 0.4.1 2026-12-28

- **Names say a colour's own hue** (`names.ts`). They are chosen by `deltaEOK2`, where hue and chroma count double, and a name of another hue costs 0.04 more. By plain `deltaEOK` a teal took the name of a blue-grey as dark as it. `strays` says when a name is of another hue.
- 38 names fill the gaps: White, Grey, Black, Purple, dark teals, dull browns and purples, bright greens. 165 in all.
- `namesFor`: a second choice keeps the colour's hue (a green beside Sage is Jade, not Turquoise). `NAME_SLACK` is 0.06, in ΔEOK2. `nearestName` returns its distance in ΔEOK2, and `colorOfName` gives the colour a name stands for.
- Names in files and in palettes that already have them are kept.

## 0.4.0 2026-12-27

- **Curves** (`curves.ts`): a palette read as four curves, value, hue, chroma and share, from its lightest colour to its darkest. `applyCurves` works the result out from the colours it is given and never changes them, so a curve at strength 0 gives them back exactly. Laws: same, even, water depth (the same fraction of the light at each step), growth (an S-curve), exponential, Fibonacci, wave, the golden angle, and wheel schemes on a painter's, screen or OKLCH wheel. Locked colours stay, and a press's wall can be given.
- `cleanCurves` reads curves back from a file, checked field by field; `smallestValueStep` gives the smallest value step in a palette.

## 0.3.2 2026-12-26

- Categorical chart colours keep away from locked colours. `generate` left locked colours in their places but picked the others as if they were not there, so a locked brick or orange could end up next to a green that a red–green colour-blind viewer sees as the same colour. Locked colours now count as picked already. Recipes with nothing locked give the same palettes as before.
- `generate` takes a fourth argument, `wall`: the most chroma a press can print at a lightness and hue (a print model's `cMax`). Categorical chart colours are then picked inside it. Picked for a screen and fitted to the press afterwards, about half of the 8-colour sets had two colours a red–green colour-blind viewer cannot tell apart.

## 0.3.1 2026-12-22

- Coolors links keep codes made only of letters: `https://coolors.co/ffffff-000000-…` opened without its white, and `…/palette/eeeeee-dddddd-…` lost both greys. The link's address is now removed before the codes are read.
- Pasted text also reads `#rgb` and `#rrggbbaa`. Transparency is left out, with a note saying so.
- The gradient SVG labels each stop on two lines, its name (when it has one) above its hex, so the hex no longer prints twice and neighbouring labels stay apart.

## 0.3.0 2026-12-22

- Procreate swatches: `toProcreate` writes a `.swatches` file (a ZIP holding `Swatches.json`) with up to 30 colours as hue, saturation and brightness in sRGB. Procreate keeps colours, not names.
- `zipStored` writes a ZIP with every file stored uncompressed, and `crc32` is the ZIP and PNG checksum; both have no dependencies.
- `rgbToHsb` converts sRGB to hue, saturation and brightness, each 0 to 1.

## 0.2.0 2026-12-21

- Mood flow: `colourForFeeling` finds the colour that reads as a feeling on Ou et al.'s (2018) three scales, and `moodFlow` makes a palette that follows a path of feelings. A colour past the gamut is pulled in at the same hue and value and flagged.
- Chord rule: a chord as colours, with note names from the hue.
- Composition: share presets, whole-number shares and border moves, kept in palette files and share links.
- Names: dark greens keep their hue (Deep forest, Black olive, Bottle green) instead of all becoming Umber.
- Colour-vision matrices exported for shaders, including the tritan plane.
- Mood flow chooses the whole path at once (Viterbi), so every feeling on a path is reached whatever the base hue; the old step-by-step choice left half the hues ending passive.
- CMYK: dark colours get black ink (two starting points per black level), and `fit` always returns a colour that `separate` prints.
- Composition: the golden split keeps every share at 2 % or more; the light-balance preset is now called "Balanced by lightness".
- Wording: the closest-pair sentence gives the just-noticeable step (about 0.02); the blue-shift, chord, sunflower and accent notes were corrected after a colour scientist's review; a feeling with no lean reads "neutral".

## 0.1.0 2026-12-21

The first release, with Color Studio 0.1.0.
