import { useEffect, useMemo, useState } from 'react';
import type { ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { TattooLayer } from '../store/useTattooStore';
import {
  computeDecalDimensions,
  createOptimizedDecalGeometry,
} from '../utils/tattooProjection';

export type GizmoHandleType = 'rotate' | 'scale';

interface TattooDecalProps {
  tattoo: TattooLayer;
  targetMesh: THREE.Mesh | null;
  layerIndex: number;
  isSelected: boolean;
  hasOverlap: boolean;
  hideGizmos?: boolean;
  onStartGizmo?: (
    tattooId: string,
    handle: GizmoHandleType,
    event: ThreeEvent<PointerEvent>
  ) => void;
}

export function TattooDecal({
  tattoo,
  targetMesh,
  layerIndex,
  isSelected,
  hasOverlap,
  hideGizmos = false,
  onStartGizmo,
}: TattooDecalProps) {
  const [texture, setTexture] = useState<THREE.Texture | null>(null);
  const [hoveredHandle, setHoveredHandle] = useState<GizmoHandleType | null>(null);

  useEffect(() => {
    let active = true;
    const loader = new THREE.TextureLoader();

    loader.load(tattoo.processedUrl, (loaded) => {
      if (!active) {
        loaded.dispose();
        return;
      }
      loaded.colorSpace = THREE.SRGBColorSpace;
      loaded.anisotropy = 8;
      loaded.wrapS = THREE.ClampToEdgeWrapping;
      loaded.wrapT = THREE.ClampToEdgeWrapping;
      loaded.needsUpdate = true;

      setTexture((prev) => {
        if (prev) prev.dispose();
        return loaded;
      });
    });

    return () => {
      active = false;
    };
  }, [tattoo.processedUrl]);

  useEffect(() => {
    return () => {
      setTexture((prev) => {
        if (prev) prev.dispose();
        return null;
      });
    };
  }, []);

  const [posX, posY, posZ] = tattoo.position;
  const [normX, normY, normZ] = tattoo.normal;

  const { decalGeometry, gizmo } = useMemo(() => {
    if (!targetMesh || !tattoo.placed) {
      return { decalGeometry: null, gizmo: null };
    }

    const { geometry, frame } = createOptimizedDecalGeometry(
      targetMesh,
      [posX, posY, posZ],
      [normX, normY, normZ],
      tattoo.scale,
      tattoo.rotation,
      tattoo.aspectRatio,
      tattoo.projectionMode
    );

    const dims = computeDecalDimensions(tattoo.scale, tattoo.aspectRatio);
    const halfW = dims.width * 0.5;
    const halfH = dims.height * 0.5;
    const ringRadius = Math.max(0.032, Math.min(0.26, Math.max(halfW, halfH) * 0.92));

    const centerPos = frame.position.clone().addScaledVector(frame.normal, 0.008);
    const rotateOffset = Math.min(0.28, halfH + 0.028);
    const rotateHandlePos = frame.position
      .clone()
      .addScaledVector(frame.up, rotateOffset)
      .addScaledVector(frame.normal, 0.015);
    const stemMidPos = frame.position
      .clone()
      .addScaledVector(frame.up, (ringRadius + rotateOffset) * 0.5)
      .addScaledVector(frame.normal, 0.012);
    const stemLength = Math.max(0.012, rotateOffset - ringRadius);

    const scaleHandlePos = frame.position
      .clone()
      .addScaledVector(frame.right, Math.min(0.24, halfW * 0.78 + 0.014))
      .addScaledVector(frame.up, -Math.min(0.24, halfH * 0.78 + 0.014))
      .addScaledVector(frame.normal, 0.015);

    return {
      decalGeometry: geometry,
      gizmo: {
        centerPos,
        quaternion: frame.quaternion.clone(),
        ringRadius,
        rotateHandlePos,
        stemMidPos,
        stemLength,
        scaleHandlePos,
      },
    };
  }, [
    targetMesh,
    tattoo.placed,
    posX,
    posY,
    posZ,
    normX,
    normY,
    normZ,
    tattoo.scale,
    tattoo.rotation,
    tattoo.aspectRatio,
    tattoo.projectionMode,
  ]);

  useEffect(() => {
    return () => {
      if (decalGeometry) {
        decalGeometry.dispose();
      }
    };
  }, [decalGeometry]);

  if (!tattoo.visible || !tattoo.placed || !decalGeometry || !texture) {
    return null;
  }

  const posAttr = decalGeometry.getAttribute('position');
  if (!posAttr || posAttr.count === 0) {
    return null;
  }

  const offset = -4 - layerIndex * 2;
  const accentColor = hasOverlap ? '#f59e0b' : tattoo.isExisting ? '#a78bfa' : '#38bdf8';
  const effectiveOpacity = tattoo.opacity * (1 - tattoo.healed * 0.22);
  const isColorMode = tattoo.inkMode === 'color';

  return (
    <group>
      {/* Projected Tattoo Skin Mesh */}
      <mesh geometry={decalGeometry} renderOrder={layerIndex + 1} raycast={() => null}>
        {isColorMode ? (
          <meshStandardMaterial
            key="color"
            map={texture}
            transparent
            opacity={effectiveOpacity * 0.86}
            blending={THREE.NormalBlending}
            roughness={0.72}
            metalness={0.0}
            depthTest
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={offset}
            polygonOffsetUnits={offset}
          />
        ) : (
          <meshBasicMaterial
            key="blackwork"
            map={texture}
            transparent
            opacity={effectiveOpacity * 0.94}
            blending={THREE.MultiplyBlending}
            premultipliedAlpha
            depthTest
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={offset}
            polygonOffsetUnits={offset}
            toneMapped={false}
          />
        )}
      </mesh>

      {/* Interactive 3D On-Body Rotation & Scale Gizmo */}
      {!hideGizmos && isSelected && gizmo && (
        <group renderOrder={120}>
          {/* Subtle framing halo around tattoo */}
          <mesh
            position={gizmo.centerPos}
            quaternion={gizmo.quaternion}
            raycast={() => null}
          >
            <ringGeometry args={[gizmo.ringRadius - 0.0022, gizmo.ringRadius, 48]} />
            <meshBasicMaterial
              color={accentColor}
              transparent
              opacity={0.55}
              depthTest={false}
              side={THREE.DoubleSide}
              toneMapped={false}
            />
          </mesh>

          {/* Center anchor dot */}
          <mesh
            position={gizmo.centerPos}
            quaternion={gizmo.quaternion}
            raycast={() => null}
          >
            <circleGeometry args={[0.0055, 20]} />
            <meshBasicMaterial
              color={accentColor}
              transparent
              opacity={0.85}
              depthTest={false}
              side={THREE.DoubleSide}
              toneMapped={false}
            />
          </mesh>

          {/* Stem connecting halo to Rotate Handle */}
          <mesh
            position={gizmo.stemMidPos}
            quaternion={gizmo.quaternion}
            raycast={() => null}
          >
            <planeGeometry args={[0.0025, gizmo.stemLength]} />
            <meshBasicMaterial
              color="#34d399"
              transparent
              opacity={0.75}
              depthTest={false}
              side={THREE.DoubleSide}
              toneMapped={false}
            />
          </mesh>

          {/* ROTATE HANDLE (Top — drag in circle to rotate 0..360°) */}
          <mesh
            position={gizmo.rotateHandlePos}
            onPointerOver={(e) => {
              e.stopPropagation();
              setHoveredHandle('rotate');
              document.body.style.cursor = 'grab';
            }}
            onPointerOut={() => {
              setHoveredHandle((prev) => (prev === 'rotate' ? null : prev));
              document.body.style.cursor = '';
            }}
            onPointerDown={(e) => {
              e.stopPropagation();
              onStartGizmo?.(tattoo.id, 'rotate', e);
            }}
          >
            <sphereGeometry args={[hoveredHandle === 'rotate' ? 0.0155 : 0.0125, 20, 20]} />
            <meshBasicMaterial
              color={hoveredHandle === 'rotate' ? '#6ee7b7' : '#10b981'}
              depthTest={false}
              toneMapped={false}
            />
          </mesh>

          {/* SCALE HANDLE (Bottom-Right — drag outward/inward to resize) */}
          <mesh
            position={gizmo.scaleHandlePos}
            onPointerOver={(e) => {
              e.stopPropagation();
              setHoveredHandle('scale');
              document.body.style.cursor = 'nwse-resize';
            }}
            onPointerOut={() => {
              setHoveredHandle((prev) => (prev === 'scale' ? null : prev));
              document.body.style.cursor = '';
            }}
            onPointerDown={(e) => {
              e.stopPropagation();
              onStartGizmo?.(tattoo.id, 'scale', e);
            }}
          >
            <sphereGeometry args={[hoveredHandle === 'scale' ? 0.014 : 0.011, 20, 20]} />
            <meshBasicMaterial
              color={hoveredHandle === 'scale' ? '#ffffff' : '#38bdf8'}
              depthTest={false}
              toneMapped={false}
            />
          </mesh>
        </group>
      )}

      {/* Subtle amber warning ring on non-selected overlapping tattoos */}
      {!hideGizmos && !isSelected && hasOverlap && gizmo && (
        <mesh
          position={gizmo.centerPos}
          quaternion={gizmo.quaternion}
          renderOrder={100}
          raycast={() => null}
        >
          <ringGeometry args={[0.008, 0.011, 24]} />
          <meshBasicMaterial
            color="#f59e0b"
            transparent
            opacity={0.75}
            depthTest={false}
            side={THREE.DoubleSide}
            toneMapped={false}
          />
        </mesh>
      )}
    </group>
  );
}
