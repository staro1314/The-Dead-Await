# Quick contact-sheet render of kit characters (T-pose) with Blender, headless.
# usage: blender -b --python quickrender.py -- <out.png> <usda> [<usda> ...] [--props]
import bpy, sys, os, math, mathutils

argv = sys.argv[sys.argv.index('--') + 1:]
out = os.path.abspath(argv[0]).replace(os.sep, '/')
files = [os.path.abspath(f).replace(os.sep, '/') for f in argv[1:] if not f.startswith('--')]
with_props = '--props' in argv

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
col = bpy.data.collections.new('chars')
scene.collection.children.link(col)

n = len(files)
xs = []
for i, f in enumerate(files):
    before_o = set(bpy.data.objects)
    before_m = set(bpy.data.materials); before_i = set(bpy.data.images)
    bpy.ops.wm.usd_import(filepath=f)
    new = [o for o in bpy.data.objects if o not in before_o]
    # images from this import
    for im in bpy.data.images:
        if im not in before_i and not im.has_data:
            im.filepath = os.path.join(os.path.dirname(f), 'textures', os.path.basename(im.filepath)).replace(os.sep, '/')
    x = i * 1.2
    xs.append(x)
    for o in new:
        if o.type == 'MESH' and not any(m.type == 'ARMATURE' for m in o.modifiers):
            o.hide_render = not with_props
            if with_props:
                o.location.y += -1.6
        if o.parent is None or o.parent not in new:
            o.location.x += x
    for m in bpy.data.materials:
        if m not in before_m and m.node_tree:
            for node in m.node_tree.nodes:
                if node.type == 'TEX_IMAGE' and node.image:
                    node.image.colorspace_settings.name = 'sRGB'
                    node.interpolation = 'Closest'
            m.node_tree.nodes.get('Principled BSDF').inputs['Roughness'].default_value = 0.75

cx = (n - 1) * 0.6
# camera 3/4 front. characters face -Y
cam_data = bpy.data.cameras.new('cam'); cam = bpy.data.objects.new('cam', cam_data)
scene.collection.objects.link(cam)
cam.location = (cx + 1.2, -4.8 * max(1.0, n / 3.2), 1.7)
d = mathutils.Vector((cx, 0, 0.75)) - cam.location
cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
cam_data.lens = 60
scene.camera = cam

def light(name, loc, energy, size):
    l = bpy.data.lights.new(name, 'AREA'); l.energy = energy; l.size = size
    o = bpy.data.objects.new(name, l); scene.collection.objects.link(o)
    o.location = loc
    o.rotation_euler = (mathutils.Vector((cx, 0, 0.8)) - o.location).to_track_quat('-Z', 'Y').to_euler()
light('key', (cx - 2.5, -3.0, 3.2), 420, 3)
light('fill', (cx + 3.0, -2.0, 1.6), 160, 4)
light('rim', (cx + 1.0, 3.0, 2.6), 260, 2)

world = bpy.data.worlds.new('w'); scene.world = world; world.use_nodes = True
bg = world.node_tree.nodes['Background']; bg.inputs[0].default_value = (0.42, 0.47, 0.56, 1); bg.inputs[1].default_value = 0.9
# ground
bpy.ops.mesh.primitive_plane_add(size=40, location=(cx, 0, 0))
gnd = bpy.context.object
gm = bpy.data.materials.new('gnd'); gm.use_nodes = True
gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.26, 0.27, 0.29, 1)
gnd.data.materials.append(gm)

scene.render.resolution_x = 300 * n; scene.render.resolution_y = 640
scene.render.film_transparent = False
try:
    scene.render.engine = 'BLENDER_EEVEE'
except Exception:
    scene.render.engine = 'BLENDER_WORKBENCH'
scene.view_settings.view_transform = 'Standard'
scene.render.image_settings.file_format = 'PNG'
scene.render.filepath = out
bpy.ops.render.render(write_still=True)
print('RENDERED', out, scene.render.engine)
