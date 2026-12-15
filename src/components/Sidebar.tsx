import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Box,
  Camera,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileDown,
  FlipHorizontal2,
  FlipVertical2,
  FolderOpen,
  Layers,
  Lock,
  Palette,
  Printer,
  RotateCw,
  Ruler,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
} from 'lucide-react';
import {
  getTattooRealDimensionsCm,
  SKIN_TONES,
  useTattooStore,
  type BodyPartDimensions,
  type BodyType,
} from '../store/useTattooStore';
import { processTattooImage, readFileAsDataUrl } from '../utils/imageProcessor';
import { SAMPLE_TATTOOS, type SampleTattoo } from '../utils/sampleTattoos';
import {
  downloadProjectJson,
  exportApprovalSheetPng,
  exportThermalStencilPdf,
  exportThermalStencilPng,
  parseProjectJsonFile,
} from '../utils/studioExports';
import { computeOverlapMap } from '../utils/tattooProjection';
import {
  DRAG_LAYER_MIME,
  DRAG_SAMPLE_MIME,
  type CanvasCaptureBridge,
} from './Canvas3D';
import { PhotoTattooModal } from './PhotoTattooModal';

type SidebarTab = 'art' | 'adjust' | 'studio';

const NUDGE_STEP = 0.014;

const BODY_PART_SLIDERS: ReadonlyArray<{ key: keyof BodyPartDimensions; label: string }> = [
  { key: 'headNeck', label: 'Cabeça / Pescoço' },
  { key: 'shoulders', label: 'Largura de Ombros' },
  { key: 'chest', label: 'Peito / Tórax' },
  { key: 'waist', label: 'Cintura / Abdômen' },
  { key: 'hips', label: 'Quadril / Glúteos' },
  { key: 'upperArms', label: 'Braços (Bíceps)' },
  { key: 'forearms', label: 'Antebraços' },
  { key: 'thighs', label: 'Coxas' },
  { key: 'calves', label: 'Panturrilhas' },
];

interface SidebarProps {
  captureBridgeRef: React.MutableRefObject<CanvasCaptureBridge | null>;
}

