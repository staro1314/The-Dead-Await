# Character pipeline: Quaternius Zombie Apocalypse Kit (USD, static) + Universal
# Animation Library (FBX) -> retargeted glTF for the game. All sources are CC0.
#
# blender -b --python char_build.py -- --kit <dir> --ual <fbx> --out <dir>
#   [--chars lis,matt,...] [--clips idle,z_walk,...] [--skip-anim]
import bpy, sys, os, re, math, time
from mathutils import Vector, Quaternion, Matrix

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def opt(name, default=None):
    if name in argv and argv.index(name) + 1 < len(argv):
        return argv[argv.index(name) + 1]
    return default


KIT = opt('--kit', '_assets_tmp/kit')
UAL = opt('--ual', '_assets_tmp/ual/UAL1_Standard.fbx')
OUT = opt('--out', '_assets_tmp/out')
ONLY = [s for s in (opt('--chars') or '').split(',') if s]
CLIP_FILTER = [s for s in (opt('--clips') or '').split(',') if s]
SKIP_ANIM = '--skip-anim' in argv
SCALE_LOC = 0.62  # kit characters are shorter than the animation mannequin

CHARS = [
    ('lis', 'SK_CharactersLis.usda', 'human'),
    ('matt', 'SK_CharactersMatt.usda', 'human'),
    ('sam', 'SK_CharactersSam.usda', 'human'),
    ('shaun', 'SK_CharactersShaun.usda', 'human'),
    ('brute', 'SK_ZombieArm.usda', 'zombie'),
    ('walker', 'SK_ZombieBasic.usda', 'zombie'),
    ('bomber', 'SK_ZombieChubby.usda', 'zombie'),
    ('crawler', 'SK_ZombieRibcage.usda', 'crawler'),
]

# animation library bone -> kit bone, copy translation
MAP = [('root', 'Root', True), ('pelvis', 'Body', True), ('spine_01', 'Hips', True),
       ('spine_02', 'Abdomen', True), ('spine_03', 'Torso', True),
       ('neck_01', 'Neck', False), ('Head', 'Head', False)]
for _s, _S in (('l', 'L'), ('r', 'R')):
    MAP += [(f'clavicle_{_s}', f'Shoulder_{_S}', False), (f'upperarm_{_s}', f'UpperArm_{_S}', False),
            (f'lowerarm_{_s}', f'LowerArm_{_S}', False)]
    for _f, _F in (('index', 'Index'), ('middle', 'Middle'), ('pinky', 'Pinky')):
        for _i in (1, 2, 3):
            MAP.append((f'{_f}_0{_i}_{_s}', f'{_F}{_i}_{_S}', False))
    MAP += [(f'thumb_01_{_s}', f'Thumb1_{_S}', False), (f'thumb_02_{_s}', f'Thumb2_{_S}', False),
            (f'thigh_{_s}', f'UpperLeg_{_S}', False), (f'calf_{_s}', f'LowerLeg_{_S}', False),
            (f'foot_{_s}', f'Foot_{_S}', False)]

X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))
TGT = [None]  # armature used by the hooks


def Q(axis, deg):
    return Quaternion(axis, math.radians(deg))


def log(*a):
    print('[build]', *a)


def absp(p):
    return os.path.abspath(p).replace(os.sep, '/')


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.fps, sc.render.fps_base = 24, 1.0


def set_active(arm, mode=None):
    bpy.ops.object.select_all(action='DESELECT')
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    if mode and arm.mode != mode:
        bpy.ops.object.mode_set(mode=mode)


def import_usd(path):
    before = set(bpy.data.objects)
    bpy.ops.wm.usd_import(filepath=path)
    objs = [o for o in bpy.data.objects if o not in before]
    texdir = os.path.join(os.path.dirname(path), 'textures')
    for im in bpy.data.images:
        if im.filepath and not im.packed_file:
            cand = os.path.join(texdir, os.path.basename(im.filepath)).replace(os.sep, '/')
            if os.path.exists(cand):
                im.filepath = cand
        im.colorspace_settings.name = 'sRGB'
    for m in bpy.data.materials:
        if m.node_tree:
            for n in m.node_tree.nodes:
                if n.type == 'TEX_IMAGE':
                    n.interpolation = 'Closest'
                if n.type == 'BSDF_PRINCIPLED':
                    n.inputs['Roughness'].default_value = 0.8
                    n.inputs['Metallic'].default_value = 0.0
    return objs


