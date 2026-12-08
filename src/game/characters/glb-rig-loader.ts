import * as T from "three";
import { ROBED_COAT_RIG_GLB_BASE64 } from "./generated/robed-coat-rig-data";
import { TUNIC_RIG_GLB_BASE64 } from "./generated/tunic-rig-data";
import { MORONI_RIG_GLB_BASE64 } from "./generated/moroni-rig-data";

type GlbAccessor = {
  bufferView: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: "SCALAR" | "VEC2" | "VEC3" | "VEC4" | "MAT4";
};

type GlbBufferView = {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
};

type GlbNode = {
  name?: string;
  children?: number[];
  mesh?: number;
  skin?: number;
  translation?: [number, number, number];
  rotation?: [number, number, number, number];
  scale?: [number, number, number];
};

type GlbMesh = {
  name?: string;
  primitives: {
    attributes: Record<string, number>;
    indices?: number;
    material?: number;
  }[];
};

type GlbSkin = {
  inverseBindMatrices?: number;
  joints: number[];
};

type GlbMaterial = {
  name?: string;
  pbrMetallicRoughness?: {
    baseColorFactor?: [number, number, number, number];
    metallicFactor?: number;
    roughnessFactor?: number;
  };
};

type GlbJson = {
  accessors: GlbAccessor[];
  bufferViews: GlbBufferView[];
  nodes: GlbNode[];
  meshes: GlbMesh[];
  materials?: GlbMaterial[];
  skins?: GlbSkin[];
};

export type ParsedPrimitive = {
  name: string;
  materialName: string;
  baseColor: [number, number, number];
  metalness: number;
  roughness: number;
  geometry: T.BufferGeometry;
};

export type ParsedRigTemplate = {
  geometries: Map<string, T.BufferGeometry>;
  primitives: ParsedPrimitive[];
  jointNames: string[];
  jointParents: number[];
  jointPositions: T.Vector3[];
  jointQuaternions: T.Quaternion[];
  jointScales: T.Vector3[];
  inverseBindMatrices: T.Matrix4[];
};

const TYPE_COMPONENTS: Record<GlbAccessor["type"], number> = {
  SCALAR: 1,
  VEC2: 2,
  VEC3: 3,
  VEC4: 4,
  MAT4: 16,
};

function decodeBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function readAccessor(
  json: GlbJson,
  bin: DataView,
  accessorIndex: number,
): Float32Array | Uint16Array | Uint8Array | Uint32Array {
  const acc = json.accessors[accessorIndex];
  const bv = json.bufferViews[acc.bufferView];
  const offset = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const components = TYPE_COMPONENTS[acc.type];
  const total = acc.count * components;

  switch (acc.componentType) {
    case 5126: {
      // FLOAT
      const out = new Float32Array(total);
      for (let i = 0; i < total; i++)
        out[i] = bin.getFloat32(offset + i * 4, true);
      return out;
    }
    case 5123: {
      // UNSIGNED_SHORT
      const out = new Uint16Array(total);
      for (let i = 0; i < total; i++)
        out[i] = bin.getUint16(offset + i * 2, true);
      return out;
    }
    case 5125: {
      // UNSIGNED_INT
      const out = new Uint32Array(total);
      for (let i = 0; i < total; i++)
        out[i] = bin.getUint32(offset + i * 4, true);
      return out;
    }
    case 5121: {
      // UNSIGNED_BYTE
      const out = new Uint8Array(total);
      for (let i = 0; i < total; i++) out[i] = bin.getUint8(offset + i);
      return out;
    }
    default:
      throw new Error(`Unsupported glTF componentType ${acc.componentType}`);
  }
}

