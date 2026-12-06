const ALLOWED_IMAGES = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

export function validateImage(file: Pick<File, 'type' | 'size'>): void {
  if (!ALLOWED_IMAGES.has(file.type)) throw new Error('Choisissez une image JPEG, PNG ou WebP.');
  if (file.size === 0 || file.size > MAX_IMAGE_BYTES)
    throw new Error('L’image doit peser moins de 15 Mo.');
}

/** Decode and re-encode pixels: metadata and oversized originals never leave the browser. */
export async function compressImage(file: File): Promise<File> {
  validateImage(file);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('Cette image est illisible. Essayez un autre fichier.');
  }
  try {
    const ratio = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Votre navigateur ne peut pas préparer cette image.');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (result) =>
          result ? resolve(result) : reject(new Error('Impossible de préparer cette image.')),
        'image/jpeg',
        0.8,
      ),
    );
    return new File([blob], file.name.replace(/\.[^.]*$/, '') + '.jpg', { type: 'image/jpeg' });
  } finally {
    bitmap.close();
  }
}

export function imageDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Impossible de lire cette image.'));
    reader.readAsDataURL(file);
  });
}
