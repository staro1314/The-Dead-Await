import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";
import { registerCreatureRig } from "./characters.js";
import { monsterProfile } from "./monster-profiles.js";

const templates = new Map();
const TYPES = {
  walker: "zombie-walker",
  runner: "blind-stalker",
  brute: "zombie-brute",
  bomber: "zombie-bloated",
  snatcher: "zombie-crawler",
  skitter: "hellhound",
  bloom: "deep-lurker",
};
const SHAPES = {
  "zombie-walker": { height: 1.8, hit: [0.95, 0.43, 1.55, 0.24] },
  "blind-stalker": { height: 2.05, hit: [1.05, 0.45, 1.78, 0.25] },
  "zombie-brute": { height: 2.45, hit: [1.28, 0.66, 2.05, 0.32] },
  "zombie-bloated": { height: 1.85, hit: [0.95, 0.6, 1.55, 0.28] },
  "zombie-crawler": { height: 1.05, hit: [0.42, 0.46, 0.8, 0.25] },
  hellhound: { height: 1.15, hit: [0.56, 0.48, 0.88, 0.26] },
  werewolf: { height: 2.35, hit: [1.17, 0.55, 2.03, 0.28] },
  "deep-lurker": { height: 2.15, hit: [1.05, 0.6, 1.8, 0.3] },
};

// Supplement missing actions on the supplied skeleton while retaining its
// authored body/tail motion. Added clips are credited as runtime modifications.
function poseClip(asset, name, source, duration, poses) {
  const clip = source.clone();
  clip.name = name;
  for (const track of clip.tracks)
    track.times = track.times.map((t) => (t * duration) / source.duration);
  clip.duration = duration;
  for (const [bone, axis, angles] of poses) {
    if (!asset.scene.getObjectByName(bone)) continue;
    const path = bone + ".quaternion";
    const existing = clip.tracks.find((t) => t.name === path);
    const base = existing
      ? new THREE.Quaternion().fromArray(existing.values)
      : asset.scene.getObjectByName(bone).quaternion.clone();
    clip.tracks = clip.tracks.filter((t) => t.name !== path);
    const values = angles.flatMap((angle) =>
      base
        .clone()
        .multiply(
          new THREE.Quaternion().setFromAxisAngle(
            new THREE.Vector3(...axis),
            angle,
          ),
        )
        .toArray(),
    );
    clip.tracks.push(
      new THREE.QuaternionKeyframeTrack(
        path,
        angles.map((_, i) => (i * duration) / (angles.length - 1)),
        values,
      ),
    );
  }
  return clip;
}
function completeHoundClips(asset) {
  const build = (...args) => poseClip(asset, ...args);
  asset.animations.push(
    build(
      "Bite",
      asset.animations.find((c) => c.name === "Bark"),
      0.72,
      [
        ["Neck1", [1, 0, 0], [0, -0.18, 0.28, 0.12, 0]],
        ["Head", [1, 0, 0], [0, -0.12, 0.2, 0.1, 0]],
        ["Jaw", [1, 0, 0], [0, 0.55, 0.06, 0.12, 0]],
        ["Chest", [1, 0, 0], [0, -0.07, 0.1, 0.02, 0]],
      ],
    ),
  );
  asset.animations.push(
    build(
      "Death",
      asset.animations.find((c) => c.name === "Idle"),
      0.9,
      [
        ["Neck1", [1, 0, 0], [0, 0.15, 0.35]],
        ["Head", [0, 0, 1], [0, -0.15, -0.3]],
        ["Jaw", [1, 0, 0], [0, 0.12, 0.2]],
        ...["L", "R"].flatMap((side) => [
          ["Front_Upper_" + side, [1, 0, 0], [0, 0.4, 0.8]],
          ["Front_Lower_" + side, [1, 0, 0], [0, -0.5, -1.1]],
          ["Hind_Lower_" + side, [1, 0, 0], [0, 0.4, 0.9]],
        ]),
      ],
    ),
  );
}

