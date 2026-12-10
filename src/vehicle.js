import * as THREE from "three";
import { clamp, lerp, wrapPI } from "./util.js";

// A truck and two constrained trailers, not a rigid rotating convoy sprite.
// The road transform stays immutable; collision hulls follow the live vehicles.
export class Vehicle {
  constructor(game) {
    this.game = game;
    this.speed = 0;
    this.tank = 45;
    this.maxTank = 60;
    this.gridTimer = 0;
    this.warnT = 0;
    const root = game.caravan;
    root.updateMatrixWorld(true);
    this.bodies = root.userData.vehicles.map((part, i) => {
      const p = part.getWorldPosition(new THREE.Vector3());
      return {
        x: p.x,
        z: p.z,
        y: p.y,
        yaw: root.rotation.y,
        halfWidth: i ? 1.12 : 1.3,
        halfLength: i ? 2.2 : 3.9,
      };
    });
    game.world.vehicleBodies = this.bodies;
  }
  cab() {
    const b = this.bodies[0];
    return new THREE.Vector3(
      b.x - Math.sin(b.yaw) * 1.3,
      b.y + 1,
      b.z - Math.cos(b.yaw) * 1.3,
    );
  }
  near() {
    const p = this.game.player.pos,
      c = this.cab();
    return Math.hypot(p.x - c.x, p.z - c.z) < 4;
  }
  board() {
    const g = this.game;
    if (g.player.dead || !this.near()) return false;
    g.driving = true;
    g.resting = null;
    g.selectBuild(null);
    g._keys.clear();
    g.player.aim = false;
    g.player.model.visible = false;
    g.camp.visible = false;
    for (const s of g.survivors.list)
      if (
        (!s.region || s.region === g.stageType || s.region === "convoy") &&
        !["lost", "snatched"].includes(s.state) &&
        Math.hypot(
          s.mesh.position.x - this.bodies[0].x,
          s.mesh.position.z - this.bodies[0].z,
        ) < 15
      ) {
        s.state = "wagon";
        s.region = "convoy";
        s.mesh.visible = false;
      }
    g.toast("已上车 · WASD 驾驶 · 空格刹车 · E 下车 · R 加油 · Tab 地图");
    return true;
  }
  exit() {
    const g = this.game;
    if (Math.abs(this.speed) > 1) {
      g.toast("先刹停车辆再下车");
      return false;
    }
    const b = this.bodies[0];
    let spot = null;
    for (const side of [-1, 1])
      for (const z of [-1.2, 0, 2]) {
        const x = b.x + Math.cos(b.yaw) * side * 2.15 + Math.sin(b.yaw) * z,
          wz = b.z - Math.sin(b.yaw) * side * 2.15 + Math.cos(b.yaw) * z;
        if (g.world.isClear(x, wz, 0.4) && !g.world.inCaravan(x, wz, 0.4)) {
          spot = { x, z: wz };
          break;
        }
      }
    if (!spot) {
      g.toast("两侧被挡住了，换个位置停车");
      return false;
    }
    g.driving = false;
    g._keys.clear();
    g.player.model.visible = !g.player.firstPerson;
    g.player.teleport(spot.x, spot.z);
    g.player.yaw = b.yaw + Math.PI;
    g.player.snapCamera();
    g.campPos.set(
      b.x + Math.cos(b.yaw) * 5 + Math.sin(b.yaw) * 3,
      0,
      b.z - Math.sin(b.yaw) * 5 + Math.cos(b.yaw) * 3,
    );
    g.campPos.y = g.world.height(g.campPos.x, g.campPos.z);
    g.camp.position.copy(g.campPos);
    g.camp.rotation.y = b.yaw;
    g.camp.visible = true;
    g.lightAnchors.fire.copy(g.campPos);
    g.lightAnchors.beacon
      .copy(g.campPos)
      .add(
        new THREE.Vector3(-2.8, 0, 1.6).applyAxisAngle(
          new THREE.Vector3(0, 1, 0),
          b.yaw,
        ),
      );
    for (const s of g.survivors.list)
      if (s.state === "wagon" && s.region === "convoy") {
        s.state = "camp";
        s.region = g.stageType;
        s.mesh.visible = true;
        s.mesh.position.set(
          g.campPos.x + Math.random() * 2 - 1,
          g.campPos.y,
          g.campPos.z + Math.random() * 2 - 1,
        );
      }
    g.rebuildLights();
    return true;
  }
  refuel() {
    const g = this.game;
    if (Math.abs(this.speed) > 0.5) {
      g.toast("停车后才能加油");
      return;
    }
    if (g.res.gas < 1) {
      g.toast("没有汽油");
      return;
    }
    if (this.tank > this.maxTank - 5) {
      g.toast("油箱已足够满");
      return;
    }
    g.res.gas--;
    this.tank = Math.min(this.maxTank, this.tank + 25);
    g.toast("已加注 25 升汽油");
  }
  blocked(x, z, yaw, halfLength = 3.6) {
    const g = this.game,
      W = g.world;
    for (const lx of [-1.1, 0, 1.1])
      for (const lz of [-halfLength, 0, halfLength - 0.3]) {
        const wx = x + Math.cos(yaw) * lx + Math.sin(yaw) * lz,
          wz = z - Math.sin(yaw) * lx + Math.cos(yaw) * lz;
        if (Math.abs(wx) > 57 || Math.abs(wz) > 57) return true;
        if (W.isWater?.(wx, wz)) return true;
        if (
          Math.abs(W.height(wx + 1, wz) - W.height(wx, wz)) > 0.85 ||
          Math.abs(W.height(wx, wz + 1) - W.height(wx, wz)) > 0.85
        )
          return true;
        for (const c of W.colliders)
          if (Math.hypot(wx - c.x, wz - c.z) < c.r + 0.35) return true;
        for (const b of g.buildings)
          if (
            b.def.block &&
            Math.abs(wx - b.x) < 1.2 &&
            Math.abs(wz - b.z) < 1.2
          )
            return true;
      }
    return false;
  }
  applyTransforms() {
    const g = this.game,
      b = this.bodies[0],
      root = g.caravan;
    root.position.set(b.x, b.y, b.z);
    root.rotation.y = b.yaw;
    root.updateMatrixWorld(true);
    this.bodies.slice(1).forEach((v, i) => {
      const part = root.userData.vehicles[i + 1];
      part.position.copy(root.worldToLocal(new THREE.Vector3(v.x, v.y, v.z)));
      part.rotation.y = wrapPI(v.yaw - b.yaw);
    });
    g.world.caravanPos.set(b.x, b.y, b.z);
    if (g.lightAnchors)
      root.userData.lantern.getWorldPosition(g.lightAnchors.lantern);
  }
  update(dt) {
    const g = this.game,
      b = this.bodies[0];
    this.warnT -= dt;
    const previous = this.bodies.map((v) => ({ ...v }));
    const throttle = (g.key("KeyW") ? 1 : 0) - (g.key("KeyS") ? 1 : 0),
      steer = (g.key("KeyA") ? 1 : 0) - (g.key("KeyD") ? 1 : 0);
    const braking = g.key("Space");
    if (this.tank > 0 && !braking) this.speed += throttle * 3.4 * dt;
    const drag = braking ? 7.5 : throttle ? 0.22 : 1.7;
    this.speed =
      Math.sign(this.speed) * Math.max(0, Math.abs(this.speed) - drag * dt);
    this.speed = clamp(this.speed, -3, 12);
    if (this.tank <= 0) this.speed = lerp(this.speed, 0, Math.min(1, dt * 2));
    const yaw = b.yaw + steer * 0.62 * clamp(this.speed / 4, -1, 1) * dt;
    const x = b.x - Math.sin(yaw) * this.speed * dt,
      z = b.z - Math.cos(yaw) * this.speed * dt;
    if (this.blocked(x, z, yaw)) {
      if (Math.abs(this.speed) > 5)
        g.damageCaravan(
          Math.abs(this.speed) * 1.5,
          new THREE.Vector3(x, b.y, z),
        );
      this.speed = 0;
      if (this.warnT <= 0) {
        g.toast(
          Math.max(Math.abs(x), Math.abs(z)) > 50
            ? "公路通向其他区域，按 Tab 查看迁徙地图"
            : "前方有障碍，转向或倒车",
        );
        this.warnT = 3;
      }
    } else {
      b.x = x;
      b.z = z;
      b.yaw = yaw;
      this.tank = Math.max(0, this.tank - Math.abs(this.speed) * dt * 0.035);
    }
    b.y = g.world.height(b.x, b.z);
    // Each trailer follows its own hitch, allowing bends along a driven path.
    for (let i = 1; i < this.bodies.length; i++) {
      const prev = this.bodies[i - 1],
        t = this.bodies[i],
        rear = i === 1 ? 2.7 : 2.8;
      const hx = prev.x + Math.sin(prev.yaw) * rear,
        hz = prev.z + Math.cos(prev.yaw) * rear;
      const angle = Math.atan2(t.x - hx, t.z - hz),
        limited = prev.yaw + clamp(wrapPI(angle - prev.yaw), -0.85, 0.85);
      t.yaw = limited;
      t.x = hx + Math.sin(limited) * 3.5;
      t.z = hz + Math.cos(limited) * 3.5;
      t.y = g.world.height(t.x, t.z);
    }
    if (this.bodies.slice(1).some((v) => this.blocked(v.x, v.z, v.yaw, 2.2))) {
      this.bodies.forEach((v, i) => Object.assign(v, previous[i]));
      this.speed = 0;
    }
    this.applyTransforms();
    this.noiseT = (this.noiseT || 0) - dt;
    if (this.noiseT <= 0 && Math.abs(this.speed) > 1) {
      this.noiseT = 1;
      g.ecology.noise(b.x, b.z, Math.min(45, 14 + Math.abs(this.speed) * 2));
    }
    const root = g.caravan;
    g.player.pos.set(b.x, b.y, b.z);
    g.player.vel.set(
      -Math.sin(b.yaw) * this.speed,
      0,
      -Math.cos(b.yaw) * this.speed,
    );
    g.player.speedNow = Math.abs(this.speed);
    const camera = g.camera,
      desired = new THREE.Vector3(),
      target = new THREE.Vector3();
    if (g.player.firstPerson) {
      desired
        .set(-0.42, 2.22, -1.22)
        .applyAxisAngle(new THREE.Vector3(0, 1, 0), b.yaw)
        .add(root.position);
      target.set(
        b.x - Math.sin(b.yaw) * 30,
        b.y + 2,
        b.z - Math.cos(b.yaw) * 30,
      );
    } else {
      desired.set(
        b.x + Math.sin(b.yaw) * 12,
        b.y + 6.2,
        b.z + Math.cos(b.yaw) * 12,
      );
      desired.y = Math.max(desired.y, g.world.height(desired.x, desired.z) + 2);
      target.set(
        b.x - Math.sin(b.yaw) * 7,
        b.y + 1.5,
        b.z - Math.cos(b.yaw) * 7,
      );
    }
    camera.position.lerp(desired, Math.min(1, dt * 7));
    camera.lookAt(target);
    g.player.camDir.copy(target).sub(camera.position).normalize();
    root.userData.lantern.getWorldPosition(g.lightAnchors.lantern);
    if ((this.gridTimer -= dt) <= 0) {
      g.updateCaravanGrid();
      this.gridTimer = 0.35;
    }
    if (Math.abs(this.speed) > 3)
      for (const e of g.enemies.list)
        if (
          !e.dead &&
          Math.hypot(e.mesh.position.x - b.x, e.mesh.position.z - b.z) < 3.7
        ) {
          g.damageEnemy(e, Math.abs(this.speed) * 35, "ram");
          this.speed *= 0.97;
        }
  }
}
