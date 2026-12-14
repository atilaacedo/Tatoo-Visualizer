import { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import { DecalGeometry } from 'three-stdlib';
import type { TattooLayer } from '../store/useTattooStore';

interface TattooDecalProps {
  tattoo: TattooLayer;
  targetMesh: THREE.Mesh | null;
  layerIndex: number;
  isSelected: boolean;
}

export function TattooDecal({
  tattoo,
  targetMesh,
  layerIndex,
  isSelected,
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

    targetMesh.updateMatrixWorld(true);

    const position = new THREE.Vector3(posX, posY, posZ);
    const normal = new THREE.Vector3(normX, normY, normZ);
    if (normal.lengthSq() < 1e-6) {
      normal.set(0, 0, 1);
    } else {
      normal.normalize();
    }

    const projector = new THREE.Object3D();
    projector.position.copy(position);
    if (Math.abs(normal.y) > 0.99) {
      projector.up.set(0, 0, 1);
    } else {
      projector.up.set(0, 1, 0);
    }
    projector.lookAt(position.clone().add(normal));
    projector.rotateZ(THREE.MathUtils.degToRad(tattoo.rotation));

    const orientation = projector.rotation.clone();
    const aspect = tattoo.aspectRatio > 0 ? tattoo.aspectRatio : 1;
    const width = aspect >= 1 ? tattoo.scale : tattoo.scale * aspect;
    const height = aspect >= 1 ? tattoo.scale / aspect : tattoo.scale;
    const depth = Math.max(0.12, Math.min(0.42, Math.max(width, height) * 0.72));
    const size = new THREE.Vector3(width, height, depth);

    const geometry = new DecalGeometry(targetMesh, position, orientation, size);

    return {
      decalGeometry: geometry,
      reticlePosition: position.clone().addScaledVector(normal, 0.004),
      reticleQuaternion: projector.quaternion.clone(),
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

  const offset = -4 - layerIndex * 2;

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

      {isSelected && reticlePosition && reticleQuaternion && (
        <mesh
          position={reticlePosition}
          quaternion={reticleQuaternion}
          renderOrder={100}
          raycast={() => null}
        >
          <ringGeometry args={[0.011, 0.015, 32]} />
          <meshBasicMaterial
            color="#38bdf8"
            transparent
            opacity={0.85}
            depthTest={false}
            side={THREE.DoubleSide}
            toneMapped={false}
          />
        </mesh>
      )}
    </group>
  );
}