export function Sidebar({ captureBridgeRef }: SidebarProps) {
  const tattoos = useTattooStore((s) => s.tattoos);
  const selectedId = useTattooStore((s) => s.selectedId);
  const skinTone = useTattooStore((s) => s.skinTone);
  const biotype = useTattooStore((s) => s.biotype);
  const modelUrl = useTattooStore((s) => s.modelUrl);
  const modelName = useTattooStore((s) => s.modelName);
  const clientName = useTattooStore((s) => s.clientName);
  const sessionNotes = useTattooStore((s) => s.sessionNotes);
  const uploadRemoveLightBg = useTattooStore((s) => s.uploadRemoveLightBg);
  const uploadThreshold = useTattooStore((s) => s.uploadThreshold);

  const addTattoo = useTattooStore((s) => s.addTattoo);
  const selectTattoo = useTattooStore((s) => s.selectTattoo);
  const updateTattoo = useTattooStore((s) => s.updateTattoo);
  const duplicateTattoo = useTattooStore((s) => s.duplicateTattoo);
  const removeTattoo = useTattooStore((s) => s.removeTattoo);
  const toggleVisibility = useTattooStore((s) => s.toggleVisibility);
  const reorderTattoo = useTattooStore((s) => s.reorderTattoo);
  const commitHistorySnapshot = useTattooStore((s) => s.commitHistorySnapshot);
  const setSkinTone = useTattooStore((s) => s.setSkinTone);
  const setBiotype = useTattooStore((s) => s.setBiotype);
  const setBodyPartScale = useTattooStore((s) => s.setBodyPartScale);
  const resetBodyParts = useTattooStore((s) => s.resetBodyParts);
  const setCustomModel = useTattooStore((s) => s.setCustomModel);
  const setClientInfo = useTattooStore((s) => s.setClientInfo);
  const setUploadStencilConfig = useTattooStore((s) => s.setUploadStencilConfig);
  const requestSurfaceNudge = useTattooStore((s) => s.requestSurfaceNudge);
  const requestMirrorOpposite = useTattooStore((s) => s.requestMirrorOpposite);
  const exportProjectData = useTattooStore((s) => s.exportProjectData);
  const loadProjectData = useTattooStore((s) => s.loadProjectData);

  const [activeTab, setActiveTab] = useState<SidebarTab>('art');
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [purpleCarbon, setPurpleCarbon] = useState(true);
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const modelInputRef = useRef<HTMLInputElement | null>(null);
  const projectInputRef = useRef<HTMLInputElement | null>(null);
  const reprocessJobRef = useRef(0);

  const selectedTattoo = tattoos.find((item) => item.id === selectedId) ?? null;
  const overlapMap = useMemo(() => computeOverlapMap(tattoos), [tattoos]);
  const selectedOverlaps = selectedTattoo ? (overlapMap[selectedTattoo.id] ?? []) : [];
  const selectedDims = selectedTattoo
    ? getTattooRealDimensionsCm(selectedTattoo, biotype.heightCm)
    : null;

  const activeRemoveLightBg = selectedTattoo ? selectedTattoo.removeLightBg : uploadRemoveLightBg;
  const activeThreshold = selectedTattoo ? selectedTattoo.threshold : uploadThreshold;

  useEffect(() => {
    if (!statusMessage) return;
    const timer = window.setTimeout(() => setStatusMessage(null), 3500);
    return () => window.clearTimeout(timer);
  }, [statusMessage]);

  const createTattooFromSource = useCallback(
    async (
      rawUrl: string,
      name: string,
      preset?: {
        position: [number, number, number];
        normal: [number, number, number];
        scale: number;
        projectionMode?: 'planar' | 'cylindrical';
        inkMode?: 'blackwork' | 'color';
      }
    ) => {
      setIsProcessing(true);
      setErrorMsg(null);
      try {
        const result = await processTattooImage(rawUrl, {
          removeLightBg: uploadRemoveLightBg,
          threshold: uploadThreshold,
        });

        const autoPlace = Boolean(preset && !modelUrl);
        addTattoo({
          name,
          rawUrl,
          processedUrl: result.processedUrl,
          aspectRatio: result.aspectRatio,
          removeLightBg: uploadRemoveLightBg,
          threshold: uploadThreshold,
          contrast: 1,
          curveWarp: 0,
          flipX: false,
          flipY: false,
          projectionMode: preset?.projectionMode ?? 'planar',
          inkMode: preset?.inkMode ?? 'blackwork',
          healed: 0,
          isExisting: false,
          placed: autoPlace,
          meshId: 'body',
          position: preset?.position ?? [0, 0.39, 0.1076],
          normal: preset?.normal ?? [0, 0, 1],
          scale: preset?.scale ?? 0.22,
          rotation: 0,
          opacity: 0.88,
          visible: true,
        });
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Erro ao processar imagem.');
      } finally {
        setIsProcessing(false);
      }
    },
    [addTattoo, modelUrl, uploadRemoveLightBg, uploadThreshold]
  );

  const handleImageFiles = useCallback(
    async (files: FileList | null) => {
      if (!files || files.length === 0) return;
      const file = files[0];
      const validTypes = ['image/png', 'image/jpeg', 'image/webp'];
      if (!validTypes.includes(file.type)) {
        setErrorMsg('Formato inválido. Envie arquivos PNG, JPG ou WEBP.');
        return;
      }

      try {
        const dataUrl = await readFileAsDataUrl(file);
        const cleanName = file.name.replace(/\.[^/.]+$/, '').slice(0, 28) || 'Tatuagem';
        await createTattooFromSource(dataUrl, cleanName);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Falha ao abrir arquivo.');
      }
    },
    [createTattooFromSource]
  );

  const handleSampleClick = useCallback(
    async (sample: SampleTattoo) => {
      await createTattooFromSource(sample.svg, sample.name, {
        position: sample.defaultPosition,
        normal: sample.defaultNormal,
        scale: sample.defaultScale,
        projectionMode: sample.defaultProjection,
        inkMode: sample.defaultInkMode,
      });
    },
    [createTattooFromSource]
  );

  const handleModelFile = useCallback(
    (files: FileList | null) => {
      if (!files || files.length === 0) return;
      const file = files[0];
      const objectUrl = URL.createObjectURL(file);
      setCustomModel(objectUrl, file.name);
      setStatusMessage(`Modelo "${file.name}" carregado.`);
    },
    [setCustomModel]
  );

  const handleProjectImport = useCallback(
    async (files: FileList | null) => {
      if (!files || files.length === 0) return;
      setErrorMsg(null);
      try {
        const data = await parseProjectJsonFile(files[0]);
        loadProjectData(data);
        setStatusMessage(`Sessão "${data.clientName || files[0].name}" restaurada.`);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Falha ao abrir projeto.');
      }
    },
    [loadProjectData]
  );

  const reprocessSelected = useCallback(
    async (
      tattooId: string,
      rawUrl: string,
      opts: {
        removeLightBg: boolean;
        threshold: number;
        contrast: number;
        curveWarp: number;
        flipX: boolean;
        flipY: boolean;
        healed: number;
      }
    ) => {
      const jobId = ++reprocessJobRef.current;
      try {
        const result = await processTattooImage(rawUrl, opts);
        if (jobId !== reprocessJobRef.current) return;
        updateTattoo(tattooId, {
          processedUrl: result.processedUrl,
          aspectRatio: result.aspectRatio,
        });
      } catch {
        // Keep previous texture if reprocessing fails
      }
    },
    [updateTattoo]
  );

  // Debounced live texture reprocessing when stencil/ink/healing/flip/warp changes
  useEffect(() => {
    if (!selectedTattoo) return;
    const timer = window.setTimeout(() => {
      void reprocessSelected(selectedTattoo.id, selectedTattoo.rawUrl, {
        removeLightBg: selectedTattoo.removeLightBg,
        threshold: selectedTattoo.threshold,
        contrast: selectedTattoo.contrast,
        curveWarp: selectedTattoo.curveWarp,
        flipX: selectedTattoo.flipX,
        flipY: selectedTattoo.flipY,
        healed: selectedTattoo.healed,
      });
    }, 55);

    return () => window.clearTimeout(timer);
  }, [
    selectedTattoo?.id,
    selectedTattoo?.rawUrl,
    selectedTattoo?.removeLightBg,
    selectedTattoo?.threshold,
    selectedTattoo?.contrast,
    selectedTattoo?.curveWarp,
    selectedTattoo?.flipX,
    selectedTattoo?.flipY,
    selectedTattoo?.healed,
    reprocessSelected,
  ]);

  const handleToggleRemoveBg = useCallback(() => {
    const nextValue = !activeRemoveLightBg;
    setUploadStencilConfig({ removeLightBg: nextValue });
    if (selectedTattoo) {
      updateTattoo(selectedTattoo.id, { removeLightBg: nextValue }, true);
    }
  }, [activeRemoveLightBg, selectedTattoo, setUploadStencilConfig, updateTattoo]);

  const handleThresholdChange = useCallback(
    (nextThreshold: number) => {
      setUploadStencilConfig({ threshold: nextThreshold });
      if (selectedTattoo) {
        updateTattoo(selectedTattoo.id, { threshold: nextThreshold });
      }
    },
    [selectedTattoo, setUploadStencilConfig, updateTattoo]
  );

  const handleExportPdf = useCallback(async () => {
    if (!selectedTattoo) return;
    setErrorMsg(null);
    try {
      const info = await exportThermalStencilPdf(
        selectedTattoo,
        biotype.heightCm,
        clientName,
        purpleCarbon
      );
      setStatusMessage(
        `Stencil 1:1 (${info.widthCm}×${info.heightCm} cm) salvo em ${info.pages} folha(s) A4.`
      );
    } catch {
      setErrorMsg('Falha ao gerar PDF do stencil.');
    }
  }, [selectedTattoo, biotype.heightCm, clientName, purpleCarbon]);

  const handleExportStencilPng = useCallback(async () => {
    if (!selectedTattoo) return;
    try {
      await exportThermalStencilPng(selectedTattoo, purpleCarbon);
      setStatusMessage('Stencil térmico exportado em PNG.');
    } catch {
      setErrorMsg('Falha ao exportar PNG do stencil.');
    }
  }, [selectedTattoo, purpleCarbon]);

  const handleApprovalSheet = useCallback(async () => {
    const bridge = captureBridgeRef.current;
    if (!bridge) return;
    try {
      const captures = bridge.captureApprovalAngles();
      await exportApprovalSheetPng(captures, {
        clientName,
        heightCm: biotype.heightCm,
        sessionNotes,
        tattoos,
      });
      setStatusMessage('Prancha de aprovação (4 ângulos) baixada!');
    } catch {
      setErrorMsg('Falha ao gerar prancha de aprovação.');
    }
  }, [captureBridgeRef, clientName, biotype.heightCm, sessionNotes, tattoos]);

  const activeSkinPreset = SKIN_TONES.find((tone) => tone.hex === skinTone) ?? SKIN_TONES[1];
  const orderedLayers = [...tattoos].reverse();

  return (
    <aside className="flex h-full w-80 shrink-0 flex-col border-r border-zinc-800/90 bg-zinc-950 text-zinc-100 select-none lg:w-[348px]">
      {/* Brand Header */}
      <div className="flex items-center justify-between border-b border-zinc-800/80 px-4 py-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-sm font-semibold tracking-tight text-white">InkSpace 3D</h1>
            <span className="rounded-md bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-300">
              STUDIO
            </span>
          </div>
          <p className="text-[11px] text-zinc-400">
            {clientName ? `Cliente: ${clientName}` : 'Planejamento Espacial de Tatuagens'}
          </p>
        </div>
        <span className="rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 font-mono text-[10px] text-zinc-300">
          {biotype.heightCm} cm
        </span>
      </div>

      {/* 3-Tab Studio Navigation */}
      <div className="grid grid-cols-3 gap-1 border-b border-zinc-800/80 bg-zinc-950 px-3 py-2">
        <button
          type="button"
          onClick={() => setActiveTab('art')}
          className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition ${
            activeTab === 'art'
              ? 'bg-zinc-100 text-zinc-950'
              : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100'
          }`}
        >
          <Palette className="h-3.5 w-3.5" />
          <span>Artes</span>
          {tattoos.length > 0 && (
            <span
              className={`rounded px-1 text-[10px] ${
                activeTab === 'art' ? 'bg-zinc-950/15 text-zinc-900' : 'bg-zinc-800 text-zinc-300'
              }`}
            >
              {tattoos.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('adjust')}
          className={`relative flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition ${
            activeTab === 'adjust'
              ? 'bg-zinc-100 text-zinc-950'
              : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100'
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>Ajustes</span>
          {selectedTattoo && activeTab !== 'adjust' && (
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                selectedOverlaps.length > 0 ? 'bg-amber-400' : 'bg-sky-400'
              }`}
            />
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('studio')}
          className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition ${
            activeTab === 'studio'
              ? 'bg-zinc-100 text-zinc-950'
              : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100'
          }`}
        >
          <UserCheck className="h-3.5 w-3.5" />
          <span>Estúdio</span>
        </button>
      </div>

      {/* Feedback banners */}
      {(statusMessage || errorMsg) && (
        <div className="px-3 pt-2.5">
          {statusMessage && (
            <p className="rounded-lg border border-sky-500/30 bg-sky-950/60 px-2.5 py-1.5 text-[11px] text-sky-200">
              {statusMessage}
            </p>
          )}
          {errorMsg && (
            <p className="mt-1 rounded-lg border border-red-500/30 bg-red-950/60 px-2.5 py-1.5 text-[11px] text-red-200">
              {errorMsg}
            </p>
          )}
        </div>
      )}

      {/* Hidden File Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          void handleImageFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={modelInputRef}
        type="file"
        accept=".glb,.gltf"
        className="hidden"
        onChange={(e) => {
          handleModelFile(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={projectInputRef}
        type="file"
        accept=".json,.inkspace.json"
        className="hidden"
        onChange={(e) => {
          void handleProjectImport(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Tab Content */}
      <div className="flex-1 space-y-4 overflow-y-auto px-3.5 py-3.5">
        {/* ==================== TAB 1: ARTES & CAMADAS ==================== */}
        {activeTab === 'art' && (
          <>
            {/* Upload Dropzone */}
            <div
              role="button"
              tabIndex={0}
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingFile(true);
              }}
              onDragLeave={() => setIsDraggingFile(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingFile(false);
                void handleImageFiles(e.dataTransfer.files);
              }}
              className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed px-3 py-3.5 text-center transition ${
                isDraggingFile
                  ? 'border-sky-400 bg-sky-500/10'
                  : 'border-zinc-700 bg-zinc-900/50 hover:border-zinc-500 hover:bg-zinc-900'
              }`}
            >
              <Upload className="h-4 w-4 text-zinc-300" />
              <p className="text-xs font-medium text-zinc-200">
                {isProcessing ? 'Processando imagem...' : 'Enviar arte ou arrastar no corpo 3D'}
              </p>
              <p className="text-[10px] text-zinc-500">PNG, JPG ou WEBP (client-side)</p>
            </div>

            {/* Capture Existing Tattoo from Skin Photo / Camera */}
            <button
              type="button"
              onClick={() => setPhotoModalOpen(true)}
              className="flex w-full items-center justify-between gap-2 rounded-xl border border-violet-500/40 bg-violet-950/35 px-3 py-2.5 text-left transition hover:border-violet-400/80 hover:bg-violet-950/60"
            >
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-violet-500/20 text-violet-300">
                  <Camera className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-violet-100">
                    Capturar Tatuagem Atual (Foto)
                  </p>
                  <p className="text-[10px] text-violet-300/80">
                    Extrai da pele p/ montar seu corpo agora
                  </p>
                </div>
              </div>
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-violet-300" />
            </button>

            {/* Stencil Background Removal */}
            <div className="space-y-2.5 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-3">
              <label className="flex cursor-pointer items-center justify-between gap-2">
                <span className="text-xs text-zinc-200">Remover fundo claro (Stencil)</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={activeRemoveLightBg}
                  onClick={handleToggleRemoveBg}
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition ${
                    activeRemoveLightBg ? 'bg-sky-400' : 'bg-zinc-700'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-zinc-950 transition ${
                      activeRemoveLightBg ? 'translate-x-4.5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </label>

              {activeRemoveLightBg && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-zinc-400">Limiar (Threshold)</span>
                    <span className="font-mono text-zinc-200">{activeThreshold}</span>
                  </div>
                  <input
                    type="range"
                    min={40}
                    max={250}
                    step={1}
                    value={activeThreshold}
                    onChange={(e) => handleThresholdChange(Number(e.target.value))}
                    className="h-1.5 w-full cursor-pointer rounded-lg bg-zinc-800"
                  />
                </div>
              )}
            </div>

            {/* Preset Tattoo Flash Gallery */}
            <section className="space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1 font-medium text-zinc-300">
                  <Sparkles className="h-3 w-3 text-sky-400" />
                  <span>Artes Padrão para Teste</span>
                </span>
                <span className="text-[10px] text-zinc-500">Clique ou arraste</span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {SAMPLE_TATTOOS.map((sample) => (
                  <button
                    key={sample.id}
                    type="button"
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(DRAG_SAMPLE_MIME, sample.id);
                      e.dataTransfer.effectAllowed = 'copy';
                    }}
                    onClick={() => void handleSampleClick(sample)}
                    title={`Clique ou arraste "${sample.name}" para o corpo 3D`}
                    className="group relative flex cursor-grab flex-col items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900/70 p-1 transition hover:border-sky-400/70 hover:bg-zinc-900 active:cursor-grabbing"
                  >
                    <div className="flex h-12 w-full items-center justify-center overflow-hidden rounded-lg bg-white p-1">
                      <img
                        src={sample.svg}
                        alt={sample.name}
                        draggable={false}
                        className="h-full w-full object-contain transition duration-150 group-hover:scale-105"
                      />
                    </div>
                    <span className="w-full truncate text-center text-[9.5px] font-medium text-zinc-300 group-hover:text-white">
                      {sample.shortName}
                    </span>
                    {sample.defaultProjection === 'cylindrical' && (
                      <span className="absolute top-1 right-1 rounded bg-sky-500/90 px-1 text-[8px] font-bold text-zinc-950">
                        360°
                      </span>
                    )}
                    {sample.defaultInkMode === 'color' && (
                      <span className="absolute top-1 right-1 rounded bg-rose-500/90 px-1 text-[8px] font-bold text-white">
                        COR
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </section>

            {/* Layer Stack */}
            <section className="space-y-2 border-t border-zinc-800/70 pt-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                  <Layers className="h-3.5 w-3.5" />
                  <span>Camadas no Corpo</span>
                </div>
                {selectedTattoo && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('adjust')}
                    className="text-[11px] font-medium text-sky-400 hover:text-sky-300"
                  >
                    Editar seleção →
                  </button>
                )}
              </div>

              {orderedLayers.length === 0 ? (
                <div className="rounded-xl border border-zinc-800/60 bg-zinc-900/30 px-3 py-4 text-center text-xs text-zinc-500">
                  Clique ou arraste uma arte acima para projetar no corpo 3D.
                </div>
              ) : (
                <ul className="space-y-1.5">
                  {orderedLayers.map((layer, displayIdx) => {
                    const isSelected = layer.id === selectedId;
                    const isTop = displayIdx === 0;
                    const isBottom = displayIdx === orderedLayers.length - 1;
                    const layerOverlaps = overlapMap[layer.id] ?? [];
                    const dims = getTattooRealDimensionsCm(layer, biotype.heightCm);

                    return (
                      <li
                        key={layer.id}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData(DRAG_LAYER_MIME, layer.id);
                          e.dataTransfer.effectAllowed = 'move';
                        }}
                        onClick={() => selectTattoo(layer.id)}
                        title="Clique para selecionar ou arraste sobre o corpo 3D para reposicionar"
                        className={`flex cursor-pointer items-center gap-2 rounded-xl border p-2 transition ${
                          isSelected
                            ? layerOverlaps.length > 0
                              ? 'border-amber-400/80 bg-amber-500/10'
                              : 'border-sky-400/70 bg-sky-500/10'
                            : layerOverlaps.length > 0
                              ? 'border-amber-500/40 bg-amber-950/20 hover:border-amber-400/60'
                              : 'border-zinc-800/80 bg-zinc-900/40 hover:border-zinc-700 hover:bg-zinc-900/80'
                        }`}
                      >
                        <div className="checkerboard-bg flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-zinc-700/80">
                          <img
                            src={layer.processedUrl}
                            alt={layer.name}
                            draggable={false}
                            className="h-full w-full object-contain p-0.5"
                          />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1">
                            <p className="truncate text-xs font-medium text-zinc-100">
                              {layer.name}
                            </p>
                            {layer.isExisting && (
                              <span
                                title="Tatuagem já existente no cliente"
                                className="shrink-0 text-violet-400"
                              >
                                <Lock className="h-3 w-3" />
                              </span>
                            )}
                            {layerOverlaps.length > 0 && (
                              <span
                                title={`Sobrepõe: ${layerOverlaps.map((o) => o.tattooName).join(', ')}`}
                                className="shrink-0 text-amber-400"
                              >
                                <AlertTriangle className="h-3 w-3" />
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-zinc-400">
                            {layerOverlaps.length > 0
                              ? `Sobrepõe ${layerOverlaps[0].tattooName}`
                              : layer.placed
                                ? `${dims.widthCm}×${dims.heightCm} cm · ${
                                    layer.projectionMode === 'cylindrical' ? '360°' : 'Planar'
                                  }`
                                : 'Clique no corpo 3D'}
                          </p>
                        </div>

                        <div
                          className="flex items-center gap-0.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => duplicateTattoo(layer.id)}
                            className="rounded p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-white"
                            title="Duplicar camada"
                          >
                            <Copy className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={isTop}
                            onClick={() => reorderTattoo(layer.id, 'up')}
                            className="rounded p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-white disabled:opacity-30"
                            title="Trazer para frente"
                          >
                            <ChevronUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isBottom}
                            onClick={() => reorderTattoo(layer.id, 'down')}
                            className="rounded p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-white disabled:opacity-30"
                            title="Enviar para trás"
                          >
                            <ChevronDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleVisibility(layer.id)}
                            className={`rounded p-1 transition hover:bg-zinc-800 ${
                              layer.visible ? 'text-zinc-300 hover:text-white' : 'text-zinc-600'
                            }`}
                            title={layer.visible ? 'Ocultar' : 'Mostrar'}
                          >
                            {layer.visible ? (
                              <Eye className="h-3.5 w-3.5" />
                            ) : (
                              <EyeOff className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => removeTattoo(layer.id)}
                            className="rounded p-1 text-zinc-400 transition hover:bg-red-950/70 hover:text-red-400"
                            title="Excluir camada"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </>
        )}

        {/* ==================== TAB 2: AJUSTES DA SELEÇÃO ==================== */}
        {activeTab === 'adjust' && (
          <>
            {!selectedTattoo ? (
              <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-zinc-800/70 bg-zinc-900/40 px-4 py-10 text-center">
                <SlidersHorizontal className="h-5 w-5 text-zinc-500" />
                <p className="text-xs font-medium text-zinc-300">Nenhuma tatuagem selecionada</p>
                <p className="text-[11px] text-zinc-500">
                  Selecione uma camada na aba Artes ou adicione uma nova tatuagem para editar.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('art')}
                  className="mt-1 rounded-lg bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-950"
                >
                  Ir para Artes
                </button>
              </div>
            ) : (
              <>
                {/* Selected Tattoo Preview + Real CM Measurement */}
                <div className="flex items-center gap-3 rounded-xl border border-zinc-800/80 bg-zinc-900/60 p-3">
                  <div className="checkerboard-bg flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-zinc-700">
                    <img
                      src={selectedTattoo.processedUrl}
                      alt={selectedTattoo.name}
                      className="h-full w-full object-contain p-1"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-white">
                      {selectedTattoo.name}
                    </p>
                    {selectedDims && (
                      <div className="mt-1 flex items-center gap-1.5 text-[11px] text-sky-300">
                        <Ruler className="h-3 w-3" />
                        <span className="font-mono font-medium">
                          {selectedDims.widthCm} × {selectedDims.heightCm} cm
                        </span>
                      </div>
                    )}
                    <p className="mt-0.5 text-[10px] text-zinc-400">
                      Calibrado para {biotype.heightCm} cm de altura
                    </p>
                  </div>
                </div>

                {selectedOverlaps.length > 0 && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-500/50 bg-amber-950/60 px-3 py-2 text-[11px] text-amber-200">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <span>
                      Sobrepõe{' '}
                      <strong>{selectedOverlaps.map((o) => o.tattooName).join(', ')}</strong>.
                    </span>
                  </div>
                )}

                {/* Projection Mode & Flip / Symmetry */}
                <div className="space-y-3 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-3">
                  <div className="space-y-1.5">
                    <span className="block text-[11px] text-zinc-400">Modo de Projeção 3D</span>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateTattoo(selectedTattoo.id, { projectionMode: 'planar' }, true)
                        }
                        className={`rounded-lg py-1.5 text-xs font-medium transition ${
                          selectedTattoo.projectionMode === 'planar'
                            ? 'bg-zinc-100 text-zinc-950'
                            : 'border border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-600'
                        }`}
                      >
                        Planar (Padrão)
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateTattoo(selectedTattoo.id, { projectionMode: 'cylindrical' }, true)
                        }
                        className={`rounded-lg py-1.5 text-xs font-medium transition ${
                          selectedTattoo.projectionMode === 'cylindrical'
                            ? 'bg-sky-400 text-zinc-950'
                            : 'border border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-600'
                        }`}
                        title="Envolve 360° em antebraço, braço, perna ou tornozelo sem distorção"
                      >
                        Cilíndrica 360°
                      </button>
                    </div>
                  </div>

                  {/* Flip & Opposite Mirror */}
                  <div className="space-y-1.5">
                    <span className="block text-[11px] text-zinc-400">Orientação &amp; Simetria</span>
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateTattoo(
                            selectedTattoo.id,
                            { flipX: !selectedTattoo.flipX },
                            true
                          )
                        }
                        className={`flex items-center justify-center gap-1 rounded-lg border py-1.5 text-[11px] font-medium transition ${
                          selectedTattoo.flipX
                            ? 'border-sky-400/70 bg-sky-500/15 text-sky-200'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-600'
                        }`}
                        title="Espelhar horizontalmente (direcionar para o centro do corpo)"
                      >
                        <FlipHorizontal2 className="h-3.5 w-3.5" />
                        <span>Flip H</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateTattoo(
                            selectedTattoo.id,
                            { flipY: !selectedTattoo.flipY },
                            true
                          )
                        }
                        className={`flex items-center justify-center gap-1 rounded-lg border py-1.5 text-[11px] font-medium transition ${
                          selectedTattoo.flipY
                            ? 'border-sky-400/70 bg-sky-500/15 text-sky-200'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-600'
                        }`}
                        title="Espelhar verticalmente"
                      >
                        <FlipVertical2 className="h-3.5 w-3.5" />
                        <span>Flip V</span>
                      </button>
                      <button
                        type="button"
                        disabled={!selectedTattoo.placed}
                        onClick={() => requestMirrorOpposite(selectedTattoo.id)}
                        className="flex items-center justify-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:border-sky-400/70 hover:text-white disabled:opacity-40"
                        title="Duplicar espelhada no lado oposto do corpo (simetria peito/ombros/braços)"
                      >
                        <Copy className="h-3 w-3" />
                        <span>Simétrica</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Position, Scale, Rotation, Curvature */}
                <div className="space-y-3 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-3">
                  {/* Surface Nudge */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-400">Ajuste fino na pele</span>
                      <span className="text-zinc-500">ou clique no modelo</span>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      <button
                        type="button"
                        disabled={!selectedTattoo.placed}
                        onClick={() => requestSurfaceNudge(selectedTattoo.id, -NUDGE_STEP, 0)}
                        className="flex items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 text-zinc-300 transition hover:border-zinc-600 hover:text-white disabled:opacity-40"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={!selectedTattoo.placed}
                        onClick={() => requestSurfaceNudge(selectedTattoo.id, 0, NUDGE_STEP)}
                        className="flex items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 text-zinc-300 transition hover:border-zinc-600 hover:text-white disabled:opacity-40"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={!selectedTattoo.placed}
                        onClick={() => requestSurfaceNudge(selectedTattoo.id, 0, -NUDGE_STEP)}
                        className="flex items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 text-zinc-300 transition hover:border-zinc-600 hover:text-white disabled:opacity-40"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={!selectedTattoo.placed}
                        onClick={() => requestSurfaceNudge(selectedTattoo.id, NUDGE_STEP, 0)}
                        className="flex items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 text-zinc-300 transition hover:border-zinc-600 hover:text-white disabled:opacity-40"
                      >
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Scale */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-400">Escala (Real)</span>
                      <span className="font-mono text-zinc-200">
                        {selectedDims ? `${selectedDims.widthCm} × ${selectedDims.heightCm} cm` : ''}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.05}
                      max={0.58}
                      step={0.005}
                      value={selectedTattoo.scale}
                      onPointerDown={commitHistorySnapshot}
                      onChange={(e) =>
                        updateTattoo(selectedTattoo.id, { scale: Number(e.target.value) })
                      }
                      className="h-1.5 w-full cursor-pointer rounded-lg bg-zinc-800"
                    />
                  </div>

                  {/* Rotation */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="flex items-center gap-1 text-zinc-400">
                        <RotateCw className="h-3 w-3 text-emerald-400" />
                        <span>Rotação (ou gire no ponto verde 3D)</span>
                      </span>
                      <span className="font-mono text-emerald-300">{selectedTattoo.rotation}°</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={360}
                      step={1}
                      value={selectedTattoo.rotation}
                      onPointerDown={commitHistorySnapshot}
                      onChange={(e) =>
                        updateTattoo(selectedTattoo.id, { rotation: Number(e.target.value) })
                      }
                      className="h-1.5 w-full cursor-pointer rounded-lg bg-zinc-800"
                    />
                    <div className="grid grid-cols-5 gap-1">
                      {[-90, -15, 0, 15, 90].map((val) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() =>
                            updateTattoo(
                              selectedTattoo.id,
                              {
                                rotation:
                                  val === 0
                                    ? 0
                                    : (selectedTattoo.rotation + val + 360) % 360,
                              },
                              true
                            )
                          }
                          className="rounded-md border border-zinc-800 bg-zinc-950 py-1 font-mono text-[10px] text-zinc-300 transition hover:border-emerald-400/60 hover:text-emerald-300"
                        >
                          {val === 0 ? '0°' : val > 0 ? `+${val}°` : `${val}°`}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Curvature / Arc Warp */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-400">Curvatura / Arco (Clavícula/Costela)</span>
                      <span className="font-mono text-zinc-200">
                        {Math.round(selectedTattoo.curveWarp * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-0.35}
                      max={0.35}
                      step={0.02}
                      value={selectedTattoo.curveWarp}
                      onPointerDown={commitHistorySnapshot}
                      onChange={(e) =>
                        updateTattoo(selectedTattoo.id, { curveWarp: Number(e.target.value) })
                      }
                      className="h-1.5 w-full cursor-pointer rounded-lg bg-zinc-800"
                    />
                  </div>
                </div>

                {/* Ink Mode, Contrast, Opacity, Healing */}
                <div className="space-y-3 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-3">
                  <div className="space-y-1.5">
                    <span className="block text-[11px] text-zinc-400">Pigmento / Estilo de Tinta</span>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateTattoo(selectedTattoo.id, { inkMode: 'blackwork' }, true)
                        }
                        className={`rounded-lg py-1.5 text-xs font-medium transition ${
                          selectedTattoo.inkMode === 'blackwork'
                            ? 'bg-zinc-100 text-zinc-950'
                            : 'border border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-600'
                        }`}
                      >
                        Blackwork
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateTattoo(selectedTattoo.id, { inkMode: 'color' }, true)
                        }
                        className={`rounded-lg py-1.5 text-xs font-medium transition ${
                          selectedTattoo.inkMode === 'color'
                            ? 'bg-rose-500 text-white'
                            : 'border border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-600'
                        }`}
                        title="Preserva tintas coloridas, amarelos e brancos sem escurecer"
                      >
                        Colorido / Branco
                      </button>
                    </div>
                  </div>

                  {/* Opacity */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-400">Opacidade</span>
                      <span className="font-mono text-zinc-200">
                        {Math.round(selectedTattoo.opacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.15}
                      max={1}
                      step={0.01}
                      value={selectedTattoo.opacity}
                      onPointerDown={commitHistorySnapshot}
                      onChange={(e) =>
                        updateTattoo(selectedTattoo.id, { opacity: Number(e.target.value) })
                      }
                      className="h-1.5 w-full cursor-pointer rounded-lg bg-zinc-800"
                    />
                  </div>

                  {/* Healing simulation */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-400">Cicatrização na Derme</span>
                      <span className="font-mono text-zinc-200">
                        {selectedTattoo.healed < 0.15
                          ? 'Recém-feita'
                          : selectedTattoo.healed < 0.65
                            ? '1 ano'
                            : '3–5 anos'}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={selectedTattoo.healed}
                      onPointerDown={commitHistorySnapshot}
                      onChange={(e) =>
                        updateTattoo(selectedTattoo.id, { healed: Number(e.target.value) })
                      }
                      className="h-1.5 w-full cursor-pointer rounded-lg bg-zinc-800"
                    />
                  </div>

                  {/* Contrast */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-400">Contraste do Traço</span>
                      <span className="font-mono text-zinc-200">
                        {Math.round(selectedTattoo.contrast * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.6}
                      max={1.8}
                      step={0.05}
                      value={selectedTattoo.contrast}
                      onPointerDown={commitHistorySnapshot}
                      onChange={(e) =>
                        updateTattoo(selectedTattoo.id, { contrast: Number(e.target.value) })
                      }
                      className="h-1.5 w-full cursor-pointer rounded-lg bg-zinc-800"
                    />
                  </div>

                  {/* Existing tattoo toggle for gap fillers / cover-ups */}
                  <label className="flex cursor-pointer items-center justify-between gap-2 border-t border-zinc-800/80 pt-2.5">
                    <div>
                      <span className="block text-xs text-zinc-200">Tatuagem já existente</span>
                      <span className="block text-[10px] text-zinc-500">
                        Marca área ocupada p/ planejar gap fillers
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={selectedTattoo.isExisting}
                      onClick={() =>
                        updateTattoo(
                          selectedTattoo.id,
                          { isExisting: !selectedTattoo.isExisting },
                          true
                        )
                      }
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition ${
                        selectedTattoo.isExisting ? 'bg-violet-400' : 'bg-zinc-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-zinc-950 transition ${
                          selectedTattoo.isExisting ? 'translate-x-4.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </label>
                </div>

                {/* Quick Stencil Export */}
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleExportPdf()}
                    className="flex items-center justify-center gap-1.5 rounded-xl bg-sky-400 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-sky-300"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>Stencil 1:1 PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExportStencilPng()}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 py-2 text-xs font-medium text-zinc-200 transition hover:border-zinc-500 hover:text-white"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Stencil PNG</span>
                  </button>
                </div>
              </>
            )}
          </>
        )}

        {/* ==================== TAB 3: ESTÚDIO, ANATOMIA & EXPORTAÇÃO ==================== */}
        {activeTab === 'studio' && (
          <>
            {/* Client Profile & Calibration */}
            <section className="space-y-2.5 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-3">
              <span className="block text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                Ficha do Cliente &amp; Escala
              </span>

              <div className="space-y-1">
                <label className="block text-[11px] text-zinc-400">Nome do Cliente</label>
                <input
                  type="text"
                  value={clientName}
                  onChange={(e) => setClientInfo({ clientName: e.target.value })}
                  placeholder="Ex.: Lucas Silva — Fechamento Braço D"
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 placeholder-zinc-600 focus:border-sky-400 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-zinc-400">Altura Real (calibra medidas cm)</span>
                  <span className="font-mono font-medium text-sky-300">{biotype.heightCm} cm</span>
                </div>
                <input
                  type="range"
                  min={150}
                  max={205}
                  step={1}
                  value={biotype.heightCm}
                  onChange={(e) => setBiotype({ heightCm: Number(e.target.value) })}
                  className="h-1.5 w-full cursor-pointer rounded-lg bg-zinc-800"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] text-zinc-400">Notas da Sessão / Orçamento</label>
                <textarea
                  rows={2}
                  value={sessionNotes}
                  onChange={(e) => setClientInfo({ sessionNotes: e.target.value })}
                  placeholder="Sessão 1: traço + sombra leve · agulhas 3RL / 7RM"
                  className="w-full resize-none rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 placeholder-zinc-600 focus:border-sky-400 focus:outline-none"
                />
              </div>
            </section>

            {/* Body Anatomy & Skin Tone */}
            <section className="space-y-3 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                  Anatomia &amp; Tom de Pele
                </span>
                {modelUrl ? (
                  <button
                    type="button"
                    onClick={() => setCustomModel(null)}
                    className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-[10px] text-zinc-300 hover:text-white"
                  >
                    Voltar Padrão
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => modelInputRef.current?.click()}
                    className="flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-[10px] text-zinc-300 hover:border-zinc-600 hover:text-white"
                    title="Carregar modelo humanoide externo (.glb / .gltf)"
                  >
                    <Box className="h-3 w-3" />
                    <span>Importar .GLB</span>
                  </button>
                )}
              </div>

              {modelUrl ? (
                <p className="text-[11px] text-sky-300">Modelo ativo: {modelName}</p>
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        ['masculine', 'Masculino'],
                        ['neutral', 'Neutro'],
                        ['feminine', 'Feminino'],
                      ] as Array<[BodyType, string]>
                    ).map(([type, label]) => (
                      <button
                        key={type}
                        type="button"
                        onClick={() => setBiotype({ bodyType: type })}
                        className={`rounded-lg py-1.5 text-xs font-medium transition ${
                          biotype.bodyType === type
                            ? 'bg-zinc-100 text-zinc-950'
                            : 'border border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-600'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-400">Biotipo / Estrutura</span>
                      <span className="text-zinc-200">
                        {biotype.build < 0.35
                          ? 'Esguio'
                          : biotype.build < 0.7
                            ? 'Médio'
                            : 'Atlético'}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.1}
                      value={biotype.build}
                      onChange={(e) => setBiotype({ build: Number(e.target.value) })}
                      className="h-1.5 w-full cursor-pointer rounded-lg bg-zinc-800"
                    />
                  </div>

                  {/* Independent Per-Part Body Dimensions */}
                  <div className="space-y-2 border-t border-zinc-800/80 pt-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium text-zinc-300">
                        Medidas por Parte do Corpo
                      </span>
                      <button
                        type="button"
                        onClick={resetBodyParts}
                        className="text-[10px] text-sky-400 hover:text-sky-300"
                      >
                        Resetar
                      </button>
                    </div>
                    <div className="space-y-2">
                      {BODY_PART_SLIDERS.map(({ key, label }) => {
                        const val = biotype.parts[key];
                        return (
                          <div key={key} className="space-y-0.5">
                            <div className="flex items-center justify-between text-[10.5px]">
                              <span className="text-zinc-400">{label}</span>
                              <span className="font-mono text-zinc-300">
                                {Math.round(val * 100)}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0.75}
                              max={1.35}
                              step={0.02}
                              value={val}
                              onChange={(e) => setBodyPartScale(key, Number(e.target.value))}
                              className="h-1.5 w-full cursor-pointer rounded-lg bg-zinc-800"
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}

              {/* Skin Tones */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-zinc-400">Tom de Pele</span>
                  <span className="text-zinc-200">{activeSkinPreset.name}</span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {SKIN_TONES.map((preset) => {
                    const active = preset.hex === skinTone;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setSkinTone(preset.hex)}
                        title={preset.name}
                        className={`rounded-lg p-1 transition ${
                          active ? 'bg-zinc-800 ring-1 ring-zinc-300' : 'hover:bg-zinc-900'
                        }`}
                      >
                        <span
                          className="block h-5 w-full rounded-md border border-white/10"
                          style={{ backgroundColor: preset.hex }}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* Studio Deliverables */}
            <section className="space-y-2.5 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-3">
              <span className="block text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                Entregas &amp; Impressão Térmica
              </span>

              <button
                type="button"
                onClick={() => void handleApprovalSheet()}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-100 py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-white"
              >
                <Camera className="h-4 w-4" />
                <span>Gerar Prancha WhatsApp (4 Ângulos)</span>
              </button>

              <div className="space-y-2 border-t border-zinc-800/80 pt-2.5">
                <label className="flex cursor-pointer items-center justify-between text-xs text-zinc-300">
                  <span>Carbono roxo (hectográfico)</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={purpleCarbon}
                    onClick={() => setPurpleCarbon((v) => !v)}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition ${
                      purpleCarbon ? 'bg-violet-400' : 'bg-zinc-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-zinc-950 transition ${
                        purpleCarbon ? 'translate-x-4.5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </label>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={!selectedTattoo}
                    onClick={() => void handleExportPdf()}
                    className="flex items-center justify-center gap-1.5 rounded-lg bg-sky-400 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-sky-300 disabled:opacity-40"
                    title="Gera PDF A4 em escala real 1:1 com régua de 5 cm e divisão automática de páginas"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>Stencil 1:1 PDF</span>
                  </button>
                  <button
                    type="button"
                    disabled={!selectedTattoo}
                    onClick={() => void handleExportStencilPng()}
                    className="flex items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-950 py-2 text-xs font-medium text-zinc-200 transition hover:border-zinc-500 disabled:opacity-40"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Stencil PNG</span>
                  </button>
                </div>
              </div>
            </section>

            {/* Session Save / Load */}
            <section className="space-y-2 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                  Projeto / Sessões
                </span>
                <span className="text-[10px] text-emerald-400">Auto-save ativo</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    downloadProjectJson(exportProjectData());
                    setStatusMessage('Projeto salvo em .inkspace.json');
                  }}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-950 py-2 text-xs font-medium text-zinc-200 transition hover:border-zinc-500 hover:text-white"
                >
                  <FileDown className="h-3.5 w-3.5" />
                  <span>Salvar .JSON</span>
                </button>
                <button
                  type="button"
                  onClick={() => projectInputRef.current?.click()}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-950 py-2 text-xs font-medium text-zinc-200 transition hover:border-zinc-500 hover:text-white"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>Abrir .JSON</span>
                </button>
              </div>
            </section>
          </>
        )}
      </div>

      <PhotoTattooModal
        open={photoModalOpen}
        onClose={() => setPhotoModalOpen(false)}
        onAdded={(msg) => setStatusMessage(msg)}
      />
    </aside>
  );
}
