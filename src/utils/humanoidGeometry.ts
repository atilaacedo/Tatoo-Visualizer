import * as THREE from 'three';
import {
  DEFAULT_BODY_PARTS,
  type BodyPartDimensions,
  type BodyType,
} from '../store/useTattooStore';

export interface HumanoidShapeParams {
  bodyType?: BodyType;
  build?: number;
  parts?: Partial<BodyPartDimensions>;
}

interface MorphProfile {
  headScale: number;
  neckScale: number;
  shoulderWidth: number;
  deltoidScale: number;
  chestX: number;
  chestZ: number;
  pecSize: number;
  pecZ: number;
  waistX: number;
  waistZ: number;
  hipX: number;
  gluteZ: number;
  upperArmScale: number;
  forearmScale: number;
  thighScale: number;
  calfScale: number;
}

function getMorphProfile(
  bodyType: BodyType,
  build: number,
  partOverrides?: Partial<BodyPartDimensions>
): MorphProfile {
  const b = Math.max(0, Math.min(1, build));
  const bulk = 0.87 + b * 0.26;
  const p: BodyPartDimensions = { ...DEFAULT_BODY_PARTS, ...(partOverrides ?? {}) };

  const base =
    bodyType === 'masculine'
      ? {
          headScale: 1.02,
          neckScale: 1.09,
          shoulderWidth: 1.08,
          deltoidScale: 1.08,
          chestX: 1.09,
          chestZ: 1.05,
          pecSize: 1.06,
          pecZ: 0.044,
          waistX: 1.02,
          waistZ: 1.0,
          hipX: 0.93,
          gluteZ: 0.96,
          upperArmScale: 1.09,
          forearmScale: 1.06,
          thighScale: 1.04,
          calfScale: 1.04,
        }
      : bodyType === 'feminine'
        ? {
            headScale: 0.96,
            neckScale: 0.88,
            shoulderWidth: 0.91,
            deltoidScale: 0.88,
            chestX: 0.91,
            chestZ: 0.98,
            pecSize: 1.08,
            pecZ: 0.056,
            waistX: 0.83,
            waistZ: 0.88,
            hipX: 1.09,
            gluteZ: 1.12,
            upperArmScale: 0.88,
            forearmScale: 0.88,
            thighScale: 1.02,
            calfScale: 0.92,
          }
        : {
            headScale: 1.0,
            neckScale: 0.99,
            shoulderWidth: 1.0,
            deltoidScale: 0.98,
            chestX: 1.0,
            chestZ: 1.0,
            pecSize: 1.0,
            pecZ: 0.041,
            waistX: 0.94,
            waistZ: 0.94,
            hipX: 1.0,
            gluteZ: 1.0,
            upperArmScale: 0.98,
            forearmScale: 0.98,
            thighScale: 0.99,
            calfScale: 0.98,
          };

  return {
    headScale: base.headScale * (0.94 + (p.headNeck - 1) * 0.6 + 0.06),
    neckScale: base.neckScale * (0.94 + b * 0.12) * p.headNeck,
    shoulderWidth: base.shoulderWidth * (0.95 + b * 0.1) * p.shoulders,
    deltoidScale: base.deltoidScale * bulk * (0.5 + 0.5 * p.shoulders),
    chestX: base.chestX * bulk * p.chest,
    chestZ: base.chestZ * bulk * (0.35 + 0.65 * p.chest),
    pecSize: base.pecSize * bulk * p.chest,
    pecZ: base.pecZ * (0.5 + 0.5 * p.chest),
    waistX: base.waistX * bulk * p.waist,
    waistZ: base.waistZ * bulk * p.waist,
    hipX: base.hipX * (0.94 + b * 0.12) * p.hips,
    gluteZ: base.gluteZ * bulk * p.hips,
    upperArmScale: base.upperArmScale * bulk * p.upperArms,
    forearmScale: base.forearmScale * bulk * p.forearms,
    thighScale: base.thighScale * bulk * p.thighs,
    calfScale: base.calfScale * bulk * p.calves,
  };
}

function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function smax(a: number, b: number, k: number): number {
  return -smin(-a, -b, k);
}

