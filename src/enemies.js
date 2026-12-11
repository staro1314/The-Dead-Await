import * as THREE from "three";
import { Rig } from "./characters.js";
import { V3, G, M, put, rand, clamp, lerp, dist2 } from "./util.js";
import { cellOf, cellCenter, GN, MAP_R } from "./world.js";
import * as SFX from "./audio.js";
import { CreatureRig } from "./creatures.js";

export const ENEMY = {
  walker: {
    name: "行尸",
    hp: 58,
    speed: 2.35,
    dmg: 10,
    hit: 0.82,
    build: 16,
    sense: 27,
    headshotKill: true,
  },
  runner: {
    name: "长肢潜猎者",
    hp: 110,
    speed: 4.25,
    dmg: 14,
    hit: 0.95,
    build: 10,
    sense: 36,
  },
  brute: {
    name: "重尸",
    hp: 430,
    speed: 1.65,
    dmg: 28,
    hit: 1.05,
    build: 95,
    sense: 30,
  },
  bomber: {
    name: "胀尸",
    hp: 54,
    speed: 3.25,
    dmg: 0,
    hit: 0,
    build: 0,
    boom: true,
    sense: 25,
    headshotKill: true,
  },
  snatcher: {
    name: "掳掠者",
    hp: 260,
    speed: 4.0,
    dmg: 12,
    hit: 0.8,
    build: 0,
    turretResist: 0.8,
    sense: 30,
  },
  skitter: {
    name: "裂背兽",
    hp: 86,
    speed: 4.5,
    dmg: 12,
    hit: 0.78,
    build: 12,
    sense: 32,
  },
  bloom: { name: "潮囊寄主", hp: 180, speed: 0, dmg: 0, hit: 2, build: 0 },
  raider: {
    name: "持枪掠夺者",
    hp: 100,
    speed: 2.8,
    dmg: 9,
    hit: 1.4,
    build: 8,
  },
  scavenger: {
    name: "拾荒队员",
    hp: 90,
    speed: 2.3,
    dmg: 8,
    hit: 1.4,
    build: 6,
  },
};

// Hits follow the reviewed skinned model, including evolutionary form changes.
function enemyRig(type, world) {
  if (type === "raider" || type === "scavenger")
    return {
      rig: new Rig(type === "raider" ? "shaun" : "matt", { armed: true }),
      box: [1, 0.4, 1.55, 0.23],
      barY: 1.95,
    };
  const rig = new CreatureRig(type);
  rig.bindTerrain(world.height);
  return { rig, box: [...rig.collision], barY: rig.barHeight };
}

function zAtk(e) {
  const action = e.rig.attack
    ? e.rig.attack()
    : e.rig.once("z_attack_a", false, 1.25);
  e.atkT = Math.max(e.atkT, action?.dur || 0);
  return action;
}

export class Enemies {
  constructor(game) {
    this.game = game;
    this.list = [];
  }

