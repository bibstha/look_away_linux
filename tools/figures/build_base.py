# Builds the clothed, gender-neutral mannequin once and saves it to /out/base.blend for pose.py.
# Runs inside the container that tools/figures/render starts.
import bpy
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o, do_unlink=True)

# Halfway between MakeHuman's male and female, with no hair: no sex characteristics to read.
macro = TargetService.get_default_macro_info_dict()
macro.update({"gender": 0.5, "age": 0.45, "muscle": 0.55, "weight": 0.5, "cupsize": 0.0, "proportions": 0.6})
body = HumanService.create_human(mask_helpers=True, detailed_helpers=False, extra_vertex_groups=True,
                                 feet_on_ground=False, scale=0.1, macro_detail_dict=macro)
rig = HumanService.add_builtin_rig(body, "game_engine", import_weights=True)
body.name, rig.name = "body", "rig"
bpy.context.view_layer.update()
# Lift the rig, not just the mesh, so the bones stay inside the body they move.
low = min((body.matrix_world @ v.co).z for v in body.data.vertices)
rig.location.z -= low
bpy.context.view_layer.update()

def material(name, rgb):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*rgb, 1)
    return m

# A neutral grey rather than a skin tone; "hl" is the pink for the worked muscle.
skin, hl = material("skin", (0.62, 0.60, 0.72)), material("hl", (1.0, 0.35, 0.58))
body.data.materials.append(skin)
body.data.materials.append(hl)
for p in body.data.polygons:
    p.material_index = 0

# A plain T-shirt, jeans and trainers from MakeHuman's CC0 system assets.
before = set(bpy.data.objects)
for path in ["/assets/clothes/male_casualsuit06/male_casualsuit06.mhclo", "/assets/clothes/shoes06/shoes06.mhclo"]:
    HumanService.add_mhclo_asset(path, body, asset_type="Clothes", subdiv_levels=1)
for o in [o for o in bpy.data.objects if o not in before and o.type == "MESH"]:
    o.name = "garment_" + o.name
    o.data.materials.append(hl)

sub = body.modifiers.new("smooth", "SUBSURF")
sub.levels = sub.render_levels = 1
bpy.ops.wm.save_as_mainfile(filepath="/out/base.blend")
print("BUILT", len(body.data.polygons), "faces")
