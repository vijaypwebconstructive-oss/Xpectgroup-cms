import { PDFDocument, PDFImage, StandardFonts, rgb } from "pdf-lib";
import {
  PREVIEW_WIDTH,
  isFieldOnPage,
  layoutField,
  type OverlayField,
} from "../utils/contractLayout";

interface GenerateContractProps {
  pdfUrl: string;
  overlayFields: OverlayField[];
  overlayData: Record<string, any>;
  /** Kept for existing callers; coordinates are always 850px based */
  previewWidth?: number;
}

/**
 * Fill a PDF template with the overlay data and return the new PDF bytes.
 * Field positions come from the overlay field files (see contractLayout.ts).
 */
export async function generateContract({
  pdfUrl,
  overlayFields,
  overlayData,
}: GenerateContractProps): Promise<Uint8Array> {
  const templateBytes = await fetch(pdfUrl).then((res) => {
    if (!res.ok) throw new Error(`Could not load ${pdfUrl} (${res.status})`);
    return res.arrayBuffer();
  });

  const pdfDoc = await PDFDocument.load(templateBytes);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

  // Each signature image is embedded once and reused on every page
  const images = new Map<string, PDFImage>();
  const getImage = async (src: string) => {
    if (!images.has(src)) {
      if (src.startsWith("data:image/png")) {
        images.set(src, await pdfDoc.embedPng(src));
      } else if (src.startsWith("data:image/jpeg") || src.startsWith("data:image/jpg")) {
        images.set(src, await pdfDoc.embedJpg(src));
      } else {
        throw new Error("Signature must be a PNG or JPEG image");
      }
    }
    return images.get(src)!;
  };

  const pages = pdfDoc.getPages();

  for (const [index, page] of pages.entries()) {
    const pageNumber = index + 1;
    const pageWidth = page.getWidth();
    const pageHeight = page.getHeight();
    const ptPerPx = pageWidth / PREVIEW_WIDTH;

    for (const field of overlayFields) {
      if (!isFieldOnPage(field, pageNumber)) continue;

      for (const item of layoutField(field, overlayData[field.id], pageWidth)) {
        if (item.kind === "text") {
          page.drawText(item.text, {
            x: item.x * ptPerPx,
            y: pageHeight - item.baseline * ptPerPx,
            size: item.fontSize * ptPerPx,
            font,
            color: rgb(0, 0, 0),
          });
          continue;
        }

        // Image: fit inside the box, keep its shape, centre it
        // (same as object-fit: contain in the preview)
        const image = await getImage(item.src);
        const boxWidth = item.width * ptPerPx;
        const boxHeight = item.height * ptPerPx;
        const fit = Math.min(boxWidth / image.width, boxHeight / image.height);
        const width = image.width * fit;
        const height = image.height * fit;
        const boxLeft = item.x * ptPerPx;
        const boxBottom = pageHeight - (item.y + item.height) * ptPerPx;

        page.drawImage(image, {
          x: boxLeft + (boxWidth - width) / 2,
          y: boxBottom + (boxHeight - height) / 2,
          width,
          height,
        });
      }
    }
  }

  return pdfDoc.save();
}
