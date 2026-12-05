import assert from "node:assert/strict";
import test from "node:test";
import * as T from "three";
import { getRobedCoatRigTemplate } from "./glb-rig-loader.ts";
import { createSculptedCharacterRig } from "./playable-lehi.ts";
import type { CharacterState } from "./character-types.ts";

test("Blender GLB rig template has unified 9-bone skeleton with identity rest orientations", () => {
  const tpl = getRobedCoatRigTemplate();
  assert.deepEqual([...tpl.jointNames].sort(), [
    "left-arm",
    "left-foot",
    "left-knee",
    "left-leg",
    "right-arm",
    "right-foot",
    "right-knee",
    "right-leg",
    "torso",
  ]);
  for (let i = 0; i < tpl.jointQuaternions.length; i++) {
    const q = tpl.jointQuaternions[i];
    assert.ok(
      Math.abs(q.x) < 1e-4 &&
        Math.abs(q.y) < 1e-4 &&
        Math.abs(q.z) < 1e-4 &&
        Math.abs(Math.abs(q.w) - 1) < 1e-4,
      `bone ${tpl.jointNames[i]} should have identity rest quaternion, got ${q.toArray()}`,
    );
  }
  for (const name of [
    "flowing-mantle",
    "continuous-robe-and-sleeves",
    "visible-front-tunic",
    "leather-belt",
    "left-hand",
    "right-hand",
    "left-trouser",
    "right-trouser",
    "left-sandal",
    "right-sandal",
  ]) {
    assert.ok(tpl.geometries.has(name), `missing GLB mesh ${name}`);
  }
});

test("single-shell front tunic has zero buried vertices on the back of the coat", () => {
  const tpl = getRobedCoatRigTemplate();
  const frontTunic = tpl.geometries.get("visible-front-tunic")!;
  const pos = frontTunic.getAttribute("position") as T.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    assert.ok(
      pos.getZ(i) > 0.1,
      `visible-front-tunic vertex ${i} sits at z=${pos.getZ(i).toFixed(3)} (must stay strictly on front opening)`,
    );
  }
});

test("robed-coat characters animate cleanly across walk, turn, jump, and crawl without rear clipping", () => {
  const base: CharacterState = {
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    grounded: true,
    runSpeed: 0,
    move: "idle",
  };
  for (const role of ["nephi", "lehi", "sariah", "child"] as const) {
    const actor = createSculptedCharacterRig(role, { quality: "hero" });
    const coat = actor.group.getObjectByName("flowing-mantle") as T.SkinnedMesh;
    const tunic = actor.group.getObjectByName(
      "visible-front-tunic",
    ) as T.SkinnedMesh;
    assert.ok(coat.isSkinnedMesh, `${role} coat should be a SkinnedMesh`);
    assert.ok(tunic.isSkinnedMesh, `${role} tunic should be a SkinnedMesh`);
    assert.equal(
      coat.skeleton,
      tunic.skeleton,
      `${role} coat and tunic must share one unified skeleton`,
    );

    const poses: CharacterState[] = [
      { ...base, move: "idle" },
      { ...base, move: "run", vz: 5, runSpeed: 5 },
      { ...base, move: "run", vx: 4, vz: 3, yaw: 0.7, runSpeed: 5 },
      {
        ...base,
        move: "tripleJump",
        grounded: false,
        vy: 5,
        vz: 4,
        runSpeed: 4,
      },
      { ...base, move: "crawl", crouching: true, vz: 2, runSpeed: 2 },
    ];
    for (const pose of poses) {
      for (let f = 0; f < 10; f++) actor.update(1 / 60, pose);
      actor.group.updateMatrixWorld(true);
      coat.skeleton.update();
      const model = coat.parent!;
      const dir = new T.Vector3(0, 0, 1).transformDirection(model.matrixWorld);
      for (const y of [0.55, 0.9, 1.2]) {
        const origin = new T.Vector3(0, y, -2).applyMatrix4(model.matrixWorld);
        const ray = new T.Raycaster(origin, dir);
        const coatHit = ray.intersectObject(coat, false)[0];
        const tunicHit = ray.intersectObject(tunic, false)[0];
        assert.ok(coatHit, `${role} ${pose.move}: missing rear coat at y=${y}`);
        if (tunicHit) {
          assert.ok(
            coatHit.distance + 0.05 < tunicHit.distance,
            `${role} ${pose.move}: front tunic closer than rear coat at y=${y}`,
          );
        }
      }
    }
    actor.dispose();
    assert.equal(actor.group.children.length, 0);
  }
});
