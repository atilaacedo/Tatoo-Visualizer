import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Box,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Layers,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { SKIN_TONES, useTattooStore } from '../store/useTattooStore';
import { processTattooImage, readFileAsDataUrl } from '../utils/imageProcessor';
import { SAMPLE_TATTOOS, type SampleTattoo } from '../utils/sampleTattoos';
import { computeOverlapMap } from '../utils/tattooProjection';
import { DRAG_LAYER_MIME, DRAG_SAMPLE_MIME } from './Canvas3D';

const NUDGE_STEP = 0.015;

export function Sidebar() {
  const tattoos = useTattooStore((s) => s.tattoos);
  const selectedId = useTattooStore((s) => s.selectedId);
  const skinTone = useTattooStore((s) => s.skinTone);
  const modelUrl = useTattooStore((s) => s.modelUrl);
  const modelName = useTattooStore((s) => s.modelName);
  const uploadRemoveLightBg = useTattooStore((s) => s.uploadRemoveLightBg);
  const uploadThreshold = useTattooStore((s) => s.uploadThreshold);

  const addTattoo = useTattooStore((s) => s.addTattoo);
  const selectTattoo = useTattooStore((s) => s.selectTattoo);
  const updateTattoo = useTattooStore((s) => s.updateTattoo);
  const removeTattoo = useTattooStore((s) => s.removeTattoo);
  const toggleVisibility = useTattooStore((s) => s.toggleVisibility);
  const reorderTattoo = useTattooStore((s) => s.reorderTattoo);
  const setSkinTone = useTattooStore((s) => s.setSkinTone);
  const setCustomModel = useTattooStore((s) => s.setCustomModel);
  const setUploadStencilConfig = useTattooStore((s) => s.setUploadStencilConfig);
  const requestSurfaceNudge = useTattooStore((s) => s.requestSurfaceNudge);

  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const modelInputRef = useRef<HTMLInputElement | null>(null);
  const reprocessJobRef = useRef(0);

  const selectedTattoo = tattoos.find((item) => item.id === selectedId) ?? null;
  const overlapMap = useMemo(() => computeOverlapMap(tattoos), [tattoos]);
  const selectedOverlaps = selectedTattoo ? (overlapMap[selectedTattoo.id] ?? []) : [];

  const activeRemoveLightBg = selectedTattoo ? selectedTattoo.removeLightBg : uploadRemoveLightBg;
  const activeThreshold = selectedTattoo ? selectedTattoo.threshold : uploadThreshold;

  const createTattooFromSource = useCallback(
    async (
      rawUrl: string,
      name: string,
      presetPlacement?: {
        position: [number, number, number];
        normal: [number, number, number];
        scale: number;
      }
    ) => {
      setIsProcessing(true);
      setErrorMsg(null);
      try {
        const result = await processTattooImage(rawUrl, {
          removeLightBg: uploadRemoveLightBg,
          threshold: uploadThreshold,
        });

        const autoPlace = Boolean(presetPlacement && !modelUrl);
        addTattoo({
          name,
          rawUrl,
          processedUrl: result.processedUrl,
          aspectRatio: result.aspectRatio,
          removeLightBg: uploadRemoveLightBg,
          threshold: uploadThreshold,
          placed: autoPlace,
          meshId: 'body',
          position: presetPlacement?.position ?? [0, 0.39, 0.1076],
          normal: presetPlacement?.normal ?? [0, 0, 1],
          scale: presetPlacement?.scale ?? 0.22,
          rotation: 0,
          opacity: 0.86,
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
    },
    [setCustomModel]
  );

  const reprocessSelected = useCallback(
    async (tattooId: string, rawUrl: string, removeLightBg: boolean, threshold: number) => {
      const jobId = ++reprocessJobRef.current;
      try {
        const result = await processTattooImage(rawUrl, { removeLightBg, threshold });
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

  const handleToggleRemoveBg = useCallback(() => {
    const nextValue = !activeRemoveLightBg;
    setUploadStencilConfig({ removeLightBg: nextValue });

    if (selectedTattoo) {
      updateTattoo(selectedTattoo.id, { removeLightBg: nextValue });
      void reprocessSelected(
        selectedTattoo.id,
        selectedTattoo.rawUrl,
        nextValue,
        selectedTattoo.threshold
      );
    }
  }, [activeRemoveLightBg, selectedTattoo, setUploadStencilConfig, updateTattoo, reprocessSelected]);

  const handleThresholdChange = useCallback(
    (nextThreshold: number) => {
      setUploadStencilConfig({ threshold: nextThreshold });
      if (selectedTattoo) {
        updateTattoo(selectedTattoo.id, { threshold: nextThreshold });
      }
    },
    [selectedTattoo, setUploadStencilConfig, updateTattoo]
  );

  useEffect(() => {
    if (!selectedTattoo) return;
    const timer = window.setTimeout(() => {
      void reprocessSelected(
        selectedTattoo.id,
        selectedTattoo.rawUrl,
        selectedTattoo.removeLightBg,
        selectedTattoo.threshold
      );
    }, 60);

    return () => window.clearTimeout(timer);
  }, [
    selectedTattoo?.id,
    selectedTattoo?.rawUrl,
    selectedTattoo?.removeLightBg,
    selectedTattoo?.threshold,
    reprocessSelected,
  ]);

  const activeSkinPreset = SKIN_TONES.find((tone) => tone.hex === skinTone) ?? SKIN_TONES[1];
  const orderedLayers = [...tattoos].reverse();

  return (
    <aside className="flex h-full w-72 shrink-0 flex-col border-r border-zinc-800/90 bg-zinc-950 text-zinc-100 select-none lg:w-80">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-zinc-800/80 px-4 py-3.5">
        <div>
          <h1 className="text-sm font-semibold tracking-tight text-white">InkSpace 3D</h1>
          <p className="text-[11px] text-zinc-400">Planejador Espacial de Tatuagens</p>
        </div>

        <div className="flex items-center gap-1.5">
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
          {modelUrl ? (
            <button
              type="button"
              onClick={() => setCustomModel(null)}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300 transition hover:border-zinc-500 hover:text-white"
              title={`Modelo atual: ${modelName}. Clique para voltar ao procedural`}
            >
              Usar Padrão
            </button>
          ) : (
            <button
              type="button"
              onClick={() => modelInputRef.current?.click()}
              className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900/90 px-2 py-1 text-[11px] text-zinc-300 transition hover:border-zinc-600 hover:text-white"
              title="Carregar modelo humanoide externo (.glb / .gltf)"
            >
              <Box className="h-3 w-3" />
              <span>.GLB</span>
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
        {/* Skin Tone Selector */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
              Tom de Pele
            </span>
            <span className="text-xs text-zinc-300">{activeSkinPreset.name}</span>
          </div>
          <div className="grid grid-cols-5 gap-2">
            {SKIN_TONES.map((preset) => {
              const active = preset.hex === skinTone;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setSkinTone(preset.hex)}
                  title={preset.name}
                  className={`group flex flex-col items-center gap-1 rounded-lg p-1 transition ${
                    active ? 'bg-zinc-800/90 ring-1 ring-zinc-300' : 'hover:bg-zinc-900'
                  }`}
                >
                  <span
                    className="h-6 w-full rounded-md border border-white/10 shadow-inner"
                    style={{ backgroundColor: preset.hex }}
                  />
                </button>
              );
            })}
          </div>
        </section>

        {/* Upload & Stencil Preprocessing */}
        <section className="space-y-3 border-t border-zinc-800/70 pt-4">
          <span className="block text-[11px] font-medium uppercase tracking-wider text-zinc-400">
            Upload &amp; Modo Stencil
          </span>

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
            className={`flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed px-3 py-4 text-center transition ${
              isDraggingFile
                ? 'border-sky-400 bg-sky-500/10'
                : 'border-zinc-700 bg-zinc-900/50 hover:border-zinc-500 hover:bg-zinc-900'
            }`}
          >
            <Upload className="h-4 w-4 text-zinc-300" />
            <p className="text-xs font-medium text-zinc-200">
              {isProcessing ? 'Processando imagem...' : 'Enviar arte ou rascunho'}
            </p>
            <p className="text-[11px] text-zinc-500">PNG, JPG ou WEBP — arraste ou clique</p>
          </div>

          {/* Preset Tattoo Flash Gallery */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="flex items-center gap-1 font-medium text-zinc-300">
                <Sparkles className="h-3 w-3 text-sky-400" />
                <span>Artes Padrão para Teste</span>
              </span>
              <span className="text-[10px] text-zinc-500">Clique ou arraste</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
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
                  className="group flex cursor-grab flex-col items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900/70 p-1.5 transition hover:border-sky-400/70 hover:bg-zinc-900 active:cursor-grabbing"
                >
                  <div className="flex h-14 w-full items-center justify-center overflow-hidden rounded-lg bg-white p-1">
                    <img
                      src={sample.svg}
                      alt={sample.name}
                      draggable={false}
                      className="h-full w-full object-contain transition duration-150 group-hover:scale-105"
                    />
                  </div>
                  <span className="w-full truncate text-center text-[10px] font-medium text-zinc-300 group-hover:text-white">
                    {sample.shortName}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {errorMsg && (
            <p className="rounded-lg border border-red-500/30 bg-red-950/50 px-2.5 py-1.5 text-[11px] text-red-300">
              {errorMsg}
            </p>
          )}

          {/* Stencil Filter Controls */}
          <div className="space-y-3 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-3">
            <label className="flex cursor-pointer items-center justify-between gap-2">
              <span className="text-xs text-zinc-200">Remover fundo claro (Modo Decalque)</span>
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
              <div className="space-y-1.5">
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

            {selectedTattoo && (
              <div className="flex items-center gap-3 pt-1">
                <div className="checkerboard-bg flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-zinc-700">
                  <img
                    src={selectedTattoo.processedUrl}
                    alt={selectedTattoo.name}
                    className="h-full w-full object-contain p-1"
                  />
                </div>
                <div className="min-w-0 text-[11px]">
                  <p className="truncate font-medium text-zinc-200">{selectedTattoo.name}</p>
                  <p className="text-zinc-400">
                    {selectedTattoo.removeLightBg
                      ? 'Fundo claro removido (Alpha = 0)'
                      : 'Imagem original preservada'}
                  </p>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Active Tattoo Transform Controls */}
        {selectedTattoo && (
          <section className="space-y-3 border-t border-zinc-800/70 pt-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>Ajustes da Seleção</span>
              </div>
              <span className="text-[11px] text-sky-400">
                {selectedTattoo.placed ? 'Aplicada' : 'Aguardando clique'}
              </span>
            </div>

            <div className="space-y-3.5 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-3">
              {selectedOverlaps.length > 0 && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-950/60 px-2.5 py-2 text-[11px] text-amber-200">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <span>
                    Sobrepõe{' '}
                    <strong>{selectedOverlaps.map((o) => o.tattooName).join(', ')}</strong>.
                  </span>
                </div>
              )}

              {/* Surface Fine Position */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-zinc-400">Posição na superfície</span>
                  <span className="text-zinc-500">ou clique no modelo</span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  <button
                    type="button"
                    disabled={!selectedTattoo.placed}
                    onClick={() => requestSurfaceNudge(selectedTattoo.id, -NUDGE_STEP, 0)}
                    className="flex items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 text-zinc-300 transition hover:border-zinc-600 hover:text-white disabled:opacity-40"
                    title="Mover para a esquerda na pele"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={!selectedTattoo.placed}
                    onClick={() => requestSurfaceNudge(selectedTattoo.id, 0, NUDGE_STEP)}
                    className="flex items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 text-zinc-300 transition hover:border-zinc-600 hover:text-white disabled:opacity-40"
                    title="Mover para cima na pele"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={!selectedTattoo.placed}
                    onClick={() => requestSurfaceNudge(selectedTattoo.id, 0, -NUDGE_STEP)}
                    className="flex items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 text-zinc-300 transition hover:border-zinc-600 hover:text-white disabled:opacity-40"
                    title="Mover para baixo na pele"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={!selectedTattoo.placed}
                    onClick={() => requestSurfaceNudge(selectedTattoo.id, NUDGE_STEP, 0)}
                    className="flex items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 text-zinc-300 transition hover:border-zinc-600 hover:text-white disabled:opacity-40"
                    title="Mover para a direita na pele"
                  >
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Scale */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-zinc-400">Escala / Tamanho</span>
                  <span className="font-mono text-zinc-200">
                    {Math.round(selectedTattoo.scale * 100)} cm
                  </span>
                </div>
                <input
                  type="range"
                  min={0.05}
                  max={0.55}
                  step={0.005}
                  value={selectedTattoo.scale}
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
                    <RotateCw className="h-3 w-3" />
                    <span>Rotação</span>
                  </span>
                  <span className="font-mono text-zinc-200">{selectedTattoo.rotation}°</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={360}
                  step={1}
                  value={selectedTattoo.rotation}
                  onChange={(e) =>
                    updateTattoo(selectedTattoo.id, { rotation: Number(e.target.value) })
                  }
                  className="h-1.5 w-full cursor-pointer rounded-lg bg-zinc-800"
                />
              </div>

              {/* Opacity */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-zinc-400">Opacidade (Tinta)</span>
                  <span className="font-mono text-zinc-200">
                    {Math.round(selectedTattoo.opacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.01}
                  value={selectedTattoo.opacity}
                  onChange={(e) =>
                    updateTattoo(selectedTattoo.id, { opacity: Number(e.target.value) })
                  }
                  className="h-1.5 w-full cursor-pointer rounded-lg bg-zinc-800"
                />
                <div className="flex justify-between text-[10px] text-zinc-500">
                  <span>Cicatrizada</span>
                  <span>Recém-feita</span>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Layers List */}
        <section className="space-y-2.5 border-t border-zinc-800/70 pt-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
              <Layers className="h-3.5 w-3.5" />
              <span>Camadas</span>
            </div>
            <span className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
              {tattoos.length}
            </span>
          </div>

          {orderedLayers.length === 0 ? (
            <div className="rounded-xl border border-zinc-800/60 bg-zinc-900/30 px-3 py-5 text-center text-xs text-zinc-500">
              Nenhuma tatuagem adicionada. Envie uma imagem ou escolha um exemplo acima.
            </div>
          ) : (
            <ul className="space-y-1.5">
              {orderedLayers.map((layer, displayIdx) => {
                const isSelected = layer.id === selectedId;
                const isTop = displayIdx === 0;
                const isBottom = displayIdx === orderedLayers.length - 1;
                const layerOverlaps = overlapMap[layer.id] ?? [];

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
                    className={`flex cursor-pointer items-center gap-2.5 rounded-xl border p-2 transition ${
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
                        <p className="truncate text-xs font-medium text-zinc-100">{layer.name}</p>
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
                            ? `${Math.round(layer.scale * 100)} cm · ${Math.round(
                                layer.opacity * 100
                              )}%`
                            : 'Clique no corpo 3D'}
                      </p>
                    </div>

                    <div
                      className="flex items-center gap-0.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        disabled={isTop}
                        onClick={() => reorderTattoo(layer.id, 'up')}
                        className="rounded p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-white disabled:opacity-30"
                        title="Trazer camada para frente"
                      >
                        <ChevronUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={isBottom}
                        onClick={() => reorderTattoo(layer.id, 'down')}
                        className="rounded p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-white disabled:opacity-30"
                        title="Enviar camada para trás"
                      >
                        <ChevronDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleVisibility(layer.id)}
                        className={`rounded p-1 transition hover:bg-zinc-800 ${
                          layer.visible ? 'text-zinc-300 hover:text-white' : 'text-zinc-600'
                        }`}
                        title={layer.visible ? 'Ocultar camada' : 'Mostrar camada'}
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
      </div>
    </aside>
  );
}
