import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";
import { V3, clamp } from "./util.js";
import { HumanRig, loadHumans } from "./real-human.js";

// 人类使用 Rocketbox 写实蒙皮模型与原生动作；感染者保留原 glTF 动画。
// 来源与许可证见 NOTICE.md。感染者动画轨道按骨骼名拆成三层：
//   下半身 lo：走/跑循环   上半身 up：瞄准姿态 + 射击/受击叠加   全身 full：换弹、挥击、死亡等一次性动作
const DIR = "assets/characters/";
export const ROSTER = [
  {
    id: "lis",
    name: "丽丝",
    sex: "女",
    title: "前战地医护",
    desc: "冷静、手稳，倒下后恢复更快",
    color: "#b68bd8",
    portrait: "assets/portraits/lis-reference.png",
    appearance: "紫蔷薇长发 · 翠瞳 · 月星金饰",
  },
  {
    id: "sam",
    name: "萨姆",
    sex: "女",
    title: "路匪出身的枪手",
    desc: "步枪后座更柔",
    color: "#7fa08a",
  },
  {
    id: "matt",
    name: "马特",
    sex: "男",
    title: "修车厂老板",
    desc: "皮实，跑得快",
    color: "#9aa3a8",
  },
  {
    id: "shaun",
    name: "肖恩",
    sex: "男",
    title: "巡夜人",
    desc: "夜里视物更清楚",
    color: "#a8786a",
  },
];
const FILES = ["brute", "walker", "bomber", "crawler"];

const TPL = {};
let CLIPS = null,
  PROPS = null;
const LOW = /^(Root|Body|Hips|UpperLeg|LowerLeg|Foot|Toe)/; // 下半身骨骼
const EPS = 0.001;

export function charactersReady() {
  return !!CLIPS && !!PROPS && FILES.every((f) => TPL[f]);
}

export async function loadCharacters(onProgress) {
  const loader = new GLTFLoader();
  const load = (f) =>
    new Promise((res, rej) =>
      loader.load(DIR + f + ".glb", res, undefined, () =>
        rej(new Error("素材加载失败：" + f)),
      ),
    );
  let done = 0;
  const total = FILES.length + 2;
  const tick = () => onProgress?.(++done / total);
  const animP = load("animations").then((g) => {
    CLIPS = g.animations;
    tick();
  });
  const propP = load("props").then((g) => {
    PROPS = g.scene;
    tick();
  });
  await Promise.all([
    animP,
    propP,
    ...FILES.map((f) =>
      load(f).then((g) => {
        TPL[f] = g.scene;
        tick();
      }),
    ),
    loadHumans(),
  ]);
  for (const c of CLIPS) {
    c.tracks = c.tracks.filter((t) => !t.name.endsWith(".scale"));
    c.resetDuration();
  }
}

const SUB = {};
function subClip(clip, which) {
  const key = clip.uuid + "|" + which;
  if (!SUB[key]) {
    const tracks = clip.tracks.filter((t) => {
      const bone = t.name.split(".")[0];
      return which === "lo" ? LOW.test(bone) : !LOW.test(bone);
    });
    SUB[key] = new THREE.AnimationClip(
      clip.name + "|" + which,
      clip.duration,
      tracks,
    );
  }
  return SUB[key];
}

// 武器插槽：右手前臂（在持枪姿势下标定）；枪模型原点在包围盒中心、枪口朝 +Z
const SOCK_Q = new THREE.Quaternion(-0.184, -0.518, -0.785, 0.285);
const GUNS = {
  Rifle: { grip: [0, -0.14, -0.2], scale: 0.62 },
  Pistol: { grip: [-0.026, -0.132, -0.409], scale: 0.5 },
  Shotgun: { grip: [-0.018, -0.114, -0.436], scale: 0.6 },
  SMG: { grip: [0.009, -0.173, -0.096], scale: 0.55 },
};
export function makeProp(name) {
  const g = GUNS[name] || { grip: [0, 0, 0], scale: 0.5 };
  const grip = g.grip,
    prop = PROPS.getObjectByName(name).clone();
  prop.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.material = o.material.clone();
    }
  });
  prop.scale.setScalar(g.scale);
  prop.position.set(-grip[0] * g.scale, -grip[1] * g.scale, -grip[2] * g.scale);
  const box = new THREE.Box3().setFromObject(prop);
  const holder = new THREE.Group();
  holder.add(prop);
  holder.userData.muzzle = V3(0, (box.max.y + box.min.y) / 2, box.max.z + 0.04);
  return holder;
}

const rigs = new Set();
export function registerCreatureRig(rig) {
  rigs.add(rig);
  rig.onDispose = () => rigs.delete(rig);
}
export function updateRigs(dt) {
  for (const r of rigs) {
    if (!r.root.visible || !r.root.parent) continue;
    r.update(dt);
    if (!(r instanceof HumanRig)) r.mixer?.update(dt);
  }
}
export function rigCount() {
  return rigs.size;
}