  spawn(type, x, z, roam = false, tier = 0) {
    const d = ENEMY[type],
      g = this.game;
    const { rig, box, barY } = enemyRig(type, g.world),
      mesh = rig.root;
    rig.bindContact?.((x, z, r) => g.resolveCollisions(x, z, r, e));
    const k = ["raider", "scavenger"].includes(type) ? 1 : g.enemyHpMul();
    const e = {
      type,
      d,
      mesh,
      rig,
      hitBox: box,
      hitClip: type === "snatcher" ? "c_hit" : "z_hit",
      hp: d.hp * k,
      maxHp: d.hp * k,
      speed: d.speed * rand(0.92, 1.08),
      roam,
      home: { x, z },
      mode: "move",
      tgt: null,
      target: null,
      humanTarget: null,
      senseT: 0,
      pounceCd: rand(0.8, 1.8),
      atkT: rand(0.3),
      pathT: rand(0.3),
      phase: rand(6),
      dead: false,
      deadT: 0,
      hpT: 0,
      burn: 0,
      lit: false,
      carried: null,
      flee: null,
      grabT: 0,
      wanderT: 0,
      tier,
      biomass: 0,
      growth: 0,
      neutral: false,
    };
    mesh.position.set(x, g.world.height(x, z), z);
    g.scene.add(mesh);
    // 受击后短暂显示的血条
    const bar = new THREE.Group();
    bar.position.y = barY;
    bar.visible = false;
    const bm = new THREE.MeshBasicMaterial({
      color: 0x150c0c,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
    });
    const bg = new THREE.Mesh(G("plane", 0.7, 0.07), bm),
      fill = new THREE.Mesh(
        G("plane", 0.68, 0.045),
        new THREE.MeshBasicMaterial({ color: 0xb83a2c, depthWrite: false }),
      );
    fill.position.z = 0.002;
    bar.add(bg, fill);
    mesh.add(bar);
    e.bar = bar;
    e.barFill = fill;
    if (tier) {
      e.hp = e.maxHp *= Math.pow(1.45, tier);
      e.speed *= Math.pow(1.12, tier);
      if (rig.setEvolution) rig.setEvolution(tier);
      else mesh.scale.setScalar(Math.pow(1.12, tier));
      e.hitBox = rig.collision
        ? [...rig.collision]
        : e.hitBox.map((v) => v * Math.pow(1.12, tier));
      bar.position.y = rig.barHeight || bar.position.y;
    }
    this.list.push(e);
    return e;
  }

  humanPosition(target) {
    if (!target) return null;
    if (target.kind === "player") return target.actor.pos;
    if (target.kind === "survivor" || target.kind === "human")
      return target.actor?.mesh?.position || null;
    return null;
  }

  targetAlive(target) {
    if (!target?.actor) return false;
    if (target.kind === "player")
      return !target.actor.dead && !this.game.driving;
    if (target.kind === "survivor")
      return (
        !["lost", "snatched", "wagon", "driver", "down"].includes(target.actor.state) &&
        (!target.actor.region ||
          target.actor.region === "convoy" ||
          target.actor.region === this.game.stageType) &&
        target.actor.hp > 0
      );
    return !target.actor.dead && target.actor.hp > 0;
  }

  chooseHumanTarget(e) {
    if (e.flee || e.mode === "grab" || (e.neutral && e.factionId)) return null;
    const g = this.game,
      pos = e.mesh.position,
      candidates = [];
    if (!g.driving && !g.player.dead)
      candidates.push({ kind: "player", actor: g.player });
    for (const s of g.survivors.list) {
      if (
        ["lost", "snatched", "wagon", "driver", "down"].includes(s.state) ||
        (s.region && s.region !== "convoy" && s.region !== g.stageType)
      )
        continue;
      candidates.push({ kind: "survivor", actor: s });
    }
    if (!e.d.sense || e.d.sense > 0)
      for (const other of this.list)
        if (
          other !== e &&
          !other.dead &&
          ["raider", "scavenger"].includes(other.type) &&
          (!e.factionId || other.factionId !== e.factionId)
        )
          candidates.push({ kind: "human", actor: other });

    const range = e.d.sense || 24;
    let best = null,
      score = range;
    for (const candidate of candidates) {
      if (!this.targetAlive(candidate)) continue;
      const targetPos = this.humanPosition(candidate);
      if (!targetPos) continue;
      const distance = dist2(pos.x, pos.z, targetPos.x, targetPos.z);
      const injured =
        candidate.kind === "survivor" &&
        candidate.actor.hp / candidate.actor.maxHp < 0.4;
      const moving =
        candidate.kind === "player" && g.player.speedNow > 5;
      const nextScore =
        distance -
        (injured ? 2.5 : 0) -
        (moving && e.type !== "walker" ? 3 : 0) -
        (e.humanTarget?.actor === candidate.actor ? 3 : 0);
      if (distance <= range && nextScore < score) {
        best = candidate;
        score = nextScore;
      }
    }
    if (
      best ||
      !e.humanTarget ||
      !this.targetAlive(e.humanTarget) ||
      dist2(
        pos.x,
        pos.z,
        this.humanPosition(e.humanTarget).x,
        this.humanPosition(e.humanTarget).z,
      ) > range * 1.4
    )
      return best;
    return e.humanTarget;
  }