// Failures block Start rather than substituting the rejected primitive model.
export async function loadMonsters(onProgress, selected = Object.keys(SHAPES)) {
  const loader = new GLTFLoader(),
    names = selected;
  let done = 0;
  await Promise.all(
    names.map(async (name) => {
      const asset = await loader.loadAsync(`/assets/monsters/${name}.glb`);
      if (
        !asset.scene.getObjectsByProperty("isSkinnedMesh", true).length ||
        !asset.animations.length
      )
        throw Error(`怪物缺少蒙皮或动作：${name}`);
      if (name === "hellhound") completeHoundClips(asset);
      const idle = asset.animations.find((c) => c.name === "Idle");
      if (!asset.animations.some((c) => c.name === "Hit"))
        asset.animations.push(
          poseClip(asset, "Hit", idle, 0.28, [
            ["Chest", [0, 0, 1], [0, -0.13, 0.04, 0]],
            ["Head", [1, 0, 0], [0, -0.16, 0.05, 0]],
            ["Neck1", [1, 0, 0], [0, -0.1, 0.03, 0]],
          ]),
        );
      if (name === "zombie-crawler") {
        asset.animations.push(
          poseClip(asset, "Roar", idle, 1.1, [
            ["mixamorigSpine2", [1, 0, 0], [0, -0.12, -0.1, 0]],
            ["mixamorigHead", [1, 0, 0], [0, -0.2, -0.17, 0]],
            ["mixamorigJaw", [1, 0, 0], [0, 0.5, 0.4, 0]],
          ]),
        );
        asset.animations.push(
          poseClip(
            asset,
            "Grab",
            asset.animations.find((c) => c.name === "Attack"),
            0.85,
            [
              ["mixamorigRightArm", [1, 0, 0], [0, -0.35, -0.25, 0]],
              ["mixamorigRightForeArm", [1, 0, 0], [0, -0.35, -0.5, 0]],
            ],
          ),
        );
      }
      if (["hellhound", "werewolf"].includes(name)) {
        const poses =
          name === "hellhound"
            ? [
                ["Chest", [1, 0, 0], [0, -0.15, -0.1, 0]],
                ...["L", "R"].flatMap((side) => [
                  ["Front_Upper_" + side, [1, 0, 0], [0, 0.55, 0.25, 0]],
                  ["Front_Lower_" + side, [1, 0, 0], [0, -0.6, -0.3, 0]],
                  ["Hind_Upper_" + side, [1, 0, 0], [0, -0.45, -0.2, 0]],
                ]),
              ]
            : [
                ["Chest", [1, 0, 0], [0, -0.15, -0.1, 0]],
                ...["L", "R"].flatMap((side) => [
                  ["Arm_" + side, [1, 0, 0], [0, -0.5, -0.25, 0]],
                  ["Thigh_" + side, [1, 0, 0], [0, -0.6, -0.3, 0]],
                  ["Shin_" + side, [1, 0, 0], [0, 0.8, 0.4, 0]],
                ]),
              ];
        asset.animations.push(
          poseClip(
            asset,
            "Leap",
            asset.animations.find((c) => c.name === "Run"),
            0.46,
            poses,
          ),
        );
      }
      if (name === "werewolf")
        asset.animations.push(
          poseClip(asset, "Death", idle, 0.95, [
            ["Neck", [1, 0, 0], [0, 0.18, 0.3]],
            ["Jaw", [1, 0, 0], [0, 0.1, 0.16]],
            ["Arm_L", [0, 0, 1], [0, -0.45, -0.8]],
            ["Arm_R", [0, 0, 1], [0, 0.45, 0.8]],
            ...["L", "R"].flatMap((side) => [
              ["Forearm_" + side, [1, 0, 0], [0, -0.55, -0.9]],
              ["Thigh_" + side, [1, 0, 0], [0, -0.2, -0.4]],
              ["Shin_" + side, [1, 0, 0], [0, 0.6, 1]],
            ]),
          ]),
        );
      templates.set(name, asset);
      onProgress?.(++done / names.length);
    }),
  );
}

