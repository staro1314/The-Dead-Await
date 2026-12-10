# Export the animation library mannequin with a few source clips, for side-by-side reference.
import bpy, sys, os

argv = sys.argv[sys.argv.index('--') + 1:]
ual, out = os.path.abspath(argv[0]).replace(os.sep, '/'), os.path.abspath(argv[1]).replace(os.sep, '/')
keep = set(argv[2].split(',')) if len(argv) > 2 else None
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=ual)
for a in list(bpy.data.actions):
    if keep and a.name.split('|')[-1] not in keep:
        bpy.data.actions.remove(a)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
mesh = next(o for o in bpy.data.objects if o.type == 'MESH')
bpy.ops.object.select_all(action='DESELECT')
arm.select_set(True); mesh.select_set(True)
bpy.context.view_layer.objects.active = arm
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_apply=True,
                          export_animations=True, export_animation_mode='ACTIONS', export_optimize_animation_size=True,
                          export_anim_slide_to_zero=True)
print('[ref] exported', out, os.path.getsize(out))
