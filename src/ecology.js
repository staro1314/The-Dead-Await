import { dist2 } from "./util.js";
import { habitatWeight } from "./monster-profiles.js";

export class Ecology {
  constructor(game) {
    this.game = game;
    this.noises = [];
  }
  noise(x, z, radius = 30) {
    this.noises.push({ x, z, radius, until: this.game.time + 6 });
    if (this.noises.length > 12) this.noises.shift();
  }
  enter(saved) {
    this.noises = [];
    if (saved) return;
    const g = this.game;
    const residents = [
      "walker",
      "runner",
      "brute",
      "bomber",
      "snatcher",
      "skitter",
      "bloom",
    ].filter(
      (type) =>
        habitatWeight(type, g.stageType, "day") ||
        habitatWeight(type, g.stageType, "night"),
    );
    for (const type of residents) {
      const point = this.habitatSpot(type);
      if (point) g.enemies.spawn(type, point.x, point.z, true);
    }
  }
  habitatSpot(type) {
    const world = this.game.world;
    let fallback = null;
    for (let i = 0; i < 24; i++) {
      const p = world.findSpot(24, 54, 3);
      if (!p) continue;
      if (type !== "bloom") return p;
      // A terrestrial host at the water's edge, never on a bridge or in deep water.
      if (
        world.isWater &&
        !world.isWater(p.x, p.z) &&
        [
          [5, 0],
          [-5, 0],
          [0, 5],
          [0, -5],
        ].some(([x, z]) => world.isWater(p.x + x, p.z + z))
      )
        return p;
      fallback = p;
    }
    return type === "bloom" ? null : fallback;
  }
  pickResident(phase = "day") {
    const types = [
      "walker",
      "runner",
      "brute",
      "bomber",
      "snatcher",
      "skitter",
    ];
    const weights = types.map((type) =>
      habitatWeight(type, this.game.stageType, phase),
    );
    let n = Math.random() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < types.length; i++) {
      n -= weights[i];
      if (n < 0) return types[i];
    }
    return "walker";
  }

  evolve(e) {
    if (e.tier >= 2 || e.dead || e.factionId || e.type === "bloom")
      return false;
    const ratio = e.hp / e.maxHp;
    e.tier = (e.tier || 0) + 1;
    e.maxHp *= 1.45;
    e.hp = e.maxHp * Math.max(0.5, ratio);
    e.speed *= 1.12;
    e.rig.setEvolution?.(e.tier);
    e.moltingUntil = this.game.time + 1.2;
    e.rig.once("c_scream", false, 1.3);
    this.game.fx.smoke.emit({
      x: e.mesh.position.x,
      y: e.mesh.position.y + 0.7,
      z: e.mesh.position.z,
      n: 18,
      speed: 1,
      life: 0.9,
      size: 0.14,
      grow: 0.35,
      color: 0x707d63,
    });
    if (!e.rig.setEvolution) {
      e.mesh.scale.multiplyScalar(1.12);
      e.mesh.traverse((o) => {
        if (o.isMesh && o !== e.barFill) o.userData.evolved = true;
      });
    }
    e.hitBox = e.rig.collision
      ? [...e.rig.collision]
      : e.hitBox.map((v) => v * 1.12);
    e.bar.position.y = e.rig.barHeight || e.bar.position.y * 1.12;
    e.feed = 0;
    e.biomass = 0;
    e.hpT = 2;
    this.game.chronicle.record(
      "observed-evolution",
      "现场观察 · 摄食后的蜕变",
      "感染体会吞食倒下的感染体，囊群附近的生长速度更快。蜕变能增加体型、耐久和速度。焚烧尸体或先摧毁囊群，可以压制这种变化。",
    );
    this.game.ui.alert(`${e.d.name} 正在蜕变 · 第 ${e.tier + 1} 阶`);
    return true;
  }
  update(e, dt) {
    const g = this.game,
      p = e.mesh.position;
    if (e.factionId) return g.factions.updateActor(e, dt);
    const profile = e.rig.profile;
    if (!profile) return false;
    const distance = dist2(p.x, p.z, g.player.pos.x, g.player.pos.z);
    const noise = this.noises.find(
      (n) => n.until > g.time && dist2(p.x, p.z, n.x, n.z) < n.radius,
    );
    if (e.moltingUntil > g.time) {
      e.rig.move(0);
      return true;
    }
    const active =
      profile.activity === "all" ||
      profile.activity === g.phase ||
      (profile.activity === "twilight" && ["dusk", "night"].includes(g.phase));
    const provoked = distance < 5 || noise || e.hpT > 0 || e.hp < e.maxHp;
    e.resting = !active && !provoked;
    if (e.resting) {
      e.rig.move(0);
      e.mode = "rest";
      return true;
    }
    if (e.mode === "rest") {
      e.mode = "move";
      e.roam = true;
    }
    if (
      e.type !== "bloom" &&
      distance > profile.detection &&
      !noise &&
      !e.pendingStrike &&
      !e.flee &&
      dist2(p.x, p.z, e.home.x, e.home.z) > profile.territory
    ) {
      e.mode = "hunt";
      e.roam = true;
      e.tgt = { ...e.home };
    }
    if (e.type === "bloom") {
      e.rig.move(0);
      e.pulse = (e.pulse || 0) - dt;
      if (e.pulse <= 0 && e.sporeAt == null) {
        e.pulse = 3.2;
        e.rig.attack();
        e.sporeAt = g.time + 0.8;
      }
      if (e.sporeAt != null && g.time >= e.sporeAt) {
        e.sporeAt = null;
        g.fx.smoke.emit({
          x: p.x,
          y: p.y + 1.2,
          z: p.z,
          n: 36,
          speed: 3.5,
          spread: 1,
          life: 1.1,
          size: 0.18,
          grow: 0.55,
          color: 0x789275,
          drag: 1,
          vel: { y: 0.15 },
        });
        if (
          !g.player.dead &&
          dist2(p.x, p.z, g.player.pos.x, g.player.pos.z) < 7
        )
          g.player.damage(5, p);
        for (const other of g.enemies.list)
          if (
            !other.dead &&
            !other.factionId &&
            other !== e &&
            dist2(p.x, p.z, other.mesh.position.x, other.mesh.position.z) < 8
          )
            other.hp = Math.min(other.maxHp, other.hp + 4);
        if (dist2(p.x, p.z, g.player.pos.x, g.player.pos.z) < 16)
          this.game.chronicle.record(
            "bloom",
            "潮囊寄主 · 孵育节点",
            "水生来源的寄生宿主停留在孵育点，周期释放有毒孢子并滋养附近的感染体。保持距离，用火能更快破坏它。",
          );
      }
      return true;
    }
    e.tier ??= 0;
    e.biomass ??= 0;
    const corpse = g.enemies.list.find(
      (o) =>
        o.dead &&
        !o.consumed &&
        !o.factionId &&
        o.type !== "bloom" &&
        dist2(p.x, p.z, o.mesh.position.x, o.mesh.position.z) < 2.1,
    );
    if (
      corpse &&
      e.burn <= 0 &&
      dist2(p.x, p.z, g.player.pos.x, g.player.pos.z) > 5
    ) {
      if (!e.feed) e.rig.once("feed", false, 1.2);
      e.feed = (e.feed || 0) + dt;
      e.rig.move(0);
      if (e.feed > 1.6) {
        corpse.consumed = true;
        e.biomass += 1;
        e.hp = Math.min(e.maxHp, e.hp + 15);
        e.feed = 0;
        if (e.biomass >= 2) this.evolve(e);
      }
      return true;
    }
    e.feed = 0;
    const colony = g.enemies.list.some(
      (o) =>
        !o.dead &&
        o.type === "bloom" &&
        dist2(p.x, p.z, o.mesh.position.x, o.mesh.position.z) < 8,
    );
    if (colony) {
      e.growth = (e.growth || 0) + dt;
      if (e.growth > 45) {
        this.evolve(e);
        e.growth = 0;
      }
    }
    if (
      e.rig.assetName === "blind-stalker" &&
      dist2(p.x, p.z, g.player.pos.x, g.player.pos.z) < 18
    ) {
      e.roam = false;
      e.mode = "hunt";
      e.tgt = { x: g.player.pos.x, z: g.player.pos.z };
    }
    if (e.type === "skitter") {
      const dp = dist2(p.x, p.z, g.player.pos.x, g.player.pos.z);
      e.leapCd = (e.leapCd || 0) - dt;
      if (e.tier > 0 && dp > 2 && dp < 7 && e.leapCd <= 0) {
        e.leapCd = 6;
        e.lunge = 0.4;
        e.rig.once("leap", false, 1);
      }
      const noise = this.noises.find(
        (n) => n.until > g.time && dist2(p.x, p.z, n.x, n.z) < n.radius,
      );
      if (dp < 19 || noise) {
        e.roam = false;
        e.mode = "hunt";
        e.tgt = dp < 19 ? { x: g.player.pos.x, z: g.player.pos.z } : noise;
      }
      if (dp < 16)
        g.chronicle.record(
          "skitter",
          "裂背兽 · 兽源寄生宿主",
          "最初的宿主以四足追猎，能感知枪声与发动机噪声。摄食和寄主附近的生长会推动异化，成熟后脊柱与前肢重组为直立爪击形态。驾驶逃离时，别把猎食者引回据点。",
        );
    } else if (e.roam) {
      const noise = this.noises.find(
        (n) => n.until > g.time && dist2(p.x, p.z, n.x, n.z) < n.radius,
      );
      if (noise) {
        e.roam = false;
        e.mode = "hunt";
        e.tgt = noise;
      }
    }
    const prey = g.enemies.list.find(
      (o) =>
        !o.dead &&
        o.factionId &&
        dist2(p.x, p.z, o.mesh.position.x, o.mesh.position.z) < 8,
    );
    if (prey && dist2(p.x, p.z, g.player.pos.x, g.player.pos.z) > 3) {
      e.roam = false;
      e.mode = "hunt";
      e.tgt = { x: prey.mesh.position.x, z: prey.mesh.position.z };
      if (dist2(p.x, p.z, e.tgt.x, e.tgt.z) < 1.6 && e.atkT <= 0) {
        e.atkT = e.d.hit;
        g.enemies.commitStrike(e, "npc", prey, e.d.dmg);
      }
    }
    return false;
  }
}
