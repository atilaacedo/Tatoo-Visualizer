import * as THREE from 'three';
import { DecalGeometry } from 'three-stdlib';
import type { ProjectionMode, TattooLayer, Vec3Tuple } from '../store/useTattooStore';

export interface SurfaceFrame {
  position: THREE.Vector3;
  normal: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
  orientation: THREE.Euler;
  quaternion: THREE.Quaternion;
}

export interface DecalDimensions {
  width: number;
  height: number;
  depth: number;
}

export interface OverlapHit {
  tattooId: string;
  tattooName: string;
}

export function computeDecalDimensions(scale: number, aspectRatio: number): DecalDimensions {
  const aspect = aspectRatio > 0 ? aspectRatio : 1;
  const width = aspect >= 1 ? scale : scale * aspect;
  const height = aspect >= 1 ? scale / aspect : scale;
  const maxSpan = Math.max(width, height);
  const depth = Math.max(0.08, Math.min(0.24, maxSpan * 0.55));
  return { width, height, depth };
}

export function computeSurfaceFrame(
  positionTuple: Vec3Tuple,
  normalTuple: Vec3Tuple,
  rotationDeg: number
): SurfaceFrame {
  const position = new THREE.Vector3(...positionTuple);
  const normal = new THREE.Vector3(...normalTuple);
  if (normal.lengthSq() < 1e-6) {
    normal.set(0, 0, 1);
  } else {
    normal.normalize();
  }

  const projector = new THREE.Object3D();
  projector.position.copy(position);
  if (Math.abs(normal.y) > 0.985) {
    projector.up.set(0, 0, 1);
  } else {
    projector.up.set(0, 1, 0);
  }
  projector.lookAt(position.clone().add(normal));
  projector.rotateZ(THREE.MathUtils.degToRad(rotationDeg));
  projector.updateMatrix();

  const orientation = projector.rotation.clone();
  const quaternion = projector.quaternion.clone();
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(quaternion).normalize();
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quaternion).normalize();

  return { position, normal, right, up, orientation, quaternion };
}

export function computeSmoothHitNormal(
  mesh: THREE.Mesh,
  face: THREE.Face,
  worldPoint: THREE.Vector3
): THREE.Vector3 {
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  const geo = mesh.geometry;
  const posAttr = geo.getAttribute('position');
  const normAttr = geo.getAttribute('normal');

  if (!posAttr || !normAttr) {
    return face.normal.clone().applyMatrix3(normalMatrix).normalize();
  }

  const invWorld = mesh.matrixWorld.clone().invert();
  const localPoint = worldPoint.clone().applyMatrix4(invWorld);

  const vA = new THREE.Vector3().fromBufferAttribute(posAttr, face.a);
  const vB = new THREE.Vector3().fromBufferAttribute(posAttr, face.b);
  const vC = new THREE.Vector3().fromBufferAttribute(posAttr, face.c);

  const bary = new THREE.Vector3();
  THREE.Triangle.getBarycoord(localPoint, vA, vB, vC, bary);

  if (Number.isNaN(bary.x) || Number.isNaN(bary.y) || Number.isNaN(bary.z)) {
    return face.normal.clone().applyMatrix3(normalMatrix).normalize();
  }

  const nA = new THREE.Vector3().fromBufferAttribute(normAttr, face.a);
  const nB = new THREE.Vector3().fromBufferAttribute(normAttr, face.b);
  const nC = new THREE.Vector3().fromBufferAttribute(normAttr, face.c);

  const smoothLocal = new THREE.Vector3()
    .addScaledVector(nA, bary.x)
    .addScaledVector(nB, bary.y)
    .addScaledVector(nC, bary.z);

  if (smoothLocal.lengthSq() < 1e-6) {
    return face.normal.clone().applyMatrix3(normalMatrix).normalize();
  }

  return smoothLocal.applyMatrix3(normalMatrix).normalize();
}

interface ClippedVertex {
  pos: THREE.Vector3;
  norm: THREE.Vector3;
  u: number;
  v: number;
}

