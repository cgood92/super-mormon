import * as T from "three";
import { adventureLandscape, withinTask } from "../shared/adventure-landscape";
import { markScenery } from "../shared/scenery";
import {
  createGraftTie,
  createOliveMulchMound,
  createOliveShoot,
  createTaperedBranchGeometry,
  oliveTrunkRadiusAt,
  type OliveTreeRefs,
} from "../shared/olive-tree";
import type { Point, WorldData } from "../../runtime/worlds";

/** Jacob retells Zenos's allegory; this is a symbolic garden, not a literal historical journey. */
export function buildOliveVineyard(scene: T.Scene): WorldData {
  const land = adventureLandscape(
    scene,
    "Zenos's Olive Vineyard",
    0xb6a67a,
    160,
    150,
  );
  const { root, solids, solid } = land;
  const mother = land.tree(0, 18, 1.35);
  const wild = land.tree(-24, 17, 1);
  const poor = land.tree(-30, -20, 1);
  const poorer = land.tree(0, -42, 1);
  const choice = land.tree(32, -20, 1.2);
  for (const tree of [poor, poorer, choice]) {
    tree.crown.scale.setScalar(0.55);
    tree.fruit.visible = false;
  }
  mother.fruit.visible = false;
  wild.fruit.visible = false;
  const servant = land.actor("sam", { x: 7, y: 0, z: 29 });
  // Ordinary servant actors represent helpers, never a physical portrayal of God.
  const helpers = [
    land.actor("zoram", { x: -8, y: 0, z: 35 }),
    land.actor("child", { x: -5, y: 0, z: 37 }),
  ];
  helpers.forEach((helper) => {
    helper.group.visible = false;
  });
  solid(
    { x: -9, y: 0, z: 32, w: 3.6, h: 1, d: 1.6 },
    0x8b6947,
    "Garden tool bench",
  );
  solid(
    { x: 8, y: 0, z: 18, w: 1.8, h: 0.65, d: 1.6 },
    0x9a7446,
    "Harvest basket",
  );
  // Outside the routes: low terraces can be jumped onto, and walked around on either side.
  solid(
    { x: -16, y: 0, z: -6, w: 5, h: 0.7, d: 4 },
    0xc6b992,
    "First garden terrace",
  );
  solid(
    { x: 17, y: 0, z: -5, w: 5, h: 0.7, d: 4 },
    0xc6b992,
    "Second garden terrace",
  );
  const woodMat = new T.MeshStandardMaterial({
      color: 0x74624e,
      roughness: 0.94,
    }),
    deadWoodMat = new T.MeshStandardMaterial({
      color: 0x6b5d4d,
      roughness: 0.97,
    }),
    leafMat = new T.MeshStandardMaterial({
      color: 0x829c5a,
      roughness: 0.88,
      vertexColors: true,
    }),
    wildLeafMat = new T.MeshStandardMaterial({
      color: 0x678550,
      roughness: 0.88,
      vertexColors: true,
    }),
    raffiaMat = new T.MeshStandardMaterial({
      color: 0xdfc97c,
      roughness: 0.82,
    });
  const grafts = new T.Group();
  grafts.name = "Grafted branches";
  root.add(grafts);
  const attachGraft = (
    tree: OliveTreeRefs,
    scale: number,
    angle: number,
    height: number,
    isWild = false,
  ) => {
    const tx = tree.trunk.position.x;
    const tz = tree.trunk.position.z;
    const r = oliveTrunkRadiusAt(height, scale);
    const holder = new T.Group();
    holder.name = "Grafted branch union";
    holder.position.set(tx, height, tz);
    // Rotate so local +X points outward at `angle` in the XZ plane.
    holder.rotation.y = -angle;
    const shoot = createOliveShoot({
      length: 1.05 * scale,
      rBase: 0.068 * scale,
      rTip: 0.022 * scale,
      arch: 0.62,
      spread: 0.14,
      leafPairs: 4,
      leafScale: Math.min(1.12, 0.92 * scale + 0.08),
      woodMat,
      leafMat: isWild ? wildLeafMat : leafMat,
      fork: true,
      name: "Grafted scion shoot",
    });
    // Start inside the bark so the graft never floats away from the trunk.
    shoot.position.set(r * 0.52, 0, 0);
    holder.add(shoot);
    const tie = createGraftTie(0.082 * scale, raffiaMat, "Raffia graft tie");
    tie.position.set(r * 1.02, 0.08 * scale, 0);
    tie.rotation.z = 0.28;
    holder.add(tie);
    grafts.add(holder);
  };
  // Color the existing floor itself: no overlapping soil disks or extra floor owners.
  const groundPositions = land.ground.geometry.getAttribute("position");
  const groundColors = land.ground.geometry.getAttribute(
    "color",
  ) as T.BufferAttribute;
  for (let i = 0; i < groundPositions.count; i++) {
    const x = groundPositions.getX(i) * 160,
      z = groundPositions.getZ(i) * 150;
    const patches = [
      { x: -30, z: -20, color: 0x9a846b },
      { x: 0, z: -42, color: 0xc7b499 },
      { x: 32, z: -20, color: 0x625d35 },
    ];
    const color = new T.Color().fromBufferAttribute(groundColors, i);
    for (const patch of patches)
      color.lerp(
        new T.Color(patch.color),
        1 - T.MathUtils.smoothstep(Math.hypot(x - patch.x, z - patch.z), 5, 10),
      );
    groundColors.setXYZ(i, color.r, color.g, color.b);
  }
  groundColors.needsUpdate = true;
  mother.crown.name = "Sparse decaying mother canopy";
  mother.crown.scale.set(0.84, 0.72, 0.86);
  mother.crown.children.forEach((object) => {
    if (object instanceof T.Mesh && object.name === "High olive canopy")
      (object.material as T.MeshStandardMaterial).color.setHex(0x847454);
  });
  const decay = new T.Group();
  decay.name = "Bare dying upper branches";
  root.add(decay);
  // Dead limbs grow out of the mother trunk fork and arch skyward with weathered forks.
  const decaySpecs = [
    { angle: 1.9, y: 3.9, len: 3.0, lift: 2.35 },
    { angle: 0.95, y: 4.05, len: 2.8, lift: 2.2 },
    { angle: 3.15, y: 4.1, len: 3.1, lift: 2.5 },
    { angle: 4.45, y: 4.0, len: 2.9, lift: 2.3 },
    { angle: 5.7, y: 3.95, len: 2.75, lift: 2.1 },
  ];
  for (let i = 0; i < decaySpecs.length; i++) {
    const spec = decaySpecs[i];
    const limbGroup = new T.Group();
    limbGroup.name = `Dead upper branch ${i + 1}`;
    limbGroup.position.set(0, spec.y, 18);
    limbGroup.rotation.y = -spec.angle;
    const pts = [
      new T.Vector3(0.08, -0.15, 0),
      new T.Vector3(spec.len * 0.36, spec.lift * 0.38, i % 2 ? 0.18 : -0.16),
      new T.Vector3(spec.len * 0.72, spec.lift * 0.78, i % 2 ? -0.1 : 0.14),
      new T.Vector3(spec.len, spec.lift, 0.04),
    ];
    const main = new T.Mesh(
      createTaperedBranchGeometry(pts, 0.14, 0.025, 9, 6),
      deadWoodMat,
    );
    main.castShadow = true;
    limbGroup.add(main);
    const curve = new T.CatmullRomCurve3(pts);
    const forkStart = curve.getPoint(0.5);
    const forkEnd = forkStart
      .clone()
      .add(new T.Vector3(0.65, 0.85, i % 2 ? -0.45 : 0.45));
    const twig = new T.Mesh(
      createTaperedBranchGeometry([forkStart, forkEnd], 0.072, 0.018, 5, 5),
      deadWoodMat,
    );
    twig.castShadow = true;
    limbGroup.add(twig);
    limbGroup.children.forEach((child) =>
      markScenery(child, {
        kind: "decoration",
        reason:
          "Deadwood branch anchored inside the mother trunk fork above standing height.",
      }),
    );
    decay.add(limbGroup);
  }
  const rootCare = createOliveMulchMound(0.45, 2.05, 0.24);
  rootCare.position.set(0, 0, 18);
  root.add(rootCare);
  rootCare.visible = false;
  const makeAttachedShoot = (
    tree: OliveTreeRefs,
    scale: number,
    angle: number,
    height: number,
    name: string,
    isWild = false,
  ) => {
    const holder = new T.Group();
    holder.name = name;
    holder.position.set(tree.trunk.position.x, height, tree.trunk.position.z);
    holder.rotation.y = -angle;
    const r = oliveTrunkRadiusAt(height, scale);
    const shoot = createOliveShoot({
      length: 0.92 * scale,
      rBase: 0.056 * scale,
      rTip: 0.018 * scale,
      arch: 0.65,
      spread: 0.12,
      leafPairs: 4,
      leafScale: 0.92,
      woodMat,
      leafMat: isWild ? wildLeafMat : leafMat,
      fork: true,
      name: `${name} sprig`,
    });
    shoot.position.set(r * 0.52, 0, 0);
    holder.add(shoot);
    return holder;
  };
  const wildBranch = makeAttachedShoot(
    wild,
    1,
    0.72,
    2.05,
    "Visible wild branch to collect",
    true,
  );
  root.add(wildBranch);
  const young = new T.Group();
  young.name = "Three young tender natural branches";
  root.add(young);
  young.visible = false;
  const tenderSpecs = [
    { angle: 1.05, y: 2.38 },
    { angle: 1.62, y: 2.68 },
    { angle: 2.18, y: 2.3 },
  ];
  for (let i = 0; i < tenderSpecs.length; i++) {
    young.add(
      makeAttachedShoot(
        mother,
        1.35,
        tenderSpecs[i].angle,
        tenderSpecs[i].y,
        `Tender branch ${i + 1}`,
      ),
    );
  }
  const naturalBranch = makeAttachedShoot(
    poor,
    1,
    1.45,
    1.9,
    "Visible natural branch to gather back",
  );
  root.add(naturalBranch);
  const carried = new T.Group();
  carried.name = "Hand-held olive branches";
  root.add(carried);
  carried.visible = false;
  for (let i = 0; i < 3; i++) {
    const twig = createOliveShoot({
      length: 0.62,
      rBase: 0.024,
      rTip: 0.01,
      arch: 0.28,
      spread: (i - 1) * 0.14,
      leafPairs: 4,
      leafScale: 0.78,
      woodMat,
      leafMat,
      fork: false,
      name: `Carried branch ${i + 1}`,
    });
    // Orient each slender cutting upward and slightly outward like a neat bundle.
    twig.rotation.set((i - 1) * 0.16, (i - 1) * 0.28, 1.05 + (i - 1) * 0.16);
    twig.position.set(0, -0.02 + i * 0.01, (i - 1) * 0.03);
    carried.add(twig);
  }
  let branchCount = 0,
    attached = false;
  const syncBranches = () => {
    carried.visible = branchCount > 0;
    carried.children.forEach((twig, i) => {
      twig.visible = i < branchCount;
    });
  };
  const fruitful = (good: boolean) => {
    for (const tree of [mother, poor, poorer, choice]) {
      tree.fruit.visible = true;
      (tree.fruit.material as T.MeshStandardMaterial).color.setHex(
        good ? 0xcab557 : 0x5b4541,
      );
    }
  };
  const healthy = () => {
    fruitful(true);
    decay.visible = false;
    for (let i = 0; i < 12; i++)
      choice.fruit.setColorAt(i, new T.Color(0xffffff));
    if (choice.fruit.instanceColor)
      choice.fruit.instanceColor.needsUpdate = true;
    for (const tree of [mother, poor, poorer, choice]) {
      tree.crown.scale.setScalar(1);
      tree.crown.children.forEach((object) => {
        if (object instanceof T.Mesh && object.name === "High olive canopy")
          (object.material as T.MeshStandardMaterial).color.setHex(0x7b9259);
      });
    }
  };
  const servantAt = { x: 7, y: 0, z: 29 },
    home = { x: 1.7, y: 0, z: 19.7 },
    farA = { x: -28.3, y: 0, z: -18.3 },
    farB = { x: 1.7, y: 0, z: -40.3 },
    farC = { x: 33.7, y: 0, z: -18.3 };
  type Task = {
    id: string;
    at: Point;
    action: string;
    text?: string;
    ref: string;
    auto?: boolean;
    tree?: Point;
    run?: () => void;
    montage?: "inspect" | "harvest";
  };
  const tasks: Task[] = [
    {
      id: "learn",
      at: servantAt,
      action: "Meet the servant",
      auto: true,
      ref: "Jacob 5:1–6",
      text: "Follow the Lord of the vineyard's instructions and do what he says.",
    },
    {
      id: "prune",
      at: home,
      tree: { x: 0, y: 0, z: 18 },
      action: "Prune and dig around the mother tree",
      ref: "Jacob 5:4–6",
      run: () => {
        decay.children.slice(0, 2).forEach((limb) => {
          limb.visible = false;
        });
      },
    },
    {
      id: "consultRoots",
      at: servantAt,
      action: "Return to the servant",
      auto: true,
      ref: "Jacob 5:4–11",
      text: "Now nourish the roots with water and dung. Tender branches will appear. Then take the leafy branch from the wild tree and graft it beside the mother trunk.",
    },
    {
      id: "nourish",
      at: home,
      tree: { x: 0, y: 0, z: 18 },
      action: "Nourish the roots",
      ref: "Jacob 5:4–6",
      run: () => {
        rootCare.visible = true;
        young.visible = true;
      },
    },
    {
      id: "wild",
      at: { x: -22.3, y: 0, z: 18.7 },
      tree: { x: -24, y: 0, z: 17 },
      action: "Take the visible wild branch",
      ref: "Jacob 5:7–10",
      run: () => {
        wildBranch.visible = false;
        branchCount = 1;
      },
    },
    {
      id: "graft",
      at: home,
      tree: { x: 0, y: 0, z: 18 },
      action: "Graft beside the mother trunk",
      ref: "Jacob 5:9–11",
      run: () => {
        attachGraft(mother, 1.35, 0.72, 2.65, true);
        branchCount = 0;
      },
    },
    {
      id: "tender",
      at: home,
      tree: { x: 0, y: 0, z: 18 },
      action: "Take three tender branches",
      ref: "Jacob 5:13–14",
      run: () => {
        young.visible = false;
        branchCount = 3;
      },
    },
    {
      id: "plantA",
      at: farA,
      tree: { x: -30, y: 0, z: -20 },
      action: "Plant a branch in poor ground",
      ref: "Jacob 5:20–22",
      run: () => {
        poor.crown.scale.setScalar(0.76);
        attachGraft(poor, 1, 0.55, 2.25);
        branchCount--;
      },
    },
    {
      id: "plantB",
      at: farB,
      tree: { x: 0, y: 0, z: -42 },
      action: "Plant a branch in still poorer ground",
      ref: "Jacob 5:23",
      run: () => {
        poorer.crown.scale.setScalar(0.76);
        attachGraft(poorer, 1, 0.72, 2.25);
        branchCount--;
      },
    },
    {
      id: "plantC",
      at: farC,
      tree: { x: 32, y: 0, z: -20 },
      action: "Plant the last branch in choice ground",
      ref: "Jacob 5:24–25",
      run: () => {
        choice.crown.scale.setScalar(0.76);
        attachGraft(choice, 1.2, 0.78, 2.65);
        branchCount--;
      },
    },
    {
      id: "firstReturn",
      at: servantAt,
      action: "Return to the servant to inspect the plantings",
      auto: true,
      ref: "Jacob 5:15–25",
      montage: "inspect",
      run: () => {
        fruitful(true);
        for (const tree of [poor, poorer, choice])
          tree.crown.scale.setScalar(1);
        for (let i = 0; i < 12; i++)
          choice.fruit.setColorAt(i, new T.Color(i < 6 ? 0xcab557 : 0x5b4541));
        if (choice.fruit.instanceColor)
          choice.fruit.instanceColor.needsUpdate = true;
      },
    },
    {
      id: "decline",
      at: servantAt,
      action: "Consult the servant after another long season",
      auto: true,
      ref: "Jacob 5:29–56",
      text: "After another long time the fruit becomes corrupt throughout the vineyard. The servant pleads for more time. Gather a natural branch from the first distant tree and bring it back to the mother roots.",
      run: () => {
        fruitful(false);
        naturalBranch.visible = true;
      },
    },
    {
      id: "returnBranch",
      at: farA,
      tree: { x: -30, y: 0, z: -20 },
      action: "Collect the natural branch",
      ref: "Jacob 5:52–56",
      run: () => {
        naturalBranch.visible = false;
        branchCount = 1;
      },
    },
    {
      id: "regraft",
      at: home,
      tree: { x: 0, y: 0, z: 18 },
      action: "Regraft the natural branch beside the trunk",
      ref: "Jacob 5:52–60",
      run: () => {
        attachGraft(mother, 1.35, 2.38, 2.92);
        branchCount = 0;
      },
    },
    {
      id: "helpers",
      at: servantAt,
      action: "Call fellow servants",
      ref: "Jacob 5:61–77",
      montage: "harvest",
      run: () => {
        helpers.forEach((helper) => {
          helper.group.visible = true;
        });
        healthy();
      },
    },
  ];
  let cameraPlayer = { x: 7, y: 0, z: 29 };
  let index = 0,
    pending = false,
    ended = false,
    time = 0;
  let montage: { kind: "inspect" | "harvest"; elapsed: number } | undefined;
  const views = [poor, poorer, choice];
  const advance = () => {
    pending = false;
    if (index === tasks.length - 1) ended = true;
    else index++;
  };
  land.update(0, tasks[0].at);
  return {
    name: "The Olive Vineyard",
    subtitle: "A playable allegory • Jacob 5",
    initialObjective: "Meet the servant in the olive garden",
    spawn: { x: 0, y: 0, z: 37 },
    solids,
    bounds: { minX: -65, maxX: 65, minZ: -60, maxZ: 60 },
    goal: { ...servantAt, radius: 3 },
    landmarks: [
      { name: "Decaying mother olive tree", x: 0, y: 0, z: 18 },
      { name: "Wild olive tree", x: -24, y: 0, z: 17 },
      { name: "Poor ground", ...farA },
      { name: "Poorer ground", ...farB },
      { name: "Choice ground", ...farC },
    ],
    update(dt, player) {
      if (ended) return;
      time += Math.min(Math.max(dt, 0), 0.1);
      land.update(dt, montage ? undefined : tasks[index]?.at);
      syncBranches();
      if (!attached) {
        carried.position.set(
          player.x + Math.cos(player.yaw) * 0.6,
          player.y + 0.8,
          player.z - Math.sin(player.yaw) * 0.6,
        );
        carried.rotation.y = player.yaw;
      }
    },
    adventure(hooks) {
      hooks.setAvatar("child");
      if (hooks.attachEquipment) {
        hooks.attachEquipment("rightHand", carried);
        attached = true;
        carried.position.set(0.02, -0.02, 0.04);
        carried.rotation.set(0.18, 0.4, -0.18);
      }
      const promptVerb: Record<string, string> = {
        prune: "Prune tree",
        nourish: "Nourish roots",
        wild: "Take wild branch",
        graft: "Graft branch",
        tender: "Take tender branches",
        plantA: "Plant branch",
        plantB: "Plant branch",
        plantC: "Plant branch",
        returnBranch: "Collect branch",
        regraft: "Regraft branch",
        helpers: "Call servants",
      };
      const finish = () => {
        advance();
        if (ended) {
          land.marker.visible = false;
          hooks.complete();
        }
      };
      return {
        movementLocked: () => !!montage,
        camera: () => {
          if (!montage) return undefined;
          if (montage.elapsed >= 7.8)
            return {
              cut: true,
              position: {
                x: cameraPlayer.x + 6,
                y: cameraPlayer.y + 3.5,
                z: cameraPlayer.z + 7,
              },
              focus: {
                x: cameraPlayer.x,
                y: cameraPlayer.y + 1.1,
                z: cameraPlayer.z,
              },
            };
          const sequence =
            montage.kind === "harvest" ? [mother, ...views] : views;
          const tree =
            sequence[
              Math.min(
                sequence.length - 1,
                Math.floor(montage.elapsed / (7.8 / sequence.length)),
              )
            ];
          const { x, z } = tree.trunk.position;
          return {
            cut: true,
            position: { x: x + 18, y: 9, z: z + 25 },
            focus: { x: x + 1.4, y: 3, z: z + 0.5 },
          };
        },
        snapshot: () => ({
          phase: ended ? "done" : tasks[index].id,
          index,
          carrying: branchCount > 0,
          branchCount,
          montage: montage?.kind,
          targets: tasks.map((task) => ({ id: task.id, ...task.at })),
        }),
        update(dt, player, input) {
          cameraPlayer = { x: player.x, y: player.y, z: player.z };
          if (ended)
            return {
              objective: "Joy in the harvest",
              prompt: "",
              carrying: false,
            };
          if (montage) {
            montage.elapsed += Math.min(Math.max(dt, 0), 0.1);
            if (montage.elapsed >= 8.6) {
              montage = undefined;
              finish();
            }
            return {
              objective:
                montage?.kind === "harvest"
                  ? "Good fruit returns throughout the vineyard"
                  : "Inspect the three distant plantings",
              prompt: "",
              carrying: false,
            };
          }
          const task = tasks[index],
            close = withinTask(
              player,
              task.tree ?? task.at,
              task.tree ? 3.4 : 2.8,
            );
          if (close && !pending && (task.auto || input.interact)) {
            pending = true;
            task.run?.();
            syncBranches();
            if (task.montage) {
              montage = { kind: task.montage, elapsed: 0 };
              hooks.toast(
                task.montage === "inspect"
                  ? "After a long time: poor ground and poorer ground bear good fruit; the choice planting bears mixed fruit."
                  : "The servants labor patiently together. Bad growth is removed gradually as good strengthens. The grove bears good fruit again.",
              );
            } else if (task.text)
              hooks.dialog(
                task.ref,
                "The Lord of the vineyard",
                task.text,
                finish,
                {
                  actors: [
                    { group: servant.group, gesture: "talk", speaker: true },
                  ],
                  focus: servant.group,
                  wide: 6,
                },
              );
            else {
              finish();
            }
          }
          return {
            objective: ended ? "Joy in the harvest" : tasks[index].action,
            prompt:
              close && !pending
                ? `{action} · ${promptVerb[tasks[index].id] ?? "Speak with servant"}`
                : "",
            carrying: branchCount > 0,
          };
        },
        dispose() {
          ended = true;
          carried.visible = false;
          land.marker.visible = false;
          carried.removeFromParent();
          root.add(carried);
        },
      };
    },
    dispose() {
      ended = true;
      carried.removeFromParent();
      root.add(carried);
      land.dispose();
    },
  };
}