  updateHumanTarget(e, dt) {
    e.senseT -= dt;
    e.pounceCd = Math.max(0, (e.pounceCd || 0) - dt);
    if (e.senseT > 0 || e.flee || e.mode === "grab") return;
    e.senseT = e.type === "runner" || e.type === "skitter" ? 0.16 : 0.28;
    const target = this.chooseHumanTarget(e);
    if (!target) {
      if (e.mode === "hunt") {
        e.mode = "move";
        e.humanTarget = null;
        e.pathT = 0;
      }
      return;
    }
    e.mode = "hunt";
    e.humanTarget = target;
    const p = this.humanPosition(target);
    e.tgt = { x: p.x, z: p.z };
  }

  choose(e) {
    const g = this.game,
      p = e.mesh.position,
      flow = g.flow;
    const near = g.world.caravanNear(p.x, p.z);
    if (dist2(p.x, p.z, near.x, near.z) < 1.35) {
      e.mode = "caravan";
      return;
    }
    const [ci, cj] = cellOf(p.x, p.z);
    if (ci < 0 || cj < 0 || ci >= GN || cj >= GN) {
      e.mode = "direct";
      return;
    }
    const n = flow.next(ci, cj);
    if (!n) {
      e.mode = "direct";
      return;
    }
    const b = g.buildAt(n.i, n.j);
    if (b && b.def.block) {
      e.mode = "building";
      e.target = b;
      return;
    }
    const [cx, cz] = cellCenter(n.i, n.j);
    e.mode = "move";
    e.tgt = { x: cx, z: cz };
  }

