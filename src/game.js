import { EnvironmentUse, USE_RULES } from "./environment-use.js";
import { SurvivalSystem } from "./survival-system.js";
import * as THREE from "three";
import {
  World,
  STAGE_TYPES,
  GN,
  GMIN,
  CELL,
  MAP_R,
  cellOf,
  cellCenter,
} from "./world.js";
import { FlowField } from "./pathfind.js";
import { Player } from "./player.js";
import { Enemies, ENEMY } from "./enemies.js";
import { Survivors } from "./survivors.js";
import { Ecology } from "./ecology.js";
import { habitatWeight } from "./monster-profiles.js";
import { Factions } from "./factions.js";
import { Chronicle } from "./chronicle.js";
import {
  makeCaravan,
  makeCamp,
  makeBuilding,
  makePickup,
  makeRescueSpot,
} from "./models.js";
import { Rig } from "./characters.js";
import {
  V3,
  G,
  M,
  put,
  clamp,
  lerp,
  rand,
  pick,
  dist2,
  dirName,
} from "./util.js";
import * as SFX from "./audio.js";
import { Vehicle } from "./vehicle.js";
import { captureRegion, saveRun, readSave } from "./expedition.js";

const idx = (i, j) => j * GN + i;
export const BUILD = {
  farm: {
    name: "种植箱",
    cost: 24,
    hp: 150,
    block: false,
    h: 0.6,
    desc: "每日消耗 1 份水生产 3 份口粮，储量上限 12；靠近按 E 采收",
  },
  collector: {
    name: "集水器",
    cost: 20,
    hp: 180,
    block: true,
    h: 1.6,
    desc: "每日收集 4 份水，储量上限 12；靠近按 E 取水。12 米内可供给种植箱",
  },
  stock: {
    name: "物资箱",
    cost: 18,
    hp: 250,
    block: true,
    h: 1,
    desc: "在此处存放物资，迁徙离开后仍会保留",
  },
  bench: {
    name: "工作台",
    cost: 26,
    hp: 200,
    block: true,
    h: 1.2,
    desc: "在据点进行武器与车队改装",
  },
  bed: {
    name: "折叠床",
    cost: 14,
    hp: 120,
    block: false,
    h: 0.5,
    desc: "附近没有敌人时，可停留休息恢复生命",
  },
  wall: {
    name: "隔离墙",
    cost: 8,
    hp: 300,
    block: true,
    h: 1.7,
    desc: "阻挡通行，尸群会绕路或砸墙",
  },
  spike: {
    name: "地刺",
    cost: 10,
    hp: 150,
    block: false,
    h: 0.3,
    desc: "踩上去减速并持续掉血，会磨损",
  },
  turret: {
    name: "机枪塔",
    cost: 28,
    hp: 240,
    block: true,
    h: 1.8,
    desc: "自动射击；优先消耗附近物资箱的弹药，其次消耗随身备弹",
  },
  fire: {
    name: "火盆",
    cost: 6,
    hp: 90,
    block: false,
    h: 0.8,
    light: 8,
    desc: "照明：光照下的敌人受伤 +50%",
  },
  light: {
    name: "探照灯",
    cost: 22,
    hp: 150,
    block: true,
    h: 3.2,
    light: 13,
    desc: "大范围照明，灯头可被攻击",
  },
  mine: {
    name: "地雷",
    cost: 12,
    hp: 1,
    block: false,
    h: 0.1,
    desc: "敌人靠近即爆炸",
  },
};
export const UPGRADES = [
  { id: "dmg", name: "强化弹药", desc: "你的步枪伤害 +25%", max: 3 },
  { id: "reload", name: "快速供弹", desc: "弹匣 +6，装填更快", max: 3 },
  { id: "turret", name: "稳固枪架", desc: "机枪塔伤害与射速 +20%", max: 3 },
  { id: "hull", name: "加固车架", desc: "车队耐久上限 +150 并修复", max: 3 },
  { id: "light", name: "强光灯芯", desc: "探照灯与照明弹范围 +40%", max: 3 },
  { id: "agile", name: "轻装疾行", desc: "移动速度 +10%", max: 2 },
];

export class Game {
  constructor(app) {
    this.scene = app.scene;
    this.camera = app.camera;
    this.fx = app.fx;
    this.ui = app.ui;
    this._keys = new Set();
    this.flow = new FlowField();
    this.charId = app.charId || "lis";
    this.player = new Player(this, this.charId);
    this.survivors = new Survivors(this);
    this.enemies = new Enemies(this);
    this.ecology = new Ecology(this);
    this.factions = new Factions(this);
    this.chronicle = new Chronicle(this);
    this.phase = "menu";
    this.paused = false;
    this.time = 0;
    this.buildings = [];
    this.buildGrid = new Array(GN * GN).fill(null);
    this.pickups = [];
    this.rescues = [];
    this.fires = [];
    this.flares = [];
    this.throws = [];
    this.caravanCells = new Set();
    this.goals = [];
    this.day = 1;
    this.res = { scrap: 60, gas: 2, parts: 0, food: 10, water: 10 };
    this.upg = { dmg: 0, reload: 0, turret: 0, hull: 0, light: 0, agile: 0 };
    this.caravanMax = 600;
    this.caravanHp = 600;
    this.nightMul = 1;
    this.stats = { kills: 0, saved: 0, lost: [], built: 0 };
    this.nightKills = 0;
    this.buildSel = null;
    this.turretSfxT = 0;
    this.caravanSfxT = 0;
    this.interactCd = 0;
    this.downCount = 0;
    // 建造预览
    this.ghost = new THREE.Group();
    this.ghost.visible = false;
    this.scene.add(this.ghost);
    this.ghostTile = new THREE.Mesh(
      G("box", 1.9, 0.06, 1.9),
      new THREE.MeshBasicMaterial({
        color: 0x7dff9b,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      }),
    );
    this.ghost.add(this.ghostTile);
    this.ghostRing = new THREE.Mesh(
      G("torus", 1, 0.03),
      new THREE.MeshBasicMaterial({
        color: 0x7dff9b,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
      }),
    );
    this.ghostRing.rotation.x = -Math.PI / 2;
    this.ghostRing.position.y = 0.08;
    this.ghost.add(this.ghostRing);
    this.aim = V3();
    this.driving = false;
    this.regions = {};
    this.survival = new SurvivalSystem(this);
  }

  key(c) {
    return this._keys.has(c);
  }
  setKey(c, down) {
    if (down) this._keys.add(c);
    else this._keys.delete(c);
  }
  toast(m) {
    this.ui.toast(m);
  }

  // ================= 关卡 =================
  startRun(charId = this.charId) {
    SFX.cancelReloadSounds();
    this.regions = {};
    this.survival = new SurvivalSystem(this);
    this.destination = null;
    this.crewOrder = "camp";
    this._newRun = true;
    // 每局重建玩家，避免上一局的倒地、弹药和动画状态流入新局。
    this.scene.remove(this.player.model);
    this.player.rig.dispose();
    this.charId = charId;
    this.player = new Player(this, charId);
    this._keys.clear();
    this.time = 0;
    this.downCount = 0;
    this.interactCd = this.turretSfxT = this.caravanSfxT = 0;
    // 重置幸存者
    for (const s of this.survivors.list) {
      this.scene.remove(s.mesh);
      s.rig.dispose();
    }
    this.stageType = "outskirts";
    this.survivors = new Survivors(this);
    this.day = 1;
    this.res = { scrap: 60, gas: 2, parts: 0, food: 10, water: 10 };
    this.upg = { dmg: 0, reload: 0, turret: 0, hull: 0, light: 0, agile: 0 };
    this.caravanMax = 600;
    this.caravanHp = 600;
    this.nightMul = 1;
    this.stats = { kills: 0, saved: 0, lost: [], built: 0 };
    this.factions.reset();
    this.chronicle.reset();
    this.loadStage("outskirts");
    this.startDay();
  }

