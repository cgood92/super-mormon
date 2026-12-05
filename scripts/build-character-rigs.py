"""
Generate single-shell, full-skeleton stylized character rigs in Blender and export:
  1. public/models/robed-coat-rig.glb  (+ src/game/characters/generated/robed-coat-rig-data.ts)
     - Open-front overcoat + recessed front tunic + cuffs + optional regal lapel embroidery
  2. public/models/tunic-rig.glb       (+ src/game/characters/generated/tunic-rig-data.ts)
     - Single-shell full tunic (no outer coat) for undertunic & modern characters

Run with:
  blender --background --python scripts/build-character-rigs.py
"""

import base64
import math
import os
import bpy
import bmesh
from mathutils import Vector

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
COAT_GLB_PATH = os.path.join(REPO_ROOT, "public", "models", "robed-coat-rig.glb")
COAT_TS_PATH = os.path.join(
    REPO_ROOT, "src", "game", "characters", "generated", "robed-coat-rig-data.ts"
)
TUNIC_GLB_PATH = os.path.join(REPO_ROOT, "public", "models", "tunic-rig.glb")
TUNIC_TS_PATH = os.path.join(
    REPO_ROOT, "src", "game", "characters", "generated", "tunic-rig-data.ts"
)


def to_blender(x: float, y: float, z: float) -> Vector:
    """Convert Three.js (X left/right, Y up, +Z front) -> Blender (X, -Z, Y)."""
    return Vector((x, -z, y))


def from_blender(v: Vector) -> tuple[float, float, float]:
    """Convert Blender (X, Y, Z) -> Three.js (X, Z, -Y)."""
    return (v.x, v.z, -v.y)


