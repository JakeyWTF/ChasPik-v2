import { ParsedImportItem } from '../types/inventory';
import {
  callRevisionAiServer,
  mapRevisionImportErrorToText,
  RevisionImportError,
} from './importService';

const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new RevisionImportError('FILE_READ_FAILED'));
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      if (commaIdx === -1) {
        reject(new RevisionImportError('FILE_READ_FAILED'));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Compresses an image to max 1280px on the longest side with 75% JPEG quality in the browser.
 * Kept self-contained here so opening the Revision module never pulls ttkImportAi / pdfjs-dist.
 */
async function compressImageToJpegBase64(
  file: File,
  maxDimension = 1280,
  quality = 0.75
): Promise<{ base64Data: string; mimeType: 'image/jpeg' }> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      readFileAsBase64(file)
        .then((b64) => resolve({ base64Data: b64, mimeType: 'image/jpeg' }))
        .catch(reject);
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      try {
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;

        if (!width || !height) {
          readFileAsBase64(file)
            .then((b64) => resolve({ base64Data: b64, mimeType: 'image/jpeg' }))
            .catch(reject);
          return;
        }

        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          readFileAsBase64(file)
            .then((b64) => resolve({ base64Data: b64, mimeType: 'image/jpeg' }))
            .catch(reject);
          return;
        }

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        const commaIdx = dataUrl.indexOf(',');
        if (commaIdx === -1) {
          reject(new RevisionImportError('FILE_READ_FAILED'));
          return;
        }

        resolve({
          base64Data: dataUrl.slice(commaIdx + 1),
          mimeType: 'image/jpeg',
        });
      } catch {
        readFileAsBase64(file)
          .then((b64) => resolve({ base64Data: b64, mimeType: 'image/jpeg' }))
          .catch(reject);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      readFileAsBase64(file)
        .then((b64) => resolve({ base64Data: b64, mimeType: 'image/jpeg' }))
        .catch(reject);
    };

    img.src = objectUrl;
  });
}

export async function scanInventoryImageWithAI(
  file: File,
  knownZones: string[],
  signal?: AbortSignal
): Promise<ParsedImportItem[]> {
  if (file.size > MAX_IMAGE_BYTES) {
    throw new RevisionImportError('FILE_TOO_LARGE');
  }
  if (signal?.aborted) {
    throw new RevisionImportError('ABORTED');
  }

  let base64Data: string;
  let mimeType: 'image/jpeg';
  try {
    const compressed = await compressImageToJpegBase64(file, 1280, 0.75);
    base64Data = compressed.base64Data;
    mimeType = compressed.mimeType;
  } catch (err) {
    throw new RevisionImportError(
      'FILE_READ_FAILED',
      err instanceof Error ? err.message : 'Не удалось сжать изображение перед отправкой.'
    );
  }

  if (signal?.aborted) {
    throw new RevisionImportError('ABORTED');
  }

  return callRevisionAiServer({
    channel: 'vision',
    imageBase64: base64Data,
    mimeType,
    knownZones,
    timeoutMs: 30000,
    signal,
  });
}

export { mapRevisionImportErrorToText, RevisionImportError };
