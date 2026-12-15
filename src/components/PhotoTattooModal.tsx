import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Check, Crop, ImagePlus, RefreshCw, Sparkles, X } from 'lucide-react';
import { useTattooStore, type Vec3Tuple } from '../store/useTattooStore';
import { readFileAsDataUrl } from '../utils/imageProcessor';
import {
  extractTattooFromSkinPhoto,
  type NormalizedROI,
} from '../utils/skinTattooExtractor';

interface BodyZonePin {
  id: string;
  label: string;
  side: 'front' | 'back';
  pinX: number; // SVG 0..100
  pinY: number; // SVG 0..180
  position: Vec3Tuple;
  normal: Vec3Tuple;
}

const BODY_ZONE_PINS: BodyZonePin[] = [
  { id: 'chest', label: 'Peito', side: 'front', pinX: 50, pinY: 50, position: [0, 0.39, 0.1076], normal: [0, -0.05, 0.998] },
  { id: 'shoulder-r', label: 'Ombro D', side: 'front', pinX: 28, pinY: 42, position: [0.195, 0.48, 0.048], normal: [0.45, 0.22, 0.865] },
  { id: 'shoulder-l', label: 'Ombro E', side: 'front', pinX: 72, pinY: 42, position: [-0.195, 0.48, 0.048], normal: [-0.45, 0.22, 0.865] },
  { id: 'bicep-r', label: 'Braço D', side: 'front', pinX: 22, pinY: 60, position: [0.25, 0.34, 0.035], normal: [0.22, 0.02, 0.975] },
  { id: 'bicep-l', label: 'Braço E', side: 'front', pinX: 78, pinY: 60, position: [-0.25, 0.34, 0.035], normal: [-0.22, 0.02, 0.975] },
  { id: 'forearm-r', label: 'Antebraço D', side: 'front', pinX: 16, pinY: 82, position: [0.32, 0.08, 0.035], normal: [0.08, 0.08, 0.99] },
  { id: 'forearm-l', label: 'Antebraço E', side: 'front', pinX: 84, pinY: 82, position: [-0.32, 0.08, 0.035], normal: [-0.08, 0.08, 0.99] },
  { id: 'ribs', label: 'Costela', side: 'front', pinX: 37, pinY: 68, position: [0.125, 0.28, 0.042], normal: [0.85, 0, 0.52] },
  { id: 'thigh-r', label: 'Coxa D', side: 'front', pinX: 40, pinY: 116, position: [0.105, -0.20, 0.070], normal: [0.04, -0.04, 0.998] },
  { id: 'thigh-l', label: 'Coxa E', side: 'front', pinX: 60, pinY: 116, position: [-0.105, -0.20, 0.070], normal: [-0.04, -0.04, 0.998] },
  { id: 'back', label: 'Costas Alta', side: 'back', pinX: 50, pinY: 48, position: [0, 0.42, -0.105], normal: [0, -0.04, -0.999] },
  { id: 'lower-back', label: 'Lombar', side: 'back', pinX: 50, pinY: 76, position: [0, 0.18, -0.088], normal: [0, 0.04, -0.999] },
  { id: 'calf-r', label: 'Panturrilha D', side: 'back', pinX: 40, pinY: 146, position: [0.112, -0.58, -0.058], normal: [0.05, 0.02, -0.998] },
  { id: 'calf-l', label: 'Panturrilha E', side: 'back', pinX: 60, pinY: 146, position: [-0.112, -0.58, -0.058], normal: [-0.05, 0.02, -0.998] },
];

interface PhotoTattooModalProps {
  open: boolean;
  onClose: () => void;
  onAdded?: (message: string) => void;
}

