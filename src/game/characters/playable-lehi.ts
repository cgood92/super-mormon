import { moroniHeight, isMoroniHeadPart } from "./moroni-commander";
import * as T from "three";
import { createClothNormalUpdater } from "./cloth-normals";
import type { CharacterState, CharacterRole } from "./character-types";
import { createMotionDriver } from "./character-motion";
import { acquireCharacterModel } from "./character-model-cache";
import {
  instantiateRobedCoatRig,
  instantiateMoroniRig,
  type InstantiatedGlbBody,
} from "./glb-rig-loader";

export function createSculptedCharacterRig(
  role: CharacterRole,
  options: { quality?: "hero" | "npc" | "crowd" } = {},
): {
  group: T.Group;
  sockets: { leftHand: T.Group; rightHand: T.Group; back: T.Group };
  update(dt: number, state: CharacterState): void;
  dispose(): void;
} {
  const height = role === "moroni" ? moroniHeight : (y: number) => y;
  const driver = createMotionDriver(role);
  const model = acquireCharacterModel(role, options.quality ?? "npc");
  const group = new T.Group();
  group.name = `${role}-character`;
  group.userData = { ...model.group.userData };
  const actorScale = role === "child" ? 1.15 / 2 : 0.825;
  const body = new T.Group();
  body.name = "body";
  body.rotation.order = "YXZ";
  group.add(body);
  body.add(model.group);

  const driverBody = driver.group.getObjectByName("body")!;
  const driverHead = driver.group.getObjectByName("head")!;
  const driverArms = [
    driver.group.getObjectByName("left-arm")!,
    driver.group.getObjectByName("right-arm")!,
  ];
  const driverLegs = [
    driver.group.getObjectByName("left-leg")!,
    driver.group.getObjectByName("right-leg")!,
  ];
  const driverKnees = [
    driver.group.getObjectByName("left-knee")!,
    driver.group.getObjectByName("right-knee")!,
  ];
  const driverFeet = [
    driver.group.getObjectByName("left-foot")!,
    driver.group.getObjectByName("right-foot")!,
  ];

  // Use single-shell, full-skeleton Blender GLB rigs for all ancient characters
  // (robed-coat, regal, undertunic, armored warriors, and Captain Moroni).
  // Missionary (modern short shirt + slacks) keeps his dedicated modern silhouette.
  const useGlbMoroni = role === "moroni";
  const useGlbRobedCoat = role !== "moroni" && role !== "missionary";
  const isFemale =
    role === "sariah" ||
    role === "wife" ||
    role === "lamans-wife" ||
    role === "lemuels-wife" ||
    role === "maidservant";
  const hasMantle = !!model.group.getObjectByName("flowing-mantle");
  const hasRegalTrim = !!model.group.getObjectByName("left-regal-embroidery");

  let glbBody: InstantiatedGlbBody | null = null;
  const glbMaterialsToDispose: T.Material[] = [];
  let skeleton: T.Skeleton;
  const skinnedGarments: T.SkinnedMesh[] = [];
  let armPivots: T.Object3D[];
  let legPivots: T.Object3D[];
  let kneePivots: T.Object3D[];
  let footPivots: T.Object3D[];

  if (useGlbMoroni) {
    // Replace all stacked procedural Moroni body/armor meshes with the unified
    // single-shell Blender GLB warrior rig (eliminates cape/skirt/bracer/greave clipping).
    for (const oldName of [
      "continuous-robe-and-sleeves",
      "visible-front-tunic",
      "continuous-folded-robe",
      "leather-belt",
      "left-hand",
      "right-hand",
      "left-trouser",
      "right-trouser",
      "left-sandal",
      "right-sandal",
      "moroni-breastplate",
      "moroni-backplate",
      "moroni-cuirass-seams",
      "moroni-left-cuirass-side",
      "moroni-right-cuirass-side",
      "moroni-left-pauldron",
      "moroni-right-pauldron",
      "moroni-left-bracer",
      "moroni-right-bracer",
      "moroni-left-greave",
      "moroni-right-greave",
      "moroni-left-greave-trim",
      "moroni-right-greave-trim",
      "moroni-roman-skirt",
      "moroni-belt",
      "moroni-cuirass-emblem",
      "moroni-half-cloak",
      "moroni-cloak-fold",
      "moroni-cloak-clasp",
      "moroni-shield",
      "moroni-shield-bronze-work",
      "moroni-sheathed-sword",
      "moroni-sword-guard",
    ]) {
      model.group.getObjectByName(oldName)?.removeFromParent();
    }
    glbBody = instantiateMoroniRig(model.group);
    // Match Moroni's heroic moroniHeight coordinate space so his collar meets his head cleanly
    glbBody.rootBone.scale.setScalar(height(1.49) / 1.49);
    skeleton = glbBody.skeleton;
    glbBody.meshes.forEach((m) => skinnedGarments.push(m));
    armPivots = [
      glbBody.bones.get("left-arm")!,
      glbBody.bones.get("right-arm")!,
    ];
    legPivots = [
      glbBody.bones.get("left-leg")!,
      glbBody.bones.get("right-leg")!,
    ];
    kneePivots = [
      glbBody.bones.get("left-knee")!,
      glbBody.bones.get("right-knee")!,
    ];
    footPivots = [
      glbBody.bones.get("left-foot")!,
      glbBody.bones.get("right-foot")!,
    ];
  } else if (useGlbRobedCoat) {
    const pickMat = (name: string, fallbackHex: number) => {
      const m = model.group.getObjectByName(name) as T.Mesh | undefined;
      const src = m
        ? Array.isArray(m.material)
          ? m.material[0]
          : m.material
        : undefined;
      const mat = src
        ? src.clone()
        : new T.MeshStandardMaterial({ color: fallbackHex, roughness: 0.85 });
      if ("vertexColors" in mat) mat.vertexColors = false;
      mat.needsUpdate = true;
      glbMaterialsToDispose.push(mat);
      return mat;
    };
    const coatMat = pickMat("flowing-mantle", 0x477d82);
    const tunicMat = pickMat("continuous-robe-and-sleeves", 0xe4d2ae);
    const undersideMat = (hasMantle ? coatMat : tunicMat).clone();
    if ("color" in undersideMat && undersideMat.color instanceof T.Color) {
      undersideMat.color.multiplyScalar(0.55);
    }
    if ("roughness" in undersideMat) undersideMat.roughness = 0.96;
    undersideMat.needsUpdate = true;
    glbMaterialsToDispose.push(undersideMat);
    const glbMats = {
      coat: coatMat,
      tunic: tunicMat,
      underside: undersideMat,
      trim: pickMat("leather-belt", 0x57402d),
      regalTrim: hasRegalTrim
        ? pickMat("left-regal-embroidery", 0xcba45d)
        : undefined,
      skin: pickMat("left-hand", 0xbd8c69),
      trouser: pickMat("left-trouser", 0xe4d2ae),
      sandal: pickMat("left-sandal", 0x57402d),
    };
    for (const oldName of [
      "flowing-mantle",
      "continuous-robe-and-sleeves",
      "visible-front-tunic",
      "continuous-folded-robe",
      "mantle-edge",
      "leather-belt",
      "left-regal-embroidery",
      "right-regal-embroidery",
      "left-hand",
      "right-hand",
      "left-trouser",
      "right-trouser",
      "left-sandal",
      "right-sandal",
    ]) {
      const oldMesh = model.group.getObjectByName(oldName);
      oldMesh?.removeFromParent();
    }
    glbBody = instantiateRobedCoatRig(model.group, glbMats, {
      archetype: hasMantle ? "robed-coat" : "tunic",
      regalTrim: hasRegalTrim,
      feminine: isFemale,
    });
    skeleton = glbBody.skeleton;
    glbBody.meshes.forEach((m) => skinnedGarments.push(m));
    armPivots = [
      glbBody.bones.get("left-arm")!,
      glbBody.bones.get("right-arm")!,
    ];
    legPivots = [
      glbBody.bones.get("left-leg")!,
      glbBody.bones.get("right-leg")!,
    ];
    kneePivots = [
      glbBody.bones.get("left-knee")!,
      glbBody.bones.get("right-knee")!,
    ];
    footPivots = [
      glbBody.bones.get("left-foot")!,
      glbBody.bones.get("right-foot")!,
    ];
  } else {
    // The broad sculpted shirt is skinned at the sleeve roots. The fused
    // shoulder/torso mesh remains continuous as the arms swing or reach.
    const shirt = model.group.getObjectByName(
      "continuous-robe-and-sleeves",
    ) as T.Mesh;
    const rootBone = new T.Bone();
    rootBone.name = "torso-bone";
    const armBones = [-1, 1].map((side) => {
      const bone = new T.Bone();
      bone.name = side < 0 ? "left-arm" : "right-arm";
      bone.position.set(side * 0.385, height(1.3), 0);
      rootBone.add(bone);
      return bone;
    });
    const legBones = [-1, 1].map((side) => {
      const bone = new T.Bone();
      bone.name = side < 0 ? "left-leg" : "right-leg";
      bone.position.set(side * 0.205, height(0.72), 0);
      rootBone.add(bone);
      return bone;
    });
    model.group.add(rootBone);
    skeleton = new T.Skeleton([rootBone, ...armBones, ...legBones]);
    const bindGarment = (mesh: T.Mesh) => {
      const positions = mesh.geometry.getAttribute(
        "position",
      ) as T.BufferAttribute;
      const indices = new Uint16Array(positions.count * 4);
      const weights = new Float32Array(positions.count * 4);
      const isRomanSkirt = mesh.name === "moroni-roman-skirt";
      for (let i = 0; i < positions.count; i++) {
        const x = positions.getX(i),
          y = positions.getY(i);
        if (isRomanSkirt) {
          // Single-piece Roman skirt: anchored cleanly over waist/upper-hip (torso=0),
          // smoothly flexing with left-leg (bone 3) and right-leg (bone 4) below y=0.80.
          const legFactor =
            (1 - T.MathUtils.smoothstep(y, height(0.51), height(0.8))) * 0.62;
          const rightShare = T.MathUtils.smoothstep(x, -0.18, 0.18);
          const wRight = legFactor * rightShare;
          const wLeft = legFactor * (1 - rightShare);
          const wTorso = Math.max(0, 1 - wLeft - wRight);
          indices[i * 4] = 0;
          weights[i * 4] = wTorso;
          indices[i * 4 + 1] = 3;
          weights[i * 4 + 1] = wLeft;
          indices[i * 4 + 2] = 4;
          weights[i * 4 + 2] = wRight;
          continue;
        }
        const isMantle = mesh.name === "flowing-mantle";
        const armWeight =
          T.MathUtils.smoothstep(Math.abs(x), isMantle ? 0.35 : 0.22, 0.48) *
          (1 - T.MathUtils.smoothstep(y, 1.4, 1.6)) *
          T.MathUtils.smoothstep(
            y,
            isMantle ? 0.95 : 0.72,
            isMantle ? 1.08 : 0.85,
          );
        indices[i * 4] = 0;
        weights[i * 4] = 1 - armWeight;
        indices[i * 4 + 1] = x < 0 ? 1 : 2;
        weights[i * 4 + 1] = armWeight;
      }
      mesh.geometry.setAttribute(
        "skinIndex",
        new T.Uint16BufferAttribute(indices, 4),
      );
      mesh.geometry.setAttribute(
        "skinWeight",
        new T.Float32BufferAttribute(weights, 4),
      );
      const skinned = new T.SkinnedMesh(mesh.geometry, mesh.material);
      skinned.name = mesh.name;
      skinned.castShadow = skinned.receiveShadow = true;
      const parent = mesh.parent ?? model.group;
      parent.remove(mesh);
      parent.add(skinned);
      model.group.updateMatrixWorld(true);
      skinned.bind(skeleton);
      skinned.boundingSphere = new T.Sphere(new T.Vector3(0, 1, 0), 2.3);
      skinnedGarments.push(skinned);
      return skinned;
    };
    bindGarment(shirt);
    const mantle = model.group.getObjectByName("flowing-mantle") as
      T.Mesh | undefined;
    if (mantle) bindGarment(mantle);
    const romanSkirt = model.group.getObjectByName("moroni-roman-skirt") as
      T.Mesh | undefined;
    if (romanSkirt) bindGarment(romanSkirt);
    for (const name of ["left-regal-embroidery", "right-regal-embroidery"]) {
      const trim = model.group.getObjectByName(name) as T.Mesh | undefined;
      if (trim) bindGarment(trim);
    }

    armPivots = armBones;
    legPivots = legBones;
    kneePivots = legPivots.map((leg, i) => {
      const knee = new T.Group();
      knee.name = i === 0 ? "left-knee" : "right-knee";
      knee.position.y = height(0.37) - height(0.72);
      leg.add(knee);
      return knee;
    });
    footPivots = kneePivots.map((knee, i) => {
      const foot = new T.Group();
      foot.name = i === 0 ? "left-foot" : "right-foot";
      foot.position.y = height(0.1) - height(0.37);
      knee.add(foot);
      return foot;
    });
  }

  const head = new T.Group();
  head.name = "head";
  head.position.set(0, height(1.49), 0);
  model.group.add(head);

  const attach = (name: string, parent: T.Object3D) => {
    const mesh = model.group.getObjectByName(name);
    if (mesh) parent.attach(mesh);
  };
  for (const name of [
    "sculpted-face-neck-nose",
    "single-sculpted-hair-cap",
    "one-piece-sculpted-beard",
    "left-eye",
    "right-eye",
    "left-iris",
    "right-iris",
    "left-brow",
    "right-brow",
    "lehi-headband",
    "character-headwear",
    "teancum-face-wrap",
    "moroni-headband",
    "character-ear-left",
    "character-ear-right",
    "character-mouth",
    "female-shoulder-hair",
  ])
    attach(name, head);
  if (role === "moroni") {
    const parts: T.Object3D[] = [];
    model.group.traverse((o) => {
      if (isMoroniHeadPart(o.name)) parts.push(o);
    });
    for (const part of parts)
      if (part.parent === model.group) head.attach(part);
    if (useGlbMoroni) {
      // Fill out Moroni's head & muscular neck (~28% wider/fuller) to match his heroic armor
      head.scale.set(1.28, 1.12, 1.24);
    }
  }
  attach("moroni-shield", armPivots[0]);
  if (!glbBody) {
    attach("left-hand", armPivots[0]);
    attach("right-hand", armPivots[1]);
  }
  for (let side = 0; side < 2; side++) {
    const label = side === 0 ? "left" : "right";
    attach(`moroni-${label}-pauldron`, armPivots[side]);
    attach(`moroni-${label}-bracer`, armPivots[side]);
    attach(`mormon-${label}-pauldron-tier-0`, armPivots[side]);
    attach(`mormon-${label}-pauldron-tier-1`, armPivots[side]);
    attach(`mormon-${label}-pauldron-trim-0`, armPivots[side]);
    attach(`mormon-${label}-pauldron-trim-1`, armPivots[side]);
    attach(`mormon-${label}-bracer`, armPivots[side]);
    attach(`mormon-${label}-bracer-trim-top`, armPivots[side]);
    attach(`mormon-${label}-bracer-trim-bot`, armPivots[side]);
    attach(`patrol-${label}-bracer`, armPivots[side]);
    attach(`teancum-${label}-bracer`, armPivots[side]);
    attach(`moroni-${label}-greave`, kneePivots[side]);
    attach(`moroni-${label}-greave-trim`, kneePivots[side]);
    attach(`moroni-${label}-hip-lame`, legPivots[side]);
  }
  const handSocket = (side: "left" | "right") => {
    const socket = new T.Group();
    socket.name = `${side}-hand-socket`;
    if (glbBody) {
      const idx = side === "left" ? 0 : 1;
      socket.position.set(side === "left" ? -0.075 : 0.075, -0.5, 0.085);
      armPivots[idx].add(socket);
      return socket;
    }
    const hand = model.group.getObjectByName(`${side}-hand`) as T.Mesh;
    hand.geometry.computeBoundingBox();
    socket.position.copy(hand.geometry.boundingBox!.getCenter(new T.Vector3()));
    // Moroni's hand mesh includes the forearm; equipment belongs in the palm.
    if (role === "moroni" && side === "right") {
      socket.position.y = height(0.78);
      socket.position.z = 0.11;
    }
    hand.add(socket);
    return socket;
  };
  const sockets = {
    leftHand: handSocket("left"),
    rightHand: handSocket("right"),
    back: new T.Group(),
  };
  sockets.back.name = "back-socket";
  sockets.back.position.set(0, 1.16, -0.29);
  model.group.add(sockets.back);
  if (!glbBody) {
    attach("left-trouser", legPivots[0]);
    attach("right-trouser", legPivots[1]);
    attach("left-sandal", footPivots[0]);
    attach("right-sandal", footPivots[1]);
  }

  // Split the sculpted trouser at its knee using the same transform hierarchy
  // as the sandals. A rigid full-length trouser cannot bend into a crawl.
  for (let side = 0; side < 2; side++) {
    const mesh = model.group.getObjectByName(
      side ? "right-trouser" : "left-trouser",
    ) as T.Mesh | undefined;
    if (!mesh) continue;
    const attribute = mesh.geometry.getAttribute(
      "position",
    ) as T.BufferAttribute;
    const rest = Float32Array.from(attribute.array);
    mesh.userData.crawlRest = rest;
  }
  const trousers = ["left-trouser", "right-trouser"].map(
    (name) => model.group.getObjectByName(name) as T.Mesh | undefined,
  );
  const trouserNormals = trousers.map((mesh) =>
    mesh ? createClothNormalUpdater(mesh.geometry) : undefined,
  );
  const trouserPoint = new T.Vector3();
  const upperHipPoint = new T.Vector3();
  const hipInverse = new T.Matrix4();
  const hipPanels: {
    mesh: T.Mesh;
    position: T.BufferAttribute;
    rest: Float32Array;
    updateNormals: () => void;
  }[] = [];

  const cloth = [
    "flowing-mantle",
    "moroni-half-cloak",
    "mantle-edge",
    "left-regal-embroidery",
    "right-regal-embroidery",
  ]
    .map((name) => model.group.getObjectByName(name) as T.Mesh | undefined)
    .filter((mesh): mesh is T.Mesh => !!mesh)
    .map((mesh) => ({
      mesh,
      updateNormals: createClothNormalUpdater(mesh.geometry),
      attribute: mesh.geometry.getAttribute("position") as T.BufferAttribute,
      rest: Float32Array.from(
        (mesh.geometry.getAttribute("position") as T.BufferAttribute).array,
      ),
    }));
  const tunic = ["continuous-robe-and-sleeves", "visible-front-tunic"]
    .map((name) => model.group.getObjectByName(name) as T.Mesh | undefined)
    .filter((mesh): mesh is T.Mesh => !!mesh)
    .map((mesh) => ({
      geometry: mesh.geometry,
      updateNormals: createClothNormalUpdater(mesh.geometry),
      attribute: mesh.geometry.getAttribute("position") as T.BufferAttribute,
      rest: Float32Array.from(
        (mesh.geometry.getAttribute("position") as T.BufferAttribute).array,
      ),
    }));
  const clothPoint = new T.Vector3();
  let wasCrawling = false;
  const drape = (point: T.Vector3, crawling: boolean) => {
    if (!crawling) return;
    // With the spine horizontal, gravity is local +Z. Wrap the mantle smoothly
    // over the back and buttocks, cascading naturally down the thighs toward
    // the knees without center creases, gaping rear cutoffs, or lateral wings.
    const restX = point.x;
    const restY = point.y;
    const restZ = point.z;
    const weight = 1 - T.MathUtils.smoothstep(restY, 0.45, 1.16);

    // Profile reach: front gathers higher near the chest/ribs (Y ~= 0.72)
    // while the rear coat completely covers the bottom and cascades
    // naturally down the thighs toward the knees.
    const front = T.MathUtils.smoothstep(restZ, -0.02, 0.18);
    const hemCurve = front * 0.06;
    const gatheredY = 0.36 + hemCurve + (restY - 0.12) * 0.55;
    point.y += (gatheredY - restY) * weight;

    // Follow the body contour smoothly outside the tunic from mid-back over the seat
    const rear = 1 - T.MathUtils.smoothstep(restZ, -0.03, 0.06);
    const flank = T.MathUtils.smoothstep(Math.abs(restX), 0.12, 0.34);
    const spineArch =
      0.035 * (1 - Math.min(1, (restX * restX) / (0.22 * 0.22)));

    const backZ = -0.34 + (0.95 - point.y) * 0.45 + flank * 0.12;
    const hemZ = 0.24 + flank * 0.12 - rear * spineArch;

    // Lower hem cascades smoothly down along the thighs toward the bent knees
    const hem = 1 - T.MathUtils.smoothstep(restY, 0.12, 0.45);
    const targetZ = T.MathUtils.lerp(backZ, hemZ, hem) + restZ * 0.35;
    point.z += (targetZ - restZ) * weight;

    // Wrap lateral width around the hips and thighs
    point.x *= 1 - 0.12 * weight;
  };
  const worldGaze = new T.Vector3();
  const gazeParentInverse = new T.Matrix4();
  const headForward = new T.Vector3(0, 0, 1);

  const footMeshes = ["left-sandal", "right-sandal"].map(
    (name) => model.group.getObjectByName(name) as T.Mesh | undefined,
  );
  footMeshes.forEach((mesh) => mesh?.geometry.computeBoundingBox());
  const worldFootBox = new T.Box3();
  const contactAnchors: ({ point: T.Vector3; yaw: number } | null)[] = [
    null,
    null,
  ];
  const soleCenter = new T.Vector3();
  const soleCorrection = new T.Vector3();
  const soleLocalOrigin = new T.Vector3();
  const soleParentInverse = new T.Matrix4();
  const groupInverse = new T.Matrix4();
  const gripParentRotation = new T.Quaternion();
  const gripWorldRotation = new T.Quaternion();
  let clothWasMoving = true;
  body.scale.setScalar(actorScale);
  return {
    group,
    sockets,
    update(dt, state) {
      dt = Math.min(0.1, Math.max(0, dt));
      driver.update(dt, state);
      group.position.set(state.x, state.y, state.z);
      group.rotation.y = driver.group.rotation.y;
      body.rotation.copy(driverBody.rotation);
      body.position.y =
        driverBody.position.y + (glbBody && state.move === "kneel" ? 0.055 : 0);
      const crawling =
        state.grounded &&
        (state.move === "crawl" ||
          (!state.move && !!state.crouching && state.runSpeed > 0.25));
      const crouchScale =
        state.crouching &&
        !crawling &&
        state.move !== "climb" &&
        state.move !== "handstand" &&
        state.move !== "swim"
          ? Math.min(
              state.move === "crawl" ? 0.49 : 0.525,
              driverBody.scale.y / 0.84,
            )
          : driverBody.scale.y / 0.84;
      body.scale.set(
        actorScale * driverBody.scale.x,
        actorScale * crouchScale,
        actorScale * driverBody.scale.z,
      );
      head.rotation.copy(driverHead.rotation);
      head.position.set(
        0,
        height(crawling ? 1.45 : 1.49),
        crawling ? 0.125 : 0,
      );
      body.position.z = crawling ? (-0.77 * actorScale) / 0.825 : 0;
      if (crawling) body.position.y *= actorScale / 0.825;
      if (crawling) body.scale.setScalar(actorScale);
      for (let i = 0; i < 2; i++) {
        legPivots[i].scale.y =
          !glbBody && crawling && role !== "moroni" ? 1.34 : 1;
        legPivots[i].position.z = !glbBody && crawling ? -0.02 : 0;
        armPivots[i].scale.y = 1;
      }
      for (let i = 0; i < 2; i++) {
        armPivots[i].rotation.copy(driverArms[i].rotation);
        legPivots[i].rotation.copy(driverLegs[i].rotation);
        kneePivots[i].rotation.copy(driverKnees[i].rotation);
        footPivots[i].rotation.copy(driverFeet[i].rotation);
        footPivots[i].scale.setScalar(crawling ? 0.78 : 1);
        // On the unified GLB skeleton, keep the foot bone anchored to its exact
        // anatomical ankle offset (-0.27) so shoes NEVER detach from the legs.
        if (glbBody) {
          footPivots[i].position.set(0, height(0.1) - height(0.37), 0);
        } else {
          // Sole corrections are transient offsets, including X when banked.
          // Restore the complete authored pivot before solving this frame.
          footPivots[i].position.set(
            0,
            height(0.1) - height(0.37) + (driverFeet[i].position.y + 0.28),
            crawling ? -0.134 : 0,
          );
        }
      }
      const kneeBent = crawling || state.move === "kneel";
      if (!glbBody && (kneeBent || wasCrawling)) {
        model.group.updateWorldMatrix(true, true);
        for (let side = 0; side < 2; side++) {
          const mesh = trousers[side];
          if (!mesh) continue;
          const attribute = mesh.geometry.getAttribute(
            "position",
          ) as T.BufferAttribute;
          const rest = mesh.userData.crawlRest as Float32Array;
          if (role === "moroni")
            hipInverse
              .copy(mesh.matrixWorld)
              .invert()
              .multiply(model.group.matrixWorld);
          for (let i = 0; i < attribute.count; i++) {
            const j = i * 3;
            trouserPoint.set(rest[j], rest[j + 1], rest[j + 2]);
            if (kneeBent) {
              if (role !== "moroni")
                trouserPoint.y = Math.min(trouserPoint.y, height(0.6));
              const weight =
                1 -
                T.MathUtils.smoothstep(
                  trouserPoint.y - height(0.72),
                  height(0.32) - height(0.72),
                  height(0.43) - height(0.72),
                );
              const y = trouserPoint.y - height(0.37);
              const z = trouserPoint.z;
              const angle = kneePivots[side].rotation.x * weight;
              trouserPoint.y =
                height(0.37) + y * Math.cos(angle) - z * Math.sin(angle);
              trouserPoint.z = y * Math.sin(angle) + z * Math.cos(angle);
            }
            if (kneeBent && role === "moroni") {
              const anchor = T.MathUtils.smoothstep(
                rest[j + 1],
                height(0.58),
                height(0.72),
              );
              upperHipPoint
                .set(rest[j], rest[j + 1], rest[j + 2])
                .applyMatrix4(hipInverse);
              trouserPoint.lerp(upperHipPoint, anchor);
            }
            attribute.setXYZ(i, trouserPoint.x, trouserPoint.y, trouserPoint.z);
          }
          attribute.needsUpdate = true;
          trouserNormals[side]?.();
          mesh.geometry.computeBoundingBox();
          mesh.geometry.computeBoundingSphere();
        }
      }
      if (crawling || wasCrawling)
        for (const { mesh, position, rest, updateNormals } of hipPanels) {
          hipInverse
            .copy(mesh.matrixWorld)
            .invert()
            .multiply(model.group.matrixWorld);
          for (let i = 0; i < position.count; i++) {
            const j = i * 3;
            trouserPoint.set(rest[j], rest[j + 1], rest[j + 2]);
            if (crawling) {
              const anchor = T.MathUtils.smoothstep(
                rest[j + 1],
                height(0.58),
                height(0.72),
              );
              upperHipPoint.copy(trouserPoint).applyMatrix4(hipInverse);
              trouserPoint.lerp(upperHipPoint, anchor);
            }
            position.setXYZ(i, trouserPoint.x, trouserPoint.y, trouserPoint.z);
          }
          position.needsUpdate = true;
          updateNormals();
          mesh.geometry.computeBoundingSphere();
          mesh.geometry.computeBoundingBox();
        }
      // Plant the actual sculpted sole, rather than assuming the old primitive
      // sandal's thickness. This preserves the motion driver's horizontal anchor.
      const groundedWalk =
        state.grounded &&
        !state.crouching &&
        (!state.move || state.move === "run" || state.move === "idle");
      if (groundedWalk && glbBody) {
        // Keep both feet cleanly above the ground during fast running strides by
        // lifting the whole body slightly (never detaching the foot bone from the ankle!).
        model.group.updateWorldMatrix(true, true);
        group.updateWorldMatrix(true, false);
        groupInverse.copy(group.matrixWorld).invert();
        const posedFootMatrix = new T.Matrix4();
        let minFootY = 0;
        for (let i = 0; i < 2; i++) {
          const footMesh = footMeshes[i];
          if (!footMesh) continue;
          const footBoneIdx = skeleton.bones.indexOf(footPivots[i] as T.Bone);
          if (footBoneIdx < 0) continue;
          posedFootMatrix
            .copy(footPivots[i].matrixWorld)
            .multiply(skeleton.boneInverses[footBoneIdx]);
          worldFootBox
            .copy(footMesh.geometry.boundingBox!)
            .applyMatrix4(posedFootMatrix)
            .applyMatrix4(groupInverse);
          if (worldFootBox.min.y < minFootY) minFootY = worldFootBox.min.y;
        }
        if (minFootY < 0) {
          body.position.y -= minFootY;
        }
      }
      if (groundedWalk && !glbBody) {
        model.group.updateWorldMatrix(true, true);
        group.updateWorldMatrix(true, false);
        groupInverse.copy(group.matrixWorld).invert();
        const posedFootMatrix = new T.Matrix4();
        for (let i = 0; i < 2; i++) {
          const footMesh = footMeshes[i];
          if (!footMesh) continue;
          if (glbBody) {
            const footBoneIdx = skeleton.bones.indexOf(footPivots[i] as T.Bone);
            posedFootMatrix
              .copy(footPivots[i].matrixWorld)
              .multiply(skeleton.boneInverses[footBoneIdx]);
            worldFootBox
              .copy(footMesh.geometry.boundingBox!)
              .applyMatrix4(posedFootMatrix)
              .applyMatrix4(groupInverse);
          } else {
            worldFootBox
              .copy(footMesh.geometry.boundingBox!)
              .applyMatrix4(footMesh.matrixWorld)
              .applyMatrix4(groupInverse);
          }
          const stance = driverKnees[i].rotation.x < 0.08;
          worldFootBox.getCenter(soleCenter);
          let anchor = contactAnchors[i];
          if (
            anchor &&
            (Math.hypot(
              anchor.point.x - soleCenter.x,
              anchor.point.z - soleCenter.z,
            ) > 0.12 ||
              Math.abs(
                Math.atan2(
                  Math.sin(group.rotation.y - anchor.yaw),
                  Math.cos(group.rotation.y - anchor.yaw),
                ),
              ) > 0.12)
          )
            anchor = contactAnchors[i] = null;
          // Once stopped, keep the last planted sole fixed while body lean and
          // stride ease out. Walking anchors remain owned by the motion driver.
          soleCorrection.set(0, 0, 0);
          if (stance && anchor && state.runSpeed < 0.25) {
            soleCorrection.x = anchor.point.x - soleCenter.x;
            soleCorrection.z = anchor.point.z - soleCenter.z;
          }
          soleCorrection.y = stance
            ? -worldFootBox.min.y
            : Math.max(0, -worldFootBox.min.y);
          soleParentInverse
            .copy(footPivots[i].parent!.matrixWorld)
            .invert()
            .multiply(group.matrixWorld);
          soleLocalOrigin.set(0, 0, 0).applyMatrix4(soleParentInverse);
          soleCorrection.applyMatrix4(soleParentInverse).sub(soleLocalOrigin);
          footPivots[i].position.add(soleCorrection);
          if (stance) {
            if (!anchor || state.runSpeed >= 0.25)
              contactAnchors[i] = {
                point: soleCenter.clone(),
                yaw: group.rotation.y,
              };
          } else contactAnchors[i] = null;
        }
      } else contactAnchors.fill(null);
      // Only the outer coat gathers for a crawl. Ordinary walking keeps its
      // authored geometry; no independently lagging inner/outer cloth fields.
      const clothMoving = crawling;
      if (
        !glbBody &&
        (clothMoving || clothWasMoving || crawling || wasCrawling)
      ) {
        for (const { mesh, attribute, rest, updateNormals } of cloth) {
          for (let i = 0; i < attribute.count; i++) {
            const j = i * 3;
            clothPoint.set(rest[j], rest[j + 1], rest[j + 2]);
            drape(clothPoint, crawling);
            attribute.setXYZ(i, clothPoint.x, clothPoint.y, clothPoint.z);
          }
          attribute.needsUpdate = true;
          updateNormals();
          mesh.geometry.computeBoundingSphere();
        }
        for (const { geometry, attribute, rest, updateNormals } of tunic) {
          for (let i = 0; i < attribute.count; i++) {
            const j = i * 3;
            clothPoint.set(rest[j], rest[j + 1], rest[j + 2]);
            if (crawling) {
              const ry = rest[j + 1];
              if (ry < 0.95) {
                const reach = (0.95 - ry) / (0.95 - 0.72);
                // Lower tunic extends down over the seat and crotch
                clothPoint.y = T.MathUtils.lerp(ry, 0.52, reach);
                // Form a continuous pelvic seat between the thighs
                if (Math.abs(clothPoint.x) > 0.1) {
                  clothPoint.x *= 1 - 0.12 * reach;
                }
                clothPoint.z = T.MathUtils.lerp(
                  clothPoint.z,
                  rest[j + 2] * 0.85 + 0.08,
                  reach,
                );
              }
            }
            attribute.setXYZ(i, clothPoint.x, clothPoint.y, clothPoint.z);
          }
          attribute.needsUpdate = true;
          updateNormals();
          geometry.computeBoundingSphere();
        }
      }
      clothWasMoving = clothMoving;
      wasCrawling = kneeBent;
      if (state.lookYaw !== undefined) {
        // Compensate the complete parent transform, including turn lean and
        // nonuniform scale, so the rendered face matches world-space sight tests.
        const pitch = state.lookPitch ?? 0;
        worldGaze.set(
          Math.sin(state.lookYaw) * Math.cos(pitch),
          Math.sin(pitch),
          Math.cos(state.lookYaw) * Math.cos(pitch),
        );
        head.parent!.updateWorldMatrix(true, false);
        gazeParentInverse.copy(head.parent!.matrixWorld).invert();
        worldGaze.transformDirection(gazeParentInverse);
        head.quaternion.setFromUnitVectors(headForward, worldGaze);
      }
      if (state.holdingBanner) {
        // The pole pivots at the palm while staying upright as the shoulder,
        // torso and facing move. Its origin never leaves the hand socket.
        sockets.rightHand.parent!.getWorldQuaternion(gripParentRotation);
        group.getWorldQuaternion(gripWorldRotation);
        sockets.rightHand.quaternion.copy(
          gripParentRotation.invert().multiply(gripWorldRotation),
        );
      } else sockets.rightHand.quaternion.identity();
      // Keep inverse bind transforms in step with actors placed above ground or
      // translated during play; callers can inspect posed bounds before render.
      group.updateMatrixWorld(true);
      skinnedGarments.forEach((mesh) => Reflect.set(mesh, "boundingBox", null));
    },
    dispose() {
      group.parent?.remove(group);
      if (glbBody) {
        glbBody.dispose();
        glbMaterialsToDispose.forEach((m) => m.dispose());
      } else {
        skeleton.dispose();
      }
      model.dispose();
      driver.dispose();
      group.clear();
    },
  };
}

/** The style playground uses exactly the same Lehi as the full game. */
export function createPlayableLehi() {
  return createSculptedCharacterRig("lehi", { quality: "hero" });
}
