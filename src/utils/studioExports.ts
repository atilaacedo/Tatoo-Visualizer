import {
  getTattooRealDimensionsCm,
  type StudioProjectFile,
  type TattooLayer,
} from '../store/useTattooStore';
import { generateThermalStencilCanvas } from './imageProcessor';

const PT_PER_CM = 72 / 2.54;
const A4_WIDTH_PT = 595.28;
const A4_HEIGHT_PT = 841.89;
const MARGIN_CM = 1.2;
const HEADER_CM = 2.0;

function sanitizeAscii(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[()\\]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .trim();
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] ?? '';
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

function encodeStr(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

interface PdfPageTile {
  jpegBytes: Uint8Array;
  imgW: number;
  imgH: number;
  drawWcm: number;
  drawHcm: number;
  tileLabel: string;
}

/**
 * Pure client-side ISO PDF 1.4 writer embedding thermal stencil tiles at exact
 * 1:1 physical centimeters with a printed 5 cm verification ruler on every A4 page.
 */
function buildRealScalePdf(
  tiles: PdfPageTile[],
  headerTitle: string,
  specsLine: string
): Uint8Array {
  const objects: Uint8Array[] = [];
  const addObj = (body: Uint8Array | string): number => {
    const id = objects.length + 1;
    objects.push(typeof body === 'string' ? encodeStr(body) : body);
    return id;
  };

  // Reserve IDs 1 (Catalog), 2 (Pages), 3 (Helvetica Font)
  addObj(''); // 1
  addObj(''); // 2
  const fontId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');

  const pageIds: number[] = [];

  for (const tile of tiles) {
    const imgHeader = encodeStr(
      `<< /Type /XObject /Subtype /Image /Width ${tile.imgW} /Height ${tile.imgH} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${tile.jpegBytes.length} >>\nstream\n`
    );
    const imgFooter = encodeStr('\nendstream');
    const imgObjId = addObj(concatBytes([imgHeader, tile.jpegBytes, imgFooter]));

    const drawWpt = tile.drawWcm * PT_PER_CM;
    const drawHpt = tile.drawHcm * PT_PER_CM;
    const marginPt = MARGIN_CM * PT_PER_CM;
    const availHpt = A4_HEIGHT_PT - marginPt * 2 - HEADER_CM * PT_PER_CM;
    const imgX = (A4_WIDTH_PT - drawWpt) / 2;
    const imgY = marginPt + Math.max(0, (availHpt - drawHpt) / 2);

    // 5 cm physical calibration bar at top-right
    const barWpt = 5 * PT_PER_CM;
    const barX = A4_WIDTH_PT - marginPt - barWpt;
    const barY = A4_HEIGHT_PT - marginPt - 28;

    const safeTitle = sanitizeAscii(headerTitle);
    const safeSpecs = sanitizeAscii(`${specsLine}   ${tile.tileLabel}`);

    const streamLines = [
      '0.12 0.12 0.12 rg 0.12 0.12 0.12 RG',
      // Header text
      `BT /F1 11 Tf ${marginPt.toFixed(2)} ${(A4_HEIGHT_PT - marginPt - 14).toFixed(2)} Td (${safeTitle}) Tj ET`,
      `BT /F1 8.5 Tf ${marginPt.toFixed(2)} ${(A4_HEIGHT_PT - marginPt - 28).toFixed(2)} Td (${safeSpecs}) Tj ET`,
      // 5 cm calibration ruler
      '0.8 w',
      `${barX.toFixed(2)} ${barY.toFixed(2)} m ${(barX + barWpt).toFixed(2)} ${barY.toFixed(2)} l S`,
      ...[0, 1, 2, 3, 4, 5].map((cm) => {
        const tx = barX + cm * PT_PER_CM;
        const tickH = cm === 0 || cm === 5 ? 7 : 4;
        return `${tx.toFixed(2)} ${barY.toFixed(2)} m ${tx.toFixed(2)} ${(barY + tickH).toFixed(2)} l S`;
      }),
      `BT /F1 7.5 Tf ${barX.toFixed(2)} ${(barY + 10).toFixed(2)} Td (Escala 1:1 - Regua de 5 cm) Tj ET`,
      // Subtle crop corners around stencil
      '0.4 w 0.65 0.65 0.65 RG',
      `${imgX.toFixed(2)} ${imgY.toFixed(2)} ${drawWpt.toFixed(2)} ${drawHpt.toFixed(2)} re S`,
      // Draw stencil image at exact physical points
      'q',
      `${drawWpt.toFixed(2)} 0 0 ${drawHpt.toFixed(2)} ${imgX.toFixed(2)} ${imgY.toFixed(2)} cm`,
      '/Im0 Do',
      'Q',
    ].join('\n');

    const streamBytes = encodeStr(streamLines);
    const contentId = addObj(
      concatBytes([
        encodeStr(`<< /Length ${streamBytes.length} >>\nstream\n`),
        streamBytes,
        encodeStr('\nendstream'),
      ])
    );

    const pageId = addObj(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_WIDTH_PT.toFixed(2)} ${A4_HEIGHT_PT.toFixed(2)}] ` +
        `/Resources << /Font << /F1 ${fontId} 0 R >> /XObject << /Im0 ${imgObjId} 0 R >> >> ` +
        `/Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  objects[0] = encodeStr('<< /Type /Catalog /Pages 2 0 R >>');
  objects[1] = encodeStr(
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`
  );

  const chunks: Uint8Array[] = [encodeStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n')];
  const offsets: number[] = [0];
  let bytePos = chunks[0].length;

  for (let i = 0; i < objects.length; i++) {
    offsets.push(bytePos);
    const objHead = encodeStr(`${i + 1} 0 obj\n`);
    const objTail = encodeStr('\nendobj\n');
    chunks.push(objHead, objects[i], objTail);
    bytePos += objHead.length + objects[i].length + objTail.length;
  }

  const xrefPos = bytePos;
  const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`];
  for (let i = 1; i <= objects.length; i++) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  const trailer =
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;

  chunks.push(encodeStr(xrefLines.join('') + trailer));
  return concatBytes(chunks);
}

export async function exportThermalStencilPdf(
  tattoo: TattooLayer,
  clientHeightCm: number,
  clientName: string,
  purpleCarbon = true
): Promise<{ pages: number; widthCm: number; heightCm: number }> {
  const stencilCanvas = await generateThermalStencilCanvas(tattoo.rawUrl, {
    threshold: tattoo.threshold,
    flipX: tattoo.flipX,
    flipY: tattoo.flipY,
    curveWarp: tattoo.curveWarp,
    purpleCarbon,
  });

  const { widthCm, heightCm } = getTattooRealDimensionsCm(tattoo, clientHeightCm);
  const maxPageWcm = 21.0 - MARGIN_CM * 2; // 18.6 cm
  const maxPageHcm = 29.7 - MARGIN_CM * 2 - HEADER_CM; // 25.3 cm

  const cols = Math.max(1, Math.ceil(widthCm / maxPageWcm));
  const rows = Math.max(1, Math.ceil(heightCm / maxPageHcm));
  const tiles: PdfPageTile[] = [];

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const cmX0 = col * maxPageWcm;
      const cmY0 = row * maxPageHcm;
      const sliceWcm = Math.min(maxPageWcm, widthCm - cmX0);
      const sliceHcm = Math.min(maxPageHcm, heightCm - cmY0);

      const sx = Math.round((cmX0 / widthCm) * stencilCanvas.width);
      const sy = Math.round((cmY0 / heightCm) * stencilCanvas.height);
      const sw = Math.max(1, Math.round((sliceWcm / widthCm) * stencilCanvas.width));
      const sh = Math.max(1, Math.round((sliceHcm / heightCm) * stencilCanvas.height));

      const tileCanvas = document.createElement('canvas');
      tileCanvas.width = sw;
      tileCanvas.height = sh;
      const tCtx = tileCanvas.getContext('2d');
      if (tCtx) {
        tCtx.fillStyle = '#ffffff';
        tCtx.fillRect(0, 0, sw, sh);
        tCtx.drawImage(stencilCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
      }

      const jpegUrl = tileCanvas.toDataURL('image/jpeg', 0.94);
      const tileLabel =
        cols * rows > 1 ? `| Folha ${row * cols + col + 1}/${cols * rows} (L${row + 1}C${col + 1})` : '';

      tiles.push({
        jpegBytes: dataUrlToBytes(jpegUrl),
        imgW: sw,
        imgH: sh,
        drawWcm: sliceWcm,
        drawHcm: sliceHcm,
        tileLabel,
      });
    }
  }

  const title = `InkSpace 3D Stencil 1:1 - ${tattoo.name}${clientName ? ` (${clientName})` : ''}`;
  const specs = `Medida real: ${widthCm} x ${heightCm} cm | Cliente: ${clientHeightCm} cm`;
  const pdfBytes = buildRealScalePdf(tiles, title, specs);

  const safeSlug = sanitizeAscii(tattoo.name).toLowerCase().replace(/\s+/g, '-') || 'stencil';
  const pdfBuffer = new Uint8Array(pdfBytes).buffer;
  triggerDownload(new Blob([pdfBuffer], { type: 'application/pdf' }), `stencil-1x1-${safeSlug}.pdf`);

  return { pages: tiles.length, widthCm, heightCm };
}

