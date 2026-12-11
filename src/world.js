import { registerUseSite } from "./environment-use.js";
import * as THREE from "three";
import {
  G,
  M,
  put,
  V3,
  RNG,
  makeNoise,
  mergeParts,
  smooth,
  lerp,
  detailAlbedo,
} from "./util.js";
import { buildRoadside } from "./roadside.js";
import { buildVegetationTrees, buildUnderstory } from "./vegetation.js";
import {
  buildWaterfront,
  waterfrontTerrain,
  WATERFRONT_TYPES,
} from "./waterfront.js";

export const CELL = 2; // 建造/寻路格边长
export const GN = 60; // 格数
export const GMIN = -60; // 网格原点
export const MAP_R = 66; // 可活动半径

const idx = (i, j) => j * GN + i;
export const cellOf = (x, z) => [
  Math.floor((x - GMIN) / CELL),
  Math.floor((z - GMIN) / CELL),
];
export const cellCenter = (i, j) => [
  GMIN + (i + 0.5) * CELL,
  GMIN + (j + 0.5) * CELL,
];

// 地形类型：影响地势、资源与敌人
export const STAGE_TYPES = {
  outskirts: {
    name: "城郊",
    desc: "开阔废墟，资源均衡，尸群从四面逼近",
    fuel: 2,
    trees: 34,
    rescues: 1,
  },
  gas: {
    name: "加油站",
    desc: "地势平坦开阔，汽油丰富，但尸群更多",
    fuel: 2,
    trees: 14,
    rescues: 1,
    gas: 4,
  },
  valley: {
    name: "山口",
    desc: "北面山脊形成天然屏障，只能守住隘口；资源贫瘠",
    fuel: 3,
    trees: 26,
    rescues: 1,
  },
  hospital: {
    name: "废弃医院",
    desc: "楼内藏有零件与被困者，疾行者出没",
    fuel: 3,
    trees: 20,
    rescues: 2,
    parts: 2,
  },
  forest: {
    name: "枯林",
    desc: "废铁堆积在林间，视野受阻，能见度低",
    fuel: 2,
    trees: 120,
    rescues: 1,
    scrap: 4,
  },
  harbor: {
    name: "沿海港区",
    desc: "集装箱堆场、深水泊位和陆侧高架；装卸通道可通行车队，货堆间可搜刮物资",
    fuel: 3,
    trees: 12,
    rescues: 2,
    parts: 3,
    scrap: 3,
  },
  coast: {
    name: "海岸停泊点",
    desc: "海岸灌丛与小艇停泊点，沿陆路迁徙，搜索岸边补给",
    fuel: 2,
    trees: 30,
    rescues: 1,
    gas: 2,
  },
  river: {
    name: "河岸货运站",
    desc: "小艇停靠河岸，带坡道的桥梁跨越河道，可驾车驶上桥面",
    fuel: 2,
    trees: 24,
    rescues: 1,
    scrap: 2,
  },
};

