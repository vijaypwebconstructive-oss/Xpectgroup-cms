/**
 * Shrinks a photo in the browser before it is uploaded.
 *
 * Phone photos are often 3–10 MB; a document scan only needs about 1600px
 * to stay readable. Non-images (PDFs), images that cannot be decoded, and
 * images that would not get smaller are returned unchanged.
 */
export const compressImage = async (
  file: File,
  { maxDimension = 1600, quality = 0.8 } = {},
): Promise<File> => {
  // Small images are left as they are
  if (!file.type.startsWith("image/") || file.size < 300 * 1024) {
    return file;
  }

  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const width = Math.round(bitmap.width * scale);
    const height = Math.round(bitmap.height * scale);

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;

    // White background so transparent PNGs don't turn black as JPEG
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", quality),
    );
    if (!blob || blob.size >= file.size) return file;

    const baseName = file.name.replace(/\.[^.]+$/, "") || "image";
    return new File([blob], `${baseName}.jpg`, {
      type: "image/jpeg",
      lastModified: file.lastModified,
    });
  } catch {
    // The browser could not decode this image; upload the original
    return file;
  }
};

/** Read a file as a base64 data URL. */
export const readAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
