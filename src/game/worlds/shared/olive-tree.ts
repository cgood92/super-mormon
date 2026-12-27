import * as T from "three";
import {
  mergeGeometries,
  mergeVertices,
} from "three/addons/utils/BufferGeometryUtils.js";
import type { Solid } from "../../physics/physics";
import { markScenery } from "./scenery";

/** Deterministic pseudo-random helper in [0, 1). */
function hash01(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/** Smooth organic tube along a CatmullRom spline using parallel-transport frames. */
export function createTaperedBranchGeometry(
  points: T.Vector3[],
  rStart: number,
  rEnd: number,
  tubularSegments = 10,
  radialSegments = 7,
  options: {
    flareBase?: number;
    flute?: number;
    seed?: number;
    capStart?: boolean;
    capEnd?: boolean;
    barkColors?: [number, number];
  } = {},
): T.BufferGeometry {
  const {
    flareBase = 0,
    flute = 0,
    seed = 0,
    capStart = true,
    capEnd = true,
    barkColors,
  } = options;
  const curve = new T.CatmullRomCurve3(points, false, "centripetal");
  const tangents: T.Vector3[] = [];
  const centers: T.Vector3[] = [];
  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    centers.push(curve.getPoint(t));
    tangents.push(curve.getTangent(t).normalize());
  }

  // Parallel-transport initial normal to prevent ring twisting on vertical trunks.
  const normals: T.Vector3[] = [];
  const binormals: T.Vector3[] = [];
  const upRef =
    Math.abs(tangents[0].y) < 0.92
      ? new T.Vector3(0, 1, 0)
      : new T.Vector3(1, 0, 0);
  const n0 = new T.Vector3().crossVectors(tangents[0], upRef).normalize();
  const b0 = new T.Vector3().crossVectors(tangents[0], n0).normalize();
  normals.push(n0);
  binormals.push(b0);
  const rotAxis = new T.Vector3();
  const rotQuat = new T.Quaternion();
  for (let i = 1; i <= tubularSegments; i++) {
    const n = normals[i - 1].clone();
    rotAxis.crossVectors(tangents[i - 1], tangents[i]);
    if (rotAxis.lengthSq() > 1e-8) {
      rotAxis.normalize();
      const cosA = T.MathUtils.clamp(tangents[i - 1].dot(tangents[i]), -1, 1);
      rotQuat.setFromAxisAngle(rotAxis, Math.acos(cosA));
      n.applyQuaternion(rotQuat);
    }
    n.normalize();
    normals.push(n);
    binormals.push(new T.Vector3().crossVectors(tangents[i], n).normalize());
  }

  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const dark = new T.Color(barkColors?.[0] ?? 0x5d4f40);
  const light = new T.Color(barkColors?.[1] ?? 0x8f7d68);
  const tmpColor = new T.Color();
  const ringStride = radialSegments + 1;

  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    const baseR = T.MathUtils.lerp(rStart, rEnd, Math.pow(t, 0.85));
    const flare =
      flareBase > 0 ? flareBase * Math.pow(Math.max(0, 1 - t / 0.34), 2.1) : 0;
    const topFlare =
      flareBase > 0
        ? flareBase * 0.18 * Math.pow(Math.max(0, t - 0.72) / 0.28, 2)
        : 0;
    const c = centers[i];
    const n = normals[i];
    const b = binormals[i];
    for (let j = 0; j <= radialSegments; j++) {
      const u = j / radialSegments;
      const angle = u * Math.PI * 2;
      const fluteWave =
        flute > 0
          ? 1 +
            flute *
              (0.55 + 0.45 * (1 - t * 0.6)) *
              (0.65 * Math.sin(angle * 5 + t * 2.4 + seed) +
                0.35 * Math.sin(angle * 3 - t * 3.1 + seed * 1.7))
          : 1;
      const r = (baseR + flare + topFlare) * fluteWave;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const px = c.x + (n.x * cos + b.x * sin) * r;
      const py = c.y + (n.y * cos + b.y * sin) * r;
      const pz = c.z + (n.z * cos + b.z * sin) * r;
      positions.push(px, py, pz);
      if (barkColors) {
        const crevice = flute > 0 ? (fluteWave - 1) / (flute * 1.1) : 0;
        const heightShade = T.MathUtils.smoothstep(t, 0.0, 0.55);
        tmpColor
          .copy(dark)
          .lerp(
            light,
            T.MathUtils.clamp(0.28 + heightShade * 0.6 + crevice * 0.28, 0, 1),
          );
        colors.push(tmpColor.r, tmpColor.g, tmpColor.b);
      }
    }
  }

  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * ringStride + j;
      const b = (i + 1) * ringStride + j;
      const c = (i + 1) * ringStride + j + 1;
      const d = i * ringStride + j + 1;
      indices.push(a, d, b, b, d, c);
    }
  }

  if (capStart) {
    const startIdx = positions.length / 3;
    positions.push(centers[0].x, centers[0].y, centers[0].z);
    if (barkColors) colors.push(dark.r, dark.g, dark.b);
    for (let j = 0; j < radialSegments; j++) {
      indices.push(startIdx, j, j + 1);
    }
  }

  if (capEnd) {
    const tip = centers[tubularSegments]
      .clone()
      .addScaledVector(tangents[tubularSegments], rEnd * 0.7);
    const tipIdx = positions.length / 3;
    const baseRing = tubularSegments * ringStride;
    positions.push(tip.x, tip.y, tip.z);
    if (barkColors) colors.push(light.r, light.g, light.b);
    for (let j = 0; j < radialSegments; j++) {
      indices.push(tipIdx, baseRing + j + 1, baseRing + j);
    }
  }

  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  if (barkColors) {
    geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  }
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** A single slender 3D lanceolate olive leaf blade pointing along +Y. */
function singleOliveLeafGeometry(
  length: number,
  width: number,
): T.BufferGeometry {
  const halfW = width * 0.5;
  const thick = Math.max(0.012, width * 0.14);
  const midY = length * 0.48;
  // Diamond blade with subtle upward arch and real thickness (no DoubleSide artifacts).
  const verts = [
    // 0: base, 1: left, 2: right, 3: tip, 4: top ridge, 5: bottom ridge
    0,
    0,
    0,
    -halfW,
    midY,
    thick * 0.25,
    halfW,
    midY,
    thick * 0.25,
    0,
    length,
    -thick * 0.15,
    0,
    midY,
    thick,
    0,
    midY,
    -thick * 0.7,
  ];
  const idx = [
    // Top face
    0, 4, 1, 0, 2, 4, 4, 3, 1, 4, 2, 3,
    // Bottom face
    0, 1, 5, 0, 5, 2, 5, 1, 3, 5, 3, 2,
  ];
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(verts, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** A merged spray of silvery-sage olive leaves along a local +Y twig axis. */
export function createOliveLeafSprayGeometry(
  length = 0.58,
  leafLen = 0.28,
  leafWidth = 0.11,
  pairs = 4,
): T.BufferGeometry {
  const parts: T.BufferGeometry[] = [];
  const baseLeaf = singleOliveLeafGeometry(leafLen, leafWidth);
  const matrix = new T.Matrix4();
  const quat = new T.Quaternion();
  const euler = new T.Euler();
  const pos = new T.Vector3();
  const scl = new T.Vector3();

  for (let i = 0; i < pairs; i++) {
    const t = i / Math.max(1, pairs - 1);
    const y = length * (0.08 + t * 0.78);
    const sizeScale = 0.8 + Math.sin(t * Math.PI) * 0.34;
    const twist = (i % 2) * (Math.PI * 0.42);
    for (const side of [-1, 1]) {
      const g = baseLeaf.clone();
      euler.set(
        0.55 - t * 0.22,
        twist + (side < 0 ? Math.PI : 0),
        side * 0.62,
        "YXZ",
      );
      quat.setFromEuler(euler);
      pos.set(0, y, 0);
      scl.setScalar(sizeScale);
      matrix.compose(pos, quat, scl);
      g.applyMatrix4(matrix);
      parts.push(g);
    }
  }
  // Terminal leaf at tip
  const tip = baseLeaf.clone();
  euler.set(0.18, 0.3, 0);
  quat.setFromEuler(euler);
  matrix.compose(
    new T.Vector3(0, length * 0.88, 0),
    quat,
    new T.Vector3(0.95, 0.95, 0.95),
  );
  tip.applyMatrix4(matrix);
  parts.push(tip);

  // Add subtle top/bottom shading variance across leaves (neutral brightness so mat.color tints it).
  for (let pIdx = 0; pIdx < parts.length; pIdx++) {
    const g = parts[pIdx];
    const count = g.getAttribute("position").count;
    const cols = new Float32Array(count * 3);
    const bright = 0.88 + (pIdx % 3) * 0.08;
    for (let v = 0; v < count; v++) {
      cols[v * 3] = bright;
      cols[v * 3 + 1] = bright;
      cols[v * 3 + 2] = bright;
    }
    g.setAttribute("color", new T.BufferAttribute(cols, 3));
  }
  baseLeaf.dispose();
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  if (!merged) throw new Error("Failed to merge olive leaf spray geometry");
  return merged;
}

/** Organic rounded olive canopy puff with smooth normals and neutral AO vertex colors. */
export function createOliveCanopyPuffGeometry(
  detail = 2,
  seed = 0,
): T.BufferGeometry {
  // IcosahedronGeometry is non-indexed; merge vertices so normals shade smoothly instead of faceting.
  const geo = mergeVertices(new T.IcosahedronGeometry(1, detail), 1e-4);
  const pos = geo.getAttribute("position");
  const cols = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const bump =
      1 +
      0.11 * Math.sin(x * 3.1 + seed * 1.7) * Math.cos(z * 2.7 - seed) +
      0.07 * Math.sin(y * 3.9 + x * 2.2 + seed * 2.3);
    x *= bump;
    y *= bump * (y < 0 ? 0.72 : 0.96);
    z *= bump;
    pos.setXYZ(i, x, y, z);
    // Neutral greyscale vertex AO so per-tree material.color tints cleanly.
    const ao = T.MathUtils.clamp(
      0.76 + (y + 0.75) * 0.22 + (bump - 1) * 0.45,
      0.66,
      1.12,
    );
    cols[i * 3] = ao;
    cols[i * 3 + 1] = ao;
    cols[i * 3 + 2] = ao;
  }
  geo.setAttribute("color", new T.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return geo;
}

/** Organic 3-lobe garden bush geometry grounded cleanly at local y=0. */
export function createOliveShrubGeometry(): T.BufferGeometry {
  const lobes: T.BufferGeometry[] = [];
  const specs = [
    { x: 0, y: 0.28, z: 0, sx: 0.95, sy: 0.78, sz: 0.9, seed: 1.1 },
    { x: 0.52, y: 0.14, z: 0.26, sx: 0.68, sy: 0.62, sz: 0.65, seed: 2.7 },
    { x: -0.46, y: 0.12, z: -0.24, sx: 0.64, sy: 0.56, sz: 0.66, seed: 4.3 },
  ];
  for (const s of specs) {
    const g = createOliveCanopyPuffGeometry(1, s.seed);
    g.scale(s.sx, s.sy, s.sz);
    g.translate(s.x, s.y, s.z);
    lobes.push(g);
  }
  const merged = mergeGeometries(lobes, false);
  lobes.forEach((l) => l.dispose());
  if (!merged) throw new Error("Failed to merge olive shrub geometry");
  // Seat the lowest edge at y = -0.1 so shrubs never hover above soil at any scale.
  merged.computeBoundingBox();
  merged.translate(0, -merged.boundingBox!.min.y - 0.1, 0);
  return merged;
}

/** Graceful curved olive shoot oriented from local origin outward (+X) and upward (+Y). */
export function createOliveShoot(options: {
  length: number;
  rBase: number;
  rTip: number;
  arch?: number;
  spread?: number;
  leafPairs?: number;
  leafScale?: number;
  woodMat: T.Material;
  leafMat: T.Material;
  fork?: boolean;
  name: string;
}): T.Group {
  const {
    length,
    rBase,
    rTip,
    arch = 0.58,
    spread = 0.1,
    leafPairs = 4,
    leafScale = 1,
    woodMat,
    leafMat,
    fork = false,
    name,
  } = options;
  const group = new T.Group();
  group.name = name;
  const pts = [
    new T.Vector3(0, 0, 0),
    new T.Vector3(length * 0.36, length * arch * 0.35, spread * length * 0.25),
    new T.Vector3(length * 0.72, length * arch * 0.78, -spread * length * 0.15),
    new T.Vector3(length, length * arch * 1.15, spread * length * 0.08),
  ];
  const stemGeo = createTaperedBranchGeometry(pts, rBase, rTip, 9, 6);
  const stem = new T.Mesh(stemGeo, woodMat);
  stem.castShadow = true;
  group.add(stem);

  const curve = new T.CatmullRomCurve3(pts);
  const sprayGeo = createOliveLeafSprayGeometry(
    0.5 * leafScale,
    0.29 * leafScale,
    0.115 * leafScale,
    leafPairs,
  );
  const up = new T.Vector3(0, 1, 0);
  const placeSpray = (pos: T.Vector3, dir: T.Vector3, s: number, roll = 0) => {
    const spray = new T.Mesh(sprayGeo, leafMat);
    spray.position.copy(pos);
    spray.quaternion.setFromUnitVectors(up, dir.clone().normalize());
    spray.rotateY(roll);
    spray.scale.setScalar(s);
    spray.castShadow = true;
    group.add(spray);
  };

  const pMid = curve.getPoint(0.56);
  const tMid = curve.getTangent(0.56);
  placeSpray(
    pMid,
    tMid.clone().add(new T.Vector3(0.15, 0.35, 0.32)),
    0.78,
    0.5,
  );
  placeSpray(
    pMid,
    tMid.clone().add(new T.Vector3(0.12, 0.3, -0.32)),
    0.74,
    2.1,
  );
  placeSpray(curve.getPoint(0.84), curve.getTangent(0.84), 0.96, 1.1);

  if (fork) {
    const fStart = curve.getPoint(0.45);
    const fEnd = fStart
      .clone()
      .add(new T.Vector3(length * 0.34, length * arch * 0.56, length * 0.24));
    const fMid = fStart
      .clone()
      .lerp(fEnd, 0.5)
      .add(new T.Vector3(0, length * 0.05, length * 0.06));
    const forkMesh = new T.Mesh(
      createTaperedBranchGeometry(
        [fStart, fMid, fEnd],
        rBase * 0.62,
        rTip * 0.85,
        6,
        5,
      ),
      woodMat,
    );
    forkMesh.castShadow = true;
    group.add(forkMesh);
    placeSpray(
      fStart.clone().lerp(fEnd, 0.68),
      fEnd.clone().sub(fStart),
      0.72,
      -0.8,
    );
  }

  group.children.forEach((child) =>
    markScenery(child, {
      kind: "decoration",
      reason:
        "Small decorative olive shoot attached to a solid trunk or hand socket; no environment support.",
    }),
  );
  return group;
}

/** Snug 3-loop raffia cord wrap hugging a graft union along the +X/up axis. */
export function createGraftTie(
  radius: number,
  cordMat: T.Material,
  name: string,
): T.Group {
  const tie = new T.Group();
  tie.name = name;
  const ringGeo = new T.TorusGeometry(radius, radius * 0.22, 6, 12);
  for (let i = 0; i < 3; i++) {
    const loop = new T.Mesh(ringGeo, cordMat);
    loop.position.x = (i - 1) * radius * 0.34;
    loop.rotation.y = Math.PI / 2;
    loop.rotation.x = (i - 1) * 0.14;
    markScenery(loop, {
      kind: "decoration",
      reason: "Thin raffia tie wrapped tightly around a grafted olive shoot.",
    });
    tie.add(loop);
  }
  return tie;
}

/** Sculpted dark compost mulch mound hugging the base of a solid tree trunk. */
export function createOliveMulchMound(
  innerRadius: number,
  outerRadius: number,
  height: number,
): T.Group {
  const group = new T.Group();
  group.name = "Moist mulch around nourished roots";
  const profile: T.Vector2[] = [
    new T.Vector2(innerRadius, 0.04),
    new T.Vector2(
      innerRadius + (outerRadius - innerRadius) * 0.16,
      height * 0.88,
    ),
    new T.Vector2(innerRadius + (outerRadius - innerRadius) * 0.38, height),
    new T.Vector2(
      innerRadius + (outerRadius - innerRadius) * 0.68,
      height * 0.62,
    ),
    new T.Vector2(outerRadius * 0.92, height * 0.2),
    new T.Vector2(outerRadius, -0.02),
  ];
  const geo = new T.LatheGeometry(profile, 22);
  const pos = geo.getAttribute("position");
  const cols = new Float32Array(pos.count * 3);
  const darkLoam = new T.Color(0x473524);
  const warmMulch = new T.Color(0x6b5338);
  const tmp = new T.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const angle = Math.atan2(z, x);
    const r = Math.hypot(x, z);
    // Gentle organic radial ripple so the mulch mound doesn't look circularly machined.
    if (r > innerRadius + 0.08 && y > 0.0) {
      const wobble =
        1 + 0.07 * Math.sin(angle * 5 + 0.7) + 0.04 * Math.cos(angle * 9);
      pos.setX(i, x * wobble);
      pos.setZ(i, z * wobble);
      pos.setY(i, y * (0.9 + 0.14 * Math.sin(angle * 7 + r * 3)));
    }
    const shade = 0.25 + 0.55 * hash01(i * 1.37 + r * 2.1);
    tmp.copy(darkLoam).lerp(warmMulch, shade);
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute("color", new T.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  const mulchMat = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.96,
  });
  const mound = new T.Mesh(geo, mulchMat);
  mound.receiveShadow = true;
  group.add(mound);

  // Subtle organic earth clods and small river pebbles tucked into the mound surface.
  const clodGeo = new T.IcosahedronGeometry(0.11, 1);
  const pebbleMat = new T.MeshStandardMaterial({
    color: 0x9b8e78,
    roughness: 0.9,
  });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + hash01(i * 4.1) * 0.35;
    const frac = 0.28 + hash01(i * 7.3) * 0.45;
    const r = T.MathUtils.lerp(innerRadius, outerRadius, frac);
    const isPebble = i % 4 === 0;
    const lump = new T.Mesh(clodGeo, isPebble ? pebbleMat : mulchMat);
    const sy = isPebble ? 0.55 : 0.48;
    const s = isPebble
      ? 0.8 + hash01(i * 2.9) * 0.35
      : 1.0 + hash01(i * 5.2) * 0.6;
    lump.scale.set(s, s * sy, s * 0.9);
    lump.position.set(
      Math.cos(a) * r,
      height * (1 - Math.abs(frac - 0.38) * 1.15) * 0.82,
      Math.sin(a) * r,
    );
    lump.rotation.set(0, a, 0);
    group.add(lump);
  }
  group.children.forEach((child) =>
    markScenery(child, {
      kind: "decoration",
      reason:
        "Soft low mulch mound tucked around the existing trunk roots; not a separate walking surface.",
    }),
  );
  return group;
}