def clamp(v: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, v))


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    t = clamp((x - edge0) / (edge1 - edge0) if edge1 != edge0 else 0.0, 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def smootherstep(edge0: float, edge1: float, x: float) -> float:
    t = clamp((x - edge0) / (edge1 - edge0) if edge1 != edge0 else 0.0, 0.0, 1.0)
    return t * t * t * (t * (t * 6.0 - 15.0) + 10.0)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_material(name: str, rgba: tuple[float, float, float, float], roughness=0.82):
    mat = bpy.data.materials.new(name=name)
    bsdf = mat.node_tree.nodes.get("Principled BSDF") if mat.node_tree else None
    if bsdf:
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Roughness"].default_value = roughness
    return mat


def create_armature():
    """Unified 9-bone humanoid skeleton with exact identity rest quaternions."""
    arm_data = bpy.data.armatures.new("CharacterRig")
    arm_obj = bpy.data.objects.new("CharacterRig", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    def add_bone(name, head_tj, parent_name=None):
        b = arm_data.edit_bones.new(name)
        b.head = to_blender(*head_tj)
        b.tail = to_blender(head_tj[0], head_tj[1] + 0.20, head_tj[2])
        b.roll = 0.0
        if parent_name:
            b.parent = arm_data.edit_bones[parent_name]
            b.use_connect = False
        return b

    add_bone("torso", (0.0, 0.90, 0.0))
    add_bone("left-arm", (-0.355, 1.29, 0.0), "torso")
    add_bone("right-arm", (0.355, 1.29, 0.0), "torso")

    for side, prefix in [(-1, "left"), (1, "right")]:
        x = side * 0.205
        add_bone(f"{prefix}-leg", (x, 0.72, 0.0), "torso")
        add_bone(f"{prefix}-knee", (x, 0.37, 0.0), f"{prefix}-leg")
        add_bone(f"{prefix}-foot", (x, 0.10, 0.0), f"{prefix}-knee")

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def build_single_shell_garment(materials, has_coat: bool):
    """
    Build ONE clean, watertight single-shell garment:
      - has_coat=True: open-front coat + recessed front tunic + smooth sleeves + underside
      - has_coat=False: continuous full tunic + smooth full sleeves + underside
    """
    mesh = bpy.data.meshes.new("GarmentBody")
    obj = bpy.data.objects.new("GarmentBody", mesh)
    bpy.context.collection.objects.link(obj)
    for m in materials:
        obj.data.materials.append(m)

    MAT_COAT = 0
    MAT_TUNIC_CUFF = 1
    MAT_FRONT_TUNIC = 2
    MAT_UNDERSIDE = 3

    bm = bmesh.new()
    N = 32

    def ring_angles_for(open_ang: float) -> list[float]:
        if not has_coat:
            return [2.0 * math.pi * i / N for i in range(N)]
        lapel_outer = open_ang + 0.085
        back_span = 2.0 * math.pi - 2.0 * lapel_outer
        angs = [0.0] * N
        angs[0] = 0.0
        angs[1] = 0.5 * open_ang
        angs[2] = open_ang
        angs[30] = -open_ang
        angs[31] = -0.5 * open_ang
        for k in range(27):
            t = k / 26.0
            angs[3 + k] = lapel_outer + t * back_span
        return angs

    # Slightly slimmer silhouette when wearing just an undertunic (no outer coat)
    s_w = 1.0 if has_coat else 0.92
    stations = [
        (0.540, 0.120 * s_w, 0.105 * s_w, 0.40, 0.000, "under_cap"),
        (0.490, 0.240 * s_w, 0.210 * s_w, 0.40, 0.000, "under_inner"),
        (0.360, 0.295 * s_w, 0.260 * s_w, 0.40, 0.006, "under_inner"),
        (0.255, 0.325 * s_w, 0.285 * s_w, 0.40, 0.016, "hem_in"),
        (0.220, 0.370 * s_w, 0.330 * s_w, 0.40, 0.026, "hem_bot"),
        (0.320, 0.362 * s_w, 0.322 * s_w, 0.39, 0.028, "skirt"),
        (0.450, 0.342 * s_w, 0.306 * s_w, 0.38, 0.028, "skirt"),
        (0.580, 0.324 * s_w, 0.288 * s_w, 0.37, 0.028, "skirt"),
        (0.710, 0.308 * s_w, 0.274 * s_w, 0.36, 0.028, "skirt"),
        (0.830, 0.300 * s_w, 0.264 * s_w, 0.35, 0.028, "skirt"),
        (0.920, 0.298 * s_w, 0.260 * s_w, 0.34, 0.028, "waist"),
        (1.010, 0.304 * s_w, 0.264 * s_w, 0.33, 0.028, "torso"),
        (1.100, 0.322 * s_w, 0.272 * s_w, 0.32, 0.028, "torso"),
        (1.190, 0.346 * s_w, 0.276 * s_w, 0.30, 0.026, "torso"),
        (1.280, 0.364 * s_w, 0.270 * s_w, 0.28, 0.024, "torso"),
        (1.365, 0.345 * s_w, 0.250 * s_w, 0.26, 0.020, "torso"),
        (1.430, 0.270 * s_w, 0.212 * s_w, 0.24, 0.014, "collar_top"),
        (1.465, 0.195, 0.175, 0.22, 0.008, "collar_top"),
        (1.445, 0.135, 0.130, 0.22, 0.004, "collar_in"),
    ]

    rings = []
    ring_angs_list = []
    for y, rx, rz, open_ang, recess, kind in stations:
        angs = ring_angles_for(open_ang)
        ring_angs_list.append(angs)
        ring = []
        for idx, a in enumerate(angs):
            is_inner = has_coat and (idx in (30, 31, 0, 1, 2))
            tunic_t = 1.0 if is_inner else 0.0

            sa = ((a + math.pi) % (2.0 * math.pi)) - math.pi
            abs_sa = abs(sa)
            rear_t = smoothstep(0.6, 2.2, abs_sa)
            skirt_t = 1.0 - smoothstep(0.24, 0.90, y)
            back_boost = (
                0.0
                if (not has_coat or kind in ("under_cap", "under_inner"))
                else 0.030 * rear_t * skirt_t
            )

            r_x = rx - recess * tunic_t
            r_z = rz - recess * tunic_t + back_boost

            x = r_x * math.sin(sa)
            z = r_z * math.cos(sa)
            if kind == "collar_in":
                z += 0.020
            elif kind == "collar_top" and y > 1.45:
                z += 0.015
            ring.append(bm.verts.new(to_blender(x, y, z)))
        rings.append(ring)

    center_cap_vert = bm.verts.new(to_blender(0.0, 0.560, 0.0))
    bm.verts.ensure_lookup_table()

    for i in range(N):
        j = (i + 1) % N
        f = bm.faces.new((center_cap_vert, rings[0][j], rings[0][i]))
        f.material_index = MAT_UNDERSIDE
        f.smooth = True

    sleeve_faces_left = []
    sleeve_faces_right = []

    for r_idx in range(len(rings) - 1):
        r0 = rings[r_idx]
        r1 = rings[r_idx + 1]
        y_mid = 0.5 * (stations[r_idx][0] + stations[r_idx + 1][0])
        k0, k1 = stations[r_idx][5], stations[r_idx + 1][5]
        angs = ring_angs_list[r_idx]

        for i in range(N):
            j = (i + 1) % N
            f = bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
            f.smooth = True

            if k0 in ("under_cap", "under_inner") or k1 == "under_inner":
                f.material_index = MAT_UNDERSIDE
            elif not has_coat:
                f.material_index = MAT_TUNIC_CUFF
            elif k0 == "hem_in" or k1 == "hem_in":
                f.material_index = MAT_COAT
            elif i in (30, 31, 0, 1):
                f.material_index = MAT_TUNIC_CUFF if y_mid > 1.24 else MAT_FRONT_TUNIC
            else:
                f.material_index = MAT_COAT

            sa0 = ((angs[i] + math.pi) % (2.0 * math.pi)) - math.pi
            sa1 = ((angs[j] + math.pi) % (2.0 * math.pi)) - math.pi
            a_mid = 0.5 * (sa0 + sa1) if abs(sa1 - sa0) < math.pi else math.pi
            if 12 <= r_idx <= 14:
                if abs(a_mid + math.pi * 0.5) < 0.33:
                    sleeve_faces_left.append(f)
                elif abs(a_mid - math.pi * 0.5) < 0.33:
                    sleeve_faces_right.append(f)

    shoulder_blend_verts = set()

    def build_smooth_sleeve_tube(seed_faces, side: int):
        seed_set = set(seed_faces)
        boundary_edges = []
        for f in seed_faces:
            for e in f.edges:
                if sum(1 for lf in e.link_faces if lf in seed_set) == 1:
                    boundary_edges.append(e)

        adj: dict[bmesh.types.BMVert, list[bmesh.types.BMVert]] = {}
        for e in boundary_edges:
            v0, v1 = e.verts[0], e.verts[1]
            adj.setdefault(v0, []).append(v1)
            adj.setdefault(v1, []).append(v0)

        start_v = next(iter(adj))
        loop_verts = [start_v]
        prev_v = None
        curr_v = start_v
        while True:
            nxt = [v for v in adj[curr_v] if v != prev_v]
            if not nxt:
                break
            next_v = nxt[0]
            if next_v == start_v:
                break
            loop_verts.append(next_v)
            prev_v, curr_v = curr_v, next_v

        bmesh.ops.delete(bm, geom=seed_faces, context="FACES")
        shoulder_blend_verts.update(loop_verts)

        arm_dir = Vector((side * 0.13, -0.982, 0.13)).normalized()
        up_ref = Vector((0.0, 0.0, 1.0))
        u_axis = arm_dir.cross(up_ref).normalized()
        v_axis = u_axis.cross(arm_dir).normalized()

        loop_tj = [Vector(from_blender(v.co)) for v in loop_verts]
        hole_center = sum(loop_tj, Vector((0, 0, 0))) / len(loop_tj)
        loop_angles = [
            math.atan2((p - hole_center).dot(v_axis), (p - hole_center).dot(u_axis))
            for p in loop_tj
        ]

        if has_coat:
            sleeve_rings_spec = [
                (side * 0.375, 1.220, 0.014, 0.128, 0.118, MAT_COAT),
                (side * 0.402, 1.095, 0.032, 0.120, 0.112, MAT_COAT),
                (side * 0.418, 0.945, 0.052, 0.120, 0.110, MAT_COAT),
                (side * 0.414, 0.952, 0.050, 0.086, 0.080, MAT_COAT),
                (side * 0.422, 0.905, 0.060, 0.080, 0.074, MAT_TUNIC_CUFF),
                (side * 0.425, 0.875, 0.066, 0.072, 0.067, MAT_TUNIC_CUFF),
                (side * 0.424, 0.880, 0.066, 0.050, 0.046, MAT_TUNIC_CUFF),
            ]
        else:
            sleeve_rings_spec = [
                (side * 0.365, 1.220, 0.014, 0.112, 0.104, MAT_TUNIC_CUFF),
                (side * 0.394, 1.100, 0.032, 0.098, 0.092, MAT_TUNIC_CUFF),
                (side * 0.414, 0.975, 0.050, 0.086, 0.080, MAT_TUNIC_CUFF),
                (side * 0.425, 0.875, 0.066, 0.074, 0.068, MAT_TUNIC_CUFF),
                (side * 0.424, 0.880, 0.066, 0.050, 0.046, MAT_TUNIC_CUFF),
            ]

        prev_ring = loop_verts
        m = len(loop_verts)
        for ring_idx, (cx, cy, cz, ru, rv, mat_idx) in enumerate(sleeve_rings_spec):
            center = Vector((cx, cy, cz))
            next_ring = []
            for ang in loop_angles:
                pt = (
                    center
                    + u_axis * (math.cos(ang) * ru)
                    + v_axis * (math.sin(ang) * rv)
                )
                next_ring.append(bm.verts.new(to_blender(pt.x, pt.y, pt.z)))

            if ring_idx == 0:
                shoulder_blend_verts.update(next_ring)

            for i in range(m):
                j = (i + 1) % m
                f = bm.faces.new((prev_ring[i], prev_ring[j], next_ring[j], next_ring[i]))
                f.material_index = mat_idx
                f.smooth = True

            prev_ring = next_ring

        wrist_cap = bm.faces.new(prev_ring)
        wrist_cap.material_index = MAT_TUNIC_CUFF
        wrist_cap.smooth = True

    build_smooth_sleeve_tube(sleeve_faces_left, -1)
    build_smooth_sleeve_tube(sleeve_faces_right, 1)

    bmesh.ops.smooth_vert(
        bm,
        verts=list(shoulder_blend_verts),
        factor=0.35,
        use_axis_x=True,
        use_axis_y=True,
        use_axis_z=True,
    )

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    sub = obj.modifiers.new(name="Subsurf", type="SUBSURF")
    sub.levels = 1
    sub.render_levels = 1
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=sub.name)

    return obj


def build_regal_lapel_trim(name: str, side: int, material):
    """
    Build a crisp, fitted gold embroidery trim band along the coat's front lapel edge
    for regal characters (Laban, Nephi-disguised, Lamoni, Amalickiah).
    """
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(material)

    bm = bmesh.new()
    # Follows the exact coat lapel stations from hem (0.24) to collar (1.42)
    lapel_stations = [
        (0.240, 0.376, 0.336, 0.40),
        (0.360, 0.360, 0.320, 0.39),
        (0.520, 0.336, 0.300, 0.38),
        (0.710, 0.314, 0.280, 0.36),
        (0.920, 0.304, 0.266, 0.34),
        (1.100, 0.328, 0.278, 0.32),
        (1.280, 0.370, 0.276, 0.28),
        (1.415, 0.285, 0.222, 0.25),
    ]
    rows = []
    for y, rx, rz, open_ang in lapel_stations:
        a_in = side * (open_ang + 0.045)
        a_out = side * (open_ang + 0.175)
        v_in = bm.verts.new(to_blender(rx * math.sin(a_in), y, rz * math.cos(a_in)))
        v_out = bm.verts.new(to_blender(rx * math.sin(a_out), y, rz * math.cos(a_out)))
        rows.append((v_in, v_out))

    for i in range(len(rows) - 1):
        a0, b0 = rows[i]
        a1, b1 = rows[i + 1]
        verts = (a0, b0, b1, a1) if side > 0 else (b0, a0, a1, b1)
        bm.faces.new(verts).smooth = True

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    return obj


def build_front_belt(material, full_wrap: bool):
    """Build leather belt: front-only when tucked inside open coat, or full wrap on undertunic."""
    mesh = bpy.data.meshes.new("leather-belt")
    obj = bpy.data.objects.new("leather-belt", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(material)

    bm = bmesh.new()
    y_bot, y_top = 0.885, 0.960
    if full_wrap:
        segs = 28
        r_in_x, r_in_z = 0.268, 0.232
        r_out_x, r_out_z = 0.286, 0.250
        bot_out, top_out, bot_in, top_in = [], [], [], []
        for i in range(segs):
            a = 2.0 * math.pi * i / segs
            bot_out.append(bm.verts.new(to_blender(r_out_x * math.sin(a), y_bot, r_out_z * math.cos(a))))
            top_out.append(bm.verts.new(to_blender(r_out_x * math.sin(a), y_top, r_out_z * math.cos(a))))
            bot_in.append(bm.verts.new(to_blender(r_in_x * math.sin(a), y_bot, r_in_z * math.cos(a))))
            top_in.append(bm.verts.new(to_blender(r_in_x * math.sin(a), y_top, r_in_z * math.cos(a))))
        for i in range(segs):
            j = (i + 1) % segs
            bm.faces.new((bot_out[i], bot_out[j], top_out[j], top_out[i])).smooth = True
            bm.faces.new((top_out[i], top_out[j], top_in[j], top_in[i])).smooth = True
            bm.faces.new((bot_in[i], bot_in[j], bot_out[j], bot_out[i])).smooth = True
    else:
        segs = 10
        open_ang = 0.345
        r_in_x, r_in_z = 0.270, 0.232
        r_out_x, r_out_z = 0.284, 0.246
        bot_out, top_out, bot_in, top_in = [], [], [], []
        for i in range(segs + 1):
            a = -open_ang + (2.0 * open_ang * i / segs)
            bot_out.append(bm.verts.new(to_blender(r_out_x * math.sin(a), y_bot, r_out_z * math.cos(a))))
            top_out.append(bm.verts.new(to_blender(r_out_x * math.sin(a), y_top, r_out_z * math.cos(a))))
            bot_in.append(bm.verts.new(to_blender(r_in_x * math.sin(a), y_bot, r_in_z * math.cos(a))))
            top_in.append(bm.verts.new(to_blender(r_in_x * math.sin(a), y_top, r_in_z * math.cos(a))))
        for i in range(segs):
            bm.faces.new((bot_out[i], bot_out[i + 1], top_out[i + 1], top_out[i])).smooth = True
            bm.faces.new((top_out[i], top_out[i + 1], top_in[i + 1], top_in[i])).smooth = True
            bm.faces.new((bot_in[i], bot_in[i + 1], bot_out[i + 1], bot_out[i])).smooth = True

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    return obj


def build_stylized_hand(name: str, side: int, material):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(material)

    bm = bmesh.new()
    hand_rings = [
        (side * 0.424, 0.896, 0.066, 0.046, 0.044),
        (side * 0.426, 0.862, 0.072, 0.052, 0.050),
        (side * 0.430, 0.812, 0.082, 0.064, 0.054),
        (side * 0.432, 0.764, 0.088, 0.062, 0.048),
        (side * 0.430, 0.725, 0.086, 0.044, 0.034),
    ]
    segs = 12
    ring_verts = []
    for cx, cy, cz, rx, rz in hand_rings:
        rv = []
        for i in range(segs):
            a = 2.0 * math.pi * i / segs
            rv.append(
                bm.verts.new(
                    to_blender(cx + rx * math.cos(a), cy, cz + rz * math.sin(a))
                )
            )
        ring_verts.append(rv)

    for r in range(len(ring_verts) - 1):
        for i in range(segs):
            j = (i + 1) % segs
            f = bm.faces.new(
                (ring_verts[r][i], ring_verts[r][j], ring_verts[r + 1][j], ring_verts[r + 1][i])
            )
            f.smooth = True

    bm.faces.new(list(reversed(ring_verts[0]))).smooth = True
    bm.faces.new(ring_verts[-1]).smooth = True

    thumb_mat = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
    for v in thumb_mat["verts"]:
        tx = side * 0.384 + v.co.x * 0.026
        ty = 0.795 + v.co.y * 0.044
        tz = 0.114 + v.co.z * 0.026
        v.co = to_blender(tx, ty, tz)

    for f in bm.faces:
        f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    sub = obj.modifiers.new(name="Subsurf", type="SUBSURF")
    sub.levels = 1
    sub.render_levels = 1
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=sub.name)

    return obj


def build_trouser(name: str, side: int, material):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(material)

    bm = bmesh.new()
    cx = side * 0.165
    leg_rings = [
        (0.620, 0.098, 0.098),
        (0.500, 0.092, 0.092),
        (0.370, 0.084, 0.084),
        (0.250, 0.076, 0.076),
        (0.165, 0.070, 0.070),
        (0.080, 0.062, 0.062),
    ]
    segs = 14
    rings = []
    for y, rx, rz in leg_rings:
        rv = []
        for i in range(segs):
            a = 2.0 * math.pi * i / segs
            rv.append(
                bm.verts.new(
                    to_blender(cx + rx * math.cos(a), y, rz * math.sin(a))
                )
            )
        rings.append(rv)

    for r in range(len(rings) - 1):
        for i in range(segs):
            j = (i + 1) % segs
            f = bm.faces.new(
                (rings[r][i], rings[r][j], rings[r + 1][j], rings[r + 1][i])
            )
            f.smooth = True

    bm.faces.new(list(reversed(rings[0]))).smooth = True
    bm.faces.new(rings[-1]).smooth = True

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    return obj


def build_sandal(name: str, side: int, material):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(material)

    bm = bmesh.new()
    cx = side * 0.165
    foot_rings = [
        (0.000, cx, 0.045, 0.082, 0.145),
        (0.032, cx, 0.048, 0.086, 0.152),
        (0.075, cx, 0.042, 0.082, 0.138),
        (0.128, cx, 0.015, 0.076, 0.095),
        (0.185, cx, 0.002, 0.074, 0.078),
    ]
    segs = 14
    rings = []
    for y, x0, z0, rx, rz in foot_rings:
        rv = []
        for i in range(segs):
            a = 2.0 * math.pi * i / segs
            s = math.sin(a)
            w_scale = 0.85 if s < 0 else 1.0
            rv.append(
                bm.verts.new(
                    to_blender(x0 + rx * w_scale * math.cos(a), y, z0 + rz * s)
                )
            )
        rings.append(rv)

    for r in range(len(rings) - 1):
        for i in range(segs):
            j = (i + 1) % segs
            f = bm.faces.new(
                (rings[r][i], rings[r][j], rings[r + 1][j], rings[r + 1][i])
            )
            f.smooth = True

    bm.faces.new(list(reversed(rings[0]))).smooth = True
    bm.faces.new(rings[-1]).smooth = True

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    sub = obj.modifiers.new(name="Subsurf", type="SUBSURF")
    sub.levels = 1
    sub.render_levels = 1
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=sub.name)

    for v in obj.data.vertices:
        if v.co.z < 0.005:
            v.co.z = 0.0

    return obj