function clipPolyHalfSpace(
  poly: ClippedVertex[],
  evalFn: (vert: ClippedVertex) => number
): ClippedVertex[] {
  if (poly.length === 0) return [];
  const out: ClippedVertex[] = [];

  for (let i = 0; i < poly.length; i++) {
    const curr = poly[i];
    const prev = poly[(i + poly.length - 1) % poly.length];
    const dCurr = evalFn(curr);
    const dPrev = evalFn(prev);
    const currIn = dCurr >= 0;
    const prevIn = dPrev >= 0;

    if (currIn !== prevIn) {
      const denom = dPrev - dCurr;
      const t = Math.abs(denom) > 1e-8 ? dPrev / denom : 0.5;
      out.push({
        pos: prev.pos.clone().lerp(curr.pos, t),
        norm: prev.norm.clone().lerp(curr.norm, t).normalize(),
        u: prev.u + (curr.u - prev.u) * t,
        v: prev.v + (curr.v - prev.v) * t,
      });
    }
    if (currIn) {
      out.push(curr);
    }
  }

  return out;
}

function clipTriangleToUnitUV(tri: [ClippedVertex, ClippedVertex, ClippedVertex]): ClippedVertex[] {
  let poly: ClippedVertex[] = [tri[0], tri[1], tri[2]];
  poly = clipPolyHalfSpace(poly, (p) => p.u);
  poly = clipPolyHalfSpace(poly, (p) => 1 - p.u);
  poly = clipPolyHalfSpace(poly, (p) => p.v);
  poly = clipPolyHalfSpace(poly, (p) => 1 - p.v);
  return poly;
}

/**
 * Estimates local limb centerline radius by shooting an internal ray from the hit
 * point inward along -normal to find the opposite skin wall of the arm/leg/torso.
 */
function estimateLimbRadius(
  targetMesh: THREE.Mesh,
  position: THREE.Vector3,
  normal: THREE.Vector3
): number {
  const prevSide = (targetMesh.material as THREE.Material | undefined)?.side;
  const mat = targetMesh.material as THREE.Material | undefined;
  if (mat) mat.side = THREE.DoubleSide;

  const origin = position.clone().addScaledVector(normal, -0.012);
  const raycaster = new THREE.Raycaster(origin, normal.clone().negate(), 0.008, 0.42);
  const hits = raycaster.intersectObject(targetMesh, false);

  if (mat && prevSide !== undefined) mat.side = prevSide;

  if (hits.length > 0) {
    const thickness = hits[0].distance + 0.012;
    return Math.max(0.028, Math.min(0.16, thickness * 0.5));
  }
  return 0.052;
}

/**
 * Cylindrical wrap projection around a limb or torso axis (up to 360° seamless wrap).
 * Ideal for sleeves, forearm bands, bracelets, calf/ankle wraps without planar stretching.
 */