export type OliveTreeRefs = {
  trunk: T.Mesh;
  crown: T.Group;
  fruit: T.InstancedMesh;
};

/** Estimate the local outer radius of an olive trunk built with buildOliveTree. */
export function oliveTrunkRadiusAt(y: number, scale: number): number {
  const forkY = 3.05 * scale;
  const maxY = forkY + 0.38 * scale;
  const t = T.MathUtils.clamp((y + 0.03) / (maxY + 0.03), 0, 1);
  const baseR = T.MathUtils.lerp(0.5 * scale, 0.3 * scale, Math.pow(t, 0.85));
  const flare = 0.16 * scale * Math.pow(Math.max(0, 1 - t / 0.34), 2.1);
  return baseR + flare;
}

/**
 * Builds an iconic gnarled Mediterranean olive tree with:
 * - One solid AABB collision shape tightly matched to the trunk.
 * - Organic fluted, flared, slightly curved bark trunk seated flush at y=0.
 * - Structural tapered boughs inside `crown` starting inside the trunk fork,
 *   so shrinking `crown.scale` NEVER detaches the canopy from the trunk.
 * - Multi-cluster sunlit olive-sage foliage puffs with AO vertex shading.
 * - 12 elongated olives tucked snugly along the lower outer edges of the puffs.
 */
