import { Encodings, Font, FontNames } from "@pdf-lib/standard-fonts";

/**
 * Shared layout for PDF overlay fields.
 *
 * Both the on-screen preview (ContractViewer) and the generated PDF
 * (generateContract) use this, so text lands in exactly the same place
 * in both.
 *
 * COORDINATES
 * All positions are in "preview pixels": the PDF page drawn 850px wide,
 * measured from the TOP-LEFT corner. For an A4 page (595 x 842 pt) the
 * page is 850 x 1202 preview px, and 1 preview px = 0.7 pt.
 *
 * FIELD TYPES
 * - Text: `x` is where the text starts, `baseline` is the line the
 *   letters sit on (put it 2–3px above the printed blank/line).
 *   Older fields use `y` instead, which means baseline = y + 10pt.
 * - Image (signature): `x`, `y` is the top-left of a box of
 *   `width` x `height`; the image is scaled to fit inside it, centred.
 */

export const PREVIEW_WIDTH = 850;
export const DEFAULT_FONT_SIZE = 14; // preview px
const MIN_FONT_SIZE = 8;

// Legacy fields: generateContract used to draw text 10pt below `y`
const LEGACY_BASELINE_OFFSET_PT = 10;

export interface OverlayField {
  /** Key in the overlay data */
  id: string;
  /** Page number (1-based), or use `pages` to repeat the field */
  page?: number;
  /** Several pages, or "all" for every page */
  pages?: number[] | "all";
  x: number;
  /** Text only: letter baseline in preview px */
  baseline?: number;
  /** Image top, or legacy text position */
  y?: number;
  /** Text: maximum width (font shrinks to fit). Image: box width */
  width?: number;
  /** Image: box height */
  height?: number;
  /** Text size in preview px (default 14) */
  fontSize?: number;
  /** Centre the text within `width` */
  align?: "left" | "center";
  /** Second line for long text (e.g. an address), used when line 1 is full */
  overflow?: { x: number; baseline: number; width: number };
}

export interface PlacedText {
  kind: "text";
  text: string;
  x: number;
  baseline: number;
  fontSize: number;
}

export interface PlacedImage {
  kind: "image";
  src: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export type PlacedItem = PlacedText | PlacedImage;

const helvetica = Font.load(FontNames.Helvetica);
const winAnsi = Encodings.WinAnsi;

/**
 * Make text drawable with the PDF's built-in Helvetica font, which only
 * supports Western European characters: accents are removed where
 * possible (e.g. "Ł" → "L" is not possible, so it becomes "?").
 */
export const toDrawableText = (value: unknown): string =>
  [...String(value ?? "").replace(/\s+/g, " ").trim()]
    .map((ch) => {
      const code = ch.codePointAt(0)!;
      if (winAnsi.canEncodeUnicodeCodePoint(code)) return ch;
      const plain = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      return plain && winAnsi.canEncodeUnicodeCodePoint(plain.codePointAt(0)!)
        ? plain
        : "?";
    })
    .join("");

/** Width of text in Helvetica at the given size (same units as size). */
export const textWidth = (text: string, fontSize: number): number => {
  let units = 0;
  for (const ch of text) {
    const { name } = winAnsi.encodeUnicodeCodePoint(ch.codePointAt(0)!);
    units += helvetica.getWidthOfGlyph(name) || 0;
  }
  return (units / 1000) * fontSize;
};

/** Split words into lines that fit the given widths. Returns null if they don't fit. */
const wrapWords = (
  words: string[],
  widths: number[],
  fontSize: number,
): string[] | null => {
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    const lineWidth = widths[lines.length];
    if (lineWidth === undefined) return null;
    if (textWidth(candidate, fontSize) <= lineWidth) {
      current = candidate;
    } else if (current) {
      lines.push(current);
      current = word;
      const nextWidth = widths[lines.length];
      if (nextWidth === undefined || textWidth(word, fontSize) > nextWidth) {
        return null;
      }
    } else {
      return null; // a single word is wider than the line
    }
  }
  if (current) lines.push(current);
  return lines;
};

const isImageValue = (value: unknown) =>
  typeof value === "string" && value.startsWith("data:image");

/**
 * Work out where a field's value goes, in preview px.
 * `pdfPageWidthPt` is only needed to convert legacy `y` text fields.
 */
export function layoutField(
  field: OverlayField,
  value: unknown,
  pdfPageWidthPt: number,
): PlacedItem[] {
  if (value === null || value === undefined || value === "") return [];

  if (isImageValue(value)) {
    return [
      {
        kind: "image",
        src: value as string,
        x: field.x,
        y: field.y ?? 0,
        width: field.width ?? 100,
        height: field.height ?? 40,
      },
    ];
  }

  const text = toDrawableText(value);
  if (!text) return [];

  const ptPerPx = pdfPageWidthPt / PREVIEW_WIDTH;
  const baseline =
    field.baseline ??
    (field.y ?? 0) + LEGACY_BASELINE_OFFSET_PT / ptPerPx;
  let fontSize = field.fontSize ?? DEFAULT_FONT_SIZE;

  // Long text that may continue on a second line
  if (field.overflow && field.width) {
    const words = text.split(" ");
    const widths = [field.width, field.overflow.width];
    let lines = wrapWords(words, widths, fontSize);
    while (!lines && fontSize > MIN_FONT_SIZE) {
      fontSize -= 0.5;
      lines = wrapWords(words, widths, fontSize);
    }
    lines = lines ?? [text]; // still too long: let the first line run on
    const positions = [
      { x: field.x, baseline },
      { x: field.overflow.x, baseline: field.overflow.baseline },
    ];
    return lines.map((line, i) => ({
      kind: "text",
      text: line,
      x: positions[i].x,
      baseline: positions[i].baseline,
      fontSize,
    }));
  }

  // Single line: shrink to fit the width
  if (field.width) {
    while (textWidth(text, fontSize) > field.width && fontSize > MIN_FONT_SIZE) {
      fontSize -= 0.5;
    }
  }

  const x =
    field.align === "center" && field.width
      ? field.x + (field.width - textWidth(text, fontSize)) / 2
      : field.x;

  return [{ kind: "text", text, x, baseline, fontSize }];
}

/** Does this field appear on the given page? */
export const isFieldOnPage = (field: OverlayField, pageNumber: number) =>
  field.pages === "all" ||
  (Array.isArray(field.pages) && field.pages.includes(pageNumber)) ||
  field.page === pageNumber;
