import { moroniHeight } from "./moroni-commander.ts";
import assert from "node:assert/strict";
import test from "node:test";
import * as T from "three";
import { buildSculptedCharacter } from "./lehi-sculpted-models.ts";
import { createCharacter } from "./character.ts";
import { clearCharacterModelCache } from "./character-model-cache.ts";

for (const quality of ["hero", "npc", "crowd"] as const) {
  test(`Moroni ${quality} has fitted complete armor and independently removable cloth`, () => {
    const model = buildSculptedCharacter("moroni", { quality });
    const coat = model.group.getObjectByName("moroni-removable-coat")!;
    assert.equal(coat.visible, false);
    assert.equal(coat.getObjectByName("flowing-mantle")?.parent, coat);
    assert.equal(model.group.userData.costume, "illustrative-full-armor");
    const equipment = [
      "moroni-breastplate",
      "moroni-backplate",
      "moroni-headband",
      "moroni-half-cloak",
      "moroni-shield",
      "moroni-sheathed-sword",
      "moroni-roman-skirt",
      ...["left", "right"].flatMap((side) =>
        ["pauldron", "bracer", "greave"].map(
          (piece) => `moroni-${side}-${piece}`,
        ),
      ),
    ];
    const disposed = new Set<T.BufferGeometry>();
    for (const name of equipment) {
      const mesh = model.group.getObjectByName(name) as T.Mesh;
      assert.ok(mesh instanceof T.Mesh, name);
      assert.equal(mesh.visible, true);
      assert.ok(mesh.parent !== coat);
      const bounds = new T.Box3().setFromObject(mesh);
      assert.ok(bounds.getSize(new T.Vector3()).length() > 0.05, name);
      mesh.geometry.addEventListener("dispose", () =>
        disposed.add(mesh.geometry),
      );
    }
    // Front and back plate truly cover the torso on opposing sides.
    const front = new T.Box3().setFromObject(
      model.group.getObjectByName("moroni-breastplate")!,
    );
    const back = new T.Box3().setFromObject(
      model.group.getObjectByName("moroni-backplate")!,
    );
    assert.ok(front.max.z > 0.29 && back.min.z < -0.29);
    const tunic = model.group.getObjectByName("visible-front-tunic") as T.Mesh;
    tunic.geometry.computeBoundingBox();
    assert.ok(
      tunic.geometry.boundingBox!.min.y >= 0.67,
      "no robe skirt beneath the armor",
    );
    // Removing the robe must never expose an empty thigh or shin. Sample the
    // actual rendered trouser/armor surfaces along both legs.
    for (const side of [-1, 1]) {
      const label = side < 0 ? "left" : "right";
      const surfaces = [
        model.group.getObjectByName(`${label}-trouser`)!,
        model.group.getObjectByName(`moroni-${label}-greave`)!,
        model.group.getObjectByName("moroni-roman-skirt")!,
      ];
      for (const y of [0.15, 0.25, 0.4, 0.55, 0.7, 0.85]) {
        const ray = new T.Raycaster(
          new T.Vector3(side * 0.205, moroniHeight(y), 2).applyMatrix4(
            model.group.matrixWorld,
          ),
          new T.Vector3(0, 0, -1).transformDirection(model.group.matrixWorld),
        );
        assert.ok(
          ray.intersectObjects(surfaces).length > 0,
          `${label} leg gap at ${y}`,
        );
      }
    }
    coat.visible = true;
    coat.visible = false;
    assert.equal(
      model.group.getObjectByName("moroni-breastplate")!.visible,
      true,
    );
    model.dispose();
    assert.equal(disposed.size, equipment.length);
    assert.equal(model.group.children.length, 0);
  });

  test(`Moroni ${quality} limb armor follows its limb through turns and crawling`, () => {
    const actor = createCharacter("moroni", { quality });
    const coat = actor.group.getObjectByName("moroni-removable-coat")!;
    assert.ok(coat, "removable coat preserved for Alma 46:12");
    for (const name of [
      "moroni-body-armor-and-skirt:Bronze",
      "moroni-body-armor-and-skirt:Cream",
      "moroni-half-cloak",
      "moroni-left-pauldron:Bronze",
      "moroni-right-pauldron:Bronze",
      "moroni-left-arm-mesh:Bronze",
      "moroni-right-arm-mesh:Bronze",
      "moroni-left-leg-mesh:Bronze",
      "moroni-right-leg-mesh:Bronze",
      "moroni-shield:Bronze",
    ]) {
      const mesh = actor.group.getObjectByName(name) as T.SkinnedMesh;
      assert.ok(mesh?.isSkinnedMesh, `Moroni ${name} must be a SkinnedMesh`);
    }
    for (const yaw of [0, Math.PI / 4, Math.PI / 2, Math.PI, -Math.PI / 4]) {
      for (const move of ["run", "crawl", "idle"] as const) {
        actor.update(1 / 30, {
          x: 0,
          y: 0,
          z: 0,
          vx: Math.sin(yaw) * 2,
          vy: 0,
          vz: Math.cos(yaw) * 2,
          yaw,
          grounded: true,
          runSpeed: 2,
          move,
          crouching: move === "crawl",
        });
        actor.group.traverse((object) => {
          if (!object.name.startsWith("moroni-")) return;
          assert.ok(
            object.matrixWorld.elements.every(Number.isFinite),
            object.name,
          );
        });
      }
    }
    actor.dispose();
    assert.equal(actor.group.children.length, 0);
    clearCharacterModelCache();
  });
}