def assign_garment_weights(obj, arm_obj):
    bone_names = [
        "torso",
        "left-arm",
        "right-arm",
        "left-leg",
        "right-leg",
        "left-knee",
        "right-knee",
        "left-foot",
        "right-foot",
    ]
    vgroups = {name: obj.vertex_groups.new(name=name) for name in bone_names}

    for v in obj.data.vertices:
        x, y, z = from_blender(v.co)

        arm_x = smootherstep(0.28, 0.37, abs(x))
        arm_y = smootherstep(0.76, 0.92, y) * (1.0 - smootherstep(1.35, 1.46, y))
        sleeve_pure = smootherstep(0.355, 0.395, abs(x)) * (
            1.0 - smootherstep(1.22, 1.32, y)
        )
        w_arm = clamp(max(arm_x * arm_y, sleeve_pure), 0.0, 1.0)

        leg_y = 1.0 - smootherstep(0.28, 0.80, y)
        w_leg_total = (1.0 - w_arm) * leg_y * 0.65
        right_share = smoothstep(-0.16, 0.16, x)
        w_right_leg = w_leg_total * right_share
        w_left_leg = w_leg_total * (1.0 - right_share)

        w_torso = max(0.0, 1.0 - w_arm - w_left_leg - w_right_leg)

        weights = {"torso": w_torso}
        if w_arm > 1e-4:
            weights["left-arm" if x < 0 else "right-arm"] = w_arm
        if w_left_leg > 1e-4:
            weights["left-leg"] = w_left_leg
        if w_right_leg > 1e-4:
            weights["right-leg"] = w_right_leg

        total = sum(weights.values()) or 1.0
        for bname, w in weights.items():
            vgroups[bname].add([v.index], w / total, "REPLACE")

    obj.parent = arm_obj
    mod = obj.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj


