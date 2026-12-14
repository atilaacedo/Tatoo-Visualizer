import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useThree, type ThreeEvent } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import {
  GLTFLoader,
  mergeBufferGeometries,
  type OrbitControls as OrbitControlsImpl,
} from 'three-stdlib';
import { AlertTriangle, MousePointerClick, Move, RotateCcw, Upload } from 'lucide-react';
import { useTattooStore, type Vec3Tuple } from '../store/useTattooStore';
import { createProceduralHumanoidGeometry } from '../utils/humanoidGeometry';
import { processTattooImage, readFileAsDataUrl } from '../utils/imageProcessor';
import { SAMPLE_TATTOOS } from '../utils/sampleTattoos';
import {
  computeOverlapMap,
  computeSmoothHitNormal,
  findOverlappingTattoos,
  type OverlapHit,
} from '../utils/tattooProjection';
import { TattooDecal } from './TattooDecal';

export const DRAG_SAMPLE_MIME = 'application/x-inkspace-sample';
export const DRAG_LAYER_MIME = 'application/x-inkspace-layer';

interface CameraPreset {
  id: string;
  label: string;
  position: Vec3Tuple;
  target: Vec3Tuple;
}

const CAMERA_PRESETS: CameraPreset[] = [
  { id: 'front', label: 'Frente', position: [0, 0.16, 2.25], target: [0, 0.05, 0] },
  { id: 'back', label: 'Costas', position: [0, 0.16, -2.25], target: [0, 0.05, 0] },
  { id: 'right', label: 'Lateral D', position: [2.25, 0.16, 0], target: [0, 0.05, 0] },
  { id: 'left', label: 'Lateral E', position: [-2.25, 0.16, 0], target: [0, 0.05, 0] },
];

interface RaycastSurfaceHit {
  point: Vec3Tuple;
  normal: Vec3Tuple;
  worldPoint: THREE.Vector3;
  worldNormal: THREE.Vector3;
}

interface SceneBridge {
  raycastClientPoint: (clientX: number, clientY: number) => RaycastSurfaceHit | null;
}

interface ReticleState {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  isOverlapping: boolean;
  isDropPreview?: boolean;
}

function buildMarkerFromHit(
  worldPoint: THREE.Vector3,
  worldNormal: THREE.Vector3,
  isOverlapping: boolean,
  isDropPreview = false
): ReticleState {
  const pos = worldPoint.clone().addScaledVector(worldNormal, 0.0055);
  const dummy = new THREE.Object3D();
  dummy.position.copy(pos);
  if (Math.abs(worldNormal.y) > 0.985) {
    dummy.up.set(0, 0, 1);
  }
  dummy.lookAt(pos.clone().add(worldNormal));

  return {
    position: pos,
    quaternion: dummy.quaternion.clone(),
    isOverlapping,
    isDropPreview,
  };
}

function normalizeLoadedGeometry(scene: THREE.Object3D): THREE.BufferGeometry | null {
  scene.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];

  scene.traverse((child) => {
    if (child instanceof THREE.Mesh && child.geometry) {
      const cloned = child.geometry.index
        ? child.geometry.toNonIndexed()
        : child.geometry.clone();

      cloned.applyMatrix4(child.matrixWorld);
      if (!cloned.getAttribute('normal')) {
        cloned.computeVertexNormals();
      }
      if (!cloned.getAttribute('uv')) {
        const count = cloned.getAttribute('position').count;
        cloned.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
      }
      for (const key of Object.keys(cloned.attributes)) {
        if (key !== 'position' && key !== 'normal' && key !== 'uv') {
          cloned.deleteAttribute(key);
        }
      }
      parts.push(cloned);
    }
  });

  if (parts.length === 0) return null;

  const merged = mergeBufferGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  if (!merged) return null;

  merged.computeBoundingBox();
  const box = merged.boundingBox;
  if (box) {
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const maxY = Math.max(size.y, 0.001);
    const scaleFactor = 1.76 / maxY;

    const transform = new THREE.Matrix4()
      .makeTranslation(0, -0.88, 0)
      .multiply(new THREE.Matrix4().makeScale(scaleFactor, scaleFactor, scaleFactor))
      .multiply(new THREE.Matrix4().makeTranslation(-center.x, -box.min.y, -center.z));

    merged.applyMatrix4(transform);
  }

  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