function parseGlbTemplate(b64: string): ParsedRigTemplate {
  const bytes = decodeBase64(b64);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, true);
  if (magic !== 0x46546c67) throw new Error("Invalid GLB magic header");

  let cursor = 12;
  let json: GlbJson | null = null;
  let binView: DataView | null = null;

  while (cursor < bytes.byteLength) {
    const chunkLen = view.getUint32(cursor, true);
    const chunkType = view.getUint32(cursor + 4, true);
    const chunkStart = cursor + 8;
    if (chunkType === 0x4e4f534a) {
      const text = new TextDecoder().decode(
        bytes.subarray(chunkStart, chunkStart + chunkLen),
      );
      json = JSON.parse(text) as GlbJson;
    } else if (chunkType === 0x004e4942) {
      binView = new DataView(
        bytes.buffer,
        bytes.byteOffset + chunkStart,
        chunkLen,
      );
    }
    cursor = chunkStart + chunkLen;
  }

  if (!json || !binView) throw new Error("Incomplete GLB chunks");

  const skin = json.skins?.[0];
  if (!skin) throw new Error("GLB rig is missing skin/armature");

  const nodeToJoint = new Map<number, number>();
  skin.joints.forEach((nodeIdx, jointIdx) =>
    nodeToJoint.set(nodeIdx, jointIdx),
  );

  const jointParents = new Array<number>(skin.joints.length).fill(-1);
  json.nodes.forEach((node, nodeIdx) => {
    const parentJoint = nodeToJoint.get(nodeIdx);
    if (parentJoint === undefined || !node.children) return;
    for (const childNode of node.children) {
      const childJoint = nodeToJoint.get(childNode);
      if (childJoint !== undefined) jointParents[childJoint] = parentJoint;
    }
  });

  const jointNames: string[] = [];
  const jointPositions: T.Vector3[] = [];
  const jointQuaternions: T.Quaternion[] = [];
  const jointScales: T.Vector3[] = [];

  for (const nodeIdx of skin.joints) {
    const node = json.nodes[nodeIdx];
    jointNames.push(node.name ?? `bone-${nodeIdx}`);
    jointPositions.push(
      node.translation
        ? new T.Vector3(...node.translation)
        : new T.Vector3(0, 0, 0),
    );
    jointQuaternions.push(
      node.rotation
        ? new T.Quaternion(...node.rotation)
        : new T.Quaternion(0, 0, 0, 1),
    );
    jointScales.push(
      node.scale ? new T.Vector3(...node.scale) : new T.Vector3(1, 1, 1),
    );
  }

  const inverseBindMatrices: T.Matrix4[] = [];
  if (skin.inverseBindMatrices !== undefined) {
    const raw = readAccessor(
      json,
      binView,
      skin.inverseBindMatrices,
    ) as Float32Array;
    for (let i = 0; i < skin.joints.length; i++) {
      const m = new T.Matrix4();
      m.fromArray(raw, i * 16);
      inverseBindMatrices.push(m);
    }
  } else {
    for (let i = 0; i < skin.joints.length; i++)
      inverseBindMatrices.push(new T.Matrix4());
  }

  const geometries = new Map<string, T.BufferGeometry>();
  const primitives: ParsedPrimitive[] = [];
  for (const node of json.nodes) {
    if (node.mesh === undefined) continue;
    const meshDef = json.meshes[node.mesh];
    const baseName = node.name ?? meshDef.name ?? `mesh-${node.mesh}`;
    for (let pIdx = 0; pIdx < meshDef.primitives.length; pIdx++) {
      const prim = meshDef.primitives[pIdx];
      const geom = new T.BufferGeometry();
      const pos = readAccessor(
        json,
        binView,
        prim.attributes.POSITION,
      ) as Float32Array;
      geom.setAttribute("position", new T.BufferAttribute(pos, 3));

      if (prim.attributes.NORMAL !== undefined) {
        const norm = readAccessor(
          json,
          binView,
          prim.attributes.NORMAL,
        ) as Float32Array;
        geom.setAttribute("normal", new T.BufferAttribute(norm, 3));
      }
      if (prim.attributes.JOINTS_0 !== undefined) {
        const rawJoints = readAccessor(json, binView, prim.attributes.JOINTS_0);
        const joints =
          rawJoints instanceof Uint16Array
            ? rawJoints
            : Uint16Array.from(rawJoints);
        geom.setAttribute("skinIndex", new T.Uint16BufferAttribute(joints, 4));
      }
      if (prim.attributes.WEIGHTS_0 !== undefined) {
        const rawWeights = readAccessor(
          json,
          binView,
          prim.attributes.WEIGHTS_0,
        );
        const weights =
          rawWeights instanceof Float32Array
            ? rawWeights
            : Float32Array.from(rawWeights, (v) => v / 255);
        geom.setAttribute(
          "skinWeight",
          new T.Float32BufferAttribute(weights, 4),
        );
      }
      if (prim.indices !== undefined) {
        const idx = readAccessor(json, binView, prim.indices);
        geom.setIndex(new T.BufferAttribute(idx, 1));
      }
      if (!geom.getAttribute("normal")) geom.computeVertexNormals();
      geom.computeBoundingBox();
      geom.computeBoundingSphere();

      const matDef =
        prim.material !== undefined
          ? json.materials?.[prim.material]
          : undefined;
      const pbr = matDef?.pbrMetallicRoughness;
      const bc = pbr?.baseColorFactor ?? [0.8, 0.8, 0.8, 1];
      const matName = matDef?.name ?? `mat-${prim.material ?? pIdx}`;
      const primName =
        meshDef.primitives.length === 1 ? baseName : `${baseName}:${matName}`;

      if (pIdx === 0) geometries.set(baseName, geom);
      primitives.push({
        name: primName,
        materialName: matName,
        baseColor: [bc[0], bc[1], bc[2]],
        metalness: pbr?.metallicFactor ?? 0,
        roughness: pbr?.roughnessFactor ?? 0.82,
        geometry: geom,
      });
    }
  }

  return {
    geometries,
    primitives,
    jointNames,
    jointParents,
    jointPositions,
    jointQuaternions,
    jointScales,
    inverseBindMatrices,
  };
}

