/** Center-crops an uploaded image to 1:1 and scales it down to at most 320×320 (shown at up to 132 px; every list
 *  carries these photos, so their bytes count on every page): a WebP data URL, or JPEG where WebP is missing. */
export const cropAvatarSquare = (file: File) => cropTo(file, 320, 1);

/** An event banner: center-cropped to 1200×630 (the banner's shape) at most, so any photo fits the size cap. */
export const cropBanner = (file: File) => cropTo(file, 1200, 1200 / 630, 0.82);

async function cropTo(file: File, maxW: number, ratio: number, quality = 0.85): Promise<string> {
  const bitmap = await createImageBitmap(file);
  // The largest centred area of the wanted shape, scaled down to at most maxW wide.
  const sw = Math.min(bitmap.width, bitmap.height * ratio);
  const sh = sw / ratio;
  const w = Math.round(Math.min(maxW, sw));
  const h = Math.round(w / ratio);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.drawImage(bitmap, (bitmap.width - sw) / 2, (bitmap.height - sh) / 2, sw, sh, 0, 0, w, h);
  bitmap.close?.();

  let dataUrl = canvas.toDataURL('image/webp', quality);
  if (!dataUrl.startsWith('data:image/webp')) {
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }
  return dataUrl;
}
