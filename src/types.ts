// Shared types. Colours are plain numbers: sRGB channels run 0 to 1 when in gamut (encoded unless named "linear").

export type Vec3 = readonly [number, number, number]
export type Mat3 = readonly [Vec3, Vec3, Vec3]

/** Encoded RGB channels, 0 to 1 inside the gamut. */
export type Rgb = Vec3
/** OKLab: L 0 to 1, a and b about -0.4 to 0.4. */
export type Oklab = Vec3
/** CIELAB, D50 (as CSS lab() and print data use): L 0 to 100. */
export type Lab = Vec3

/** OKLCH. Hue is in degrees, or NaN when the colour is grey and has no hue (CSS "none"). */
export interface Oklch {
  readonly l: number
  readonly c: number
  readonly h: number
}

/** A '#rrggbb' string, lower case. */
export type Hex = `#${string}`

/** The RGB gamuts the engine knows. Both use the sRGB transfer curve. */
export type Gamut = 'srgb' | 'p3'

/**
 * One colour of a palette. `lch` is the colour itself, already inside the palette's gamut (it may be outside sRGB
 * when the gamut is Display P3); `hex` is its sRGB version, fitted when needed, for formats that only know hex.
 */
export interface Swatch {
  readonly lch: Oklch
  readonly hex: Hex
  readonly name: string
  readonly role?: string
}
