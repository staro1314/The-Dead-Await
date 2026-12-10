# Headless inspection of an asset file (usda / fbx / glb) in Blender.
# usage: blender -b --python inspect_asset.py -- <file> [--bones] [--frames]
import bpy, sys, math, mathutils

argv = sys.argv[sys.argv.index('--') + 1:]
path = argv[0]
show_bones = '--bones' in argv
show_frames = '--frames' in argv

bpy.ops.wm.read_factory_settings(use_empty=True)
low = path.lower()
if low.endswith(('.usda', '.usdc', '.usd')):
    bpy.ops.wm.usd_import(filepath=path)
elif low.endswith('.fbx'):
    bpy.ops.import_scene.fbx(filepath=path)
elif low.endswith('.glb') or low.endswith('.gltf'):
    bpy.ops.import_scene.gltf(filepath=path)

print('=== OBJECTS')
for o in bpy.data.objects:
    extra = ''
    if o.type == 'MESH':
        extra = f' verts={len(o.data.vertices)} polys={len(o.data.polygons)} vgroups={len(o.vertex_groups)} mods={[m.type for m in o.modifiers]} mats={[m.name if m else None for m in o.data.materials]}'
    print(f'  {o.type:9s} {o.name:34s} parent={o.parent.name if o.parent else None} loc={tuple(round(v, 3) for v in o.location)} rot={tuple(round(math.degrees(v), 1) for v in o.rotation_euler)} scale={tuple(round(v, 3) for v in o.scale)}{extra}')

print('=== ARMATURES')
for o in [o for o in bpy.data.objects if o.type == 'ARMATURE']:
    print(' armature object', o.name, 'bones', len(o.data.bones))
    for b in o.data.bones:
        p = o.matrix_world @ mathutils.Vector(b.head_local)
        print(f'   {"  " * len(b.parent_recursive)}{b.name:28s} parent={b.parent.name if b.parent else "-":26s} head_world=({p.x:+.3f},{p.y:+.3f},{p.z:+.3f}) len={b.length:.3f}' if show_bones else f'   {b.name}', )
        if not show_bones:
            continue
    # pose bone rest matrices for the first few bones (roll / orientation)
    if show_bones:
        for pb in list(o.pose.bones)[:6]:
            m = pb.bone.matrix_local.to_3x3()
            print('     rest axes', pb.name, [tuple(round(c, 2) for c in m.col[i]) for i in range(3)], 'roll', round(math.degrees(pb.bone.matrix_local.to_euler().y)))

print('=== ACTIONS')
for a in bpy.data.actions:
    fr = None
    try:
        fr = tuple(a.frame_range)
    except Exception:
        pass
    n = len(a.fcurves) if hasattr(a, 'fcurves') else len(getattr(a, 'layers', []))
    print(f'  action {a.name:36s} range={fr} curves={n}')

print('=== NLA')
for o in bpy.data.objects:
    if o.animation_data:
        for t in o.animation_data.nla_tracks:
            for s in t.strips:
                print(f'  nla {o.name} track={t.name} strip={s.name} action={s.action.name if s.action else None} frames={s.frame_start}-{s.frame_end} act={s.action_frame_start}-{s.action_frame_end}')
        if o.animation_data.action:
            a = o.animation_data.action
            print(f'  active action on {o.name}: {a.name} range={tuple(a.frame_range)}')

print('=== MATERIALS')
for m in bpy.data.materials:
    if not m.use_nodes:
        continue
    imgs = [n.image.name for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image]
    col = None
    for n in m.node_tree.nodes:
        if n.type == 'BSDF_PRINCIPLED':
            c = n.inputs['Base Color'].default_value
            col = tuple(round(v, 3) for v in c)
            linked = n.inputs['Base Color'].is_linked
    print(f'  mat {m.name:28s} base_color={col} linked={linked if "linked" in dir() else None} images={imgs}')

print('=== IMAGES')
for im in bpy.data.images:
    print(f'  image {im.name:28s} {tuple(im.size)} {im.filepath}')

print('=== SCENE')
print('  fps', bpy.context.scene.render.fps, bpy.context.scene.render.fps_base, 'frames', bpy.context.scene.frame_start, bpy.context.scene.frame_end, 'unit_scale', bpy.context.scene.unit_settings.scale_length)