export class Rig {
  // kind：lis/matt/sam/shaun/brute/walker/bomber/crawler；o.armed：持枪；o.zombie：用僵尸动画；o.scale
  constructor(kind, o = {}) {
    if (!o.zombie) {
      const human = new HumanRig(kind, o);
      rigs.add(human);
      human.onDispose = () => rigs.delete(human);
      return human;
    }
    this.kind = kind;
    this.armed = !!o.armed;
    this.zombie = !!o.zombie;
    this.model = SkeletonUtils.clone(TPL[kind]);
    this.model.scale.setScalar(o.scale || 1);
    this.model.traverse((m) => {
      if (m.isMesh) {
        m.castShadow = m.receiveShadow = true;
        m.frustumCulled = false;
      }
    });
    this.root = new THREE.Group();
    this.root.add(this.model);
    this.mixer = new THREE.AnimationMixer(this.model);
    this.ent = []; // { slot, a, cur, tgt, mul, until, name }
    this.t = 0;
    this.pitch = 0;
    this.aimW = 1;
    this.dead = false;
    this.full = 0;
    this.head = this.model.getObjectByName("Head");
    this.k = {}; // 按本角色实际骨骼过滤后的动画（断腿爬行者没有躯干和手臂）
    rigs.add(this);
    if (this.armed) {
      for (const n of ["aim_down", "aim_neutral", "aim_up"])
        this.add(n, n, "aim");
      const sock = new THREE.Group();
      sock.quaternion.copy(SOCK_Q);
      sock.position.set(0, 0.2, 0);
      this.model.getObjectByName("LowerArm_R").add(sock);
      this.weapon = makeProp(o.weapon || "Rifle");
      sock.add(this.weapon);
    }
    this.speedRef = this.zombie
      ? { walk: 1.4, run: 3.2, sprint: 5.2 }
      : { walk: 1.7, jog: 4.3, sprint: 7.6 };
    this.move(0);
  }
  dispose() {
    rigs.delete(this);
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
    // makeProp clones weapon materials per character. Body geometry/materials
    // belong to the shared GLB template and must remain alive for other rigs.
    this.weapon?.traverse((o) => {
      if (o.isMesh)
        for (const m of Array.isArray(o.material) ? o.material : [o.material])
          m.dispose();
    });
    this.ent.length = 0;
  }

  clip(name) {
    if (this.k[name]) return this.k[name];
    const c = CLIPS.find((c) => c.name === name);
    if (!c) throw new Error("缺少动画：" + name);
    const tracks = c.tracks.filter((t) =>
      this.model.getObjectByName(t.name.split(".")[0]),
    );
    return (this.k[name] = new THREE.AnimationClip(c.name, c.duration, tracks));
  }
  _play(slot, clipName, which, once, offset) {
    const a = this.mixer.clipAction(
      which ? subClip(this.clip(clipName), which) : this.clip(clipName),
    );
    a.stop();
    a.enabled = true;
    a.timeScale = 1;
    a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    a.clampWhenFinished = once;
    a.time = offset || 0;
    a.play();
    a.setEffectiveWeight(EPS);
    const e = {
      slot,
      a,
      cur: 0,
      tgt: 1,
      mul: 1,
      until: Infinity,
      name: clipName,
      once,
    };
    this.ent.push(e);
    return e;
  }
  add(slot, clipName, kind) {
    const e = this._play(
      slot,
      clipName,
      kind === "aim"
        ? "up"
        : kind === "lo"
          ? "lo"
          : kind === "up"
            ? "up"
            : null,
      false,
      Math.random() * 2,
    );
    e.kind = kind;
    return e;
  }
  _kill(e) {
    e.a.stop();
    const i = this.ent.indexOf(e);
    if (i >= 0) this.ent.splice(i, 1);
  }