def import_ual(path):
    before = set(o.name for o in bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=path)
    new = [o for o in bpy.data.objects if o.name not in before]
    src_name = next(o.name for o in new if o.type == 'ARMATURE')
    mesh_name = next((o.name for o in new if o.type == 'MESH'), None)
    for o in new:
        if o.name != src_name and o.name != mesh_name:
            bpy.data.objects.remove(o, do_unlink=True)
    src, mesh = bpy.data.objects[src_name], (bpy.data.objects[mesh_name] if mesh_name else None)
    for pb in src.pose.bones:
        pb.rotation_mode = 'QUATERNION'
    return src, mesh


def usda_prop_names(path):
    txt = open(path, 'r', encoding='utf-8', errors='ignore').read()
    out, cur = {}, None
    for line in txt.splitlines():
        m = re.match(r'^ {8}def Xform "([^"]+)"', line)
        if m:
            cur = m.group(1)
            continue
        m = re.match(r'^ +def Mesh "([^"]+)"', line)
        if m and cur:
            out[m.group(1)] = cur
    return out


def weighted_bones(meshes):
    used = set()
    for me in meshes:
        for v in me.data.vertices:
            for g in v.groups:
                if g.weight > 1e-4:
                    used.add(me.vertex_groups[g.group].name)
    return used


def clean_skeleton(arm, mesh, used):
    # IK controllers and leaf bones: never driven by the animation library. Weights on
    # the old IK foot bones go to the lower leg so the new Foot bone can take over.
    ik = [b.name for b in arm.data.bones if (b.name.endswith('_end') or b.name.startswith('PoleTarget')
          or (b.name in ('Foot_L', 'Foot_R') and b.parent and b.parent.name != 'LowerLeg_' + b.name[-1]))]
    for name in ik:
        vg = mesh.vertex_groups.get(name)
        if not vg:
            continue
        to = mesh.vertex_groups.get(name.replace('Foot', 'LowerLeg')) if name.startswith('Foot_') else None
        moved = [(v.index, g.weight) for v in mesh.data.vertices for g in v.groups if g.group == vg.index and g.weight > 0]
        if to:
            for idx, w in moved:
                to.add([idx], w, 'ADD')
        mesh.vertex_groups.remove(vg)
    drop = [n for n in ik if n in arm.data.bones]
    if not drop:
        return []
    set_active(arm, 'EDIT')
    for eb in arm.data.edit_bones:
        eb.select = eb.name in drop
        eb.select_head = eb.select_tail = eb.select
    bpy.context.view_layer.update()
    bpy.ops.armature.delete()
    bpy.ops.object.mode_set(mode='OBJECT')
    return drop


