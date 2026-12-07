import assert from "node:assert/strict";
import test from "node:test";
import * as T from "three";
import {
  createMotionDriver,
  MAX_NECK_PITCH,
  MAX_NECK_YAW,
} from "./character-motion.ts";
import { createPlayableLehi } from "./playable-lehi.ts";
import type { CharacterState } from "./character-types.ts";

test("character head articulates lookYaw and lookPitch independently of body heading", () => {
  const driver = createMotionDriver("nephi");
  const state: CharacterState = {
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

  // Straight gaze
  driver.update(1 / 60, { ...state, lookYaw: 0, lookPitch: 0 });
  const head = driver.group.getObjectByName("head")!;
  assert.ok(Math.abs(head.rotation.y) < 0.05, "head yaw centered");
  assert.ok(Math.abs(head.rotation.x) < 0.05, "head pitch level");

  // Head looks 45 degrees to the right
  driver.update(1 / 60, { ...state, lookYaw: Math.PI / 4, lookPitch: 0 });
  assert.ok(
    head.rotation.y > 0.7 && head.rotation.y < 0.85,
    `head turned right: ${head.rotation.y}`,
  );

  // Head looks downward towards ground / dangerous drop
  driver.update(1 / 60, { ...state, lookYaw: 0, lookPitch: -0.4 });
  assert.ok(
    head.rotation.x > 0.35 && head.rotation.x < 0.45,
    `head tilted downward: ${head.rotation.x}`,
  );

  driver.dispose();
});

test("neck yaw and pitch stay within anatomical bounds through rapid 180-degree pivots", () => {
  const actor = createPlayableLehi();
  try {
    const head = actor.group.getObjectByName("head")!;
    const forward = new T.Vector3(0, 0, 1);
    const minForwardDot = Math.cos(MAX_NECK_YAW) - 0.05;
    let x = 0;
    let z = 0;

    // Run forward, pivot 180° back, then immediately pivot 180° forward again.
    const phases: {
      frames: number;
      yaw: number;
      move: CharacterState["move"];
      speed: number;
      gazeYawOffset?: number;
    }[] = [
      { frames: 18, yaw: 0, move: "run", speed: 6.5, gazeYawOffset: 0.4 },
      { frames: 12, yaw: 0, move: "turnSkid", speed: 3.0, gazeYawOffset: 0.4 },
      { frames: 24, yaw: Math.PI, move: "run", speed: 6.5, gazeYawOffset: 0 },
      {
        frames: 12,
        yaw: Math.PI,
        move: "turnSkid",
        speed: 3.0,
        gazeYawOffset: 0,
      },
      { frames: 24, yaw: 0, move: "run", speed: 6.5, gazeYawOffset: -0.5 },
      // Immediate snap pivots without turnSkid
      { frames: 15, yaw: Math.PI, move: "run", speed: 4.0, gazeYawOffset: 0 },
      { frames: 15, yaw: 0, move: "run", speed: 4.0, gazeYawOffset: 0 },
    ];

    for (const phase of phases) {
      for (let f = 0; f < phase.frames; f++) {
        const vx = Math.sin(phase.yaw) * phase.speed;
        const vz = Math.cos(phase.yaw) * phase.speed;
        x += vx / 60;
        z += vz / 60;
        actor.update(1 / 60, {
          x,
          y: 0,
          z,
          vx,
          vy: 0,
          vz,
          yaw: phase.yaw,
          grounded: true,
          runSpeed: phase.speed,
          move: phase.move,
          moveTime: f / 60,
          gazeYawOffset: phase.gazeYawOffset,
          gazePitchOffset: 0,
        });
        actor.group.updateMatrixWorld(true);

        assert.ok(
          Math.abs(head.rotation.y) <= MAX_NECK_YAW + 1e-6,
          `head yaw ${head.rotation.y} exceeded neck limit ${MAX_NECK_YAW} during ${phase.move}`,
        );
        if (phase.move === "turnSkid") {
          assert.equal(
            head.rotation.y,
            0,
            "turnSkid keeps head aligned with body instead of twisting behind shoulders",
          );
        }

        const bodyForward = forward
          .clone()
          .transformDirection(actor.group.matrixWorld)
          .setY(0)
          .normalize();
        const headForward = forward
          .clone()
          .transformDirection(head.matrixWorld)
          .setY(0)
          .normalize();
        assert.ok(
          headForward.dot(bodyForward) >= minForwardDot,
          `head twisted behind torso (dot=${headForward.dot(bodyForward)}) during ${phase.move}`,
        );
      }
    }
  } finally {
    actor.dispose();
  }
});

test("gazeYawOffset and gazePitchOffset clamp extreme inputs to anatomical neck limits", () => {
  const driver = createMotionDriver("nephi");
  try {
    const head = driver.group.getObjectByName("head")!;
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

    driver.update(1 / 60, {
      ...base,
      gazeYawOffset: Math.PI,
      gazePitchOffset: 1.5,
    });
    assert.ok(
      Math.abs(head.rotation.y) <= MAX_NECK_YAW + 1e-6,
      `clamped positive yaw: ${head.rotation.y}`,
    );
    assert.ok(
      Math.abs(head.rotation.x) <= MAX_NECK_PITCH + 1e-6,
      `clamped positive pitch: ${head.rotation.x}`,
    );

    driver.update(1 / 60, {
      ...base,
      gazeYawOffset: -Math.PI,
      gazePitchOffset: -1.5,
    });
    assert.ok(
      Math.abs(head.rotation.y) <= MAX_NECK_YAW + 1e-6,
      `clamped negative yaw: ${head.rotation.y}`,
    );
    assert.ok(
      Math.abs(head.rotation.x) <= MAX_NECK_PITCH + 1e-6,
      `clamped negative pitch: ${head.rotation.x}`,
    );
  } finally {
    driver.dispose();
  }
});