for (const quality of ["hero", "npc", "crowd"] as const) {
  test(`Bronze Commander ${quality} has adult proportions and faceted armor`, () => {
    const model = buildSculptedCharacter("moroni", { quality });
    assert.ok(!model.group.getObjectByName("character-headwear"));
    assert.equal(model.group.userData.anatomy, "bronze-commander");
    const box = (name: string) =>
      new T.Box3().setFromObject(model.group.getObjectByName(name)!);
    const head = box("sculpted-face-neck-nose").getSize(new T.Vector3());
    const body = box("moroni-breastplate").getSize(new T.Vector3());
    assert.ok(head.x / body.x < 0.55, "small adult head against broad chest");
    assert.ok(
      box("left-trouser").getSize(new T.Vector3()).y > 0.85,
      "long visible legs",
    );
    for (const name of [
      "moroni-breastplate",
      "moroni-backplate",
      "moroni-left-pauldron",
      "moroni-right-pauldron",
    ]) {
      const mesh = model.group.getObjectByName(name) as T.Mesh;
      assert.notEqual(mesh.geometry.type, "SphereGeometry", name);
      assert.equal(
        (mesh.material as T.MeshStandardMaterial).color.getHex(),
        0x9e692f,
      );
    }
    assert.ok(box("moroni-shield").getSize(new T.Vector3()).y > 0.9);
    const cloak = model.group.getObjectByName("moroni-half-cloak")!;
    assert.notEqual(cloak.parent?.name, "moroni-removable-coat");
    model.dispose();
  });
}

for (const quality of ["hero", "npc", "crowd"] as const) {
  test(`Bronze Commander ${quality} wraps armor around limbs and owns all resources`, () => {
    const model = buildSculptedCharacter("moroni", { quality });
    const mesh = (name: string) => model.group.getObjectByName(name) as T.Mesh;
    const extent = (name: string) => {
      mesh(name).geometry.computeBoundingBox();
      return mesh(name).geometry.boundingBox!.getSize(new T.Vector3());
    };
    for (const side of ["left", "right"]) {
      const shoulder = extent(`moroni-${side}-pauldron`);
      assert.ok(
        shoulder.z > 0.35 && shoulder.y > 0.07,
        "shoulder shell arches front to back with outward slope",
      );
      const bracer = extent(`moroni-${side}-bracer`);
      assert.ok(
        bracer.z > 0.15 && bracer.x > 0.15,
        "bracer wraps a forearm rather than a flat slab",
      );
      assert.ok(
        mesh("moroni-roman-skirt").material !==
          mesh(`${side}-trouser`).material,
        "short tunic and exposed skin legs have distinct visible surfaces",
      );
    }
    let vertices = 0;
    const geometries = new Set<T.BufferGeometry>(),
      materials = new Set<T.Material>(),
      disposed = new Set<unknown>();
    model.group.traverse((o) => {
      if (!(o instanceof T.Mesh)) return;
      vertices += o.geometry.getAttribute("position").count;
      geometries.add(o.geometry);
      for (const m of Array.isArray(o.material) ? o.material : [o.material])
        materials.add(m);
    });
    if (quality !== "hero")
      assert.ok(
        vertices <= (quality === "npc" ? 15000 : 3600),
        `${vertices} vertices`,
      );
    for (const resource of [...geometries, ...materials])
      resource.addEventListener("dispose", () => disposed.add(resource));
    model.dispose();
    assert.equal(
      disposed.size,
      geometries.size + materials.size,
      "every visible surface releases geometry and material",
    );
  });
}