def assign_rigid_or_leg_weights(obj, arm_obj, kind: str, side: int):
    prefix = "left" if side < 0 else "right"
    bone_names = [
        "torso",
        "left-arm",
        "right-arm",
        "left-leg",
        "right-leg",
        "left-knee",
        "right-knee",
        "left-foot",
        "right-foot",
    ]
    vgroups = {name: obj.vertex_groups.new(name=name) for name in bone_names}

    for v in obj.data.vertices:
        _, y, _ = from_blender(v.co)
        if kind == "torso":
            vgroups["torso"].add([v.index], 1.0, "REPLACE")
        elif kind == "hand":
            vgroups[f"{prefix}-arm"].add([v.index], 1.0, "REPLACE")
        elif kind == "sandal":
            vgroups[f"{prefix}-foot"].add([v.index], 1.0, "REPLACE")
        elif kind == "trouser":
            w_leg = smoothstep(0.32, 0.43, y)
            w_foot = 1.0 - smoothstep(0.11, 0.20, y)
            w_knee = max(0.0, 1.0 - w_leg - w_foot)
            total = w_leg + w_knee + w_foot or 1.0
            if w_leg > 1e-4:
                vgroups[f"{prefix}-leg"].add([v.index], w_leg / total, "REPLACE")
            if w_knee > 1e-4:
                vgroups[f"{prefix}-knee"].add([v.index], w_knee / total, "REPLACE")
            if w_foot > 1e-4:
                vgroups[f"{prefix}-foot"].add([v.index], w_foot / total, "REPLACE")

    obj.parent = arm_obj
    mod = obj.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj


def split_garment_by_material(garment_obj):
    bpy.ops.object.select_all(action="DESELECT")
    garment_obj.select_set(True)
    bpy.context.view_layer.objects.active = garment_obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.separate(type="MATERIAL")
    bpy.ops.object.mode_set(mode="OBJECT")

    name_map = {
        "Coat": "flowing-mantle",
        "Tunic": "continuous-robe-and-sleeves",
        "FrontTunic": "visible-front-tunic",
        "Underside": "robe-underside",
    }
    for obj in bpy.context.selected_objects:
        if obj.type != "MESH" or len(obj.data.polygons) == 0:
            continue
        mat_idx = obj.data.polygons[0].material_index
        mat = obj.data.materials[mat_idx]
        target_name = name_map.get(mat.name, obj.name)
        obj.name = target_name
        obj.data.name = target_name
        obj.data.materials.clear()
        obj.data.materials.append(mat)
        for p in obj.data.polygons:
            p.material_index = 0


def export_rig(glb_path: str, ts_path: str, const_name: str, has_coat: bool):
    clear_scene()

    mat_coat = make_material("Coat", (0.28, 0.49, 0.51, 1.0), roughness=0.84)
    mat_tunic = make_material("Tunic", (0.89, 0.82, 0.68, 1.0), roughness=0.86)
    mat_front_tunic = make_material("FrontTunic", (0.89, 0.82, 0.68, 1.0), roughness=0.86)
    mat_underside = make_material("Underside", (0.16, 0.28, 0.30, 1.0), roughness=0.95)
    mat_trim = make_material("Trim", (0.34, 0.25, 0.18, 1.0), roughness=0.78)
    mat_regal = make_material("RegalTrim", (0.80, 0.64, 0.36, 1.0), roughness=0.55)
    mat_skin = make_material("Skin", (0.74, 0.55, 0.41, 1.0), roughness=0.72)
    mat_trouser = make_material("Trouser", (0.89, 0.82, 0.68, 1.0), roughness=0.88)
    mat_sandal = make_material("Sandal", (0.34, 0.25, 0.18, 1.0), roughness=0.82)

    arm_obj = create_armature()
    garment_obj = build_single_shell_garment(
        [mat_coat, mat_tunic, mat_front_tunic, mat_underside], has_coat=has_coat
    )
    assign_garment_weights(garment_obj, arm_obj)
    split_garment_by_material(garment_obj)

    if has_coat:
        for side, prefix in [(-1, "left"), (1, "right")]:
            trim = build_regal_lapel_trim(f"{prefix}-regal-embroidery", side, mat_regal)
            assign_garment_weights(trim, arm_obj)

    belt = build_front_belt(mat_trim, full_wrap=not has_coat)
    assign_rigid_or_leg_weights(belt, arm_obj, "torso", 0)

    for side, prefix in [(-1, "left"), (1, "right")]:
        hand = build_stylized_hand(f"{prefix}-hand", side, mat_skin)
        assign_rigid_or_leg_weights(hand, arm_obj, "hand", side)

        trouser = build_trouser(f"{prefix}-trouser", side, mat_trouser)
        assign_rigid_or_leg_weights(trouser, arm_obj, "trouser", side)

        sandal = build_sandal(f"{prefix}-sandal", side, mat_sandal)
        assign_rigid_or_leg_weights(sandal, arm_obj, "sandal", side)

    os.makedirs(os.path.dirname(glb_path), exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_skins=True,
        export_all_influences=False,
        export_normals=True,
        export_texcoords=False,
        export_materials="EXPORT",
    )

    with open(glb_path, "rb") as f:
        glb_bytes = f.read()

    os.makedirs(os.path.dirname(ts_path), exist_ok=True)
    b64 = base64.b64encode(glb_bytes).decode("ascii")
    rel_glb = os.path.relpath(glb_path, REPO_ROOT)
    with open(ts_path, "w", encoding="utf-8") as f:
        f.write("// Auto-generated by scripts/build-character-rigs.py — do not edit by hand.\n")
        f.write(f"// Source GLB: {rel_glb} ({len(glb_bytes)} bytes)\n")
        f.write(f'export const {const_name} = "{b64}";\n')

    total_verts = sum(len(o.data.vertices) for o in bpy.data.objects if o.type == "MESH")
    print(f"Exported {rel_glb} ({len(glb_bytes)} bytes, ~{total_verts} verts)")


def main():
    export_rig(COAT_GLB_PATH, COAT_TS_PATH, "ROBED_COAT_RIG_GLB_BASE64", has_coat=True)
    export_rig(TUNIC_GLB_PATH, TUNIC_TS_PATH, "TUNIC_RIG_GLB_BASE64", has_coat=False)


if __name__ == "__main__":
    main()
