import * as THREE from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";
import { clamp } from "./util.js";
import { createLisAppearance } from "./lis-appearance.js";

// Continuous textured/rigged humans and authored locomotion (Rocketbox, MIT).
// Shared model resources survive instance removal; mixers/registries do not.
const defs = {
  lis: ["Female_Adult_01", "f"],
  sam: ["Female_Adult_03", "f"],
  matt: ["Male_Adult_01", "m"],
  shaun: ["Male_Adult_07", "m"],
};
const templates = new Map(),
  clips = new Map(),
  instances = new Set();
const base = "/assets/humans/";
let gunTemplate;
export async function loadHumans() {
  await Promise.all(
    Object.entries(defs).map(async ([kind, [id]]) => {
      const manager = new THREE.LoadingManager();
      manager.addHandler(/\.tga$/i, new THREE.TextureLoader(manager));
      manager.setURLModifier((url) => {
        const name = url.split(/[\\/]/).pop();
        return name.endsWith(".tga")
          ? base +
              id +
              "/" +
              name
                .replace("_specular", "_color")
                .replace("_normal_wrinkle", "_normal")
                .replace(".tga", ".png")
          : url;
      });
      const avatar = await new FBXLoader(manager).loadAsync(
        base + id + "/" + id + ".fbx",
      );
      avatar.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = o.receiveShadow = true;
        o.frustumCulled = false;
        const convert = (m) => {
          const hair = /opacity/i.test(m.name);
          if (m.map) m.map.colorSpace = THREE.SRGBColorSpace;
          const mat = new THREE.MeshStandardMaterial({
            name: m.name,
            map: m.map,
            normalMap: m.normalMap || null,
            color: 0xffffff,
            roughness: 0.87,
            side: hair ? THREE.DoubleSide : THREE.FrontSide,
            alphaTest: hair ? 0.45 : 0,
          });
          m.dispose();
          return mat;
        };
        o.material = Array.isArray(o.material)
          ? o.material.map(convert)
          : convert(o.material);
      });
      const box = new THREE.Box3().setFromObject(avatar);
      avatar.scale.multiplyScalar(1.77 / (box.max.y - box.min.y));
      avatar.updateMatrixWorld(true);
      avatar.position.y -= new THREE.Box3().setFromObject(avatar).min.y;
      templates.set(kind, avatar);
    }),
  );
  await Promise.all(
    ["f", "m"].flatMap((sex) =>
      [
        "idle_breathe_01",
        "walk_neutral_01",
        "run_neutral_01",
        "sit_chair_idle_neutral_01",
      ].map(async (name) => {
        const obj = await new FBXLoader().loadAsync(
          base + "animations/" + sex + "_" + name + ".max.fbx",
        );
        const clip = obj.animations[0];
        if (!clip) throw Error("动作缺失：" + name);
        clip.tracks = clip.tracks.filter(
          (t) =>
            !t.name.endsWith(".scale") &&
            !t.name.startsWith("MotionExtractionHelper.") &&
            !/^(Bip01|Bip001)\.position$/.test(t.name),
        );
        clips.set(sex + ":" + name, clip);
      }),
    ),
  );
}
export function setHumanWeapon(template) {
  gunTemplate = template;
  for (const rig of instances) if (rig.armed) rig.equip();
}
export class HumanRig {
  constructor(kind, options = {}) {
    this.kind = kind;
    this.armed = !!options.armed;
    this.zombie = false;
    this.root = new THREE.Group();
    this.avatar = SkeletonUtils.clone(templates.get(kind));
    this.root.add(this.avatar);
    this.root.scale.setScalar(options.scale || 1);
    this.model = this.avatar;
    this.head = this.avatar.getObjectByName("Bip01_Head");
    if(kind==='lis')this.appearance=createLisAppearance(this.avatar,this.root);
    this.mixer = new THREE.AnimationMixer(this.avatar);
    this.speed = 0;
    this.t = 0;
    this.pitch = 0;
    this.recoil = 0;
    this.hurt = 0;
    this.full = 0;
    this.dead = false;
    this.shotCount = 0;
    this.arms = ["R", "L"].map((s) => ({
      upper: this.avatar.getObjectByName("Bip01_" + s + "_UpperArm"),
      lower: this.avatar.getObjectByName("Bip01_" + s + "_Forearm"),
      hand: this.avatar.getObjectByName("Bip01_" + s + "_Hand"),
    }));
    this.baseAvatarY=this.avatar.position.y;
    this.crouchTarget=0;this.crouchWeight=0;
    this.fingers=[];
    this.legs=['R','L'].map(side=>({upper:this.avatar.getObjectByName(`Bip01_${side}_Thigh`),lower:this.avatar.getObjectByName(`Bip01_${side}_Calf`),hand:this.avatar.getObjectByName(`Bip01_${side}_Foot`)}));
    if(this.appearance)this.avatar.traverse(b=>{const match=b.name.match(/Bip01_([RL])_Finger(\d)(\d)?$/);if(match)this.fingers.push({bone:b,side:match[1],digit:Number(match[2]),segment:match[3]?Number(match[3]):0,rest:b.quaternion.clone()});});
    this.root.updateMatrixWorld(true);
    for(const finger of this.fingers){
      const hand=this.avatar.getObjectByName(`Bip01_${finger.side}_Hand`),q=finger.bone.getWorldQuaternion(new THREE.Quaternion());
      const forward=new THREE.Vector3(1,0,0).applyQuaternion(q),palm=new THREE.Vector3(0,1,0).applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion()));
      finger.flexAxis=forward.cross(palm).normalize().applyQuaternion(q.clone().invert());
    }
    this.footBind=this.legs.map(leg=>this.root.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(leg.hand.getWorldQuaternion(new THREE.Quaternion())));
    instances.add(this);
    this.move(0);
    if (this.armed) this.equip();
  }
  equip() {
    if (this.weapon) this.weapon.removeFromParent();
    this.weapon = new THREE.Group();
    this.weapon.position.set(-0.13, 1.28, 0.16);
    this.weapon.rotation.y = Math.PI;
    if (gunTemplate) this.weapon.add(gunTemplate.clone(true));
    this.weapon.userData.muzzle = new THREE.Vector3(0, 0, -0.45);
    this.root.add(this.weapon);
  }
  action(name) {
    if (this.current === name) return;
    const clip = clips.get(defs[this.kind][1] + ":" + name);
    if (!clip) return;
    const next = this.mixer.clipAction(clip);
    next.reset().setLoop(THREE.LoopRepeat, Infinity).play();
    if (this.active) this.active.crossFadeTo(next, 0.18, false);
    this.active = next;
    this.current = name;
  }
  move(speed) {
    this.speed = speed;
    if (!this.dead && !this.poseName)
      this.action(
        speed < 0.15
          ? "idle_breathe_01"
          : speed < 3.8
            ? "walk_neutral_01"
            : "run_neutral_01",
      );
    if (this.active)
      this.active.timeScale =
        speed < 0.15 ? 1 : clamp(speed / (speed < 3.8 ? 1.5 : 4.3), 0.7, 1.6);
  }
  setCrouch(on){this.crouchTarget=on?1:0;}
  setAim(pitch) {
    this.pitch = pitch;
  }
  shoot() {
    if (!this.dead) {
      this.recoil = 1;
      this.shotCount++;
    }
  }
  hit() {
    if (!this.dead) this.hurt = 1;
  }
  pose(name) {
    this.poseName = name;
    if (name !== "drag") this.avatar.rotation.x = 0;
    if (name === "drag") this.action("idle_breathe_01");
    if (name === "sit") this.action("sit_chair_idle_neutral_01");
  }
  once(name, hold = false, speed = 1) {
    if (this.dead && !hold) return;
    this.onceName = name;
    this.onceUntil = this.t + (name === "reload" ? 2.08 : 1) / speed;
    return { dur: this.onceUntil - this.t };
  }
  busy() {
    return !!this.poseName || this.t < this.onceUntil || this.dead;
  }
  death() {
    this.dead = true;
    this.deadStart = this.t;
  }
  reset() {
    this.dead = false;
    this.poseName = null;
    this.onceName = null;
    this.recoil = this.hurt = 0;
    this.avatar.rotation.z = 0;
    this.avatar.rotation.x = 0;
    this.avatar.position.y = this.baseAvatarY;
    this.crouchTarget=this.crouchWeight=0;
    this.move(0);
  }
  setFirstPerson(on) {
    this.firstPerson = on;
  }
  muzzle() {
    this.root.updateMatrixWorld(true);
    return this.weapon.localToWorld(this.weapon.userData.muzzle.clone());
  }
  headPos(out = new THREE.Vector3()) {
    return this.head.getWorldPosition(out);
  }
  dispose() {
    this.appearance?.dispose();
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.avatar);
    instances.delete(this);
    this.onDispose?.();
  }
  aimBone(bone, child, target) {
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
  solveArm(arm, target, side) {
    if (!arm.upper || !arm.lower || !arm.hand) return;
    const a = arm.upper.getWorldPosition(new THREE.Vector3()),
      b = arm.lower.getWorldPosition(new THREE.Vector3()),
      c = arm.hand.getWorldPosition(new THREE.Vector3());
    const l1 = a.distanceTo(b),
      l2 = b.distanceTo(c),
      dir = target.clone().sub(a),
      distance = clamp(dir.length(), 0.05, l1 + l2 - 0.001);
    dir.normalize();
    const along = (l1 * l1 - l2 * l2 + distance * distance) / (2 * distance),
      pole = new THREE.Vector3(side * 0.65, -0.8, -0.15).applyQuaternion(
        this.root.getWorldQuaternion(new THREE.Quaternion()),
      );
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const elbow = a
      .clone()
      .addScaledVector(dir, along)
      .addScaledVector(pole, Math.sqrt(Math.max(0, l1 * l1 - along * along)));
    this.aimBone(arm.upper, arm.lower, elbow);
    this.aimBone(arm.lower, arm.hand, target);
  }
  orientJoint(arm,quaternion){
    const parent=arm.hand.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
    arm.hand.quaternion.copy(parent.multiply(quaternion));arm.hand.updateWorldMatrix(false,true);
  }
  solveCrouchedLeg(leg,target){
    const a=leg.upper.getWorldPosition(new THREE.Vector3()),b=leg.lower.getWorldPosition(new THREE.Vector3()),c=leg.hand.getWorldPosition(new THREE.Vector3());
    const l1=a.distanceTo(b),l2=b.distanceTo(c),dir=target.clone().sub(a),d=clamp(dir.length(),.05,l1+l2-.001);dir.normalize();
    const along=(l1*l1-l2*l2+d*d)/(2*d),pole=new THREE.Vector3(0,.05,1).applyQuaternion(this.root.getWorldQuaternion(new THREE.Quaternion()));pole.addScaledVector(dir,-pole.dot(dir)).normalize();
    const knee=a.clone().addScaledVector(dir,along).addScaledVector(pole,Math.sqrt(Math.max(0,l1*l1-along*along)));
    this.aimBone(leg.upper,leg.lower,knee);this.aimBone(leg.lower,leg.hand,target);
  }
  update(dt) {
    this.t += dt;
    this.recoil = Math.max(0, this.recoil - dt * 13);
    this.hurt = Math.max(0, this.hurt - dt * 5);
    // Advance authored animation BEFORE IK, otherwise the mixer overwrites grip.
    // Reset untracked finger channels before layering grip, avoiding accumulated
    // rotations on the phalanges when an authored clip does not key a finger.
    for(const finger of this.fingers)finger.bone.quaternion.copy(finger.rest);
    this.crouchWeight=THREE.MathUtils.lerp(this.crouchWeight,this.poseName||this.dead?0:this.crouchTarget,Math.min(1,dt*12));
    if(this.appearance&&!this.dead&&!this.poseName)this.avatar.position.y=this.baseAvatarY-.42*this.crouchWeight;
    this.mixer.update(dt);
    this.appearance?.update(this.t,this.speed,this.poseName);
    this.root.updateMatrixWorld(true);
    if (this.dead) {
      const k = clamp((this.t - this.deadStart) / 0.9, 0, 1);
      this.avatar.rotation.z = k * 1.47;
      this.avatar.position.y = k * 0.1;
      return;
    }
    if (this.poseName === "drag") {
      this.avatar.rotation.x = 1.45;
      return;
    }
    if(this.appearance&&this.crouchWeight>.001&&!this.poseName){
      for(let i=0;i<this.legs.length;i++){
        const leg=this.legs[i],phase=this.t*7+i*Math.PI,step=Math.min(1,this.speed/2.4)*this.crouchWeight;
        const target=this.root.localToWorld(new THREE.Vector3(i===0?-.12:.12,.106+Math.max(0,Math.sin(phase))*.035*step,-.063+Math.cos(phase)*.085*step));
        this.solveCrouchedLeg(leg,target);
        this.orientJoint(leg,this.root.getWorldQuaternion(new THREE.Quaternion()).multiply(this.footBind[i]));
      }
    }
    if(this.appearance&&this.poseName==='sit'){
      for(let i=0;i<2;i++)this.solveArm(this.arms[i],this.root.localToWorld(new THREE.Vector3(i===0?-.14:.14,1.15,.32)),i===0?-1:1);
    }
    if (this.armed && this.weapon) {
      const reload =
        this.onceName === "reload" && this.t < this.onceUntil
          ? Math.sin(clamp(1 - (this.onceUntil - this.t) / 1.5, 0, 1) * Math.PI)
          : 0;
      this.weapon.position.set(
        -0.13,
        1.28 - reload * 0.08,
        0.16 - this.recoil * 0.025,
      );
      this.weapon.rotation.set(
        -this.pitch + reload * 0.3,
        Math.PI,
        -reload * 0.18,
      );
      this.weapon.updateMatrixWorld(true);
      this.solveArm(
        this.arms[0],
        this.weapon.localToWorld(this.appearance?new THREE.Vector3(.03,-.12,.18):new THREE.Vector3(0,-.1,.073)),
        -1,
      );
      this.solveArm(
        this.arms[1],
        this.weapon.localToWorld(this.appearance?new THREE.Vector3(-.07+reload*.04,-.045-reload*.12,-.17+reload*.18):new THREE.Vector3(0,-.03,-.255)),
        1,
      );
      if(this.appearance){
        const weaponQ=this.weapon.getWorldQuaternion(new THREE.Quaternion());
        this.orientJoint(this.arms[0],weaponQ.clone().multiply(new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0,0,-1),new THREE.Vector3(1,0,0),new THREE.Vector3(0,-1,0)))));
        this.orientJoint(this.arms[1],weaponQ.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,0,1),reload*-.5)));
        for(const finger of this.fingers){const amount=finger.digit===0?.3:finger.digit===1?.22:finger.segment?1.0:.7;finger.bone.rotateOnAxis(finger.flexAxis,(finger.side==='R'?-1:1)*amount);}
      }
    }
  }
}