function sdEllipsoid(
  px: number,
  py: number,
  pz: number,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number
): number {
  const x = px - cx;
  const y = py - cy;
  const z = pz - cz;

  const k0x = x / rx;
  const k0y = y / ry;
  const k0z = z / rz;
  const k0 = Math.sqrt(k0x * k0x + k0y * k0y + k0z * k0z);
  if (k0 < 1e-6) return -Math.min(rx, ry, rz);

  const k1x = x / (rx * rx);
  const k1y = y / (ry * ry);
  const k1z = z / (rz * rz);
  const k1 = Math.sqrt(k1x * k1x + k1y * k1y + k1z * k1z);
  return (k0 * (k0 - 1)) / k1;
}

function sdTaperedCapsule(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  ra: number,
  rb: number
): number {
  const pax = px - ax;
  const pay = py - ay;
  const paz = pz - az;
  const bax = bx - ax;
  const bay = by - ay;
  const baz = bz - az;

  const baDot = bax * bax + bay * bay + baz * baz;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay + paz * baz) / baDot));

  const dx = pax - bax * h;
  const dy = pay - bay * h;
  const dz = paz - baz * h;
  const r = ra + (rb - ra) * h;

  return Math.sqrt(dx * dx + dy * dy + dz * dz) - r;
}

