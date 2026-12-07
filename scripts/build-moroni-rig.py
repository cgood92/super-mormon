"""
Generate Captain Moroni's single-shell, full-skeleton stylized warrior rig in Blender
and export both:
  1. public/models/moroni-rig.glb
  2. src/game/characters/generated/moroni-rig-data.ts

Single-shell guarantees:
  - Forearm bracers ARE the forearm surface (zero buried skin arm -> zero arm bleed-through!)
  - Shin greaves ARE the shin surface down into the boot (zero buried skin calf -> zero ankle bleed-through!)
  - Red commander's half-cloak has generous rear clearance + identical leg-follow weights as the
    pleated Roman skirt (zero white skirt bleeding through the red cape!)
  - Arms hang cleanly outside the Roman skirt hip width (zero arms going through the skirt!)

Run with:
  blender --background --python scripts/build-moroni-rig.py
"""

import base64
import math
import os
import bpy
import bmesh
from mathutils import Vector

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GLB_PATH = os.path.join(REPO_ROOT, "public", "models", "moroni-rig.glb")
TS_PATH = os.path.join(
    REPO_ROOT, "src", "game", "characters", "generated", "moroni-rig-data.ts"
)


def to_blender(x: float, y: float, z: float) -> Vector:
    return Vector((x, -z, y))


def from_blender(v: Vector) -> tuple[float, float, float]:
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


def make_material(
    name: str, rgba: tuple[float, float, float, float], roughness=0.75, metallic=0.0
):
    mat = bpy.data.materials.new(name=name)
    bsdf = mat.node_tree.nodes.get("Principled BSDF") if mat.node_tree else None
    if bsdf:
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
    return mat


def create_armature():
    """Unified 9-bone humanoid skeleton with exact identity rest quaternions."""
    arm_data = bpy.data.armatures.new("MoroniRig")
    arm_obj = bpy.data.objects.new("MoroniRig", arm_data)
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
    # Arms positioned cleanly outside the Roman skirt hip width so arms NEVER clip the skirt!
    add_bone("left-arm", (-0.385, 1.30, 0.0), "torso")
    add_bone("right-arm", (0.385, 1.30, 0.0), "torso")

    for side, prefix in [(-1, "left"), (1, "right")]:
        x = side * 0.205
        add_bone(f"{prefix}-leg", (x, 0.72, 0.0), "torso")
        add_bone(f"{prefix}-knee", (x, 0.37, 0.0), f"{prefix}-leg")
        add_bone(f"{prefix}-foot", (x, 0.10, 0.0), f"{prefix}-knee")

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def loft_rings(bm, ring_specs, segs=28, closed_cap_top=False, closed_cap_bot=False, mat_fn=None):
    """
    ring_specs: list of (y, rx, rz, z_off, pleat_amp, mat_idx)
    """
    rings = []
    for y, rx, rz, z_off, pleat, _m in ring_specs:
        rv = []
        for i in range(segs):
            a = 2.0 * math.pi * i / segs
            ripple = pleat * math.cos(12.0 * a) if pleat else 0.0
            rv.append(
                bm.verts.new(
                    to_blender(
                        (rx + ripple) * math.sin(a),
                        y,
                        z_off + (rz + ripple) * math.cos(a),
                    )
                )
            )
        rings.append(rv)

    for r in range(len(rings) - 1):
        m_idx = ring_specs[r][5]
        for i in range(segs):
            j = (i + 1) % segs
            f = bm.faces.new((rings[r][i], rings[r][j], rings[r + 1][j], rings[r + 1][i]))
            f.smooth = True
            f.material_index = mat_fn(r, i) if mat_fn else m_idx

    if closed_cap_bot:
        c_bot = bm.verts.new(to_blender(0.0, ring_specs[0][0] + 0.02, ring_specs[0][3]))
        for i in range(segs):
            j = (i + 1) % segs
            f = bm.faces.new((c_bot, rings[0][j], rings[0][i]))
            f.smooth = True
            f.material_index = ring_specs[0][5]

    if closed_cap_top:
        c_top = bm.verts.new(to_blender(0.0, ring_specs[-1][0], ring_specs[-1][3]))
        for i in range(segs):
            j = (i + 1) % segs
            f = bm.faces.new((c_top, rings[-1][i], rings[-1][j]))
            f.smooth = True
            f.material_index = ring_specs[-1][5]

    return rings


