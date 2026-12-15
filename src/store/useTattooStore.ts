import { create } from 'zustand';

export type Vec3Tuple = [number, number, number];
export type InteractionMode = 'orbit' | 'slide';
export type BodyType = 'masculine' | 'feminine' | 'neutral';
export type ProjectionMode = 'planar' | 'cylindrical';
export type InkMode = 'blackwork' | 'color';

export interface SkinTonePreset {
  id: string;
  name: string;
  hex: string;
}

export const SKIN_TONES: SkinTonePreset[] = [
  { id: 'porcelain', name: 'Porcelana', hex: '#f2d3c2' },
  { id: 'light', name: 'Clara', hex: '#e2b59a' },
  { id: 'medium', name: 'Média', hex: '#c88f69' },
  { id: 'tan', name: 'Morena', hex: '#9b6443' },
  { id: 'deep', name: 'Retinta', hex: '#5b3623' },
];

export interface BodyPartDimensions {
  headNeck: number;
  shoulders: number;
  chest: number;
  waist: number;
  hips: number;
  upperArms: number;
  forearms: number;
  thighs: number;
  calves: number;
}

export const DEFAULT_BODY_PARTS: BodyPartDimensions = {
  headNeck: 1,
  shoulders: 1,
  chest: 1,
  waist: 1,
  hips: 1,
  upperArms: 1,
  forearms: 1,
  thighs: 1,
  calves: 1,
};

export interface BiotypeConfig {
  bodyType: BodyType;
  build: number; // 0 = slim, 0.5 = average, 1 = athletic/broad
  heightCm: number; // real client height in cm (150..205)
  parts: BodyPartDimensions;
}

export interface TattooLayer {
  id: string;
  name: string;
  rawUrl: string;
  processedUrl: string;
  aspectRatio: number;
  removeLightBg: boolean;
  threshold: number;
  contrast: number; // 0.6 .. 1.8
  curveWarp: number; // -0.35 .. +0.35
  flipX: boolean;
  flipY: boolean;
  projectionMode: ProjectionMode;
  inkMode: InkMode;
  healed: number; // 0 = fresh, 1 = healed 3-5 yrs
  isExisting: boolean;
  placed: boolean;
  meshId: string;
  position: Vec3Tuple;
  normal: Vec3Tuple;
  scale: number; // meters on base 1.76m model
  rotation: number; // 0..360 deg
  opacity: number; // 0.1..1
  visible: boolean;
}

export interface SurfaceNudgeRequest {
  seq: number;
  tattooId: string;
  dx: number;
  dy: number;
}

export interface MirrorOppositeRequest {
  seq: number;
  tattooId: string;
}

export interface StudioProjectFile {
  version: 2;
  savedAt: string;
  clientName: string;
  sessionNotes: string;
  skinTone: string;
  biotype: BiotypeConfig;
  tattoos: TattooLayer[];
}

const MAX_HISTORY = 35;
const BASE_MODEL_HEIGHT_CM = 176;

