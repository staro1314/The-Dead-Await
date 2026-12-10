import * as THREE from "three";
import { dist2 } from "./util.js";
import * as SFX from "./audio.js";

export const FACTIONS = {
  lantern: {
    name: "灯塔互助会",
    intro: "我们也缺物资，但可以拿出一点。保持互助，别把这里变成另一个战场。",
    rep: 15,
  },
  grey: {
    name: "灰线运输队",
    intro: "不问来路，先看库存。物资要等价交换，枪留在枪套里。",
    rep: 0,
  },
  rust: {
    name: "锈旗路障队",
    intro:
      "这段路由我们看着。交六份废铁，可以带车过去；拒绝的话，自己承担后果。",
    rep: -15,
  },
};
const REGIONS = {
  outskirts: "lantern",
  gas: "grey",
  hospital: "lantern",
  valley: "rust",
  forest: "rust",
  harbor: "rust",
  coast: "lantern",
  river: "grey",
};
export class Factions {
  constructor(game) {
    this.game = game;
    this.state = {};
    this.current = null;
  }
  reset(data) {
    this.state = data || {};
    for (const state of Object.values(this.state))
      state.stock = { food: 0, water: 0, ...state.stock };
    this.current = null;
  }
  enter(saved) {
    const g = this.game,
      ids = [REGIONS[g.stageType]];
    if (g.stageType === "harbor") ids.push("grey");
    if (g.stageType === "river") ids.push("rust");
    for (const id of ids) {
      const key = `${g.stageType}:${id}`;
      this.current = key;
      this.state[key] ??= {
        id,
        rep:
          Object.values(this.state).find((s) => s.id === id)?.rep ??
          FACTIONS[id].rep,
        stock: { scrap: 32, gas: 2, parts: 2, ammo: 48, food: 6, water: 6 },
        paid: false,
        gifted: false,
        warned: false,
      };
      if (saved) continue;
      const p = g.world.findSpot(21, 34, 6);
      if (!p) continue;
      for (let i = 0; i < 2; i++) {
        const x = p.x + i * 1.5,
          z = p.z;
        if (!g.world.isClear(x, z, 0.4)) continue;
        const actor = g.enemies.spawn(
          id === "rust" ? "raider" : "scavenger",
          x,
          z,
          true,
        );
        actor.factionId = key;
        actor.neutral = this.state[key].rep > -40;
        actor.rounds = 12;
        actor.home = { x, z };
      }
    }
    for (const actor of g.enemies.list)
      if (actor.factionId && this.state[actor.factionId]?.rep <= -40)
        actor.neutral = false;
  }
  nearby() {
    const g = this.game;
    return g.enemies.list.find(
      (e) =>
        !e.dead &&
        e.factionId &&
        e.neutral &&
        dist2(
          e.mesh.position.x,
          e.mesh.position.z,
          g.player.pos.x,
          g.player.pos.z,
        ) < 3.8,
    );
  }
  encounter(actor) {
    return {
      actor,
      state: this.state[actor.factionId],
      definition: FACTIONS[this.state[actor.factionId]?.id],
    };
  }
  provoke(key) {
    const state = this.state[key];
    if (!state) return;
    for (const local of Object.values(this.state))
      if (local.id === state.id) local.rep = -50;
    for (const e of this.game.enemies.list)
      if (this.state[e.factionId]?.id === state.id && !e.dead) {
        e.neutral = false;
        e.roam = false;
        e.mode = "hunt";
      }
  }
  act(actor, action) {
    const g = this.game,
      s = this.state[actor.factionId];
    if (!s || actor.dead || !actor.neutral) return "对方已经停止交涉。";
    const stock = s.stock;
    if (action === "trade") {
      if (g.res.scrap < 6 || stock.ammo < 12)
        return "需要 6 废铁，对方也必须有 12 发备弹。";
      g.res.scrap -= 6;
      stock.scrap += 6;
      stock.ammo -= 12;
      g.player.reserve += 12;
      s.rep += 2;
    } else if (action === "fuel") {
      if (g.res.scrap < 12 || stock.gas < 1)
        return "需要 12 废铁，对方也必须有一罐汽油。";
      g.res.scrap -= 12;
      stock.scrap += 12;
      stock.gas--;
      g.res.gas++;
      s.rep += 2;
    } else if (action === "food" || action === "water") {
      if (g.res.scrap < 4 || !(stock[action] > 0))
        return "需要 4 废铁，对方也必须有剩余补给。";
      g.res.scrap -= 4;
      stock.scrap += 4;
      stock[action]--;
      g.res[action]++;
      s.rep++;
    } else if (action === "donate") {
      if (g.res.scrap < 5) return "你没有足够的废铁。";
      g.res.scrap -= 5;
      stock.scrap += 5;
      s.rep += 8;
    } else if (action === "gift") {
      if (s.rep < 10 || s.gifted || stock.ammo < 12)
        return "对方目前无法再提供援助。";
      stock.ammo -= 12;
      g.player.reserve += 12;
      s.gifted = true;
    } else if (action === "toll") {
      if (s.id !== "rust" || s.paid || g.res.scrap < 6)
        return "当前无法支付过路费。";
      g.res.scrap -= 6;
      stock.scrap += 6;
      s.paid = true;
      s.rep = Math.max(s.rep, 0);
    } else if (action === "refuse") {
      if (s.id !== "rust") return "你结束了谈话。";
      this.provoke(actor.factionId);
      return "锈旗队拔枪了。你可以还击，也可以驾车撤离。";
    } else return "没有执行任何交换。";
    for (const local of Object.values(this.state))
      if (local.id === s.id) local.rep = s.rep;
    g.chronicle.record(
      `faction-${actor.factionId}-${action}`,
      `${FACTIONS[s.id].name} · ${action === "gift" ? "一次馈赠" : action === "donate" ? "互助记录" : action === "toll" ? "过路费" : "物资交换"}`,
      "双方库存已经发生实际变化。援助并非无限，交易会消耗对方的物资；攻击他们会破坏关系。你可以随时离开，不必加入任何组织。",
    );
    return "交涉已完成，双方库存已更新。";
  }
  visible(from, to) {
    const g = this.game,
      dx = to.x - from.x,
      dz = to.z - from.z,
      d = Math.hypot(dx, dz);
    for (let t = 1; t < d; t += 0.7) {
      const x = from.x + (dx * t) / d,
        z = from.z + (dz * t) / d,
        y = from.y + ((to.y - from.y) * t) / d;
      if (
        g.world.height(x, z) > y ||
        g.world.colliders.some((c) => Math.hypot(x - c.x, z - c.z) < c.r)
      )
        return false;
      if (
        g.buildings.some(
          (b) =>
            b.def.block &&
            Math.abs(b.x - x) < 1 &&
            Math.abs(b.z - z) < 1 &&
            g.world.height(x, z) + b.def.h > y,
        )
      )
        return false;
    }
    return true;
  }
  updateActor(e, dt) {
    const g = this.game,
      s = this.state[e.factionId],
      pos = e.mesh.position;
    if (!s) return false;
    if (e.flee) return false;
    if (e.neutral) {
      e.rig.move(0);
      const dp = dist2(pos.x, pos.z, g.player.pos.x, g.player.pos.z);
      if (dp < 13 && s.id === "rust" && !s.paid) {
        if (!s.warned) {
          s.warned = true;
          g.ui.alert("锈旗路障队：靠近按 E 交涉，或绕路离开。");
        }
        e.warning = (e.warning || 0) + dt;
        if (e.warning > 18 && dp < 8) this.provoke(e.factionId);
      }
      // Other survivors defend themselves against nearby mutants with their own
      // finite ammunition. Their noise can also draw a larger group to the area.
      const mutant = g.enemies.list.find(
        (o) =>
          !o.dead &&
          !o.factionId &&
          dist2(pos.x, pos.z, o.mesh.position.x, o.mesh.position.z) < 12,
      );
      if (mutant && e.atkT <= 0 && e.rounds > 0) this.fire(e, mutant);
      return true;
    }
    const near = g.world.caravanNear(pos.x, pos.z);
    if (
      dist2(pos.x, pos.z, near.x, near.z) < 2.5 &&
      e.atkT <= 0 &&
      g.res.scrap > 0
    ) {
      const taken = Math.min(6, g.res.scrap);
      g.res.scrap -= taken;
      s.stock.scrap += taken;
      e.stolen = (e.stolen || 0) + taken;
      e.atkT = 2;
      e.flee = g.fleePoint(pos.x, pos.z);
      g.ui.alert(`掠夺者抢走了 ${taken} 废铁，正在逃离！`);
      return false;
    }
    const targetVehicle =
      g.player.dead || dist2(pos.x, pos.z, g.player.pos.x, g.player.pos.z) > 23;
    const target = targetVehicle ? g.vehicle.bodies[0] : g.player.pos;
    e.mode = "hunt";
    e.roam = false;
    e.tgt = { x: target.x, z: target.z };
    if (dist2(pos.x, pos.z, target.x, target.z) < 18 && e.rounds > 0) {
      if (e.atkT <= 0 && !this.fire(e, null, targetVehicle)) return false;
      e.rig.move(0);
      return true;
    }
    return false;
  }
  fire(e, mutant, targetVehicle = false) {
    if (e.rounds <= 0 || e.dead) return false;
    const g = this.game,
      from = e.mesh.position.clone().add(new THREE.Vector3(0, 1.4, 0));
    const to = mutant
      ? mutant.mesh.position.clone()
      : targetVehicle
        ? new THREE.Vector3(
            g.vehicle.bodies[0].x,
            g.vehicle.bodies[0].y,
            g.vehicle.bodies[0].z,
          )
        : g.player.pos.clone();
    to.y += 1;
    if (!this.visible(from, to)) return false;
    e.atkT = 1.4;
    e.rounds--;
    e.rig.shoot();
    e.mesh.rotation.y = Math.atan2(to.x - from.x, to.z - from.z);
    g.fx.tracer(from, to, 0xffc67d, 0.7);
    g.fx.muzzle(from);
    g.ecology.noise(from.x, from.z, 35);
    SFX.sfxShoot("gun");
    if (mutant) g.damageEnemy(mutant, 18, "npc");
    else if (g.driving || targetVehicle) g.damageCaravan(7, from);
    else g.player.damage(7, from);
    return true;
  }
}