export class World {
  constructor(scene, type, seed) {
    this.scene = scene;
    this.type = type;
    this.seed = seed;
    this.cfg = STAGE_TYPES[type] || STAGE_TYPES.outskirts;
    this.rng = RNG(seed);
    const n = makeNoise((seed % 997) + 1);
    const baseH = (x, z) =>
      n(x * 0.03 + 3, z * 0.03 + 3) * 3.6 + n(x * 0.11 + 7, z * 0.11 + 7) * 0.7;
    this.h0 = baseH(0, 0);
    this.height = (x, z) => {
      let h = baseH(x, z);
      if (type === "valley") {
        const d = (z + 21) / 5;
        h +=
          14 * Math.exp(-d * d) * (1 - 0.92 * Math.exp(-(((x - 3) / 8) ** 2)));
      }
      h = lerp(h, this.h0, smooth(17, 8, Math.hypot(x, z))); // 营地平整
      const f = { gas: [17, -9], hospital: [-21, 13] }[type];
      if (f)
        h = lerp(h, this.h0, smooth(15, 6, Math.hypot(x - f[0], z - f[1])));
      return h;
    };
    waterfrontTerrain(this, this.height);
    this.group = new THREE.Group();
    scene.add(this.group);
    this.solid = new Uint8Array(GN * GN); // 0 可通行 / 1 陡坡 / 2 静态障碍
    this.colliders = []; // {x,z,r} 圆形碰撞体（玩家/拾取判定）
    this.lootSpots = [];
    this.useSites = []; // 推荐放置高价值物资的位置
    this._merged = [];
    this._materials = [];
    this.roadA = this.rng.range(0, Math.PI * 2);
    if (WATERFRONT_TYPES.has(type)) this.roadA = 0;
    this.caravanPos = V3(
      -Math.sin(this.roadA) * 4,
      0,
      -Math.cos(this.roadA) * 4,
    );
    this.caravanPos.y = this.height(this.caravanPos.x, this.caravanPos.z);
    this.sA = Math.sin(this.roadA);
    this.cA = Math.cos(this.roadA);
    this.buildTerrain();
    buildRoadside(this);
    buildWaterfront(this);
    this.buildProps();
    this.computeSolid();
  }

  roadDist(x, z) {
    return Math.abs(x * this.cA - z * this.sA);
  }

