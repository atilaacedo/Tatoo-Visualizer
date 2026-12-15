export interface NormalizedROI {
  x: number; // 0..1
  y: number; // 0..1
  w: number; // 0.05..1
  h: number; // 0.05..1
}

export interface SkinExtractOptions {
  sensitivity: number; // 8 .. 65
  cropFocus: number; // 0 .. 0.45
  preserveColors: boolean;
  contrastBoost: number; // 1.0 .. 2.2
  tiltDeg?: number; // -45 .. +45 (straighten angled camera photos)
  unwrapCurve?: number; // 0 .. 1 (cylindrical foreshortening correction for arm/leg photos)
  despeckle?: boolean; // remove isolated hair/pore dots
  roi?: NormalizedROI | null;
}

export interface SkinExtractResult {
  extractedUrl: string;
  width: number;
  height: number;
  aspectRatio: number;
  inkCoveragePercent: number;
}

const MAX_WORK_DIM = 680;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Não foi possível abrir a foto.'));
    img.src = src;
  });
}

function boxBlurChannel(
  src: Float32Array,
  dst: Float32Array,
  tmp: Float32Array,
  w: number,
  h: number,
  radius: number
): void {
  const diam = radius * 2 + 1;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = src[row] * (radius + 1);
    for (let x = 1; x <= radius; x++) {
      sum += src[row + Math.min(w - 1, x)];
    }
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum / diam;
      const outIdx = Math.max(0, x - radius);
      const inIdx = Math.min(w - 1, x + radius + 1);
      sum += src[row + inIdx] - src[row + outIdx];
    }
  }

  for (let x = 0; x < w; x++) {
    let sum = tmp[x] * (radius + 1);
    for (let y = 1; y <= radius; y++) {
      sum += tmp[Math.min(h - 1, y) * w + x];
    }
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = sum / diam;
      const outY = Math.max(0, y - radius);
      const inY = Math.min(h - 1, y + radius + 1);
      sum += tmp[inY * w + x] - tmp[outY * w + x];
    }
  }
}

/**
 * Un-warps cylindrical foreshortening on arm/leg photos by remapping horizontal
 * coordinates with a blended sine curve so curved-limb edges flatten naturally.
 */
