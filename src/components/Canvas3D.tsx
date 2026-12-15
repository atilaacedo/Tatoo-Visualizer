import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import {
  GLTFLoader,
  mergeBufferGeometries,
  type OrbitControls as OrbitControlsImpl,
} from 'three-stdlib';
import {
  AlertTriangle,
  Camera,
  Copy,
  Crosshair,
  FlipHorizontal2,
  Minus,
  MousePointerClick,
  Move,
  PanelLeft,
  Plus,
  Redo2,
  RotateCcw,
  RotateCw,
  Trash2,
  Undo2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  getTattooRealDimensionsCm,
  useTattooStore,
  type Vec3Tuple,
} from '../store/useTattooStore';
import { createProceduralHumanoidGeometry } from '../utils/humanoidGeometry';
import { processTattooImage, readFileAsDataUrl } from '../utils/imageProcessor';
import { SAMPLE_TATTOOS } from '../utils/sampleTattoos';
import { createSkinNormalMap } from '../utils/skinTexture';
import { exportApprovalSheetPng, type AngleCapture } from '../utils/studioExports';
import {
  computeOverlapMap,
  computeSmoothHitNormal,
  computeSurfaceFrame,
  findOverlappingTattoos,
  findTattooAtSurfacePoint,
  type OverlapHit,
} from '../utils/tattooProjection';
import { TattooDecal, type GizmoHandleType } from './TattooDecal';

export const DRAG_SAMPLE_MIME = 'application/x-inkspace-sample';
export const DRAG_LAYER_MIME = 'application/x-inkspace-layer';

interface CameraPreset {
  id: string;
  label: string;
  position: Vec3Tuple;
  target: Vec3Tuple;
}

const CAMERA_PRESETS: CameraPreset[] = [
  { id: 'front', label: 'Frente', position: [0, 0.14, 2.22], target: [0, 0.03, 0] },
  { id: 'back', label: 'Costas', position: [0, 0.14, -2.22], target: [0, 0.03, 0] },
  { id: 'chest', label: 'Peito', position: [0, 0.42, 0.88], target: [0, 0.36, 0.05] },
  { id: 'arm-r', label: 'Braço D', position: [0.92, 0.34, 0.40], target: [0.24, 0.30, 0] },
  { id: 'forearm-r', label: 'Antebraço D', position: [0.74, 0.10, 0.60], target: [0.30, 0.07, 0.02] },
  { id: 'forearm-l', label: 'Antebraço E', position: [-0.74, 0.10, 0.60], target: [-0.30, 0.07, 0.02] },
  { id: 'ribs', label: 'Costela', position: [0.88, 0.28, 0.32], target: [0.06, 0.28, 0] },
  { id: 'thigh', label: 'Coxa', position: [0.34, -0.18, 0.94], target: [0.08, -0.22, 0.02] },
  { id: 'calf', label: 'Panturrilha', position: [0.24, -0.58, -0.88], target: [0.10, -0.60, -0.02] },
  { id: 'neck', label: 'Pescoço', position: [0.34, 0.66, 0.66], target: [0, 0.62, 0] },
];

const APPROVAL_ANGLES: ReadonlyArray<{ label: string; position: Vec3Tuple; target: Vec3Tuple }> = [
  { label: 'Frente', position: [0, 0.14, 2.15], target: [0, 0.04, 0] },
  { label: 'Costas', position: [0, 0.14, -2.15], target: [0, 0.04, 0] },
  { label: 'Lateral D', position: [2.15, 0.14, 0], target: [0, 0.04, 0] },
  { label: 'Lateral E', position: [-2.15, 0.14, 0], target: [0, 0.04, 0] },
];

interface RaycastSurfaceHit {
  point: Vec3Tuple;
  normal: Vec3Tuple;
  worldPoint: THREE.Vector3;
  worldNormal: THREE.Vector3;
}

export interface CanvasCaptureBridge {
  captureApprovalAngles: () => AngleCapture[];
}

interface CameraGoal {
  position: THREE.Vector3;
  target: THREE.Vector3;
}

interface SceneBridge {
  raycastClientPoint: (clientX: number, clientY: number) => RaycastSurfaceHit | null;
  captureApprovalAngles: () => AngleCapture[];
  flyTo: (position: Vec3Tuple, target: Vec3Tuple) => void;
  orbitStep: (deltaAzimuthRad: number) => void;
  zoomStep: (factor: number) => void;
}

interface ReticleState {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  isOverlapping: boolean;
  isDropPreview?: boolean;
}

interface ActiveGizmoSession {
  tattooId: string;
  handle: GizmoHandleType;
  plane: THREE.Plane;
  center: THREE.Vector3;
  baseRight: THREE.Vector3;
  baseUp: THREE.Vector3;
  startScale: number;
  startDist: number;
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
  onHoveredTattooChange: (name: string | null) => void;
  onDraggingModeChange: (mode: 'move' | 'rotate' | 'scale' | null) => void;
  onModelError: (message: string | null) => void;
}

