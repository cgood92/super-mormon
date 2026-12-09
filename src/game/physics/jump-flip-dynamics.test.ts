import assert from "node:assert/strict";
import test from "node:test";
import { createPlayer, stepPlayer, type MoveInput } from "./physics.ts";
import { createMotionDriver } from "../characters/character-motion.ts";

const idle: MoveInput = { x: 0, y: 0, jump: false, jumpHeld: false };

function runUp(p: ReturnType<typeof createPlayer>, frames = 35) {
  for (let i = 0; i < frames; i++) {
    stepPlayer(p, { ...idle, y: 1 }, 1 / 60, 0, []);
  }
}

function landJump(p: ReturnType<typeof createPlayer>, jumpHeld = true) {
  stepPlayer(p, { ...idle, y: 1, jump: true, jumpHeld }, 1 / 60, 0, []);
  for (let i = 0; i < 150 && !p.grounded; i++) {
    stepPlayer(p, { ...idle, y: 1, jumpHeld }, 1 / 60, 0, []);
  }
}

function simulateJump(
  setup: (p: ReturnType<typeof createPlayer>) => void,
  launchInput: MoveInput,
  airInput: MoveInput,
) {
  const p = createPlayer();
  setup(p);
  const startZ = p.z;
  const dt = 1 / 60;
  stepPlayer(p, launchInput, dt, 0, []);
  const move = p.move;
  let t = dt;
  let maxY = p.y;
  let apexT = dt;
  let prevVy = p.vy;
  let prevAccel = 0;
  let maxAccelStep = 0;
  let minVy = p.vy;
  let frame = 1;

  while (!p.grounded && frame < 240) {
    stepPlayer(p, airInput, dt, 0, []);
    t += dt;
    frame++;
    if (p.y > maxY) {
      maxY = p.y;
      apexT = t;
    }
    if (p.vy < minVy) minVy = p.vy;
    const accel = (p.vy - prevVy) / dt;
    if (frame > 2 && !p.grounded) {
      maxAccelStep = Math.max(maxAccelStep, Math.abs(accel - prevAccel));
    }
    prevAccel = accel;
    prevVy = p.vy;
  }

  return {
    move,
    maxY,
    riseT: apexT,
    fallT: t - apexT,
    totalT: t,
    minVy,
    maxAccelStep,
    horizDist: Math.hypot(p.x, p.z - startZ),
  };
}

test("full jumps have smooth continuous gravity and crisper descent than ascent", () => {
  const single = simulateJump(
    (p) => runUp(p),
    { ...idle, y: 1, jump: true, jumpHeld: true },
    { ...idle, y: 1, jumpHeld: true },
  );
  assert.equal(single.move, "jump");
  assert.ok(
    single.fallT < single.riseT,
    `descent (${single.fallT.toFixed(3)}s) should be crisper than ascent (${single.riseT.toFixed(3)}s)`,
  );
  assert.ok(
    single.maxAccelStep < 4.5,
    `gravity curve must be smooth without step kinks (max step ${single.maxAccelStep.toFixed(2)} m/s²)`,
  );
});

test("triple jump and backflip commit to identical arcs whether held or tapped", () => {
  const tripleHeld = simulateJump(
    (p) => {
      runUp(p);
      landJump(p);
      landJump(p);
    },
    { ...idle, y: 1, jump: true, jumpHeld: true },
    { ...idle, y: 1, jumpHeld: true },
  );
  const tripleTapped = simulateJump(
    (p) => {
      runUp(p);
      landJump(p);
      landJump(p);
    },
    { ...idle, y: 1, jump: true, jumpHeld: false },
    { ...idle, y: 1, jumpHeld: false },
  );
  assert.equal(tripleHeld.move, "tripleJump");
  assert.equal(tripleTapped.move, "tripleJump");
  assert.ok(
    Math.abs(tripleHeld.maxY - tripleTapped.maxY) < 0.01,
    `triple jump height must not depend on hold: held=${tripleHeld.maxY} tapped=${tripleTapped.maxY}`,
  );

  const backHeld = simulateJump(
    () => {},
    { ...idle, crouch: true, jump: true, jumpHeld: true },
    { ...idle, jumpHeld: true },
  );
  const backTapped = simulateJump(
    () => {},
    { ...idle, crouch: true, jump: true, jumpHeld: false },
    { ...idle, jumpHeld: false },
  );
  assert.equal(backHeld.move, "backflip");
  assert.equal(backTapped.move, "backflip");
  assert.ok(
    Math.abs(backHeld.maxY - backTapped.maxY) < 0.01,
    `backflip height must not depend on hold: held=${backHeld.maxY} tapped=${backTapped.maxY}`,
  );
});

