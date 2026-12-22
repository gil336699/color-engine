# Changelog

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