def add_feet(arm, mesh):
    """Split the lower-leg weights below the ankle into a new Foot bone (heel/toe roll)."""
    made = []
    names = [b.name for b in arm.data.bones]
    legs = [s for s in ('L', 'R') if f'LowerLeg_{s}' in names and f'Foot_{s}' not in names and f'LowerLeg_{s}' in mesh.vertex_groups]
    if not legs:
        return []
    set_active(arm, 'EDIT')
    for side in legs:
        leg = f'LowerLeg_{side}'
        knee = arm.data.edit_bones[leg].head.copy()
        gi = mesh.vertex_groups[leg].index
        pts = [v.co for v in mesh.data.vertices if any(g.group == gi and g.weight > 0.3 for g in v.groups)]
        if not pts:
            continue
        zmin = min(p.z for p in pts)
        ankle_z = zmin + 0.24 * (knee.z - zmin)
        low = [p for p in pts if p.z < ankle_z + 0.05]
        cx = sorted(p.x for p in low)[len(low) // 2]
        cy = sorted(p.y for p in low)[len(low) // 2]
        nb = arm.data.edit_bones.new(f'Foot_{side}')
        nb.head = Vector((cx * 0.6 + knee.x * 0.4, cy, ankle_z))
        nb.tail = nb.head + Vector((0, -0.10, 0))
        nb.parent = arm.data.edit_bones[leg]
        nb.use_connect = False
        made.append(f'Foot_{side}')
    bpy.ops.object.mode_set(mode='OBJECT')
    for foot in made:
        leg = foot.replace('Foot', 'LowerLeg')
        vg_leg = mesh.vertex_groups[leg]
        vg_foot = mesh.vertex_groups.get(foot) or mesh.vertex_groups.new(name=foot)
        gi = vg_leg.index
        ankle_z = arm.data.bones[foot].head_local.z
        for v in mesh.data.vertices:
            w = sum(g.weight for g in v.groups if g.group == gi)
            if w <= 1e-5:
                continue
            t = min(1.0, max(0.0, (ankle_z + 0.05 - v.co.z) / 0.05))
            f = t * t * (3 - 2 * t) * w
            if f > 1e-4:
                vg_foot.add([v.index], f, 'REPLACE')
                vg_leg.add([v.index], w - f, 'REPLACE')
    return made


def join_meshes(meshes, name):
    bpy.ops.object.select_all(action='DESELECT')
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = name
    obj.data.name = name
    bpy.ops.object.material_slot_remove_unused()
    for ca in list(obj.data.color_attributes):
        obj.data.color_attributes.remove(ca)
    return obj


def align_rest(src, tgt):
    """Rotate mapped kit bones so their rest frames match the animation rig, then apply as rest pose."""
    pairs = [(s, t, loc) for s, t, loc in MAP if s in src.pose.bones and t in tgt.pose.bones]
    report = []
    set_active(tgt, 'POSE')
    for pb in tgt.pose.bones:
        pb.rotation_mode = 'QUATERNION'
    bpy.ops.pose.select_all(action='DESELECT')
    for s, t, _ in pairs:
        spb, tpb = src.pose.bones[s], tgt.pose.bones[t]
        r_src = spb.bone.matrix_local.to_quaternion()
        r_tgt = tpb.bone.matrix_local.to_quaternion()
        report.append((t, round(math.degrees((r_src.inverted() @ r_tgt).angle), 1)))
        m = r_src.to_matrix().to_4x4()
        m.translation = tpb.bone.head_local
        tpb.matrix = m
        bpy.context.view_layer.update()
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    return pairs, report


def wq(tname, quats):
    """Local rotation to PRE-multiply: rotates a bone about armature-space axes (rest parent chain)."""
    pb = TGT[0].pose.bones[tname]
    r = pb.bone.matrix_local.to_quaternion()
    a = Quaternion()
    for q in quats:
        a = q @ a
    return r.inverted() @ a @ r


def wl(tname, world_delta):
    """Local translation that moves a bone by a delta given in armature space."""
    r = TGT[0].pose.bones[tname].bone.matrix_local.to_quaternion()
    return r.inverted() @ Vector(world_delta)


def upright_hook(a=2, b=4, c=6):
    """Straighten the forward lean of the library's locomotion a little (chunky bodies exaggerate it)."""
    def hook(ctx):
        q = ctx.q
        if 'spine_01' in q:
            q['spine_01'] = wq('Hips', [Q(X, -a)]) @ q['spine_01']
        if 'spine_02' in q:
            q['spine_02'] = wq('Abdomen', [Q(X, -b)]) @ q['spine_02']
        if 'spine_03' in q:
            q['spine_03'] = wq('Torso', [Q(X, -c)]) @ q['spine_03']
        return q
    return hook


# ---------------------------------------------------------------- clip authoring
def zombie_hook(arm=76, elbow=16, droop=10, hunch=(5, 7), head=(8, 10)):
    def hook(ctx):
        q = ctx.q
        q['upperarm_l'] = wq('UpperArm_L', [Q(Y, droop), Q(Z, -arm)]) @ q['upperarm_l']
        q['upperarm_r'] = wq('UpperArm_R', [Q(Y, -droop), Q(Z, arm)]) @ q['upperarm_r']
        if 'lowerarm_l' in q:
            q['lowerarm_l'] = wq('LowerArm_L', [Q(Y, elbow)]) @ q['lowerarm_l']
            q['lowerarm_r'] = wq('LowerArm_R', [Q(Y, -elbow)]) @ q['lowerarm_r']
        if 'spine_01' in q and hunch[0]:
            q['spine_01'] = wq('Hips', [Q(X, hunch[0])]) @ q['spine_01']
        if 'spine_02' in q and hunch[1]:
            q['spine_02'] = wq('Abdomen', [Q(X, hunch[1])]) @ q['spine_02']
            q['spine_03'] = wq('Torso', [Q(X, hunch[1]), Q(Y, 4)]) @ q['spine_03']
        if 'neck_01' in q and head[0]:
            q['neck_01'] = wq('Neck', [Q(X, -head[0]), Q(Z, 5)]) @ q['neck_01']
            q['Head'] = wq('Head', [Q(X, -head[1]), Q(Y, 6)]) @ q['Head']
        return q
    return hook


def swing(q):
    """Forward/back swing angle (deg) of a mostly-X rotation."""
    n = math.sqrt(q.w * q.w + q.x * q.x)
    return math.degrees(2 * math.atan2(q.x, q.w)) if n > 1e-6 else 0.0


def crawler_hook(pitch=78, reach=38, scream=False):
    def hook(ctx):
        q = ctx.q
        q['root'] = wq('Root', [Q(X, pitch)]) @ q['root']
        if 'pelvis' in q:
            q['pelvis'] = wq('Body', [Q(X, -6)]) @ q['pelvis']
        if 'spine_01' in q:
            q['spine_01'] = wq('Hips', [Q(X, 6)]) @ q['spine_01']
        if 'neck_01' in q:
            q['neck_01'] = wq('Neck', [Q(X, -pitch * 0.45)]) @ q['neck_01']
            q['Head'] = wq('Head', [Q(X, -pitch * 0.35)]) @ q['Head']
        if scream:
            q['upperarm_l'] = wq('UpperArm_L', [Q(Z, -150), Q(Y, -30)]) @ q['upperarm_l']
            q['upperarm_r'] = wq('UpperArm_R', [Q(Z, 150), Q(Y, 30)]) @ q['upperarm_r']
        else:
            th_l, th_r = swing(ctx.all.get('thigh_l', Quaternion())), swing(ctx.all.get('thigh_r', Quaternion()))
            q['upperarm_l'] = wq('UpperArm_L', [Q(Y, 12), Q(Z, -86 - th_l * reach)]) @ q['upperarm_l']
            q['upperarm_r'] = wq('UpperArm_R', [Q(Y, -12), Q(Z, 86 - th_r * reach)]) @ q['upperarm_r']
        if 'lowerarm_l' in q:
            q['lowerarm_l'] = wq('LowerArm_L', [Q(Y, 24)]) @ q['lowerarm_l']
            q['lowerarm_r'] = wq('LowerArm_R', [Q(Y, -24)]) @ q['lowerarm_r']
        return q
    return hook


HUMAN_CLIPS = [
    ('idle', 'Idle_Loop'), ('walk', 'Walk_Loop', upright_hook()), ('jog', 'Jog_Fwd_Loop', upright_hook(2, 3, 4)),
    ('sprint', 'Sprint_Loop'), ('talk', 'Idle_Talking_Loop'), ('torch', 'Idle_Torch_Loop'), ('drive', 'Driving_Loop'),
    ('sit', 'Sitting_Idle_Loop'), ('crouch_idle', 'Crouch_Idle_Loop'), ('crouch_walk', 'Crouch_Fwd_Loop'),
    ('aim_idle', 'Pistol_Idle_Loop'), ('shoot', 'Pistol_Shoot'), ('reload', 'Pistol_Reload'),
    ('aim_down', 'Pistol_Aim_Down'), ('aim_neutral', 'Pistol_Aim_Neutral'), ('aim_up', 'Pistol_Aim_Up'),
    ('hit_chest', 'Hit_Chest'), ('hit_head', 'Hit_Head'), ('death', 'Death01'),
    ('jump_start', 'Jump_Start'), ('jump_loop', 'Jump_Loop'), ('jump_land', 'Jump_Land'),
    ('roll', 'Roll'), ('interact', 'Interact'), ('pickup', 'PickUp_Table'),
]
ZOMBIE_CLIPS = [
    ('z_idle', 'Idle_Loop', zombie_hook()), ('z_walk', 'Walk_Loop', zombie_hook()),
    ('z_run', 'Jog_Fwd_Loop', zombie_hook(arm=62, elbow=10, hunch=(8, 10))),
    ('z_sprint', 'Sprint_Loop', zombie_hook(arm=50, elbow=6, hunch=(10, 12))),
    ('z_attack_a', 'Punch_Jab', zombie_hook()), ('z_attack_b', 'Punch_Cross', zombie_hook()),
    ('z_hit', 'Hit_Chest', zombie_hook()), ('z_death', 'Death01', zombie_hook()),
    ('z_scream', 'Spell_Simple_Enter', zombie_hook(arm=20, elbow=4, droop=-40, hunch=(0, 0), head=(0, -6))),
]
CRAWLER_CLIPS = [
    ('c_idle', 'Idle_Loop', crawler_hook()), ('c_crawl', 'Walk_Loop', crawler_hook()),
    ('c_attack', 'Punch_Jab', crawler_hook(reach=10)), ('c_hit', 'Hit_Chest', crawler_hook()),
    ('c_death', 'Death01', crawler_hook()), ('c_scream', 'Spell_Simple_Enter', crawler_hook(scream=True)),
]


def bake(src, src_mesh, tgt, mesh, clips):
    ground = mesh is not None and src_mesh is not None
    pairs = [(s, t, loc) for s, t, loc in MAP if s in src.pose.bones and t in tgt.pose.bones]
    sc = bpy.context.scene
    for pb in tgt.pose.bones:
        pb.rotation_mode = 'QUATERNION'
    t0 = time.time()
    made = []
    for spec in clips:
        name, src_name = spec[0], spec[1]
        hook = spec[2] if len(spec) > 2 else None
        if CLIP_FILTER and name not in CLIP_FILTER:
            continue
        act_src = next((a for a in bpy.data.actions if a.name.endswith('|' + src_name) or a.name == src_name), None)
        if act_src is None:
            log('MISSING source action', src_name)
            continue
        src.animation_data.action = act_src
        try:
            src.animation_data.action_slot = act_src.slots[0]
        except Exception:
            pass
        f0, f1 = act_src.frame_range
        act = bpy.data.actions.new(name)
        ad = tgt.animation_data or tgt.animation_data_create()
        ad.action = act
        ad.action_slot = act.slots.new(id_type='OBJECT', name=tgt.name)

        class Ctx:
            pass

        for f in range(int(math.ceil(f0 - 1e-3)), int(math.floor(f1 + 1e-3)) + 1):
            sc.frame_set(f)
            ctx = Ctx()
            ctx.all = {s: pb.matrix_basis.to_quaternion() for s, pb in src.pose.bones.items()}
            ctx.q = {s: ctx.all[s] for s, _, _ in pairs}
            ctx.loc = {s: src.pose.bones[s].matrix_basis.to_translation() * SCALE_LOC for s, _, loc in pairs if loc}
            ctx.f, ctx.t = f, (f - f0) / max(1e-6, f1 - f0)
            ctx.q = hook(ctx) if hook else ctx.q
            for s, t, loc in pairs:
                tpb = tgt.pose.bones[t]
                tpb.rotation_quaternion = ctx.q[s]
                if loc:
                    tpb.location = ctx.loc[s]
            # ground fit: the deformed character touches the floor exactly like the source mannequin
            if ground and 'root' in ctx.q:
                bpy.context.view_layer.update()
                dg = bpy.context.evaluated_depsgraph_get()
                z_src, z_tgt = lowest_z(src_mesh, dg), lowest_z(mesh, dg)
                if z_src is not None and z_tgt is not None and abs(z_src - z_tgt) > 1e-4:
                    tgt.pose.bones['Root'].location += wl('Root', (0, 0, z_src - z_tgt))
            for s, t, loc in pairs:
                tpb = tgt.pose.bones[t]
                tpb.keyframe_insert('rotation_quaternion', frame=f, group=t)
                if loc:
                    tpb.keyframe_insert('location', frame=f, group=t)
        act.use_fake_user = True
        made.append(name)
    tgt.animation_data.action = None
    log('baked', len(made), 'clips in %.1fs' % (time.time() - t0), ','.join(made))
    return made


def lowest_z(obj, dg):
    """Lowest point of the evaluated (deformed) mesh, in armature space."""
    if obj is None:
        return None
    ev = obj.evaluated_get(dg)
    me = ev.to_mesh()
    mw = ev.matrix_world
    z = min((mw @ v.co).z for v in me.vertices) if me.vertices else None
    ev.to_mesh_clear()
    return z


def export(path, objs, anim):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_apply=True,
        export_texcoords=True, export_normals=True, export_materials='EXPORT', export_yup=True,
        export_animations=anim, export_animation_mode='ACTIONS',
        export_optimize_animation_size=True, export_anim_slide_to_zero=True)
    log('exported', os.path.basename(path), '%.0f KB' % (os.path.getsize(path) / 1024))


PROPS = ['Rifle', 'Pistol', 'Shotgun', 'SMG', 'Knife', 'Axe', 'Shoulder']


def export_props(objs, names, path):
    keep = [o for o in objs if o.type == 'MESH' and names.get(o.name) in PROPS and not any(m.type == 'ARMATURE' for m in o.modifiers)]
    for o in keep:
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
    bpy.ops.object.select_all(action='DESELECT')
    for o in keep:
        o.select_set(True)
    bpy.context.view_layer.objects.active = keep[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in keep:
        o.name = names[o.name]
        cs = [o.matrix_world @ Vector(c) for c in o.bound_box]
        ctr = Vector((sum(c.x for c in cs) / 8, sum(c.y for c in cs) / 8, sum(c.z for c in cs) / 8))
        o.data.transform(Matrix.Translation(-ctr))
        for m in o.data.materials:
            if m:
                m.use_backface_culling = True
    export(path, keep, False)


def main():
    os.makedirs(OUT, exist_ok=True)
    for idx, (key, fname, kind) in enumerate(CHARS):
        if ONLY and key not in ONLY:
            continue
        t0 = time.time()
        reset()
        objs = import_usd(absp(os.path.join(KIT, fname)))
        arm = next(o for o in objs if o.type == 'ARMATURE')
        meshes = [o for o in objs if o.type == 'MESH' and any(m.type == 'ARMATURE' for m in o.modifiers)]
        dropped = clean_skeleton(arm, meshes[0], weighted_bones(meshes))
        feet = add_feet(arm, meshes[0])
        mesh = join_meshes(meshes, key)
        src, src_mesh = import_ual(absp(UAL))
        pairs, report = align_rest(src, arm)
        log(key, 'bones', len(arm.data.bones), 'mapped', len(pairs), 'feet', feet, 'dropped', len(dropped),
            'verts', len(mesh.data.vertices), '%.1fs' % (time.time() - t0))
        export(os.path.join(OUT, key + '.glb'), [arm, mesh], anim=False)
        if idx == 0 and not SKIP_ANIM:
            TGT[0] = arm
            bake(src, src_mesh, arm, mesh, HUMAN_CLIPS + ZOMBIE_CLIPS + CRAWLER_CLIPS)
            # only our retargeted clips may be exported; the library's own actions target another rig
            for a in list(bpy.data.actions):
                if '|' in a.name:
                    bpy.data.actions.remove(a)
            bpy.data.objects.remove(src, do_unlink=True)
            bpy.data.objects.remove(src_mesh, do_unlink=True)
            export(os.path.join(OUT, 'animations.glb'), [arm], anim=True)
            export_props(objs, usda_prop_names(absp(os.path.join(KIT, fname))), os.path.join(OUT, 'props.glb'))


main()
