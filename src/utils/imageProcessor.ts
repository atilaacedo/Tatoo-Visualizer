export interface StencilOptions {
  removeLightBg: boolean;
  threshold: number;
  contrast?: number;
  curveWarp?: number;
  flipX?: boolean;
  flipY?: boolean;
  healed?: number; // 0 = fresh, 1 = healed 3-5 yrs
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

function applyArcWarp(sourceCanvas: HTMLCanvasElement, warp: number): HTMLCanvasElement {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const maxShift = Math.round(Math.abs(warp) * h * 0.45);
  if (maxShift < 1) return sourceCanvas;

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h + maxShift;
  const ctx = out.getContext('2d');
  if (!ctx) return sourceCanvas;

  // Draw vertical 2px slices shifted along a smooth parabolic curve
  const sliceW = 2;
  for (let x = 0; x < w; x += sliceW) {
    const nx = (x / Math.max(1, w - 1)) * 2 - 1; // -1 .. +1
    const arch = 1 - nx * nx; // 0 at edges, 1 at center
    const dy = warp > 0 ? (1 - arch) * maxShift : arch * maxShift;
    ctx.drawImage(sourceCanvas, x, 0, sliceW, h, x, dy, sliceW, h);
  }
  return out;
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

  const baseCanvas = document.createElement('canvas');
  baseCanvas.width = width;
  baseCanvas.height = height;

  const ctx = baseCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Contexto 2D indisponível no navegador.');
  }

  ctx.clearRect(0, 0, width, height);
  ctx.save();
  const flipX = Boolean(options.flipX);
  const flipY = Boolean(options.flipY);
  ctx.translate(flipX ? width : 0, flipY ? height : 0);
  ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);

  // Subtle dermal diffusion even for fresh tattoos; stronger blur for healed (1-5 yrs)
  const healed = Math.max(0, Math.min(1, options.healed ?? 0));
  const baseBlur = 0.35 + healed * 1.85;
  const blurPx = (baseBlur * (Math.max(width, height) / 512)).toFixed(2);
  ctx.filter = `blur(${blurPx}px)`;
  ctx.drawImage(img, 0, 0, width, height);
  ctx.restore();

  const contrast = options.contrast ?? 1;
  const needsPixelPass =
    options.removeLightBg || Math.abs(contrast - 1) > 0.01 || healed > 0.02 || true;

  if (needsPixelPass) {
    const imageData = ctx.getImageData(0, 0, width, height);
    const data = imageData.data;
    const threshold = Math.max(0, Math.min(255, options.threshold));
    const featherStart = Math.max(0, threshold - FEATHER_BAND);
    const effectiveContrast = contrast * (1 - healed * 0.22);

    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a === 0) continue;

      let r = data[i];
      let g = data[i + 1];
      let b = data[i + 2];

      if (Math.abs(effectiveContrast - 1) > 0.01) {
        r = Math.max(0, Math.min(255, (r - 128) * effectiveContrast + 128));
        g = Math.max(0, Math.min(255, (g - 128) * effectiveContrast + 128));
        b = Math.max(0, Math.min(255, (b - 128) * effectiveContrast + 128));
      }

      const luminance = 0.299 * r + 0.587 * g + 0.114 * b;

      if (options.removeLightBg) {
        if (luminance >= threshold) {
          data[i] = 255;
          data[i + 1] = 255;
          data[i + 2] = 255;
          data[i + 3] = 0;
          continue;
        }
        if (luminance > featherStart && threshold > featherStart) {
          const factor = (threshold - luminance) / (threshold - featherStart);
          data[i + 3] = Math.round(a * factor);
        }
      }

      // Realistic dermal ink floor so skin shading & specular highlights stay visible through ink
      const dermalFloor = 22 + healed * 28;
      r = Math.min(255, Math.max(dermalFloor * 0.88, r + healed * 24));
      g = Math.min(255, Math.max(dermalFloor * 0.96, g + healed * 28));
      b = Math.min(255, Math.max(dermalFloor * 1.12, b + healed * 33));

      data[i] = Math.round(r);
      data[i + 1] = Math.round(g);
      data[i + 2] = Math.round(b);
    }

    ctx.putImageData(imageData, 0, 0);
  }

  const warp = options.curveWarp ?? 0;
  const finalCanvas = Math.abs(warp) > 0.01 ? applyArcWarp(baseCanvas, warp) : baseCanvas;

  return {
    processedUrl: finalCanvas.toDataURL('image/png'),
    width: finalCanvas.width,
    height: finalCanvas.height,
    aspectRatio: finalCanvas.width / finalCanvas.height,
  };
}