function evaluateHumanoidSDF(x: number, y: number, z: number, m: MorphProfile): number {
  const ax = Math.abs(x);

  // Sculpted Head: cranium, cheekbones/face, chin/jaw, subtle nose bridge & ears
  const hs = m.headScale;
  let head = sdEllipsoid(x, y, z, 0, 0.785, -0.008, 0.075 * hs, 0.094 * hs, 0.090 * hs);
  const face = sdEllipsoid(x, y, z, 0, 0.742, 0.022, 0.064 * hs, 0.068 * hs, 0.064 * hs);
  head = smin(head, face, 0.024);
  const jaw = sdTaperedCapsule(
    x,
    y,
    z,
    0,
    0.728,
    0.016,
    0,
    0.674,
    0.036,
    0.050 * hs,
    0.028 * hs
  );
  head = smin(head, jaw, 0.022);
  const nose = sdTaperedCapsule(x, y, z, 0, 0.758, 0.074 * hs, 0, 0.728, 0.088 * hs, 0.010, 0.012);
  head = smin(head, nose, 0.014);
  const ear = sdEllipsoid(ax, y, z, 0.074 * hs, 0.752, -0.004, 0.011, 0.024, 0.015);
  head = smin(head, ear, 0.010);

  // Neck, Sternocleidomastoid & Trapezius
  const neck = sdTaperedCapsule(
    x,
    y,
    z,
    0,
    0.556,
    -0.010,
    0,
    0.692,
    0.002,
    0.054 * m.neckScale,
    0.046 * m.neckScale
  );
  let d = smin(head, neck, 0.022);

  const shoulderX = Math.max(0.155, 0.192 * m.shoulderWidth);
  const traps = sdTaperedCapsule(
    ax,
    y,
    z,
    0.026,
    0.585,
    -0.016,
    shoulderX * 0.88,
    0.500,
    -0.012,
    0.044 * m.neckScale,
    0.040 * m.deltoidScale
  );
  d = smin(d, traps, 0.040);

  // Clavicle subtle ridge
  const clavicle = sdTaperedCapsule(
    ax,
    y,
    z,
    0.022,
    0.525,
    0.068 * m.chestZ,
    shoulderX * 0.86,
    0.510,
    0.026,
    0.016,
    0.018
  );
  d = smin(d, clavicle, 0.022);

  // Torso: ribcage, pectorals, lats/scapulae, abdomen, obliques, pelvis, glutes
  let torso = sdEllipsoid(x, y, z, 0, 0.415, 0.000, 0.152 * m.chestX, 0.154, 0.100 * m.chestZ);

  const pecs = sdEllipsoid(
    ax,
    y,
    z,
    0.068 * m.chestX,
    0.422,
    m.pecZ,
    0.076 * m.pecSize,
    0.062 * m.pecSize,
    0.068 * m.pecSize
  );
  torso = smin(torso, pecs, 0.036);

  const lats = sdTaperedCapsule(
    ax,
    y,
    z,
    0.092 * m.chestX,
    0.455,
    -0.034 * m.chestZ,
    0.076 * m.waistX,
    0.295,
    -0.036 * m.waistZ,
    0.066 * m.chestX,
    0.052 * m.waistX
  );
  torso = smin(torso, lats, 0.046);

  const abdomen = sdEllipsoid(x, y, z, 0, 0.245, 0.008, 0.128 * m.waistX, 0.165, 0.090 * m.waistZ);
  torso = smin(torso, abdomen, 0.072);

  // Smooth iliac / oblique transition so waist flows naturally into hips without a hard shelf
  const obliques = sdTaperedCapsule(
    ax,
    y,
    z,
    0.094 * m.waistX,
    0.26,
    0.002,
    0.104 * m.hipX,
    0.075,
    -0.002,
    0.056 * m.waistX,
    0.070 * m.hipX
  );
  torso = smin(torso, obliques, 0.052);

  const pelvis = sdEllipsoid(x, y, z, 0, 0.052, -0.002, 0.138 * m.hipX, 0.118, 0.094 * m.gluteZ);
  torso = smin(torso, pelvis, 0.068);

  const glutes = sdEllipsoid(
    ax,
    y,
    z,
    0.064 * m.hipX,
    0.018,
    -0.042 * m.gluteZ,
    0.076 * m.hipX,
    0.088,
    0.072 * m.gluteZ
  );
  torso = smin(torso, glutes, 0.048);

  // Subtle dorsal spine groove on back (smooth subtraction)
  const spineGroove = sdTaperedCapsule(
    x,
    y,
    z,
    0,
    0.49,
    -0.116 * m.chestZ,
    0,
    0.10,
    -0.102 * m.waistZ,
    0.024,
    0.022
  );
  torso = smax(torso, -spineGroove, 0.018);

  d = smin(d, torso, 0.040);

  // Arms: deltoid -> bicep/tricep -> elbow -> sculpted forearm -> wrist -> hand + thumb
  const elbowX = shoulderX + 0.082;
  const wristX = elbowX + 0.058;

  const deltoid = sdEllipsoid(
    ax,
    y,
    z,
    shoulderX,
    0.478,
    -0.006,
    0.062 * m.deltoidScale,
    0.068 * m.deltoidScale,
    0.058 * m.deltoidScale
  );
  const upperArm = sdTaperedCapsule(
    ax,
    y,
    z,
    shoulderX + 0.008,
    0.468,
    -0.006,
    elbowX,
    0.214,
    -0.014,
    0.051 * m.upperArmScale,
    0.039 * m.upperArmScale
  );
  const bicepPeak = sdEllipsoid(
    ax,
    y,
    z,
    shoulderX + 0.044,
    0.345,
    0.008,
    0.040 * m.upperArmScale,
    0.078,
    0.042 * m.upperArmScale
  );
  const upperForearm = sdTaperedCapsule(
    ax,
    y,
    z,
    elbowX,
    0.214,
    -0.014,
    elbowX + 0.024,
    0.118,
    0.002,
    0.041 * m.forearmScale,
    0.042 * m.forearmScale
  );
  const lowerForearm = sdTaperedCapsule(
    ax,
    y,
    z,
    elbowX + 0.022,
    0.122,
    0.000,
    wristX,
    -0.036,
    0.018,
    0.041 * m.forearmScale,
    0.026 * m.forearmScale
  );
  const palm = sdEllipsoid(ax, y, z, wristX + 0.012, -0.098, 0.024, 0.017, 0.056, 0.035);
  const fingers = sdTaperedCapsule(
    ax,
    y,
    z,
    wristX + 0.013,
    -0.130,
    0.026,
    wristX + 0.014,
    -0.186,
    0.028,
    0.022,
    0.014
  );
  const thumb = sdTaperedCapsule(
    ax,
    y,
    z,
    wristX + 0.004,
    -0.076,
    0.048,
    wristX - 0.004,
    -0.122,
    0.068,
    0.013,
    0.009
  );

  let arm = smin(deltoid, upperArm, 0.028);
  arm = smin(arm, bicepPeak, 0.028);
  arm = smin(arm, upperForearm, 0.024);
  arm = smin(arm, lowerForearm, 0.022);
  let hand = smin(palm, fingers, 0.016);
  hand = smin(hand, thumb, 0.012);
  arm = smin(arm, hand, 0.018);

  d = smin(d, arm, 0.034);

  // Legs: smooth hip -> thigh -> refined knee -> sculpted calf -> clean ankle -> foot
  const hipJointX = Math.max(0.082, 0.088 * m.hipX);
  const kneeX = Math.max(0.096, hipJointX + 0.010);
  const ankleX = kneeX + 0.004;

  const thigh = sdTaperedCapsule(
    ax,
    y,
    z,
    hipJointX,
    0.032,
    0.002,
    kneeX,
    -0.410,
    0.004,
    0.080 * m.thighScale,
    0.052 * m.thighScale
  );
  const quad = sdEllipsoid(
    ax,
    y,
    z,
    (hipJointX + kneeX) * 0.5,
    -0.20,
    0.018,
    0.060 * m.thighScale,
    0.165,
    0.056 * m.thighScale
  );
  const knee = sdEllipsoid(
    ax,
    y,
    z,
    kneeX,
    -0.418,
    0.010,
    0.042 * (0.55 + 0.45 * m.thighScale),
    0.048,
    0.043 * (0.55 + 0.45 * m.thighScale)
  );
  const upperCalf = sdTaperedCapsule(
    ax,
    y,
    z,
    kneeX,
    -0.422,
    -0.002,
    ankleX,
    -0.575,
    -0.010,
    0.045 * m.calfScale,
    0.050 * m.calfScale
  );
  const lowerCalf = sdTaperedCapsule(
    ax,
    y,
    z,
    ankleX,
    -0.565,
    -0.008,
    ankleX,
    -0.832,
    -0.004,
    0.049 * m.calfScale,
    0.031 * (0.65 + 0.35 * m.calfScale)
  );
  const foot = sdTaperedCapsule(
    ax,
    y,
    z,
    ankleX,
    -0.852,
    -0.016,
    ankleX + 0.006,
    -0.856,
    0.114,
    0.034,
    0.025
  );

  let leg = smin(thigh, quad, 0.042);
  leg = smin(leg, knee, 0.038);
  leg = smin(leg, upperCalf, 0.040);
  leg = smin(leg, lowerCalf, 0.042);
  leg = smin(leg, foot, 0.024);

  d = smin(d, leg, 0.048);

  const floorPlane = -(y + 0.882);
  d = Math.max(d, floorPlane);

  return d;
}