export async function exportThermalStencilPng(
  tattoo: TattooLayer,
  purpleCarbon = true
): Promise<void> {
  const canvas = await generateThermalStencilCanvas(tattoo.rawUrl, {
    threshold: tattoo.threshold,
    flipX: tattoo.flipX,
    flipY: tattoo.flipY,
    curveWarp: tattoo.curveWarp,
    purpleCarbon,
  });
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return;
  const safeSlug = sanitizeAscii(tattoo.name).toLowerCase().replace(/\s+/g, '-') || 'stencil';
  triggerDownload(blob, `stencil-${safeSlug}.png`);
}

export interface AngleCapture {
  label: string;
  dataUrl: string;
}

function loadImg(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Falha ao carregar captura.'));
    img.src = url;
  });
}

/**
 * Generates a 1600x1100 studio Approval Sheet PNG with 4 3D angles, client info,
 * real cm dimensions per tattoo, and session notes ready to send via WhatsApp.
 */
export async function exportApprovalSheetPng(
  captures: AngleCapture[],
  meta: {
    clientName: string;
    heightCm: number;
    sessionNotes: string;
    tattoos: TattooLayer[];
  }
): Promise<void> {
  const W = 1600;
  const H = 1080;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Dark studio background
  ctx.fillStyle = '#09090b';
  ctx.fillRect(0, 0, W, H);

  // Header bar
  ctx.fillStyle = '#18181b';
  ctx.fillRect(0, 0, W, 92);
  ctx.fillStyle = '#27272a';
  ctx.fillRect(0, 91, W, 1);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 28px system-ui, -apple-system, sans-serif';
  ctx.fillText('INKSPACE 3D  ·  PRANCHA DE APROVAÇÃO', 36, 46);

  const dateStr = new Date().toLocaleDateString('pt-BR');
  ctx.fillStyle = '#a1a1aa';
  ctx.font = '15px system-ui, -apple-system, sans-serif';
  const subText = [
    meta.clientName ? `Cliente: ${meta.clientName}` : 'Cliente: Não informado',
    `Altura calibrada: ${meta.heightCm} cm`,
    `Data: ${dateStr}`,
  ].join('   •   ');
  ctx.fillText(subText, 36, 74);

  // 2x2 Grid of 3D views on left (1120px wide)
  const gridX = 32;
  const gridY = 120;
  const gap = 20;
  const cellW = 540;
  const cellH = 452;

  for (let i = 0; i < Math.min(4, captures.length); i++) {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = gridX + col * (cellW + gap);
    const y = gridY + row * (cellH + gap);

    ctx.fillStyle = '#101114';
    ctx.strokeStyle = '#27272a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, y, cellW, cellH, 14);
    ctx.fill();
    ctx.stroke();

    try {
      const img = await loadImg(captures[i].dataUrl);
      const scale = Math.min(cellW / img.width, cellH / img.height);
      const drawW = img.width * scale;
      const drawH = img.height * scale;
      const dx = x + (cellW - drawW) / 2;
      const dy = y + (cellH - drawH) / 2;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x + 2, y + 2, cellW - 4, cellH - 4, 12);
      ctx.clip();
      ctx.drawImage(img, dx, dy, drawW, drawH);
      ctx.restore();
    } catch {
      // Skip if capture failed
    }

    // Angle pill
    ctx.fillStyle = 'rgba(9, 9, 11, 0.82)';
    ctx.beginPath();
    ctx.roundRect(x + 14, y + 14, 116, 30, 8);
    ctx.fill();
    ctx.fillStyle = '#e4e4e7';
    ctx.font = '600 13px system-ui, -apple-system, sans-serif';
    ctx.fillText(captures[i].label.toUpperCase(), x + 26, y + 34);
  }

  // Right summary panel
  const panelX = 1156;
  const panelY = 120;
  const panelW = 412;
  const panelH = 924;

  ctx.fillStyle = '#121216';
  ctx.strokeStyle = '#27272a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(panelX, panelY, panelW, panelH, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f4f4f5';
  ctx.font = 'bold 17px system-ui, -apple-system, sans-serif';
  ctx.fillText('ESPECIFICAÇÃO DAS TATUAGENS', panelX + 24, panelY + 42);

  const visibleTattoos = meta.tattoos.filter((t) => t.placed && t.visible);
  let cursorY = panelY + 76;

  if (visibleTattoos.length === 0) {
    ctx.fillStyle = '#71717a';
    ctx.font = '14px system-ui, -apple-system, sans-serif';
    ctx.fillText('Nenhuma tatuagem aplicada.', panelX + 24, cursorY);
  } else {
    for (const [idx, tat] of visibleTattoos.slice(0, 7).entries()) {
      const dims = getTattooRealDimensionsCm(tat, meta.heightCm);
      ctx.fillStyle = '#18181b';
      ctx.beginPath();
      ctx.roundRect(panelX + 20, cursorY, panelW - 40, 86, 10);
      ctx.fill();

      ctx.fillStyle = tat.isExisting ? '#c4b5fd' : '#38bdf8';
      ctx.font = 'bold 13px system-ui, -apple-system, sans-serif';
      ctx.fillText(
        `#${idx + 1}  ${tat.isExisting ? 'EXISTENTE' : 'NOVA SESSÃO'}`,
        panelX + 34,
        cursorY + 24
      );

      ctx.fillStyle = '#ffffff';
      ctx.font = '600 15px system-ui, -apple-system, sans-serif';
      ctx.fillText(tat.name.slice(0, 30), panelX + 34, cursorY + 48);

      ctx.fillStyle = '#a1a1aa';
      ctx.font = '13px system-ui, -apple-system, sans-serif';
      const modeTxt = tat.projectionMode === 'cylindrical' ? 'Cilíndrica 360°' : 'Planar';
      const inkTxt = tat.inkMode === 'color' ? 'Colorida' : 'Blackwork';
      ctx.fillText(
        `${dims.widthCm} × ${dims.heightCm} cm  ·  ${modeTxt}  ·  ${inkTxt}`,
        panelX + 34,
        cursorY + 70
      );

      cursorY += 98;
    }
  }

  // Session notes box at bottom of summary
  const notesY = panelY + panelH - 170;
  ctx.fillStyle = '#27272a';
  ctx.fillRect(panelX + 20, notesY - 18, panelW - 40, 1);

  ctx.fillStyle = '#a1a1aa';
  ctx.font = 'bold 12px system-ui, -apple-system, sans-serif';
  ctx.fillText('OBSERVAÇÕES DA SESSÃO', panelX + 24, notesY + 6);

  ctx.fillStyle = '#d4d4d8';
  ctx.font = '13px system-ui, -apple-system, sans-serif';
  const noteLines = (meta.sessionNotes || 'Aprovação visual de posicionamento e escala em 3D.')
    .split('\n')
    .slice(0, 5);
  noteLines.forEach((line, i) => {
    ctx.fillText(line.slice(0, 48), panelX + 24, notesY + 32 + i * 20);
  });

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return;
  const slug = sanitizeAscii(meta.clientName || 'cliente').toLowerCase().replace(/\s+/g, '-');
  triggerDownload(blob, `prancha-aprovacao-${slug}.png`);
}

