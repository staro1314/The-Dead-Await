import * as THREE from "three";
import { G, M, put, V3, rand, pick } from "./util.js";
import { surface } from "./surface.js";
import { Assembly } from "./model-assembly.js";

const PI = Math.PI;

export { makeCaravan } from "./caravan.js";

// ============ 营地陈设 ============
export function makeCamp() {
  const g = new THREE.Group();
  const wood = surface("wood");
  const stone = M(0x5a5954, { rough: 0.95, flat: true });
  const steel = M(0x2b2d2c, { rough: 0.55, metal: 0.6 });
  const canvasM = surface("canvas");
  const owned = [];
  // 篝火：石圈 + 木柴 + 火焰
  const fire = new THREE.Group();
  g.add(fire);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * PI * 2;
    fire.add(
      put(G("ico", 0.16, 0), stone, {
        x: Math.cos(a) * 0.62,
        y: 0.08,
        z: Math.sin(a) * 0.62,
        ry: a,
        s: rand(0.8, 1.2),
      }),
    );
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * PI * 2 + 0.4;
    fire.add(
      put(G("cyl", 0.05, 0.06, 0.75, 7), wood, { y: 0.2, rx: 0.9, ry: a }),
    );
  }
  const flameM = new THREE.MeshBasicMaterial({
    color: 0xff8a2a,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flame2 = new THREE.MeshBasicMaterial({
    color: 0xffd36a,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flames = [];
  for (let i = 0; i < 5; i++) {
    const f = new THREE.Mesh(
      G("cone", 0.14 + i * 0.02, 0.45 + i * 0.1, 7),
      i % 2 ? flame2 : flameM,
    );
    f.position.set(rand(-0.12, 0.12), 0.3, rand(-0.12, 0.12));
    f.userData.seed = rand(10);
    fire.add(f);
    flames.push(f);
  }
  g.userData.flames = flames;
  // 信标杆：远处可见的车队标记
  const beacon = new THREE.Group();
  g.add(beacon);
  beacon.add(put(G("cyl", 0.035, 0.05, 5.2, 8), steel, { y: 2.6 }));
  beacon.add(
    put(G("box", 0.26, 0.2, 0.26), M(0xffb060, { em: 0xff9040, emi: 3 }), {
      y: 5.3,
    }),
  );
  beacon.add(put(G("cyl", 0.16, 0.2, 0.1, 8), steel, { y: 5.46 }));
  beacon.add(put(G("box", 0.5, 0.34, 0.7), steel, { y: 0.17 })); // 发电机
  beacon.position.set(-2.8, 0, 1.6);
  g.userData.beacon = beacon;
  // 帐篷：两片斜面 + 后门帘 + 门帘卷起
  const tent = new THREE.Group();
  g.add(tent);
  const TW = 1.1,
    TH = 1.55,
    TD = 2.2;
  for (const sx of [-1, 1]) {
    const geo = new THREE.PlaneGeometry(TW, TD, 16, 24),
      p = geo.attributes.position,
      uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const u = uv.getX(i),
        v = uv.getY(i);
      const sag = Math.sin(u * PI) * Math.sin(v * PI) * 0.09;
      p.setXYZ(
        i,
        sx * TW * u,
        TH * (1 - u) - sag + Math.sin(v * 32) * Math.sin(u * PI) * 0.012,
        (v - 0.5) * TD,
      );
    }
    geo.computeVertexNormals();
    owned.push(geo);
    tent.add(put(geo, canvasM));
  }
  const back = new THREE.BufferGeometry();
  back.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      [-TW, 0, -TD / 2, TW, 0, -TD / 2, 0, TH, -TD / 2],
      3,
    ),
  );
  back.setAttribute(
    "uv",
    new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1], 2),
  );
  back.computeVertexNormals();
  owned.push(back);
  tent.add(put(back, canvasM));
  tent.add(
    put(G("box", 0.25, TH * 0.8, 0.06), canvasM, {
      x: -TW + 0.12,
      y: TH * 0.42,
      z: TD / 2,
      rz: -0.5,
    }),
  ); // 卷起的门帘
  tent.add(
    put(G("box", 0.25, TH * 0.8, 0.06), canvasM, {
      x: TW - 0.12,
      y: TH * 0.42,
      z: TD / 2,
      rz: 0.5,
    }),
  );
  for (const [px, pz] of [
    [0, TD / 2 + 0.05],
    [0, -TD / 2 - 0.05],
  ])
    tent.add(
      put(G("cyl", 0.022, 0.022, TH + 0.25, 6), steel, {
        x: px,
        y: (TH + 0.25) / 2,
        z: pz,
        rx: pz > 0 ? -0.12 : 0.12,
      }),
    );
  tent.add(
    put(G("rb", 0.6, 0.18, 0.4, 0.06), M(0x3a3f45, { rough: 0.95 }), {
      x: 0.3,
      y: 0.09,
      z: -0.3,
    }),
  ); // 睡袋
  tent.position.set(3.0, 0, -1.2);
  tent.rotation.y = -0.75;
  g.userData.tent = tent;
  // 杂物
  const crates = new THREE.Group();
  g.add(crates);
  for (const [x, y, z] of [
    [-0.6, 0.2, 0],
    [0, 0.2, 0],
    [0.6, 0.2, 0],
    [-0.6, 0.61, 0],
    [0, 0.61, 0],
  ]) {
    crates.add(put(G("rb", 0.5, 0.4, 0.5, 0.03), wood, { x, y, z }));
    for (const dz of [-0.24, 0.24])
      for (const dy of [-0.13, 0.13])
        crates.add(
          put(G("box", 0.52, 0.04, 0.025), steel, { x, y: y + dy, z: z + dz }),
        );
  }
  for (let i = 0; i < 3; i++)
    crates.add(
      put(
        G("rb", 0.18, 0.45, 0.34, 0.04),
        M(0x7a2b22, { rough: 0.7, metal: 0.3 }),
        { x: 1.1, y: 0.22, z: -0.6 + i * 0.4, ry: rand(-0.4, 0.4) },
      ),
    );
  crates.position.set(-0.8, 0, -2.6);
  g.userData.crates = crates;
  const detail = new Assembly(),
    cord = M(0x918264, { rough: 1 });
  // The tent footprint remains unchanged. Guy lines and stakes are outside
  // that footprint but only a few centimetres high, preserving traversal.
  const tentPoint = (p) =>
    new THREE.Vector3(...p)
      .applyEuler(tent.rotation)
      .add(tent.position)
      .toArray();
  for (const side of [-1, 1])
    for (const end of [-1, 1]) {
      detail.rod(
        cord,
        tentPoint([side * 1.0, 0.13, end * 1.0]),
        tentPoint([side * 1.36, 0.02, end * 1.25]),
        0.009,
      );
      detail.rod(
        steel,
        tentPoint([side * 1.36, 0, end * 1.25]),
        tentPoint([side * 1.36, 0.12, end * 1.25]),
        0.015,
      );
    }
  detail.rod(
    steel,
    tentPoint([0, TH + 0.015, -1.17]),
    tentPoint([0, TH + 0.015, 1.17]),
    0.025,
  );
  // Generator cage, cooling slots, fuel cap and cable spool.
  for (const x of [-3.06, -2.54])
    for (const z of [1.22, 1.98])
      detail.rod(steel, [x, 0.05, z], [x, 0.48, z], 0.025);
  for (const z of [1.22, 1.98])
    detail.rod(steel, [-3.06, 0.48, z], [-2.54, 0.48, z], 0.025);
  detail.box(surface("paint"), [0.45, 0.11, 0.57], [-2.8, 0.4, 1.6], 0.025);
  detail.cylinder(steel, 0.04, 0.04, 0.025, [-2.71, 0.47, 1.45]);
  for (let n = 0; n < 6; n++)
    detail.box(
      M(0x151c1b, { rough: 0.9 }),
      [0.01, 0.016, 0.2],
      [-3.057, 0.15 + n * 0.027, 1.6],
    );
  detail.cylinder(wood, 0.22, 0.22, 0.07, [-1.85, 0.25, 1.9], [0, 0, PI / 2]);
  detail.cylinder(wood, 0.22, 0.22, 0.07, [-2.1, 0.25, 1.9], [0, 0, PI / 2]);
  detail.cylinder(steel, 0.13, 0.13, 0.25, [-1.97, 0.25, 1.9], [0, 0, PI / 2]);
  // Merge static camp geometry while retaining the five animated flames.
  g.updateMatrixWorld(true);
  const staticMeshes = [];
  g.traverse((o) => {
    if (o.isMesh && !flames.includes(o)) staticMeshes.push(o);
  });
  for (const o of staticMeshes) {
    const geo = o.geometry.clone().applyMatrix4(o.matrixWorld);
    detail.add(o.material, geo);
    o.removeFromParent();
  }
  owned.forEach((geo) => geo.dispose());
  detail.finish(g);
  const disposeStatic = g.userData.dispose;
  g.userData.dispose = () => {
    disposeStatic();
    flameM.dispose();
    flame2.dispose();
  };
  return g;
}