let cachedRobedCoatTemplate: ParsedRigTemplate | null = null;
let cachedTunicTemplate: ParsedRigTemplate | null = null;
let cachedMoroniTemplate: ParsedRigTemplate | null = null;

export function getRobedCoatRigTemplate(): ParsedRigTemplate {
  if (!cachedRobedCoatTemplate) {
    cachedRobedCoatTemplate = parseGlbTemplate(ROBED_COAT_RIG_GLB_BASE64);
  }
  return cachedRobedCoatTemplate;
}

export function getTunicRigTemplate(): ParsedRigTemplate {
  if (!cachedTunicTemplate) {
    cachedTunicTemplate = parseGlbTemplate(TUNIC_RIG_GLB_BASE64);
  }
  return cachedTunicTemplate;
}

export function getMoroniRigTemplate(): ParsedRigTemplate {
  if (!cachedMoroniTemplate) {
    cachedMoroniTemplate = parseGlbTemplate(MORONI_RIG_GLB_BASE64);
  }
  return cachedMoroniTemplate;
}

/**
 * Apply subtle, natural feminine silhouette shaping (gentle waist taper,
 * soft chest contour, softly flared skirt/hips — tasteful, not overdone).
 */
function applyFeminineSilhouette(geom: T.BufferGeometry) {
  const pos = geom.getAttribute("position") as T.BufferAttribute | undefined;
  if (!pos) return;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);

    // Gentle waist cinch centered at y = 0.96
    const waistBell = Math.exp(-Math.pow((y - 0.96) / 0.14, 2));
    // Slightly narrower shoulders above y = 1.24
    const shoulderT = T.MathUtils.smoothstep(y, 1.2, 1.38);
    // Softly flared hips/skirt below y = 0.80
    const hipFlare =
      Math.exp(-Math.pow((y - 0.62) / 0.28, 2)) * 0.055 +
      (1 - T.MathUtils.smoothstep(y, 0.22, 0.72)) * 0.04;
    // Subtle natural chest curve on front torso (z > 0, |x| < 0.24)
    const bustBell =
      Math.exp(-Math.pow((y - 1.18) / 0.085, 2)) *
      T.MathUtils.smoothstep(z, 0.08, 0.2) *
      (1 - T.MathUtils.smoothstep(Math.abs(x), 0.16, 0.28));

    const radialScale = 1 - 0.14 * waistBell - 0.05 * shoulderT + hipFlare;
    // Keep outer sleeves/hands proportional while tapering torso/waist/hips
    const torsoMask = 1 - T.MathUtils.smoothstep(Math.abs(x), 0.34, 0.41);
    const sx = T.MathUtils.lerp(1 - 0.04 * shoulderT, radialScale, torsoMask);
    const sz = T.MathUtils.lerp(1, radialScale, torsoMask);

    x *= sx;
    z = z * sz + 0.022 * bustBell;
    pos.setXYZ(i, x, y, z);
  }
  pos.needsUpdate = true;
  geom.computeVertexNormals();
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
}

