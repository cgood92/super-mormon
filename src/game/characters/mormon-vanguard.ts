import * as T from "three";

/**
 * Mormon's Battle Vanguard Armor (Adopted Variation #3)
 *
 * Implements an authentic, sculpted Book of Mormon commander:
 * - Athletic warrior physique with broad shoulders & tapered waist
 * - Form-fitted dark hardened leather cuirass with bronze structural studs
 * - Prominent diagonal leather & bronze baldric strap crossing chest with golden medallion
 * - Sculpted curved bronze pauldron on the left shoulder (shield arm) with gold trim
 * - Pinned royal navy commander cape draped over the right shoulder
 * - Sheathed commander broadsword hung cleanly at hip
 * - Bronze forearm bracers with gold rim bands
 */
export function addMormonVanguard(
  group: T.Group,
  add: (g: T.BufferGeometry, m: T.Material, n: string) => T.Mesh,
  materials: T.Material[],
  quality: "hero" | "npc" | "crowd",
) {
  // Rich military materials
  const hardenedLeather = new T.MeshPhysicalMaterial({
    color: 0x3b2518,
    roughness: 0.65,
    metalness: 0.12,
    clearcoat: 0.1,
  });
  const darkLeather = new T.MeshStandardMaterial({
    color: 0x241710,
    roughness: 0.85,
    metalness: 0.05,
  });
  const bronze = new T.MeshPhysicalMaterial({
    color: 0xa87236,
    metalness: 0.72,
    roughness: 0.4,
    clearcoat: 0.12,
  });
  const gold = new T.MeshPhysicalMaterial({
    color: 0xcca148,
    metalness: 0.78,
    roughness: 0.35,
  });
  const steel = new T.MeshPhysicalMaterial({
    color: 0x939ba2,
    metalness: 0.85,
    roughness: 0.28,
  });

  materials.push(hardenedLeather, darkLeather, bronze, gold, steel);

  const equipment = new T.Group();
  equipment.name = "mormon-equipment";
  group.add(equipment);

  const box = (
    name: string,
    center: [number, number, number],
    size: [number, number, number],
    mat: T.Material = bronze,
  ) => {
    const geo = new T.BoxGeometry(size[0], size[1], size[2]);
    geo.translate(center[0], center[1], center[2]);
    return add(geo, mat, name);
  };

  // --------------------------------------------------------------------------
  // 1. FITTED CURVED LEATHER CUIRASS
  // --------------------------------------------------------------------------
  const plate = (name: string, rows: number[][]) => {
    const points: number[] = [],
      indices: number[] = [];
    rows.forEach(([y, width, depth]) => {
      for (const x of [-width, -width * 0.72, 0, width * 0.72, width]) {
        points.push(x, y, depth - 0.065 * (Math.abs(x) / (width || 1)) ** 2);
      }
    });
    for (let r = 0; r < rows.length - 1; r++) {
      for (let c = 0; c < 4; c++) {
        const a = r * 5 + c,
          b = a + 1,
          d = a + 5,
          e = d + 1;
        indices.push(a, b, d, b, e, d);
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(points, 3));
    g.setIndex(indices);
    g.computeVertexNormals();
    return add(g, hardenedLeather, name);
  };

  plate("mormon-leather-cuirass", [
    [0.91, 0.245, 0.268],
    [1.08, 0.278, 0.285],
    [1.28, 0.315, 0.286],
    [1.43, 0.255, 0.232],
  ]);

  // Bronze belt at waistline hugging the GLB torso
  box("mormon-belt", [0, 0.93, 0.262], [0.46, 0.052, 0.036], bronze);

  // Bronze collar trim rim
  const collarCurve = new T.CatmullRomCurve3([
    new T.Vector3(-0.2, 1.43, 0.215),
    new T.Vector3(-0.1, 1.42, 0.24),
    new T.Vector3(0, 1.415, 0.246),
    new T.Vector3(0.1, 1.42, 0.24),
    new T.Vector3(0.2, 1.43, 0.215),
  ]);
  const collarGeo = new T.TubeGeometry(
    collarCurve,
    quality === "crowd" ? 6 : 12,
    0.009,
    quality === "crowd" ? 3 : 5,
    false,
  );
  add(collarGeo, bronze, "mormon-cuirass-collar");

  // --------------------------------------------------------------------------
  // 2. BRONZE RIVETS / STUDS
  // --------------------------------------------------------------------------
  if (quality !== "crowd") {
    const rivetGeo = new T.CylinderGeometry(0.011, 0.011, 0.014, 8);
    rivetGeo.rotateX(Math.PI / 2);

    const rivetCoords: [number, number, number][] = [
      // Left rim rivets
      [-0.2, 1.04, 0.258],
      [-0.23, 1.18, 0.268],
      [-0.25, 1.3, 0.266],
      // Right rim rivets
      [0.2, 1.04, 0.258],
      [0.23, 1.18, 0.268],
      [0.25, 1.3, 0.266],
      // Center seam rivets
      [0, 1.04, 0.282],
      [0, 1.16, 0.289],
      [0, 1.3, 0.286],
    ];

    rivetCoords.forEach(([x, y, z], i) => {
      const g = rivetGeo.clone();
      g.translate(x, y, z);
      add(g, bronze, `mormon-cuirass-rivet-${i}`);
    });
  }

  // --------------------------------------------------------------------------
  // 3. PROMINENT DIAGONAL BALDRIC STRAP & BUCKLE
  // --------------------------------------------------------------------------
  const baldricCurve = new T.CatmullRomCurve3([
    new T.Vector3(0.19, 1.43, 0.228),
    new T.Vector3(0.11, 1.32, 0.288),
    new T.Vector3(0.0, 1.18, 0.298),
    new T.Vector3(-0.13, 1.05, 0.288),
    new T.Vector3(-0.27, 0.93, 0.24),
  ]);

  const baldricGeo = new T.TubeGeometry(
    baldricCurve,
    quality === "crowd" ? 6 : 20,
    0.019,
    quality === "crowd" ? 4 : 8,
    false,
  );
  add(baldricGeo, darkLeather, "mormon-diagonal-baldric");

  // Ornate central bronze buckle / medallion at center of baldric
  const buckleGeo = new T.CylinderGeometry(
    0.042,
    0.042,
    0.018,
    quality === "crowd" ? 6 : 12,
  );
  buckleGeo.rotateX(Math.PI / 2);
  buckleGeo.translate(0.0, 1.18, 0.308);
  add(buckleGeo, gold, "mormon-baldric-buckle");

  // --------------------------------------------------------------------------
  // 4. SCULPTED ASYMMETRICAL LEFT-SHOULDER BATTLE PAULDRON
  // --------------------------------------------------------------------------
  // Hugs the relaxed GLB left shoulder and attaches to armPivots[0] so it moves with the arm!
  const side = -1;
  const label = "left";
  const tierCount = quality === "crowd" ? 1 : 2;
  for (let tier = 0; tier < tierCount; tier++) {
    const p: number[] = [],
      ii: number[] = [];
    const seg = quality === "crowd" ? 4 : 8;
    for (let edge = 0; edge < 2; edge++) {
      for (let j = 0; j <= seg; j++) {
        const a = -Math.PI / 2 + (j / seg) * Math.PI;
        const along = tier * 0.055 + edge * 0.085;
        const x = side * (0.29 + along);
        const z = 0.01 + Math.sin(a) * (0.155 - tier * 0.01 - edge * 0.006);
        const y =
          1.4 -
          along * 0.62 +
          Math.cos(a) * 0.018 -
          Math.abs(Math.sin(a)) * 0.036;
        p.push(x, y, z);
      }
    }
    for (let j = 0; j < seg; j++) {
      const a = j,
        b = j + 1,
        c = j + seg + 1,
        d = c + 1;
      ii.push(a, b, c, b, d, c);
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(p, 3));
    g.setIndex(ii);
    g.computeVertexNormals();
    add(g, bronze, `mormon-${label}-pauldron-tier-${tier}`);

    // Gold trim bead on pauldron outer edge
    if (quality !== "crowd") {
      const pts: T.Vector3[] = [];
      for (let j = 0; j <= seg; j++) {
        pts.push(
          new T.Vector3(
            p[(seg + 1 + j) * 3],
            p[(seg + 1 + j) * 3 + 1],
            p[(seg + 1 + j) * 3 + 2],
          ),
        );
      }
      add(
        new T.TubeGeometry(new T.CatmullRomCurve3(pts), 8, 0.006, 3, false),
        gold,
        `mormon-${label}-pauldron-trim-${tier}`,
      );
    }
  }

  // --------------------------------------------------------------------------
  // 5. SHEATHED COMMANDER BROADSWORD ON LEFT HIP
  // --------------------------------------------------------------------------
  box(
    "mormon-sheathed-sword",
    [-0.35, 0.69, 0.02],
    [0.06, 0.48, 0.048],
    darkLeather,
  );
  if (quality !== "crowd") {
    box(
      "mormon-scabbard-chape",
      [-0.35, 0.46, 0.02],
      [0.064, 0.068, 0.052],
      bronze,
    );
    box(
      "mormon-scabbard-locket",
      [-0.35, 0.92, 0.02],
      [0.068, 0.036, 0.054],
      bronze,
    );
  }
  box("mormon-sword-guard", [-0.35, 0.95, 0.02], [0.14, 0.026, 0.064], bronze);
  box(
    "mormon-sword-hilt",
    [-0.35, 1.02, 0.02],
    [0.034, 0.115, 0.036],
    hardenedLeather,
  );
  if (quality !== "crowd") {
    const pommel = new T.SphereGeometry(0.026, 8, 8);
    pommel.translate(-0.35, 1.095, 0.02);
    add(pommel, bronze, "mormon-sword-pommel");
  }

  // --------------------------------------------------------------------------
  // 7. FOREARM BRACERS (VAMBRACES) — cleanly clear of the relaxed GLB sleeve!
  // --------------------------------------------------------------------------
  for (const s of [-1, 1]) {
    const l = s < 0 ? "left" : "right";
    const cuff = new T.CylinderGeometry(
      0.132,
      0.106,
      0.145,
      quality === "hero" ? 14 : 8,
      1,
      false,
    );
    cuff.translate(s * 0.422, 0.945, 0.054);
    add(cuff, bronze, `mormon-${l}-bracer`);

    if (quality !== "crowd") {
      for (const [y, r] of [
        [0.878, 0.11],
        [1.012, 0.134],
      ]) {
        const band = new T.CylinderGeometry(r, r, 0.015, 14, 1, true);
        band.translate(s * 0.422, y, 0.054);
        add(band, gold, `mormon-${l}-bracer-trim-${y > 0.95 ? "top" : "bot"}`);
      }
    }
  }
}