  buildTerrain() {
    const SIZE = 160,
      SEG = 150;
    const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position,
      col = new Float32Array(pos.count * 3);
    const n = makeNoise((this.seed % 997) + 1);
    const grass = new THREE.Color(
      this.type === "forest"
        ? 0x24301f
        : this.type === "gas"
          ? 0x2e3126
          : 0x2b3425,
    );
    const mud = new THREE.Color(0x3a3128),
      rock = new THREE.Color(0x45433f),
      road = new THREE.Color(0x443b31),
      conc = new THREE.Color(0x565450);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        z = pos.getZ(i),
        h = (this.terrainHeight || this.height)(x, z);
      pos.setY(i, h);
      const slope =
        Math.abs(this.height(x + 1.2, z) - h) +
        Math.abs(this.height(x, z + 1.2) - h);
      const t = n(x * 0.08 + 50, z * 0.08 + 50) * 0.5 + 0.5;
      c.copy(grass).lerp(mud, t);
      if (this.type === "harbor") c.copy(conc).lerp(mud, t * 0.18);
      c.lerp(rock, smooth(0.9, 1.9, slope));
      const rd = this.roadDist(x, z);
      c.lerp(road, smooth(3.4, 2.0, rd));
      c.multiplyScalar(1 - 0.16 * Math.exp(-(((rd - 0.9) / 0.3) ** 2))); // 车辙
      if (this.type === "gas")
        c.lerp(mud, smooth(18, 6, Math.hypot(x - 17, z + 9)) * 0.7);
      if (this.type === "hospital")
        c.lerp(conc, smooth(13, 5, Math.hypot(x + 21, z - 13)) * 0.8);
      const v = 0.84 + 0.32 * (n(x * 0.6, z * 0.6, 2) * 0.5 + 0.5);
      col[i * 3] = c.r * v;
      col[i * 3 + 1] = c.g * v;
      col[i * 3 + 2] = c.b * v;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const tex = detailAlbedo();
    tex.repeat.set(64, 64);
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.97,
        metalness: 0,
        map: tex,
      }),
    );
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.terrain = mesh;
  }

  // 采样一个“适合放东西”的地面点
  findSpot(minR, maxR, roadMin = 3.6, tries = 60) {
    const rng = this.rng;
    for (let k = 0; k < tries; k++) {
      const a = rng.range(0, Math.PI * 2),
        r = rng.range(minR, maxR);
      const x = Math.cos(a) * r,
        z = Math.sin(a) * r;
      if (this.roadDist(x, z) < roadMin) continue;
      if (!this.isClear(x, z, 1.4)) continue;
      return V3(x, this.height(x, z), z);
    }
    return null;
  }
  isClear(x, z, r = 1) {
    const onDock=this.isDock?.(x,z)===true;
    if (this.isWater?.(x, z)&&!onDock) return false;
    const [i, j] = cellOf(x, z);
    if (i < 0 || j < 0 || i >= GN || j >= GN) return false;
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        const ii = i + di,
          jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= GN || jj >= GN) return false;
        const s = this.solid[idx(ii, jj)];
        if (s === 1&&!onDock) return false;
        if (
          s === 2 &&
          Math.hypot(x - cellCenter(ii, jj)[0], z - cellCenter(ii, jj)[1]) <
            r + 1.4
        )
          return false;
      }
    for (const c of this.colliders)
      if (Math.hypot(x - c.x, z - c.z) < r + c.r + 0.6) return false;
    return true;
  }
  blockCircle(x, z, r) {
    for (let j = 0; j < GN; j++)
      for (let i = 0; i < GN; i++) {
        const [cx, cz] = cellCenter(i, j);
        if (Math.hypot(cx - x, cz - z) < r + 0.5) this.solid[idx(i, j)] = 2;
      }
  }
  computeSolid() {
    for (let j = 0; j < GN; j++)
      for (let i = 0; i < GN; i++) {
        if (this.solid[idx(i, j)] === 2) continue;
        const x = GMIN + i * CELL,
          z = GMIN + j * CELL;
        if (this.isWater?.(x + CELL / 2, z + CELL / 2)) {
          this.solid[idx(i, j)] = 1;
          continue;
        }
        const a = this.height(x, z),
          b = this.height(x + CELL, z),
          c = this.height(x, z + CELL),
          d = this.height(x + CELL, z + CELL);
        if (Math.max(a, b, c, d) - Math.min(a, b, c, d) > 2.3)
          this.solid[idx(i, j)] = 1;
      }
  }
  // 建造格的平整度
  cellFlat(i, j) {
    const x = GMIN + i * CELL,
      z = GMIN + j * CELL;
    const a = this.height(x, z),
      b = this.height(x + CELL, z),
      c = this.height(x, z + CELL),
      d = this.height(x + CELL, z + CELL);
    return Math.max(a, b, c, d) - Math.min(a, b, c, d) < 1.1;
  }
  // 点是否落在车队车身范围内
  inCaravan(x, z, margin = 0) {
    if (this.vehicleBodies)
      return this.vehicleBodies.some((b) => {
        const dx = x - b.x,
          dz = z - b.z,
          c = Math.cos(b.yaw),
          s = Math.sin(b.yaw);
        return (
          Math.abs(dx * c - dz * s) < b.halfWidth + margin &&
          Math.abs(dx * s + dz * c) < b.halfLength + margin
        );
      });
    const dx = x - this.caravanPos.x,
      dz = z - this.caravanPos.z;
    const lx = dx * this.cA - dz * this.sA,
      lz = dx * this.sA + dz * this.cA;
    return (
      Math.abs(lx) < 1.45 + margin &&
      ((-3.9 - margin < lz && lz < 3.9 + margin) ||
        (4 - margin < lz && lz < 8.5 + margin) ||
        (10.3 - margin < lz && lz < 14.8 + margin))
    );
  }
  // 车队表面上离点最近的位置（用于贴边判定）
  caravanNear(x, z) {
    if (this.vehicleBodies) {
      let best = null,
        dist = Infinity;
      for (const b of this.vehicleBodies) {
        const dx = x - b.x,
          dz = z - b.z,
          c = Math.cos(b.yaw),
          s = Math.sin(b.yaw),
          lx = Math.max(-b.halfWidth, Math.min(b.halfWidth, dx * c - dz * s)),
          lz = Math.max(-b.halfLength, Math.min(b.halfLength, dx * s + dz * c));
        const p = { x: b.x + lx * c + lz * s, z: b.z - lx * s + lz * c },
          d = Math.hypot(x - p.x, z - p.z);
        if (d < dist) {
          dist = d;
          best = p;
        }
      }
      return best;
    }
    const dx = x - this.caravanPos.x,
      dz = z - this.caravanPos.z;
    let lx = dx * this.cA - dz * this.sA,
      lz = dx * this.sA + dz * this.cA;
    lx = Math.max(-1.3, Math.min(1.3, lx));
    lz = Math.max(-3.7, Math.min(14.6, lz));
    return {
      x: this.caravanPos.x + lx * this.cA + lz * this.sA,
      z: this.caravanPos.z - lx * this.sA + lz * this.cA,
    };
  }

  buildProps() {
    const rng = this.rng,
      H = this.height;
    const rockM = M(0x47463f, { rough: 0.95, flat: true });
    const woodD = M(0x3d3024, { rough: 1 }),
      rustD = M(0x5a3f2b, { rough: 0.9, metal: 0.2 }),
      rubber = M(0x131313, { rough: 0.95 });
    const used = [];
    const PI2 = Math.PI / 2;
    const free = (x, z, r) =>
      Math.hypot(x, z) > 13 &&
      this.roadDist(x, z) > 3.6 &&
      !this.isDock?.(x,z) &&
      !used.some((u) => Math.hypot(u[0] - x, u[1] - z) < r + u[2]) &&
      (!WATERFRONT_TYPES.has(this.type) ||
        (this.isClear(x, z, r) &&
          !this.isBridge(x, z) &&
          !this.roadClearance(x, z)));
    const take = (x, z, r) => used.push([x, z, r]);

    // —— 枯树（合并为单个几何体）——
    const trees = [];
    for (let k = 0, placed = 0; k < 900 && placed < this.cfg.trees; k++) {
      const x = rng.range(-66, 66),
        z = rng.range(-66, 66),
        s = rng.range(0.7, 1.5);
      if (!free(x, z, 1.2)) continue;
      if (this.type === "harbor" && x > -33 && Math.abs(z) < 49) continue;
      if (Math.abs(H(x, z) - H(x + 1, z)) > 1.2) continue;
      placed++;
      take(x, z, 0.3);
      const y = H(x, z),
        ry = rng.range(0, 6.28);
      trees.push({ x, z, ry, s });
      const nb = 3 + (rng.chance(0.5) ? 1 : 0);
      for (let b = 0; b < nb; b++) {
        const th = rng.range(0.6, 1.1),
          ph = rng.range(0, 6.28),
          len = rng.range(0.9, 1.6) * s,
          sy = rng.range(1.8, 3.2) * s;
        const dir = [
          Math.sin(th) * Math.sin(ph),
          Math.cos(th),
          Math.sin(th) * Math.cos(ph),
        ];
        // Preserve the established RNG stream so existing region seeds retain
        // their wrecks, loot anchors and static collision layout.
      }
      this.colliders.push({ x, z, r: 0.28 });
    }
    buildVegetationTrees(this, trees);

    // —— 岩石 ——
    const rocks = [];
    for (let k = 0, placed = 0; k < 400 && placed < 26; k++) {
      const x = rng.range(-64, 64),
        z = rng.range(-64, 64),
        s = rng.range(0.5, 1.9);
      if (!free(x, z, s)) continue;
      placed++;
      take(x, z, s);
      rocks.push({
        geo: this.rockGeo(placed),
        x,
        y: H(x, z) - 0.15 * s,
        z,
        ry: rng.range(0, 6.28),
        s: s * 0.8,
      });
      this.colliders.push({ x, z, r: s * 0.78 });
      if (s > 1.4) this.blockCircle(x, z, s * 0.7);
    }
    if (rocks.length) {
      this.addMerged(rocks, rockM, false, "rock");
      rocks.forEach((p) => p.geo.dispose());
    }

    // —— 碎屑杂物 ——
    const debrisW = [],
      debrisR = [],
      debrisB = [];
    for (let k = 0, placed = 0; k < 300 && placed < 70; k++) {
      const x = rng.range(-62, 62),
        z = rng.range(-62, 62),
        rd = this.roadDist(x, z);
      if (
        Math.hypot(x, z) < 9 ||
        !this.isClear(x, z, 0.1) ||
        this.isBridge?.(x, z) ||
        this.roadClearance?.(x, z)
      )
        continue;
      placed++;
      const y = H(x, z),
        a = rng.range(0, 6.28);
      const t = rng();
      if (t < 0.4)
        debrisW.push({
          geo: G("box", 1.3, 0.06, 0.18),
          x,
          y: y + 0.03,
          z,
          ry: a,
          rz: rng.range(-0.1, 0.1),
        });
      else if (t < 0.6) {
        debrisB.push({
          geo: G("torus", 0.32, 0.11),
          x,
          y: y + 0.11,
          z,
          rx: PI2,
          ry: a,
        });
      } else if (t < 0.8)
        debrisR.push({
          geo: G("cyl", 0.3, 0.3, 0.9, 10),
          x,
          y: y + 0.3,
          z,
          rx: rng.chance(0.5) ? PI2 : 0,
          ry: a,
        });
      else
        debrisW.push({ geo: G("box", 0.4, 0.2, 0.2), x, y: y + 0.1, z, ry: a });
    }
    if (debrisW.length) this.addMerged(debrisW, woodD, false, "wood");
    if (debrisR.length) this.addMerged(debrisR, rustD, true, "metal");
    if (debrisB.length) this.addMerged(debrisB, rubber, false, "rubber");

    // —— 路灯 ——
    const lamps = [];
    for (let t = -56; t <= 56; t += 16) {
      const off = (rng.chance(0.5) ? 1 : -1) * 3.9;
      const x = this.sA * t + this.cA * off,
        z = this.cA * t - this.sA * off;
      if (Math.hypot(x, z) < 24 || !this.isClear(x, z, 0.5)) continue;
      if (this.roadClearance?.(x, z)) continue;
      const y = H(x, z),
        lean = rng.range(-0.12, 0.12),
        toward = -Math.sign(off);
      lamps.push({
        geo: G("cyl", 0.06, 0.1, 6.2, 8),
        x,
        y: y + 3.1,
        z,
        rz: lean,
      });
      const hx = x + this.cA * toward * 0.8,
        hz = z - this.sA * toward * 0.8;
      lamps.push({
        geo: G("box", 1.6, 0.09, 0.09),
        x: (x + hx) / 2,
        y: y + 6.15,
        z: (z + hz) / 2,
        ry: this.roadA,
      });
      lamps.push({
        geo: G("box", 0.55, 0.16, 0.28),
        x: hx,
        y: y + 6.06,
        z: hz,
        ry: this.roadA,
      });
      this.colliders.push({ x, z, r: 0.18 });
    }
    if (lamps.length)
      this.addMerged(lamps, M(0x33383a, { rough: 0.6, metal: 0.6 }), true, "lamp");

    // —— 废弃汽车 ——
    const wrecks = rng.int(3, 6);
    for (let k = 0, placed = 0; k < 200 && placed < wrecks; k++) {
      const p = this.findSpot(17, 58, 3.8, 30);
      if (!p) continue;
      if (this.isBridge?.(p.x, p.z) || this.roadClearance?.(p.x, p.z)) continue;
      placed++;
      take(p.x, p.z, 2.2);
      const wreck = this.makeWreck(p.x, p.z, rng.range(0, 6.28), rng);
      this.group.add(wreck);
      const site = registerUseSite(this,"wreck",p.x,p.z,{remove:()=>{wreck.visible=false;}});
      this.colliders.push({ x: p.x, z: p.z, r: 1.7, useId:site.id });
      this.blockCircle(p.x, p.z, 1.2);
      this.lootSpots.push({ x: p.x + 2.3, z: p.z + 1.5, kind: "wreck" });
    }

    if (this.type === "hospital") this.buildHospital();
    if (this.type === "gas") this.buildGasStation();
    this.buildGrass();
  }

  addMerged(parts, material, shadow = true, useKind = null) {
    const m = new THREE.Mesh(mergeParts(parts), material);
    m.castShadow = shadow;
    m.receiveShadow = true;
    this._merged.push(m.geometry);
    this.group.add(m);
    if (useKind) {
      let offset=0;
      for (const part of parts) {
        const count=part.geo.index?.count || part.geo.attributes.position.count;
        const start=offset;offset+=count;
        let x=part.x,z=part.z;
        if (useKind === "lamp") {
          const post=this.colliders.find(c=>c.r===.18 && Math.hypot(c.x-x,c.z-z)<2);
          if (post) {x=post.x;z=post.z;}
        }
        const positions=m.geometry.attributes.position;
        const original=positions.array.slice(start*3,(start+count)*3);
        const site=registerUseSite(this,useKind,x,z,{
          remove:()=>{for(let v=start;v<start+count;v++)positions.setXYZ(v,x,this.height(x,z),z);positions.needsUpdate=true;},
          move:(dx,dz)=>{for(let v=0;v<count;v++)positions.setXYZ(start+v,original[v*3]+dx,original[v*3+1]+this.height(part.x+dx,part.z+dz)-this.height(part.x,part.z),original[v*3+2]+dz);positions.needsUpdate=true;m.geometry.computeBoundingSphere();},
        });
        for (const collider of this.colliders)
          if (Math.hypot(collider.x-x,collider.z-z)<.1 && !collider.useId) collider.useId=site.id;
      }
    }
    return m;
  }

  // Region-owned instanced understory, generated after solid architecture.
  buildGrass() {
    buildUnderstory(this);
  }

  rockGeo(seed) {
    const key = "rock" + (seed % 5);
    const geo = G("ico", 1, 1).clone();
    const p = geo.attributes.position,
      v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const h =
        Math.sin(
          Math.round(v.x * 10) * 12.9 +
            Math.round(v.y * 10) * 78.2 +
            Math.round(v.z * 10) * 37.7 +
            seed,
        ) *
          0.5 +
        0.5;
      v.multiplyScalar(0.82 + h * 0.3);
      v.y *= 0.72;
      v.x *= 1.15;
      p.setXYZ(i, v.x, v.y, v.z);
    }
    geo.computeVertexNormals();
    return geo;
  }

  makeWreck(x, z, ry, rng) {
    const g = new THREE.Group();
    const paint = M(rng.pick([0x4a3b32, 0x33403c, 0x3e3a44, 0x4b4636]), {
      rough: 0.85,
      metal: 0.2,
    });
    const rust = M(0x5a3f2b, { rough: 0.95 }),
      glass = M(0x0e1416, { rough: 0.2, metal: 0.5 }),
      rubber = M(0x131313, { rough: 0.95 });
    g.add(put(G("rb", 1.9, 0.6, 4.3, 0.2), paint, { y: 0.66 }));
    g.add(put(G("rb", 1.7, 0.62, 2.0, 0.25), paint, { y: 1.2, z: 0.1 }));
    g.add(put(G("box", 1.6, 0.5, 0.04), glass, { z: 1.1, y: 1.22, rx: -0.3 }));
    g.add(put(G("box", 1.6, 0.5, 0.04), glass, { z: -0.92, y: 1.22, rx: 0.3 }));
    g.add(put(G("box", 1.85, 0.5, 0.05), rust, { x: 0.84, y: 0.95, z: 0.1 }));
    g.add(
      put(G("rb", 1.7, 0.12, 1.2, 0.04), rust, { y: 1.3, z: 1.75, rx: 0.9 }),
    ); // 掀开的引擎盖
    for (const [sx, z] of [
      [-0.9, 1.4],
      [0.9, 1.4],
      [-0.9, -1.4],
      [0.9, -1.4],
    ]) {
      if (rng.chance(0.15)) continue;
      g.add(
        put(G("cyl", 0.34, 0.34, 0.24, 14), rubber, {
          x: sx,
          y: 0.3,
          z,
          rz: Math.PI / 2,
        }),
      );
    }
    g.position.set(x, this.height(x, z), z);
    g.rotation.y = ry;
    g.rotation.z = rng.range(-0.07, 0.07);
    return g;
  }

  // 混凝土废墟墙：底层条带 + 立柱 + 楼层横梁，顶部随机坍塌
  ruinWall(parts, x0, z0, x1, z1, hgt) {
    const dx = x1 - x0,
      dz = z1 - z0,
      L = Math.hypot(dx, dz),
      ux = dx / L,
      uz = dz / L,
      ry = Math.atan2(ux, uz);
    const rng = this.rng,
      y0 = this.h0;
    const seg = (t, len, y, h, w = 0.6) =>
      parts.push({
        geo: G("box", w, h, len),
        x: x0 + ux * t,
        y: y0 + y,
        z: z0 + uz * t,
        ry,
      });
    seg(L / 2, L, 0.55, 1.1); // 底层
    seg(L / 2, L, 3.25, 0.7, 0.8); // 二层楼板梁
    for (let t = 0; t <= L + 0.1; t += 3) {
      const full = rng.chance(0.55);
      seg(t, 0.75, (full ? hgt : 3.6) / 2 + 0, full ? hgt : 3.6, 0.75);
      if (full && rng.chance(0.6)) seg(t + 1.5, 3, hgt - 0.3, 0.6);
      else if (rng.chance(0.3))
        parts.push({
          geo: G("box", 0.05, 0.9, 0.05),
          x: x0 + ux * (t + 1),
          y: y0 + hgt - 0.3,
          z: z0 + uz * (t + 1),
          rx: 0.3,
          rz: 0.2,
        });
    }
    // 标记为静态障碍
    for (let t = 0; t <= L; t += 0.5)
      this.blockCircle(x0 + ux * t, z0 + uz * t, -0.2);
  }

  buildHospital() {
    const parts = [],
      cx = -21,
      cz = 13,
      rng = this.rng;
    const y0 = this.h0;
    // 倒 “U” 形，南侧留出入口
    this.ruinWall(parts, cx - 10, cz - 8, cx + 10, cz - 8, 6.6); // 北墙
    this.ruinWall(parts, cx - 10, cz - 8, cx - 10, cz + 4, 6.6); // 西墙
    this.ruinWall(parts, cx + 10, cz - 8, cx + 10, cz - 1, 5.2); // 东墙（半截）
    this.ruinWall(parts, cx + 10, cz + 4, cx + 3, cz + 4, 4.2); // 南墙东段
    this.ruinWall(parts, cx - 10, cz + 4, cx - 5, cz + 4, 4.2); // 南墙西段
    // 楼板碎块、门牌
    parts.push({
      geo: G("box", 6, 0.3, 4),
      x: cx + 4,
      y: y0 + 3.3,
      z: cz - 4,
      rz: 0.06,
    });
    parts.push({
      geo: G("box", 3, 0.3, 2),
      x: cx - 6,
      y: y0 + 3.4,
      z: cz - 6,
      rx: -0.1,
    });
    this.addMerged(parts, M(0x5b5953, { rough: 0.95 }));
    // 红十字门牌
    const sign = put(G("box", 0.2, 2.2, 1.6), M(0xd9d6cf, { rough: 0.8 }), {
      x: cx + 10.4,
      y: y0 + 4.6,
      z: cz - 4.5,
    });
    this.group.add(sign);
    const cross = put(G("box", 0.22, 0.5, 1.2), M(0xb3241f, { rough: 0.7 }), {
      x: cx + 10.4,
      y: y0 + 4.7,
      z: cz - 4.5,
    });
    this.group.add(cross);
    this.colliders.push({ x: cx + 10.4, z: cz - 4.5, r: 0.3 });
    this.lootSpots.push(
      { x: cx - 3, z: cz - 2, kind: "indoor" },
      { x: cx + 4, z: cz + 0.5, kind: "indoor" },
      { x: cx - 6, z: cz + 1.5, kind: "indoor" },
    );
  }

  buildGasStation() {
    const cx = 17,
      cz = -9,
      y0 = this.h0;
    const steel = M(0x3b3e3b, { rough: 0.6, metal: 0.5 }),
      conc = M(0x5f5d57, { rough: 0.92 }),
      rust = M(0x5a3f2b, { rough: 0.9 });
    const parts = [];
    for (const [dx, dz] of [
      [-5, -3],
      [5, -3],
      [-5, 3],
      [5, 3],
    ]) {
      parts.push({
        geo: G("box", 0.5, 5, 0.5),
        x: cx + dx,
        y: y0 + 2.5,
        z: cz + dz,
      });
      this.blockCircle(cx + dx, cz + dz, 0.3);
      this.colliders.push({ x: cx + dx, z: cz + dz, r: 0.35 });
    }
    parts.push({ geo: G("box", 12, 0.7, 8.4), x: cx, y: y0 + 5.35, z: cz });
    parts.push({ geo: G("box", 12.2, 0.3, 8.6), x: cx, y: y0 + 5.8, z: cz });
    // 加油岛
    parts.push({ geo: G("box", 5, 0.25, 1.6), x: cx, y: y0 + 0.12, z: cz });
    this.addMerged(parts, steel);
    for (const dx of [-1.2, 1.2]) {
      const pump = put(
        G("rb", 0.7, 1.5, 0.5, 0.06),
        M(0x742b22, { rough: 0.7 }),
        { x: cx + dx, y: y0 + 1, z: cz },
      );
      this.group.add(pump);
      this.blockCircle(cx + dx, cz, 0.1);
      this.group.add(
        put(G("box", 0.5, 0.3, 0.02), M(0x9fe0c0, { em: 0x6fc0a0, emi: 0.5 }), {
          x: cx + dx,
          y: y0 + 1.35,
          z: cz + 0.26,
        }),
      );
    }
    // 便利店小屋
    const shop = put(G("rb", 7, 3.2, 5, 0.1), conc, {
      x: cx - 1,
      y: y0 + 1.6,
      z: cz - 8.5,
    });
    this.group.add(shop);
    this.blockCircle(cx - 1, cz - 8.5, 2.6);
    this.colliders.push({ x: cx - 1, z: cz - 8.5, r: 2.6 });
    this.group.add(
      put(G("box", 5.6, 1.4, 0.05), M(0x0e1416, { rough: 0.2, metal: 0.5 }), {
        x: cx - 1,
        y: y0 + 1.7,
        z: cz - 5.97,
      }),
    );
    this.group.add(
      put(G("box", 3, 0.8, 0.06), rust, {
        x: cx + 3,
        y: y0 + 1.0,
        z: cz - 5.95,
        rx: 0.3,
      }),
    );
    this.lootSpots.push(
      { x: cx, z: cz, kind: "indoor" },
      { x: cx - 3, z: cz - 4, kind: "indoor" },
      { x: cx + 4, z: cz + 5, kind: "indoor" },
    );
  }

  dispose() {
    this.scene.remove(this.group);
    this._merged.forEach((g) => g.dispose());
    this.terrain.geometry.dispose();
    this.terrain.material.dispose();
    this._materials.forEach((m) => m.dispose());
    this._vegetationTextures?.forEach((t) => t.dispose());
    this.group.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
    });
  }
}