export type GlbRigArchetype = "robed-coat" | "tunic";

export type RobedCoatMaterials = {
  coat: T.Material;
  tunic: T.Material;
  underside: T.Material;
  trim: T.Material;
  regalTrim?: T.Material;
  skin: T.Material;
  trouser: T.Material;
  sandal: T.Material;
};

export type InstantiatedGlbBody = {
  rootBone: T.Bone;
  bones: Map<string, T.Bone>;
  skeleton: T.Skeleton;
  meshes: Map<string, T.SkinnedMesh>;
  restQuaternions: Map<string, T.Quaternion>;
  restPositions: Map<string, T.Vector3>;
  dispose(): void;
};

/**
 * Instantiate a Blender-generated single-shell rig ("robed-coat" or "tunic")
 * with a unified 9-bone humanoid skeleton and caller-supplied materials.
 */
export function instantiateRobedCoatRig(
  parent: T.Group,
  materials: RobedCoatMaterials,
  options: {
    archetype?: GlbRigArchetype;
    regalTrim?: boolean;
    feminine?: boolean;
  } = {},
): InstantiatedGlbBody {
  const archetype = options.archetype ?? "robed-coat";
  const tpl =
    archetype === "tunic" ? getTunicRigTemplate() : getRobedCoatRigTemplate();
  const boneArray: T.Bone[] = [];
  const bones = new Map<string, T.Bone>();
  const restQuaternions = new Map<string, T.Quaternion>();
  const restPositions = new Map<string, T.Vector3>();

  for (let i = 0; i < tpl.jointNames.length; i++) {
    const bone = new T.Bone();
    bone.name = tpl.jointNames[i];
    bone.position.copy(tpl.jointPositions[i]);
    bone.quaternion.copy(tpl.jointQuaternions[i]);
    bone.scale.copy(tpl.jointScales[i]);
    boneArray.push(bone);
    bones.set(bone.name, bone);
    restQuaternions.set(bone.name, tpl.jointQuaternions[i].clone());
    restPositions.set(bone.name, tpl.jointPositions[i].clone());
  }

  let rootBone = boneArray[0];
  for (let i = 0; i < boneArray.length; i++) {
    const parentIdx = tpl.jointParents[i];
    if (parentIdx >= 0) {
      boneArray[parentIdx].add(boneArray[i]);
    } else {
      rootBone = boneArray[i];
    }
  }
  parent.add(rootBone);

  const skeleton = new T.Skeleton(
    boneArray,
    tpl.inverseBindMatrices.map((m) => m.clone()),
  );

  const materialByMesh: Record<string, T.Material | undefined> = {
    "flowing-mantle": materials.coat,
    "continuous-robe-and-sleeves": materials.tunic,
    "visible-front-tunic": materials.tunic,
    "robe-underside": materials.underside,
    "leather-belt": materials.trim,
    "left-regal-embroidery": options.regalTrim
      ? (materials.regalTrim ?? materials.trim)
      : undefined,
    "right-regal-embroidery": options.regalTrim
      ? (materials.regalTrim ?? materials.trim)
      : undefined,
    "left-hand": materials.skin,
    "right-hand": materials.skin,
    "left-trouser": materials.trouser,
    "right-trouser": materials.trouser,
    "left-sandal": materials.sandal,
    "right-sandal": materials.sandal,
  };

  const meshes = new Map<string, T.SkinnedMesh>();
  const clonedGeometries: T.BufferGeometry[] = [];
  parent.updateMatrixWorld(true);

  const feminineShaped = new Set([
    "flowing-mantle",
    "continuous-robe-and-sleeves",
    "visible-front-tunic",
    "robe-underside",
    "leather-belt",
    "left-regal-embroidery",
    "right-regal-embroidery",
  ]);

  for (const [name, sourceGeom] of tpl.geometries.entries()) {
    const mat = materialByMesh[name];
    if (!mat) continue;
    const geom = sourceGeom.clone();
    if (options.feminine && feminineShaped.has(name)) {
      applyFeminineSilhouette(geom);
    }
    clonedGeometries.push(geom);
    const skinned = new T.SkinnedMesh(geom, mat);
    skinned.name = name;
    skinned.castShadow = true;
    skinned.receiveShadow = true;
    parent.add(skinned);
    skinned.bind(skeleton, new T.Matrix4());
    skinned.boundingSphere = new T.Sphere(new T.Vector3(0, 1, 0), 2.3);
    meshes.set(name, skinned);
  }

  return {
    rootBone,
    bones,
    skeleton,
    meshes,
    restQuaternions,
    restPositions,
    dispose() {
      skeleton.dispose();
      clonedGeometries.forEach((g) => g.dispose());
    },
  };
}