def build_torso_and_roman_skirt(materials):
    """
    Single continuous torso + bronze breastplate/backplate + leather belt +
    pleated Roman mid-length warrior skirt + solid recessed underside.
    Zero overlapping inner tunic/skin behind armor!
    """
    mesh = bpy.data.meshes.new("MoroniTorsoSkirt")
    obj = bpy.data.objects.new("MoroniTorsoSkirt", mesh)
    bpy.context.collection.objects.link(obj)
    for m in materials:
        obj.data.materials.append(m)

    MAT_BRONZE = 0
    MAT_CREAM = 1
    MAT_UNDERSIDE = 2
    MAT_LEATHER = 3
    MAT_GOLD = 4

    bm = bmesh.new()
    # From recessed closed underside -> rolled hem -> pleated Roman skirt ->
    # waist belt -> sculpted bronze cuirass -> collar!
    specs = [
        (0.680, 0.140, 0.120, 0.000, 0.000, MAT_UNDERSIDE),
        (0.600, 0.250, 0.215, 0.000, 0.000, MAT_UNDERSIDE),
        (0.515, 0.300, 0.255, 0.000, 0.004, MAT_CREAM),
        # Pleated Roman skirt (y = 0.48 to 0.93) — slim enough so arms stay completely clear!
        (0.480, 0.365, 0.315, 0.000, 0.014, MAT_CREAM),
        (0.600, 0.345, 0.295, 0.000, 0.011, MAT_CREAM),
        (0.740, 0.320, 0.275, 0.000, 0.007, MAT_CREAM),
        (0.870, 0.295, 0.252, 0.000, 0.002, MAT_CREAM),
        # Leather war belt
        (0.910, 0.305, 0.262, 0.000, 0.000, MAT_LEATHER),
        (0.985, 0.308, 0.265, 0.000, 0.000, MAT_LEATHER),
        # Sculpted bronze cuirass (broad heroic chest & back)
        (1.030, 0.315, 0.270, 0.005, 0.000, MAT_BRONZE),
        (1.140, 0.338, 0.282, 0.010, 0.000, MAT_BRONZE),
        (1.260, 0.362, 0.285, 0.010, 0.000, MAT_BRONZE),
        (1.375, 0.352, 0.262, 0.005, 0.000, MAT_BRONZE),
        (1.445, 0.260, 0.210, 0.005, 0.000, MAT_GOLD),
        (1.475, 0.185, 0.168, 0.010, 0.000, MAT_CREAM),
        (1.455, 0.135, 0.130, 0.015, 0.000, MAT_CREAM),
    ]

    def mat_assign(r_idx, _seg):
        return specs[r_idx][5]

    loft_rings(bm, specs, segs=32, closed_cap_bot=True, closed_cap_top=False, mat_fn=mat_assign)

    # Gold central belt medallion
    med = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
    for v in med["verts"]:
        v.co = to_blender(v.co.x * 0.052, 0.948 + v.co.y * 0.052, 0.272 + v.co.z * 0.018)
    for v in med["verts"]:
        for f in v.link_faces:
            f.material_index = MAT_GOLD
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