  // 移动循环：speed(m/s) 决定片段与播放速率
  move(speed, fade = 0.2) {
    const R = this.speedRef;
    let name,
      ref,
      ts = 1;
    if (this.zombie) {
      if (speed < 0.15) {
        name = "z_idle";
      } else if (speed < 2.2) {
        name = "z_walk";
        ref = R.walk;
      } else if (speed < 4) {
        name = "z_run";
        ref = R.run;
      } else {
        name = "z_sprint";
        ref = R.sprint;
      }
    } else {
      if (speed < 0.15) {
        name = "idle";
      } else if (speed < 3.6) {
        name = "walk";
        ref = R.walk;
      } else if (speed < 6.2) {
        name = "jog";
        ref = R.jog;
      } else {
        name = "sprint";
        ref = R.sprint;
      }
    }
    if (ref) ts = clamp(speed / ref, 0.7, 1.7);
    if (this.locoName !== name) {
      this.locoName = name;
      const off = Math.random() * 2;
      const prev = this.ent.filter(
        (e) => e.slot === "lo" || (e.slot === "up" && !this.armed),
      );
      const lo = this._play("lo", name, "lo", false, off);
      lo.kind = "lo";
      if (!this.armed) {
        const up = this._play("up", name, "up", false, off);
        up.kind = "up";
      }
      prev.forEach((e) => {
        e.tgt = 0;
      });
    }
    this.locoTs = ts;
    this.locoFade = fade;
  }
  // 持枪角色上半身：瞄准俯仰 + 射击 / 受击
  setAim(pitch, w = 1) {
    this.pitch = pitch;
    this.aimW = w;
  }
  shoot() {
    if (this.dead) return;
    const e = this._burst("shoot", 0.79 / 1.7);
  }
  hit() {
    if (this.dead) return;
    const e = this._burst("hit_chest", 0.42 / 1.2);
  }
  _burst(name, dur) {
    this.ent.filter((x) => x.slot === name).forEach((x) => this._kill(x));
    const e = this._play(name, name, this.armed ? "up" : null, true, 0);
    e.kind = "burst";
    e.until = this.t + dur;
    e.cur = 1;
    return e;
  }
  // 全身一次性动作（换弹 / 挥击 / 喊叫）；hold = 停在末帧
  pose(name) {
    const old = this.ent.find((x) => x.slot === "full");
    if (old) this._kill(old);
    const e = this._play("full", name, null, false, 0);
    e.kind = "full";
    e.hold = true;
    e.dur = 9;
    e.t0 = this.t - 9;
    return e;
  }
  once(name, hold = false, speed = 1) {
    if (this.dead && !hold) return;
    const old = this.ent.find((x) => x.slot === "full");
    if (old && (old.hold || old.name === name)) return old;
    if (old) this._kill(old);
    const e = this._play("full", name, null, true, 0);
    e.kind = "full";
    e.hold = hold;
    e.until = Infinity;
    e.speed = speed;
    e.a.timeScale = speed;
    e.dur = e.a.getClip().duration / speed;
    e.t0 = this.t;
    if (hold) this.dead = true;
    return e;
  }
  busy() {
    return this.ent.some((x) => x.slot === "full");
  }
  death() {
    this.once(this.zombie ? "z_death" : "death", true);
  }
  reset() {
    this.ent.slice().forEach((e) => this._kill(e));
    this.dead = false;
    this.full = 0;
    this.locoName = null;
    this.move(0);
  }
  setFirstPerson(on) {
    if (this.head) this.head.scale.setScalar(on ? 0.001 : 1);
  }
  muzzle() {
    return this.weapon.localToWorld(this.weapon.userData.muzzle.clone());
  }
  headPos(out) {
    return this.head.getWorldPosition(out || V3());
  }

  update(dt) {
    this.t += dt;
    let F = 0;
    for (let i = this.ent.length - 1; i >= 0; i--) {
      const e = this.ent[i];
      if (e.kind === "full") {
        const tt = this.t - e.t0;
        F = e.hold
          ? Math.min(1, tt / 0.3)
          : clamp(Math.min(tt, e.dur - tt) / 0.12, 0, 1);
        if (!e.hold && tt >= e.dur) {
          this._kill(e);
          F = 0;
          continue;
        }
        e.a.setEffectiveWeight(Math.max(EPS, F));
        continue;
      }
      if (this.t > e.until) e.tgt = 0;
      e.cur += (e.tgt - e.cur) * Math.min(1, dt * 16);
      if (e.tgt === 0 && e.cur < 0.01) {
        this._kill(e);
        continue;
      }
      const rest = 1 - F;
      if (e.kind === "burst")
        e.a.setEffectiveWeight(
          Math.max(
            EPS,
            rest *
              e.cur *
              (e.until - this.t < 0.08 ? (e.until - this.t) / 0.08 : 1),
          ),
        );
      else if (e.kind === "aim") {
        let over = 1;
        for (const x of this.ent)
          if (x.kind === "burst") over = Math.min(over, 1 - x.cur);
        const p = this.pitch,
          w =
            e.name === "aim_up"
              ? clamp(p / 0.6, 0, 1)
              : e.name === "aim_down"
                ? clamp(-p / 0.6, 0, 1)
                : clamp(1 - Math.abs(p) / 0.6, 0, 1);
        e.a.setEffectiveWeight(Math.max(EPS, rest * this.aimW * over * w));
      } else {
        e.a.timeScale = this.locoTs || 1;
        e.a.setEffectiveWeight(Math.max(EPS, rest * e.cur));
      }
    }
    this.full = F;
  }
}
