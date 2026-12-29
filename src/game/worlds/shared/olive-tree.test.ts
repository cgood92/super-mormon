import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import {
  buildOliveTree,
  createOliveCanopyPuffGeometry,
  createOliveShrubGeometry,
  oliveTrunkRadiusAt,
} from "./olive-tree";
import { sceneryCollisionErrors } from "./scenery";
import type { Solid } from "../../physics/physics";

test("olive canopy puffs use smooth indexed normals and shrubs ground below y=0", () => {
  const puff = createOliveCanopyPuffGeometry(2, 0.5);
  assert.ok(
    puff.index,
    "canopy puff geometry must be indexed for smooth normals",
  );
  assert.ok(puff.getAttribute("normal"), "canopy puff needs vertex normals");
  assert.ok(puff.getAttribute("color"), "canopy puff needs AO vertex colors");

  const shrub = createOliveShrubGeometry();
  shrub.computeBoundingBox();
  assert.ok(
    shrub.boundingBox!.min.y < 0,
    "shrub base seats slightly below y=0",
  );
  assert.ok(shrub.boundingBox!.max.y > 0.4, "shrub rises visibly above soil");

  puff.dispose();
  shrub.dispose();
});

test("olive tree trunk, scaled boughs, canopy, and olives stay anchored with valid collision", () => {
  const root = new T.Group();
  const solids: Solid[] = [];
  const tree = buildOliveTree(root, solids, 4, -6, 1.2);
  root.updateMatrixWorld(true);

  assert.deepEqual(sceneryCollisionErrors(root, solids), []);
  assert.equal(solids.length, 1);

  const trunkBox = new T.Box3().setFromObject(tree.trunk);
  assert.ok(trunkBox.min.y <= 0, "trunk root collar seats into soil");
  assert.ok(
    trunkBox.max.y > tree.crown.position.y,
    "trunk extends into crown fork",
  );

  // Even when shrunk to sapling scale (0.55), boughs must still seat inside the trunk top.
  tree.crown.scale.setScalar(0.55);
  root.updateMatrixWorld(true);
  const boughs = tree.crown.getObjectByName("Olive primary boughs")!;
  const boughBox = new T.Box3().setFromObject(boughs);
  assert.ok(
    boughBox.min.y < trunkBox.max.y,
    "scaled sapling boughs must remain anchored inside trunk top",
  );

  // Full canopy fruit stays within the canopy puffs' bounding box.
  tree.crown.scale.setScalar(1);
  root.updateMatrixWorld(true);
  const canopyBox = new T.Box3();
  tree.crown.children.forEach((child) => {
    if (child.name === "High olive canopy") canopyBox.expandByObject(child);
  });
  const m = new T.Matrix4();
  const p = new T.Vector3();
  for (let i = 0; i < tree.fruit.count; i++) {
    tree.fruit.getMatrixAt(i, m);
    p.setFromMatrixPosition(m).applyMatrix4(tree.crown.matrixWorld);
    assert.ok(
      canopyBox.clone().expandByScalar(0.25).containsPoint(p),
      `olive ${i} floats outside canopy bounds`,
    );
  }

  assert.ok(
    oliveTrunkRadiusAt(0, 1.35) > oliveTrunkRadiusAt(3, 1.35),
    "trunk flares at base",
  );
});
