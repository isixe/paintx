import { t } from './i18n';
import type { ImageSource, OutputFormat } from './types';

export async function loadImageFile(file: File): Promise<ImageSource> {
  if (!file.type.startsWith('image/')) {
    throw new Error(t('errChooseImage'));
  }
  const bitmap = await createImageBitmap(file);
  const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
  return {
    bitmap,
    width: bitmap.width,
    height: bitmap.height,
    name: baseName,
    fileSize: file.size,
  };
}

export function canvasToBlob(canvas: HTMLCanvasElement, format: OutputFormat, quality = 0.92): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error(t('errImageExport')));
      },
      format,
      format === 'image/png' ? undefined : quality,
    );
  });
}

export async function createThumbnailUrl(bitmap: ImageBitmap, size = 96): Promise<string> {
  const scale = Math.max(size / bitmap.width, size / bitmap.height);
  const sourceWidth = size / scale;
  const sourceHeight = size / scale;
  const sourceX = (bitmap.width - sourceWidth) / 2;
  const sourceY = (bitmap.height - sourceHeight) / 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error(t('errCanvasContext'));
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, size, size);
  const blob = await canvasToBlob(canvas, 'image/webp', 0.8);
  return URL.createObjectURL(blob);
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const exponent = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** exponent;
  return `${value.toFixed(value >= 10 || exponent === 0 ? 0 : 1)} ${units[exponent]}`;
}

export function extensionFor(format: OutputFormat): string {
  if (format === 'image/jpeg') return 'jpg';
  if (format === 'image/webp') return 'webp';
  return 'png';
}
