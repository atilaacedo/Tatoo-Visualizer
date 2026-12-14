export interface StencilOptions {
  removeLightBg: boolean;
  threshold: number;
}

export interface ProcessedImageResult {
  processedUrl: string;
  width: number;
  height: number;
  aspectRatio: number;
}

const MAX_TEXTURE_DIM = 1024;
const FEATHER_BAND = 18;

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Falha ao ler arquivo de imagem.'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('Erro na leitura do arquivo.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Não foi possível carregar a imagem.'));
    img.src = src;
  });
}

export async function processTattooImage(
  sourceUrl: string,
  options: StencilOptions
): Promise<ProcessedImageResult> {
  const img = await loadImage(sourceUrl);
  const naturalW = img.naturalWidth || img.width || 512;
  const naturalH = img.naturalHeight || img.height || 512;

  const scale = Math.min(1, MAX_TEXTURE_DIM / Math.max(naturalW, naturalH));
  const width = Math.max(1, Math.round(naturalW * scale));
  const height = Math.max(1, Math.round(naturalH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Contexto 2D indisponível no navegador.');
  }

  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  if (options.removeLightBg) {
    const imageData = ctx.getImageData(0, 0, width, height);
    const data = imageData.data;
    const threshold = Math.max(0, Math.min(255, options.threshold));
    const featherStart = Math.max(0, threshold - FEATHER_BAND);

    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a === 0) continue;

      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const luminance = 0.299 * r + 0.587 * g + 0.114 * b;

      if (luminance >= threshold) {
        data[i] = 255;
        data[i + 1] = 255;
        data[i + 2] = 255;
        data[i + 3] = 0;
      } else if (luminance > featherStart && threshold > featherStart) {
        const factor = (threshold - luminance) / (threshold - featherStart);
        data[i + 3] = Math.round(a * factor);
      }
    }

    ctx.putImageData(imageData, 0, 0);
  }

  return {
    processedUrl: canvas.toDataURL('image/png'),
    width,
    height,
    aspectRatio: width / height,
  };
}