function unwrapLimbCurvature(sourceCanvas: HTMLCanvasElement, amount: number): HTMLCanvasElement {
  const k = Math.max(0, Math.min(1, amount));
  if (k < 0.02) return sourceCanvas;

  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const srcCtx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!srcCtx) return sourceCanvas;

  const srcData = srcCtx.getImageData(0, 0, w, h).data;
  const outW = Math.round(w * (1 + k * 0.28));
  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) return sourceCanvas;

  const outImg = outCtx.createImageData(outW, h);
  const dst = outImg.data;
  const maxAngle = (Math.PI * 0.44) * k;

  for (let ox = 0; ox < outW; ox++) {
    const u = (ox / Math.max(1, outW - 1)) * 2 - 1; // -1 .. +1
    const srcU = maxAngle > 1e-4 ? Math.sin(u * maxAngle) / Math.sin(maxAngle) : u;
    const sx = Math.max(0, Math.min(w - 1, Math.round(((srcU + 1) * 0.5) * (w - 1))));

    for (let y = 0; y < h; y++) {
      const si = (y * w + sx) * 4;
      const di = (y * outW + ox) * 4;
      dst[di] = srcData[si];
      dst[di + 1] = srcData[si + 1];
      dst[di + 2] = srcData[si + 2];
      dst[di + 3] = srcData[si + 3];
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}

/**
 * Extracts a real tattoo from a skin photograph using:
 * 1. Optional ROI crop + camera tilt straightening + cylindrical limb unwrap.
 * 2. Separable 2-pass local skin illumination & skin-color subtraction.
 * 3. Optional 3x3 morphological despeckling to remove isolated hair/pore dots.
 * 4. Tight bounding-box auto-crop around the extracted ink.
 */
export async function extractTattooFromSkinPhoto(
  photoUrl: string,
  options: SkinExtractOptions
): Promise<SkinExtractResult> {
  const img = await loadImage(photoUrl);
  const natW = img.naturalWidth || img.width || 512;
  const natH = img.naturalHeight || img.height || 512;

  const roi = options.roi;
  const sx = roi ? Math.round(roi.x * natW) : 0;
  const sy = roi ? Math.round(roi.y * natH) : 0;
  const sw = roi ? Math.max(16, Math.round(roi.w * natW)) : natW;
  const sh = roi ? Math.max(16, Math.round(roi.h * natH)) : natH;

  const scale = Math.min(1, MAX_WORK_DIM / Math.max(sw, sh));
  const w = Math.max(16, Math.round(sw * scale));
  const h = Math.max(16, Math.round(sh * scale));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = w;
  workCanvas.height = h;
  const ctx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D indisponível.');

  const tiltRad = ((options.tiltDeg ?? 0) * Math.PI) / 180;
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate(tiltRad);
  ctx.drawImage(img, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
  ctx.restore();

  const imageData = ctx.getImageData(0, 0, w, h);
  const data = imageData.data;
  const count = w * h;

  const rArr = new Float32Array(count);
  const gArr = new Float32Array(count);
  const bArr = new Float32Array(count);
  const lumArr = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const o = i * 4;
    const r = data[o];
    const g = data[o + 1];
    const b = data[o + 2];
    rArr[i] = r;
    gArr[i] = g;
    bArr[i] = b;
    lumArr[i] = 0.299 * r + 0.587 * g + 0.114 * b;
  }

  const blurRadius = Math.max(12, Math.round(Math.min(w, h) * 0.065));
  const tmp = new Float32Array(count);
  const bgLum = new Float32Array(count);
  const bgLum2 = new Float32Array(count);
  boxBlurChannel(lumArr, bgLum, tmp, w, h, blurRadius);
  boxBlurChannel(bgLum, bgLum2, tmp, w, h, blurRadius);

  const bgR = new Float32Array(count);
  const bgG = new Float32Array(count);
  const bgB = new Float32Array(count);
  if (options.preserveColors) {
    boxBlurChannel(rArr, bgR, tmp, w, h, blurRadius);
    boxBlurChannel(gArr, bgG, tmp, w, h, blurRadius);
    boxBlurChannel(bArr, bgB, tmp, w, h, blurRadius);
  }

  const outData = ctx.createImageData(w, h);
  const od = outData.data;

  const sens = Math.max(6, Math.min(70, options.sensitivity));
  const feather = 22;
  const focusMargin = Math.max(0, Math.min(0.46, options.cropFocus));
  const cx = w * 0.5;
  const cy = h * 0.5;
  const rx = Math.max(1, w * (0.5 - focusMargin * 0.65));
  const ry = Math.max(1, h * (0.5 - focusMargin * 0.65));

  for (let y = 0; y < h; y++) {
    const dyNorm = (y - cy) / ry;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const o = i * 4;

      if (data[o + 3] < 20) {
        od[o + 3] = 0;
        continue;
      }

      let maskWeight = 1;
      if (focusMargin > 0.01) {
        const dxNorm = (x - cx) / rx;
        const dist = Math.hypot(dxNorm, dyNorm);
        if (dist >= 1.05) {
          od[o] = 255;
          od[o + 1] = 255;
          od[o + 2] = 255;
          od[o + 3] = 0;
          continue;
        }
        if (dist > 0.82) {
          maskWeight = Math.max(0, (1.05 - dist) / 0.23);
        }
      }

      const darkDelta = bgLum2[i] - lumArr[i];

      let colorDelta = 0;
      if (options.preserveColors) {
        const dr = rArr[i] - bgR[i];
        const dg = gArr[i] - bgG[i];
        const db = bArr[i] - bgB[i];
        const chromaDiff = Math.sqrt(dr * dr + dg * dg + db * db) * 0.62;
        const nonSkinHue =
          bArr[i] > rArr[i] * 0.84 || gArr[i] > rArr[i] * 0.91 || rArr[i] - gArr[i] > 55;
        colorDelta = nonSkinHue ? chromaDiff : chromaDiff * 0.45;
      }

      const inkSignal = Math.max(darkDelta, colorDelta);

      if (inkSignal <= sens) {
        od[o] = 255;
        od[o + 1] = 255;
        od[o + 2] = 255;
        od[o + 3] = 0;
        continue;
      }

      const rawAlpha = Math.min(1, ((inkSignal - sens) / feather) * options.contrastBoost);
      const alpha = Math.round(rawAlpha * maskWeight * 255);

      if (alpha < 14) {
        od[o] = 255;
        od[o + 1] = 255;
        od[o + 2] = 255;
        od[o + 3] = 0;
        continue;
      }

      if (options.preserveColors && colorDelta > darkDelta * 0.85) {
        const lumGain = Math.min(1.65, 195 / Math.max(70, bgLum2[i]));
        od[o] = Math.min(255, Math.round(rArr[i] * lumGain));
        od[o + 1] = Math.min(255, Math.round(gArr[i] * lumGain));
        od[o + 2] = Math.min(255, Math.round(bArr[i] * lumGain));
      } else {
        const tone = Math.max(22, Math.min(88, Math.round(96 - rawAlpha * 70)));
        od[o] = tone;
        od[o + 1] = tone + 2;
        od[o + 2] = Math.min(255, tone + 6);
      }
      od[o + 3] = alpha;
    }
  }

  // Optional morphological despeckle: clear isolated arm-hair / pore pixels (< 3 ink neighbors)
  if (options.despeckle) {
    const alphaCopy = new Uint8Array(count);
    for (let i = 0; i < count; i++) alphaCopy[i] = od[i * 4 + 3];

    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        if (alphaCopy[idx] === 0) continue;
        let neighbors = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            if (alphaCopy[(y + dy) * w + (x + dx)] > 24) neighbors++;
          }
        }
        if (neighbors < 3) {
          od[idx * 4 + 3] = 0;
        }
      }
    }
  }

  // Compute tight bounding box after despeckling
  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  let inkPixels = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = od[(y * w + x) * 4 + 3];
      if (a > 18) {
        inkPixels++;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  ctx.putImageData(outData, 0, 0);

  let outCanvas = workCanvas;
  if (inkPixels > 25 && maxX > minX && maxY > minY) {
    const padX = Math.round((maxX - minX) * 0.08) + 8;
    const padY = Math.round((maxY - minY) * 0.08) + 8;
    const cx0 = Math.max(0, minX - padX);
    const cy0 = Math.max(0, minY - padY);
    const cw = Math.min(w - cx0, maxX - minX + padX * 2);
    const ch = Math.min(h - cy0, maxY - minY + padY * 2);

    const cropped = document.createElement('canvas');
    cropped.width = Math.max(16, cw);
    cropped.height = Math.max(16, ch);
    const cCtx = cropped.getContext('2d');
    if (cCtx) {
      cCtx.drawImage(workCanvas, cx0, cy0, cw, ch, 0, 0, cw, ch);
      outCanvas = cropped;
    }
  }

  if ((options.unwrapCurve ?? 0) > 0.02) {
    outCanvas = unwrapLimbCurvature(outCanvas, options.unwrapCurve ?? 0);
  }

  return {
    extractedUrl: outCanvas.toDataURL('image/png'),
    width: outCanvas.width,
    height: outCanvas.height,
    aspectRatio: outCanvas.width / outCanvas.height,
    inkCoveragePercent: Number(((inkPixels / count) * 100).toFixed(1)),
  };
}