export class CreatureRig {
  constructor(type) {
    this.type = type;
    this.root = new THREE.Group();
    this.t = 0;
    this.speed = 0;
    this.until = 0;
    this.dead = false;
    this.tier = 0;
    this.materials = [];
    this._mount(TYPES[type]);
    this.setEvolution(0);
    registerCreatureRig(this);
  }
  _mount(name) {
    const asset = templates.get(name);
    if (!asset) throw Error(`怪物素材尚未加载：${name}`);
    if (this.model) {
      this._mixer.stopAllAction();
      this._mixer.uncacheRoot(this.model);
      this.model.traverse((o) => {
        if (o.isSkinnedMesh) o.skeleton.dispose();
      });
      this.root.remove(this.model);
      this.materials.forEach((m) => m.dispose());
    }
    this.materials = [];
    this.footPose = null;
    this.contactPose = null;
    this.recoilBase = null;
    this.assetName = name;
    this.model = SkeletonUtils.clone(asset.scene);
    // Normalize before parenting: the actor may already stand on elevated land.
    const fit = new THREE.Box3().setFromObject(this.model),
      height = fit.max.y - fit.min.y;
    this.model.scale.multiplyScalar(SHAPES[name].height / height);
    const fitted = new THREE.Box3().setFromObject(this.model);
    this.model.position.y -= fitted.min.y;
    this.baseScale = this.model.scale.clone();
    this.baseY = this.model.position.y;
    this.root.add(this.model);
    this.profile = monsterProfile(name);
    this.attackSerial = (this.attackSerial || 0) + 1;
    this.model.traverse((mesh) => {
      if (!mesh.isMesh) return;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      const clone = (m) => {
        const own = m.clone();
        own.userData.monsterBaseColor = own.color.clone();
        own.roughness = Math.max(0.62, own.roughness);
        own.metalness = Math.min(0.05, own.metalness);
        if ("clearcoat" in own) own.clearcoat = Math.min(0.15, own.clearcoat);
        own.emissiveIntensity = Math.min(0.12, own.emissiveIntensity);
        this.materials.push(own);
        return own;
      };
      mesh.material = Array.isArray(mesh.material)
        ? mesh.material.map(clone)
        : clone(mesh.material);
    });
    this.clips = asset.animations;
    this.motionNames = this.clips.map((c) => c.name);
    this.poseState = this.model
      .getObjectsByProperty("isBone", true)
      .map((bone) => ({
        bone,
        authoredQ: bone.quaternion.clone(),
        authoredP: bone.position.clone(),
        goalQ: bone.quaternion.clone(),
        filteredQ: bone.quaternion.clone(),
        filteredP: bone.position.clone(),
      }));
    this.poseInitialized = false;
    this._mixer = new THREE.AnimationMixer(this.model);
    this.active = null;
    this.current = null;
    this._play("Idle");
    const bone = (...names) =>
      names.map((n) => this.model.getObjectByName(n)).find(Boolean);
    this.chest = bone("Chest", "mixamorigSpine2");
    this.head = bone("Head", "mixamorigHead");
    this.contactArms = ["L", "R"]
      .map((side) => {
        const full = side === "L" ? "Left" : "Right";
        return {
          upper: bone("Arm_" + side, "mixamorig" + full + "Arm"),
          elbow: bone("Forearm_" + side, "mixamorig" + full + "ForeArm"),
          hand: bone("Hand_" + side, "mixamorig" + full + "Hand"),
        };
      })
      .filter((arm) => arm.upper && arm.elbow && arm.hand);
    this.groundLegs = ["L", "R"]
      .map((side) => {
        const full = side === "L" ? "Left" : "Right";
        return {
          upper: bone("Thigh_" + side, "mixamorig" + full + "UpLeg"),
          knee: bone("Shin_" + side, "mixamorig" + full + "Leg"),
          foot: bone("Foot_" + side, "mixamorig" + full + "Foot"),
        };
      })
      .filter((leg) => leg.upper && leg.knee && leg.foot);
    if (name === "hellhound") {
      this.groundLegs = ["Front", "Hind"].flatMap((part) =>
        ["L", "R"].map((side) => ({
          upper: bone(part + "_Upper_" + side),
          knee: bone(part + "_Lower_" + side),
          foot: bone(part + "_Paw_" + side),
        })),
      );
    } else if (name === "zombie-crawler") {
      this.groundLegs = this.contactArms.map((arm) => ({
        upper: arm.upper,
        knee: arm.elbow,
        foot: arm.hand,
      }));
    }
    // Measure the authored ankle-to-sole distance once, independent of world elevation.
    if (this.groundLegs.length) {
      this.root.updateMatrixWorld(true);
      if (!asset.soleOffsets) {
        asset.soleOffsets = this.groundLegs.map((leg) => {
          const joints = new Set();
          leg.foot.traverse((bone) => joints.add(bone.name));
          let minimum = Infinity;
          const vertex = new THREE.Vector3();
          this.model.traverse((mesh) => {
            if (!mesh.isSkinnedMesh) return;
            mesh.skeleton.update();
            const ids = mesh.geometry.attributes.skinIndex;
            const weights = mesh.geometry.attributes.skinWeight;
            for (let i = 0; i < ids.count; i++) {
              let influence = 0;
              for (let j = 0; j < 4; j++)
                if (
                  joints.has(mesh.skeleton.bones[ids.getComponent(i, j)]?.name)
                )
                  influence += weights.getComponent(i, j);
              if (influence < 0.5) continue;
              mesh.getVertexPosition(i, vertex);
              mesh.localToWorld(vertex);
              minimum = Math.min(minimum, vertex.y);
            }
          });
          return leg.foot.getWorldPosition(vertex).y - minimum;
        });
      }
      this.groundLegs.forEach(
        (leg, i) => (leg.soleHeight = asset.soleOffsets[i]),
      );
    }
  }
  _find(...names) {
    return names.find((n) => this.motionNames.includes(n));
  }
  _play(name, loop = true, speed = 1) {
    if (!name) return null;
    const action = this._mixer.clipAction(
      this.clips.find((c) => c.name === name),
    );
    if (this.current === name && loop) {
      action.timeScale = speed;
      return action;
    }
    if (this.active) this.active.fadeOut(0.14);
    action
      .reset()
      .setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    action.clampWhenFinished = !loop;
    action.timeScale = speed;
    action.fadeIn(0.14).play();
    this.active = action;
    this.current = name;
    return action;
  }
  move(speed) {
    this.speed = speed;
    if (this.dead || this.t < this.until) return;
    const name =
      speed < 0.1
        ? "Idle"
        : speed > 2.4
          ? this._find("Run", "Trot", "Crawl", "Walk")
          : this._find("Walk", "Crawl", "Trot", "Run");
    this._play(
      name,
      true,
      speed < 0.1
        ? 1
        : THREE.MathUtils.clamp(
            speed / (speed > 2.4 ? this.profile.run : this.profile.walk),
            0.65,
            1.5,
          ),
    );
  }
  aim() {}
  bindTerrain(height) {
    this.terrain = height;
  }
  _aimBone(bone, child, target) {
    const origin = bone.getWorldPosition(new THREE.Vector3()),
      from = child
        .getWorldPosition(new THREE.Vector3())
        .sub(origin)
        .normalize(),
      to = target.clone().sub(origin).normalize();
    const delta = new THREE.Quaternion().setFromUnitVectors(from, to),
      world = bone.getWorldQuaternion(new THREE.Quaternion()),
      parent = bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
    bone.quaternion.copy(parent.multiply(delta.multiply(world)));
    bone.updateWorldMatrix(false, true);
  }
  _groundFeet() {
    if (!this.terrain || !this.groundLegs.length) return;
    const root = this.root.position;
    if (root.y - this.terrain(root.x, root.z) > 0.2) return;
    // The mixer may skip constant quaternion tracks. Restore the authored pose
    // before solving each frame; otherwise a previous IK rotation feeds back.
    this.footPose = this.groundLegs
      .flatMap((leg) => [leg.upper, leg.knee, leg.foot])
      .map((bone) => [bone, bone.quaternion.clone()]);
    this.root.updateMatrixWorld(true);
    for (const leg of this.groundLegs) {
      if (!leg.upper || !leg.knee || !leg.foot) continue;
      const a = leg.upper.getWorldPosition(new THREE.Vector3()),
        b = leg.knee.getWorldPosition(new THREE.Vector3()),
        c = leg.foot.getWorldPosition(new THREE.Vector3()),
        orientation = leg.foot.getWorldQuaternion(new THREE.Quaternion());
      const soleHeight = leg.soleHeight * this.footScale;
      const ground = this.terrain(c.x, c.z) + soleHeight;
      // Crawling hands also perform attacks. Only resolve contact/penetration;
      // pinning an intentionally raised hand would erase the swipe/grab pose.
      if (
        ["zombie-crawler", "hellhound"].includes(this.assetName) &&
        c.y > ground + 0.08
      )
        continue;
      // Preserve the authored airborne foot during the swing phase.
      if (this.speed > 0.1 && c.y > root.y + soleHeight + 0.18) continue;
      const target = c.clone();
      target.y += THREE.MathUtils.clamp(ground - c.y, -0.2, 0.25);
      const l1 = a.distanceTo(b),
        l2 = b.distanceTo(c),
        dir = target.clone().sub(a),
        distance = THREE.MathUtils.clamp(dir.length(), 0.05, l1 + l2 - 0.001);
      dir.normalize();
      const along = (l1 * l1 - l2 * l2 + distance * distance) / (2 * distance),
        pole = b.clone().sub(a);
      pole.addScaledVector(dir, -pole.dot(dir)).normalize();
      if (pole.lengthSq() < 0.001)
        pole.set(0, 0, 1).applyQuaternion(this.root.quaternion);
      const knee = a
        .clone()
        .addScaledVector(dir, along)
        .addScaledVector(pole, Math.sqrt(Math.max(0, l1 * l1 - along * along)));
      this._aimBone(leg.upper, leg.knee, knee);
      this._aimBone(leg.knee, leg.foot, target);
      const normal = new THREE.Vector3(
        -(this.terrain(c.x + 0.1, c.z) - this.terrain(c.x - 0.1, c.z)) / 0.2,
        1,
        -(this.terrain(c.x, c.z + 0.1) - this.terrain(c.x, c.z - 0.1)) / 0.2,
      ).normalize();
      const slope = new THREE.Quaternion().setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          normal,
        ),
        parent = leg.foot.parent
          .getWorldQuaternion(new THREE.Quaternion())
          .invert();
      leg.foot.quaternion.copy(parent.multiply(slope.multiply(orientation)));
      leg.foot.updateWorldMatrix(false, true);
    }
  }
  bindContact(resolve) {
    this.resolveContact = resolve;
  }
  _contactHands() {
    if (!this.resolveContact || this.dead) return;
    this.contactPose = this.contactArms
      .flatMap((arm) => [arm.upper, arm.elbow])
      .map((b) => [b, b.quaternion.clone()]);
    this.root.updateMatrixWorld(true);
    for (const arm of this.contactArms) {
      const hand = arm.hand.getWorldPosition(new THREE.Vector3());
      const projected = this.resolveContact(hand.x, hand.z, 0.18);
      if (Math.hypot(projected.x - hand.x, projected.z - hand.z) < 0.015)
        continue;
      const target = hand.clone().set(projected.x, hand.y, projected.z);
      // Rotational correction keeps bones attached; do not translate the hand.
      this._aimBone(arm.elbow, arm.hand, target);
      const corrected = arm.hand.getWorldPosition(new THREE.Vector3());
      const second = this.resolveContact(corrected.x, corrected.z, 0.18);
      if (Math.hypot(second.x - corrected.x, second.z - corrected.z) > 0.02)
        this._aimBone(
          arm.upper,
          arm.hand,
          new THREE.Vector3(second.x, hand.y, second.z),
        );
    }
  }
  busy() {
    return this.dead || this.t < this.until || this.t < (this.hitUntil || 0);
  }
  once(name, hold = false, speed = 1) {
    if (this.dead) return;
    if (/hit/i.test(name)) this.attackSerial++;
    if (/hit/i.test(name) && !this._find("Hit")) {
      this.hitUntil = this.t + 0.22;
      return { dur: 0.22 };
    }
    const wanted = /leap/i.test(name)
      ? this._find("Leap", "Run")
      : /grab/i.test(name)
        ? this._find("Grab", "Attack")
        : /feed/i.test(name)
          ? this._find("Bite", "Attack")
          : /death/i.test(name)
            ? this._find("Death", "Die")
            : /hit/i.test(name)
              ? this._find("Hit")
              : /scream|roar/i.test(name)
                ? this._find("Scream", "Roar", "Bark")
                : this._find(
                    this.profile.attack,
                    "Attack",
                    "Bite",
                    "Bark",
                    "Roar",
                  );
    const action = this._play(wanted, false, speed);
    this.until = this.t + (action ? action.getClip().duration / speed : 0.5);
    if (/hit/i.test(name)) this.hitUntil = this.until;
    return { dur: this.until - this.t };
  }
  attack() {
    this.attackSerial++;
    const action = this.once("attack", false, this.profile.rate);
    return {
      ...action,
      hitAt: this.profile.hitAt,
      range: this.profile.range,
      serial: this.attackSerial,
    };
  }
  death() {
    this.dead = true;
    this.attackSerial++;
    this.deathAt = this.t;
    this.deathSupport = null;
    const name = this._find("Death", "Die");
    this.deathClip = !!name;
    if (name) this._play(name, false);
    else this._mixer.timeScale = 0;
  }
  setEvolution(tier) {
    this.tier = tier;
    // Mature infection changes both the anatomy and the authored locomotion.
    const name =
      this.type === "skitter" && tier >= 2
        ? "werewolf"
        : this.type === "walker" && tier >= 2
          ? "blind-stalker"
          : TYPES[this.type];
    if (name !== this.assetName) this._mount(name);
    const size = 1 + tier * 0.065;
    this.footScale = size;
    this.model.scale.copy(this.baseScale).multiplyScalar(size);
    this.model.position.y = this.baseY * size;
    this.collision = SHAPES[name].hit.map((v) => v * size);
    this.bodyRadius = this.profile.radius * size;
    this.barHeight = SHAPES[name].height * size + 0.18;
    for (const mat of this.materials)
      mat.color
        .copy(mat.userData.monsterBaseColor)
        .multiply(new THREE.Color(tier ? 0xb3b6a6 : 0xffffff));
  }
  update(dt) {
    this.t += dt;
    if (this.dead && this.deathSupport != null) return;
    // No public mixer: updateRigs must not advance the native clips twice.
    if (this.contactPose) {
      this.contactPose.forEach(([bone, q]) => bone.quaternion.copy(q));
      this.contactPose = null;
    }
    if (this.footPose) {
      this.footPose.forEach(([bone, q]) => bone.quaternion.copy(q));
      this.footPose = null;
    }
    if (this.recoilBase) {
      this.recoilBase.forEach(([bone, q]) => bone.quaternion.copy(q));
      this.recoilBase = null;
    }
    // Constant animation tracks can be cached by AnimationMixer. Restore their
    // authored values first, then filter new output; never feed IK/filter output
    // back into the source pose on the next frame.
    if (this.poseInitialized)
      for (const p of this.poseState) {
        p.bone.quaternion.copy(p.authoredQ);
        p.bone.position.copy(p.authoredP);
      }
    this._mixer.update(dt);
    const blend = 1 - Math.exp(-22 * dt);
    for (const p of this.poseState) {
      p.authoredQ.copy(p.bone.quaternion);
      p.authoredP.copy(p.bone.position);
      if (!this.poseInitialized) {
        p.filteredQ.copy(p.authoredQ);
        p.filteredP.copy(p.authoredP);
      } else {
        const goal = p.goalQ.copy(p.filteredQ).slerp(p.authoredQ, blend);
        const upperBody = /Arm|Shoulder|Spine|Chest|Neck/.test(p.bone.name);
        const striking = this.current === this.profile.attack;
        p.filteredQ.rotateTowards(goal, (upperBody && striking ? 4 : 6) * dt);
        p.filteredP.lerp(p.authoredP, blend);
      }
      p.bone.quaternion.copy(p.filteredQ);
      p.bone.position.copy(p.filteredP);
    }
    this.poseInitialized = true;
    if (this.dead) {
      const elapsed = this.t - this.deathAt;
      if (this.terrain)
        this.root.position.y = THREE.MathUtils.damp(
          this.root.position.y,
          this.terrain(this.root.position.x, this.root.position.z),
          15,
          dt,
        );
      if (["hellhound", "werewolf"].includes(this.assetName))
        this.model.rotation.z =
          -THREE.MathUtils.smoothstep(elapsed, 0, 0.9) * 1.48;
      else if (!this.deathClip)
        this.model.rotation.z = Math.min(1, elapsed / 0.7) * 1.45;
      if (this.deathSupport != null) {
        this.model.position.y = this.deathSupport;
        return;
      }
      this.model.position.y = this.baseY * this.footScale;
      this.root.updateMatrixWorld(true);
      let bottom = Infinity;
      const vertex = new THREE.Vector3();
      this.model.traverse((mesh) => {
        if (!mesh.isSkinnedMesh) return;
        mesh.skeleton.update();
        const stride = Math.max(
          8,
          Math.ceil(mesh.geometry.attributes.position.count / 900),
        );
        for (
          let i = 0;
          i < mesh.geometry.attributes.position.count;
          i += stride
        ) {
          mesh.getVertexPosition(i, vertex);
          mesh.localToWorld(vertex);
          const ground = this.terrain
            ? this.terrain(vertex.x, vertex.z)
            : this.root.position.y;
          bottom = Math.min(bottom, vertex.y - ground);
        }
      });
      if (Number.isFinite(bottom)) this.model.position.y -= bottom - 0.008;
      const duration = this.active?.getClip().duration || 0.9;
      if (elapsed >= duration + 0.05) this.deathSupport = this.model.position.y;
      return;
    }
    this._groundFeet();
    this._contactHands();
    if (this.hitUntil > this.t && !this.motionNames.includes("Hit")) {
      const pulse = Math.sin(((this.hitUntil - this.t) / 0.22) * Math.PI),
        chest = this.chest,
        head = this.head;
      this.recoilBase = [chest, head]
        .filter(Boolean)
        .map((b) => [b, b.quaternion.clone()]);
      if (chest) {
        chest.rotation.z += pulse * 0.08;
        chest.rotation.x -= pulse * 0.06;
      }
      if (head) head.rotation.z -= pulse * 0.09;
    }
    if (this.t >= this.until) this.move(this.speed);
  }
  dispose() {
    this._mixer.stopAllAction();
    this._mixer.uncacheRoot(this.model);
    this.model.traverse((o) => {
      if (o.isSkinnedMesh) o.skeleton.dispose();
    });
    this.materials.forEach((m) => m.dispose());
    this.onDispose?.();
  }
}