function SceneContent({
  controlsRef,
  bridgeRef,
  overlapMap,
  dropReticle,
  onHoverOverlapsChange,
  onHoveredTattooChange,
  onDraggingModeChange,
  onModelError,
}: SceneContentProps) {
  const { camera, gl, scene } = useThree();

  const tattoos = useTattooStore((s) => s.tattoos);
  const selectedId = useTattooStore((s) => s.selectedId);
  const skinTone = useTattooStore((s) => s.skinTone);
  const biotype = useTattooStore((s) => s.biotype);
  const modelUrl = useTattooStore((s) => s.modelUrl);
  const interactionMode = useTattooStore((s) => s.interactionMode);
  const pendingNudge = useTattooStore((s) => s.pendingNudge);
  const pendingMirror = useTattooStore((s) => s.pendingMirror);
  const placeTattoo = useTattooStore((s) => s.placeTattoo);
  const updateTattoo = useTattooStore((s) => s.updateTattoo);
  const addTattoo = useTattooStore((s) => s.addTattoo);
  const selectTattoo = useTattooStore((s) => s.selectTattoo);
  const commitHistorySnapshot = useTattooStore((s) => s.commitHistorySnapshot);
  const clearSurfaceNudge = useTattooStore((s) => s.clearSurfaceNudge);
  const clearMirrorOpposite = useTattooStore((s) => s.clearMirrorOpposite);

  const [bodyMesh, setBodyMesh] = useState<THREE.Mesh | null>(null);
  const [customGeometry, setCustomGeometry] = useState<THREE.BufferGeometry | null>(null);
  const [hoverMarker, setHoverMarker] = useState<ReticleState | null>(null);
  const [debouncedBiotype, setDebouncedBiotype] = useState(biotype);
  const [hideGizmos, setHideGizmos] = useState(false);

  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);
  const draggingTattooIdRef = useRef<string | null>(null);
  const dragMovedRef = useRef(false);
  const gizmoSessionRef = useRef<ActiveGizmoSession | null>(null);
  const cameraGoalRef = useRef<CameraGoal | null>(null);

  const selectedTattoo = useMemo(
    () => tattoos.find((item) => item.id === selectedId) ?? null,
    [tattoos, selectedId]
  );

  // Smooth camera animation loop
  useFrame((_, delta) => {
    const goal = cameraGoalRef.current;
    const controls = controlsRef.current;
    if (!goal || !controls) return;

    const alpha = 1 - Math.exp(-delta * 10);
    camera.position.lerp(goal.position, alpha);
    controls.target.lerp(goal.target, alpha);
    controls.update();

    if (
      camera.position.distanceToSquared(goal.position) < 0.0001 &&
      controls.target.distanceToSquared(goal.target) < 0.0001
    ) {
      camera.position.copy(goal.position);
      controls.target.copy(goal.target);
      controls.update();
      cameraGoalRef.current = null;
    }
  });

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedBiotype(biotype);
    }, 65);
    return () => window.clearTimeout(timer);
  }, [biotype]);

  const proceduralGeometry = useMemo(
    () =>
      createProceduralHumanoidGeometry({
        bodyType: debouncedBiotype.bodyType,
        build: debouncedBiotype.build,
        parts: debouncedBiotype.parts,
      }),
    [debouncedBiotype]
  );

  useEffect(() => {
    return () => {
      proceduralGeometry.dispose();
    };
  }, [proceduralGeometry]);

  const skinNormalMap = useMemo(() => createSkinNormalMap(), []);
  const skinNormalScale = useMemo(() => new THREE.Vector2(0.22, 0.22), []);
  useEffect(() => {
    return () => {
      skinNormalMap.dispose();
    };
  }, [skinNormalMap]);

  // Expose raycaster, smooth camera flight, zoom/orbit steps & clean multi-angle capture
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
      flyTo: (position: Vec3Tuple, target: Vec3Tuple) => {
        cameraGoalRef.current = {
          position: new THREE.Vector3(...position),
          target: new THREE.Vector3(...target),
        };
      },
      orbitStep: (deltaAzimuthRad: number) => {
        const controls = controlsRef.current;
        const target = controls ? controls.target.clone() : new THREE.Vector3(0, 0.04, 0);
        const offset = camera.position.clone().sub(target);
        offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), deltaAzimuthRad);
        cameraGoalRef.current = {
          position: target.clone().add(offset),
          target,
        };
      },
      zoomStep: (factor: number) => {
        const controls = controlsRef.current;
        const target = controls ? controls.target.clone() : new THREE.Vector3(0, 0.04, 0);
        const offset = camera.position.clone().sub(target);
        const nextLen = Math.max(0.45, Math.min(4.0, offset.length() * factor));
        offset.setLength(nextLen);
        cameraGoalRef.current = {
          position: target.clone().add(offset),
          target,
        };
      },
      captureApprovalAngles: () => {
        setHideGizmos(true);
        const controls = controlsRef.current;
        const savedPos = camera.position.clone();
        const savedTarget = controls ? controls.target.clone() : new THREE.Vector3(0, 0.04, 0);
        const captures: AngleCapture[] = [];

        // Temporarily hide gizmo meshes during synchronous offscreen snapshot
        const hiddenObjs: THREE.Object3D[] = [];
        scene.traverse((obj) => {
          if (obj.renderOrder >= 100 && obj.visible) {
            obj.visible = false;
            hiddenObjs.push(obj);
          }
        });

        for (const angle of APPROVAL_ANGLES) {
          camera.position.set(...angle.position);
          camera.lookAt(...angle.target);
          camera.updateMatrixWorld(true);
          gl.render(scene, camera);
          captures.push({
            label: angle.label,
            dataUrl: gl.domElement.toDataURL('image/png'),
          });
        }

        hiddenObjs.forEach((obj) => {
          obj.visible = true;
        });
        setHideGizmos(false);

        camera.position.copy(savedPos);
        if (controls) {
          controls.target.copy(savedTarget);
          controls.update();
        } else {
          camera.lookAt(savedTarget);
        }
        gl.render(scene, camera);

        return captures;
      },
    };

    return () => {
      bridgeRef.current = null;
    };
  }, [bridgeRef, bodyMesh, camera, controlsRef, gl, scene]);

  // Interactive 3D Gizmo Dragging (Rotate & Scale handles on body)
  const handleStartGizmo = useCallback(
    (tattooId: string, handle: GizmoHandleType, event: ThreeEvent<PointerEvent>) => {
      const target = tattoos.find((item) => item.id === tattooId);
      if (!target || !target.placed) return;

      const baseFrame = computeSurfaceFrame(target.position, target.normal, 0);
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
        baseFrame.normal,
        baseFrame.position
      );

      const startPoint = new THREE.Vector3();
      event.ray.intersectPlane(plane, startPoint);
      const startDist = Math.max(0.025, startPoint.distanceTo(baseFrame.position));

      commitHistorySnapshot();
      gizmoSessionRef.current = {
        tattooId,
        handle,
        plane,
        center: baseFrame.position,
        baseRight: baseFrame.right,
        baseUp: baseFrame.up,
        startScale: target.scale,
        startDist,
      };
      onDraggingModeChange(handle);
      if (controlsRef.current) {
        controlsRef.current.enabled = false;
      }
    },
    [tattoos, commitHistorySnapshot, onDraggingModeChange, controlsRef]
  );

  useEffect(() => {
    const onWindowPointerMove = (e: PointerEvent) => {
      const session = gizmoSessionRef.current;
      if (!session) return;

      const rect = gl.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ndcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);

      const hitPoint = new THREE.Vector3();
      if (!raycaster.ray.intersectPlane(session.plane, hitPoint)) return;

      const delta = hitPoint.clone().sub(session.center);

      if (session.handle === 'rotate') {
        const localX = delta.dot(session.baseRight);
        const localY = delta.dot(session.baseUp);
        if (Math.hypot(localX, localY) < 0.008) return;
        const deg = Math.round((THREE.MathUtils.radToDeg(Math.atan2(-localX, localY)) + 360) % 360);
        updateTattoo(session.tattooId, { rotation: deg });
      } else if (session.handle === 'scale') {
        const dist = Math.max(0.015, delta.length());
        const nextScale = Math.max(
          0.05,
          Math.min(0.58, Number((session.startScale * (dist / session.startDist)).toFixed(3)))
        );
        updateTattoo(session.tattooId, { scale: nextScale });
      }
    };

    const onWindowPointerUp = () => {
      if (gizmoSessionRef.current) {
        gizmoSessionRef.current = null;
        onDraggingModeChange(null);
        document.body.style.cursor = '';
        if (controlsRef.current) {
          controlsRef.current.enabled = true;
        }
      }
    };

    window.addEventListener('pointermove', onWindowPointerMove);
    window.addEventListener('pointerup', onWindowPointerUp);
    return () => {
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onWindowPointerUp);
    };
  }, [camera, gl, updateTattoo, onDraggingModeChange, controlsRef]);

  // Custom GLB Loader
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
          onModelError('Modelo GLB sem malhas válidas. Usando humanoide anatômico.');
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
        onModelError('Não foi possível ler o arquivo GLB/GLTF. Usando humanoide anatômico.');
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

  // Fine surface nudge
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
    const hit = raycaster.intersectObject(bodyMesh, false)[0];

    if (hit && hit.face) {
      const hitPoint = hit.point;
      const hitNormal = computeSmoothHitNormal(bodyMesh, hit.face, hitPoint);
      placeTattoo(
        target.id,
        [hitPoint.x, hitPoint.y, hitPoint.z],
        [hitNormal.x, hitNormal.y, hitNormal.z],
        'body',
        true
      );
    }

    clearSurfaceNudge();
  }, [pendingNudge, bodyMesh, tattoos, placeTattoo, clearSurfaceNudge]);

  // Symmetric mirror to opposite body side
  useEffect(() => {
    if (!pendingMirror || !bodyMesh) return;

    const source = tattoos.find((item) => item.id === pendingMirror.tattooId);
    clearMirrorOpposite();
    if (!source || !source.placed) return;

    const mirroredPos = new THREE.Vector3(
      -source.position[0],
      source.position[1],
      source.position[2]
    );
    const mirroredNorm = new THREE.Vector3(
      -source.normal[0],
      source.normal[1],
      source.normal[2]
    ).normalize();

    bodyMesh.updateMatrixWorld(true);
    const raycaster = new THREE.Raycaster(
      mirroredPos.clone().addScaledVector(mirroredNorm, 0.28),
      mirroredNorm.clone().negate(),
      0,
      0.65
    );
    const hit = raycaster.intersectObject(bodyMesh, false)[0];
    const finalPoint: Vec3Tuple = hit
      ? [hit.point.x, hit.point.y, hit.point.z]
      : [mirroredPos.x, mirroredPos.y, mirroredPos.z];
    const finalNorm: Vec3Tuple =
      hit && hit.face
        ? (() => {
            const n = computeSmoothHitNormal(bodyMesh, hit.face, hit.point);
            return [n.x, n.y, n.z] as Vec3Tuple;
          })()
        : [mirroredNorm.x, mirroredNorm.y, mirroredNorm.z];

    const nextFlipX = !source.flipX;
    void processTattooImage(source.rawUrl, {
      removeLightBg: source.removeLightBg,
      threshold: source.threshold,
      contrast: source.contrast,
      curveWarp: source.curveWarp,
      flipX: nextFlipX,
      flipY: source.flipY,
      healed: source.healed,
    }).then((processed) => {
      addTattoo({
        ...source,
        name: `${source.name} (sim.)`.slice(0, 32),
        processedUrl: processed.processedUrl,
        aspectRatio: processed.aspectRatio,
        flipX: nextFlipX,
        position: finalPoint,
        normal: finalNorm,
        rotation: (360 - source.rotation) % 360,
        placed: true,
      });
    });
  }, [pendingMirror, bodyMesh, tattoos, addTattoo, clearMirrorOpposite]);

  const applyHitToTattoo = useCallback(
    (tattooId: string, event: ThreeEvent<PointerEvent>, recordHistory: boolean) => {
      if (!event.face || !bodyMesh) return;
      const worldNormal = computeSmoothHitNormal(bodyMesh, event.face, event.point);
      const { x, y, z } = event.point;
      placeTattoo(
        tattooId,
        [x, y, z],
        [worldNormal.x, worldNormal.y, worldNormal.z],
        'body',
        recordHistory
      );
    },
    [bodyMesh, placeTattoo]
  );

  const updateHoverIndicator = useCallback(
    (event: ThreeEvent<PointerEvent>) => {
      if (gizmoSessionRef.current) return;
      if (!event.face || !bodyMesh) {
        setHoverMarker(null);
        onHoverOverlapsChange([]);
        onHoveredTattooChange(null);
        return;
      }

      const normal = computeSmoothHitNormal(bodyMesh, event.face, event.point);
      const activeDragId = draggingTattooIdRef.current;

      if (activeDragId) {
        const dragged = tattoos.find((item) => item.id === activeDragId);
        if (dragged) {
          const overlaps = findOverlappingTattoos(
            {
              id: dragged.id,
              position: [event.point.x, event.point.y, event.point.z],
              normal: [normal.x, normal.y, normal.z],
              scale: dragged.scale,
              rotation: dragged.rotation,
              aspectRatio: dragged.aspectRatio,
            },
            tattoos
          );
          onHoverOverlapsChange(overlaps);
          setHoverMarker(buildMarkerFromHit(event.point, normal, overlaps.length > 0));
        }
        return;
      }

      const hitTattoo = findTattooAtSurfacePoint(event.point, normal, tattoos);
      onHoveredTattooChange(hitTattoo ? hitTattoo.name : null);

      if (!selectedTattoo || hitTattoo) {
        setHoverMarker(null);
        onHoverOverlapsChange([]);
        return;
      }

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
    [selectedTattoo, bodyMesh, tattoos, onHoverOverlapsChange, onHoveredTattooChange]
  );

  const handlePointerDown = useCallback(
    (event: ThreeEvent<PointerEvent>) => {
      if (gizmoSessionRef.current) return;
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      pointerDownPosRef.current = { x: event.clientX, y: event.clientY };
      dragMovedRef.current = false;

      if (!event.face || !bodyMesh) return;

      const worldNormal = computeSmoothHitNormal(bodyMesh, event.face, event.point);
      const hitTattoo = findTattooAtSurfacePoint(event.point, worldNormal, tattoos);

      if (hitTattoo) {
        event.stopPropagation();
        selectTattoo(hitTattoo.id);
        draggingTattooIdRef.current = hitTattoo.id;
        onDraggingModeChange('move');
        commitHistorySnapshot();
        if (controlsRef.current) {
          controlsRef.current.enabled = false;
        }
        return;
      }

      if (interactionMode === 'slide' && selectedId) {
        event.stopPropagation();
        draggingTattooIdRef.current = selectedId;
        onDraggingModeChange('move');
        commitHistorySnapshot();
        if (controlsRef.current) {
          controlsRef.current.enabled = false;
        }
        applyHitToTattoo(selectedId, event, false);
      }
    },
    [
      bodyMesh,
      tattoos,
      selectTattoo,
      onDraggingModeChange,
      commitHistorySnapshot,
      controlsRef,
      interactionMode,
      selectedId,
      applyHitToTattoo,
    ]
  );

  const handlePointerMove = useCallback(
    (event: ThreeEvent<PointerEvent>) => {
      if (gizmoSessionRef.current) return;
      updateHoverIndicator(event);
      const draggingId = draggingTattooIdRef.current;
      if (draggingId) {
        if (pointerDownPosRef.current) {
          const dist = Math.hypot(
            event.clientX - pointerDownPosRef.current.x,
            event.clientY - pointerDownPosRef.current.y
          );
          if (dist > 3) dragMovedRef.current = true;
        }
        event.stopPropagation();
        if (dragMovedRef.current || interactionMode === 'slide') {
          applyHitToTattoo(draggingId, event, false);
        }
      }
    },
    [updateHoverIndicator, interactionMode, applyHitToTattoo]
  );

  const handlePointerUp = useCallback(
    (event: ThreeEvent<PointerEvent>) => {
      if (draggingTattooIdRef.current) {
        draggingTattooIdRef.current = null;
        onDraggingModeChange(null);
        if (controlsRef.current) {
          controlsRef.current.enabled = true;
        }
        pointerDownPosRef.current = null;
        return;
      }

      if ((event.button !== 0 && event.pointerType === 'mouse') || !pointerDownPosRef.current) {
        return;
      }

      const dx = event.clientX - pointerDownPosRef.current.x;
      const dy = event.clientY - pointerDownPosRef.current.y;
      const movedDistance = Math.hypot(dx, dy);
      pointerDownPosRef.current = null;

      if (movedDistance < 6 && selectedId) {
        event.stopPropagation();
        applyHitToTattoo(selectedId, event, true);
      }
    },
    [controlsRef, onDraggingModeChange, selectedId, applyHitToTattoo]
  );

  const handlePointerOut = useCallback(() => {
    setHoverMarker(null);
    onHoverOverlapsChange([]);
    onHoveredTattooChange(null);
  }, [onHoverOverlapsChange, onHoveredTattooChange]);

  useEffect(() => {
    const releaseDrag = () => {
      if (draggingTattooIdRef.current) {
        draggingTattooIdRef.current = null;
        onDraggingModeChange(null);
        if (controlsRef.current) {
          controlsRef.current.enabled = true;
        }
      }
    };
    window.addEventListener('pointerup', releaseDrag);
    return () => window.removeEventListener('pointerup', releaseDrag);
  }, [controlsRef, onDraggingModeChange]);

  const activeReticle = dropReticle ?? (selectedId ? hoverMarker : null);

  return (
    <>
      <color attach="background" args={['#0d0e12']} />

      {/* Warm-cool studio three-point lighting */}
      <ambientLight intensity={0.36} />
      <hemisphereLight args={['#f8fafc', '#1f2028', 0.42]} />
      <directionalLight
        position={[2.2, 3.4, 2.8]}
        intensity={1.2}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-bias={-0.0004}
      />
      <directionalLight position={[-2.6, 1.8, -1.6]} intensity={0.62} color="#dbeafe" />
      <directionalLight position={[0.4, 1.5, -3.0]} intensity={0.5} color="#ffedd5" />

      <Environment resolution={256} frames={1}>
        <Lightformer
          form="rect"
          intensity={1.5}
          position={[0, 3.6, 2.2]}
          rotation={[Math.PI / 3, 0, 0]}
          scale={[6, 4, 1]}
          color="#ffffff"
        />
        <Lightformer
          form="rect"
          intensity={1.0}
          position={[-4, 1.2, 1]}
          rotation={[0, Math.PI / 2, 0]}
          scale={[4, 5, 1]}
          color="#e2e8f0"
        />
        <Lightformer
          form="rect"
          intensity={0.95}
          position={[4, 1.2, -1]}
          rotation={[0, -Math.PI / 2, 0]}
          scale={[4, 5, 1]}
          color="#fff7ed"
        />
      </Environment>

      {/* Humanoid Body with Physical Skin Shader */}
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
        <meshPhysicalMaterial
          color={skinTone}
          roughness={0.58}
          metalness={0.0}
          sheen={0.28}
          sheenRoughness={0.65}
          sheenColor="#ffeedd"
          clearcoat={0.07}
          clearcoatRoughness={0.75}
          normalMap={skinNormalMap}
          normalScale={skinNormalScale}
          envMapIntensity={0.42}
        />
      </mesh>

      {/* Projected Tattoos + Interactive 3D Gizmos */}
      {tattoos.map((tattoo, index) => (
        <TattooDecal
          key={tattoo.id}
          tattoo={tattoo}
          targetMesh={bodyMesh}
          layerIndex={index}
          isSelected={tattoo.id === selectedId}
          hasOverlap={Boolean(overlapMap[tattoo.id]?.length)}
          hideGizmos={hideGizmos}
          onStartGizmo={handleStartGizmo}
        />
      ))}

      {/* Hover / Drop Surface Reticle */}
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

      {/* Subtle Grounding Studio Turntable Ring */}
      <mesh
        position={[0, -0.884, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        raycast={() => null}
      >
        <ringGeometry args={[0.36, 0.372, 64]} />
        <meshBasicMaterial color="#27272a" transparent opacity={0.55} />
      </mesh>

      <ContactShadows
        position={[0, -0.885, 0]}
        opacity={0.5}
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
        minDistance={0.42}
        maxDistance={4.2}
        target={[0, 0.03, 0]}
        onStart={() => {
          cameraGoalRef.current = null;
        }}
      />
    </>
  );
}

interface Canvas3DProps {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  captureBridgeRef?: React.MutableRefObject<CanvasCaptureBridge | null>;
}

export function Canvas3D({
  sidebarOpen,
  onToggleSidebar,
  captureBridgeRef,
}: Canvas3DProps) {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const bridgeRef = useRef<SceneBridge | null>(null);
  const dragDepthRef = useRef(0);

  const [modelError, setModelError] = useState<string | null>(null);
  const [dropNotice, setDropNotice] = useState<string | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [isExportingSheet, setIsExportingSheet] = useState(false);
  const [activePresetId, setActivePresetId] = useState<string>('front');
  const [dropReticle, setDropReticle] = useState<ReticleState | null>(null);
  const [dropOverlaps, setDropOverlaps] = useState<OverlapHit[]>([]);
  const [hoverOverlaps, setHoverOverlaps] = useState<OverlapHit[]>([]);
  const [hoveredTattooName, setHoveredTattooName] = useState<string | null>(null);
  const [dragMode, setDragMode] = useState<'move' | 'rotate' | 'scale' | null>(null);

  const selectedId = useTattooStore((s) => s.selectedId);
  const tattoos = useTattooStore((s) => s.tattoos);
  const biotype = useTattooStore((s) => s.biotype);
  const clientName = useTattooStore((s) => s.clientName);
  const sessionNotes = useTattooStore((s) => s.sessionNotes);
  const canUndo = useTattooStore((s) => s.historyPast.length > 0);
  const canRedo = useTattooStore((s) => s.historyFuture.length > 0);
  const interactionMode = useTattooStore((s) => s.interactionMode);
  const uploadRemoveLightBg = useTattooStore((s) => s.uploadRemoveLightBg);
  const uploadThreshold = useTattooStore((s) => s.uploadThreshold);

  const setInteractionMode = useTattooStore((s) => s.setInteractionMode);
  const addTattoo = useTattooStore((s) => s.addTattoo);
  const selectTattoo = useTattooStore((s) => s.selectTattoo);
  const placeTattoo = useTattooStore((s) => s.placeTattoo);
  const updateTattoo = useTattooStore((s) => s.updateTattoo);
  const removeTattoo = useTattooStore((s) => s.removeTattoo);
  const requestMirrorOpposite = useTattooStore((s) => s.requestMirrorOpposite);
  const undo = useTattooStore((s) => s.undo);
  const redo = useTattooStore((s) => s.redo);

  const overlapMap = useMemo(() => computeOverlapMap(tattoos), [tattoos]);
  const selectedTattoo = tattoos.find((item) => item.id === selectedId) ?? null;
  const selectedOverlaps = selectedTattoo ? (overlapMap[selectedTattoo.id] ?? []) : [];
  const selectedRealDims = selectedTattoo
    ? getTattooRealDimensionsCm(selectedTattoo, biotype.heightCm)
    : null;

  useEffect(() => {
    if (!captureBridgeRef) return;
    captureBridgeRef.current = {
      captureApprovalAngles: () => bridgeRef.current?.captureApprovalAngles() ?? [],
    };
    return () => {
      captureBridgeRef.current = null;
    };
  }, [captureBridgeRef]);

  useEffect(() => {
    if (!dropNotice) return;
    const timer = window.setTimeout(() => setDropNotice(null), 3500);
    return () => window.clearTimeout(timer);
  }, [dropNotice]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undo, redo]);

  const applyCameraPreset = useCallback((preset: CameraPreset) => {
    setActivePresetId(preset.id);
    bridgeRef.current?.flyTo(preset.position, preset.target);
  }, []);

  const focusSelectedTattoo = useCallback(() => {
    if (!selectedTattoo || !selectedTattoo.placed) return;
    const pos = new THREE.Vector3(...selectedTattoo.position);
    const norm = new THREE.Vector3(...selectedTattoo.normal).normalize();
    const camPos = pos.clone().addScaledVector(norm, Math.max(0.62, selectedTattoo.scale * 3.1));
    setActivePresetId('');
    bridgeRef.current?.flyTo(
      [camPos.x, camPos.y, camPos.z],
      [pos.x, pos.y, pos.z]
    );
  }, [selectedTattoo]);

  const handleQuickApprovalSheet = useCallback(async () => {
    if (!bridgeRef.current) return;
    setIsExportingSheet(true);
    try {
      const captures = bridgeRef.current.captureApprovalAngles();
      await exportApprovalSheetPng(captures, {
        clientName,
        heightCm: biotype.heightCm,
        sessionNotes,
        tattoos,
      });
      setDropNotice('Prancha de aprovação (4 ângulos) exportada em PNG!');
    } catch {
      setDropNotice('Não foi possível gerar a prancha de aprovação.');
    } finally {
      setIsExportingSheet(false);
    }
  }, [biotype.heightCm, clientName, sessionNotes, tattoos]);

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

      const layerId = e.dataTransfer.getData(DRAG_LAYER_MIME);
      if (layerId) {
        if (!hit) {
          setDropNotice('Solte a camada diretamente sobre o corpo 3D para reposicionar.');
          return;
        }
        selectTattoo(layerId);
        placeTattoo(layerId, hit.point, hit.normal, 'body', true);
        return;
      }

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
            contrast: 1,
            curveWarp: 0,
            flipX: false,
            flipY: false,
            projectionMode: sample.defaultProjection ?? 'planar',
            inkMode: sample.defaultInkMode ?? 'blackwork',
            healed: 0,
            isExisting: false,
            placed: Boolean(hit),
            meshId: 'body',
            position: hit ? hit.point : sample.defaultPosition,
            normal: hit ? hit.normal : sample.defaultNormal,
            scale: sample.defaultScale,
            rotation: 0,
            opacity: 0.88,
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
            contrast: 1,
            curveWarp: 0,
            flipX: false,
            flipY: false,
            projectionMode: 'planar',
            inkMode: 'blackwork',
            healed: 0,
            isExisting: false,
            placed: Boolean(hit),
            meshId: 'body',
            position: hit ? hit.point : [0, 0.39, 0.1076],
            normal: hit ? hit.normal : [0, 0, 1],
            scale: 0.22,
            rotation: 0,
            opacity: 0.88,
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
    [addTattoo, placeTattoo, selectTattoo, uploadRemoveLightBg, uploadThreshold]
  );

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

  const nudgeRotation = (deltaDeg: number) => {
    if (!selectedTattoo) return;
    const next = (selectedTattoo.rotation + deltaDeg + 360) % 360;
    updateTattoo(selectedTattoo.id, { rotation: next }, true);
  };

  const nudgeScale = (delta: number) => {
    if (!selectedTattoo) return;
    const next = Math.max(0.05, Math.min(0.58, Number((selectedTattoo.scale + delta).toFixed(3))));
    updateTattoo(selectedTattoo.id, { scale: next }, true);
  };

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={(e) => void handleDrop(e)}
      className={`relative flex-1 h-full w-full overflow-hidden bg-[#0d0e12] touch-none transition ${
        isDraggingOver ? 'ring-2 ring-inset ring-sky-400/70' : ''
      }`}
    >
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: [0, 0.14, 2.22], fov: 38, near: 0.05, far: 30 }}
        gl={{ antialias: true, preserveDrawingBuffer: true }}
        className={
          dragMode === 'move'
            ? 'cursor-grabbing'
            : dragMode === 'rotate'
              ? 'cursor-grabbing'
              : dragMode === 'scale'
                ? 'cursor-nwse-resize'
                : hoveredTattooName
                  ? 'cursor-grab'
                  : selectedId
                    ? 'cursor-crosshair'
                    : 'cursor-grab active:cursor-grabbing'
        }
      >
        <SceneContent
          controlsRef={controlsRef}
          bridgeRef={bridgeRef}
          overlapMap={overlapMap}
          dropReticle={dropReticle}
          onHoverOverlapsChange={setHoverOverlaps}
          onHoveredTattooChange={setHoveredTattooName}
          onDraggingModeChange={setDragMode}
          onModelError={setModelError}
        />
      </Canvas>

      {/* Top HUD */}
      <div className="pointer-events-none absolute top-3.5 left-3.5 right-3.5 flex flex-wrap items-start justify-between gap-2.5">
        <div className="flex flex-col gap-2 max-w-md">
          <div className="pointer-events-auto flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleSidebar}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-zinc-800/90 bg-zinc-950/85 text-zinc-300 backdrop-blur-md transition hover:border-zinc-600 hover:text-white"
              title={sidebarOpen ? 'Recolher painel lateral' : 'Abrir painel lateral'}
            >
              <PanelLeft className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-2 rounded-xl border border-zinc-800/90 bg-zinc-950/85 px-3 py-1.5 backdrop-blur-md">
              <div
                className={`h-2 w-2 shrink-0 rounded-full ${
                  dragMode === 'rotate'
                    ? 'bg-emerald-400'
                    : isDraggingOver
                      ? 'bg-sky-300 animate-pulse'
                      : 'bg-sky-400'
                }`}
              />
              <span className="text-xs text-zinc-200">
                {isDraggingOver
                  ? dropReticle
                    ? 'Solte agora para projetar neste ponto'
                    : 'Arraste sobre o corpo 3D'
                  : dragMode === 'rotate' && selectedTattoo
                    ? `Girando "${selectedTattoo.name}": ${selectedTattoo.rotation}°`
                    : dragMode === 'scale' && selectedRealDims
                      ? `Redimensionando: ${selectedRealDims.widthCm}×${selectedRealDims.heightCm} cm`
                      : dragMode === 'move' && selectedTattoo
                        ? `Movendo "${selectedTattoo.name}" na pele`
                        : hoveredTattooName
                          ? `Arraste "${hoveredTattooName}" ou puxe o ponto verde p/ girar`
                          : selectedTattoo
                            ? selectedTattoo.placed
                              ? 'Arraste a tattoo na pele · verde = girar · azul = escala'
                              : `Clique no corpo para aplicar "${selectedTattoo.name}"`
                            : 'Arraste uma imagem no corpo 3D ou escolha uma arte'}
              </span>
            </div>
          </div>

          {liveOverlapWarning && (
            <div className="pointer-events-auto flex items-start gap-2 rounded-xl border border-amber-500/60 bg-amber-950/90 px-3 py-2 text-xs text-amber-100 shadow-lg backdrop-blur-md">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span>{liveOverlapWarning}</span>
            </div>
          )}

          {dropNotice && (
            <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-sky-500/40 bg-sky-950/85 px-3 py-2 text-xs text-sky-100 backdrop-blur-md">
              <Upload className="h-3.5 w-3.5 shrink-0 text-sky-400" />
              <span>{dropNotice}</span>
            </div>
          )}

          {modelError && (
            <div className="pointer-events-auto rounded-lg border border-amber-500/40 bg-amber-950/85 px-3 py-2 text-xs text-amber-200 backdrop-blur-md">
              {modelError}
            </div>
          )}
        </div>

        {/* Right Top Bar */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-0.5 rounded-xl border border-zinc-800/90 bg-zinc-950/85 p-1 backdrop-blur-md">
            <button
              type="button"
              onClick={undo}
              disabled={!canUndo}
              className="rounded-lg p-1.5 text-zinc-300 transition hover:bg-zinc-800 hover:text-white disabled:opacity-30"
              title="Desfazer (Ctrl+Z)"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={!canRedo}
              className="rounded-lg p-1.5 text-zinc-300 transition hover:bg-zinc-800 hover:text-white disabled:opacity-30"
              title="Refazer (Ctrl+Shift+Z)"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1 rounded-xl border border-zinc-800/90 bg-zinc-950/85 p-1 backdrop-blur-md">
            <button
              type="button"
              onClick={() => setInteractionMode('orbit')}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                interactionMode === 'orbit'
                  ? 'bg-zinc-100 text-zinc-950'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              <MousePointerClick className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Orbitar</span>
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
            >
              <Move className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Deslizar</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleQuickApprovalSheet()}
            disabled={isExportingSheet}
            className="flex items-center gap-1.5 rounded-xl border border-zinc-700/90 bg-zinc-900/90 px-3 py-2 text-xs font-medium text-zinc-100 backdrop-blur-md transition hover:border-sky-400/70 hover:bg-zinc-800 disabled:opacity-50"
            title="Exportar Prancha de Aprovação (4 ângulos) para WhatsApp"
          >
            <Camera className="h-3.5 w-3.5 text-sky-400" />
            <span className="hidden md:inline">
              {isExportingSheet ? 'Gerando...' : 'Prancha PNG'}
            </span>
          </button>
        </div>
      </div>

      {/* Right Edge Vertical 3D Navigation Rail */}
      <div className="pointer-events-auto absolute right-3.5 top-1/2 flex -translate-y-1/2 flex-col gap-1 rounded-xl border border-zinc-800/90 bg-zinc-950/85 p-1 backdrop-blur-md">
        <button
          type="button"
          onClick={() => bridgeRef.current?.zoomStep(0.8)}
          className="rounded-lg p-2 text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
          title="Aproximar zoom"
        >
          <ZoomIn className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => bridgeRef.current?.zoomStep(1.25)}
          className="rounded-lg p-2 text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
          title="Afastar zoom"
        >
          <ZoomOut className="h-4 w-4" />
        </button>
        <div className="my-0.5 h-px bg-zinc-800" />
        <button
          type="button"
          onClick={() => bridgeRef.current?.orbitStep(Math.PI / 2)}
          className="rounded-lg p-2 text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
          title="Girar modelo 90°"
        >
          <RotateCw className="h-4 w-4" />
        </button>
        <button
          type="button"
          disabled={!selectedTattoo?.placed}
          onClick={focusSelectedTattoo}
          className="rounded-lg p-2 text-sky-400 transition hover:bg-zinc-800 hover:text-sky-300 disabled:opacity-30"
          title="Focar câmera na tatuagem selecionada"
        >
          <Crosshair className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => applyCameraPreset(CAMERA_PRESETS[0])}
          className="rounded-lg p-2 text-zinc-400 transition hover:bg-zinc-800 hover:text-white"
          title="Resetar vista completa"
        >
          <RotateCcw className="h-4 w-4" />
        </button>
      </div>

      {/* Bottom Stack: Floating Quick-Edit Bar (when tattoo selected) + Camera Presets */}
      <div className="pointer-events-none absolute bottom-3.5 left-1/2 flex max-w-[94%] -translate-x-1/2 flex-col items-center gap-2">
        {selectedTattoo?.placed && selectedRealDims && (
          <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1 rounded-2xl border border-zinc-700/80 bg-zinc-950/92 px-2 py-1.5 shadow-2xl backdrop-blur-md">
            {/* Quick Rotation */}
            <div className="flex items-center gap-0.5 rounded-lg bg-zinc-900 px-1 py-0.5">
              <button
                type="button"
                onClick={() => nudgeRotation(-15)}
                className="rounded-md p-1 text-zinc-300 transition hover:bg-zinc-800 hover:text-emerald-300"
                title="Girar -15°"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => updateTattoo(selectedTattoo.id, { rotation: 0 }, true)}
                className="min-w-[38px] rounded px-1 py-0.5 text-center font-mono text-[11px] font-medium text-emerald-300 hover:bg-zinc-800"
                title="Clique para zerar rotação (0°)"
              >
                {selectedTattoo.rotation}°
              </button>
              <button
                type="button"
                onClick={() => nudgeRotation(15)}
                className="rounded-md p-1 text-zinc-300 transition hover:bg-zinc-800 hover:text-emerald-300"
                title="Girar +15°"
              >
                <RotateCw className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Quick Scale */}
            <div className="flex items-center gap-0.5 rounded-lg bg-zinc-900 px-1 py-0.5">
              <button
                type="button"
                onClick={() => nudgeScale(-0.02)}
                className="rounded-md p-1 text-zinc-300 transition hover:bg-zinc-800 hover:text-sky-300"
                title="Diminuir tamanho"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="px-1.5 font-mono text-[10.5px] text-sky-300">
                {selectedRealDims.widthCm}×{selectedRealDims.heightCm} cm
              </span>
              <button
                type="button"
                onClick={() => nudgeScale(0.02)}
                className="rounded-md p-1 text-zinc-300 transition hover:bg-zinc-800 hover:text-sky-300"
                title="Aumentar tamanho"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="mx-0.5 h-4 w-px bg-zinc-800" />

            {/* Quick Flip / 360° / Mirror / Delete */}
            <button
              type="button"
              onClick={() =>
                updateTattoo(selectedTattoo.id, { flipX: !selectedTattoo.flipX }, true)
              }
              className={`rounded-lg p-1.5 transition ${
                selectedTattoo.flipX
                  ? 'bg-sky-500/20 text-sky-300'
                  : 'text-zinc-300 hover:bg-zinc-800 hover:text-white'
              }`}
              title="Espelhar horizontalmente"
            >
              <FlipHorizontal2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                updateTattoo(
                  selectedTattoo.id,
                  {
                    projectionMode:
                      selectedTattoo.projectionMode === 'cylindrical' ? 'planar' : 'cylindrical',
                  },
                  true
                )
              }
              className={`rounded-lg px-2 py-1 text-[10.5px] font-semibold transition ${
                selectedTattoo.projectionMode === 'cylindrical'
                  ? 'bg-sky-400 text-zinc-950'
                  : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white'
              }`}
              title="Alternar projeção Cilíndrica 360° (braço/perna)"
            >
              360°
            </button>
            <button
              type="button"
              onClick={() => requestMirrorOpposite(selectedTattoo.id)}
              className="rounded-lg p-1.5 text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
              title="Espelhar cópia simétrica no lado oposto do corpo"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => removeTattoo(selectedTattoo.id)}
              className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-red-950/80 hover:text-red-400"
              title="Excluir tatuagem"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Regional Camera Presets Bar */}
        <div className="pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-xl border border-zinc-800/90 bg-zinc-950/85 p-1 backdrop-blur-md">
          {CAMERA_PRESETS.map((preset) => {
            const active = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyCameraPreset(preset)}
                className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                  active
                    ? 'bg-zinc-100 text-zinc-950'
                    : 'text-zinc-300 hover:bg-zinc-800 hover:text-white'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
