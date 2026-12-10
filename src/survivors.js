import * as THREE from "three";
import { Rig } from "./characters.js";

// 幸存者随机使用四名幸存者模型；同一个人前后一致
const KINDS = ["lis", "sam", "matt", "shaun"];
const kindOf = (id) =>
  KINDS[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % 4];
import { V3, rand, dist2, lerp } from "./util.js";

// 幸存者：有名字、有特长；白天在营地活动，夜里躲进篷车；可能被掳走
export const SURVIVOR_DEFS = [
  {
    id: "laozhou",
    name: "老周",
    trait: "mechanic",
    title: "机械师",
    desc: "建造费用 -20%",
    look: {
      top: 0x4a3f33,
      leg: 0x2b2d2e,
      hat: "cap",
      hatColor: 0x3b352c,
      skin: 0xb98d68,
      hair: 0x6a6258,
    },
  },
  {
    id: "xiaoman",
    name: "小满",
    trait: "medic",
    title: "医护",
    desc: "你的生命恢复翻倍",
    look: {
      top: 0x70757a,
      leg: 0x33363a,
      hair: 0x1c1712,
      scarf: 0x8a3a34,
      skin: 0xd2a98a,
      scale: 0.94,
    },
  },
  {
    id: "ahe",
    name: "阿禾",
    trait: "sharpshooter",
    title: "神射手",
    desc: "炮塔射速 +25%",
    look: {
      top: 0x3a4a3c,
      leg: 0x2a2f2a,
      hat: "beanie",
      hatColor: 0x4b3a2e,
      skin: 0xc69a78,
      hair: 0x1a1410,
    },
  },
  {
    id: "tiedan",
    name: "铁蛋",
    trait: "builder",
    title: "壮工",
    desc: "建筑耐久 +50%",
    look: {
      top: 0x5a4632,
      leg: 0x2f2f31,
      skin: 0xb98a64,
      hair: 0x14100c,
      heavy: true,
      scale: 1.05,
    },
  },
  {
    id: "chen",
    name: "陈老师",
    trait: "guide",
    title: "向导",
    desc: "白天延长 20 秒",
    look: {
      top: 0x39414a,
      leg: 0x2a2c30,
      hat: "cap",
      hatColor: 0x2a2f36,
      skin: 0xc4a084,
      hair: 0x7a7670,
    },
  },
  {
    id: "yao",
    name: "姚姐",
    trait: "scavenger",
    title: "拾荒者",
    desc: "拾取资源 +50%",
    look: {
      top: 0x5c3f3a,
      leg: 0x2b2d2e,
      scarf: 0x4a5a3a,
      hair: 0x201812,
      skin: 0xb88c6c,
    },
  },
];
const EXTRA = [
  {
    id: "x1",
    name: "大刘",
    trait: "none",
    title: "幸存者",
    desc: "老实人，帮不上什么忙",
    look: {
      top: 0x4d4a40,
      leg: 0x2b2d2e,
      hat: "beanie",
      hatColor: 0x332c28,
      skin: 0xb48a68,
      hair: 0x1a1410,
    },
  },
  {
    id: "x2",
    name: "小蝶",
    trait: "none",
    title: "幸存者",
    desc: "嘴很硬，胆子很小",
    look: {
      top: 0x5a4a58,
      leg: 0x2e2f33,
      hair: 0x14100c,
      skin: 0xd8b094,
      scale: 0.9,
    },
  },
];

