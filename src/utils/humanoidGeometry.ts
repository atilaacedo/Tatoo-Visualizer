import * as THREE from 'three';

function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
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

function evaluateHumanoidSDF(x: number, y: number, z: number): number {
  const ax = Math.abs(x);

  // Head & Jaw
  let head = sdEllipsoid(x, y, z, 0, 0.78, -0.006, 0.078, 0.098, 0.092);
  const jaw = sdTaperedCapsule(x, y, z, 0, 0.745, 0.012, 0, 0.678, 0.022, 0.056, 0.036);
  head = smin(head, jaw, 0.028);

  // Neck & Trapezius
  const neck = sdTaperedCapsule(x, y, z, 0, 0.560, -0.008, 0, 0.695, 0.002, 0.056, 0.049);
  let d = smin(head, neck, 0.025);

  const traps = sdTaperedCapsule(ax, y, z, 0.025, 0.585, -0.015, 0.168, 0.502, -0.011, 0.047, 0.043);
  d = smin(d, traps, 0.044);

  // Torso: chest, pectorals, upper back, waist, abdomen, pelvis, glutes
  let torso = sdEllipsoid(x, y, z, 0, 0.415, 0.002, 0.158, 0.155, 0.104);
  const pecs = sdEllipsoid(ax, y, z, 0.072, 0.422, 0.040, 0.080, 0.068, 0.072);
  torso = smin(torso, pecs, 0.040);

  const upperBack = sdEllipsoid(ax, y, z, 0.068, 0.435, -0.036, 0.080, 0.098, 0.066);
  torso = smin(torso, upperBack, 0.044);

  const waist = sdEllipsoid(x, y, z, 0, 0.228, 0.004, 0.132, 0.165, 0.092);
  torso = smin(torso, waist, 0.068);

  const pelvis = sdEllipsoid(x, y, z, 0, 0.058, -0.002, 0.148, 0.122, 0.098);
  torso = smin(torso, pelvis, 0.064);

  const glutes = sdEllipsoid(ax, y, z, 0.068, 0.024, -0.044, 0.082, 0.088, 0.076);
  torso = smin(torso, glutes, 0.046);

  d = smin(d, torso, 0.042);

  // Arms (continuous shoulder -> upper arm -> elbow -> forearm -> wrist -> hand)
  const deltoid = sdEllipsoid(ax, y, z, 0.194, 0.478, -0.006, 0.064, 0.068, 0.062);
  const upperArm = sdTaperedCapsule(
    ax,
    y,
    z,
    0.202,
    0.470,
    -0.006,
    0.278,
    0.212,
    -0.014,
    0.052,
    0.040
  );
  const forearm = sdTaperedCapsule(
    ax,
    y,
    z,
    0.278,
    0.212,
    -0.014,
    0.335,
    -0.038,
    0.018,
    0.042,
    0.027
  );
  const hand = sdEllipsoid(ax, y, z, 0.348, -0.108, 0.028, 0.020, 0.074, 0.036);

  let arm = smin(deltoid, upperArm, 0.028);
  arm = smin(arm, forearm, 0.022);
  arm = smin(arm, hand, 0.018);
  d = smin(d, arm, 0.036);

  // Legs (continuous hip -> thigh -> knee -> calf -> ankle -> foot)
  const thigh = sdTaperedCapsule(
    ax,
    y,
    z,
    0.092,
    0.025,
    0.002,
    0.110,
    -0.415,
    0.004,
    0.082,
    0.054
  );
  const knee = sdEllipsoid(ax, y, z, 0.110, -0.418, 0.010, 0.048, 0.054, 0.048);
  const upperCalf = sdTaperedCapsule(
    ax,
    y,
    z,
    0.110,
    -0.425,
    0.000,
    0.115,
    -0.585,
    -0.010,
    0.050,
    0.053
  );
  const lowerCalf = sdTaperedCapsule(
    ax,
    y,
    z,
    0.115,
    -0.575,
    -0.008,
    0.116,
    -0.830,
    -0.004,
    0.051,
    0.033
  );
  const foot = sdTaperedCapsule(
    ax,
    y,
    z,
    0.116,
    -0.852,
    -0.014,
    0.122,
    -0.856,
    0.112,
    0.035,
    0.026
  );

  let leg = smin(thigh, knee, 0.032);
  leg = smin(leg, upperCalf, 0.032);
  leg = smin(leg, lowerCalf, 0.036);
  leg = smin(leg, foot, 0.022);

  d = smin(d, leg, 0.038);

  // Flatten sole slightly so mannequin stands cleanly on studio floor
  const floorPlane = -(y + 0.882);
  d = Math.max(d, floorPlane);

  return d;
}