export function downloadProjectJson(project: StudioProjectFile): void {
  const json = JSON.stringify(project, null, 2);
  const slug = sanitizeAscii(project.clientName || 'sessao').toLowerCase().replace(/\s+/g, '-');
  triggerDownload(new Blob([json], { type: 'application/json' }), `projeto-${slug}.inkspace.json`);
}

export async function parseProjectJsonFile(file: File): Promise<StudioProjectFile> {
  const text = await file.text();
  const parsed = JSON.parse(text) as StudioProjectFile;
  if (!parsed || !Array.isArray(parsed.tattoos)) {
    throw new Error('Arquivo de projeto inválido.');
  }
  return parsed;
}

// IndexedDB persistence for multi-session auto-save (supports large image DataURLs)
const DB_NAME = 'inkspace-studio-db';
const STORE_NAME = 'sessions';
const LAST_SESSION_KEY = 'last-session';

function openStudioDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponível'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveSessionToIndexedDb(project: StudioProjectFile): Promise<void> {
  try {
    const db = await openStudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(project, LAST_SESSION_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore storage quota / private-browsing failures silently
  }
}

export async function loadSessionFromIndexedDb(): Promise<StudioProjectFile | null> {
  try {
    const db = await openStudioDb();
    const result = await new Promise<StudioProjectFile | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(LAST_SESSION_KEY);
      req.onsuccess = () => resolve((req.result as StudioProjectFile | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result;
  } catch {
    return null;
  }
}
