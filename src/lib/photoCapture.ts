import { MAX_INLINE_PHOTO_DATA_URL_LENGTH } from '../shared/asetra';

export interface CompressedPhotoResult {
  dataUrl: string;
  byteSize: number;
  width: number;
  height: number;
}

const MAX_INPUT_FILE_BYTES = 25 * 1024 * 1024; // 25 MB raw file safety cap

function isLikelyImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) {
    return file.type !== 'image/svg+xml';
  }
  const lower = (file.name || '').toLowerCase();
  return (
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg') ||
    lower.endsWith('.png') ||
    lower.endsWith('.webp') ||
    lower.endsWith('.heic') ||
    lower.endsWith('.heif')
  );
}

async function decodeImageDimensionsAndDraw(
  file: File
): Promise<{
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fall through to HTMLImageElement loader
    }
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
        cleanup: () => URL.revokeObjectURL(objectUrl),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not read the selected image. Try JPEG or PNG format.'));
    };
    img.src = objectUrl;
  });
}

export async function compressCameraPhoto(
  file: File,
  options: { maxDimension?: number; maxDataUrlLength?: number } = {}
): Promise<CompressedPhotoResult> {
  if (!file) {
    throw new Error('No photo file provided.');
  }
  if (!isLikelyImageFile(file)) {
    throw new Error('Unsupported file type. Capture or choose a JPEG, PNG, or WebP photo.');
  }
  if (file.size > MAX_INPUT_FILE_BYTES) {
    throw new Error('Selected image exceeds the 25 MB maximum file limit.');
  }

  const maxDataUrlLength = Math.min(
    MAX_INLINE_PHOTO_DATA_URL_LENGTH,
    options.maxDataUrlLength ?? MAX_INLINE_PHOTO_DATA_URL_LENGTH - 5000
  );
  const initialMaxDim = options.maxDimension ?? 1200;

  const decoded = await decodeImageDimensionsAndDraw(file);
  try {
    if (!decoded.width || !decoded.height) {
      throw new Error('Image has invalid dimensions.');
    }

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Image compression is unavailable in this browser.');
    }

    const dimensionSteps = [initialMaxDim, 880, 640];
    const qualitySteps = [0.78, 0.65, 0.5, 0.38];

    for (const maxDim of dimensionSteps) {
      const scale = Math.min(1, maxDim / Math.max(decoded.width, decoded.height));
      const targetW = Math.max(1, Math.round(decoded.width * scale));
      const targetH = Math.max(1, Math.round(decoded.height * scale));
      canvas.width = targetW;
      canvas.height = targetH;

      // Paint white background first so transparent PNGs convert cleanly to JPEG
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
      decoded.draw(ctx, targetW, targetH);

      for (const quality of qualitySteps) {
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (dataUrl.length <= maxDataUrlLength) {
          const base64Part = dataUrl.split(',')[1] || '';
          const byteSize = Math.floor((base64Part.length * 3) / 4);
          return {
            dataUrl,
            byteSize,
            width: targetW,
            height: targetH,
          };
        }
      }
    }

    throw new Error('Unable to compress photo below size limit. Try cropping or retaking.');
  } finally {
    decoded.cleanup();
  }
}

export function formatPhotoByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  return `${kb.toFixed(0)} KB`;
}