  loadStage(type) {
    if (!this._newRun) captureRegion(this);
    this._newRun = false;
    const saved = this.regions[type];
    this._restoringRegion = saved;
    this.driving = false;
    const S = this.scene;
    this.vehicle?.dispose?.();
    if (this.world) this.world.dispose();
    if (this.caravan) {
      S.remove(this.caravan);
      this.caravan.userData.dispose?.();
    }
    if (this.camp) {
      S.remove(this.camp);
      this.camp.userData.dispose?.();
    }
    for (const b of this.buildings) {
      S.remove(b.mesh);
      if (b.bar) S.remove(b.bar);
    }
    this.buildings.length = 0;
    this.buildGrid.fill(null);
    for (const p of this.pickups) S.remove(p.mesh);
    for (const r of this.rescues) {
      S.remove(r.group);
      r.rig?.dispose();
    }
    for (const t of this.throws) S.remove(t.mesh);
    this.clearGroundEffects();
    this.pickups.length = 0;
    this.rescues.length = 0;
    this.throws.length = 0;
    this.enemies.clear();
    this.fx.clear();
    this.combatFX?.clear();
    this.selectBuild(null);
    this.stageType = type;
    this.world = new World(S, type, saved?.seed ?? (Math.random() * 1e9) | 0);
    const W = this.world;
    // 车队与营地
    this.caravan = makeCaravan();
    this.caravan.position.copy(W.caravanPos);
    this.caravan.rotation.y = W.roadA;
    S.add(this.caravan);
    const dir = { x: W.sA, z: W.cA },
      per = { x: W.cA, z: -W.sA };
    this.campPos = V3(
      W.caravanPos.x + dir.x * 3.6 + per.x * 5.0,
      0,
      W.caravanPos.z + dir.z * 3.6 + per.z * 5.0,
    );
    this.campPos.y = W.height(this.campPos.x, this.campPos.z);
    this.camp = makeCamp();
    this.camp.position.copy(this.campPos);
    this.camp.rotation.y = W.roadA;
    S.add(this.camp);
    this.vehicle = new Vehicle(this);
    const beaconOff = new THREE.Vector3(-2.8, 0, 1.6).applyAxisAngle(
      V3(0, 1, 0),
      W.roadA,
    );
    this.caravan.updateMatrixWorld(true);
    const lanternPos = this.caravan.userData.lantern.getWorldPosition(V3());
    this.lightAnchors = {
      fire: this.campPos.clone(),
      beacon: this.campPos.clone().add(beaconOff),
      lantern: lanternPos,
    };
    // 网格目标：车队占用的格 + 其相邻可通行格
    this.caravanCells.clear();
    this.goals.length = 0;
    for (let j = 0; j < GN; j++)
      for (let i = 0; i < GN; i++) {
        const [cx, cz] = cellCenter(i, j);
        if (W.inCaravan(cx, cz)) this.caravanCells.add(idx(i, j));
      }
    for (const c of this.caravanCells) {
      const i = c % GN,
        j = (c / GN) | 0;
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const ni = i + di,
            nj = j + dj;
          if (ni < 0 || nj < 0 || ni >= GN || nj >= GN) continue;
          const k = idx(ni, nj);
          if (!this.caravanCells.has(k) && !this.goals.includes(k))
            this.goals.push(k);
        }
    }
    this.rebuildFlow();
    this.rebuildLights();
    // 玩家出生在篝火旁，面向车队
    this.player.teleport(
      this.campPos.x + per.x * 2.6 + dir.x * 3.2,
      this.campPos.z + per.z * 2.6 + dir.z * 3.2,
    );
    this.player.yaw = Math.atan2(-per.x, -per.z);
    this.player.snapCamera();
    this.spawnPickups();
    this.spawnRescues();
    if (saved)
      for (const data of saved.buildings) {
        if(data.hp<=0)continue;
        const b = this.place(data.type, data.i, data.j);
        b.hp = data.hp;
        b.maxHp = data.maxHp;
        b.stock = data.stock || b.stock;
      }
    this._restoringRegion = null;
    this.survivors.gather();
    if (saved)
      for (const data of saved.enemies || []) {
        const e = this.enemies.spawn(
          data.type,
          data.x,
          data.z,
          data.roam,
          data.tier || 0,
        );
        e.hp = data.hp;
        e.maxHp = data.maxHp;
        e.biomass = data.biomass || 0;
        e.growth = data.growth || 0;
        e.home = data.home || e.home;
        e.factionId = data.factionId;
        e.neutral = !!data.neutral;
        e.rounds = data.rounds ?? 12;
        e.warning = data.warning || 0;
        e.stolen = data.stolen || 0;
        e.flee = data.flee || null;
        if (data.carried) {
          const s = this.survivors.byId(data.carried);
          if (s && s.state !== "lost") {
            e.carried = s;
            e.flee = data.flee;
            e.mode = "flee";
            s.state = "snatched";
            s.region = type;
            s.mesh.visible = true;
          }
        }
      }
    this.factions.enter((saved?.systemsVersion||0)>=2);
    this.ecology.enter((saved?.systemsVersion||0)>=2);
    this.chronicle.enter();
    this.worldUse = new EnvironmentUse(this,saved?.environment);
  }

  // 火焰与照明弹持有池化光源；清空列表前必须归还，并移除弹体。
  clearGroundEffects() {
    for (const f of this.fires) this.fx.lights.release(f.light);
    for (const f of this.flares) {
      this.fx.lights.release(f.light);
      this.scene.remove(f.mesh);
    }
    this.fires.length = 0;
    this.flares.length = 0;
  }

  rebuildFlow() {
    const W = this.world;
    this.flow.compute((i, j) => {
      if (W.solid[idx(i, j)]) return Infinity;
      if (this.caravanCells.has(idx(i, j))) return Infinity;
      const b = this.buildGrid[idx(i, j)];
      if (!b) return 10;
      if (b.type === "spike") return 15;
      if (b.type === "wall") return 12 + b.hp * 0.22;
      return 70;
    }, this.goals);
  }
  updateCaravanGrid() {
    this.caravanCells.clear();
    this.goals.length = 0;
    const W = this.world,
      goals = new Set();
    for (let j = 0; j < GN; j++)
      for (let i = 0; i < GN; i++) {
        const [x, z] = cellCenter(i, j);
        if (W.inCaravan(x, z)) this.caravanCells.add(idx(i, j));
      }
    for (const k of this.caravanCells) {
      const i = k % GN,
        j = Math.floor(k / GN);
      for (const [di, dj] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const ni = i + di,
          nj = j + dj,
          n = idx(ni, nj);
        if (
          ni >= 0 &&
          nj >= 0 &&
          ni < GN &&
          nj < GN &&
          !this.caravanCells.has(n)
        )
          goals.add(n);
      }
    }
    this.goals = [...goals];
    this.rebuildFlow();
    this.rebuildLights();
  }
  rebuildLights() {
    this.staticLights = [
      { x: this.lightAnchors.fire.x, z: this.lightAnchors.fire.z, r: 8 },
      { x: this.lightAnchors.lantern.x, z: this.lightAnchors.lantern.z, r: 12 },
    ];
    for (const b of this.buildings)
      if (b.def.light)
        this.staticLights.push({
          x: b.x,
          z: b.z,
          r: b.def.light * (b.type === "light" ? 1 + 0.4 * this.upg.light : 1),
        });
  }
  isLit(x, z) {
    for (const l of this.staticLights)
      if (dist2(x, z, l.x, l.z) < l.r) return true;
    for (const f of this.fires)
      if (dist2(x, z, f.x, f.z) < f.r + 2) return true;
    for (const f of this.flares)
      if (
        dist2(x, z, f.mesh.position.x, f.mesh.position.z) <
        12 * (1 + 0.4 * this.upg.light)
      )
        return true;
    return false;
  }

  spawnPickups() {
    const W = this.world,
      cfg = W.cfg,
      spots = [...W.lootSpots];
    const takeSpot = () => {
      if (!spots.length) return null;
      const s = spots.splice(Math.floor(Math.random() * spots.length), 1)[0];
      return W.isClear(s.x, s.z, 0.5) ? s : null;
    };
    const add = (type, p, amt) => {
      const mesh = makePickup(type);
      mesh.position.set(p.x, W.height(p.x, p.z), p.z);
      mesh.rotation.y = rand(0, 6.28);
      this.scene.add(mesh);
      this.pickups.push({ type, mesh, x: p.x, z: p.z, amount: amt });
    };
    if (this._restoringRegion) {
      for (const p of this._restoringRegion.pickups) add(p.type, p, p.amount);
      return;
    }
    for (let k = 0; k < 3; k++) {
      const p = W.findSpot(18, 54, 3.6);
      if (p) add("ammo", p, 30);
    }
    for (const type of ["food", "water"])
      for (let k = 0; k < 2; k++) {
        const p = W.findSpot(18, 48, 4);
        if (p) add(type, p, 3);
      }
    for (let k = 0; k < 1 + (cfg.parts || 0); k++) {
      const s = takeSpot();
      const p = s
        ? { x: s.x + rand(-1, 1), z: s.z + rand(-1, 1) }
        : W.findSpot(22, 56, 3.6);
      if (p) add("parts", p, 1);
    }
    for (let k = 0; k < 2 + (cfg.gas || 0); k++) {
      const s = Math.random() < 0.5 ? takeSpot() : null;
      const p = s
        ? { x: s.x + rand(-1, 1), z: s.z + rand(-1, 1) }
        : W.findSpot(16, 54, 3.6);
      if (p) add("gas", p, 1);
    }
    for (let k = 0; k < 9 + (cfg.scrap || 0); k++) {
      const p = W.findSpot(14, 56, 3.6);
      if (p) add("scrap", p, Math.round(rand(6, 11)));
    }
  }

  spawnRescues() {
    if (this._restoringRegion) {
      for (const r of this._restoringRegion.rescues) this.addRescue(r.def, r);
      return;
    }
    const W = this.world,
      n = W.cfg.rescues;
    const spots = W.lootSpots
      .filter((s) => W.isClear(s.x + 2, s.z + 2, 0.6))
      .sort(() => Math.random() - 0.5);
    for (let k = 0; k < n; k++) {
      if (this.enemies.list.filter((e) => !e.dead).length >= 46) break;
      const def = this.survivors.takeNext();
      if (!def) break;
      const near = spots[k]
        ? { x: spots[k].x + 2.4, z: spots[k].z + 2.2 }
        : W.findSpot(26, 58, 3.6, 80);
      if (!near || !W.isClear(near.x, near.z, 1)) continue;
      this.addRescue(def, near);
    }
  }
  addRescue(def, near) {
    const W = this.world;
    const rig = new Rig(
      ["lis", "sam", "matt", "shaun"][
        [...def.id].reduce((a, c) => a + c.charCodeAt(0), 0) % 4
      ],
    );
    rig.pose("sit");
    const sm = rig.root;
    const group = makeRescueSpot(sm);
    group.position.set(near.x, W.height(near.x, near.z), near.z);
    group.rotation.y = rand(0, 6.28);
    this.scene.add(group);
    this.rescues.push({
      x: near.x,
      z: near.z,
      group,
      def,
      sm,
      rig,
      rescued: false,
    });
  }

  // ================= 阶段 =================
  startDay(short = false) {
    this.phase = "day";
    this.phaseDur = this.timeLeft = short
      ? 1800
      : 3600 + (this.survivors.has("guide") ? 20 : 0);
    this.dayShort = short;
    this.ui.banner(`第 ${this.day} 天 · ${this.world.cfg.name}`, "");
    this.ui.sub(
      short
        ? "原地休整：趁黄昏前再搜刮一轮"
        : "搜集物资建立据点，或靠近驾驶室按 E 驾驶车队继续探索",
    );
    SFX.stopAmbient();
    if (!this.driving) this.survivors.gather();
    // 白天游荡者
    const n = 2 + Math.min(6, this.day);
    for (let k = 0; k < n; k++) {
      const p = this.world.findSpot(34, 58, 3.6, 40);
      if (p)
        this.enemies.spawn(this.ecology.pickResident("day"), p.x, p.z, true);
    }
    if (this.rescues.length)
      setTimeout(
        () => this.ui.alert("附近有人被困——跟着罗盘上的蓝色标记去救他们"),
        3500,
      );
  }
  startDusk() {
    this.phase = "dusk";
    this.phaseDur = this.timeLeft = 300;
    this.ui.banner("夜幕降临", "danger");
    this.ui.sub("他们来了。守住车队，直到天亮");
    SFX.sfxWave(true);
    SFX.startAmbient(true);
    this.survivors.hide();
  }
  startNight() {
    this.phase = "night";
    this.phaseDur = this.timeLeft = 1800;
    this.spawnT = 2.5;
    this.nightSpawned = 0;
    this.nightBudget = Math.min(80,24+this.day*4);
    this.surges = [false, false];
    this.surgeWarn = null;
    this.snatched = false;
    this.nightKills = 0;
  }
  onDawn() {
    this.phase = "dawn";
    for (const e of this.enemies.list) {
      if (e.dead || e.factionId || e.type === "bloom" || e.flee) continue;
      e.roam = true;
      e.home = { x: e.mesh.position.x, z: e.mesh.position.z };
      e.mode = "move";
      e.pathT = 0;
      e.tgt = null;
    }
    this.clearGroundEffects();
    SFX.sfxLevelUp();
    SFX.stopAmbient();
    this.day++;
    this.produceBaseSupplies();
    this.survival.settleDay();
    this.startDay();
    this.toast("天亮了：可继续探索、建设或驾驶迁徙。改装在车上或工作台进行");
    this.saveRun();
    return;
  }
  travel(type, free = false, transit = null) {
    if(this.vehicle.active?.isBoat&&!['river','harbor','coast','rest'].includes(type)){this.toast("小艇只能驶往河岸、港区或海岸航道");return false;}
    if (
      type !== "rest" &&
      (!STAGE_TYPES[type] ||
        (!transit && this.res.gas < STAGE_TYPES[type].fuel))
    ) {
      this.toast("汽油不足，无法迁徙");
      return false;
    }
    if (free && !this.driving) {
      this.toast("先上车，再选择迁徙目的地");
      return false;
    }
    const phase = this.phase,
      left = this.timeLeft,
      tank = this.vehicle.tank,
      activeVehicleId =
        transit?.vehicleId || this.vehicle.active?.id || "convoy",
      fleetState =
        transit?.fleetState ||
        this.vehicle.fleet.map((vehicle) => ({
          id: vehicle.id,
          tank: vehicle.tank,
          speed: vehicle.speed,
          driverId: vehicle.driver?.def.id || null,
        })),
      escortDriverId =
        transit?.driverId || this.vehicle.escort?.driver?.def.id || null,
      escortVehicleId =
        transit?.escortVehicleId || this.vehicle.escort?.id || null,
      carried = new Set(
        this.survivors.list.filter(
          (s) =>
            s.region === "convoy" &&
            ["wagon", "driver"].includes(s.state),
        ),
      );
    const travelBody =
      this.vehicle.active?.bodies[0] || this.vehicle.bodies[0];
    for (const s of this.survivors.list)
      if (
        s.state !== "lost" &&
        s.region === this.stageType &&
        s.state !== "snatched" &&
        s.state !== "down" &&
        dist2(
          s.mesh.position.x,
          s.mesh.position.z,
          travelBody.x,
          travelBody.z,
        ) < 15
      ) {
        s.region = "convoy";
        s.state = "wagon";
        carried.add(s);
      }
    if (type === "rest") {
      this.nightMul *= 1.35;
      this.res.scrap += 24;
    } else {
      if (!transit) this.res.gas -= STAGE_TYPES[type].fuel;
      this.loadStage(type);
    }
    if (!transit) this.vehicle.tank = tank;
    if (free) {
      this.phase = phase;
      this.timeLeft = left;
      if(transit) {
        if(transit.vehicleId==="skiff")this.vehicle.setWaterEntry(transit);
        else this.vehicle.setRoadEntry(transit);
      } else {
        this.vehicle.active =
          this.vehicle.fleet.find((v) => v.id === activeVehicleId) ||
          this.vehicle.primary;
        this.vehicle.maxTank = this.vehicle.active.maxTank;
        this.vehicle.speed = 0;
        this.vehicle.tank = Math.min(tank, this.vehicle.maxTank);
      }
      for (const state of fleetState) {
        const fleetVehicle = this.vehicle.fleet.find(
          (v) => v.id === state.id,
        );
        if (!fleetVehicle) continue;
        fleetVehicle.tank = Math.min(
          state.tank ?? fleetVehicle.tank,
          fleetVehicle.maxTank,
        );
        if (fleetVehicle !== this.vehicle.active)
          fleetVehicle.speed = state.speed ?? 0;
      }
      this.vehicle.tank = this.vehicle.active.tank;
      const vehicle = this.vehicle.active,
        body = vehicle.bodies[0];
      this.player.teleport(
        body.x + Math.cos(body.yaw) * 2.2,
        body.z - Math.sin(body.yaw) * 2.2,
      );
      this.player.yaw = body.yaw + Math.PI;
      if(transit)this.vehicle.boardVehicle(this.vehicle.active,true);else this.vehicle.board();
      for (const s of carried) {
        if (s.state === "lost" || s.state === "snatched") continue;
        s.state = s.driverVehicle ? "driver" : "wagon";
        s.region = "convoy";
        s.mesh.visible = false;
      }
      for (const state of fleetState) {
        const driver = this.survivors.byId(state.driverId);
        const escort = this.vehicle.fleet.find(v => v.id === state.id && v !== this.vehicle.active);
        if (driver && escort) { this.vehicle.assignEscort(escort,driver); this.vehicle.followMode=true; }
      }
      if (escortDriverId) {
        const driver = this.survivors.byId(escortDriverId),
          escort = this.vehicle.fleet.find(
            (v) => v.id === escortVehicleId && v !== this.vehicle.active,
          );
        if (driver && escort) {
          this.vehicle.assignEscort(escort, driver);
          this.vehicle.followMode = true;
        }
      }
      if(transit&&transit.vehicleId!=="skiff")for(const escort of this.vehicle.fleet)
        if(escort.driver&&escort!==this.vehicle.active)this.vehicle.placeEscortAtEntry(escort);
      this.toast(
        transit
          ? `沿公路驶入${this.world.cfg.name}，车队继续前进`
          : `已抵达${this.world.cfg.name}，原有据点和物资保留`,
      );
    } else {
      this.day++;
      this.startDay(type === "rest");
    }
    this.saveRun();
    return true;
  }

  continueRoad(transit) {
    if(transit.vehicleId==="skiff") {
      const target=this.destination&&["river","harbor","coast"].includes(this.destination)?this.destination:null;
      const next=transit.nextWaterRegion;
      if(!["river","harbor","coast"].includes(next))return false;
      if(!next||next===this.stageType)return false;
      const stopAtArrival=next===target;
      const arrived=this.travel(next,true,{...transit,stopAtArrival});
      if(arrived&&stopAtArrival){this.destination=null;this.saveRun();}
      return arrived;
    }
    const route = [
      "outskirts",
      "valley",
      "river",
      "harbor",
      "coast",
      "forest",
      "gas",
      "hospital",
    ];
    const index = Math.max(0, route.indexOf(this.stageType)),
      direction = Math.sign(transit.speed || 1),
      next = this.destination || route[(index + direction + route.length) % route.length];
    const arrived = this.travel(next, true, transit);
    if (arrived && next === this.destination) { this.destination = null; this.saveRun(); }
    return arrived;
  }

  produceBaseSupplies() {
    for (const b of this.buildings)
      if (b.type === "collector" && b.hp > 0) {
        b.stock ||= { water: 0 };
        b.stock.water = Math.min(12, (b.stock.water || 0) + 4);
      }
    for (const b of this.buildings)
      if (b.type === "farm" && b.hp > 0) {
        b.stock ||= { food: 0 };
        if ((b.stock.food || 0) >= 12) continue;
        const source = this.buildings.find(
          (o) =>
            o.type === "collector" &&
            o.hp > 0 &&
            o.stock?.water > 0 &&
            dist2(b.x, b.z, o.x, o.z) < 12,
        );
        if (source) source.stock.water--;
        else if (this.res.water > 0) this.res.water--;
        else continue;
        b.stock.food = Math.min(12, (b.stock.food || 0) + 3);
      }
  }
  journeyData() {
    return {
      mode: "free",
      day: this.day,
      kills: this.nightKills,
      hp: Math.round(this.caravanHp),
      max: this.caravanMax,
      lost: this.stats.lost,
      saved: this.stats.saved,
      nightMul: this.nightMul,
      parts: this.res.parts,
      gas: this.res.gas,
      scrap: this.res.scrap,
      routes: Object.entries(STAGE_TYPES)
        .filter(([k]) => k !== this.stageType && (!this.vehicle.active?.isBoat || ["river","harbor","coast"].includes(k)))
        .map(([type, d]) => ({
          type,
          ...d,
          desc:
            d.desc +
            (this.regions[type]
              ? ` · 已建 ${this.regions[type].buildings.length} 座设施 · ${this.regions[type].settlement?.lastReport || "等待每日结算"}`
              : " · 未探索"),
          ok: true,
        })),
      upgrades: UPGRADES.map((u) => ({
        ...u,
        level: this.upg[u.id],
        cost: 1 + this.upg[u.id],
      })),
    };
  }
  saveRun() {
    return saveRun(this);
  }
  resumeRun() {
    const s = readSave();
    if (!s) return false;
    this.startRun(s.charId);
    Object.assign(this, {
      regions: s.regions,
      res: { food: 10, water: 10, ...s.res },
      upg: s.upg,
      caravanHp: s.caravanHp,
      caravanMax: s.caravanMax,
      day: s.day,
      nightMul: s.nightMul,
      stats: s.stats,
    });
    this.destination = STAGE_TYPES[s.destination] ? s.destination : null;
    this.crewOrder = s.crewOrder || "camp";
    this.survival = new SurvivalSystem(this,s.survival);
    this.factions.reset(s.factions);
    this.chronicle.reset(s.chronicle);
    for (const actor of this.survivors.list) {
      this.scene.remove(actor.mesh);
      actor.rig.dispose();
    }
    this.survivors.list = [];
    this.survivors.poolIndex = s.poolIndex;
    this.survivors.extraIndex = s.extraIndex;
    for (const actor of s.survivors || []) {
      const joined = this.survivors.join(actor.def, actor.x, actor.z, false);
      joined.state = actor.state;
      joined.region = actor.region;
      joined.order = actor.order || null;
      joined.hp = actor.hp ?? joined.hp;
    }
    this._newRun = true;
    this.loadStage(s.stageType);
    this.phase = s.phase === "dawn" ? "day" : s.phase;
    this.phaseDur =
      this.phase === "night"
        ? 1800
        : this.phase === "dusk"
          ? 300
          : 3600 + (this.survivors.has("guide") ? 20 : 0);
    // Old saves did not record their original duration. Give those journeys
    // the new full phase rather than restoring an unknowable short timer.
    this.timeLeft = s.timeScaleVersion === 2 && s.phase !== "dawn"
      ? Math.max(0, Math.min(this.phaseDur, s.timeLeft))
      : this.phaseDur;
    if (s.fleet) {
      for (const state of s.fleet) {
        const vehicle = this.vehicle.fleet.find((v) => v.id === state.id);
        if (!vehicle) continue;
        vehicle.tank = Math.min(state.tank ?? vehicle.tank, vehicle.maxTank);
        vehicle.speed = state.speed || 0;
        if (state.bodies?.length === vehicle.bodies.length)
          vehicle.bodies.splice(
            0,
            vehicle.bodies.length,
            ...state.bodies.map((body) => ({ ...body })),
          );
        this.vehicle.applyTransforms(vehicle);
      }
    } else if (s.vehicle) {
      this.vehicle.bodies.splice(0, this.vehicle.bodies.length, ...s.vehicle);
      this.vehicle.applyTransforms();
    }
    this.vehicle.active =
      this.vehicle.fleet.find((v) => v.id === s.activeVehicleId) ||
      this.vehicle.primary;
    this.vehicle.maxTank = this.vehicle.active.maxTank;
    this.vehicle.tank = Math.min(
      s.tank ?? this.vehicle.active.tank,
      this.vehicle.active.maxTank,
    );
    this.vehicle.speed = this.vehicle.active.speed || 0;
    for (const data of s.survivors || []) {
      const actor = this.survivors.byId(data.def.id);
      if (!actor) continue;
      actor.hp = Math.max(0, Math.min(actor.maxHp, data.hp ?? actor.hp));
      actor.ammo = data.ammo ?? actor.ammo;
      actor.reserve = data.reserve ?? actor.reserve;
      actor.downT = data.downT ?? 0;
      actor.state = data.state || actor.state;
      actor.region = data.region || this.stageType;
      actor.driverVehicle = data.driverVehicle || null;
      actor.order = data.order || null;
      actor.mesh.position.set(
        data.x,
        this.world.height(data.x, data.z),
        data.z,
      );
      actor.mesh.rotation.z = actor.state === "down" ? Math.PI / 2 : 0;
      actor.mesh.visible = !["lost", "snatched", "wagon", "driver"].includes(
        actor.state,
      );
    }
    this.vehicle.escort = null;
    for (const actor of this.survivors.list) {
      if (!actor.driverVehicle) continue;
      const escort = this.vehicle.fleet.find(
        (v) => v.id === actor.driverVehicle && v !== this.vehicle.active,
      );
      if (escort) this.vehicle.assignEscort(escort, actor);
    }
    this.vehicle.followMode = !!s.followMode && !!this.vehicle.escort;
    this.vehicle.refreshBodies();
    this.updateCaravanGrid();
    this.player.teleport(s.player.x, s.player.z);
    this.player.hp = s.player.hp;
    this.player.ammo = s.player.ammo;
    this.player.reserve = s.player.reserve ?? 120;
    this.player.yaw = s.player.yaw;
    this.player.snapCamera();
    if (s.driving) {
      const b = this.vehicle.active.bodies[0];
      this.player.teleport(b.x, b.z);
      const c = this.vehicle.cab();
      this.player.teleport(c.x, c.z);
      this.vehicle.board();
    }
    return true;
  }
  buyUpgrade(id) {
    const u = UPGRADES.find((u) => u.id === id);
    const lv = this.upg[id];
    if (lv >= u.max || this.res.parts < 1 + lv) return false;
    this.res.parts -= 1 + lv;
    this.upg[id]++;
    if (id === "hull") {
      this.caravanMax += 150;
      this.caravanHp = Math.min(this.caravanMax, this.caravanHp + 150);
    }
    this.rebuildLights();
    SFX.sfxUpgrade();
    return true;
  }
  gameOver() {
    SFX.cancelReloadSounds();
    this.phase = "over";
    SFX.stopAmbient();
    SFX.sfxExplosion(true);
    this.fx.explosion(this.lightAnchors.lantern, 4);
    this.ui.showOver({
      day: this.day,
      kills: this.stats.kills,
      saved: this.stats.saved,
      lost: this.stats.lost,
      stage: this.world.cfg.name,
    });
  }

  // ================= 更新 =================
  update(dt) {
    this.time += dt;
    this.survival.update(dt);
    this.worldUse?.update(dt);
    this.interactCd -= dt;
    this.turretSfxT -= dt;
    this.caravanSfxT -= dt;
    const ph = this.phase;
    if (ph === "day" || ph === "dusk" || ph === "night") {
      this.timeLeft -= dt;
      if (this.timeLeft <= 0) {
        if (ph === "day") this.startDusk();
        else if (ph === "dusk") this.startNight();
        else this.onDawn();
      }
    }
    if (ph === "night") this.updateSpawns(dt);
    if (this.driving) this.vehicle.update(dt);
    else {
      this.player.update(dt);
      this.vehicle.updateFollowers(dt);
    }
    if (this.vehicle.pendingTransition) {
      const transit = this.vehicle.pendingTransition;
      this.vehicle.pendingTransition = null;
      this.continueRoad(transit);
    }
    if (this.resting) {
      const p = this.player,
        b = this.resting;
      if (
        this.driving ||
        dist2(p.pos.x, p.pos.z, b.x, b.z) > 2.8 ||
        this.enemies.list.some(
          (e) =>
            !e.dead &&
            !e.neutral &&
            dist2(e.mesh.position.x, e.mesh.position.z, p.pos.x, p.pos.z) < 10,
        )
      )
        this.resting = null;
      else p.hp = Math.min(p.maxHp, p.hp + dt * 6);
    }
    this.enemies.update(dt);
    this.survivors.update(dt);
    this.updateBuildings(dt);
    this.updateThrows(dt);
    this.updatePickups(dt);
    this.updateGhost();
    this.updateCampVisual(dt);
    this.aimPoint();
  }

  enemyHpMul() {
    return Math.min(2.8, (1 + 0.08 * (this.day - 1)) * (0.85 + 0.15 * this.nightMul));
  }

  updateSpawns(dt) {
    const t = 1 - this.timeLeft / this.phaseDur,
      day = this.day,
      E = this.enemies;
    // 尸潮预警与爆发
    const marks = [0.3, 0.66],
      warnAt = 0.045;
    for (let k = 0; k < 2; k++) {
      if (t >= marks[k] - warnAt && t < marks[k] && !this.surgeWarn) {
        this.surgeWarn = { ang: rand(0, 6.28), k };
        const d = dirName(
          Math.cos(this.surgeWarn.ang),
          Math.sin(this.surgeWarn.ang),
        );
        this.ui.alert(`${d}面传来低吼——尸潮正在逼近！`, "warn");
        SFX.sfxWave(true);
      }
      if (t >= marks[k] && !this.surges[k]) {
        this.surges[k] = true;
        const a = this.surgeWarn?.ang ?? rand(0, 6.28);
        this.surgeWarn = null;
        const n = Math.round((9 + 3 * day) * this.nightMul);
        for (let i = 0; i < n && E.list.length < 50; i++) {
          const p = this.spawnPoint(a, 0.5);
          if (p) { E.spawn(this.pickType(t), p.x, p.z); this.nightSpawned=(this.nightSpawned||0)+1; }
        }
      }
    }
    // 掳掠者
    if (
      t >= 0.48 &&
      !this.snatched &&
      habitatWeight("snatcher", this.stageType, "night") > 0
    ) {
      this.snatched = true;
      const n = day >= 4 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const p = this.spawnPoint(rand(0, 6.28), 3.2);
        if (p) E.spawn("snatcher", p.x, p.z);
      }
      this.ui.alert(
        "掳掠者来了——炮塔很难伤到它，它会抓走一个人，亲手拦下它！",
        "danger",
      );
    }
    // 常规刷新
    this.spawnT -= dt;
    const interval = Math.max(
      8,
      lerp(28, 12, t) / (0.85 + 0.15 * this.nightMul * (1 + 0.1 * (day - 1))),
    );
    if (this.spawnT <= 0) {
      this.spawnT = interval;
      if (E.list.filter((e) => !e.dead).length < 46 && (this.nightSpawned||0)<(this.nightBudget||80)) {
        const n = t > 0.5 && Math.random() < 0.4 ? 2 : 1;
        for (let i = 0; i < n; i++) {
          const p = this.spawnPoint(rand(0, 6.28), 3.2);
          if (p) { E.spawn(this.pickType(t), p.x, p.z); this.nightSpawned=(this.nightSpawned||0)+1; }
        }
      }
    }
  }
  pickType(t) {
    const w = {
      walker: 1,
      runner: t > 0.12 ? 0.35 + 0.05 * this.day : 0,
      brute: t > 0.35 ? 0.1 + 0.03 * this.day : 0,
      bomber: t > 0.5 ? 0.07 : 0,
    };
    if (
      this.enemies.list.filter((e) => !e.dead && e.type === "skitter").length <
      6
    )
      w.skitter = ["forest", "river", "coast", "harbor"].includes(
        this.stageType,
      )
        ? 0.32
        : 0.08;
    if (this.stageType === "hospital") w.runner += 0.25;
    if (this.stageType === "forest") w.runner += 0.15;
    if (this.stageType === "valley") {
      w.walker += 0.25;
      w.brute += 0.06;
    }
    for (const type in w)
      w[type] *= habitatWeight(type, this.stageType, this.phase);
    let sum = 0;
    for (const k in w) sum += w[k];
    let r = Math.random() * sum;
    for (const k in w) {
      r -= w[k];
      if (r <= 0) return k;
    }
    return "walker";
  }
  spawnPoint(ang, spread) {
    const W = this.world,
      F = this.flow;
    for (let k = 0; k < 10; k++) {
      const a = ang + rand(-spread, spread),
        r = rand(53, 61),
        x = Math.cos(a) * r,
        z = Math.sin(a) * r;
      const [i, j] = cellOf(x, z);
      if (i < 1 || j < 1 || i >= GN - 1 || j >= GN - 1) continue;
      if (W.solid[idx(i, j)] || this.caravanCells.has(idx(i, j))) continue;
      if (F.at(i, j) > 1e8) continue;
      return { x, z };
    }
    return null;
  }
  fleePoint(x, z) {
    const c = this.world.caravanPos;
    let dx = x - c.x,
      dz = z - c.z;
    const d = Math.hypot(dx, dz);
    if (d < 2) {
      dx = this.world.cA;
      dz = -this.world.sA;
    } else {
      dx /= d;
      dz /= d;
    }
    return { x: x + dx * 90, z: z + dz * 90 };
  }

  // ---- 准星指向的地面点 ----
  aimPoint() {
    const o = this.camera.position,
      d = this.player.camDir,
      W = this.world;
    for (let t = 1; t < 42; t += 0.4) {
      const x = o.x + d.x * t,
        y = o.y + d.y * t,
        z = o.z + d.z * t;
      if (y <= W.height(x, z)) {
        return this.aim.set(x, y, z);
      }
    }
    return this.aim.set(o.x + d.x * 42, 0, o.z + d.z * 42);
  }

  // ================= 建造 =================
  cost(type) {
    return Math.round(
      BUILD[type].cost * (this.survivors.has("mechanic") ? 0.8 : 1),
    );
  }
  selectBuild(type) {
    this.buildSel = this.buildSel === type ? null : type;
    if (!this.buildSel) this.ghost.visible = false;
    this.ui.onBuildSel?.(this.buildSel);
    if (this.buildSel) SFX.sfxClick();
  }
  buildAt(i, j) {
    return i < 0 || j < 0 || i >= GN || j >= GN
      ? null
      : this.buildGrid[idx(i, j)];
  }
  canBuild(i, j) {
    const W = this.world;
    if (i < 1 || j < 1 || i >= GN - 1 || j >= GN - 1) return "超出范围";
    if (this.buildGrid[idx(i, j)]) return "这里已有建筑";
    if (W.solid[idx(i, j)]) return "地势不平";
    const [cx, cz] = cellCenter(i, j);
    if (W.inCaravan(cx, cz, 0.3)) return "离车队太近";
    if (!W.cellFlat(i, j)) return "地面太陡";
    if (dist2(cx, cz, this.player.pos.x, this.player.pos.z) > 11)
      return "离得太远";
    return "";
  }
  updateGhost() {
    if (
      !this.buildSel ||
      this.phase === "menu" ||
      this.phase === "dawn" ||
      this.phase === "over"
    ) {
      this.ghost.visible = false;
      return;
    }
    const [i, j] = cellOf(this.aim.x, this.aim.z);
    this.ghostCell = [i, j];
    const ok = this.canBuild(i, j) === "";
    const [cx, cz] = cellCenter(i, j);
    this.ghost.visible = true;
    this.ghost.position.set(cx, this.world.height(cx, cz) + 0.02, cz);
    const col = ok ? 0x7dff9b : 0xff5b4a;
    this.ghostTile.material.color.setHex(col);
    const def = BUILD[this.buildSel];
    const rr = this.buildSel === "turret" ? 12 : def.light || 0;
    this.ghostRing.visible = rr > 0;
    this.ghostRing.scale.setScalar(rr || 1);
    this.ghostRing.material.color.setHex(ok ? 0x5fe3ff : 0xff5b4a);
    this.ghostOk = ok;
  }
  tryPlace() {
    const type = this.buildSel;
    if (!type) return;
    const [i, j] = this.ghostCell || [];
    const why = this.canBuild(i, j);
    if (why) {
      this.toast(why);
      return;
    }
    const cost = this.cost(type);
    if (this.res.scrap < cost) {
      this.toast("废铁不足");
      SFX.sfxClick();
      return;
    }
    this.res.scrap -= cost;
    this.place(type, i, j);
    SFX.sfxBuild();
    this.stats.built++;
  }
  place(type, i, j) {
    const def = BUILD[type],
      W = this.world,
      [cx, cz] = cellCenter(i, j);
    const mesh = makeBuilding(type);
    mesh.position.set(cx, W.height(cx, cz), cz);
    if (type === "light")
      mesh.rotation.y = Math.atan2(
        this.world.caravanPos.x - cx,
        this.world.caravanPos.z - cz,
      );
    this.scene.add(mesh);
    const hpMul = this.survivors.has("builder") ? 1.5 : 1;
    const b = {
      type,
      def,
      i,
      j,
      x: cx,
      z: cz,
      mesh,
      hp: def.hp * hpMul,
      maxHp: def.hp * hpMul,
      cd: 0,
      angle: 0,
      target: null,
      retarget: 0,
      removed: false,
      stock:
        type === "farm" ? {food:0} : type === "collector" ? {water:0} :
          type === "stock" ? {food:0,water:0,scrap:0,gas:0,parts:0,ammo:0,timber:0,stone:0,fiber:0,rubber:0,chemicals:0,rawWater:0,saltWater:0} : undefined,
    };
    this.buildGrid[idx(i, j)] = b;
    this.buildings.push(b);
    this.fx.dust(cx, mesh.position.y + 0.2, cz, 8);
    this.rebuildFlow();
    this.rebuildLights();
    this.ui.onBuildChange?.();
    return b;
  }
  destroyBuilding(b, silent = false) {
    if (b.removed) return;
    b.removed = true;
    this.scene.remove(b.mesh);
    if (b.bar) this.scene.remove(b.bar);
    this.buildGrid[idx(b.i, b.j)] = null;
    this.buildings.splice(this.buildings.indexOf(b), 1);
    if (!silent) {
      this.fx.dust(b.x, this.meshY(b) + 0.5, b.z, 16);
      this.fx.smokePuff(b.x, this.meshY(b) + 0.6, b.z, 6);
      SFX.sfxExplosion();
    }
    this.rebuildFlow();
    this.rebuildLights();
    this.ui.onBuildChange?.();
  }
  meshY(b) {
    return this.world.height(b.x, b.z);
  }
  damageBuilding(b, dmg) {
    if (b.removed) return;
    b.hp -= dmg;
    this.fx.impact(
      V3(b.x + rand(-0.5, 0.5), this.meshY(b) + 1, b.z + rand(-0.5, 0.5)),
      V3(0, 1, 0),
    );
    this.ensureBar(b);
    if (b.hp <= 0) {
      this.toast(`${b.def.name} 被摧毁了`);
      this.destroyBuilding(b);
    }
  }
  ensureBar(b) {
    if (b.bar) return;
    const bar = new THREE.Group();
    const bg = new THREE.Mesh(
      G("plane", 0.8, 0.08),
      new THREE.MeshBasicMaterial({
        color: 0x120c0c,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
      }),
    );
    const fill = new THREE.Mesh(
      G("plane", 0.78, 0.055),
      new THREE.MeshBasicMaterial({ color: 0xd8b24a, depthWrite: false }),
    );
    fill.position.z = 0.002;
    bar.add(bg, fill);
    this.scene.add(bar);
    b.bar = bar;
    b.barFill = fill;
  }
  updateBuildings(dt) {
    const P = this.player,
      E = this.enemies.list,
      t = this.time;
    for (const b of [...this.buildings]) {
      const y = this.meshY(b);
      // 机枪塔
      if (b.type === "turret") {
        b.cd -= dt;
        b.retarget -= dt;
        if (b.retarget <= 0) {
          b.retarget = 0.15;
          b.target = null;
          let bd = 12;
          for (const e of E) {
            if (e.dead || e.neutral) continue;
            const d = dist2(b.x, b.z, e.mesh.position.x, e.mesh.position.z);
            if (d < bd) {
              bd = d;
              b.target = e;
            }
          }
        }
        const tg = b.target;
        if (tg && !tg.dead && !tg.neutral) {
          const dx = tg.mesh.position.x - b.x,
            dz = tg.mesh.position.z - b.z;
          const want = Math.atan2(dx, dz);
          let diff = ((want - b.angle + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
          b.angle += diff * Math.min(1, dt * 9);
          b.mesh.userData.head.rotation.y = b.angle;
          if (Math.abs(diff) < 0.25 && b.cd <= 0) {
            const magazine=this.buildings.find(box=>box.type==='stock'&&box.hp>0&&
              (box.stock?.ammo||0)>0&&dist2(box.x,box.z,b.x,b.z)<12);
            if (magazine) magazine.stock.ammo--;
            else if(P.reserve>0) P.reserve--;
            else {b.cd=.5;continue;}
            const k = 1 + 0.2 * this.upg.turret;
            b.cd = 0.11 / (k * (this.survivors.has("sharpshooter") ? 1.25 : 1));
            const from = V3(b.x, y + 1.5, b.z).add(
              V3(Math.sin(b.angle), 0, Math.cos(b.angle)).multiplyScalar(0.9),
            );
            const to = tg.mesh.position
              .clone()
              .add(
                V3(rand(-0.15, 0.15), 1.0 * tg.mesh.scale.x, rand(-0.15, 0.15)),
              );
            this.fx.tracer(from, to, 0xffd090, 0.8);
            this.fx.muzzle(from);
            this.damageEnemy(
              tg,
              6 * k * (1 - (tg.d.turretResist || 0)),
              "turret",
            ); // 掳掠者对炮塔有抗性，需要玩家亲自拦截
            if (
              this.turretSfxT <= 0 &&
              dist2(b.x, b.z, P.pos.x, P.pos.z) < 30
            ) {
              SFX.sfxShoot("gun");
              this.turretSfxT = 0.14;
            }
          }
        }
      } else if (b.type === "light") {
        const u = b.mesh.userData;
        u.head.rotation.y = Math.sin(t * 0.35 + b.i) * 0.5;
        u.cone.material.opacity = 0.018 + Math.sin(t * 40) * 0.003;
      } else if (b.type === "mine") {
        for (const e of E) {
          if (e.dead || e.neutral) continue;
          if (dist2(b.x, b.z, e.mesh.position.x, e.mesh.position.z) < 1.25) {
            this.explodeAt(V3(b.x, y, b.z), 3.4, 80, 0, 50);
            this.destroyBuilding(b, true);
            break;
          }
        }
      } else if (b.type === "fire") {
        if (Math.random() < 0.5)
          this.fx.embers(
            b.x + rand(-0.15, 0.15),
            y + 0.85,
            b.z + rand(-0.15, 0.15),
            1,
          );
      }
      // 耐久条：受损且玩家在附近
      if (b.bar) {
        const show =
          b.hp < b.maxHp - 1 && dist2(b.x, b.z, P.pos.x, P.pos.z) < 14;
        b.bar.visible = show;
        if (show) {
          b.bar.position.set(b.x, y + b.def.h + 0.5, b.z);
          b.bar.quaternion.copy(this.camera.quaternion);
          b.barFill.scale.x = Math.max(0.001, b.hp / b.maxHp);
          b.barFill.position.x = -(1 - b.hp / b.maxHp) * 0.39;
          b.barFill.material.color.setHex(
            b.hp / b.maxHp > 0.5 ? 0xd8b24a : 0xc23a2c,
          );
        }
      }
    }
  }

  // 镜头遮挡判定：车队车身、帐篷
  cameraBlocked(p) {
    const W = this.world;
    for (const collider of W.colliders)
      if (Math.hypot(p.x-collider.x,p.z-collider.z)<collider.r+0.3 &&
          p.y<W.height(p.x,p.z)+3.5) return true;
    for (const building of this.buildings)
      if (building.def.block && Math.abs(p.x-building.x)<1.5 &&
          Math.abs(p.z-building.z)<1.5 &&
          p.y<W.height(building.x,building.z)+(building.def.h||2)+0.3) return true;
    if (
      W.inCaravan(p.x, p.z, 0.25) &&
      p.y < this.meshY({ x: p.x, z: p.z }) + 3.1
    )
      return true;
    for (const enemy of this.enemies.list) {
      if (enemy.dead) continue;
      const at = enemy.mesh.position,
        h = enemy.hitBox || [1, 0.4, 1.6, 0.25];
      // Capsule spans shoulders/neck as well as body and head; separated spheres
      // leave a gap through which the shoulder camera can enter the upper torso.
      const y = clamp(p.y - at.y, h[0] * 0.55, h[2]);
      const radius = Math.max(enemy.rig.bodyRadius || h[1], h[3]) + 0.25;
      if (
        Math.pow(p.x - at.x, 2) +
          Math.pow(p.y - at.y - y, 2) +
          Math.pow(p.z - at.z, 2) <
        radius * radius
      )
        return true;
    }
    const t = this.camp?.userData.tent;
    if (t) {
      const c = t.getWorldPosition(V3());
      if (Math.hypot(p.x - c.x, p.z - c.z) < 1.9 && p.y < c.y + 1.8)
        return true;
    }
    return false;
  }

  // ================= 碰撞 =================
  resolveCollisions(x, z, r, self) {
    const W = this.world;
    let blocked = false;
    const R = MAP_R - 1,
      dR = Math.hypot(x, z);
    if (dR > R) {
      x *= R / dR;
      z *= R / dR;
      blocked = true;
    }
    for (const c of W.colliders) {
      const dx = x - c.x,
        dz = z - c.z,
        d = Math.hypot(dx, dz),
        m = r + c.r;
      if (d < m) {
        x = c.x + (d > 1e-4 ? dx / d : 1) * m;
        z = c.z + (d > 1e-4 ? dz / d : 0) * m;
        blocked = true;
      }
    }
    // 车队车身（局部矩形）
    if (W.vehicleBodies)
      for (const b of W.vehicleBodies) {
        const c = Math.cos(b.yaw),
          s = Math.sin(b.yaw),
          dx = x - b.x,
          dz = z - b.z;
        let lx = dx * c - dz * s,
          lz = dx * s + dz * c;
        const px = b.halfWidth + r + 0.05 - Math.abs(lx),
          pz = b.halfLength + r + 0.05 - Math.abs(lz);
        if (px > 0 && pz > 0) {
          if (px < pz) lx += Math.sign(lx || 1) * px;
          else lz += Math.sign(lz || 1) * pz;
          x = b.x + lx * c + lz * s;
          z = b.z - lx * s + lz * c;
          blocked = true;
        }
      }
    const dx0 = x - W.caravanPos.x,
      dz0 = z - W.caravanPos.z;
    let lx = dx0 * W.cA - dz0 * W.sA,
      lz = dx0 * W.sA + dz0 * W.cA;
    if (!W.vehicleBodies && W.inCaravan(x, z, r + 0.05)) {
      const px = 1.45 + r - Math.abs(lx);
      if (px > 0) {
        lx += Math.sign(lx || 1) * px;
      }
      x = W.caravanPos.x + lx * W.cA + lz * W.sA;
      z = W.caravanPos.z - lx * W.sA + lz * W.cA;
      blocked = true;
    }
    const [ci, cj] = cellOf(x, z);
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        const i = ci + di,
          j = cj + dj;
        if (i < 0 || j < 0 || i >= GN || j >= GN) continue;
        const b = this.buildAt(i, j);
        if (!W.solid[idx(i, j)] && !(b && b.def.block && b !== self)) continue;
        const x0 = GMIN + i * CELL,
          z0 = GMIN + j * CELL;
        const cx = clamp(x, x0, x0 + CELL),
          cz = clamp(z, z0, z0 + CELL);
        let dx = x - cx,
          dz = z - cz;
        const d = Math.hypot(dx, dz);
        if (d >= r) continue;
        if (d > 1e-4) {
          x = cx + (dx / d) * r;
          z = cz + (dz / d) * r;
        } else {
          const l = x - x0,
            rr = x0 + CELL - x,
            u = z - z0,
            dn = z0 + CELL - z,
            m = Math.min(l, rr, u, dn);
          if (m === l) x = x0 - r;
          else if (m === rr) x = x0 + CELL + r;
          else if (m === u) z = z0 - r;
          else z = z0 + CELL + r;
        }
        blocked = true;
      }
    return { x, z, blocked };
  }

  // ================= 战斗 =================
  playerShoot() {
    if (this.driving) return;
    const p = this.player;
    if (p.reload > 0 || p.fireCd > 0 || p.dead) return;
    if (p.ammo <= 0) {
      if (p.reserve > 0) this.reload();
      else {
        p.fireCd = 0.3;
        SFX.sfxClick();
      }
      return;
    }
    p.ammo--;
    this.ecology.noise(p.pos.x, p.pos.z, 40);
    p.fireCd = 0.135;
    p.recoil = 1;
    p.addShake(0.06);
    p.fire();
    SFX.sfxShoot("gun");
    // 第三人称相机带肩部偏移，准星射线和玩家视线射线并行判定，取最近命中
    const camDir = V3();
    this.camera.getWorldDirection(camDir);
    const rays = [
      { o: this.camera.position.clone(), d: camDir },
      { o: p.eye, d: p.camDir.clone() },
    ];
    let best = null,
      hit = null,
      bestT = 1e9,
      hitWall = false;
    for (const ray of rays) {
      const d = ray.d;
      d.x += rand(-1, 1) * p.spread;
      d.y += rand(-1, 1) * p.spread;
      d.z += rand(-1, 1) * p.spread;
      d.normalize();
      const o = ray.o,
        W = this.world;
      let blocked = 70,
        wall = false;
      for (let t = 1.5; t < 70; t += 0.5) {
        const x = o.x + d.x * t,
          y = o.y + d.y * t,
          z = o.z + d.z * t;
        if (y <= W.height(x, z) + 0.02) {
          blocked = t;
          break;
        }
        const [i, j] = cellOf(x, z);
        const b = this.buildAt(i, j);
        if (b && b.def.block && y < this.meshY(b) + b.def.h) {
          blocked = t;
          wall = true;
          break;
        }
        if (W.inCaravan(x, z) && y < this.meshY(b || { x, z }) + 3.2) {
          blocked = t;
          wall = true;
          break;
        }
      }
      if (blocked >= bestT) continue;
      let candidate = null,
        ct = blocked,
        head = false;
      for (const e of this.enemies.list) {
        if (e.dead) continue;
        const s = e.mesh.scale.x,
          base = e.mesh.position,
          hb = e.hitBox || [1.0, 0.45, 1.5, 0.24];
        const tb = this.raySphere(
          o,
          d,
          V3(base.x, base.y + hb[0] * s, base.z),
          hb[1] * s * 1.15,
        );
        const th = this.raySphere(
          o,
          d,
          V3(base.x, base.y + hb[2] * s, base.z),
          hb[3] * s * 1.1,
        );
        const tt = th > 0 ? th : tb;
        if (tt > 0 && tt < ct) {
          ct = tt;
          candidate = e;
          head = th > 0;
        }
      }
      if (candidate || blocked < bestT) {
        best = candidate;
        bestT = ct;
        hit = { o, d, head };
        hitWall = wall;
        if (candidate) break;
      }
    }
    const muzzle = p.muzzleWorld();
    const end = V3().copy(hit.o).addScaledVector(hit.d, bestT);
    if (this.combatFX) this.combatFX.shot(muzzle, end);
    else {
      this.fx.tracer(muzzle, end, 0xffe2b0, 1);
      this.fx.muzzle(muzzle);
    }
    if (best) {
      this.fx.blood(end, hit.d);
      const dmg = 34 * (hit.head ? 2.4 : 1) * (1 + 0.25 * this.upg.dmg);
      this.damageEnemy(best, dmg, "hit", hit.head ? "head" : "body");
      this.ui.hit(hit.head, dmg);
    } else if (bestT < 70) {
      this.combatFX?.impact(end, hit.d, hitWall ? "metal" : "concrete");
      this.fx.impact(end, hitWall ? V3(-hit.d.x, 0.3, -hit.d.z) : V3(0, 1, 0));
      if (!hitWall && Math.random() < 0.5)
        this.fx.mark(
          end.x,
          end.z,
          rand(0.1, 0.16),
          0x15120f,
          0.5,
          end.y + 0.02,
        );
    }
  }
  raySphere(o, d, c, r) {
    const ox = c.x - o.x,
      oy = c.y - o.y,
      oz = c.z - o.z,
      tca = ox * d.x + oy * d.y + oz * d.z;
    if (tca < 0) return -1;
    const d2 = ox * ox + oy * oy + oz * oz - tca * tca,
      r2 = r * r;
    if (d2 > r2) return -1;
    return tca - Math.sqrt(r2 - d2);
  }
  reload() {
    const p = this.player;
    if (p.reserve <= 0) {
      this.toast("没有备用弹药，搜寻弹药箱");
      return;
    }
    if (p.reload > 0 || p.ammo >= p.magSize) return;
    p.reload = 1.5 * (1 - 0.12 * this.upg.reload);
    SFX.sfxReload(p.reload);
  }
  damageEnemy(e, dmg, kind, zone = "body") {
    if (e.dead) return;
    if (
      e.factionId &&
      e.neutral &&
      ["hit", "fire", "boom", "ram"].includes(kind)
    )
      this.factions.provoke(e.factionId);
    if (kind === "fire" && e.type === "bloom") dmg *= 2.5;
    if (e.tier && kind !== "fire") dmg *= Math.max(0.65, 1 - e.tier * 0.14);
    const dealt =
      dmg *
      (kind === "hit"
        ? e.lit
          ? 1.5
          : 0.7
        : kind === "turret"
          ? e.lit
            ? 1.5
            : 0.7
          : 1);
    if (kind === "hit" && zone === "head" && e.d.headshotKill && e.tier === 0)
      e.hp = 0;
    else e.hp -= dealt;
    if (
      kind === "hit" &&
      e.rig &&
      e.hp > 0 &&
      (e.staggerAt || 0) <= this.time &&
      (e.type !== "brute" || dmg >= 24)
    ) {
      e.staggerAt = this.time + (e.type === "brute" ? 1.5 : 0.85);
      e.rig.once(e.hitClip || "z_hit", false, 1.3);
    }
    e.hpT = 2;
    e.barFill.scale.x = Math.max(0.001, e.hp / e.maxHp);
    e.barFill.position.x = -(1 - e.hp / e.maxHp) * 0.34;
    if (e.hp <= 0) {
      e.killSource = kind;
      this.enemies.kill(e);
    }
  }
  onEnemyKilled(e) {
    if (e.factionId && e.stolen) {
      const stock = this.factions.state[e.factionId].stock,
        amount = Math.min(stock.scrap, e.stolen);
      stock.scrap -= amount;
      e.stolen = 0;
      const mesh = makePickup("scrap");
      mesh.position.copy(e.mesh.position);
      this.scene.add(mesh);
      this.pickups.push({
        type: "scrap",
        mesh,
        x: mesh.position.x,
        z: mesh.position.z,
        amount,
        drop: true,
      });
    }
    if (!["npc", "mutant"].includes(e.killSource)) {
      this.stats.kills++;
      if (this.phase === "night") this.nightKills++;
    }
    if (e.factionId && (e.rounds || 0) > 0) {
      const mesh = makePickup("ammo");
      mesh.position.copy(e.mesh.position);
      this.scene.add(mesh);
      this.pickups.push({
        type: "ammo",
        mesh,
        x: mesh.position.x,
        z: mesh.position.z,
        amount: e.rounds,
        drop: true,
      });
      e.rounds = 0;
    }
    if (
      this.phase === "night" &&
      Math.random() < 0.22 &&
      this.pickups.length < 70
    ) {
      const mesh = makePickup("scrap");
      const p = e.mesh.position;
      mesh.position.set(p.x, p.y, p.z);
      this.scene.add(mesh);
      this.pickups.push({
        type: "scrap",
        mesh,
        x: p.x,
        z: p.z,
        amount: 4,
        drop: true,
      });
    }
  }
  explodeAt(pos, r, dmgCaravan, dmgBuild, dmgPlayer) {
    this.ecology.noise(pos.x, pos.z, 60);
    this.fx.explosion(pos, r);
    SFX.sfxExplosion(true);
    const P = this.player,
      dp = dist2(pos.x, pos.z, P.pos.x, P.pos.z);
    if (dp < 28) P.addShake(clamp(1 - dp / 28, 0.1, 1) * 0.9);
    if (dp < r && !P.dead) P.damage(dmgPlayer * (1 - (dp / r) * 0.5), pos);
    for (const e of [...this.enemies.list]) {
      if (e.dead) continue;
      if (dist2(pos.x, pos.z, e.mesh.position.x, e.mesh.position.z) < r + 0.4)
        this.damageEnemy(e, 130, "boom");
    }
    for (const s of this.survivors.list)
      if (
        !["lost", "snatched", "wagon", "down"].includes(s.state) &&
        dist2(pos.x, pos.z, s.mesh.position.x, s.mesh.position.z) < r + 0.4
      )
        this.survivors.damage(s, dmgPlayer * 1.4, null);
    for (const b of [...this.buildings])
      if (dist2(pos.x, pos.z, b.x, b.z) < r + 0.8)
        this.damageBuilding(b, dmgBuild);
    const n = this.world.caravanNear(pos.x, pos.z);
    if (dist2(pos.x, pos.z, n.x, n.z) < r + 0.8)
      this.damageCaravan(dmgCaravan, pos);
    this.fx.mark(
      pos.x,
      pos.z,
      r * 0.55,
      0x0a0908,
      0.6,
      this.world.height(pos.x, pos.z) + 0.03,
    );
  }
  damageCaravan(dmg, pos) {
    if (this.phase === "over") return;
    this.caravanHp -= dmg;
    const n = this.world.caravanNear(pos.x, pos.z),
      y = this.world.height(n.x, n.z);
    this.fx.impact(
      V3(n.x + rand(-0.5, 0.5), y + rand(0.8, 1.6), n.z + rand(-0.5, 0.5)),
      V3(0, 1, 0),
    );
    if (this.caravanSfxT <= 0) {
      SFX.sfxBaseHit();
      this.caravanSfxT = 0.2;
    }
    const dp = dist2(pos.x, pos.z, this.player.pos.x, this.player.pos.z);
    if (dp < 30) this.player.addShake(clamp(1 - dp / 30, 0, 1) * 0.45);
    this.ui.caravanHit();
    if (this.caravanHp <= 0) {
      this.caravanHp = 0;
      this.gameOver();
    }
  }
  onPlayerDown() {
    this.ui.alert("你倒下了——队友正把你拖回车队", "warn");
    SFX.sfxBaseHit();
  }
  onSurvivorLost(s) {
    this.stats.lost.push(s.def.name);
    this.ui.alert(`${s.def.name} 被拖进了黑暗里，再也没回来……`, "danger");
  }

  // ================= 投掷物 / 火焰 / 照明弹 =================
  throwItem(kind) {
    if (this.res.gas < 1) {
      this.toast("没有汽油了");
      SFX.sfxClick();
      return;
    }
    if (this.phase !== "day" && this.phase !== "dusk" && this.phase !== "night")
      return;
    this.res.gas--;
    const p = this.player,
      d = p.camDir.clone();
    const mesh =
      kind === "molotov"
        ? put(
            G("cyl", 0.05, 0.05, 0.24, 8),
            M(0x4a6a3a, { rough: 0.3, transparent: true, opacity: 0.8 }),
          )
        : put(
            G("cyl", 0.03, 0.03, 0.28, 8),
            M(0x8a2a20, { rough: 0.6, em: 0xff3020, emi: 1.5 }),
          );
    const pos = p.eye.addScaledVector(d, 0.8);
    mesh.position.copy(pos);
    this.scene.add(mesh);
    this.throws.push({
      kind,
      mesh,
      vel: V3(d.x * 15, d.y * 15 + 5.5, d.z * 15),
      life: 4,
    });
    SFX.sfxClick();
  }
  updateThrows(dt) {
    const W = this.world,
      fx = this.fx;
    for (let i = this.throws.length - 1; i >= 0; i--) {
      const t = this.throws[i],
        m = t.mesh;
      t.vel.y -= 17 * dt;
      m.position.addScaledVector(t.vel, dt);
      t.life -= dt;
      if (t.kind === "flare")
        fx.spark.emit({
          x: m.position.x,
          y: m.position.y,
          z: m.position.z,
          n: 2,
          speed: 1.5,
          spread: 0.4,
          life: 0.5,
          lifeVar: 0.3,
          size: 0.08,
          colors: [0xff5a3a, 0xffb090],
        });
      const g = W.height(m.position.x, m.position.z);
      if (m.position.y <= g + 0.05 || t.life <= 0) {
        if (t.kind === "molotov") {
          this.fires.push({
            x: m.position.x,
            z: m.position.z,
            r: 3.2,
            life: 6.5,
            max: 6.5,
            light: null,
            acc: 0,
          });
          fx.mark(m.position.x, m.position.z, 3.0, 0x0a0806, 0.7, g + 0.03);
          fx.spark.emit({
            x: m.position.x,
            y: g + 0.4,
            z: m.position.z,
            n: 30,
            speed: 6,
            spread: 1,
            vel: { y: 3 },
            life: 0.5,
            lifeVar: 0.3,
            size: 0.14,
            colors: [0xff8a2a, 0xffc060],
            gravity: -8,
          });
          SFX.sfxExplosion();
        } else {
          this.flares.push({ mesh: m, life: 22, light: null });
          fx.mark(m.position.x, m.position.z, 0.6, 0x2a0e0a, 0.6, g + 0.03);
          m.position.y = g + 0.08;
          m.rotation.z = 1.4;
        }
        this.throws.splice(i, 1);
        if (t.kind === "molotov") this.scene.remove(m);
      }
    }
    // 火焰区域
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i];
      f.life -= dt;
      f.acc += dt;
      if (f.acc > 0.03) {
        f.acc = 0;
        const a = rand(0, 6.28),
          r = Math.sqrt(Math.random()) * f.r;
        const x = f.x + Math.cos(a) * r,
          z = f.z + Math.sin(a) * r,
          y = W.height(x, z);
        fx.spark.emit({
          x,
          y: y + 0.15,
          z,
          n: 2,
          speed: 1.2,
          spread: 0.3,
          vel: { y: 2.6 },
          life: 0.6,
          lifeVar: 0.4,
          size: 0.16,
          sizeVar: 0.08,
          colors: [0xff7a20, 0xffb040, 0xffd060],
          drag: 0.8,
        });
        if (Math.random() < 0.35) fx.smokePuff(x, y + 0.9, z, 1);
      }
      for (const e of this.enemies.list)
        if (dist2(f.x, f.z, e.mesh.position.x, e.mesh.position.z) < f.r) {
          if (e.dead) {
            e.consumed = true;
            continue;
          }
          e.burn = 0.5;
          this.damageEnemy(e, 30 * dt, "fire");
        }
      if (!f.light) {
        f.light = this.fx.lights.acquire();
        if (f.light) {
          f.light.color.setHex(0xff7a28);
          f.light.distance = 18;
        }
      }
      if (f.light) {
        f.light.position.set(f.x, W.height(f.x, f.z) + 1.2, f.z);
        f.light.intensity =
          (f.life > 1 ? 1 : f.life) * (230 + Math.sin(this.time * 37) * 50);
      }
      if (f.life <= 0) {
        this.fx.lights.release(f.light);
        this.fires.splice(i, 1);
      }
    }
    // 照明弹
    for (let i = this.flares.length - 1; i >= 0; i--) {
      const f = this.flares[i];
      f.life -= dt;
      const m = f.mesh;
      if (!f.light) {
        f.light = this.fx.lights.acquire();
        if (f.light) {
          f.light.color.setHex(0xff6a50);
          f.light.distance = 26 * (1 + 0.3 * this.upg.light);
        }
      }
      if (f.light) {
        f.light.position.set(m.position.x, m.position.y + 0.5, m.position.z);
        f.light.intensity = f.life > 2 ? 1 : f.life / 2;
        f.light.intensity *= 330 + Math.sin(this.time * 51) * 60;
      }
      fx.spark.emit({
        x: m.position.x,
        y: m.position.y + 0.1,
        z: m.position.z,
        n: 1,
        speed: 2.5,
        spread: 0.5,
        vel: { y: 2 },
        life: 0.35,
        lifeVar: 0.2,
        size: 0.09,
        colors: [0xff5a3a, 0xffd0c0],
        gravity: -6,
      });
      if (Math.random() < 0.25)
        fx.smokePuff(m.position.x, m.position.y + 0.3, m.position.z, 1);
      if (f.life <= 0) {
        this.fx.lights.release(f.light);
        this.scene.remove(m);
        this.flares.splice(i, 1);
      }
    }
  }

  updatePickups(dt) {
    const P = this.player,
      t = this.time,
      mul = this.survivors.has("scavenger") ? 1.5 : 1;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      if (p.mesh.userData.glow)
        p.mesh.userData.glow.position.y = 0.9 + Math.sin(t * 2 + i) * 0.12;
      if (dist2(p.x, p.z, P.pos.x, P.pos.z) < 1.7 && !P.dead) {
        const amt = Math.round(p.amount * mul);
        if (p.type === "ammo") P.reserve += amt;
        else if (p.type === "scrap") this.res.scrap += amt;
        else if (p.type === "gas") this.res.gas += amt;
        else this.res.parts += amt;
        this.ui.pickup(p.type, amt);
        SFX.sfxClick();
        this.scene.remove(p.mesh);
        this.pickups.splice(i, 1);
      }
    }
    // 救援点动画
    for (const r of this.rescues) {
      if (r.rescued) continue;
      if (r.group.userData.glow)
        r.group.userData.glow.position.y = 2.1 + Math.sin(t * 2.2) * 0.15;
      if (!r.rig.busy() && Math.sin(t * 0.9 + r.x) > 0.96)
        r.rig.once("interact", false, 0.8);
    }
  }
  updateCampVisual(dt) {
    const fl = this.camp?.userData.flames;
    if (fl)
      for (const f of fl) {
        const k =
          0.8 +
          Math.sin(this.time * 13 + f.userData.seed) * 0.2 +
          Math.sin(this.time * 23 + f.userData.seed * 2) * 0.1;
        f.scale.set(k, 0.8 + k * 0.5, k);
      }
    // 车队受损冒烟/起火
    if (this.caravanHp / this.caravanMax < 0.5 && Math.random() < 0.35) {
      const l = this.lightAnchors.lantern;
      this.fx.smokePuff(
        l.x + rand(-1, 1),
        l.y + 0.5,
        l.z + rand(-1, 1),
        1,
        this.caravanHp / this.caravanMax < 0.25,
      );
    }
    if (this.rescues.length)
      for (const r of this.rescues)
        if (Math.random() < 0.3)
          this.fx.embers(r.x + 1.0, this.world.height(r.x, r.z) + 1.0, r.z, 1);
  }

  // ================= 交互 =================
  getInteract() {
    if (this.driving)
      return { kind: "drive-exit", label: "停车下车 · R 加油 · Tab 迁徙地图" };
    const P = this.player;
    if (P.dead) return null;
    const downed = this.survivors.list
      .filter(
        (s) =>
          s.state === "down" &&
          (!s.region || s.region === "convoy" || s.region === this.stageType) &&
          dist2(s.mesh.position.x, s.mesh.position.z, P.pos.x, P.pos.z) < 2.8,
      )
      .sort(
        (a, b) =>
          dist2(a.mesh.position.x, a.mesh.position.z, P.pos.x, P.pos.z) -
          dist2(b.mesh.position.x, b.mesh.position.z, P.pos.x, P.pos.z),
      )[0];
    if (downed)
      return { kind: "revive", survivor: downed, label: `救起 ${downed.def.name} · 按 E` };
    if (this.chronicle.nearby())
      return { kind: "evidence", label: "读取现场记录 · 收入潮痕档案" };
    const actor = this.factions.nearby();
    if (actor)
      return {
        kind: "faction",
        actor,
        label: `与${this.factions.encounter(actor).definition.name}交涉`,
      };
    const station = this.buildings.find(
      (b) =>
        ["stock", "bench", "bed", "farm", "collector"].includes(b.type) &&
        dist2(b.x, b.z, P.pos.x, P.pos.z) < 2.5,
    );
    if (station)
      return {
        kind: ["farm", "collector"].includes(station.type)
          ? "harvest"
          : station.type,
        b: station,
        label:
          station.type === "stock"
            ? "存取据点物资"
            : station.type === "bench"
              ? "工作台 · 整备改装"
              : station.type === "farm"
                ? `采收口粮 · 已存 ${station.stock?.food || 0} / 12`
                : station.type === "collector"
                  ? `提取饮水 · 已存 ${station.stock?.water || 0} / 12`
                  : "在此休息恢复",
      };
    const nearbyVehicle = this.vehicle?.nearVehicle();
    if (nearbyVehicle && !this.key("ShiftLeft"))
      return {
        kind: "drive-enter",
        label: `驾驶${nearbyVehicle.label} · 按住 Shift + E 抢修`,
      };
    for (const r of this.rescues)
      if (!r.rescued && dist2(r.x, r.z, P.pos.x, P.pos.z) < 2.8)
        return {
          kind: "rescue",
          r,
          label: `救出 ${r.def.name} · ${r.def.desc}`,
        };
    let best = null,
      bd = 3.4;
    for (const b of this.buildings) {
      if (b.hp >= b.maxHp - 1 || b.type === "mine") continue;
      const d = dist2(b.x, b.z, P.pos.x, P.pos.z);
      if (d < bd) {
        bd = d;
        best = b;
      }
    }
    if (best)
      return {
        kind: "repair",
        b: best,
        label: `修理 ${best.def.name} · 4 废铁`,
      };
    const n = this.world.caravanNear(P.pos.x, P.pos.z);
    if (
      this.caravanHp < this.caravanMax &&
      dist2(n.x, n.z, P.pos.x, P.pos.z) < 3.6
    )
      return { kind: "caravan", label: "抢修车队 · 5 废铁" };
    const site = this.worldUse?.nearby();
    if (site) return {kind:"environment",site,label:`利用${USE_RULES[site.kind].name} · E 操作 / X 检视准星物件`};
    return null;
  }
  interact() {
    if (this.driving) {
      this.vehicle.exit();
      return;
    }
    if (this.interactCd > 0) return;
    const it = this.getInteract();
    if (!it) return;
    if (it.kind === "environment") { this.ui.showWorldUse?.(it.site); return; }
    if (it.kind === "revive") {
      this.survivors.revive(it.survivor);
      return;
    }
    if (it.kind === "harvest") {
      const key = it.b.type === "farm" ? "food" : "water",
        amount = it.b.stock?.[key] || 0;
      if (!amount) {
        this.toast("当前尚无产出，设施会在每日黎明生产");
        return;
      }
      this.res[key] += amount;
      it.b.stock[key] = 0;
      this.ui.pickup(key, amount);
      this.saveRun();
      return;
    }
    if (it.kind === "evidence") {
      this.chronicle.inspect();
      return;
    }
    if (it.kind === "faction") {
      this.ui.showEncounter(it.actor);
      return;
    }
    if (it.kind === "drive-enter") {
      this.vehicle.board();
      return;
    }
    if (it.kind === "stock") {
      this.ui.showStorage(it.b);
      return;
    }
    if (it.kind === "bench") {
      this.ui.showDawn(this.journeyData());
      return;
    }
    if (it.kind === "bed") {
      if (
        this.enemies.list.some(
          (e) =>
            !e.dead &&
            dist2(
              e.mesh.position.x,
              e.mesh.position.z,
              this.player.pos.x,
              this.player.pos.z,
            ) < 10,
        )
      ) {
        this.toast("附近有敌人，无法安心休息");
        return;
      }
      this.resting = it.b;
      this.toast("正在休息，移动离开或敌人靠近会中止");
      return;
    }
    if (it.kind === "rescue") {
      const r = it.r;
      r.rescued = true;
      this.survivors.join(r.def, r.x, r.z + 0.8, true);
      this.scene.remove(r.group);
      r.rig?.dispose();
      this.rescues.splice(this.rescues.indexOf(r), 1);
      this.stats.saved++;
      this.toast(`${r.def.name}：${r.def.desc}。带他回车队。`);
      SFX.sfxUpgrade();
    } else if (it.kind === "repair") {
      if (this.res.scrap < 4) {
        this.toast("废铁不足");
        return;
      }
      this.res.scrap -= 4;
      const b = it.b;
      b.hp = Math.min(b.maxHp, b.hp + b.maxHp * 0.35);
      SFX.sfxRepair();
      if (b.hp >= b.maxHp - 1 && b.bar) {
        this.scene.remove(b.bar);
        b.bar = null;
      }
    } else if (it.kind === "caravan") {
      if (this.res.scrap < 5) {
        this.toast("废铁不足");
        return;
      }
      this.res.scrap -= 5;
      this.caravanHp = Math.min(this.caravanMax, this.caravanHp + 40);
      SFX.sfxRepair();
    }
    this.interactCd = 0.35;
  }

  // ================= HUD 数据 =================
  compassTargets() {
    const t = [{ x: this.campPos.x, z: this.campPos.z, kind: "home" }];
    if (this.chronicle.marker)
      t.push({
        x: this.chronicle.marker.x,
        z: this.chronicle.marker.z,
        kind: "record",
      });
    const teams = new Set();
    for (const e of this.enemies.list)
      if (!e.dead && e.neutral && e.factionId && !teams.has(e.factionId)) {
        teams.add(e.factionId);
        t.push({ x: e.mesh.position.x, z: e.mesh.position.z, kind: "team" });
      }
    for (const r of this.rescues)
      if (!r.rescued) t.push({ x: r.x, z: r.z, kind: "sos" });
    for (const e of this.enemies.list)
      if (e.carried)
        t.push({ x: e.mesh.position.x, z: e.mesh.position.z, kind: "danger" });
    if (this.surgeWarn)
      t.push({
        x: Math.cos(this.surgeWarn.ang) * 50,
        z: Math.sin(this.surgeWarn.ang) * 50,
        kind: "warn",
      });
    return t;
  }
  hud() {
    const p = this.player;
    return {
      phase: this.phase,
      day: this.day,
      stage: this.world?.cfg.name ?? "",
      timeLeft: Math.max(0, this.timeLeft || 0),
      phaseDur: this.phaseDur || 1,
      res: { ...this.res },
      caravanHp: this.caravanHp,
      caravanMax: this.caravanMax,
      hp: p.hp,
      ammo: p.ammo,
      reserve: p.reserve,
      mag: p.magSize,
      reload:
        p.reload > 0 ? 1 - p.reload / (1.5 * (1 - 0.12 * this.upg.reload)) : -1,
      survivors: this.survivors.list.map((s) => ({
        name: s.def.name,
        title: s.def.title,
        desc: s.def.desc,
        state:
          s.state === "lost"
            ? "lost"
            : s.region && s.region !== "convoy" && s.region !== this.stageType
              ? "stationed"
              : s.state,
        trait: s.def.trait,
      })),
      buildSel: this.buildSel,
      costs: Object.fromEntries(
        Object.keys(BUILD).map((k) => [k, this.cost(k)]),
      ),
      interact: this.getInteract()?.label || "",
      nightMul: this.nightMul,
      spread: p.spread,
      dead: p.dead,
      deadT: p.deadT,
      respawnIn: p.dead ? Math.max(0, 5 - p.deadT) : 0,
    };
  }
}