def build_single_shell_arm(name: str, side: int, materials):
    """
    ONE continuous single-shell arm from shoulder to fingertips:
      - Cream upper sleeve (y = 1.33..1.18)
      - Bare skin upper forearm/elbow (y = 1.18..1.08)
      - Bronze forearm bracer with gold trim rims (y = 1.08..0.88) — NO buried skin inside!
      - Sculpted skin hand + thumb (y = 0.88..0.72)
    Positioned at x = side * 0.455 at wrist -> 100% clear of the Roman skirt (rx <= 0.365)!
    """
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for m in materials:
        obj.data.materials.append(m)

    MAT_BRONZE = 0
    MAT_CREAM = 1
    MAT_SKIN = 2
    MAT_GOLD = 3

    bm = bmesh.new()
    # (cx, cy, cz, rx, rz, mat_idx)
    arm_rings = [
        (side * 0.335, 1.335, 0.008, 0.096, 0.092, MAT_CREAM),
        (side * 0.390, 1.245, 0.018, 0.095, 0.090, MAT_CREAM),
        (side * 0.420, 1.175, 0.028, 0.098, 0.092, MAT_CREAM),
        (side * 0.422, 1.170, 0.028, 0.082, 0.078, MAT_SKIN),  # sleeve cuff step to skin
        (side * 0.436, 1.095, 0.042, 0.080, 0.076, MAT_SKIN),
        # Gold top rim of bracer
        (side * 0.438, 1.085, 0.044, 0.092, 0.088, MAT_GOLD),
        (side * 0.440, 1.065, 0.046, 0.092, 0.088, MAT_BRONZE),
        # Smooth bronze forearm bracer (single shell — zero skin underneath!)
        (side * 0.448, 0.975, 0.060, 0.086, 0.082, MAT_BRONZE),
        (side * 0.454, 0.895, 0.074, 0.076, 0.072, MAT_GOLD),
        # Gold bottom rim -> wrist & hand
        (side * 0.455, 0.880, 0.076, 0.056, 0.054, MAT_SKIN),
        (side * 0.458, 0.825, 0.086, 0.066, 0.054, MAT_SKIN),
        (side * 0.460, 0.770, 0.094, 0.064, 0.048, MAT_SKIN),
        (side * 0.458, 0.728, 0.092, 0.044, 0.034, MAT_SKIN),
    ]
    segs = 14
    rings = []
    for cx, cy, cz, rx, rz, _m in arm_rings:
        rv = []
        for i in range(segs):
            a = 2.0 * math.pi * i / segs
            rv.append(bm.verts.new(to_blender(cx + rx * math.cos(a), cy, cz + rz * math.sin(a))))
        rings.append(rv)

    for r in range(len(rings) - 1):
        m_idx = arm_rings[r][5]
        for i in range(segs):
            j = (i + 1) % segs
            f = bm.faces.new((rings[r][i], rings[r][j], rings[r + 1][j], rings[r + 1][i]))
            f.smooth = True
            f.material_index = m_idx

    f_top = bm.faces.new(list(reversed(rings[0])))
    f_top.material_index = MAT_CREAM
    f_top.smooth = True
    f_bot = bm.faces.new(rings[-1])
    f_bot.material_index = MAT_SKIN
    f_bot.smooth = True

    # Sculpted thumb
    thumb = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
    for v in thumb["verts"]:
        v.co = to_blender(
            side * 0.412 + v.co.x * 0.026,
            0.800 + v.co.y * 0.044,
            0.120 + v.co.z * 0.026,
        )
        for f in v.link_faces:
            f.material_index = MAT_SKIN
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