export function PhotoTattooModal({ open, onClose, onAdded }: PhotoTattooModalProps) {
  const addTattoo = useTattooStore((s) => s.addTattoo);

  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [extractedUrl, setExtractedUrl] = useState<string | null>(null);
  const [aspectRatio, setAspectRatio] = useState(1);
  const [inkCoverage, setInkCoverage] = useState(0);

  const [name, setName] = useState('Tatuagem Atual');
  const [mapSide, setMapSide] = useState<'front' | 'back'>('front');
  const [zoneId, setZoneId] = useState<string>('forearm-r');

  const [sensitivity, setSensitivity] = useState(24);
  const [cropFocus, setCropFocus] = useState(0.10);
  const [contrastBoost, setContrastBoost] = useState(1.35);
  const [tiltDeg, setTiltDeg] = useState(0);
  const [unwrapCurve, setUnwrapCurve] = useState(0.15);
  const [preserveColors, setPreserveColors] = useState(false);
  const [despeckle, setDespeckle] = useState(true);
  const [roi, setRoi] = useState<NormalizedROI | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const photoBoxRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const extractJobRef = useRef(0);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    if (!open) stopCamera();
    return () => stopCamera();
  }, [open, stopCamera]);

  const startCamera = useCallback(async () => {
    setErrorMsg(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMsg('Câmera ao vivo indisponível neste navegador. Use "Enviar Foto".');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      setPhotoUrl(null);
      setExtractedUrl(null);
      setRoi(null);
      window.requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
    } catch {
      setErrorMsg('Permissão de câmera negada ou câmera não encontrada. Envie uma foto da galeria.');
    }
  }, []);

  const captureCameraFrame = useCallback(() => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
    stopCamera();
    setRoi(null);
    setPhotoUrl(dataUrl);
  }, [stopCamera]);

  const handleFileChange = useCallback(
    async (files: FileList | null) => {
      if (!files || files.length === 0) return;
      setErrorMsg(null);
      stopCamera();
      try {
        const file = files[0];
        const url = await readFileAsDataUrl(file);
        const cleanName = file.name.replace(/\.[^/.]+$/, '').slice(0, 24);
        if (cleanName) setName(cleanName);
        setRoi(null);
        setPhotoUrl(url);
      } catch {
        setErrorMsg('Não foi possível abrir a foto selecionada.');
      }
    },
    [stopCamera]
  );

  // Interactive ROI box drawing on the photo preview
  const getNormalizedPhotoPoint = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = photoBoxRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handlePhotoPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const pt = getNormalizedPhotoPoint(e);
    if (!pt) return;
    dragStartRef.current = pt;
    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
  };

  const handlePhotoPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const pt = getNormalizedPhotoPoint(e);
    if (!pt) return;
    const x0 = Math.min(dragStartRef.current.x, pt.x);
    const y0 = Math.min(dragStartRef.current.y, pt.y);
    const w = Math.abs(pt.x - dragStartRef.current.x);
    const h = Math.abs(pt.y - dragStartRef.current.y);
    if (w > 0.05 && h > 0.05) {
      setRoi({ x: x0, y: y0, w, h });
    }
  };

  const handlePhotoPointerUp = () => {
    dragStartRef.current = null;
  };

  useEffect(() => {
    if (!photoUrl) return;
    const jobId = ++extractJobRef.current;
    setIsExtracting(true);
    setErrorMsg(null);

    const timer = window.setTimeout(() => {
      void extractTattooFromSkinPhoto(photoUrl, {
        sensitivity,
        cropFocus,
        preserveColors,
        contrastBoost,
        tiltDeg,
        unwrapCurve,
        despeckle,
        roi,
      })
        .then((res) => {
          if (jobId !== extractJobRef.current) return;
          setExtractedUrl(res.extractedUrl);
          setAspectRatio(res.aspectRatio);
          setInkCoverage(res.inkCoveragePercent);
        })
        .catch(() => {
          if (jobId !== extractJobRef.current) return;
          setErrorMsg('Erro ao extrair tatuagem da foto.');
        })
        .finally(() => {
          if (jobId === extractJobRef.current) {
            setIsExtracting(false);
          }
        });
    }, 85);

    return () => window.clearTimeout(timer);
  }, [
    photoUrl,
    sensitivity,
    cropFocus,
    preserveColors,
    contrastBoost,
    tiltDeg,
    unwrapCurve,
    despeckle,
    roi,
  ]);

  const handleApplyToBody = useCallback(() => {
    if (!extractedUrl) return;
    const pin = BODY_ZONE_PINS.find((z) => z.id === zoneId);
    const autoPlace = Boolean(pin);

    addTattoo({
      name: name.trim() || 'Tatuagem Atual',
      rawUrl: extractedUrl,
      processedUrl: extractedUrl,
      aspectRatio,
      removeLightBg: false,
      threshold: 225,
      contrast: 1,
      curveWarp: 0,
      flipX: false,
      flipY: false,
      projectionMode: 'planar',
      inkMode: preserveColors ? 'color' : 'blackwork',
      healed: 0.3,
      isExisting: true,
      placed: autoPlace,
      meshId: 'body',
      position: pin?.position ?? [0, 0.39, 0.1076],
      normal: pin?.normal ?? [0, 0, 1],
      scale: 0.20,
      rotation: 0,
      opacity: 0.86,
      visible: true,
    });

    onAdded?.(
      pin
        ? `"${name.trim() || 'Tatuagem Atual'}" desenhada em ${pin.label} — arraste no corpo ou puxe o ponto verde p/ girar.`
        : `"${name.trim() || 'Tatuagem Atual'}" extraída! Clique no corpo 3D para posicionar.`
    );
    onClose();
  }, [extractedUrl, zoneId, addTattoo, name, aspectRatio, preserveColors, onAdded, onClose]);

  if (!open) return null;

  const visiblePins = BODY_ZONE_PINS.filter((p) => p.side === mapSide);
  const selectedPin = BODY_ZONE_PINS.find((p) => p.id === zoneId) ?? null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 text-zinc-100 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-violet-400" />
              <h2 className="text-sm font-semibold text-white">
                Mapear Tatuagem Real por Foto / Câmera
              </h2>
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-400">
              Recorte a tatuagem na foto, remova a pele/sombra automaticamente e escolha a região no mapa corporal para montar seu corpo atual no 3D.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              void handleFileChange(e.target.files);
              e.target.value = '';
            }}
          />

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => void startCamera()}
              className="flex items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 py-2.5 text-xs font-medium text-zinc-100 transition hover:border-violet-400/70 hover:bg-zinc-800"
            >
              <Camera className="h-4 w-4 text-violet-400" />
              <span>Abrir Câmera ao Vivo</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 py-2.5 text-xs font-medium text-zinc-100 transition hover:border-sky-400/70 hover:bg-zinc-800"
            >
              <ImagePlus className="h-4 w-4 text-sky-400" />
              <span>Enviar Foto da Pele</span>
            </button>
          </div>

          {errorMsg && (
            <p className="rounded-xl border border-amber-500/40 bg-amber-950/60 px-3 py-2 text-xs text-amber-200">
              {errorMsg}
            </p>
          )}

          {/* Live Camera */}
          {cameraActive && (
            <div className="relative overflow-hidden rounded-xl border border-zinc-800 bg-black">
              <video ref={videoRef} playsInline muted className="h-72 w-full object-cover" />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-48 w-48 rounded-2xl border-2 border-dashed border-violet-400/80 shadow-[0_0_0_999px_rgba(0,0,0,0.35)]" />
              </div>
              <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2">
                <button
                  type="button"
                  onClick={captureCameraFrame}
                  className="flex items-center gap-1.5 rounded-xl bg-violet-400 px-4 py-2 text-xs font-semibold text-zinc-950 shadow-lg transition hover:bg-violet-300"
                >
                  <Camera className="h-3.5 w-3.5" />
                  <span>Capturar Foto</span>
                </button>
                <button
                  type="button"
                  onClick={stopCamera}
                  className="rounded-xl bg-zinc-900/90 px-3 py-2 text-xs text-zinc-300 hover:text-white"
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {/* 3-Column Studio Workspace: Photo ROI | Extracted Tattoo | Interactive Body Map */}
          {photoUrl && !cameraActive && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {/* Left + Middle: Photo & Extraction */}
              <div className="space-y-3 lg:col-span-8">
                <div className="grid grid-cols-2 gap-3">
                  {/* Original Photo with Interactive Drag Crop Box */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="flex items-center gap-1 font-medium text-zinc-300">
                        <Crop className="h-3 w-3 text-violet-400" />
                        <span>Arraste p/ recortar a tattoo</span>
                      </span>
                      {roi && (
                        <button
                          type="button"
                          onClick={() => setRoi(null)}
                          className="text-[10px] text-sky-400 hover:underline"
                        >
                          Foto inteira
                        </button>
                      )}
                    </div>
                    <div
                      ref={photoBoxRef}
                      onPointerDown={handlePhotoPointerDown}
                      onPointerMove={handlePhotoPointerMove}
                      onPointerUp={handlePhotoPointerUp}
                      className="relative flex h-56 cursor-crosshair items-center justify-center overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 select-none touch-none"
                    >
                      <img
                        src={photoUrl}
                        alt="Foto original"
                        draggable={false}
                        className="h-full w-full object-fill"
                      />
                      {roi && (
                        <div
                          className="pointer-events-none absolute border-2 border-violet-400 bg-violet-500/15 shadow-[0_0_0_999px_rgba(0,0,0,0.45)]"
                          style={{
                            left: `${roi.x * 100}%`,
                            top: `${roi.y * 100}%`,
                            width: `${roi.w * 100}%`,
                            height: `${roi.h * 100}%`,
                          }}
                        />
                      )}
                    </div>
                  </div>

                  {/* Extracted Preview */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-violet-300">Desenho Extraído</span>
                      <span className="font-mono text-[10px] text-zinc-400">
                        {isExtracting ? 'Processando...' : `${inkCoverage}% tinta`}
                      </span>
                    </div>
                    <div className="checkerboard-bg flex h-56 items-center justify-center overflow-hidden rounded-xl border border-violet-500/40 p-2">
                      {extractedUrl ? (
                        <img
                          src={extractedUrl}
                          alt="Tatuagem extraída"
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <RefreshCw className="h-5 w-5 animate-spin text-zinc-500" />
                      )}
                    </div>
                  </div>
                </div>

                {/* Extraction Sliders */}
                <div className="grid grid-cols-1 gap-3 rounded-xl border border-zinc-800 bg-zinc-900/50 p-3.5 sm:grid-cols-2">
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-zinc-300">Corte de Pele (Sensibilidade)</span>
                      <span className="font-mono text-zinc-400">{sensitivity}</span>
                    </div>
                    <input
                      type="range"
                      min={8}
                      max={60}
                      step={1}
                      value={sensitivity}
                      onChange={(e) => setSensitivity(Number(e.target.value))}
                      className="h-1.5 w-full cursor-pointer rounded-lg bg-zinc-800"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-zinc-300">Alinhar Inclinação da Foto</span>
                      <span className="font-mono text-zinc-400">{tiltDeg}°</span>
                    </div>
                    <input
                      type="range"
                      min={-45}
                      max={45}
                      step={1}
                      value={tiltDeg}
                      onChange={(e) => setTiltDeg(Number(e.target.value))}
                      className="h-1.5 w-full cursor-pointer rounded-lg bg-zinc-800"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-zinc-300">Planificar Curva (Braço/Perna)</span>
                      <span className="font-mono text-zinc-400">
                        {Math.round(unwrapCurve * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={unwrapCurve}
                      onChange={(e) => setUnwrapCurve(Number(e.target.value))}
                      className="h-1.5 w-full cursor-pointer rounded-lg bg-zinc-800"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-zinc-300">Foco Central / Intensidade</span>
                      <span className="font-mono text-zinc-400">
                        {Math.round(cropFocus * 100)}% · {Math.round(contrastBoost * 100)}%
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="range"
                        min={0}
                        max={0.40}
                        step={0.02}
                        value={cropFocus}
                        onChange={(e) => setCropFocus(Number(e.target.value))}
                        className="h-1.5 w-full cursor-pointer rounded-lg bg-zinc-800"
                        title="Foco central"
                      />
                      <input
                        type="range"
                        min={1.0}
                        max={2.2}
                        step={0.05}
                        value={contrastBoost}
                        onChange={(e) => setContrastBoost(Number(e.target.value))}
                        className="h-1.5 w-full cursor-pointer rounded-lg bg-zinc-800"
                        title="Intensidade do traço"
                      />
                    </div>
                  </div>

                  <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2">
                    <span className="text-xs text-zinc-200">Limpar pelos / ruído</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={despeckle}
                      onClick={() => setDespeckle((v) => !v)}
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition ${
                        despeckle ? 'bg-sky-400' : 'bg-zinc-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-zinc-950 transition ${
                          despeckle ? 'translate-x-4.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </label>

                  <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2">
                    <span className="text-xs text-zinc-200">Preservar cores</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={preserveColors}
                      onClick={() => setPreserveColors((v) => !v)}
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition ${
                        preserveColors ? 'bg-rose-500' : 'bg-zinc-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-zinc-950 transition ${
                          preserveColors ? 'translate-x-4.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </label>
                </div>
              </div>

              {/* Right Column: Interactive Visual Body Map Picker */}
              <div className="flex flex-col justify-between space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/50 p-3.5 lg:col-span-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-zinc-300">
                      Onde está no corpo?
                    </span>
                    <div className="flex rounded-lg bg-zinc-950 p-0.5 text-[10px]">
                      <button
                        type="button"
                        onClick={() => setMapSide('front')}
                        className={`rounded-md px-2 py-0.5 font-medium ${
                          mapSide === 'front' ? 'bg-zinc-200 text-zinc-950' : 'text-zinc-400'
                        }`}
                      >
                        Frente
                      </button>
                      <button
                        type="button"
                        onClick={() => setMapSide('back')}
                        className={`rounded-md px-2 py-0.5 font-medium ${
                          mapSide === 'back' ? 'bg-zinc-200 text-zinc-950' : 'text-zinc-400'
                        }`}
                      >
                        Costas
                      </button>
                    </div>
                  </div>

                  {/* Interactive Silhouette SVG */}
                  <div className="flex justify-center rounded-xl bg-zinc-950/90 py-2">
                    <svg viewBox="0 0 100 180" className="h-56 w-36">
                      {/* Clean human silhouette */}
                      <g fill="#27272a" stroke="#3f3f46" strokeWidth="1">
                        <ellipse cx="50" cy="18" rx="9" ry="12" />
                        <rect x="45" y="29" width="10" height="8" rx="3" />
                        <path d="M32,37 C38,34 62,34 68,37 L74,56 L66,86 L34,86 L26,56 Z" />
                        <path d="M32,38 L22,64 L13,92 L20,94 L29,68 L35,48 Z" />
                        <path d="M68,38 L78,64 L87,92 L80,94 L71,68 L65,48 Z" />
                        <path d="M34,86 L49,86 L46,166 L36,166 L34,126 Z" />
                        <path d="M51,86 L66,86 L66,126 L64,166 L54,166 Z" />
                      </g>

                      {visiblePins.map((pin) => {
                        const active = pin.id === zoneId;
                        return (
                          <g
                            key={pin.id}
                            onClick={() => setZoneId(pin.id)}
                            className="cursor-pointer"
                          >
                            <circle
                              cx={pin.pinX}
                              cy={pin.pinY}
                              r={active ? 7 : 5}
                              fill={active ? '#a78bfa' : '#38bdf8'}
                              fillOpacity={active ? 0.95 : 0.45}
                              stroke={active ? '#ffffff' : '#38bdf8'}
                              strokeWidth={active ? 1.6 : 1}
                            />
                            <title>{pin.label}</title>
                          </g>
                        );
                      })}
                    </svg>
                  </div>

                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-zinc-400">Zona selecionada:</span>
                    <span className="font-medium text-violet-300">
                      {selectedPin ? selectedPin.label : 'Clicar direto no 3D'}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setZoneId('manual')}
                    className={`w-full rounded-lg border py-1.5 text-[11px] transition ${
                      zoneId === 'manual'
                        ? 'border-sky-400/70 bg-sky-500/15 text-sky-200'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Ou escolher clicando direto no corpo 3D
                  </button>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] text-zinc-400">Nome da Tatuagem</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-violet-400 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {!photoUrl && !cameraActive && (
            <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/30 px-4 py-8 text-center text-xs text-zinc-400">
              Tire uma foto da sua tatuagem atual ou envie da galeria. Você poderá recortar exatamente a arte, remover a pele/iluminação automaticamente e clicar no mapa corporal para desenhá-la no seu modelo 3D.
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-zinc-800 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-300 transition hover:bg-zinc-900 hover:text-white"
          >
            Fechar
          </button>
          <button
            type="button"
            disabled={!extractedUrl || isExtracting}
            onClick={handleApplyToBody}
            className="flex items-center gap-1.5 rounded-xl bg-violet-400 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-violet-300 disabled:opacity-40"
          >
            <Check className="h-3.5 w-3.5" />
            <span>Desenhar no Corpo 3D</span>
          </button>
        </div>
      </div>
    </div>
  );
}