  update(dt) {
    const g = this.game,
      W = g.world,
      player = g.player,
      list = this.list;
    for (let i = list.length - 1; i >= 0; i--) {
      const e = list[i],
        pos = e.mesh.position,
        u = e.rig;

      if (e.dead) {
        e.deadT += dt;
        if (e.carried) {
          g.survivors.drop(e.carried, pos);
          e.carried = null;
        }
        if (e.deadT > 5) {
          this.release(e);
          list.splice(i, 1);
        }
        continue;
      }
      if (e.burstAt != null) {
        if (g.time >= e.burstAt) {
          e.burstAt = null;
          // Mark dead before area damage so the explosion cannot kill/count itself twice.
          this.kill(e, true);
          g.explodeAt(pos, 3.2, 75, 130, 45);
        } else {
          u.move(0);
          g.fx.smoke.emit({
            x: pos.x,
            y: pos.y + 0.9,
            z: pos.z,
            n: 1,
            speed: 0.4,
            life: 0.4,
            size: 0.18,
            grow: 0.5,
            color: 0x736b37,
            vel: { y: 0.5 },
          });
        }
        continue;
      }
      if (e.pendingStrike && g.time >= e.pendingStrike.at)
        this.resolveStrike(e);
      if (e.burn > 0) {
        e.burn -= dt;
        g.fx.embers(pos.x, pos.y + rand(0.5, 1.6), pos.z, 1);
        g.damageEnemy(e, 24 * dt, "fire");
        if (e.dead) continue;
      }
      if (e.hpT > 0) e.hpT -= dt;
      e.atkT -= dt;
      e.pathT -= dt;
      e.lit = g.isLit(pos.x, pos.z);
      e.bar.visible = e.hpT > 0;
      if (e.bar.visible)
        e.bar.quaternion
          .copy(g.camera.quaternion)
          .premultiply(e.mesh.quaternion.clone().invert());
      if (g.ecology.update(e, dt)) continue;
      this.updateHumanTarget(e, dt);

      // —— 掳掠者：抓人 → 逃离 ——
      if (e.flee) {
        const dx = e.flee.x - pos.x,
          dz = e.flee.z - pos.z,
          dd = Math.hypot(dx, dz) || 1;
        this.moveBody(e, (dx / dd) * 5.2 * dt, (dz / dd) * 5.2 * dt);
        pos.y = W.height(pos.x, pos.z);
        e.mesh.rotation.y = Math.atan2(dx, dz);
        u.move(5.2);
        if (e.carried) {
          const c = e.carried.mesh;
          c.position.set(
            pos.x - (dx / dd) * 1.5,
            g.world.height(pos.x - (dx / dd) * 1.5, pos.z - (dz / dd) * 1.5) +
              0.32,
            pos.z - (dz / dd) * 1.5,
          );
          c.rotation.y = e.mesh.rotation.y;
          e.carried.rig.pose("drag");
        }
        if (dd < 2 || Math.hypot(pos.x, pos.z) > MAP_R + 8) {
          if (e.carried) {
            g.survivors.lose(e.carried);
            e.carried = null;
          }
          this.release(e);
          list.splice(i, 1);
        }
        continue;
      }
      if (e.mode === "grab") {
        e.grabT -= dt;
        if (e.grabT <= 0) {
          const s = g.survivors.snatch(pos, 3);
          if (s) {
            e.carried = s;
            e.flee = g.fleePoint(pos.x, pos.z);
            g.ui.alert(`${s.def.name} 被掳走了！追上掳掠者！`);
            SFX.sfxWave(true);
          } else e.mode = "move";
          e.pathT = 0;
        }
        continue;
      }

      let tx,
        tz,
        arrive = 0.35;
      if (e.mode === "hunt") {
        const targetPos = this.humanPosition(e.humanTarget);
        if (!this.targetAlive(e.humanTarget) || !targetPos) {
          e.mode = "move";
          e.humanTarget = null;
          e.pathT = 0;
          continue;
        }
        tx = targetPos.x;
        tz = targetPos.z;
        e.tgt = { x: tx, z: tz };
        const distance = dist2(pos.x, pos.z, tx, tz);
        if (
          e.type === "runner" &&
          distance > 2.8 &&
          distance < 9 &&
          e.pounceCd <= 0
        ) {
          e.lunge = 0.4;
          e.pounceCd = 2.6;
        }
      } else if (e.roam) {
        // 白天游荡者：在原地徘徊，玩家靠近则追击
        const dp = dist2(pos.x, pos.z, player.pos.x, player.pos.z);
        if (dp < 11) {
          e.roam = false;
          g.toast("游荡者发现了你");
        }
        e.wanderT -= dt;
        if (e.wanderT <= 0) {
          e.wanderT = rand(2, 5);
          e.tgt = { x: e.home.x + rand(-4, 4), z: e.home.z + rand(-4, 4) };
        }
        tx = e.tgt?.x ?? pos.x;
        tz = e.tgt?.z ?? pos.z;
        arrive = 0.6;
        if (!e.tgt || dist2(pos.x, pos.z, tx, tz) < 0.6) {
          u.move(0);
          continue;
        }
      } else if (e.mode === "building") {
        const b = e.target;
        if (!b || b.hp <= 0 || b.removed) {
          e.pathT = 0;
          e.mode = "move";
          continue;
        }
        tx = b.x;
        tz = b.z;
        arrive = 1.2 + (u.bodyRadius || 0.4) + 0.3;
        if (dist2(pos.x, pos.z, tx, tz) <= arrive + 0.1) {
          this.attackBuilding(e, b, dt);
          continue;
        }
      } else if (e.mode === "caravan") {
        if (
          dist2(
            pos.x,
            pos.z,
            W.caravanNear(pos.x, pos.z).x,
            W.caravanNear(pos.x, pos.z).z,
          ) > 1.8
        ) {
          e.pathT = 0;
          e.mode = "move";
          continue;
        }
        if (e.type === "bomber") {
          this.armBurst(e);
          continue;
        }
        if (e.type === "snatcher") {
          e.mode = "grab";
          e.grabT = 1.0;
          u.once("c_grab", false, 1);
          continue;
        }
        if (e.atkT <= 0) {
          e.atkT = e.d.hit;
          this.commitStrike(e, "caravan", null, e.d.dmg, 2.1);
        }
        u.move(0);
        continue;
      } else if (e.mode === "direct") {
        const near = W.caravanNear(pos.x, pos.z);
        if (dist2(pos.x, pos.z, near.x, near.z) < 1.4) {
          e.mode = "caravan";
          continue;
        }
        const dd0 = Math.hypot(near.x - pos.x, near.z - pos.z) || 1;
        const [ai, aj] = cellOf(
          pos.x + ((near.x - pos.x) / dd0) * 1.1,
          pos.z + ((near.z - pos.z) / dd0) * 1.1,
        );
        const ab = g.buildAt(ai, aj);
        if (ab && ab.def.block) {
          e.mode = "building";
          e.target = ab;
          continue;
        }
        tx = near.x;
        tz = near.z;
      } else {
        if (e.pathT <= 0) {
          e.pathT = rand(0.2, 0.32);
          this.choose(e);
        }
        if (e.mode === "move") {
          if (!e.tgt) {
            e.pathT = 0;
            continue;
          }
          tx = e.tgt.x;
          tz = e.tgt.z;
          if (dist2(pos.x, pos.z, tx, tz) < 0.3) {
            e.pathT = 0;
            continue;
          }
        } else continue;
      }

      // —— 朝目标移动 + 分离 ——
      let dx = tx - pos.x,
        dz = tz - pos.z;
      const dd = Math.hypot(dx, dz) || 1;
      dx /= dd;
      dz /= dd;
      let sx = 0,
        sz = 0;
      for (const o of list) {
        if (o === e || o.dead) continue;
        const ox = pos.x - o.mesh.position.x,
          oz = pos.z - o.mesh.position.z,
          od = Math.hypot(ox, oz);
        const spacing = (u.bodyRadius || 0.4) + (o.rig.bodyRadius || 0.4) + 0.1;
        if (od < spacing && od > 1e-3) {
          sx += (ox / od) * (spacing - od);
          sz += (oz / od) * (spacing - od);
        }
      }
      let sp = e.speed;
      if (e.mode === "hunt" && dd < (u.profile?.reach || 1.2) * 0.9)
        sp = 0;
      if (e.meleeHoldUntil > g.time || u.hitUntil > u.t) sp = 0;
      if (e.lunge > 0) {
        e.lunge -= dt;
        sp *= 2.5;
      }
      const [ci, cj] = cellOf(pos.x, pos.z);
      const b = g.buildAt(ci, cj);
      if (b && b.type === "spike") {
        sp *= 0.55;
        g.damageEnemy(e, 15 * dt);
        b.hp -= 2.5 * dt;
        if (b.hp <= 0) g.destroyBuilding(b);
      }
      if (e.type === "bomber") {
        const t =
          e.mode === "building" || e.mode === "caravan"
            ? dist2(pos.x, pos.z, tx, tz)
            : 99;
        const dp = dist2(pos.x, pos.z, player.pos.x, player.pos.z);
        if (t < 2.6 || dp < 1.7) {
          this.armBurst(e);
          continue;
        }
      }
      const mv = sp * dt;
      const rx = (dx + sx * 1.6) * mv,
        rz = (dz + sz * 1.6) * mv;
      const beforeX = pos.x,
        beforeZ = pos.z;
      this.moveBody(e, rx, rz);
      pos.y = W.height(pos.x, pos.z);
      if (e.lunge > 0) pos.y += Math.sin((e.lunge / 0.4) * Math.PI) * 0.6;
      if (!(e.meleeHoldUntil > g.time)) {
        const desired = Math.atan2(dx, dz);
        const turn = Math.atan2(
          Math.sin(desired - e.mesh.rotation.y),
          Math.cos(desired - e.mesh.rotation.y),
        );
        e.mesh.rotation.y += THREE.MathUtils.clamp(turn, -7 * dt, 7 * dt);
      }
      // Drive the gait from actual displacement, so a wall cannot leave feet running in place.
      u.move(
        Math.min(
          sp,
          Math.hypot(pos.x - beforeX, pos.z - beforeZ) / Math.max(dt, 0.001),
        ),
      );

      // Damage is committed at the visible strike frame, never at windup start.
      const hunt = e.mode === "hunt" ? e.humanTarget : null,
        targetPos = this.humanPosition(hunt),
        dp = targetPos ? dist2(pos.x, pos.z, targetPos.x, targetPos.z) : Infinity;
      if (e.type === "bomber" && dp < 2.2) {
        this.armBurst(e);
      } else if (
        hunt &&
        dp < (u.profile?.reach || 1.05) &&
        e.d.dmg > 0 &&
        e.atkT <= 0 &&
        !u.busy()
      ) {
        e.atkT = e.d.hit;
        const kind = hunt.kind === "player" ? "player" : "npc";
        this.commitStrike(
          e,
          kind,
          hunt.actor,
          e.d.dmg * (1 + 0.18 * e.tier) * 0.9,
        );
      }

      // 血条面向镜头
      if (e.hpT > 0 && e.hpT < 2) {
        e.bar.visible = true;
        e.bar.quaternion
          .copy(g.camera.quaternion)
          .premultiply(e.mesh.quaternion.clone().invert());
      } else e.bar.visible = false;
    }
  }