def build_pauldron(name: str, side: int, mat_bronze, mat_gold):
    """Clean sculpted curved bronze shoulder pauldron with gold rim."""
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat_bronze)
    obj.data.materials.append(mat_gold)

    bm = bmesh.new()
    segs_u = 10
    segs_v = 5
    grid = []
    for iv in range(segs_v + 1):
        v = iv / segs_v
        row = []
        for iu in range(segs_u + 1):
            u = iu / segs_u
            a = -math.pi * 0.54 + u * math.pi * 1.08
            # Proud, broad warrior shoulder arch completely clearing the cream upper sleeve
            x = side * (0.320 + 0.225 * v)
            y = 1.455 - 0.205 * (v ** 1.12) - 0.048 * (math.sin(a) ** 2)
            z = 0.018 + math.sin(a) * (0.168 + 0.024 * v)
            row.append(bm.verts.new(to_blender(x, y, z)))
        grid.append(row)

    for iv in range(segs_v):
        for iu in range(segs_u):
            v00, v01 = grid[iv][iu], grid[iv][iu + 1]
            v10, v11 = grid[iv + 1][iu], grid[iv + 1][iu + 1]
            verts = (v00, v01, v11, v10) if side > 0 else (v01, v00, v10, v11)
            f = bm.faces.new(verts)
            f.smooth = True
            f.material_index = 1 if iv == segs_v - 1 else 0

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    sol = obj.modifiers.new(name="Solidify", type="SOLIDIFY")
    sol.thickness = 0.018
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=sol.name)
    return obj


def build_single_shell_leg_and_boot(name: str, side: int, materials):
    """
    ONE continuous single-shell leg -> bronze shin greave -> grounded warrior boot:
      - Bare skin knee/upper thigh (y = 0.66..0.46, safely inside Roman skirt above 0.48)
      - Gold knee trim + bronze shin greave (y = 0.46..0.15) — NO buried skin calf!
      - Grounded leather boot/sandal (y = 0.00..0.15) — ZERO ankle bleed-through or detachment!
    """
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for m in materials:
        obj.data.materials.append(m)

    MAT_SKIN = 0
    MAT_BRONZE = 1
    MAT_GOLD = 2
    MAT_SANDAL = 3

    bm = bmesh.new()
    cx = side * 0.175
    # (y, z0, rx, rz, mat_idx)
    leg_rings = [
        (0.000, 0.045, 0.084, 0.148, MAT_SANDAL),  # flat sole at y = 0.0
        (0.035, 0.048, 0.088, 0.154, MAT_SANDAL),
        (0.080, 0.040, 0.082, 0.135, MAT_SANDAL),
        (0.135, 0.012, 0.076, 0.090, MAT_SANDAL),
        # Bronze shin greave starts directly from the boot collar (zero skin underneath!)
        (0.155, 0.004, 0.080, 0.084, MAT_GOLD),
        (0.180, 0.004, 0.082, 0.086, MAT_BRONZE),
        (0.280, 0.006, 0.088, 0.092, MAT_BRONZE),
        (0.390, 0.008, 0.094, 0.098, MAT_BRONZE),
        (0.455, 0.010, 0.098, 0.102, MAT_GOLD),  # gold knee-guard rim
        # Bare skin knee/upper thigh inside the Roman skirt
        (0.470, 0.004, 0.088, 0.090, MAT_SKIN),
        (0.560, 0.002, 0.094, 0.094, MAT_SKIN),
        (0.680, 0.000, 0.100, 0.100, MAT_SKIN),
    ]
    segs = 14
    rings = []
    for y, z0, rx, rz, _m in leg_rings:
        rv = []
        for i in range(segs):
            a = 2.0 * math.pi * i / segs
            s = math.sin(a)
            w_scale = 0.86 if (y < 0.12 and s < 0) else 1.0
            rv.append(bm.verts.new(to_blender(cx + rx * w_scale * math.cos(a), y, z0 + rz * s)))
        rings.append(rv)

    for r in range(len(rings) - 1):
        m_idx = leg_rings[r][4]
        for i in range(segs):
            j = (i + 1) % segs
            f = bm.faces.new((rings[r][i], rings[r][j], rings[r + 1][j], rings[r + 1][i]))
            f.smooth = True
            f.material_index = m_idx

    f_bot = bm.faces.new(list(reversed(rings[0])))
    f_bot.material_index = MAT_SANDAL
    f_bot.smooth = True
    f_top = bm.faces.new(rings[-1])
    f_top.material_index = MAT_SKIN
    f_top.smooth = True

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