function evaluateGradient(
  x: number,
  y: number,
  z: number,
  out: [number, number, number]
): void {
  const e = 0.0025;
  const gx = evaluateHumanoidSDF(x + e, y, z) - evaluateHumanoidSDF(x - e, y, z);
  const gy = evaluateHumanoidSDF(x, y + e, z) - evaluateHumanoidSDF(x, y - e, z);
  const gz = evaluateHumanoidSDF(x, y, z + e) - evaluateHumanoidSDF(x, y, z - e);
  const len = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
  out[0] = gx / len;
  out[1] = gy / len;
  out[2] = gz / len;
}

// 12 edges of a unit cube indexed by corner bits (c = dx + 2*dy + 4*dz)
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

export function createProceduralHumanoidGeometry(): THREE.BufferGeometry {
  const minX = -0.44;
  const maxX = 0.44;
  const minY = -0.90;
  const maxY = 0.90;
  const minZ = -0.18;
  const maxZ = 0.20;

  const step = 0.0175;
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
        field[yzOff + ix] = evaluateHumanoidSDF(wx, wy, wz);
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

        // Project vertex cleanly onto the exact SDF zero-level surface
        for (let iter = 0; iter < 2; iter++) {
          const sdfVal = evaluateHumanoidSDF(px, py, pz);
          if (Math.abs(sdfVal) < 1e-4) break;
          evaluateGradient(px, py, pz, grad);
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
        const v0 = field[gIdx];
        const v0Neg = v0 < 0;

        // X-aligned edge from (ix, iy, iz) to (ix + 1, iy, iz)
        const vxNeg = field[gIdx + 1] < 0;
        if (v0Neg !== vxNeg) {
          const c00 = cellToVert[(iz - 1) * cellStrideZ + (iy - 1) * cellStrideY + ix];
          const c10 = cellToVert[(iz - 1) * cellStrideZ + iy * cellStrideY + ix];
          const c11 = cellToVert[iz * cellStrideZ + iy * cellStrideY + ix];
          const c01 = cellToVert[iz * cellStrideZ + (iy - 1) * cellStrideY + ix];
          emitQuad(c00, c10, c11, c01, !v0Neg);
        }

        // Y-aligned edge from (ix, iy, iz) to (ix, iy + 1, iz)
        const vyNeg = field[gIdx + strideY] < 0;
        if (v0Neg !== vyNeg) {
          const c00 = cellToVert[(iz - 1) * cellStrideZ + iy * cellStrideY + (ix - 1)];
          const c10 = cellToVert[iz * cellStrideZ + iy * cellStrideY + (ix - 1)];
          const c11 = cellToVert[iz * cellStrideZ + iy * cellStrideY + ix];
          const c01 = cellToVert[(iz - 1) * cellStrideZ + iy * cellStrideY + ix];
          emitQuad(c00, c10, c11, c01, !v0Neg);
        }

        // Z-aligned edge from (ix, iy, iz) to (ix, iy, iz + 1)
        const vzNeg = field[gIdx + strideZ] < 0;
        if (v0Neg !== vzNeg) {
          const c00 = cellToVert[iz * cellStrideZ + (iy - 1) * cellStrideY + (ix - 1)];
          const c10 = cellToVert[iz * cellStrideZ + (iy - 1) * cellStrideY + ix];
          const c11 = cellToVert[iz * cellStrideZ + iy * cellStrideY + ix];
          const c01 = cellToVert[iz * cellStrideZ + iy * cellStrideY + (ix - 1)];
          emitQuad(c00, c10, c11, c01, !v0Neg);
        }
      }
    }
  }

  // Light vertex relaxation followed by exact SDF re-projection for uniform triangles
  const vertCount = verts.length / 3;
  const positions = new Float32Array(verts);
  const accum = new Float32Array(verts.length);
  const counts = new Uint16Array(vertCount);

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

    const sdfVal = evaluateHumanoidSDF(px, py, pz);
    evaluateGradient(px, py, pz, grad);
    px -= sdfVal * grad[0];
    py -= sdfVal * grad[1];
    pz -= sdfVal * grad[2];

    positions[i3] = px;
    positions[i3 + 1] = py;
    positions[i3 + 2] = pz;
  }

  // Analytical SDF normals and cylindrical UVs
  const normals = new Float32Array(verts.length);
  const uvs = new Float32Array(vertCount * 2);

  for (let i = 0; i < vertCount; i++) {
    const i3 = i * 3;
    const px = positions[i3];
    const py = positions[i3 + 1];
    const pz = positions[i3 + 2];

    evaluateGradient(px, py, pz, grad);
    normals[i3] = grad[0];
    normals[i3 + 1] = grad[1];
    normals[i3 + 2] = grad[2];

    uvs[i * 2] = Math.atan2(px, pz) / (Math.PI * 2) + 0.5;
    uvs[i * 2 + 1] = (py - minY) / (maxY - minY);
  }

  // Verify triangle winding against outward SDF normals (ensure every face points outward)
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