test("Moroni tunic panels cover their thighs through running reversals and crawling", () => {
  const actor = createCharacter("moroni", { quality: "npc" });
  const skirt = actor.group.getObjectByName(
    "moroni-body-armor-and-skirt:Cream",
  ) as T.SkinnedMesh;
  const cape = actor.group.getObjectByName(
    "moroni-half-cloak",
  ) as T.SkinnedMesh;
  assert.ok(skirt?.isSkinnedMesh && cape?.isSkinnedMesh);
  for (let frame = 0; frame < 60; frame++) {
    const yaw = frame < 20 ? 0 : frame < 40 ? Math.PI : Math.PI / 4;
    const crawl = frame >= 45;
    actor.update(1 / 30, {
      x: 0,
      y: 0,
      z: 0,
      vx: Math.sin(yaw) * 3,
      vy: 0,
      vz: Math.cos(yaw) * 3,
      yaw,
      grounded: true,
      runSpeed: 3,
      move: crawl ? "crawl" : "run",
      crouching: crawl,
    });
    if (frame % 10) continue;
    actor.group.updateMatrixWorld(true);
    skirt.skeleton.update();
    cape.skeleton.update();
    const model = skirt.parent!;
    const dir = new T.Vector3(0, 0, 1).transformDirection(model.matrixWorld);
    const origin = new T.Vector3(0, 0.85, -2).applyMatrix4(model.matrixWorld);
    const ray = new T.Raycaster(origin, dir);
    const capeHit = ray.intersectObject(cape, false)[0];
    const skirtHit = ray.intersectObject(skirt, false)[0];
    if (capeHit && skirtHit) {
      assert.ok(
        capeHit.distance < skirtHit.distance,
        `frame ${frame}: white Roman skirt crosses red cape on back`,
      );
    }
  }
  actor.dispose();
  clearCharacterModelCache();
});

for (const quality of ["hero", "npc", "crowd"] as const)
  test(`Moroni ${quality} crawl has no upper-thigh or tunic spikes above the back`, () => {
    const actor = createCharacter("moroni", { quality });
    const skirt = actor.group.getObjectByName(
      "moroni-body-armor-and-skirt:Cream",
    ) as T.SkinnedMesh;
    assert.ok(skirt?.isSkinnedMesh);
    for (const yaw of [0, Math.PI / 4, Math.PI / 2, Math.PI]) {
      actor.update(1 / 30, {
        x: 0,
        y: 0,
        z: 0,
        vx: Math.sin(yaw) * 2,
        vy: 0,
        vz: Math.cos(yaw) * 2,
        yaw,
        grounded: true,
        runSpeed: 2,
        move: "crawl",
        crouching: true,
      });
      actor.group.updateMatrixWorld(true);
      skirt.skeleton.update();
      const normals = skirt.geometry.getAttribute("normal");
      for (const value of normals.array)
        assert.ok(Number.isFinite(value), "invalid skirt normal");
    }
    actor.dispose();
    clearCharacterModelCache();
  });

for (const quality of ["hero", "npc", "crowd"] as const) {
  test(`Moroni ${quality} tunic covers thighs from every horizontal angle`, () => {
    const model = buildSculptedCharacter("moroni", { quality });
    model.group.updateMatrixWorld(true);
    for (const side of [-1, 1]) {
      const label = side < 0 ? "left" : "right";
      const cloth = model.group.getObjectByName("moroni-roman-skirt")!;
      const thigh = model.group.getObjectByName(`${label}-trouser`)!;
      for (const y of [0.6, 0.68, 0.79, 0.85])
        for (let angle = 0; angle < 8; angle++) {
          const outward = new T.Vector3(
            Math.sin((angle * Math.PI) / 4),
            0,
            Math.cos((angle * Math.PI) / 4),
          );
          const center = new T.Vector3(side * 0.19, moroniHeight(y), 0);
          const ray = new T.Raycaster(
            center
              .clone()
              .addScaledVector(outward, 2)
              .applyMatrix4(model.group.matrixWorld),
            outward
              .clone()
              .negate()
              .transformDirection(model.group.matrixWorld),
          );
          const skinHit = ray.intersectObject(thigh)[0];
          const clothHit = ray.intersectObject(cloth)[0];
          assert.ok(skinHit, `${label} thigh sample ${y}/${angle}`);
          assert.ok(
            clothHit && clothHit.distance + 0.01 < skinHit.distance,
            `${label} uncovered thigh ${y}/${angle}`,
          );
        }
    }
    model.dispose();
  });
  test(`Moroni ${quality} red front drape stays outside the breastplate`, () => {
    const model = buildSculptedCharacter("moroni", { quality });
    model.group.updateMatrixWorld(true);
    const fold = model.group.getObjectByName("moroni-cloak-fold")!;
    const plate = model.group.getObjectByName("moroni-breastplate")!;
    for (const [x, y] of [
      [-0.2, 1.3],
      [-0.1, 1.35],
      [0, 1.4],
      [0.15, 1.43],
    ]) {
      const ray = new T.Raycaster(
        new T.Vector3(x, moroniHeight(y), 2).applyMatrix4(
          model.group.matrixWorld,
        ),
        new T.Vector3(0, 0, -1).transformDirection(model.group.matrixWorld),
      );
      const red = ray.intersectObject(fold)[0],
        bronze = ray.intersectObject(plate)[0];
      assert.ok(red && bronze, `drape sample ${x}/${y}`);
      assert.ok(
        red.distance + 0.015 < bronze.distance,
        `armor pierces drape ${x}/${y}`,
      );
    }
    model.dispose();
  });
}
