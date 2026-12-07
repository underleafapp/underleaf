// One page/type spec shared by the Typst source and the browser page, so both
// lay text out in the same box with the same font files.
import { join } from "node:path";

export const FONT_DIR = join(import.meta.dir, "../../public/fonts/catalog/source-serif-4");
export const FONT_FAMILY = "Source Serif 4";

export type Spec = {
  justify: boolean;
  /**
   * Browser only, for variable fonts with an `opsz` axis:
   * - "none": default instance (what Typst 0.14 uses),
   * - "auto": Chromium's own choice, opsz = font size in CSS px,
   * - "pt": opsz = font size in pt (what Typst 0.15 uses).
   */
  opticalSizing: "none" | "auto" | "pt";
  pageWidthMm: number;
  pageHeightMm: number;
  marginMm: number;
  bodyPt: number;
  h1Pt: number;
  h2Pt: number;
  leading: number; // line height as a multiple of font size
  listIndentEm: number; // marker box + gap before list text
};

export const BASE: Spec = {
  justify: false,
  opticalSizing: "none",
  pageWidthMm: 210,
  pageHeightMm: 297,
  marginMm: 25,
  bodyPt: 11,
  h1Pt: 18,
  h2Pt: 14,
  leading: 1.4,
  listIndentEm: 1.5,
};

export const PT_PER_MM = 72 / 25.4;
export const textWidthPt = (s: Spec) => (s.pageWidthMm - 2 * s.marginMm) * PT_PER_MM;