// ============ 建造物 ============
export function makeBuilding(type) {
  const g = new THREE.Group();
  const PI2 = Math.PI;
  const steel = M(0x2f3130, { rough: 0.55, metal: 0.6 });
  const rust = M(0x5c4330, { rough: 0.85, metal: 0.25 });
  const conc = M(0x6a6862, { rough: 0.92 });
  const sand = M(0x59543e, { rough: 1 });
  const wood = surface("wood");
  if (type === "farm") {
    g.add(put(G("box", 1.7, 0.24, 1.5), wood, { y: 0.18 }));
    g.add(
      put(G("box", 1.55, 0.08, 1.35), M(0x302a20, { rough: 1 }), { y: 0.34 }),
    );
    const leaf = M(0x63784a, { rough: 1 });
    leaf.side = THREE.DoubleSide;
    for (const x of [-0.5, 0, 0.5])
      for (const z of [-0.4, 0.1, 0.5])
        for (let i = 0; i < 4; i++)
          g.add(
            put(G("plane", 0.14, 0.32), leaf, {
              x,
              y: 0.49,
              z,
              ry: i * Math.PI * 0.5,
              rx: 0.4,
            }),
          );
  } else if (type === "collector") {
    g.add(put(G("cyl", 0.33, 0.33, 0.95, 16), surface("steel"), { y: 0.5 }));
    g.add(
      put(G("cone", 0.66, 0.42, 20), surface("canvas"), {
        y: 1.28,
        rx: Math.PI,
      }),
    );
    for (const x of [-0.6, 0.6])
      for (const z of [-0.6, 0.6])
        g.add(put(G("cyl", 0.025, 0.025, 1.5, 8), steel, { x, y: 0.75, z }));
    g.add(
      put(G("cyl", 0.025, 0.025, 0.3, 8), steel, {
        y: 0.25,
        z: 0.42,
        rx: Math.PI / 2,
      }),
    );
  } else if (type === "stock") {
    g.add(put(G("rb", 1.35, 0.85, 1.15, 0.04), wood, { y: 0.48 }));
    for (const x of [-0.46, 0.46])
      g.add(put(G("box", 0.08, 0.88, 1.19), steel, { x, y: 0.48 }));
    g.add(put(G("box", 0.22, 0.15, 0.035), steel, { y: 0.58, z: 0.6 }));
    g.add(put(G("box", 1.42, 0.09, 1.22), wood, { y: 0.94 }));
  } else if (type === "bench") {
    g.add(put(G("box", 1.6, 0.12, 0.85), wood, { y: 0.94 }));
    for (const x of [-0.65, 0.65])
      for (const z of [-0.3, 0.3])
        g.add(put(G("box", 0.08, 0.9, 0.08), steel, { x, y: 0.45, z }));
    g.add(put(G("rb", 0.35, 0.18, 0.28, 0.02), steel, { x: 0.4, y: 1.09 }));
    g.add(
      put(G("cyl", 0.035, 0.035, 0.4, 10), steel, {
        x: 0.4,
        y: 1.14,
        rz: Math.PI / 2,
      }),
    );
    g.add(
      put(G("rb", 0.5, 0.16, 0.25, 0.02), M(0x4b5142, { rough: 0.9 }), {
        x: -0.35,
        y: 1.07,
        z: 0.1,
      }),
    );
  } else if (type === "bed") {
    g.add(put(G("rb", 0.8, 0.12, 1.9, 0.04), surface("canvas"), { y: 0.43 }));
    g.add(
      put(G("rb", 0.65, 0.1, 0.35, 0.06), surface("canvas"), {
        y: 0.53,
        z: -0.65,
      }),
    );
    for (const x of [-0.35, 0.35])
      for (const z of [-0.7, 0.7])
        g.add(put(G("cyl", 0.025, 0.025, 0.4, 8), steel, { x, y: 0.2, z }));
  } else if (type === "wall") {
    // 混凝土隔离墩 + 沙袋 + 废铁板
    g.add(put(G("rb", 2.0, 0.95, 0.7, 0.08), conc, { y: 0.47 }));
    g.add(put(G("rb", 2.0, 0.14, 0.9, 0.05), conc, { y: 0.07 }));
    for (let i = 0; i < 4; i++)
      g.add(
        put(G("cap", 0.15, 0.36), sand, {
          x: -0.72 + i * 0.48,
          y: 1.12,
          rz: PI / 2,
          sx: 0.9,
          sz: 0.75,
        }),
      );
    for (let i = 0; i < 3; i++)
      g.add(
        put(G("cap", 0.15, 0.36), sand, {
          x: -0.48 + i * 0.48,
          y: 1.38,
          z: 0.02,
          rz: PI / 2,
          sx: 0.9,
          sz: 0.75,
        }),
      );
    g.add(
      put(G("box", 0.9, 0.9, 0.04), rust, {
        x: 0.45,
        y: 1.45,
        z: -0.1,
        rx: -0.12,
        ry: 0.05,
      }),
    );
    for (const sx of [-1, 1])
      g.add(put(G("box", 0.08, 2.1, 0.08), steel, { x: sx * 0.95, y: 1.05 }));
  } else if (type === "turret") {
    // 自动机枪塔：弹药箱基座 + 转塔 + 枪管
    g.add(
      put(G("rb", 1.3, 0.7, 1.2, 0.06), M(0x3a4034, { rough: 0.9 }), {
        y: 0.35,
      }),
    );
    g.add(
      put(G("rb", 0.7, 0.4, 0.6, 0.05), M(0x3f4636, { rough: 0.9 }), {
        x: 0.2,
        y: 0.9,
        z: 0.15,
        ry: 0.3,
      }),
    );
    g.add(put(G("cyl", 0.22, 0.22, 0.5, 12), steel, { y: 1.05 }));
    const head = new THREE.Group();
    head.position.y = 1.35;
    g.add(head);
    head.add(put(G("rb", 0.5, 0.36, 0.62, 0.08), steel, { y: 0.1 }));
    head.add(
      put(
        G("cyl", 0.035, 0.035, 0.9, 8),
        M(0x1b1c1c, { rough: 0.45, metal: 0.75 }),
        { y: 0.16, z: 0.62, rx: PI / 2 },
      ),
    );
    head.add(put(G("box", 0.16, 0.24, 0.1), rust, { y: 0.1, z: -0.3 })); // 弹链盒
    head.add(
      put(G("box", 0.06, 0.06, 0.06), M(0xff2a1a, { em: 0xff2010, emi: 2 }), {
        y: 0.32,
        z: -0.1,
      }),
    );
    head.add(put(G("box", 0.04, 0.1, 0.22), steel, { y: 0.26, z: 0.1 })); // 瞄具
    g.userData.head = head;
  } else if (type === "spike") {
    g.add(
      put(G("box", 1.9, 0.06, 1.9), M(0x35332f, { rough: 0.9 }), { y: 0.03 }),
    );
    for (let i = 0; i < 6; i++)
      for (let j = 0; j < 6; j++) {
        if ((i + j) % 2 && Math.abs(i - 2.5) < 1) continue;
        g.add(
          put(G("cone", 0.045, 0.38, 5), rust, {
            x: -0.75 + i * 0.3,
            y: 0.22,
            z: -0.75 + j * 0.3,
            rx: rand(-0.2, 0.2),
            rz: rand(-0.2, 0.2),
          }),
        );
      }
  } else if (type === "light") {
    // 探照灯：立柱 + 灯头 + 电缆盘
    g.add(put(G("rb", 0.7, 0.3, 0.7, 0.05), steel, { y: 0.15 }));
    g.add(put(G("cyl", 0.05, 0.07, 3.4, 8), steel, { y: 1.9 }));
    const head = new THREE.Group();
    head.position.set(0, 3.6, 0.1);
    head.rotation.x = 0.75;
    g.add(head);
    head.add(
      put(
        G("cyl", 0.3, 0.36, 0.34, 16),
        M(0x3b3e3a, { rough: 0.6, metal: 0.5 }),
        { rx: PI / 2 },
      ),
    );
    head.add(
      put(G("disc", 0.28, 16), M(0xfff1d0, { em: 0xffe6b8, emi: 3.5 }), {
        z: 0.18,
      }),
    );
    head.add(put(G("box", 0.5, 0.06, 0.3), steel, { y: -0.32 }));
    g.add(
      put(G("cyl", 0.3, 0.3, 0.16, 12), wood, {
        x: 0.5,
        y: 0.3,
        z: 0.4,
        rz: PI / 2,
      }),
    );
    g.userData.head = head;
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(5.2, 12, 24, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xffe0a8,
        transparent: true,
        opacity: 0.022,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    cone.rotation.x = PI / 2;
    cone.position.z = 6;
    head.add(cone);
    g.userData.cone = cone;
  } else if (type === "fire") {
    // 火盆
    g.add(
      put(
        G("cyl", 0.42, 0.5, 0.5, 14),
        M(0x3a3128, { rough: 0.9, metal: 0.3 }),
        { y: 0.5 },
      ),
    );
    for (const sx of [-1, 1])
      g.add(put(G("box", 0.06, 0.5, 0.06), steel, { x: sx * 0.3, y: 0.25 }));
    g.add(
      put(G("disc", 0.4, 14), M(0x2a1a12, { rough: 1 }), {
        y: 0.76,
        rx: -PI / 2,
      }),
    );
  } else if (type === "mine") {
    g.add(
      put(
        G("cyl", 0.3, 0.34, 0.1, 14),
        M(0x2f3329, { rough: 0.7, metal: 0.3 }),
        { y: 0.05 },
      ),
    );
    g.add(
      put(G("sph", 0.04, 6, 4), M(0xff2a1a, { em: 0xff2010, emi: 2.5 }), {
        y: 0.11,
      }),
    );
  }
  return g;
}

// ============ 拾取物 ============
let _glow = null;
function glowSprite(color) {
  if (!_glow) {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const x = c.getContext("2d"),
      gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, "rgba(255,255,255,1)");
    gr.addColorStop(0.35, "rgba(255,255,255,0.45)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    x.fillStyle = gr;
    x.fillRect(0, 0, 64, 64);
    _glow = new THREE.CanvasTexture(c);
  }
  const sp = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: _glow,
      color,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  sp.scale.setScalar(0.9);
  return sp;
}
export function makePickup(type) {
  if (type === "food" || type === "water") {
    const root = new THREE.Group(),
      mat = M(type === "food" ? 0x8f7849 : 0x416d77, {
        rough: 0.7,
        metal: 0.12,
      });
    root.add(put(G("rb", 0.55, 0.32, 0.4, 0.025), mat, { y: 0.18 }));
    for (const x of [-0.16, 0, 0.16])
      root.add(
        put(
          G("cyl", 0.06, 0.06, 0.23, 10),
          M(type === "food" ? 0xb4a47e : 0x81a9af, { rough: 0.5 }),
          { x, y: 0.43 },
        ),
      );
    return root;
  }
  if (type === "ammo") {
    const box = new THREE.Group(),
      steel = M(0x414d38, { rough: 0.85, metal: 0.15 });
    box.add(put(G("rb", 0.5, 0.25, 0.32, 0.025), steel, { y: 0.14 }));
    box.add(put(G("box", 0.52, 0.04, 0.34), steel, { y: 0.29 }));
    for (const x of [-0.14, 0.14])
      box.add(
        put(G("box", 0.025, 0.25, 0.33), M(0x9c966d, { rough: 0.8 }), {
          x,
          y: 0.14,
        }),
      );
    return box;
  }
  const g = new THREE.Group();
  const rust = M(0x5c4330, { rough: 0.85, metal: 0.3 });
  const steel = M(0x33383a, { rough: 0.55, metal: 0.6 });
  const wood = M(0x55402c, { rough: 0.9 });
  if (type === "scrap") {
    g.add(put(G("box", 0.7, 0.1, 0.5), rust, { y: 0.05, ry: 0.3 }));
    g.add(
      put(G("cyl", 0.07, 0.07, 0.6, 8), steel, {
        y: 0.18,
        rx: PI / 2 + 0.1,
        rz: 0.4,
      }),
    );
    g.add(
      put(G("box", 0.4, 0.2, 0.3), rust, { x: 0.1, y: 0.2, z: -0.1, ry: -0.5 }),
    );
    g.add(
      put(G("box", 0.5, 0.04, 0.4), steel, {
        x: -0.1,
        y: 0.36,
        rx: 0.2,
        rz: 0.15,
      }),
    );
  } else if (type === "gas") {
    g.add(
      put(
        G("rb", 0.17, 0.46, 0.34, 0.03),
        M(0x7c2a20, { rough: 0.6, metal: 0.3 }),
        { y: 0.23 },
      ),
    );
    g.add(put(G("box", 0.16, 0.04, 0.2), steel, { y: 0.48 }));
    g.add(put(G("cyl", 0.03, 0.03, 0.08, 8), steel, { y: 0.5, z: -0.12 }));
  } else if (type === "parts") {
    g.add(put(G("rb", 0.6, 0.5, 0.6, 0.03), wood, { y: 0.25 }));
    g.add(put(G("box", 0.62, 0.06, 0.62), steel, { y: 0.12 }));
    g.add(put(G("box", 0.62, 0.06, 0.62), steel, { y: 0.4 }));
    g.add(put(G("cyl", 0.08, 0.08, 0.3, 8), rust, { y: 0.6, rz: PI / 2 }));
  }
  const sp = glowSprite(
    type === "scrap" ? 0x9ad6ff : type === "gas" ? 0xffb060 : 0x9dffb0,
  );
  sp.position.y = 0.9;
  g.add(sp);
  g.userData.glow = sp;
  return g;
}

// 被困的幸存者：路边油桶火堆旁
export function makeRescueSpot(survivorMesh) {
  const g = new THREE.Group();
  const barrel = put(
    G("cyl", 0.3, 0.3, 0.9, 14),
    M(0x3d2a22, { rough: 0.9, metal: 0.3 }),
    { x: 1.0, y: 0.45 },
  );
  g.add(barrel);
  g.add(
    put(G("disc", 0.27, 14), M(0xffa040, { em: 0xff8020, emi: 3 }), {
      x: 1.0,
      y: 0.91,
      rx: -PI / 2,
    }),
  );
  survivorMesh.position.y = -0.42;
  g.add(survivorMesh);
  const sp = glowSprite(0x9ad6ff);
  sp.position.y = 2.1;
  sp.scale.setScalar(1.6);
  g.add(sp);
  g.userData.glow = sp;
  return g;
}
