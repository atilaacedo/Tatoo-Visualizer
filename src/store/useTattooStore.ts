import { create } from 'zustand';

export type Vec3Tuple = [number, number, number];
export type InteractionMode = 'orbit' | 'slide';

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

export interface TattooLayer {
  id: string;
  name: string;
  rawUrl: string;
  processedUrl: string;
  aspectRatio: number;
  removeLightBg: boolean;
  threshold: number;
  placed: boolean;
  meshId: string;
  position: Vec3Tuple;
  normal: Vec3Tuple;
  scale: number;
  rotation: number;
  opacity: number;
  visible: boolean;
}

export interface SurfaceNudgeRequest {
  seq: number;
  tattooId: string;
  dx: number;
  dy: number;
}

interface TattooStoreState {
  tattoos: TattooLayer[];
  selectedId: string | null;
  skinTone: string;
  modelUrl: string | null;
  modelName: string;
  uploadRemoveLightBg: boolean;
  uploadThreshold: number;
  interactionMode: InteractionMode;
  pendingNudge: SurfaceNudgeRequest | null;

  addTattoo: (tattoo: Omit<TattooLayer, 'id'>) => string;
  selectTattoo: (id: string | null) => void;
  placeTattoo: (id: string, position: Vec3Tuple, normal: Vec3Tuple, meshId?: string) => void;
  updateTattoo: (id: string, patch: Partial<TattooLayer>) => void;
  removeTattoo: (id: string) => void;
  toggleVisibility: (id: string) => void;
  reorderTattoo: (id: string, direction: 'up' | 'down') => void;
  setSkinTone: (hex: string) => void;
  setCustomModel: (url: string | null, name?: string) => void;
  setUploadStencilConfig: (patch: { removeLightBg?: boolean; threshold?: number }) => void;
  setInteractionMode: (mode: InteractionMode) => void;
  requestSurfaceNudge: (tattooId: string, dx: number, dy: number) => void;
  clearSurfaceNudge: () => void;
}

let nudgeCounter = 0;

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `tat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export const useTattooStore = create<TattooStoreState>((set) => ({
  tattoos: [],
  selectedId: null,
  skinTone: SKIN_TONES[1].hex,
  modelUrl: null,
  modelName: 'Humanoide Procedural',
  uploadRemoveLightBg: true,
  uploadThreshold: 225,
  interactionMode: 'orbit',
  pendingNudge: null,

  addTattoo: (tattoo) => {
    const id = generateId();
    set((state) => ({
      tattoos: [...state.tattoos, { ...tattoo, id }],
      selectedId: id,
    }));
    return id;
  },

  selectTattoo: (id) => set({ selectedId: id }),

  placeTattoo: (id, position, normal, meshId = 'body') =>
    set((state) => ({
      tattoos: state.tattoos.map((item) =>
        item.id === id
          ? { ...item, placed: true, position, normal, meshId }
          : item
      ),
    })),

  updateTattoo: (id, patch) =>
    set((state) => ({
      tattoos: state.tattoos.map((item) =>
        item.id === id ? { ...item, ...patch } : item
      ),
    })),

  removeTattoo: (id) =>
    set((state) => {
      const next = state.tattoos.filter((item) => item.id !== id);
      const nextSelected =
        state.selectedId === id ? (next[next.length - 1]?.id ?? null) : state.selectedId;
      return { tattoos: next, selectedId: nextSelected };
    }),

  toggleVisibility: (id) =>
    set((state) => ({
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
      return { tattoos: copy };
    }),

  setSkinTone: (hex) => set({ skinTone: hex }),

  setCustomModel: (url, name) =>
    set((state) => {
      if (state.modelUrl && state.modelUrl.startsWith('blob:')) {
        URL.revokeObjectURL(state.modelUrl);
      }
      return {
        modelUrl: url,
        modelName: name ?? (url ? 'Modelo GLB' : 'Humanoide Procedural'),
        tattoos: state.tattoos.map((item) => ({ ...item, placed: false })),
      };
    }),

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
}));