function evaluateGradient(
  x: number,
  y: number,
  z: number,
  m: MorphProfile,
  out: [number, number, number]
): void {
  const e = 0.0022;
  const gx = evaluateHumanoidSDF(x + e, y, z, m) - evaluateHumanoidSDF(x - e, y, z, m);
  const gy = evaluateHumanoidSDF(x, y + e, z, m) - evaluateHumanoidSDF(x, y - e, z, m);
  const gz = evaluateHumanoidSDF(x, y, z + e, m) - evaluateHumanoidSDF(x, y, z - e, m);
  const len = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
  out[0] = gx / len;
  out[1] = gy / len;
  out[2] = gz / len;
}

const CUBE_EDGES: ReadonlyArray<[number, number]> = [
  [0, 1],
  [2, 3],
  [4, 5],
  [6, 7],
  [0, 2],
  [1, 3],
  [4, 6],
  [5, 7],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
];

const CORNER_OFFSETS: ReadonlyArray<[number, number, number]> = [
  [0, 0, 0],
  [1, 0, 0],
  [0, 1, 0],
  [1, 1, 0],
  [0, 0, 1],
  [1, 0, 1],
  [0, 1, 1],
  [1, 1, 1],
];

export function createProceduralHumanoidGeometry(
  params: HumanoidShapeParams = {}
): THREE.BufferGeometry {
  const morph = getMorphProfile(
    params.bodyType ?? 'neutral',
    params.build ?? 0.5,
    params.parts
  );

  // Dynamic X/Z bounds so wide shoulders/chests never clip at grid walls
  const maxWidth = Math.max(0.50, 0.24 * morph.shoulderWidth + 0.26);
  const minX = -maxWidth;
  const maxX = maxWidth;
  const minY = -0.90;
  const maxY = 0.91;
  const minZ = -0.22;
  const maxZ = 0.24;

  const step = 0.0155;
  const nx = Math.ceil((maxX - minX) / step) + 1;
  const ny = Math.ceil((maxY - minY) / step) + 1;
  const nz = Math.ceil((maxZ - minZ) / step) + 1;

  const strideY = nx;
  const strideZ = nx * ny;
  const field = new Float32Array(nx * ny * nz);

  for (let iz = 0; iz < nz; iz++) {
    const wz = minZ + iz * step;
    const zOff = iz * strideZ;
    for (let iy = 0; iy < ny; iy++) {
      const wy = minY + iy * step;
      const yzOff = zOff + iy * strideY;
      for (let ix = 0; ix < nx; ix++) {
        const wx = minX + ix * step;
        field[yzOff + ix] = evaluateHumanoidSDF(wx, wy, wz, morph);
      }
    }
  }

  const cellX = nx - 1;
  const cellY = ny - 1;
  const cellZ = nz - 1;
  const cellStrideY = cellX;
  const cellStrideZ = cellX * cellY;

  const cellToVert = new Int32Array(cellX * cellY * cellZ);
  cellToVert.fill(-1);

  const verts: number[] = [];
  const cornerVals = new Float32Array(8);
  const grad: [number, number, number] = [0, 0, 0];

  for (let iz = 0; iz < cellZ; iz++) {
    const wz = minZ + iz * step;
    for (let iy = 0; iy < cellY; iy++) {
      const wy = minY + iy * step;
      for (let ix = 0; ix < cellX; ix++) {
        const base = iz * strideZ + iy * strideY + ix;
        const v0 = field[base];
        const v1 = field[base + 1];
        const v2 = field[base + strideY];
        const v3 = field[base + strideY + 1];
        const v4 = field[base + strideZ];
        const v5 = field[base + strideZ + 1];
        const v6 = field[base + strideZ + strideY];
        const v7 = field[base + strideZ + strideY + 1];

        const negMask =
          (v0 < 0 ? 1 : 0) |
          (v1 < 0 ? 2 : 0) |
          (v2 < 0 ? 4 : 0) |
          (v3 < 0 ? 8 : 0) |
          (v4 < 0 ? 16 : 0) |
          (v5 < 0 ? 32 : 0) |
          (v6 < 0 ? 64 : 0) |
          (v7 < 0 ? 128 : 0);

        if (negMask === 0 || negMask === 255) continue;

        cornerVals[0] = v0;
        cornerVals[1] = v1;
        cornerVals[2] = v2;
        cornerVals[3] = v3;
        cornerVals[4] = v4;
        cornerVals[5] = v5;
        cornerVals[6] = v6;
        cornerVals[7] = v7;

        let sumX = 0;
        let sumY = 0;
        let sumZ = 0;
        let crossings = 0;

        for (let e = 0; e < 12; e++) {
          const [c0, c1] = CUBE_EDGES[e];
          const a = cornerVals[c0];
          const b = cornerVals[c1];
          if ((a < 0) === (b < 0)) continue;

          const denom = a - b;
          const t = Math.abs(denom) > 1e-7 ? a / denom : 0.5;
          const o0 = CORNER_OFFSETS[c0];
          const o1 = CORNER_OFFSETS[c1];

          sumX += o0[0] + (o1[0] - o0[0]) * t;
          sumY += o0[1] + (o1[1] - o0[1]) * t;
          sumZ += o0[2] + (o1[2] - o0[2]) * t;
          crossings++;
        }

        const wx = minX + ix * step;
        let px = wx + (sumX / crossings) * step;
        let py = wy + (sumY / crossings) * step;
        let pz = wz + (sumZ / crossings) * step;

        for (let iter = 0; iter < 2; iter++) {
          const sdfVal = evaluateHumanoidSDF(px, py, pz, morph);
          if (Math.abs(sdfVal) < 1e-4) break;
          evaluateGradient(px, py, pz, morph, grad);
          px -= sdfVal * grad[0];
          py -= sdfVal * grad[1];
          pz -= sdfVal * grad[2];
        }

        const vertIndex = verts.length / 3;
        verts.push(px, py, pz);
        cellToVert[iz * cellStrideZ + iy * cellStrideY + ix] = vertIndex;
      }
    }
  }

  const indices: number[] = [];

  const emitQuad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) {
      indices.push(a, d, c, a, c, b);
    } else {
      indices.push(a, b, c, a, c, d);
    }
  };

  for (let iz = 1; iz < cellZ; iz++) {
    for (let iy = 1; iy < cellY; iy++) {
      for (let ix = 1; ix < cellX; ix++) {
        const gIdx = iz * strideZ + iy * strideY + ix;
        const v0Neg = field[gIdx] < 0;

        if (v0Neg !== (field[gIdx + 1] < 0)) {
          const c00 = cellToVert[(iz - 1) * cellStrideZ + (iy - 1) * cellStrideY + ix];
          const c10 = cellToVert[(iz - 1) * cellStrideZ + iy * cellStrideY + ix];
          const c11 = cellToVert[iz * cellStrideZ + iy * cellStrideY + ix];
          const c01 = cellToVert[iz * cellStrideZ + (iy - 1) * cellStrideY + ix];
          emitQuad(c00, c10, c11, c01, !v0Neg);
        }

        if (v0Neg !== (field[gIdx + strideY] < 0)) {
          const c00 = cellToVert[(iz - 1) * cellStrideZ + iy * cellStrideY + (ix - 1)];
          const c10 = cellToVert[iz * cellStrideZ + iy * cellStrideY + (ix - 1)];
          const c11 = cellToVert[iz * cellStrideZ + iy * cellStrideY + ix];
          const c01 = cellToVert[(iz - 1) * cellStrideZ + iy * cellStrideY + ix];
          emitQuad(c00, c10, c11, c01, !v0Neg);
        }

        if (v0Neg !== (field[gIdx + strideZ] < 0)) {
          const c00 = cellToVert[iz * cellStrideZ + (iy - 1) * cellStrideY + (ix - 1)];
          const c10 = cellToVert[iz * cellStrideZ + (iy - 1) * cellStrideY + ix];
          const c11 = cellToVert[iz * cellStrideZ + iy * cellStrideY + ix];
          const c01 = cellToVert[iz * cellStrideZ + iy * cellStrideY + (ix - 1)];
          emitQuad(c00, c10, c11, c01, !v0Neg);
        }
      }
    }
  }

  const vertCount = verts.length / 3;
  const positions = new Float32Array(verts);
  const accum = new Float32Array(verts.length);
  const counts = new Uint16Array(vertCount);

  // Two passes of tangential relaxation + exact SDF re-projection for ultra-smooth mesh
  for (let pass = 0; pass < 2; pass++) {
    accum.fill(0);
    counts.fill(0);

    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i];
      const b = indices[i + 1];
      const c = indices[i + 2];

      const addEdge = (u: number, v: number) => {
        accum[u * 3] += positions[v * 3];
        accum[u * 3 + 1] += positions[v * 3 + 1];
        accum[u * 3 + 2] += positions[v * 3 + 2];
        counts[u]++;
      };

      addEdge(a, b);
      addEdge(b, a);
      addEdge(b, c);
      addEdge(c, b);
      addEdge(c, a);
      addEdge(a, c);
    }

    for (let i = 0; i < vertCount; i++) {
      const c = counts[i];
      if (c === 0) continue;
      const i3 = i * 3;
      let px = positions[i3] * 0.65 + (accum[i3] / c) * 0.35;
      let py = positions[i3 + 1] * 0.65 + (accum[i3 + 1] / c) * 0.35;
      let pz = positions[i3 + 2] * 0.65 + (accum[i3 + 2] / c) * 0.35;

      const sdfVal = evaluateHumanoidSDF(px, py, pz, morph);
      evaluateGradient(px, py, pz, morph, grad);
      px -= sdfVal * grad[0];
      py -= sdfVal * grad[1];
      pz -= sdfVal * grad[2];

      positions[i3] = px;
      positions[i3 + 1] = py;
      positions[i3 + 2] = pz;
    }
  }

  const normals = new Float32Array(verts.length);
  const uvs = new Float32Array(vertCount * 2);

  for (let i = 0; i < vertCount; i++) {
    const i3 = i * 3;
    const px = positions[i3];
    const py = positions[i3 + 1];
    const pz = positions[i3 + 2];

    evaluateGradient(px, py, pz, morph, grad);
    normals[i3] = grad[0];
    normals[i3 + 1] = grad[1];
    normals[i3 + 2] = grad[2];

    uvs[i * 2] = Math.atan2(px, pz) / (Math.PI * 2) + 0.5;
    uvs[i * 2 + 1] = (py - minY) / (maxY - minY);
  }

  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3;
    const b = indices[i + 1] * 3;
    const c = indices[i + 2] * 3;

    const e1x = positions[b] - positions[a];
    const e1y = positions[b + 1] - positions[a + 1];
    const e1z = positions[b + 2] - positions[a + 2];

    const e2x = positions[c] - positions[a];
    const e2y = positions[c + 1] - positions[a + 1];
    const e2z = positions[c + 2] - positions[a + 2];

    const fnx = e1y * e2z - e1z * e2y;
    const fny = e1z * e2x - e1x * e2z;
    const fnz = e1x * e2y - e1y * e2x;

    const avgNx = normals[a] + normals[b] + normals[c];
    const avgNy = normals[a + 1] + normals[b + 1] + normals[c + 1];
    const avgNz = normals[a + 2] + normals[b + 2] + normals[c + 2];

    if (fnx * avgNx + fny * avgNy + fnz * avgNz < 0) {
      const tmp = indices[i + 1];
      indices[i + 1] = indices[i + 2];
      indices[i + 2] = tmp;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}