export function buildOliveTree(
  root: T.Group,
  solids: Solid[],
  x: number,
  z: number,
  scale = 1,
): OliveTreeRefs {
  const seed = x * 0.17 + z * 0.23;
  const forkY = 3.05 * scale;
  const leanX = Math.sin(seed) * 0.16 * scale;
  const leanZ = Math.cos(seed * 1.3) * 0.14 * scale;

  const trunkPts = [
    new T.Vector3(0, -0.03, 0),
    new T.Vector3(leanX * 0.45, forkY * 0.36, -leanZ * 0.35),
    new T.Vector3(leanX * 0.9, forkY * 0.72, leanZ * 0.65),
    new T.Vector3(0, forkY + 0.38 * scale, 0),
  ];
  const trunkGeo = createTaperedBranchGeometry(
    trunkPts,
    0.5 * scale,
    0.3 * scale,
    12,
    10,
    {
      flareBase: 0.16 * scale,
      flute: 0.11,
      seed,
      capStart: true,
      capEnd: true,
      barkColors: [0x584a3c, 0x8d7c66],
    },
  );
  const barkMat = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
  });
  const trunk = new T.Mesh(trunkGeo, barkMat);
  trunk.position.set(x, 0, z);
  trunk.name = "Olive trunk";
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  root.add(trunk);

  const shape: Solid = {
    x,
    z,
    y: 0,
    w: 0.8 * scale,
    h: 4 * scale,
    d: 0.8 * scale,
  };
  solids.push(shape);
  markScenery(trunk, { kind: "solid", solids: [shape] });

  // Crown pivots at the trunk fork so scaling young/sapling crowns stays fully attached.
  const crown = new T.Group();
  crown.position.set(x, forkY, z);
  root.add(crown);

  // Structural boughs group (kept separate from direct crown Mesh children so foliage color
  // changes in the vineyard story never accidentally tint wooden boughs green).
  const boughs = new T.Group();
  boughs.name = "Olive primary boughs";
  crown.add(boughs);

  const foliageMat = new T.MeshStandardMaterial({
    color: 0x7b9259,
    roughness: 0.9,
    vertexColors: true,
  });

  const puffOffsets: {
    x: number;
    y: number;
    z: number;
    rx: number;
    ry: number;
    rz: number;
  }[] = [];
  const boughCount = 5;
  for (let i = 0; i < boughCount; i++) {
    const angle =
      (i / boughCount) * Math.PI * 2 + hash01(seed + i * 3.1) * 0.42;
    const reach =
      (1.55 + (i % 2) * 0.35 + hash01(seed + i * 5.7) * 0.25) * scale;
    const topY = (1.15 + (i % 3) * 0.24) * scale;
    const start = new T.Vector3(0, -0.35 * scale, 0);
    const mid = new T.Vector3(
      Math.cos(angle) * reach * 0.52,
      topY * 0.46,
      Math.sin(angle) * reach * 0.52,
    );
    const end = new T.Vector3(
      Math.cos(angle) * reach,
      topY,
      Math.sin(angle) * reach,
    );
    const limb = new T.Mesh(
      createTaperedBranchGeometry(
        [start, mid, end],
        0.2 * scale,
        0.07 * scale,
        8,
        7,
        { barkColors: [0x584a3c, 0x8a7964] },
      ),
      barkMat,
    );
    limb.name = "Olive bough";
    limb.castShadow = true;
    markScenery(limb, {
      kind: "decoration",
      reason:
        "Structural upper bough anchored inside solid trunk fork, above standing height.",
    });
    boughs.add(limb);

    // Secondary upward sub-branch for authentic open olive silhouette.
    const subAngle = angle + (i % 2 ? 0.5 : -0.5);
    const subStart = mid.clone().lerp(end, 0.35);
    const subEnd = subStart
      .clone()
      .add(
        new T.Vector3(
          Math.cos(subAngle) * 0.65 * scale,
          0.62 * scale,
          Math.sin(subAngle) * 0.65 * scale,
        ),
      );
    const subLimb = new T.Mesh(
      createTaperedBranchGeometry(
        [subStart, subEnd],
        0.105 * scale,
        0.045 * scale,
        5,
        5,
        { barkColors: [0x5e4f40, 0x8e7d68] },
      ),
      barkMat,
    );
    subLimb.name = "Olive secondary twig";
    subLimb.castShadow = true;
    markScenery(subLimb, {
      kind: "decoration",
      reason:
        "Upper twig anchored inside primary olive bough, above standing height.",
    });
    boughs.add(subLimb);

    puffOffsets.push({
      x: end.x * 1.02,
      y: end.y + 0.16 * scale,
      z: end.z * 1.02,
      rx: (1.02 + hash01(seed + i * 2.3) * 0.24) * scale,
      ry: (0.72 + hash01(seed + i * 4.9) * 0.16) * scale,
      rz: (0.98 + hash01(seed + i * 6.1) * 0.22) * scale,
    });
    puffOffsets.push({
      x: subEnd.x,
      y: subEnd.y + 0.18 * scale,
      z: subEnd.z,
      rx: 0.78 * scale,
      ry: 0.6 * scale,
      rz: 0.78 * scale,
    });
  }
  // Central airy crown cap uniting the five boughs cleanly.
  puffOffsets.push({
    x: 0,
    y: 1.72 * scale,
    z: 0,
    rx: 1.48 * scale,
    ry: 0.88 * scale,
    rz: 1.42 * scale,
  });

  const puffGeos = [
    createOliveCanopyPuffGeometry(2, seed + 0.3),
    createOliveCanopyPuffGeometry(2, seed + 2.1),
    createOliveCanopyPuffGeometry(2, seed + 4.4),
  ];
  for (let i = 0; i < puffOffsets.length; i++) {
    const p = puffOffsets[i];
    const puff = new T.Mesh(puffGeos[i % puffGeos.length], foliageMat);
    puff.position.set(p.x, p.y, p.z);
    puff.scale.set(p.rx, p.ry, p.rz);
    puff.rotation.y = hash01(seed + i * 8.1) * Math.PI * 2;
    puff.name = "High olive canopy";
    puff.castShadow = true;
    puff.receiveShadow = true;
    markScenery(puff, {
      kind: "decoration",
      reason:
        "Foliage above the player; trunk is solid and this tree is not a climbing route.",
    });
    crown.add(puff);
  }

  // Tuck 12 elongated olives snugly into the outer lower rim of the actual canopy puffs.
  const fruitGeo = new T.SphereGeometry(0.11 * scale, 7, 5);
  fruitGeo.scale(0.85, 1.28, 0.85);
  const fruit = new T.InstancedMesh(
    fruitGeo,
    new T.MeshStandardMaterial({ color: 0xcab557, roughness: 0.62 }),
    12,
  );
  const matrix = new T.Matrix4();
  const qFruit = new T.Quaternion();
  const one = new T.Vector3(1, 1, 1);
  for (let i = 0; i < 12; i++) {
    const puff = puffOffsets[i % (puffOffsets.length - 1)];
    const outAngle =
      Math.atan2(puff.z, puff.x) + (i >= puffOffsets.length - 1 ? 0.55 : -0.2);
    const fx = puff.x + Math.cos(outAngle) * puff.rx * 0.72;
    const fy = puff.y - puff.ry * 0.58;
    const fz = puff.z + Math.sin(outAngle) * puff.rz * 0.72;
    matrix.compose(new T.Vector3(fx, fy, fz), qFruit, one);
    fruit.setMatrixAt(i, matrix);
  }
  fruit.name = "Olives";
  fruit.instanceMatrix.needsUpdate = true;
  crown.add(fruit);
  markScenery(fruit, {
    kind: "decoration",
    reason: "Small fruit nestled among high foliage, outside player traversal.",
  });

  return { trunk, crown, fruit };
}