def build_crimson_cape(mat_crimson, mat_gold):
    """
    Flowing crimson commander's half-cloak with generous rear clearance behind
    the bronze backplate and pleated Roman skirt — weighted identically to the
    rear skirt so the white skirt NEVER bleeds through the red cape!
    """
    mesh = bpy.data.meshes.new("moroni-half-cloak")
    obj = bpy.data.objects.new("moroni-half-cloak", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat_crimson)
    obj.data.materials.append(mat_gold)

    bm = bmesh.new()
    segs_u = 14
    segs_v = 10
    grid = []
    for iv in range(segs_v + 1):
        v = iv / segs_v  # 0 = top shoulders, 1 = bottom hem
        row = []
        for iu in range(segs_u + 1):
            u = iu / segs_u
            # Spans smoothly across the back from left shoulder to right shoulder
            angle = math.pi - 0.82 + u * 1.64  # around pi (-Z back)
            y = 1.44 - 0.99 * v
            # Generous rear clearance: -0.32 at shoulders -> -0.45 at hem (skirt is max -0.315!)
            rx = 0.30 + 0.14 * v
            rz = 0.31 + 0.15 * v
            wave = 0.012 * v * math.sin(u * math.pi * 5.0)
            x = rx * math.sin(angle)
            z = rz * math.cos(angle) - 0.045 - 0.03 * v + wave
            row.append(bm.verts.new(to_blender(x, y, z)))
        grid.append(row)

    for iv in range(segs_v):
        for iu in range(segs_u):
            f = bm.faces.new((grid[iv][iu], grid[iv + 1][iu], grid[iv + 1][iu + 1], grid[iv][iu + 1]))
            f.smooth = True
            f.material_index = 0

    # Diagonal crimson front shoulder sash over the bronze breastplate
    sash_u = 10
    sash_v = 4
    sgrid = []
    for iv in range(sash_v + 1):
        v = iv / sash_v
        row = []
        for iu in range(sash_u + 1):
            u = iu / sash_u
            x = -0.26 + 0.54 * u
            y = 1.43 - 0.30 * u - 0.13 * v
            z = 0.285 + 0.032 * math.sin(u * math.pi) - 0.04 * (x * x)
            row.append(bm.verts.new(to_blender(x, y, z)))
        sgrid.append(row)
    for iv in range(sash_v):
        for iu in range(sash_u):
            f = bm.faces.new((sgrid[iv][iu], sgrid[iv][iu + 1], sgrid[iv + 1][iu + 1], sgrid[iv + 1][iu]))
            f.smooth = True
            f.material_index = 0

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    sol = obj.modifiers.new(name="Solidify", type="SOLIDIFY")
    sol.thickness = 0.016
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=sol.name)
    return obj


def build_shield(mat_bronze, mat_gold):
    """Sculpted Nephite bronze kite shield carried snugly on the outside of left-arm."""
    mesh = bpy.data.meshes.new("moroni-shield")
    obj = bpy.data.objects.new("moroni-shield", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat_bronze)
    obj.data.materials.append(mat_gold)

    bm = bmesh.new()
    # Heroic, full-size Chief Captain kite war shield mounted along outer left forearm
    outline = [
        (1.31, 0.27),
        (1.34, 0.05),
        (1.31, -0.17),
        (0.92, -0.16),
        (0.54, 0.05),  # bold pointed kite tip
        (0.92, 0.26),
    ]
    front_verts = []
    for y, z in outline:
        front_verts.append(bm.verts.new(to_blender(-0.565, y, z)))
    center_v = bm.verts.new(to_blender(-0.625, 0.96, 0.05))
    for i in range(len(front_verts)):
        j = (i + 1) % len(front_verts)
        f = bm.faces.new((center_v, front_verts[j], front_verts[i]))
        f.smooth = True
        f.material_index = 0

    # Bold raised gold central shield boss
    boss = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
    for v in boss["verts"]:
        v.co = to_blender(-0.635 + v.co.x * 0.034, 0.96 + v.co.y * 0.092, 0.05 + v.co.z * 0.092)
        for f in v.link_faces:
            f.material_index = 1
            f.smooth = True

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    sol = obj.modifiers.new(name="Solidify", type="SOLIDIFY")
    sol.thickness = 0.030
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=sol.name)
    return obj