interface SceneContentProps {
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
  bridgeRef: React.MutableRefObject<SceneBridge | null>;
  overlapMap: Record<string, OverlapHit[]>;
  dropReticle: ReticleState | null;
  onHoverOverlapsChange: (overlaps: OverlapHit[]) => void;
  onModelError: (message: string | null) => void;
}

function SceneContent({
  controlsRef,
  bridgeRef,
  overlapMap,
  dropReticle,
  onHoverOverlapsChange,
  onModelError,
}: SceneContentProps) {
  const { camera, gl } = useThree();

  const tattoos = useTattooStore((s) => s.tattoos);
  const selectedId = useTattooStore((s) => s.selectedId);
  const skinTone = useTattooStore((s) => s.skinTone);
  const modelUrl = useTattooStore((s) => s.modelUrl);
  const interactionMode = useTattooStore((s) => s.interactionMode);
  const pendingNudge = useTattooStore((s) => s.pendingNudge);
  const placeTattoo = useTattooStore((s) => s.placeTattoo);
  const clearSurfaceNudge = useTattooStore((s) => s.clearSurfaceNudge);

  const [bodyMesh, setBodyMesh] = useState<THREE.Mesh | null>(null);
  const [customGeometry, setCustomGeometry] = useState<THREE.BufferGeometry | null>(null);
  const [hoverMarker, setHoverMarker] = useState<ReticleState | null>(null);

  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);
  const isSlidingRef = useRef(false);

  const selectedTattoo = useMemo(
    () => tattoos.find((item) => item.id === selectedId) ?? null,
    [tattoos, selectedId]
  );

  const proceduralGeometry = useMemo(() => createProceduralHumanoidGeometry(), []);

  useEffect(() => {
    return () => {
      proceduralGeometry.dispose();
    };
  }, [proceduralGeometry]);

  // Expose exact screen-to-body raycaster for DOM drag-and-drop events
  useEffect(() => {
    bridgeRef.current = {
      raycastClientPoint: (clientX: number, clientY: number) => {
        if (!bodyMesh) return null;
        const rect = gl.domElement.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;

        const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
        const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;

        const raycaster = new THREE.Raycaster();
        raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
        bodyMesh.updateMatrixWorld(true);

        const hits = raycaster.intersectObject(bodyMesh, false);
        const hit = hits[0];
        if (!hit || !hit.face) return null;

        const worldNormal = computeSmoothHitNormal(bodyMesh, hit.face, hit.point);
        return {
          point: [hit.point.x, hit.point.y, hit.point.z],
          normal: [worldNormal.x, worldNormal.y, worldNormal.z],
          worldPoint: hit.point.clone(),
          worldNormal,
        };
      },
    };

    return () => {
      bridgeRef.current = null;
    };
  }, [bridgeRef, bodyMesh, camera, gl]);

  useEffect(() => {
    if (!modelUrl) {
      setCustomGeometry((prev) => {
        if (prev) prev.dispose();
        return null;
      });
      onModelError(null);
      return;
    }

    let cancelled = false;
    const loader = new GLTFLoader();

    loader.load(
      modelUrl,
      (gltf) => {
        if (cancelled) return;
        const normalized = normalizeLoadedGeometry(gltf.scene);
        if (!normalized) {
          onModelError('Modelo GLB sem malhas válidas. Usando humanoide procedural.');
          setCustomGeometry(null);
          return;
        }
        onModelError(null);
        setCustomGeometry((prev) => {
          if (prev) prev.dispose();
          return normalized;
        });
      },
      undefined,
      () => {
        if (cancelled) return;
        onModelError('Não foi possível ler o arquivo GLB/GLTF. Usando humanoide procedural.');
        setCustomGeometry(null);
      }
    );

    return () => {
      cancelled = true;
    };
  }, [modelUrl, onModelError]);

  useEffect(() => {
    return () => {
      setCustomGeometry((prev) => {
        if (prev) prev.dispose();
        return null;
      });
    };
  }, []);

  const activeGeometry = customGeometry ?? proceduralGeometry;

  useEffect(() => {
    if (!pendingNudge || !bodyMesh) return;

    const target = tattoos.find((item) => item.id === pendingNudge.tattooId);
    if (!target || !target.placed) {
      clearSurfaceNudge();
      return;
    }

    bodyMesh.updateMatrixWorld(true);
    const pos = new THREE.Vector3(...target.position);
    const normal = new THREE.Vector3(...target.normal).normalize();

    const refUp = Math.abs(normal.y) > 0.95 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
    const tangentRight = new THREE.Vector3().crossVectors(refUp, normal).normalize();
    const tangentUp = new THREE.Vector3().crossVectors(normal, tangentRight).normalize();

    const shifted = pos
      .clone()
      .addScaledVector(tangentRight, pendingNudge.dx)
      .addScaledVector(tangentUp, pendingNudge.dy);

    const rayOrigin = shifted.clone().addScaledVector(normal, 0.25);
    const rayDir = normal.clone().negate();
    const raycaster = new THREE.Raycaster(rayOrigin, rayDir, 0, 0.6);
    const hits = raycaster.intersectObject(bodyMesh, false);

    if (hits.length > 0 && hits[0].face) {
      const hitPoint = hits[0].point;
      const hitNormal = computeSmoothHitNormal(bodyMesh, hits[0].face, hitPoint);
      placeTattoo(
        target.id,
        [hitPoint.x, hitPoint.y, hitPoint.z],
        [hitNormal.x, hitNormal.y, hitNormal.z],
        'body'
      );
    }

    clearSurfaceNudge();
  }, [pendingNudge, bodyMesh, tattoos, placeTattoo, clearSurfaceNudge]);

  const applyHitToSelected = useCallback(
    (event: ThreeEvent<PointerEvent>) => {
      if (!selectedId || !event.face || !bodyMesh) return;
      const worldNormal = computeSmoothHitNormal(bodyMesh, event.face, event.point);
      const { x, y, z } = event.point;
      placeTattoo(selectedId, [x, y, z], [worldNormal.x, worldNormal.y, worldNormal.z], 'body');
    },
    [selectedId, bodyMesh, placeTattoo]
  );

  const updateHoverIndicator = useCallback(
    (event: ThreeEvent<PointerEvent>) => {
      if (!selectedTattoo || !event.face || !bodyMesh) {
        setHoverMarker(null);
        onHoverOverlapsChange([]);
        return;
      }

      const normal = computeSmoothHitNormal(bodyMesh, event.face, event.point);
      const predictedOverlaps = findOverlappingTattoos(
        {
          id: selectedTattoo.id,
          position: [event.point.x, event.point.y, event.point.z],
          normal: [normal.x, normal.y, normal.z],
          scale: selectedTattoo.scale,
          rotation: selectedTattoo.rotation,
          aspectRatio: selectedTattoo.aspectRatio,
        },
        tattoos
      );

      onHoverOverlapsChange(predictedOverlaps);
      setHoverMarker(buildMarkerFromHit(event.point, normal, predictedOverlaps.length > 0));
    },
    [selectedTattoo, bodyMesh, tattoos, onHoverOverlapsChange]
  );

  const handlePointerDown = useCallback(
    (event: ThreeEvent<PointerEvent>) => {
      if (event.button !== 0) return;
      pointerDownPosRef.current = { x: event.clientX, y: event.clientY };

      if (interactionMode === 'slide' && selectedId) {
        event.stopPropagation();
        isSlidingRef.current = true;
        if (controlsRef.current) {
          controlsRef.current.enabled = false;
        }
        applyHitToSelected(event);
      }
    },
    [interactionMode, selectedId, controlsRef, applyHitToSelected]
  );

  const handlePointerMove = useCallback(
    (event: ThreeEvent<PointerEvent>) => {
      updateHoverIndicator(event);
      if (isSlidingRef.current && interactionMode === 'slide' && selectedId) {
        event.stopPropagation();
        applyHitToSelected(event);
      }
    },
    [updateHoverIndicator, interactionMode, selectedId, applyHitToSelected]
  );

  const handlePointerUp = useCallback(
    (event: ThreeEvent<PointerEvent>) => {
      if (isSlidingRef.current) {
        isSlidingRef.current = false;
        if (controlsRef.current) {
          controlsRef.current.enabled = true;
        }
        pointerDownPosRef.current = null;
        return;
      }

      if (event.button !== 0 || !pointerDownPosRef.current) return;

      const dx = event.clientX - pointerDownPosRef.current.x;
      const dy = event.clientY - pointerDownPosRef.current.y;
      const movedDistance = Math.hypot(dx, dy);
      pointerDownPosRef.current = null;

      if (movedDistance < 5 && selectedId) {
        event.stopPropagation();
        applyHitToSelected(event);
      }
    },
    [controlsRef, selectedId, applyHitToSelected]
  );

  const handlePointerOut = useCallback(() => {
    setHoverMarker(null);
    onHoverOverlapsChange([]);
    if (isSlidingRef.current) {
      isSlidingRef.current = false;
      if (controlsRef.current) {
        controlsRef.current.enabled = true;
      }
    }
  }, [controlsRef, onHoverOverlapsChange]);

  useEffect(() => {
    const releaseSlide = () => {
      if (isSlidingRef.current) {
        isSlidingRef.current = false;
        if (controlsRef.current) {
          controlsRef.current.enabled = true;
        }
      }
    };
    window.addEventListener('pointerup', releaseSlide);
    return () => window.removeEventListener('pointerup', releaseSlide);
  }, [controlsRef]);

  const activeReticle = dropReticle ?? (selectedId ? hoverMarker : null);

  return (
    <>
      <color attach="background" args={['#101114']} />

      <ambientLight intensity={0.42} />
      <hemisphereLight args={['#f8fafc', '#27272a', 0.45]} />
      <directionalLight
        position={[2.4, 3.6, 2.8]}
        intensity={1.15}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-bias={-0.0004}
      />
      <directionalLight position={[-2.6, 1.8, -1.8]} intensity={0.55} color="#dbeafe" />
      <directionalLight position={[0, 1.2, -3.0]} intensity={0.4} color="#fef3c7" />

      <Environment resolution={256} frames={1}>
        <Lightformer
          form="rect"
          intensity={1.6}
          position={[0, 3.5, 2]}
          rotation={[Math.PI / 3, 0, 0]}
          scale={[6, 4, 1]}
          color="#ffffff"
        />
        <Lightformer
          form="rect"
          intensity={1.0}
          position={[-4, 1, 1]}
          rotation={[0, Math.PI / 2, 0]}
          scale={[4, 5, 1]}
          color="#e2e8f0"
        />
        <Lightformer
          form="rect"
          intensity={0.9}
          position={[4, 1, -1]}
          rotation={[0, -Math.PI / 2, 0]}
          scale={[4, 5, 1]}
          color="#fff7ed"
        />
      </Environment>

      <mesh
        ref={setBodyMesh}
        name="body"
        geometry={activeGeometry}
        castShadow
        receiveShadow
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerOut={handlePointerOut}
      >
        <meshStandardMaterial
          color={skinTone}
          roughness={0.64}
          metalness={0.02}
          envMapIntensity={0.45}
        />
      </mesh>

      {tattoos.map((tattoo, index) => (
        <TattooDecal
          key={tattoo.id}
          tattoo={tattoo}
          targetMesh={bodyMesh}
          layerIndex={index}
          isSelected={tattoo.id === selectedId}
          hasOverlap={Boolean(overlapMap[tattoo.id]?.length)}
        />
      ))}

      {activeReticle && (
        <group
          position={activeReticle.position}
          quaternion={activeReticle.quaternion}
          renderOrder={110}
        >
          <mesh raycast={() => null}>
            <ringGeometry
              args={[
                activeReticle.isDropPreview ? 0.022 : 0.014,
                activeReticle.isDropPreview ? 0.030 : 0.019,
                32,
              ]}
            />
            <meshBasicMaterial
              color={
                activeReticle.isOverlapping
                  ? '#f59e0b'
                  : activeReticle.isDropPreview
                    ? '#38bdf8'
                    : '#f4f4f5'
              }
              transparent
              opacity={0.9}
              depthTest={false}
              side={THREE.DoubleSide}
              toneMapped={false}
            />
          </mesh>
          {activeReticle.isDropPreview && (
            <mesh raycast={() => null}>
              <circleGeometry args={[0.006, 20]} />
              <meshBasicMaterial
                color={activeReticle.isOverlapping ? '#f59e0b' : '#38bdf8'}
                transparent
                opacity={0.9}
                depthTest={false}
                side={THREE.DoubleSide}
                toneMapped={false}
              />
            </mesh>
          )}
        </group>
      )}

      <ContactShadows
        position={[0, -0.885, 0]}
        opacity={0.45}
        scale={3.6}
        blur={2.4}
        far={2.2}
        color="#000000"
      />

      <OrbitControls
        ref={controlsRef}
        makeDefault
        enableDamping
        dampingFactor={0.07}
        minDistance={0.55}
        maxDistance={4.2}
        target={[0, 0.05, 0]}
      />
    </>
  );
}

