import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, type ThreeEvent } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { GLTFLoader, mergeBufferGeometries, type OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { MousePointerClick, Move, RotateCcw } from 'lucide-react';
import { useTattooStore, type Vec3Tuple } from '../store/useTattooStore';
import { createProceduralHumanoidGeometry } from '../utils/humanoidGeometry';
import { TattooDecal } from './TattooDecal';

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

function extractWorldNormal(mesh: THREE.Object3D, faceNormal: THREE.Vector3): THREE.Vector3 {
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  return faceNormal.clone().applyMatrix3(normalMatrix).normalize();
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

interface HoverMarkerState {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
}

interface SceneContentProps {
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
  onModelError: (message: string | null) => void;
}

function SceneContent({ controlsRef, onModelError }: SceneContentProps) {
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
  const [hoverMarker, setHoverMarker] = useState<HoverMarkerState | null>(null);

  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);
  const isSlidingRef = useRef(false);

  const proceduralGeometry = useMemo(() => createProceduralHumanoidGeometry(), []);

  useEffect(() => {
    return () => {
      proceduralGeometry.dispose();
    };
  }, [proceduralGeometry]);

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
      const hitNormal = extractWorldNormal(bodyMesh, hits[0].face.normal);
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
      const worldNormal = extractWorldNormal(bodyMesh, event.face.normal);
      const { x, y, z } = event.point;
      placeTattoo(selectedId, [x, y, z], [worldNormal.x, worldNormal.y, worldNormal.z], 'body');
    },
    [selectedId, bodyMesh, placeTattoo]
  );

  const updateHoverIndicator = useCallback(
    (event: ThreeEvent<PointerEvent>) => {
      if (!selectedId || !event.face || !bodyMesh) {
        setHoverMarker(null);
        return;
      }

      const normal = extractWorldNormal(bodyMesh, event.face.normal);
      const pos = event.point.clone().addScaledVector(normal, 0.005);
      const dummy = new THREE.Object3D();
      dummy.position.copy(pos);
      if (Math.abs(normal.y) > 0.99) {
        dummy.up.set(0, 0, 1);
      }
      dummy.lookAt(pos.clone().add(normal));

      setHoverMarker({
        position: pos,
        quaternion: dummy.quaternion.clone(),
      });
    },
    [selectedId, bodyMesh]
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
    if (isSlidingRef.current) {
      isSlidingRef.current = false;
      if (controlsRef.current) {
        controlsRef.current.enabled = true;
      }
    }
  }, [controlsRef]);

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
        />
      ))}

      {hoverMarker && selectedId && (
        <mesh
          position={hoverMarker.position}
          quaternion={hoverMarker.quaternion}
          renderOrder={110}
          raycast={() => null}
        >
          <ringGeometry args={[0.014, 0.019, 32]} />
          <meshBasicMaterial
            color="#f4f4f5"
            transparent
            opacity={0.75}
            depthTest={false}
            side={THREE.DoubleSide}
            toneMapped={false}
          />
        </mesh>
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
  const [modelError, setModelError] = useState<string | null>(null);

  const selectedId = useTattooStore((s) => s.selectedId);
  const tattoos = useTattooStore((s) => s.tattoos);
  const interactionMode = useTattooStore((s) => s.interactionMode);
  const setInteractionMode = useTattooStore((s) => s.setInteractionMode);

  const selectedTattoo = tattoos.find((item) => item.id === selectedId) ?? null;

  const applyCameraPreset = useCallback((preset: CameraPreset) => {
    const controls = controlsRef.current;
    if (!controls) return;
    controls.object.position.set(...preset.position);
    controls.target.set(...preset.target);
    controls.update();
  }, []);

  return (
    <div className="relative flex-1 h-full w-full overflow-hidden bg-[#101114]">
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: [0, 0.16, 2.25], fov: 38, near: 0.05, far: 30 }}
        gl={{ antialias: true, preserveDrawingBuffer: true }}
        className={selectedId ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'}
      >
        <SceneContent controlsRef={controlsRef} onModelError={setModelError} />
      </Canvas>

      {/* Top HUD: status hint & interaction mode */}
      <div className="pointer-events-none absolute top-4 left-4 right-4 flex items-start justify-between gap-3">
        <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-zinc-800/90 bg-zinc-950/80 px-3 py-2 backdrop-blur-md">
          <div className="h-2 w-2 rounded-full bg-sky-400" />
          <span className="text-xs text-zinc-200">
            {selectedTattoo
              ? selectedTattoo.placed
                ? interactionMode === 'slide'
                  ? `Arraste na pele para deslizar "${selectedTattoo.name}"`
                  : `Clique no corpo para reposicionar "${selectedTattoo.name}"`
                : `Clique em qualquer ponto do corpo para aplicar "${selectedTattoo.name}"`
              : 'Envie ou selecione uma arte na barra lateral para projetar no modelo'}
          </span>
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

      {modelError && (
        <div className="absolute top-16 left-4 rounded-lg border border-amber-500/40 bg-amber-950/80 px-3 py-2 text-xs text-amber-200 backdrop-blur-md">
          {modelError}
        </div>
      )}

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