def build_sheathed_sword(mat_leather, mat_bronze):
    """Sheathed warrior sword strapped cleanly at the right hip."""
    mesh = bpy.data.meshes.new("moroni-sheathed-sword")
    obj = bpy.data.objects.new("moroni-sheathed-sword", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat_leather)
    obj.data.materials.append(mat_bronze)

    bm = bmesh.new()
    # Scabbard along right hip (x = 0.34, clear of arm at 0.45)
    scab = bmesh.ops.create_cube(bm, size=1.0)
    for v in scab["verts"]:
        v.co = to_blender(0.35 + v.co.x * 0.048, 0.72 + v.co.y * 0.46, -0.04 + v.co.z * 0.065)
        for f in v.link_faces:
            f.material_index = 0
    guard = bmesh.ops.create_cube(bm, size=1.0)
    for v in guard["verts"]:
        v.co = to_blender(0.35 + v.co.x * 0.055, 0.96 + v.co.y * 0.028, -0.04 + v.co.z * 0.145)
        for f in v.link_faces:
            f.material_index = 1
    hilt = bmesh.ops.create_cube(bm, size=1.0)
    for v in hilt["verts"]:
        v.co = to_blender(0.35 + v.co.x * 0.032, 1.03 + v.co.y * 0.115, -0.04 + v.co.z * 0.036)
        for f in v.link_faces:
            f.material_index = 0

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    return obj


def assign_weights(obj, arm_obj, mode: str, side: int = 0):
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
    prefix = "left" if side < 0 else "right"

    for v in obj.data.vertices:
        x, y, _z = from_blender(v.co)
        if mode == "torso_skirt" or mode == "cape":
            # Waist/cuirass/upper-cape anchored 100% to torso; lower skirt & lower cape
            # share the EXACT same leg-follow weight field so the white skirt NEVER clips the red cape!
            leg_y = 1.0 - smootherstep(0.48, 0.88, y)
            w_leg_total = leg_y * 0.58
            right_share = smoothstep(-0.18, 0.18, x)
            w_right = w_leg_total * right_share
            w_left = w_leg_total * (1.0 - right_share)
            w_torso = max(0.0, 1.0 - w_left - w_right)
            vgroups["torso"].add([v.index], w_torso, "REPLACE")
            if w_left > 1e-4:
                vgroups["left-leg"].add([v.index], w_left, "REPLACE")
            if w_right > 1e-4:
                vgroups["right-leg"].add([v.index], w_right, "REPLACE")
        elif mode == "torso":
            vgroups["torso"].add([v.index], 1.0, "REPLACE")
        elif mode == "arm":
            w_arm = smootherstep(0.32, 0.39, abs(x))
            if abs(x) > 0.39 or y < 1.24:
                w_arm = 1.0
            vgroups[f"{prefix}-arm"].add([v.index], w_arm, "REPLACE")
            if 1.0 - w_arm > 1e-4:
                vgroups["torso"].add([v.index], 1.0 - w_arm, "REPLACE")
        elif mode == "arm_rigid":
            vgroups[f"{prefix}-arm"].add([v.index], 1.0, "REPLACE")
        elif mode == "leg_boot":
            # Smooth hip -> knee -> ankle/boot blend (100% foot below y = 0.14!)
            w_leg = smoothstep(0.34, 0.44, y)
            w_foot = 1.0 - smoothstep(0.11, 0.19, y)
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