/**
 * Instantiate Captain Moroni's single-shell, full-skeleton Blender GLB rig
 * with all PBR materials (bronze, gold, cream Roman skirt, crimson cape, skin, leather).
 */
export function instantiateMoroniRig(parent: T.Group): InstantiatedGlbBody {
  const tpl = getMoroniRigTemplate();
  const boneArray: T.Bone[] = [];
  const bones = new Map<string, T.Bone>();
  const restQuaternions = new Map<string, T.Quaternion>();
  const restPositions = new Map<string, T.Vector3>();

  for (let i = 0; i < tpl.jointNames.length; i++) {
    const bone = new T.Bone();
    bone.name = tpl.jointNames[i];
    bone.position.copy(tpl.jointPositions[i]);
    bone.quaternion.copy(tpl.jointQuaternions[i]);
    bone.scale.copy(tpl.jointScales[i]);
    boneArray.push(bone);
    bones.set(bone.name, bone);
    restQuaternions.set(bone.name, tpl.jointQuaternions[i].clone());
    restPositions.set(bone.name, tpl.jointPositions[i].clone());
  }

  let rootBone = boneArray[0];
  for (let i = 0; i < boneArray.length; i++) {
    const parentIdx = tpl.jointParents[i];
    if (parentIdx >= 0) {
      boneArray[parentIdx].add(boneArray[i]);
    } else {
      rootBone = boneArray[i];
    }
  }
  parent.add(rootBone);

  const skeleton = new T.Skeleton(
    boneArray,
    tpl.inverseBindMatrices.map((m) => m.clone()),
  );

  const meshes = new Map<string, T.SkinnedMesh>();
  const clonedGeometries: T.BufferGeometry[] = [];
  const createdMaterials = new Map<string, T.MeshStandardMaterial>();
  parent.updateMatrixWorld(true);

  for (const prim of tpl.primitives) {
    let mat = createdMaterials.get(prim.materialName);
    if (!mat) {
      const color = new T.Color().setRGB(
        prim.baseColor[0],
        prim.baseColor[1],
        prim.baseColor[2],
      );
      mat = new T.MeshStandardMaterial({
        color,
        metalness: prim.metalness,
        roughness: prim.roughness,
      });
      createdMaterials.set(prim.materialName, mat);
    }
    const geom = prim.geometry.clone();
    clonedGeometries.push(geom);
    const skinned = new T.SkinnedMesh(geom, mat);
    skinned.name = prim.name;
    skinned.castShadow = true;
    skinned.receiveShadow = true;
    parent.add(skinned);
    skinned.bind(skeleton, new T.Matrix4());
    skinned.boundingSphere = new T.Sphere(new T.Vector3(0, 1, 0), 2.5);
    meshes.set(prim.name, skinned);
  }

  return {
    rootBone,
    bones,
    skeleton,
    meshes,
    restQuaternions,
    restPositions,
    dispose() {
      skeleton.dispose();
      clonedGeometries.forEach((g) => g.dispose());
      createdMaterials.forEach((m) => m.dispose());
    },
  };
}