/**
 * Generates a high-contrast thermal / hectograph stencil (crisp contours + solid blacks)
 * ready for thermal copier printing on A4 transfer paper.
 */
export async function generateThermalStencilCanvas(
  sourceUrl: string,
  options: {
    threshold: number;
    flipX?: boolean;
    flipY?: boolean;
    curveWarp?: number;
    purpleCarbon?: boolean;
  }
): Promise<HTMLCanvasElement> {
  const img = await loadImage(sourceUrl);
  const naturalW = img.naturalWidth || img.width || 600;
  const naturalH = img.naturalHeight || img.height || 600;
  const scale = Math.min(1.5, 1200 / Math.max(naturalW, naturalH));
  const width = Math.max(1, Math.round(naturalW * scale));
  const height = Math.max(1, Math.round(naturalH * scale));

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = width;
  srcCanvas.height = height;
  const ctx = srcCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Contexto 2D indisponível.');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.save();
  ctx.translate(options.flipX ? width : 0, options.flipY ? height : 0);
  ctx.scale(options.flipX ? -1 : 1, options.flipY ? -1 : 1);
  ctx.drawImage(img, 0, 0, width, height);
  ctx.restore();

  const imgData = ctx.getImageData(0, 0, width, height);
  const d = imgData.data;
  const lum = new Uint8Array(width * height);

  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    const a = d[o + 3] / 255;
    const r = d[o] * a + 255 * (1 - a);
    const g = d[o + 1] * a + 255 * (1 - a);
    const b = d[o + 2] * a + 255 * (1 - a);
    lum[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  }

  const out = ctx.createImageData(width, height);
  const od = out.data;
  const inkR = options.purpleCarbon ? 46 : 0;
  const inkG = options.purpleCarbon ? 26 : 0;
  const inkB = options.purpleCarbon ? 128 : 0;
  const darkCutoff = Math.min(180, Math.max(60, options.threshold - 45));

  // Combine Sobel edge detection + dark-ink thresholding for clean thermal lines
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const o = idx * 4;
      const centerLum = lum[idx];

      let edgeMag = 0;
      if (x > 0 && x < width - 1 && y > 0 && y < height - 1) {
        const tl = lum[(y - 1) * width + (x - 1)];
        const tc = lum[(y - 1) * width + x];
        const tr = lum[(y - 1) * width + (x + 1)];
        const ml = lum[y * width + (x - 1)];
        const mr = lum[y * width + (x + 1)];
        const bl = lum[(y + 1) * width + (x - 1)];
        const bc = lum[(y + 1) * width + x];
        const br = lum[(y + 1) * width + (x + 1)];

        const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
        const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
        edgeMag = Math.hypot(gx, gy);
      }

      const isInk = centerLum < darkCutoff || edgeMag > 110;
      if (isInk) {
        od[o] = inkR;
        od[o + 1] = inkG;
        od[o + 2] = inkB;
        od[o + 3] = 255;
      } else {
        od[o] = 255;
        od[o + 1] = 255;
        od[o + 2] = 255;
        od[o + 3] = 255;
      }
    }
  }

  ctx.putImageData(out, 0, 0);
  const warp = options.curveWarp ?? 0;
  return Math.abs(warp) > 0.01 ? applyArcWarp(srcCanvas, warp) : srcCanvas;
}
