import * as THREE from "three";
import { Rig } from "./characters.js";
import { V3, clamp, lerp } from "./util.js";

// 第三人称玩家：WASD 相对镜头方向移动，鼠标控制朝向，左键射击，右键瞄准
export class Player {
  constructor(game, charId = "lis") {
    this.game = game;
    this.rig = new Rig(charId, { armed: true });
    this.model = this.rig.root;
    this.standingScale = this.model.scale.clone();
    game.scene.add(this.model);
    this.firstPerson = false;
    this.zoom = 2.8;
    this.bob = 0;
    this.sprintAim = 1;
    this.pos = V3();
    this.vel = V3();
    this.yaw = 0;
    this.pitch = 0.05;
    this.maxHp = 100;
    this.hp = 100;
    this.mag = 30;
    this.ammo = 30;
    this.reserve = 120;
    this.reload = 0;
    this.fireCd = 0;
    this.lastHit = -99;
    this.time = 0;
    this.aim = false;
    this.shake = 0;
    this.recoil = 0;
    this.dead = false;
    this.deadT = 0;
    this.phase = 0;
    this.speedNow = 0;
    this.camPos = V3();
    this.camDir = V3(0, 0, 1);
    this.fov = 62;
    this.spread = 0;
    this.crouching = false;
    this.grounded = true;
    this.jumpVelocity = 0;
    this.spaceWasDown = false;
  }

  get magSize() {
    return 30 + this.game.upg.reload * 6;
  }
  get eye() {
    if (!this.firstPerson)
      return V3(this.pos.x, this.pos.y + (this.crouching ? 1.08 : 1.56), this.pos.z);
    // 第一人称：机位放在持枪一侧的肩后，枪身落在画面右下
    return V3(
      this.pos.x - Math.cos(this.yaw) * 0.17,
      this.pos.y + (this.crouching ? 1.08 : 1.59),
      this.pos.z + Math.sin(this.yaw) * 0.17,
    );
  }
  setView(fp) {
    this.firstPerson = fp;
    this.model.visible = !fp;
    this.rig.setFirstPerson(fp);
    this.snapCamera();
  }
  fire() {
    this.rig.shoot();
  }

  look(dx, dy) {
    const k = 0.0021 * (this.aim ? 0.55 : 1);
    this.yaw -= dx * k;
    this.pitch = clamp(this.pitch - dy * k, -1.15, 1.3);
  }
  teleport(x, z) {
    this.pos.set(x, this.game.world.height(x, z), z);
    this.vel.set(0, 0, 0);
  }

  dir() {
    const c = Math.cos(this.pitch);
    return V3(
      Math.sin(this.yaw) * c,
      Math.sin(this.pitch),
      Math.cos(this.yaw) * c,
    );
  }

  update(dt) {
    const g = this.game,
      W = g.world;
    this.time += dt;
    if (this.dead) {
      this.deadT += dt;
      if (this.deadT > 5) this.respawn();
      this.updateCamera(dt);
      return;
    }
    // —— 移动 ——
    let mx = 0,
      mz = 0;
    if (g.key("KeyW")) mz += 1;
    if (g.key("KeyS")) mz -= 1;
    if (g.key("KeyD")) mx += 1;
    if (g.key("KeyA")) mx -= 1;
    const condition=g.survival?.state;
    const sprint = (g.key("ShiftLeft") || g.key("ShiftRight")) && !condition?.exhausted;
    this.crouching = g.key("KeyC");
    this.model.scale.copy(this.standingScale);
    if(this.rig.appearance)this.rig.setCrouch(this.crouching);
    else if (this.crouching) this.model.scale.y *= 0.78;
    const inputLength = Math.hypot(mx, mz);
    if (inputLength > 1) {
      mx /= inputLength;
      mz /= inputLength;
    }
    const agile = 1 + 0.1 * g.upg.agile;
    const speed =
      (this.crouching
        ? 2.4
        : this.aim
          ? 3.2
          : sprint && mz > 0
            ? 10.2
            : 6.2) * agile;
    const sy = Math.sin(this.yaw),
      cy = Math.cos(this.yaw);
    const tx = (sy * mz - cy * mx) * speed,
      tz = (cy * mz + sy * mx) * speed;
    const k = Math.min(1, dt * 15);
    this.vel.x = lerp(this.vel.x, tx, k);
    this.vel.z = lerp(this.vel.z, tz, k);
    const nx = this.pos.x + this.vel.x * dt,
      nz = this.pos.z + this.vel.z * dt;
    const r = g.resolveCollisions(nx, nz, 0.36, null);
    this.pos.x = r.x;
    this.pos.z = r.z;
    if (r.blocked) {
      this.vel.multiplyScalar(0.4);
    }
    const ground = W.height(this.pos.x, this.pos.z);
    const spaceDown = g.key("Space");
    if (spaceDown && !this.spaceWasDown && this.grounded && !this.crouching) {
      this.jumpVelocity = 7.8;
      this.grounded = false;
    }
    this.spaceWasDown = spaceDown;
    if (!this.grounded) {
      this.jumpVelocity -= 22 * dt;
      this.pos.y += this.jumpVelocity * dt;
      if (this.pos.y <= ground) {
        this.pos.y = ground;
        this.jumpVelocity = 0;
        this.grounded = true;
      }
    } else this.pos.y = ground;
    this.speedNow = Math.hypot(this.vel.x, this.vel.z);

    // —— 模型与动画 ——
    this.model.position.copy(this.pos);
    this.model.rotation.y = this.yaw;
    const mv = clamp(this.speedNow / 5.1, 0, 1.4);
    this.rig.move(this.speedNow);
    this.rig.setAim(this.pitch, this.aim ? 1 : 0.35);
    this.bob += dt * this.speedNow * (sprint ? 1.9 : 2.6);
    this.spread = lerp(
      this.spread,
      this.crouching ? 0.0025 : this.aim ? 0.003 : 0.011 + mv * 0.012,
      Math.min(1, dt * 8),
    );

    // —— 恢复 ——
    if (this.time - this.lastHit > 6 && this.hp < this.maxHp &&
        !(g.survival?.state.hungerDays || g.survival?.state.thirstDays))
      this.hp = Math.min(
        this.maxHp,
        this.hp + (g.survivors.has("medic") ? 5 : 2.4) * dt,
      );
    this.fireCd -= dt;
    if (this.reload > 0) {
      this.reload -= dt;
      if (this.reload <= 0) {
        const rounds = Math.min(this.magSize - this.ammo, this.reserve);
        this.ammo += rounds;
        this.reserve -= rounds;
      }
    } else if (this.wasReloading) {
      this.wasReloading = false;
    }
    if (this.reload > 0 && !this.wasReloading) {
      this.wasReloading = true;
      this.rig.once("reload", false, 2.08 / this.reload);
    }

    this.updateCamera(dt);
  }