test("SM64 jump progression scales cleanly from single to double to triple jump", () => {
  const single = simulateJump(
    (p) => runUp(p),
    { ...idle, y: 1, jump: true, jumpHeld: true },
    { ...idle, y: 1, jumpHeld: true },
  );
  const dbl = simulateJump(
    (p) => {
      runUp(p);
      landJump(p);
    },
    { ...idle, y: 1, jump: true, jumpHeld: true },
    { ...idle, y: 1, jumpHeld: true },
  );
  const triple = simulateJump(
    (p) => {
      runUp(p);
      landJump(p);
      landJump(p);
    },
    { ...idle, y: 1, jump: true, jumpHeld: true },
    { ...idle, y: 1, jumpHeld: true },
  );
  assert.ok(
    dbl.maxY > single.maxY + 0.5,
    `double (${dbl.maxY}) should clear single (${single.maxY}) by > 0.5m`,
  );
  assert.ok(
    triple.maxY > dbl.maxY + 0.6,
    `triple (${triple.maxY}) should clear double (${dbl.maxY}) by > 0.6m`,
  );
});

test("airborne horizontal momentum is conserved with light drag rather than ground friction", () => {
  const coast = simulateJump(
    (p) => runUp(p),
    { ...idle, y: 1, jump: true, jumpHeld: true },
    { ...idle, jumpHeld: true },
  );
  assert.ok(
    coast.horizDist > 3.5,
    `coasting jump from full run should carry momentum (>3.5m), got ${coast.horizDist.toFixed(2)}m`,
  );
});

test("long fall approaches terminal velocity smoothly instead of accelerating without bound", () => {
  const p = createPlayer(0, 120, 0);
  p.grounded = false;
  for (let i = 0; i < 300 && !p.grounded; i++) {
    stepPlayer(p, idle, 1 / 60, 0, []);
  }
  assert.ok(
    p.vy >= -26.01,
    `vertical velocity must respect terminal velocity cap, got ${p.vy}`,
  );
});

test("flips obey conservation of angular momentum with smooth spin acceleration and continuous limbs", () => {
  const cases: Array<{
    move: "tripleJump" | "backflip" | "sideflip";
    duration: number;
    minRatio: number;
  }> = [
    { move: "tripleJump", duration: 0.7, minRatio: 2.5 },
    { move: "backflip", duration: 0.7, minRatio: 2.2 },
    { move: "sideflip", duration: 0.65, minRatio: 1.75 },
  ];

  for (const { move, duration, minRatio } of cases) {
    const driver = createMotionDriver("nephi");
    const body = driver.group.getObjectByName("body")!;
    const leftLeg = driver.group.getObjectByName("left-leg")!;
    const leftKnee = driver.group.getObjectByName("left-knee")!;
    const leftArm = driver.group.getObjectByName("left-arm")!;

    const dt = 1 / 60;
    const totalFrames = Math.floor(duration / dt);
    let prevAngle = 0;
    let prevOmega = 0;
    let minOmega = Infinity;
    let maxOmega = 0;
    let maxOmegaStep = 0;
    let maxLimbStep = 0;
    let prevLeg = 0;
    let prevKnee = 0;
    let prevArm = 0;
    let peakOmegaT = 0;

    for (let i = 0; i < totalFrames; i++) {
      const t = i * dt;
      driver.update(dt, {
        x: 0,
        y: 2,
        z: 0,
        vx: 0,
        vy: 5 - 15 * t,
        vz: 4,
        yaw: 0,
        grounded: false,
        runSpeed: 4,
        move,
        moveTime: t,
      });
      const angle =
        move === "sideflip" ? body.rotation.z : Math.abs(body.rotation.x);
      if (i > 0) {
        const dAngle = Math.abs(
          Math.atan2(Math.sin(angle - prevAngle), Math.cos(angle - prevAngle)),
        );
        const omega = dAngle / dt;
        if (omega > maxOmega) {
          maxOmega = omega;
          peakOmegaT = t;
        }
        minOmega = Math.min(minOmega, omega);
        if (i > 1) {
          maxOmegaStep = Math.max(maxOmegaStep, Math.abs(omega - prevOmega));
        }
        prevOmega = omega;
        const limbStep = Math.max(
          Math.abs(leftLeg.rotation.x - prevLeg),
          Math.abs(leftKnee.rotation.x - prevKnee),
          Math.abs(leftArm.rotation.x - prevArm),
        );
        maxLimbStep = Math.max(maxLimbStep, limbStep);
      }
      prevAngle = angle;
      prevLeg = leftLeg.rotation.x;
      prevKnee = leftKnee.rotation.x;
      prevArm = leftArm.rotation.x;
    }

    const ratio = maxOmega / minOmega;
    assert.ok(
      ratio >= minRatio,
      `${move} should accelerate into tuck (ω_max/ω_min=${ratio.toFixed(2)}x, expected >=${minRatio}x)`,
    );
    assert.ok(
      peakOmegaT > duration * 0.25 && peakOmegaT < duration * 0.75,
      `${move} peak spin should occur mid-flip at tightest tuck (t=${peakOmegaT.toFixed(2)}s)`,
    );
    assert.ok(
      maxOmegaStep < 1.5,
      `${move} angular velocity must change smoothly (max Δω/frame=${maxOmegaStep.toFixed(2)} rad/s)`,
    );
    assert.ok(
      maxLimbStep < 0.25,
      `${move} limb joints must articulate continuously without snapping (max step=${maxLimbStep.toFixed(2)} rad)`,
    );
    driver.dispose();
  }
});
