import { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import type { TattooLayer } from '../store/useTattooStore';
import { createOptimizedDecalGeometry } from '../utils/tattooProjection';

interface TattooDecalProps {
  tattoo: TattooLayer;
  targetMesh: THREE.Mesh | null;
  layerIndex: number;
  isSelected: boolean;
  hasOverlap: boolean;
}

export function TattooDecal({
  tattoo,
  targetMesh,
  layerIndex,
  isSelected,
  hasOverlap,
}: TattooDecalProps) {
  const [texture, setTexture] = useState<THREE.Texture | null>(null);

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

  const { decalGeometry, reticlePosition, reticleQuaternion } = useMemo(() => {
    if (!targetMesh || !tattoo.placed) {
      return {
        decalGeometry: null,
        reticlePosition: null,
        reticleQuaternion: null,
      };
    }

    const { geometry, frame } = createOptimizedDecalGeometry(
      targetMesh,
      [posX, posY, posZ],
      [normX, normY, normZ],
      tattoo.scale,
      tattoo.rotation,
      tattoo.aspectRatio
    );

    return {
      decalGeometry: geometry,
      reticlePosition: frame.position.clone().addScaledVector(frame.normal, 0.0045),
      reticleQuaternion: frame.quaternion.clone(),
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
  const reticleColor = hasOverlap ? '#f59e0b' : '#38bdf8';

  return (
    <group>
      <mesh
        geometry={decalGeometry}
        renderOrder={layerIndex + 1}
        raycast={() => null}
      >
        <meshBasicMaterial
          map={texture}
          transparent
          opacity={tattoo.opacity}
          blending={THREE.MultiplyBlending}
          premultipliedAlpha
          depthTest
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={offset}
          polygonOffsetUnits={offset}
          toneMapped={false}
        />
      </mesh>

      {(isSelected || hasOverlap) && reticlePosition && reticleQuaternion && (
        <mesh
          position={reticlePosition}
          quaternion={reticleQuaternion}
          renderOrder={100}
          raycast={() => null}
        >
          <ringGeometry args={[isSelected ? 0.011 : 0.008, isSelected ? 0.0155 : 0.011, 32]} />
          <meshBasicMaterial
            color={reticleColor}
            transparent
            opacity={isSelected ? 0.9 : 0.65}
            depthTest={false}
            side={THREE.DoubleSide}
            toneMapped={false}
          />
        </mesh>
      )}
    </group>
  );
}