export class Survivors {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.poolIndex = 3;
    this.extraIndex = 0;
    for (const def of SURVIVOR_DEFS.slice(0, 3)) this.join(def, 0, 0, false);
  }
  has(trait) {
    return this.list.some(
      (s) =>
        s.def.trait === trait &&
        s.state !== "lost" &&
        (!s.region ||
          s.region === "convoy" ||
          s.region === this.game.stageType),
    );
  }
  get next() {
    return SURVIVOR_DEFS[this.poolIndex] || EXTRA[this.extraIndex] || null;
  }
  takeNext() {
    const d = this.next;
    if (!d) return null;
    if (this.poolIndex < SURVIVOR_DEFS.length) this.poolIndex++;
    else this.extraIndex++;
    return d;
  }

  join(def, x, z, follow = true) {
    const g = this.game;
    const rig = new Rig(kindOf(def.id), { scale: def.look.scale || 1 }),
      mesh = rig.root;
    mesh.position.set(x, g.world ? g.world.height(x, z) : 0, z);
    g.scene.add(mesh);
    const s = {
      def,
      mesh,
      rig,
      region: this.game.stageType || null,
      state: follow ? "follow" : "camp",
      phase: rand(6),
      wanderT: 0,
      tgt: null,
    };
    this.list.push(s);
    return s;
  }
  byId(id) {
    return this.list.find((s) => s.def.id === id);
  }

  // 新地图/清晨：全员回到篝火旁
  gather() {
    const g = this.game,
      c = g.campPos;
    for (const s of this.list) {
      if (s.state === "lost") continue;
      if (s.region && s.region !== "convoy" && s.region !== g.stageType) {
        s.mesh.visible = false;
        continue;
      }
      s.region = g.stageType;
      s.state = "camp";
      s.mesh.visible = true;
      s.tgt = null;
      s.wanderT = 0;
      const a = rand(0, 6.28);
      s.mesh.position.set(c.x + Math.cos(a) * 2.2, 0, c.z + Math.sin(a) * 2.2);
      s.mesh.position.y = g.world.height(s.mesh.position.x, s.mesh.position.z);
    }
  }
  // 夜幕：躲进篷车
  hide() {
    for (const s of this.list)
      if (s.state === "camp" || s.state === "follow" || s.state === "return")
        s.state = "towagon";
  }
  snatch() {
    const ok = this.list.filter(
      (s) =>
        s.region === this.game.stageType &&
        ["camp", "towagon", "return", "follow", "wagon"].includes(s.state),
    );
    if (!ok.length) return null;
    const s = ok[Math.floor(Math.random() * ok.length)];
    s.state = "snatched";
    s.mesh.visible = true;
    return s;
  }
  drop(s, pos) {
    s.rig.pose(null);
    s.state = "return";
    s.mesh.position.set(pos.x, this.game.world.height(pos.x, pos.z), pos.z);
    s.mesh.visible = true;
  }
  lose(s) {
    s.state = "lost";
    s.mesh.visible = false;
    this.game.onSurvivorLost(s);
  }

  update(dt) {
    const g = this.game,
      W = g.world,
      c = g.campPos,
      p = g.player;
    for (const s of this.list) {
      if (s.region && s.region !== "convoy" && s.region !== g.stageType)
        continue;
      if (s.state === "lost" || s.state === "snatched" || s.state === "wagon")
        continue;
      const m = s.mesh,
        pos = m.position;
      let speed = 0;
      if (s.state === "camp") {
        s.wanderT -= dt;
        if (s.wanderT <= 0) {
          s.wanderT = rand(2.5, 6);
          const a = rand(0, 6.28),
            r = rand(1.5, 4.5);
          s.tgt = { x: c.x + Math.cos(a) * r, z: c.z + Math.sin(a) * r };
        }
        if (s.tgt) {
          const d = dist2(pos.x, pos.z, s.tgt.x, s.tgt.z);
          if (d < 0.4) s.tgt = null;
          else {
            speed = 1.5;
          }
        }
      } else if (s.state === "follow") {
        const d = dist2(pos.x, pos.z, p.pos.x, p.pos.z);
        if (dist2(p.pos.x, p.pos.z, c.x, c.z) < 8) {
          s.state = "camp";
          g.toast(`${s.def.name} 加入了车队 · ${s.def.desc}`);
          g.ui.sfx("upgrade");
        } else if (d > 2.4) {
          s.tgt = { x: p.pos.x, z: p.pos.z };
          speed = d > 8 ? 6.4 : 4.2;
        }
      } else if (s.state === "return") {
        s.tgt = { x: c.x, z: c.z };
        speed = 5;
        if (dist2(pos.x, pos.z, c.x, c.z) < 3) {
          if (g.phase === "night") {
            s.state = "towagon";
          } else s.state = "camp";
        }
      } else if (s.state === "towagon") {
        const n = W.caravanNear(c.x, c.z);
        s.tgt = { x: n.x + (c.x - n.x) * 0.45, z: n.z + (c.z - n.z) * 0.45 };
        speed = 3.4;
        if (dist2(pos.x, pos.z, s.tgt.x, s.tgt.z) < 0.5) {
          s.state = "wagon";
          m.visible = false;
        }
      }
      if (s.tgt && speed > 0) {
        const dx = s.tgt.x - pos.x,
          dz = s.tgt.z - pos.z,
          d = Math.hypot(dx, dz) || 1;
        const r = g.resolveCollisions(
          pos.x + (dx / d) * speed * dt,
          pos.z + (dz / d) * speed * dt,
          0.3,
          null,
        );
        pos.x = r.x;
        pos.z = r.z;
        pos.y = W.height(pos.x, pos.z);
        m.rotation.y = lerp(
          m.rotation.y,
          m.rotation.y +
            (((Math.atan2(dx, dz) - m.rotation.y + Math.PI * 3) %
              (Math.PI * 2)) -
              Math.PI) *
              Math.min(1, dt * 8),
          1,
        );
        s.rig.move(speed);
      } else {
        s.rig.move(0);
      }
    }
  }
}