export function Canvas3D() {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const bridgeRef = useRef<SceneBridge | null>(null);
  const dragDepthRef = useRef(0);

  const [modelError, setModelError] = useState<string | null>(null);
  const [dropNotice, setDropNotice] = useState<string | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [dropReticle, setDropReticle] = useState<ReticleState | null>(null);
  const [dropOverlaps, setDropOverlaps] = useState<OverlapHit[]>([]);
  const [hoverOverlaps, setHoverOverlaps] = useState<OverlapHit[]>([]);

  const selectedId = useTattooStore((s) => s.selectedId);
  const tattoos = useTattooStore((s) => s.tattoos);
  const interactionMode = useTattooStore((s) => s.interactionMode);
  const uploadRemoveLightBg = useTattooStore((s) => s.uploadRemoveLightBg);
  const uploadThreshold = useTattooStore((s) => s.uploadThreshold);

  const setInteractionMode = useTattooStore((s) => s.setInteractionMode);
  const addTattoo = useTattooStore((s) => s.addTattoo);
  const selectTattoo = useTattooStore((s) => s.selectTattoo);
  const placeTattoo = useTattooStore((s) => s.placeTattoo);

  const overlapMap = useMemo(() => computeOverlapMap(tattoos), [tattoos]);
  const selectedTattoo = tattoos.find((item) => item.id === selectedId) ?? null;
  const selectedOverlaps = selectedTattoo ? (overlapMap[selectedTattoo.id] ?? []) : [];

  useEffect(() => {
    if (!dropNotice) return;
    const timer = window.setTimeout(() => setDropNotice(null), 3500);
    return () => window.clearTimeout(timer);
  }, [dropNotice]);

  const applyCameraPreset = useCallback((preset: CameraPreset) => {
    const controls = controlsRef.current;
    if (!controls) return;
    controls.object.position.set(...preset.position);
    controls.target.set(...preset.target);
    controls.update();
  }, []);

  const handleDragEnter = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDraggingOver(true);
  }, []);

  const handleDragOver = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = e.dataTransfer.types.includes(DRAG_LAYER_MIME)
        ? 'move'
        : 'copy';

      const hit = bridgeRef.current?.raycastClientPoint(e.clientX, e.clientY) ?? null;
      if (!hit) {
        setDropReticle(null);
        setDropOverlaps([]);
        return;
      }

      const draggedLayerId = e.dataTransfer.getData(DRAG_LAYER_MIME);
      const draggedLayer = draggedLayerId
        ? tattoos.find((item) => item.id === draggedLayerId)
        : null;

      const predicted = findOverlappingTattoos(
        {
          id: draggedLayer?.id,
          position: hit.point,
          normal: hit.normal,
          scale: draggedLayer?.scale ?? 0.22,
          rotation: draggedLayer?.rotation ?? 0,
          aspectRatio: draggedLayer?.aspectRatio ?? 1,
        },
        tattoos
      );

      setDropOverlaps(predicted);
      setDropReticle(buildMarkerFromHit(hit.worldPoint, hit.worldNormal, predicted.length > 0, true));
    },
    [tattoos]
  );

  const handleDragLeave = useCallback(() => {
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDraggingOver(false);
      setDropReticle(null);
      setDropOverlaps([]);
    }
  }, []);

  const handleDrop = useCallback(
    async (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      dragDepthRef.current = 0;
      setIsDraggingOver(false);
      setDropReticle(null);
      setDropOverlaps([]);

      const hit = bridgeRef.current?.raycastClientPoint(e.clientX, e.clientY) ?? null;

      // 1. Existing layer dragged onto the 3D body
      const layerId = e.dataTransfer.getData(DRAG_LAYER_MIME);
      if (layerId) {
        if (!hit) {
          setDropNotice('Solte a camada diretamente sobre o corpo 3D para reposicionar.');
          return;
        }
        selectTattoo(layerId);
        placeTattoo(layerId, hit.point, hit.normal, 'body');
        return;
      }

      // 2. Preset flash art dragged from sidebar onto the 3D body
      const sampleId = e.dataTransfer.getData(DRAG_SAMPLE_MIME);
      if (sampleId) {
        const sample = SAMPLE_TATTOOS.find((item) => item.id === sampleId);
        if (!sample) return;

        try {
          const processed = await processTattooImage(sample.svg, {
            removeLightBg: uploadRemoveLightBg,
            threshold: uploadThreshold,
          });
          addTattoo({
            name: sample.name,
            rawUrl: sample.svg,
            processedUrl: processed.processedUrl,
            aspectRatio: processed.aspectRatio,
            removeLightBg: uploadRemoveLightBg,
            threshold: uploadThreshold,
            placed: Boolean(hit),
            meshId: 'body',
            position: hit ? hit.point : sample.defaultPosition,
            normal: hit ? hit.normal : sample.defaultNormal,
            scale: sample.defaultScale,
            rotation: 0,
            opacity: 0.86,
            visible: true,
          });
          if (!hit) {
            setDropNotice(`"${sample.name}" adicionada. Clique no corpo 3D para aplicar.`);
          }
        } catch {
          setDropNotice('Não foi possível aplicar a arte arrastada.');
        }
        return;
      }

      // 3. External image file dragged directly from desktop/file manager onto the 3D body
      const files = e.dataTransfer.files;
      if (files && files.length > 0) {
        const file = files[0];
        const validTypes = ['image/png', 'image/jpeg', 'image/webp'];
        if (!validTypes.includes(file.type)) {
          setDropNotice('Formato inválido. Arraste imagens PNG, JPG ou WEBP.');
          return;
        }

        try {
          const rawUrl = await readFileAsDataUrl(file);
          const processed = await processTattooImage(rawUrl, {
            removeLightBg: uploadRemoveLightBg,
            threshold: uploadThreshold,
          });
          const cleanName = file.name.replace(/\.[^/.]+$/, '').slice(0, 28) || 'Tatuagem';

          addTattoo({
            name: cleanName,
            rawUrl,
            processedUrl: processed.processedUrl,
            aspectRatio: processed.aspectRatio,
            removeLightBg: uploadRemoveLightBg,
            threshold: uploadThreshold,
            placed: Boolean(hit),
            meshId: 'body',
            position: hit ? hit.point : [0, 0.39, 0.1076],
            normal: hit ? hit.normal : [0, 0, 1],
            scale: 0.22,
            rotation: 0,
            opacity: 0.86,
            visible: true,
          });

          if (!hit) {
            setDropNotice(`"${cleanName}" carregada. Clique sobre o corpo 3D para aplicar.`);
          }
        } catch {
          setDropNotice('Falha ao processar a imagem arrastada.');
        }
      }
    },
    [
      addTattoo,
      placeTattoo,
      selectTattoo,
      uploadRemoveLightBg,
      uploadThreshold,
    ]
  );

  // Determine the highest-priority overlap warning to display in HUD
  const liveOverlapWarning = useMemo(() => {
    if (isDraggingOver && dropOverlaps.length > 0) {
      const names = dropOverlaps.map((o) => `"${o.tattooName}"`).join(', ');
      return `Atenção: soltar aqui vai sobrepor ${names}.`;
    }
    if (hoverOverlaps.length > 0) {
      const names = hoverOverlaps.map((o) => `"${o.tattooName}"`).join(', ');
      return `Atenção: aplicar neste ponto vai sobrepor ${names}.`;
    }
    if (selectedTattoo && selectedOverlaps.length > 0) {
      const names = selectedOverlaps.map((o) => `"${o.tattooName}"`).join(', ');
      return `Sobreposição detectada: "${selectedTattoo.name}" está sobrepondo ${names}.`;
    }
    return null;
  }, [isDraggingOver, dropOverlaps, hoverOverlaps, selectedTattoo, selectedOverlaps]);

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={(e) => void handleDrop(e)}
      className={`relative flex-1 h-full w-full overflow-hidden bg-[#101114] transition ${
        isDraggingOver ? 'ring-2 ring-inset ring-sky-400/70' : ''
      }`}
    >
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: [0, 0.16, 2.25], fov: 38, near: 0.05, far: 30 }}
        gl={{ antialias: true, preserveDrawingBuffer: true }}
        className={selectedId ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'}
      >
        <SceneContent
          controlsRef={controlsRef}
          bridgeRef={bridgeRef}
          overlapMap={overlapMap}
          dropReticle={dropReticle}
          onHoverOverlapsChange={setHoverOverlaps}
          onModelError={setModelError}
        />
      </Canvas>

      {/* Top HUD: status hint & interaction mode */}
      <div className="pointer-events-none absolute top-4 left-4 right-4 flex items-start justify-between gap-3">
        <div className="flex flex-col gap-2 max-w-md">
          <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-zinc-800/90 bg-zinc-950/80 px-3 py-2 backdrop-blur-md">
            <div
              className={`h-2 w-2 shrink-0 rounded-full ${
                isDraggingOver ? 'bg-sky-300 animate-pulse' : 'bg-sky-400'
              }`}
            />
            <span className="text-xs text-zinc-200">
              {isDraggingOver
                ? dropReticle
                  ? 'Solte agora para projetar diretamente neste ponto da pele'
                  : 'Arraste sobre o corpo 3D para escolher o ponto de aplicação'
                : selectedTattoo
                  ? selectedTattoo.placed
                    ? interactionMode === 'slide'
                      ? `Arraste na pele para deslizar "${selectedTattoo.name}"`
                      : `Clique no corpo ou arraste uma imagem sobre o modelo`
                    : `Clique em qualquer ponto do corpo para aplicar "${selectedTattoo.name}"`
                  : 'Arraste uma imagem direto para o corpo 3D ou escolha uma arte na barra lateral'}
            </span>
          </div>

          {liveOverlapWarning && (
            <div className="pointer-events-auto flex items-start gap-2 rounded-xl border border-amber-500/60 bg-amber-950/85 px-3 py-2 text-xs text-amber-100 shadow-lg backdrop-blur-md">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span>{liveOverlapWarning}</span>
            </div>
          )}

          {dropNotice && (
            <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-sky-500/40 bg-sky-950/80 px-3 py-2 text-xs text-sky-100 backdrop-blur-md">
              <Upload className="h-3.5 w-3.5 shrink-0 text-sky-400" />
              <span>{dropNotice}</span>
            </div>
          )}

          {modelError && (
            <div className="pointer-events-auto rounded-lg border border-amber-500/40 bg-amber-950/80 px-3 py-2 text-xs text-amber-200 backdrop-blur-md">
              {modelError}
            </div>
          )}
        </div>

        <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-zinc-800/90 bg-zinc-950/80 p-1 backdrop-blur-md">
          <button
            type="button"
            onClick={() => setInteractionMode('orbit')}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
              interactionMode === 'orbit'
                ? 'bg-zinc-100 text-zinc-950'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
            title="Orbitar câmera e clicar para aplicar/reposicionar"
          >
            <MousePointerClick className="h-3.5 w-3.5" />
            <span>Orbitar / Clicar</span>
          </button>
          <button
            type="button"
            onClick={() => setInteractionMode('slide')}
            disabled={!selectedTattoo}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
              interactionMode === 'slide'
                ? 'bg-sky-400 text-zinc-950'
                : 'text-zinc-400 hover:text-zinc-100 disabled:opacity-40 disabled:cursor-not-allowed'
            }`}
            title="Arrastar a tatuagem diretamente sobre a curvatura da pele"
          >
            <Move className="h-3.5 w-3.5" />
            <span>Deslizar na pele</span>
          </button>
        </div>
      </div>

      {/* Bottom HUD: camera view presets */}
      <div className="pointer-events-auto absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-zinc-800/90 bg-zinc-950/80 p-1 backdrop-blur-md">
        {CAMERA_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => applyCameraPreset(preset)}
            className="rounded-lg px-2.5 py-1 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
          >
            {preset.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => applyCameraPreset(CAMERA_PRESETS[0])}
          className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-white"
          title="Resetar câmera"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