export function getTattooRealDimensionsCm(
  tattoo: Pick<TattooLayer, 'scale' | 'aspectRatio'>,
  heightCm: number
): { widthCm: number; heightCm: number } {
  const aspect = tattoo.aspectRatio > 0 ? tattoo.aspectRatio : 1;
  const heightRatio = heightCm / BASE_MODEL_HEIGHT_CM;
  const maxDimCm = tattoo.scale * 100 * heightRatio;
  if (aspect >= 1) {
    return {
      widthCm: Number(maxDimCm.toFixed(1)),
      heightCm: Number((maxDimCm / aspect).toFixed(1)),
    };
  }
  return {
    widthCm: Number((maxDimCm * aspect).toFixed(1)),
    heightCm: Number(maxDimCm.toFixed(1)),
  };
}

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `tat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function cloneTattoos(tattoos: TattooLayer[]): TattooLayer[] {
  return tattoos.map((item) => ({
    ...item,
    position: [...item.position] as Vec3Tuple,
    normal: [...item.normal] as Vec3Tuple,
  }));
}

interface TattooStoreState {
  tattoos: TattooLayer[];
  selectedId: string | null;
  historyPast: TattooLayer[][];
  historyFuture: TattooLayer[][];

  skinTone: string;
  biotype: BiotypeConfig;
  modelUrl: string | null;
  modelName: string;

  clientName: string;
  sessionNotes: string;

  uploadRemoveLightBg: boolean;
  uploadThreshold: number;
  interactionMode: InteractionMode;

  pendingNudge: SurfaceNudgeRequest | null;
  pendingMirror: MirrorOppositeRequest | null;

  addTattoo: (tattoo: Omit<TattooLayer, 'id'>) => string;
  selectTattoo: (id: string | null) => void;
  placeTattoo: (
    id: string,
    position: Vec3Tuple,
    normal: Vec3Tuple,
    meshId?: string,
    recordHistory?: boolean
  ) => void;
  updateTattoo: (id: string, patch: Partial<TattooLayer>, recordHistory?: boolean) => void;
  duplicateTattoo: (id: string) => string | null;
  removeTattoo: (id: string) => void;
  toggleVisibility: (id: string) => void;
  reorderTattoo: (id: string, direction: 'up' | 'down') => void;

  commitHistorySnapshot: () => void;
  undo: () => void;
  redo: () => void;

  setSkinTone: (hex: string) => void;
  setBiotype: (patch: Partial<BiotypeConfig>) => void;
  setBodyPartScale: (part: keyof BodyPartDimensions, value: number) => void;
  resetBodyParts: () => void;
  setCustomModel: (url: string | null, name?: string) => void;
  setClientInfo: (patch: { clientName?: string; sessionNotes?: string }) => void;
  setUploadStencilConfig: (patch: { removeLightBg?: boolean; threshold?: number }) => void;
  setInteractionMode: (mode: InteractionMode) => void;

  requestSurfaceNudge: (tattooId: string, dx: number, dy: number) => void;
  clearSurfaceNudge: () => void;
  requestMirrorOpposite: (tattooId: string) => void;
  clearMirrorOpposite: () => void;

  exportProjectData: () => StudioProjectFile;
  loadProjectData: (project: StudioProjectFile) => void;
}

let nudgeCounter = 0;
let mirrorCounter = 0;

function pushHistory(past: TattooLayer[][], current: TattooLayer[]): TattooLayer[][] {
  const next = [...past, cloneTattoos(current)];
  return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next;
}

export const useTattooStore = create<TattooStoreState>((set, get) => ({
  tattoos: [],
  selectedId: null,
  historyPast: [],
  historyFuture: [],

  skinTone: SKIN_TONES[1].hex,
  biotype: {
    bodyType: 'neutral',
    build: 0.5,
    heightCm: 175,
    parts: { ...DEFAULT_BODY_PARTS },
  },
  modelUrl: null,
  modelName: 'Humanoide Anatômico',

  clientName: '',
  sessionNotes: '',

  uploadRemoveLightBg: true,
  uploadThreshold: 225,
  interactionMode: 'orbit',

  pendingNudge: null,
  pendingMirror: null,

  addTattoo: (tattoo) => {
    const id = generateId();
    set((state) => ({
      historyPast: pushHistory(state.historyPast, state.tattoos),
      historyFuture: [],
      tattoos: [...state.tattoos, { ...tattoo, id }],
      selectedId: id,
    }));
    return id;
  },

  selectTattoo: (id) => set({ selectedId: id }),

  placeTattoo: (id, position, normal, meshId = 'body', recordHistory = true) =>
    set((state) => ({
      historyPast: recordHistory ? pushHistory(state.historyPast, state.tattoos) : state.historyPast,
      historyFuture: recordHistory ? [] : state.historyFuture,
      tattoos: state.tattoos.map((item) =>
        item.id === id ? { ...item, placed: true, position, normal, meshId } : item
      ),
    })),

  updateTattoo: (id, patch, recordHistory = false) =>
    set((state) => ({
      historyPast: recordHistory ? pushHistory(state.historyPast, state.tattoos) : state.historyPast,
      historyFuture: recordHistory ? [] : state.historyFuture,
      tattoos: state.tattoos.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    })),

  duplicateTattoo: (id) => {
    const source = get().tattoos.find((item) => item.id === id);
    if (!source) return null;
    const newId = generateId();
    const copy: TattooLayer = {
      ...source,
      id: newId,
      name: `${source.name} (cópia)`.slice(0, 32),
      position: [source.position[0] + 0.03, source.position[1] - 0.03, source.position[2]],
      normal: [...source.normal] as Vec3Tuple,
    };
    set((state) => ({
      historyPast: pushHistory(state.historyPast, state.tattoos),
      historyFuture: [],
      tattoos: [...state.tattoos, copy],
      selectedId: newId,
    }));
    return newId;
  },

  removeTattoo: (id) =>
    set((state) => {
      const next = state.tattoos.filter((item) => item.id !== id);
      const nextSelected =
        state.selectedId === id ? (next[next.length - 1]?.id ?? null) : state.selectedId;
      return {
        historyPast: pushHistory(state.historyPast, state.tattoos),
        historyFuture: [],
        tattoos: next,
        selectedId: nextSelected,
      };
    }),

  toggleVisibility: (id) =>
    set((state) => ({
      historyPast: pushHistory(state.historyPast, state.tattoos),
      historyFuture: [],
      tattoos: state.tattoos.map((item) =>
        item.id === id ? { ...item, visible: !item.visible } : item
      ),
    })),

  reorderTattoo: (id, direction) =>
    set((state) => {
      const index = state.tattoos.findIndex((item) => item.id === id);
      if (index === -1) return state;
      const targetIndex = direction === 'up' ? index + 1 : index - 1;
      if (targetIndex < 0 || targetIndex >= state.tattoos.length) return state;
      const copy = [...state.tattoos];
      const [moved] = copy.splice(index, 1);
      copy.splice(targetIndex, 0, moved);
      return {
        historyPast: pushHistory(state.historyPast, state.tattoos),
        historyFuture: [],
        tattoos: copy,
      };
    }),

  commitHistorySnapshot: () =>
    set((state) => ({
      historyPast: pushHistory(state.historyPast, state.tattoos),
      historyFuture: [],
    })),

  undo: () =>
    set((state) => {
      if (state.historyPast.length === 0) return state;
      const previous = state.historyPast[state.historyPast.length - 1];
      const nextPast = state.historyPast.slice(0, -1);
      const nextFuture = [cloneTattoos(state.tattoos), ...state.historyFuture].slice(
        0,
        MAX_HISTORY
      );
      const validSelection = previous.some((t) => t.id === state.selectedId)
        ? state.selectedId
        : (previous[previous.length - 1]?.id ?? null);
      return {
        tattoos: cloneTattoos(previous),
        selectedId: validSelection,
        historyPast: nextPast,
        historyFuture: nextFuture,
      };
    }),

  redo: () =>
    set((state) => {
      if (state.historyFuture.length === 0) return state;
      const nextState = state.historyFuture[0];
      const nextFuture = state.historyFuture.slice(1);
      const nextPast = pushHistory(state.historyPast, state.tattoos);
      const validSelection = nextState.some((t) => t.id === state.selectedId)
        ? state.selectedId
        : (nextState[nextState.length - 1]?.id ?? null);
      return {
        tattoos: cloneTattoos(nextState),
        selectedId: validSelection,
        historyPast: nextPast,
        historyFuture: nextFuture,
      };
    }),

  setSkinTone: (hex) => set({ skinTone: hex }),

  setBiotype: (patch) =>
    set((state) => ({
      biotype: {
        ...state.biotype,
        ...patch,
        parts: patch.parts ? { ...state.biotype.parts, ...patch.parts } : state.biotype.parts,
      },
    })),

  setBodyPartScale: (part, value) =>
    set((state) => ({
      biotype: {
        ...state.biotype,
        parts: {
          ...state.biotype.parts,
          [part]: Math.max(0.72, Math.min(1.38, value)),
        },
      },
    })),

  resetBodyParts: () =>
    set((state) => ({
      biotype: {
        ...state.biotype,
        parts: { ...DEFAULT_BODY_PARTS },
      },
    })),

  setCustomModel: (url, name) =>
    set((state) => {
      if (state.modelUrl && state.modelUrl.startsWith('blob:')) {
        URL.revokeObjectURL(state.modelUrl);
      }
      return {
        modelUrl: url,
        modelName: name ?? (url ? 'Modelo GLB' : 'Humanoide Anatômico'),
        tattoos: state.tattoos.map((item) => ({ ...item, placed: false })),
      };
    }),

  setClientInfo: (patch) =>
    set((state) => ({
      clientName: patch.clientName ?? state.clientName,
      sessionNotes: patch.sessionNotes ?? state.sessionNotes,
    })),

  setUploadStencilConfig: (patch) =>
    set((state) => ({
      uploadRemoveLightBg: patch.removeLightBg ?? state.uploadRemoveLightBg,
      uploadThreshold: patch.threshold ?? state.uploadThreshold,
    })),

  setInteractionMode: (mode) => set({ interactionMode: mode }),

  requestSurfaceNudge: (tattooId, dx, dy) =>
    set({
      pendingNudge: {
        seq: ++nudgeCounter,
        tattooId,
        dx,
        dy,
      },
    }),

  clearSurfaceNudge: () => set({ pendingNudge: null }),

  requestMirrorOpposite: (tattooId) =>
    set({
      pendingMirror: {
        seq: ++mirrorCounter,
        tattooId,
      },
    }),

  clearMirrorOpposite: () => set({ pendingMirror: null }),

  exportProjectData: () => {
    const state = get();
    return {
      version: 2,
      savedAt: new Date().toISOString(),
      clientName: state.clientName,
      sessionNotes: state.sessionNotes,
      skinTone: state.skinTone,
      biotype: {
        ...state.biotype,
        parts: { ...state.biotype.parts },
      },
      tattoos: cloneTattoos(state.tattoos),
    };
  },

  loadProjectData: (project) =>
    set((state) => ({
      historyPast: pushHistory(state.historyPast, state.tattoos),
      historyFuture: [],
      clientName: project.clientName ?? '',
      sessionNotes: project.sessionNotes ?? '',
      skinTone: project.skinTone ?? SKIN_TONES[1].hex,
      biotype: {
        bodyType: project.biotype?.bodyType ?? 'neutral',
        build: typeof project.biotype?.build === 'number' ? project.biotype.build : 0.5,
        heightCm: typeof project.biotype?.heightCm === 'number' ? project.biotype.heightCm : 175,
        parts: {
          ...DEFAULT_BODY_PARTS,
          ...(project.biotype?.parts ?? {}),
        },
      },
      tattoos: Array.isArray(project.tattoos)
        ? project.tattoos.map((t) => ({
            ...t,
            contrast: t.contrast ?? 1,
            curveWarp: t.curveWarp ?? 0,
            flipX: Boolean(t.flipX),
            flipY: Boolean(t.flipY),
            projectionMode: t.projectionMode ?? 'planar',
            inkMode: t.inkMode ?? 'blackwork',
            healed: typeof t.healed === 'number' ? t.healed : 0,
            isExisting: Boolean(t.isExisting),
          }))
        : [],
      selectedId: project.tattoos?.[project.tattoos.length - 1]?.id ?? null,
    })),
}));
