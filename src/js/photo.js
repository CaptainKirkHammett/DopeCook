// Shrinks a photo on the phone before upload: longest side 1280 px, correct
// orientation, WebP (or JPEG where WebP encoding isn't supported), ~300 KB max.

export const MAX_SIDE = 1280;
const TARGET_BYTES = 300 * 1024;
const QUALITIES = [0.82, 0.72, 0.62, 0.5];

/** New size that fits inside max × max, keeping the aspect ratio. Never upscales. */
export function fitWithin(width, height, max = MAX_SIDE) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

async function decode(file) {
  // createImageBitmap applies the EXIF rotation (phones store photos sideways).
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch { /* fall through to <img> */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode(); // modern browsers also apply EXIF rotation to <img>
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function toBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** Returns a resized Blob ready to upload. Throws a friendly Error if the photo can't be read. */
export async function resizePhoto(file) {
  let source;
  try {
    source = await decode(file);
  } catch {
    throw new Error("Couldn't read this photo. Try taking it again or choose a JPEG.");
  }
  const { width, height } = fitWithin(source.width, source.height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, width, height);
  source.close?.();

  let best = null;
  for (const type of ['image/webp', 'image/jpeg']) {
    for (const q of QUALITIES) {
      const blob = await toBlob(canvas, type, q);
      // Some browsers silently fall back to PNG when they can't encode WebP.
      if (!blob || blob.type !== type) break;
      best = blob;
      if (blob.size <= TARGET_BYTES) return blob;
    }
    if (best) return best;
  }
  throw new Error("Couldn't process this photo on this phone.");
}

/** URL for showing a recipe's photo; the version makes the phone fetch a new one after a change. */
export function photoUrl(recipeId, photoUpdatedAt) {
  const v = photoUpdatedAt ? new Date(photoUpdatedAt).getTime() : 0;
  return `/api/photos/${recipeId}?v=${v}`;
}

/** URL for one specific photo (immutable per id). */
export function photoItemUrl(photoId) {
  return `/api/recipe-photos/${photoId}`;
}

export const MAX_PHOTOS = 10;

/**
 * Works out what to send to the server when a recipe form with photos is saved.
 * items:       photos currently shown, in order: { key, photoId? } (existing) or { key, blob } (new)
 * removed:     photoIds of existing photos the user removed
 * coverKey:    key of the photo shown as cover
 * coverTouched: true if the cover must be set explicitly (the user picked it, or the old cover was removed)
 */
export function planPhotoChanges({ items, removed, coverKey, coverTouched }) {
  const uploads = items.filter((i) => i.blob);
  const coverItem = items.find((i) => i.key === coverKey);
  return {
    deletes: [...removed],
    uploads,
    // null = leave it to the server (first photo becomes cover automatically)
    cover: coverTouched && coverItem ? coverItem : null
  };
}