  moveBody(e, dx, dz) {
    const g = this.game,
      p = e.mesh.position,
      r = e.rig.bodyRadius || 0.4;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.16));
    for (let step = 0; step < steps; step++) {
      let next = g.resolveCollisions(p.x + dx / steps, p.z + dz / steps, r, e);
      // Separate physical bodies, including exact coincident spawns.
      for (const other of this.list) {
        if (other === e || other.dead) continue;
        const ox = next.x - other.mesh.position.x,
          oz = next.z - other.mesh.position.z;
        const distance = Math.hypot(ox, oz),
          minimum = r + (other.rig.bodyRadius || 0.4);
        if (distance < minimum) {
          const angle =
            distance > 0.0001
              ? Math.atan2(ox, oz)
              : (this.list.indexOf(e) + 1) * 2.39996;
          next.x = other.mesh.position.x + Math.sin(angle) * minimum;
          next.z = other.mesh.position.z + Math.cos(angle) * minimum;
        }
      }
      if (!g.driving && !g.player.dead) {
        const ox = next.x - g.player.pos.x,
          oz = next.z - g.player.pos.z,
          distance = Math.hypot(ox, oz),
          minimum = r + 0.32;
        if (distance < minimum && distance > 0.0001) {
          next.x = g.player.pos.x + (ox / distance) * minimum;
          next.z = g.player.pos.z + (oz / distance) * minimum;
        }
      }
      next = g.resolveCollisions(next.x, next.z, r, e);
      // Conflicting constraints (crowd + wall + tree) must not turn separation
      // into a teleport through another obstacle. Reject an infeasible substep.
      const unresolved = g.world.colliders.some(
        (c) => Math.hypot(next.x - c.x, next.z - c.z) < r + c.r - 0.001,
      );
      const stable = g.resolveCollisions(next.x, next.z, r, e);
      if (
        unresolved ||
        Math.hypot(stable.x - next.x, stable.z - next.z) > 0.005
      )
        continue;
      p.x = next.x;
      p.z = next.z;
    }
  }

  armBurst(e) {
    if (e.dead || e.burstAt != null) return;
    e.burstAt = this.game.time + e.rig.profile.hitAt;
    e.rig.attack();
    e.rig.move(0);
  }

  commitStrike(e, kind, target, damage, minimumRange = 0) {
    if (e.pendingStrike || e.dead) return;
    const action = zAtk(e);
    e.pendingStrike = {
      at: this.game.time + (action?.hitAt ?? 0.3),
      damage,
      kind,
      target,
      range: Math.max(minimumRange, action?.range || 1.5),
      serial: action?.serial,
      heading: e.mesh.rotation.y,
    };
    e.meleeHoldUntil = this.game.time + (action?.dur || 0.6);
    e.rig.move(0);
  }

  resolveStrike(e) {
    const g = this.game,
      strike = e.pendingStrike,
      pos = e.mesh.position;
    e.pendingStrike = null;
    if (
      !strike ||
      e.dead ||
      (strike.serial != null && strike.serial !== e.rig.attackSerial)
    )
      return;
    const kind = strike.kind || "player";
    const target =
      kind === "caravan"
        ? g.world.caravanNear(pos.x, pos.z)
        : kind === "building"
          ? strike.target
          : kind === "npc"
            ? strike.target?.mesh?.position
            : g.player.pos;
    if (
      !target ||
      strike.target?.dead ||
      strike.target?.removed ||
      (kind === "building" && strike.target.hp <= 0)
    )
      return;
    const dx = target.x - pos.x,
      dz = target.z - pos.z,
      distance = Math.hypot(dx, dz);
    if (distance > strike.range) return;
    if (
      ["player", "npc"].includes(kind) &&
      distance > 0.3 &&
      (dx * Math.sin(strike.heading) + dz * Math.cos(strike.heading)) /
        distance <
        -0.1
    )
      return;
    if (kind === "building") g.damageBuilding(strike.target, strike.damage);
    else if (kind === "caravan" || (kind === "player" && g.driving))
      g.damageCaravan(strike.damage, pos);
    else if (kind === "npc") {
      if (g.survivors.list.includes(strike.target))
        g.survivors.damage(strike.target, strike.damage, e);
      else g.damageEnemy(strike.target, strike.damage, "mutant");
    }
    else if (!g.player.dead) g.player.damage(strike.damage, pos);
    if (e.type === "brute")
      g.fx.dust(
        target.x,
        g.world.height(target.x, target.z) + 0.05,
        target.z,
        9,
      );
  }

  attackBuilding(e, b, dt) {
    const u = e.rig;
    e.mesh.rotation.y = Math.atan2(
      b.x - e.mesh.position.x,
      b.z - e.mesh.position.z,
    );
    if (e.type === "bomber") {
      this.armBurst(e);
      return;
    }
    if (e.atkT <= 0) {
      e.atkT = e.d.hit;
      this.commitStrike(
        e,
        "building",
        b,
        e.d.build,
        1.2 + (u.bodyRadius || 0.4) + 0.65,
      );
    }
    u.move(0);
  }

  kill(e, silent = false) {
    if (e.dead) return;
    e.dead = true;
    e.pendingStrike = null;
    e.burstAt = null;
    e.bar.visible = false;
    e.rig.death();
    if (e.carried) {
      this.game.survivors.drop(e.carried, e.mesh.position);
      e.carried = null;
    }
    if (!silent) {
      SFX.sfxKill();
      this.game.onEnemyKilled(e);
    }
  }

  clear() {
    for (const e of this.list) {
      this.release(e);
    }
    this.list.length = 0;
  }
  release(e) {
    this.game.scene.remove(e.mesh);
    e.bar.children.forEach((m) => m.material.dispose());
    e.rig.dispose();
  }
}