  updateCamera(dt, snap = false) {
    const cam = this.game.camera,
      W = this.game.world;
    this.recoil = Math.max(0, this.recoil - dt * 6);
    this.shake = Math.max(0, this.shake - dt * 3.5);
    const pitch = this.pitch + this.recoil * 0.035;
    const c = Math.cos(pitch),
      d = V3(Math.sin(this.yaw) * c, Math.sin(pitch), Math.cos(this.yaw) * c);
    this.camDir.copy(d);
    if (this.firstPerson) {
      this.updateCameraFP(dt, d, snap);
      return;
    }
    const dist = this.aim ? 1.15 : this.zoom,
      side = this.aim ? 0.5 : 0.55;
    const eye = this.eye;
    const right = V3(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
    // Sweep the entire eye-to-camera segment. An endpoint outside a monster
    // can still look through its torso when it attacks from behind.
    let dd = dist;
    for (let sample = 0.15; sample <= dist; sample += 0.15) {
      const point = V3()
        .copy(eye)
        .addScaledVector(d, -sample)
        .addScaledVector(right, side)
        .add(V3(0, 0.18, 0));
      if (this.game.cameraBlocked(point)) {
        dd = Math.max(0.15, sample - 0.25);
        break;
      }
    }
    const target = V3()
      .copy(eye)
      .addScaledVector(d, -dd)
      .addScaledVector(right, side)
      .add(V3(0, 0.18, 0));
    // 镜头不入地
    const gh = W.height(target.x, target.z) + 0.35;
    if (target.y < gh) target.y = gh;
    if (snap || dd < dist - 0.1) this.camPos.copy(target);
    this.model.visible = dd > 0.75;
    const k = this.dead ? Math.min(1, dt * 2) : Math.min(1, dt * 16);
    this.camPos.lerp(target, k);
    const sh = this.shake * this.shake * 0.35;
    cam.position.set(
      this.camPos.x + (Math.random() - 0.5) * sh,
      this.camPos.y + (Math.random() - 0.5) * sh,
      this.camPos.z + (Math.random() - 0.5) * sh,
    );
    cam.lookAt(
      V3().copy(eye).addScaledVector(d, 24).addScaledVector(right, side),
    );
    const wantFov = this.aim ? 38 : 58;
    this.fov = lerp(this.fov, wantFov, Math.min(1, dt * 10));
    if (Math.abs(cam.fov - this.fov) > 0.05) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
  }
  updateCameraFP(dt, d, snap) {
    const cam = this.game.camera;
    if (snap) this.camPos.copy(this.eye);
    this.camPos.lerp(this.eye, Math.min(1, dt * 30));
    const bob =
      this.speedNow > 0.3
        ? Math.sin(this.bob) * 0.012 * Math.min(1, this.speedNow / 5)
        : 0;
    const sh = this.shake * this.shake * 0.12;
    cam.position.set(
      this.camPos.x + (Math.random() - 0.5) * sh,
      this.camPos.y + bob + (Math.random() - 0.5) * sh,
      this.camPos.z + (Math.random() - 0.5) * sh,
    );
    const right = V3(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
    cam.up.set(0, 1, 0);
    cam.lookAt(V3().copy(cam.position).add(d).addScaledVector(right, -0.1));
    const wantFov = this.aim ? 38 : 72;
    this.fov = lerp(this.fov, wantFov, Math.min(1, dt * 10));
    if (Math.abs(cam.fov - this.fov) > 0.05) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
  }
  addShake(a) {
    this.shake = Math.min(1.2, this.shake + a);
  }

  muzzleWorld() {
    if (this.firstPerson && this.game.combatFX)
      return this.game.combatFX.weapon.muzzleWorld();
    return this.rig.muzzle();
  }

  damage(amt, from) {
    if (this.dead || this.game.phase === "menu") return;
    this.hp -= amt;
    this.lastHit = this.time;
    this.addShake(0.5);
    this.game.ui.hurt(amt);
    this.rig.hit();
    if (this.hp <= 0) {
      this.hp = 0;
      this.dead = true;
      this.deadT = 0;
      this.rig.death();
      this.game.onPlayerDown();
    }
  }
  respawn() {
    this.dead = false;
    this.hp = 70;
    this.reload = 0;
    this.rig.reset();
    this.rig.setFirstPerson(this.firstPerson);
    const c = this.game.campPos;
    this.teleport(c.x + 2.5, c.z + 2.5);
    this.snapCamera();
  }
  snapCamera() {
    this.updateCamera(0, true);
  }
}
