// Photo validation. The type is decided by the file's first bytes (its
// signature), not by what the browser claims, so only real images are stored.

export const MAX_PHOTO_BYTES = 1024 * 1024; // resized photos are ~200–300 KB
export const MAX_PHOTOS = 10; // per recipe

/** Returns 'image/jpeg' | 'image/webp' | 'image/png' or null. */
export function detectImageType(bytes) {
  if (!bytes || bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  const ascii = (from, to) => String.fromCharCode(...bytes.slice(from, to));
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** Returns { contentType } or { error, status }. */
export function validatePhoto(bytes) {
  if (!bytes || bytes.length === 0) return { status: 400, error: 'No photo received' };
  if (bytes.length > MAX_PHOTO_BYTES) return { status: 413, error: 'Photo is too large (max 1 MB after resizing)' };
  const contentType = detectImageType(bytes);
  if (!contentType) return { status: 415, error: 'Only JPEG, WebP or PNG photos are supported' };
  return { contentType };
}

/** ETag for a photo version: which photo, and when it was uploaded. */
export function photoEtag(uploadedAt, photoId) {
  return `"p${photoId ?? 0}-${new Date(uploadedAt).getTime()}"`;
}