export function createCylindricalDecalGeometry(
  targetMesh: THREE.Mesh,
  positionTuple: Vec3Tuple,
  normalTuple: Vec3Tuple,
  scale: number,
  rotationDeg: number,
  aspectRatio: number
): { geometry: THREE.BufferGeometry; frame: SurfaceFrame } {
  targetMesh.updateMatrixWorld(true);

  const frame = computeSurfaceFrame(positionTuple, normalTuple, rotationDeg);
  const { width, height } = computeDecalDimensions(scale, aspectRatio);

  const limbRadius = estimateLimbRadius(targetMesh, frame.position, frame.normal);
  const axis = frame.up.clone().normalize();
  const axisOrigin = frame.position.clone().addScaledVector(frame.normal, -limbRadius);
  const fwd = frame.normal.clone().normalize();
  const side = new THREE.Vector3().crossVectors(axis, fwd).normalize();

  const sourceGeo = targetMesh.geometry;
  const posAttr = sourceGeo.getAttribute('position');
  const normAttr = sourceGeo.getAttribute('normal');
  const indexAttr = sourceGeo.getIndex();
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(targetMesh.matrixWorld);

  const maxHalfH = height * 0.62;
  const maxRadial = limbRadius * 1.85;
  const maxTheta = Math.min(Math.PI * 0.98, (width / (2 * limbRadius)) * 1.15);

  const outPositions: number[] = [];
  const outNormals: number[] = [];
  const outUVs: number[] = [];

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const nA = new THREE.Vector3();
  const nB = new THREE.Vector3();
  const nC = new THREE.Vector3();
  const rel = new THREE.Vector3();
  const radial = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const faceN = new THREE.Vector3();

  const triCount = indexAttr ? indexAttr.count / 3 : posAttr.count / 3;

  const projectVertex = (v: THREE.Vector3) => {
    rel.subVectors(v, axisOrigin);
    const localY = rel.dot(axis);
    const rx = rel.dot(side);
    const rz = rel.dot(fwd);
    const rDist = Math.hypot(rx, rz);
    const theta = Math.atan2(rx, rz);
    return { localY, rDist, theta };
  };

  for (let t = 0; t < triCount; t++) {
    const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
    const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;

    vA.fromBufferAttribute(posAttr, i0).applyMatrix4(targetMesh.matrixWorld);
    vB.fromBufferAttribute(posAttr, i1).applyMatrix4(targetMesh.matrixWorld);
    vC.fromBufferAttribute(posAttr, i2).applyMatrix4(targetMesh.matrixWorld);

    const pA = projectVertex(vA);
    const pB = projectVertex(vB);
    const pC = projectVertex(vC);

    if (
      Math.min(pA.localY, pB.localY, pC.localY) > maxHalfH ||
      Math.max(pA.localY, pB.localY, pC.localY) < -maxHalfH
    ) {
      continue;
    }

    if (
      pA.rDist > maxRadial &&
      pB.rDist > maxRadial &&
      pC.rDist > maxRadial
    ) {
      continue;
    }

    // Prevent triangles from adjacent limbs/torso from getting wrapped into this cylinder
    e1.subVectors(vB, vA);
    e2.subVectors(vC, vA);
    faceN.crossVectors(e1, e2);
    if (faceN.lengthSq() < 1e-12) continue;
    faceN.normalize();

    const avgY = (pA.localY + pB.localY + pC.localY) / 3;
    radial
      .copy(vA)
      .add(vB)
      .add(vC)
      .multiplyScalar(1 / 3)
      .sub(axisOrigin)
      .addScaledVector(axis, -avgY);
    if (radial.lengthSq() > 1e-8) {
      radial.normalize();
      if (faceN.dot(radial) < 0.12) continue;
    }

    let tA = pA.theta;
    let tB = pB.theta;
    let tC = pC.theta;

    // Handle angle wrap discontinuity at +/- PI
    const minT = Math.min(tA, tB, tC);
    const maxT = Math.max(tA, tB, tC);
    if (maxT - minT > Math.PI) {
      if (tA < 0) tA += Math.PI * 2;
      if (tB < 0) tB += Math.PI * 2;
      if (tC < 0) tC += Math.PI * 2;
    }

    if (
      Math.abs(tA) > maxTheta &&
      Math.abs(tB) > maxTheta &&
      Math.abs(tC) > maxTheta &&
      Math.sign(tA) === Math.sign(tB) &&
      Math.sign(tB) === Math.sign(tC)
    ) {
      continue;
    }

    if (normAttr) {
      nA.fromBufferAttribute(normAttr, i0).applyMatrix3(normalMatrix).normalize();
      nB.fromBufferAttribute(normAttr, i1).applyMatrix3(normalMatrix).normalize();
      nC.fromBufferAttribute(normAttr, i2).applyMatrix3(normalMatrix).normalize();
    } else {
      nA.copy(faceN);
      nB.copy(faceN);
      nC.copy(faceN);
    }

    const arcToU = (theta: number) => 0.5 + (theta * limbRadius) / width;
    const yToV = (ly: number) => 0.5 + ly / height;

    const clipped = clipTriangleToUnitUV([
      { pos: vA.clone(), norm: nA.clone(), u: arcToU(tA), v: yToV(pA.localY) },
      { pos: vB.clone(), norm: nB.clone(), u: arcToU(tB), v: yToV(pB.localY) },
      { pos: vC.clone(), norm: nC.clone(), u: arcToU(tC), v: yToV(pC.localY) },
    ]);

    if (clipped.length < 3) continue;

    for (let k = 1; k < clipped.length - 1; k++) {
      const verts = [clipped[0], clipped[k], clipped[k + 1]];
      for (const cv of verts) {
        outPositions.push(
          cv.pos.x + cv.norm.x * 0.0012,
          cv.pos.y + cv.norm.y * 0.0012,
          cv.pos.z + cv.norm.z * 0.0012
        );
        outNormals.push(cv.norm.x, cv.norm.y, cv.norm.z);
        outUVs.push(cv.u, cv.v);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  if (outPositions.length > 0) {
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(outPositions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(outNormals, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(outUVs, 2));
  }

  return { geometry, frame };
}

export function createOptimizedDecalGeometry(
  targetMesh: THREE.Mesh,
  positionTuple: Vec3Tuple,
  normalTuple: Vec3Tuple,
  scale: number,
  rotationDeg: number,
  aspectRatio: number,
  projectionMode: ProjectionMode = 'planar'
): { geometry: THREE.BufferGeometry; frame: SurfaceFrame } {
  if (projectionMode === 'cylindrical') {
    return createCylindricalDecalGeometry(
      targetMesh,
      positionTuple,
      normalTuple,
      scale,
      rotationDeg,
      aspectRatio
    );
  }

  targetMesh.updateMatrixWorld(true);

  const frame = computeSurfaceFrame(positionTuple, normalTuple, rotationDeg);
  const { width, height, depth } = computeDecalDimensions(scale, aspectRatio);
  const size = new THREE.Vector3(width, height, depth);

  const sourceGeo = targetMesh.geometry;
  const posAttr = sourceGeo.getAttribute('position');
  const normAttr = sourceGeo.getAttribute('normal');
  const indexAttr = sourceGeo.getIndex();

  const radius = Math.hypot(width * 0.5, height * 0.5, depth * 0.5) * 1.15;
  const radiusSq = radius * radius;
  const minNormalDot = 0.22;

  const invWorld = targetMesh.matrixWorld.clone().invert();
  const localCenter = frame.position.clone().applyMatrix4(invWorld);
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(targetMesh.matrixWorld);

  const filteredPositions: number[] = [];
  const filteredNormals: number[] = [];

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const faceNormal = new THREE.Vector3();
  const nA = new THREE.Vector3();
  const nB = new THREE.Vector3();
  const nC = new THREE.Vector3();

  const triCount = indexAttr ? indexAttr.count / 3 : posAttr.count / 3;

  for (let t = 0; t < triCount; t++) {
    const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
    const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;

    vA.fromBufferAttribute(posAttr, i0);
    vB.fromBufferAttribute(posAttr, i1);
    vC.fromBufferAttribute(posAttr, i2);

    const cx = (vA.x + vB.x + vC.x) / 3 - localCenter.x;
    const cy = (vA.y + vB.y + vC.y) / 3 - localCenter.y;
    const cz = (vA.z + vB.z + vC.z) / 3 - localCenter.z;
    if (cx * cx + cy * cy + cz * cz > radiusSq * 1.35) continue;

    e1.subVectors(vB, vA);
    e2.subVectors(vC, vA);
    faceNormal.crossVectors(e1, e2);
    if (faceNormal.lengthSq() < 1e-12) continue;
    faceNormal.applyMatrix3(normalMatrix).normalize();

    if (faceNormal.dot(frame.normal) < minNormalDot) continue;

    filteredPositions.push(vA.x, vA.y, vA.z, vB.x, vB.y, vB.z, vC.x, vC.y, vC.z);

    if (normAttr) {
      nA.fromBufferAttribute(normAttr, i0);
      nB.fromBufferAttribute(normAttr, i1);
      nC.fromBufferAttribute(normAttr, i2);
      filteredNormals.push(nA.x, nA.y, nA.z, nB.x, nB.y, nB.z, nC.x, nC.y, nC.z);
    } else {
      filteredNormals.push(
        faceNormal.x,
        faceNormal.y,
        faceNormal.z,
        faceNormal.x,
        faceNormal.y,
        faceNormal.z,
        faceNormal.x,
        faceNormal.y,
        faceNormal.z
      );
    }
  }

  if (filteredPositions.length === 0) {
    return { geometry: new THREE.BufferGeometry(), frame };
  }

  const localPatchGeo = new THREE.BufferGeometry();
  localPatchGeo.setAttribute('position', new THREE.Float32BufferAttribute(filteredPositions, 3));
  localPatchGeo.setAttribute('normal', new THREE.Float32BufferAttribute(filteredNormals, 3));

  const patchMesh = new THREE.Mesh(localPatchGeo);
  patchMesh.matrixWorld.copy(targetMesh.matrixWorld);
  patchMesh.matrixAutoUpdate = false;

  const decalGeometry = new DecalGeometry(patchMesh, frame.position, frame.orientation, size);
  localPatchGeo.dispose();

  return { geometry: decalGeometry, frame };
}

interface CandidateDecal {
  id?: string;
  position: Vec3Tuple;
  normal: Vec3Tuple;
  scale: number;
  rotation: number;
  aspectRatio: number;
}

function getObbCornersIn2D(
  center: THREE.Vector3,
  right: THREE.Vector3,
  up: THREE.Vector3,
  halfW: number,
  halfH: number,
  refOrigin: THREE.Vector3,
  refRight: THREE.Vector3,
  refUp: THREE.Vector3
): Array<[number, number]> {
  const signs: ReadonlyArray<[number, number]> = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  const corner = new THREE.Vector3();
  const delta = new THREE.Vector3();

  return signs.map(([sx, sy]) => {
    corner
      .copy(center)
      .addScaledVector(right, sx * halfW)
      .addScaledVector(up, sy * halfH);
    delta.subVectors(corner, refOrigin);
    return [delta.dot(refRight), delta.dot(refUp)];
  });
}

function polygonsOverlap2D(
  polyA: Array<[number, number]>,
  polyB: Array<[number, number]>
): boolean {
  const polys = [polyA, polyB];

  for (const poly of polys) {
    for (let i = 0; i < poly.length; i++) {
      const p1 = poly[i];
      const p2 = poly[(i + 1) % poly.length];
      const axisX = -(p2[1] - p1[1]);
      const axisY = p2[0] - p1[0];
      const len = Math.hypot(axisX, axisY);
      if (len < 1e-6) continue;
      const nx = axisX / len;
      const ny = axisY / len;

      let minA = Infinity;
      let maxA = -Infinity;
      for (const [x, y] of polyA) {
        const proj = x * nx + y * ny;
        if (proj < minA) minA = proj;
        if (proj > maxA) maxA = proj;
      }

      let minB = Infinity;
      let maxB = -Infinity;
      for (const [x, y] of polyB) {
        const proj = x * nx + y * ny;
        if (proj < minB) minB = proj;
        if (proj > maxB) maxB = proj;
      }

      if (maxA < minB || maxB < minA) {
        return false;
      }
    }
  }

  return true;
}

export function checkDecalsOverlap(a: CandidateDecal, b: CandidateDecal): boolean {
  const frameA = computeSurfaceFrame(a.position, a.normal, a.rotation);
  const frameB = computeSurfaceFrame(b.position, b.normal, b.rotation);

  if (frameA.normal.dot(frameB.normal) < 0.2) {
    return false;
  }

  const dimA = computeDecalDimensions(a.scale, a.aspectRatio);
  const dimB = computeDecalDimensions(b.scale, b.aspectRatio);

  const delta = new THREE.Vector3().subVectors(frameB.position, frameA.position);
  const maxReach =
    Math.hypot(dimA.width, dimA.height) * 0.5 + Math.hypot(dimB.width, dimB.height) * 0.5;

  if (delta.length() > maxReach * 1.05) {
    return false;
  }

  const normalSeparation = Math.abs(delta.dot(frameA.normal));
  const maxCurvatureDrop = Math.max(0.08, Math.min(0.18, maxReach * 0.45));
  if (normalSeparation > maxCurvatureDrop) {
    return false;
  }

  const inset = 0.88;
  const polyA = getObbCornersIn2D(
    frameA.position,
    frameA.right,
    frameA.up,
    dimA.width * 0.5 * inset,
    dimA.height * 0.5 * inset,
    frameA.position,
    frameA.right,
    frameA.up
  );
  const polyB = getObbCornersIn2D(
    frameB.position,
    frameB.right,
    frameB.up,
    dimB.width * 0.5 * inset,
    dimB.height * 0.5 * inset,
    frameA.position,
    frameA.right,
    frameA.up
  );

  return polygonsOverlap2D(polyA, polyB);
}

export function findOverlappingTattoos(
  candidate: CandidateDecal,
  existingTattoos: TattooLayer[]
): OverlapHit[] {
  const overlaps: OverlapHit[] = [];

  for (const other of existingTattoos) {
    if (!other.placed || !other.visible) continue;
    if (candidate.id && other.id === candidate.id) continue;

    if (
      checkDecalsOverlap(candidate, {
        id: other.id,
        position: other.position,
        normal: other.normal,
        scale: other.scale,
        rotation: other.rotation,
        aspectRatio: other.aspectRatio,
      })
    ) {
      overlaps.push({ tattooId: other.id, tattooName: other.name });
    }
  }

  return overlaps;
}

export function computeOverlapMap(tattoos: TattooLayer[]): Record<string, OverlapHit[]> {
  const result: Record<string, OverlapHit[]> = {};

  for (const tattoo of tattoos) {
    if (!tattoo.placed || !tattoo.visible) continue;
    const hits = findOverlappingTattoos(
      {
        id: tattoo.id,
        position: tattoo.position,
        normal: tattoo.normal,
        scale: tattoo.scale,
        rotation: tattoo.rotation,
        aspectRatio: tattoo.aspectRatio,
      },
      tattoos
    );
    if (hits.length > 0) {
      result[tattoo.id] = hits;
    }
  }

  return result;
}

/**
 * Finds the top-most placed, visible tattoo intersecting a 3D surface point & normal,
 * enabling direct click-and-drag repositioning of tattoos already on the body.
 */
export function findTattooAtSurfacePoint(
  worldPoint: THREE.Vector3,
  worldNormal: THREE.Vector3,
  tattoos: TattooLayer[]
): TattooLayer | null {
  const delta = new THREE.Vector3();
  const perp = new THREE.Vector3();

  for (let i = tattoos.length - 1; i >= 0; i--) {
    const tattoo = tattoos[i];
    if (!tattoo.placed || !tattoo.visible) continue;

    const frame = computeSurfaceFrame(tattoo.position, tattoo.normal, tattoo.rotation);
    const dims = computeDecalDimensions(tattoo.scale, tattoo.aspectRatio);
    delta.subVectors(worldPoint, frame.position);

    if (tattoo.projectionMode === 'cylindrical') {
      const axial = delta.dot(frame.up);
      if (Math.abs(axial) > dims.height * 0.56) continue;
      perp.copy(delta).addScaledVector(frame.up, -axial);
      if (perp.length() <= Math.max(0.14, dims.width * 0.52)) {
        return tattoo;
      }
      continue;
    }

    if (frame.normal.dot(worldNormal) < 0.25) continue;

    const normalOffset = Math.abs(delta.dot(frame.normal));
    if (normalOffset > Math.max(0.10, dims.depth * 0.85)) continue;

    const u = delta.dot(frame.right);
    const v = delta.dot(frame.up);
    if (Math.abs(u) <= dims.width * 0.52 && Math.abs(v) <= dims.height * 0.52) {
      return tattoo;
    }
  }

  return null;
}