def srgb_to_linear_rgba(hex_rgb: int) -> tuple[float, float, float, float]:
    """Convert 0xRRGGBB sRGB hex to Blender/glTF linear RGBA."""
    def ch(c: float) -> float:
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    r = ((hex_rgb >> 16) & 0xFF) / 255.0
    g = ((hex_rgb >> 8) & 0xFF) / 255.0
    b = (hex_rgb & 0xFF) / 255.0
    return (ch(r), ch(g), ch(b), 1.0)


def main():
    clear_scene()

    # Richer burnished bronze & deeper crimson red (converted properly to linear RGB for glTF 2.0)
    mat_bronze = make_material("Bronze", srgb_to_linear_rgba(0x8C5122), roughness=0.36, metallic=0.74)
    mat_gold = make_material("Gold", srgb_to_linear_rgba(0xBF8B34), roughness=0.32, metallic=0.78)
    mat_cream = make_material("Cream", (0.91, 0.87, 0.78, 1.0), roughness=0.86)
    mat_underside = make_material("Underside", (0.45, 0.42, 0.36, 1.0), roughness=0.96)
    mat_leather = make_material("Leather", (0.31, 0.20, 0.13, 1.0), roughness=0.80)
    mat_skin = make_material("Skin", (0.74, 0.55, 0.41, 1.0), roughness=0.72)
    mat_crimson = make_material("Crimson", srgb_to_linear_rgba(0x6E1019), roughness=0.88)

    arm_obj = create_armature()

    torso = build_torso_and_roman_skirt([mat_bronze, mat_cream, mat_underside, mat_leather, mat_gold])
    torso.name = "moroni-body-armor-and-skirt"
    assign_weights(torso, arm_obj, "torso_skirt")

    cape = build_crimson_cape(mat_crimson, mat_gold)
    assign_weights(cape, arm_obj, "cape")

    shield = build_shield(mat_bronze, mat_gold)
    assign_weights(shield, arm_obj, "arm_rigid", -1)

    sword = build_sheathed_sword(mat_leather, mat_bronze)
    assign_weights(sword, arm_obj, "torso")

    for side, prefix in [(-1, "left"), (1, "right")]:
        arm = build_single_shell_arm(f"moroni-{prefix}-arm-mesh", side, [mat_bronze, mat_cream, mat_skin, mat_gold])
        assign_weights(arm, arm_obj, "arm", side)

        pauldron = build_pauldron(f"moroni-{prefix}-pauldron", side, mat_bronze, mat_gold)
        assign_weights(pauldron, arm_obj, "arm_rigid", side)

        leg = build_single_shell_leg_and_boot(f"moroni-{prefix}-leg-mesh", side, [mat_skin, mat_bronze, mat_gold, mat_leather])
        assign_weights(leg, arm_obj, "leg_boot", side)

    os.makedirs(os.path.dirname(GLB_PATH), exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=GLB_PATH,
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

    with open(GLB_PATH, "rb") as f:
        glb_bytes = f.read()

    os.makedirs(os.path.dirname(TS_PATH), exist_ok=True)
    b64 = base64.b64encode(glb_bytes).decode("ascii")
    with open(TS_PATH, "w", encoding="utf-8") as f:
        f.write("// Auto-generated by scripts/build-moroni-rig.py — do not edit by hand.\n")
        f.write(f"// Source GLB: public/models/moroni-rig.glb ({len(glb_bytes)} bytes)\n")
        f.write(f'export const MORONI_RIG_GLB_BASE64 = "{b64}";\n')

    total_verts = sum(len(o.data.vertices) for o in bpy.data.objects if o.type == "MESH")
    print(f"Exported public/models/moroni-rig.glb ({len(glb_bytes)} bytes, ~{total_verts} verts)")


if __name__ == "__main__":
    main()
