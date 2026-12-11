import { RESOURCE_NAMES } from "./survival-system.js";
import { createEnvironmentPanel } from "./environment-panel.js";
import { commandCrew, navigation, renderExpeditionBrief } from "./expedition-controls.js";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { Game, BUILD } from "./game.js";
import { FX } from "./fx.js";
import { STAGE_TYPES } from "./world.js";
import { setWaterfrontReference } from "./waterfront.js";
import { loadMonsters } from "./creatures.js";
import { clamp, lerp, smooth, wrapPI, V3 } from "./util.js";
import * as SFX from "./audio.js";
import { loadCharacters, ROSTER, updateRigs, rigCount } from "./characters.js";
import { createReferenceCombat } from "./reference/combat.js";
import { setHumanWeapon } from "./real-human.js";
import { readSave } from "./expedition.js";

const $ = (id) => document.getElementById(id);
const canvas = $("game-canvas");
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x6a7480, 0.013);
const camera = new THREE.PerspectiveCamera(
  62,
  innerWidth / innerHeight,
  0.1,
  420,
);
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: "high-performance",
});
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.info.autoReset = false;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

// ============ 固定光源组（数量恒定，避免着色器反复重编译）============
const hemi = new THREE.HemisphereLight(0x93a0ad, 0x2a2a24, 0.75);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xd9d2c4, 2.3);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, {
  left: -46,
  right: 46,
  top: 46,
  bottom: -46,
  near: 1,
  far: 140,
});
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
const flash = new THREE.SpotLight(0xfff0d6, 0, 50, 0.46, 0.55, 2);
flash.castShadow = true;
flash.shadow.mapSize.set(1024, 1024);
flash.shadow.bias = -0.0005;
flash.shadow.camera.near = 0.5;
flash.shadow.camera.far = 50;
scene.add(flash, flash.target);
const spots = [];
for (let i = 0; i < 2; i++) {
  const s = new THREE.SpotLight(0xffe6b8, 0, 42, 0.34, 0.5, 1.3);
  scene.add(s, s.target);
  spots.push(s);
}
const fireLight = new THREE.PointLight(0xff9a4d, 0, 19, 2);
scene.add(fireLight);
const beaconLight = new THREE.PointLight(0xffb060, 0, 22, 2);
scene.add(beaconLight);

// 渐变天穹：地平线亮、天顶暗，随昼夜变色（替代死板的纯色背景）
const skyUni = {
  top: { value: new THREE.Color(0x7d8a98) },
  bot: { value: new THREE.Color(0xaab2b8) },
  glow: { value: new THREE.Color(0x000000) },
  glowK: { value: 0 },
};
const skyDome = new THREE.Mesh(
  new THREE.SphereGeometry(330, 32, 16),
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: skyUni,
    vertexShader:
      "varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform vec3 top; uniform vec3 bot; uniform vec3 glow; uniform float glowK; varying vec3 vP;
    void main(){ vec3 d = normalize(vP); float t = pow(clamp(d.y, 0.0, 1.0), 0.45);
      vec3 c = mix(bot, top, t);
      float sun = pow(max(dot(d, normalize(vec3(-0.5, 0.12, 0.4))), 0.0), 6.0);      // 低角度的余晖
      c += glow * sun * glowK;
      gl_FragColor = vec4(c, 1.0); }`,
  }),
);
skyDome.frustumCulled = false;
skyDome.renderOrder = -10;
scene.add(skyDome);
// 星空
const starGeo = new THREE.BufferGeometry(),
  sp = new Float32Array(900 * 3);
for (let i = 0; i < 900; i++) {
  const a = Math.random() * 6.283,
    e = Math.acos(Math.random() * 0.95),
    r = 380;
  sp.set(
    [
      Math.cos(a) * Math.sin(e) * r,
      Math.cos(e) * r + 20,
      Math.sin(a) * Math.sin(e) * r,
    ],
    i * 3,
  );
}
starGeo.setAttribute("position", new THREE.BufferAttribute(sp, 3));
const stars = new THREE.Points(
  starGeo,
  new THREE.PointsMaterial({
    color: 0xbfcbe6,
    size: 1.3,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0,
    fog: false,
  }),
);
scene.add(stars);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(
  new UnrealBloomPass(
    new THREE.Vector2(innerWidth, innerHeight),
    0.42,
    0.5,
    0.86,
  ),
);
composer.addPass(new OutputPass());
const fx = new FX(scene);

// ============ 游戏与界面 ============
let game,
  combat,
  playing = false,
  paused = false;
let resumeRequested = false,
  journeyOpen = false,
  storageOpen = false;
let dossierOpen = false,
  dossierActor = null;
const ui = {
  showJournal: () => openDossier(),
  showWorldUse: site => openEnvironment(site),
  showEncounter: (actor) => openDossier(actor),
  toast: (m) => toast(m),
  banner: (m, k = "") => banner(m, k),
  sub: (m) => bannerSub(m),
  alert: (m, k = "warn") => alertMsg(m, k),
  hurt: () => {
    hurtT = 1;
  },
  hit: (head, dmg) => hitmark(head, dmg),
  pickup: (type, amt) => note(type, amt),
  caravanHit: () => {
    flashEl.style.transition = "none";
    flashEl.style.opacity = "1";
    requestAnimationFrame(() => {
      flashEl.style.transition = "opacity .6s";
      flashEl.style.opacity = "0";
    });
  },
  sfx: (kind) => SFX[kind](),
  onBuildSel: () => {},
  onBuildChange: () => {},
  showDawn: (d) => openDawn(d),
  showOver: (d) => openOver(d),
  showStorage: (b) => openStorage(b),
};
let charId = localStorage.getItem("long-night-caravan-char") || ROSTER[0].id;
if (!ROSTER.some((r) => r.id === charId)) charId = ROSTER[0].id;
function bootGame() {
  game = new Game({ scene, camera, fx, ui, charId });
  game.loadStage("outskirts"); // 菜单背景：真实的营地场景
}
window.__lnc = {
  get game() {
    return game;
  },
  get combat() {
    return combat;
  },
  ui,
  scene,
  camera,
  renderer,
  rigCount,
  get playing() {
    return playing;
  },
};

const hurtEl = $("hurt"),
  flashEl = $("flash");
let hurtT = 0;
const HOTKEYS = [
  "wall",
  "spike",
  "turret",
  "fire",
  "light",
  "mine",
  "stock",
  "bench",
  "bed",
];
const GLYPH = {
  wall: "▦",
  spike: "⩙",
  turret: "⌖",
  fire: "♨",
  light: "◉",
  mine: "◉",
};
GLYPH.mine = "✦";
GLYPH.stock = "▣";
GLYPH.bench = "⚒";
GLYPH.bed = "▱";
const RES_NAME = {
  ...RESOURCE_NAMES,
  scrap: "废铁",
  gas: "汽油",
  parts: "零件",
  ammo: "弹药",
  food: "口粮",
  water: "饮水",
};
const BEST_KEY = "long-night-caravan-best";

// —— 建造栏 ——
const hotbar = $("hotbar");
for (const [id, type] of [
  ["farm-select", "farm"],
  ["collector-select", "collector"],
]) {
  $(id).title = BUILD[type].desc;
  $(id).addEventListener("click", () => {
    if (playing && !paused && !game.driving) game.selectBuild(type);
  });
}
HOTKEYS.forEach((k, i) => {
  const d = BUILD[k],
    el = document.createElement("div");
  el.className = "slot";
  el.dataset.b = k;
  el.innerHTML = `<span class="k">${i + 1}</span><div class="g">${GLYPH[k]}</div><div class="n">${d.name}</div><div class="c">${d.cost}</div>`;
  el.title = d.desc;
  el.addEventListener("click", () => {
    if (playing && !paused) game.selectBuild(k);
  });
  hotbar.appendChild(el);
});

// —— 罗盘 ——
const compass = $("compass-inner"),
  CPP = 360 / 140; // 每度像素（可视 ±70°）
const CARD = [
  ["北", "N"],
  ["东北", "NE"],
  ["东", "E"],
  ["东南", "SE"],
  ["南", "S"],
  ["西南", "SW"],
  ["西", "W"],
  ["西北", "NW"],
];
const cardEls = [];
for (let k = 0; k < 16; k++) {
  const el = document.createElement("span");
  const a = Math.PI - (k * Math.PI) / 8; // 世界角：北 = -Z = π，顺时针递减
  if (k % 2 === 0) {
    el.className = "card";
    el.textContent = CARD[k / 2][0];
  } else el.textContent = "·";
  compass.appendChild(el);
  cardEls.push({ el, a });
}
const markEls = [];
for (let k = 0; k < 8; k++) {
  const el = document.createElement("span");
  el.style.display = "none";
  compass.appendChild(el);
  markEls.push(el);
}
function updateCompass(h) {
  const p = game.player,
    yaw = p.yaw,
    W = compass.parentElement.clientWidth;
  for (const c of cardEls) {
    let off = (wrapPI(c.a - yaw) * 180) / Math.PI;
    if (Math.abs(off) > 72) {
      c.el.style.display = "none";
      continue;
    }
    c.el.style.display = "";
    c.el.style.left = W / 2 + off * CPP + "px";
  }
  const tg = game.compassTargets();
  markEls.forEach((el, i) => {
    const t = tg[i];
    if (!t) {
      el.style.display = "none";
      return;
    }
    const off =
      (wrapPI(Math.atan2(t.x - p.pos.x, t.z - p.pos.z) - yaw) * 180) / Math.PI;
    const x = W / 2 + clamp(off, -68, 68) * CPP;
    el.style.display = "";
    el.className = "mark " + t.kind;
    el.style.left = x + "px";
    if (Math.abs(off) > 72) el.style.opacity = "0.45";
    else el.style.opacity = "";
    if (t.kind === "home")
      el.title = `${Math.round(Math.hypot(t.x - p.pos.x, t.z - p.pos.z))} m`;
  });
}

// —— 各类提示 ——
const bannerEl = $("banner"),
  bannerSubEl = $("banner-sub"),
  alertEl = $("alert"),
  toastEl = $("toast");
let bannerT = 0,
  subT = 0,
  alertT = 0,
  toastT = 0,
  noteY = 0;
function banner(m, k) {
  bannerEl.textContent = m;
  bannerEl.className = k + " show";
  bannerT = 3.2;
}
function bannerSub(m) {
  bannerSubEl.textContent = m;
  bannerSubEl.classList.add("show");
  subT = 4.5;
}
function alertMsg(m, k) {
  alertEl.textContent = m;
  alertEl.className = k + " show";
  alertT = 3.4;
}
function toast(m) {
  toastEl.textContent = m;
  toastEl.classList.add("show");
  toastT = 2.4;
}
function note(type, amt) {
  const el = document.createElement("div");
  el.className = "note";
  el.textContent = `+${amt} ${RES_NAME[type]}`;
  el.style.top = (noteY % 4) * 22 + "px";
  noteY++;
  $("res-notes").appendChild(el);
  setTimeout(() => el.remove(), 1300);
}
const hm = $("hitmarker"),
  dmgPop = $("dmg-pop");
let hmT = null;
function hitmark(head, dmg) {
  hm.className = "show" + (head ? " head" : "");
  clearTimeout(hmT);
  hmT = setTimeout(() => (hm.className = ""), 180);
  dmgPop.textContent = "-" + Math.round(dmg || 0);
  dmgPop.className = "";
  void dmgPop.offsetWidth;
  dmgPop.className = "show" + (head ? " head" : "");
}

// —— 文本缓存更新 ——
const set = (el, v) => {
  if (el._v !== v) {
    el._v = v;
    el.textContent = v;
  }
};
const E = {};
[
  "day-label",
  "stage-label",
  "phase-label",
  "time-text",
  "time-fill",
  "caravan-fill",
  "caravan-text",
  "res-scrap",
  "res-gas",
  "res-parts",
  "hp-fill",
  "hp-text",
  "ammo",
  "mag",
  "reload-lab",
  "interact",
  "interact-text",
  "respawn",
  "build-hint",
  "crosshair",
].forEach((id) => (E[id] = $(id)));
let rosterSig = "";
function updateHUD() {
  const h = game.hud();
  let progress=document.getElementById("work-progress");
  if(!progress){progress=document.createElement("div");progress.id="work-progress";document.getElementById("hud").append(progress);}
  const work=game.worldUse?.job;
  const condition=game.survival.state;
  progress.textContent=work?`作业中 ${Math.ceil(work.left)} 秒 · 移动取消`:`体力 ${Math.round(condition.stamina)} · 疲劳 ${Math.round(condition.fatigue)} · X 环境利用与制作`;

  let guidance = document.getElementById("navigation-guidance");
  if (!guidance) {
    guidance = document.createElement("div");
    guidance.id = "navigation-guidance";
    guidance.style.cssText = "position:fixed;top:100px;left:50%;transform:translateX(-50%);background:#14201ee8;color:#eee;padding:10px 18px;border:1px solid #9aaf82;pointer-events:none;z-index:20;font-size:14px";
    document.getElementById("hud").append(guidance);
  }
  const nav = navigation(game);
  guidance.textContent = nav.name
    ? `目的地：${nav.name} · ${Math.abs(nav.angle)<.25 ? "↑ 直行" : nav.angle>0 ? "← 左转" : "→ 右转"} · 距公路出口 ${Math.round(nav.distance)} 米 · T 集合 / Tab 队伍与地图`
    : "Tab 地图与目的地 · T 集合 · E 上下车";
  if (!document.pointerLockElement && playing && !paused)
    guidance.textContent += " · 点击画面锁定鼠标 / 按住中键拖动视角";
  $("vehicle-status").classList.toggle("hidden", !game.driving);
  if (game.driving)
    $("vehicle-status").textContent =
      `${game.vehicle.active.label} · ${Math.round(Math.abs(game.vehicle.speed) * 3.6)} km/h · ${game.vehicle.active.isBoat?"燃料":"油箱"} ${game.vehicle.tank.toFixed(1)} / ${game.vehicle.maxTank} L · 空格刹车 · E 下车 · R 加油 · ${game.vehicle.active.isBoat?"水域导航":"K 队友跟随"}`;
  set(E["day-label"], `第 ${h.day} 天`);
  set(E["stage-label"], h.stage);
  const mm = Math.floor(h.timeLeft / 60),
    ss = Math.floor(h.timeLeft % 60),
    tstr = `${mm}:${ss < 10 ? "0" : ""}${ss}`;
  const k = clamp(1 - h.timeLeft / h.phaseDur, 0, 1);
  if (h.phase === "day") {
    set(E["phase-label"], "距离黄昏");
    E["time-fill"].style.width = (1 - k) * 100 + "%";
  } else if (h.phase === "night") {
    set(E["phase-label"], "坚持到天亮");
    E["time-fill"].style.width = k * 100 + "%";
  } else {
    set(E["phase-label"], h.phase === "dusk" ? "夜幕降临" : "");
    E["time-fill"].style.width = (h.phase === "dusk" ? k : 0) + "%";
  }
  set(E["time-text"], tstr);
  const cr = h.caravanHp / h.caravanMax;
  E["caravan-fill"].style.width = clamp(cr, 0, 1) * 100 + "%";
  E["caravan-fill"].style.background =
    cr > 0.5 ? "var(--amber)" : cr > 0.25 ? "#c9842a" : "var(--red)";
  set(E["caravan-text"], `${Math.ceil(h.caravanHp)} / ${h.caravanMax}`);
  set(E["res-scrap"], Math.floor(h.res.scrap));
  set(E["res-gas"], h.res.gas);
  set(E["res-parts"], h.res.parts);
  set(
    $("provisions"),
    `口粮 ${h.res.food} · 饮水 ${h.res.water} · 黎明按随行人数消耗`,
  );
  set(E["hp-text"], Math.ceil(h.hp));
  E["hp-fill"].style.width = clamp(h.hp / 100, 0, 1) * 100 + "%";
  E["hp-fill"].className = h.hp < 35 ? "low" : "";
  set(E["ammo"], h.ammo);
  set(E["mag"], `/ ${h.mag} · 备弹 ${h.reserve}`);
  E["reload-lab"].style.visibility = h.reload >= 0 ? "visible" : "hidden";
  // 建造栏
  hotbar.querySelectorAll(".slot").forEach((el) => {
    const t = el.dataset.b,
      c = h.costs[t];
    el.classList.toggle("sel", h.buildSel === t);
    el.classList.toggle("cant", h.res.scrap < c);
    set(el.querySelector(".c"), c);
  });
  E["build-hint"].classList.toggle("hidden", !h.buildSel);
  if (h.buildSel) {
    const why = game.ghostOk
      ? ""
      : game.canBuild(game.ghostCell?.[0], game.ghostCell?.[1]);
    set(
      E["build-hint"],
      `${BUILD[h.buildSel].name}：${why || "左键放置 · 绿色圈为作用范围"}`,
    );
  }
  // 互动
  E["interact"].classList.toggle("hidden", !h.interact);
  set(E["interact-text"], h.interact);
  E["respawn"].classList.toggle("hidden", !h.dead);
  if (h.dead)
    set(E["respawn"], `你倒下了 · ${Math.ceil(h.respawnIn)} 秒后被拖回车队`);
  // 准星扩散
  const g = 6 + h.spread * 900;
  E.crosshair.children[0].style.transform = `translateY(${-g - 8}px)`;
  E.crosshair.children[1].style.transform = `translateY(${g}px)`;
  E.crosshair.children[2].style.transform = `translateX(${-g - 8}px)`;
  E.crosshair.children[3].style.transform = `translateX(${g}px)`;
  // 幸存者
  const sig = h.survivors.map((s) => s.name + s.state).join("|");
  if (sig !== rosterSig) {
    rosterSig = sig;
    const ST = {
      camp: "在营地",
      follow: "跟你走",
      wagon: "篷车里",
      driver: "驾驶队友车",
      towagon: "回篷车",
      return: "跑回来",
      down: "倒地 · 按 E 救援",
      snatched: "被掳走！",
      lost: "已失去",
      stationed: "留守外地据点",
    };
    const colors = [
      "#b58a5a",
      "#9aa3a8",
      "#7fa08a",
      "#a8786a",
      "#8a8fa8",
      "#a89a6a",
      "#8d8a80",
      "#9a8a98",
    ];
    $("roster").innerHTML =
      `<h4>幸存者队伍 · ${h.survivors.filter((s) => s.state !== "lost").length} 人</h4>` +
      h.survivors
        .map(
          (s, i) =>
            `<div class="sv ${s.state === "snatched" ? "snatched" : s.state === "lost" ? "lost" : ""}" title="${s.desc}">
        <div class="av" style="background:${colors[i % colors.length]}">${s.name[0]}</div>
        <div><div class="nm">${s.name}</div><div class="tt">${s.title} · ${s.desc}</div></div>
        <div class="st">${ST[s.state] || ""}</div></div>`,
        )
        .join("");
  }
  updateCompass(h);
  // 受击红晕 + 低血量常驻
  hurtT = Math.max(0, hurtT - 0.035);
  hurtEl.style.opacity = Math.max(
    hurtT * 0.9,
    h.hp < 40 && !h.dead ? (1 - h.hp / 40) * 0.6 : 0,
  );
}

// ============ 氛围与光照 ============
const A = {
  day: {
    top: 0x6f7d8c,
    bot: 0xb4bcc2,
    den: 0.011,
    sun: 0xe6e0d4,
    sunI: 3.6,
    hemiI: 0.55,
    hemiSky: 0x9aa7b3,
    exp: 1.16,
  },
  dusk: {
    top: 0x3b2f45,
    bot: 0xd07a44,
    den: 0.015,
    sun: 0xe8803a,
    sunI: 2.2,
    hemiI: 0.42,
    hemiSky: 0xc07a55,
    exp: 1.03,
  },
  night: {
    top: 0x01030a,
    bot: 0x0d1826,
    den: 0.028,
    sun: 0x5a6f9f,
    sunI: 0.34,
    hemiI: 0.14,
    hemiSky: 0x3a4660,
    exp: 1.16,
  },
};
const cA = new THREE.Color(),
  cB = new THREE.Color(),
  cC = new THREE.Color(),
  tmpV = V3(),
  tmpD = V3();
let mix = 0.55,
  mixSmooth = 0.55,
  time = 0;
// A generated overcast sky provides broad reflections on steel, glazing and
// water. PMREM is built once; its intensity follows the existing day/night mix.
const envCanvas = document.createElement("canvas");
envCanvas.width = 512;
envCanvas.height = 256;
const envContext = envCanvas.getContext("2d");
const envGradient = envContext.createLinearGradient(0, 0, 0, 256);
envGradient.addColorStop(0, "#8c9ba8");
envGradient.addColorStop(0.48, "#d8d5c3");
envGradient.addColorStop(0.53, "#777c70");
envGradient.addColorStop(1, "#282d27");
envContext.fillStyle = envGradient;
envContext.fillRect(0, 0, 512, 256);
const envSource = new THREE.CanvasTexture(envCanvas);
envSource.mapping = THREE.EquirectangularReflectionMapping;
envSource.colorSpace = THREE.SRGBColorSpace;
const pmrem = new THREE.PMREMGenerator(renderer),
  environment = pmrem.fromEquirectangular(envSource);
scene.environment = environment.texture;
envSource.dispose();
pmrem.dispose();
function updateAtmosphere(dt) {
  time += dt;
  let target = 0.55;
  if (game.phase === "day") target = 0;
  else if (game.phase === "dusk")
    target = clamp(1 - game.timeLeft / game.phaseDur, 0, 1);
  else if (game.phase === "night" || game.phase === "over") target = 1;
  else if (game.phase === "dawn") target = 0.12;
  mix += (target - mix) * Math.min(1, dt * (game.phase === "dusk" ? 2.2 : 0.5));
  mixSmooth = smooth(0, 1, mix);
  const k = mixSmooth; // 0 白天 → 1 夜晚
  scene.environmentIntensity = lerp(0.55, 0.055, k);
  for (const material of game.caravan?.userData.lights || [])
    material.emissiveIntensity = lerp(0.35, 2, k);
  const duskK = Math.sin(k * Math.PI); // 黄昏色偏
  const mix3 = (pa, pb, w1 = 1, w2 = 0.55) => {
    cA.set(pa)
      .lerp(cC.set(A.night[pb]), k * w1)
      .lerp(cB.set(A.dusk[pb]), duskK * w2);
    return cA;
  };
  skyUni.top.value.copy(mix3(A.day.top, "top", 1, 0.7));
  skyUni.bot.value.copy(mix3(A.day.bot, "bot"));
  skyUni.glowK.value = duskK;
  skyUni.glow.value.set(0xff8a3a);
  scene.fog.color.copy(skyUni.bot.value).multiplyScalar(0.9);
  skyDome.position.copy(camera.position);
  scene.fog.density =
    lerp(A.day.den, A.night.den, k) +
    duskK * 0.0025 +
    (game.world?.type === "forest" ? 0.004 : 0);
  cA.set(A.day.sun)
    .lerp(cC.set(A.night.sun), k)
    .lerp(cB.set(A.dusk.sun), duskK * 0.9);
  sun.color.copy(cA);
  sun.intensity = lerp(A.day.sunI, A.night.sunI, k) * (1 - duskK * 0.25);
  hemi.intensity = lerp(A.day.hemiI, A.night.hemiI, k) * (1 - duskK * 0.2);
  hemi.color
    .set(A.day.hemiSky)
    .lerp(cC.set(A.night.hemiSky), k)
    .lerp(cB.set(A.dusk.hemiSky), duskK * 0.5);
  renderer.toneMappingExposure = lerp(A.day.exp, A.night.exp, k);
  stars.material.opacity = clamp((k - 0.75) * 4, 0, 0.85);
  // 阴影相机跟随玩家
  const p = game.player.pos;
  sun.position.set(p.x - 18, p.y + 30, p.z + 14);
  sun.target.position.set(p.x, p.y, p.z);
  // 夜间光源
  const P = game.player;
  if (game.lightAnchors) {
    const L = game.lightAnchors;
    fireLight.position.set(L.fire.x, L.fire.y + 1.1, L.fire.z);
    fireLight.intensity = game.driving
      ? 0
      : lerp(20, 150, k) *
        (0.86 + Math.sin(time * 13) * 0.08 + Math.sin(time * 29) * 0.06);
    beaconLight.position.set(L.beacon.x, L.beacon.y + 5.3, L.beacon.z);
    beaconLight.intensity = game.driving
      ? 0
      : lerp(4, 110, k) * (0.92 + Math.sin(time * 7) * 0.08);
  }
  // Retain skin/scale detail under the near-field torch instead of clipping to white.
  const fl = k * 90;
  flash.intensity = game.phase === "menu" ? 0 : fl;
  tmpV.copy(P.eye).addScaledVector(P.camDir, 0.4);
  flash.position.copy(tmpV);
  flash.target.position.copy(tmpV).addScaledVector(P.camDir, 24);
  // 探照灯：最近的两座获得真实光源
  const ls = game.buildings
    .filter((b) => b.type === "light")
    .sort((a, b) => dist2(a, P) - dist2(b, P));
  spots.forEach((s, i) => {
    const b = ls[i];
    if (!b || k < 0.04) {
      s.intensity = 0;
      return;
    }
    const head = b.mesh.userData.head,
      q = head.getWorldQuaternion(new THREE.Quaternion());
    tmpD.set(0, 0, 1).applyQuaternion(q);
    head.getWorldPosition(tmpV).addScaledVector(tmpD, 0.4);
    s.position.copy(tmpV);
    s.target.position.copy(tmpV).addScaledVector(tmpD, 9);
    s.intensity = k * 1500;
  });
  return k;
}
function dist2(a, b) {
  return Math.hypot(a.x - b.pos.x, a.z - b.pos.z);
}

let environmentScreen = null;
function closeEnvironment() {
  environmentScreen?.remove(); environmentScreen=null;
  releaseControls(); paused=false;game.paused=false;lock();
}
function openEnvironment(site = game.worldUse.inspect()) {
  if(environmentScreen || game.driving) return;
  releaseControls();paused=true;game.paused=true;unlock();
  environmentScreen=createEnvironmentPanel(game,site,closeEnvironment);
  document.body.append(environmentScreen);
}
// ============ 面板 ============
function openDawn(d) {
  releaseControls();
  paused = true;
  game.paused = true;
  unlock();
  $("dawn-day").textContent = d.day;
  journeyOpen = d.mode === "free";
  $("journey-close").classList.toggle("hidden", !journeyOpen);
  $("dawn-title").textContent = journeyOpen
    ? "行路、驻留，由你决定"
    : d.kills >= 25
      ? "尸潮被碾碎在防线前"
      : "车队活过了这一夜";
  const st = [
    ["昨夜击杀", d.kills],
    ["车队耐久", `${d.hp}/${d.max}`],
    ["汽油", d.gas],
    ["零件", d.parts],
  ];
  $("dawn-stats").innerHTML = st
    .map(([l, v]) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`)
    .join("");
  const up = $("upgrade-cards");
  up.innerHTML = "";
  d.upgrades.forEach((u) => {
    const el = document.createElement("div");
    const maxed = u.level >= u.max,
      ok = !maxed && d.parts >= u.cost;
    el.className = "card" + (ok ? "" : " off");
    el.innerHTML = `<div class="ico">${maxed ? "MAX" : u.cost}</div><div><div class="t">${u.name}</div><div class="d">${u.desc}</div></div>
      <div class="r">${maxed ? "已满级" : "零件"}<div class="pips">${Array.from({ length: u.max }, (_, i) => `<i class="${i < u.level ? "on" : ""}"></i>`).join("")}</div></div>`;
    if (ok)
      el.addEventListener("click", () => {
        if (game.buyUpgrade(u.id))
          openDawn({
            ...d,
            parts: game.res.parts,
            upgrades: d.upgrades.map((x) => ({
              ...x,
              level: game.upg[x.id],
              cost: 1 + game.upg[x.id],
            })),
          });
      });
    up.appendChild(el);
  });
  renderExpeditionBrief(game, $("dawn-stats").parentElement);
  const rc = $("route-cards");
  rc.innerHTML = "";
  const routes = journeyOpen
    ? d.routes
    : [
        ...d.routes,
        {
          type: "rest",
          name: "原地休整",
          desc: `不耗汽油，就地再守一夜（敌人 ×${(d.nightMul * 1.35).toFixed(2)}）。补充 24 废铁，白昼休整 30 分钟。`,
          fuel: 0,
          ok: true,
        },
      ];
  routes.forEach((r) => {
    const el = document.createElement("div");
    el.className = "card" + (r.ok ? "" : " off");
    el.innerHTML = `<div class="ico">${r.type === "gas" ? "⛽" : r.type === "valley" ? "⛰" : r.type === "hospital" ? "✚" : r.type === "forest" ? "枯" : r.type === "rest" ? "⌂" : "◔"}</div>
      <div><div class="t">${r.name}</div><div class="d">${r.desc}</div></div><div class="r">${journeyOpen ? "设为目的地" : r.fuel ? `汽油 <b>${r.fuel}</b>` : "免费"}</div>`;
    if (r.ok)
      el.addEventListener("click", () => {
        if (journeyOpen) {
          game.destination = r.type;
          game.toast(`已设置目的地：${r.name} · 沿公路导航驶出本区 · T 召集队伍`);
        } else if (!game.travel(r.type, false)) return;
        $("dawn-screen").classList.add("hidden");
        journeyOpen = false;
        paused = false;
        game.paused = false;
        lock();
      });
    rc.appendChild(el);
  });
  $("dawn-lost").classList.toggle("hidden", !d.lost.length);
  $("dawn-lost").textContent = d.lost.length
    ? `这一路，你没能带他们走得更远：${[...new Set(d.lost)].join("、")}。`
    : "";
  $("dawn-screen").classList.remove("hidden");
}
function openStorage(building) {
  storageOpen = true;
  releaseControls();
  paused = true;
  game.paused = true;
  unlock();
  building.stock ||= { scrap: 0, gas: 0, parts: 0 };
  const content = $("storage-content");
  const carried = (key) =>
    key === "ammo" ? game.player.reserve : (game.res[key] || 0);
  const addCarried = (key, n) => {
    if (key === "ammo") game.player.reserve += n;
    else game.res[key] = (game.res[key] || 0) + n;
  };
  content.innerHTML = Object.entries(RES_NAME)
    .map(
      ([key, name]) =>
        `<div class="storage-row"><b>${name}</b><span>随身 ${carried(key)} / 箱中 ${building.stock[key] || 0}</span><button data-key="${key}" data-direction="in">存入全部</button><button data-key="${key}" data-direction="out">取出全部</button></div>`,
    )
    .join("");
  content.querySelectorAll("button").forEach((button) =>
    button.addEventListener("click", () => {
      const key = button.dataset.key;
      if (button.dataset.direction === "in") {
        const total = Object.values(building.stock).reduce((a, b) => a + b, 0),
          amount = Math.min(carried(key), Math.max(0, 200 - total));
        building.stock[key] = (building.stock[key] || 0) + amount;
        addCarried(key, -amount);
      } else {
        addCarried(key, building.stock[key] || 0);
        building.stock[key] = 0;
      }
      game.saveRun();
      openStorage(building);
    }),
  );
  $("storage-screen").classList.remove("hidden");
}
function openOver(d) {
  releaseControls();
  playing = false;
  unlock();
  const best = JSON.parse(localStorage.getItem(BEST_KEY) || "null");
  if (!best || d.day > best.day || (d.day === best.day && d.kills > best.kills))
    localStorage.setItem(
      BEST_KEY,
      JSON.stringify({ day: d.day, kills: d.kills }),
    );
  $("over-desc").textContent =
    `在${d.stage}的第 ${d.day} 天，车队的引擎熄灭了。`;
  const st = [
    ["坚持天数", d.day],
    ["总击杀", d.kills],
    ["救回的人", d.saved],
  ];
  $("over-stats").innerHTML = st
    .map(([l, v]) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`)
    .join("");
  const lost = [...new Set(d.lost)];
  $("over-lost").classList.toggle("hidden", !lost.length);
  $("over-lost").textContent = lost.length
    ? `留在这条路上的名字：${lost.join("、")}。`
    : "值得庆幸的是，没有任何一个人被留在黑暗里。";
  $("over-screen").classList.remove("hidden");
  showBest();
}

function openDossier(actor = null) {
  releaseControls();
  dossierOpen = true;
  dossierActor = actor;
  paused = true;
  game.paused = true;
  wantUnlock = true;
  unlock();
  const content = $("dossier-content");
  content.replaceChildren();
  $("dossier-title").textContent = actor
    ? game.factions.encounter(actor).definition.name
    : "潮痕档案";
  if (actor) {
    const { state: s, definition: d } = game.factions.encounter(actor);
    const intro = document.createElement("p");
    intro.textContent = d.intro;
    content.append(intro);
    const stock = document.createElement("p");
    stock.className = "encounter-stock";
    stock.textContent = `关系 ${s.rep} · 对方库存：废铁 ${s.stock.scrap} / 汽油 ${s.stock.gas} / 零件 ${s.stock.parts} / 备弹 ${s.stock.ammo} / 口粮 ${s.stock.food || 0} / 饮水 ${s.stock.water || 0}`;
    content.append(stock);
    const actions = [
      ["food", "4 废铁换 1 份口粮"],
      ["water", "4 废铁换 1 份饮水"],
      ["trade", "6 废铁换 12 发备弹"],
      ["fuel", "12 废铁换 1 罐汽油"],
      ["donate", "赠送 5 废铁 · 建立关系"],
      ["gift", "请求援助 · 一次性 12 发备弹"],
    ];
    if (s.id === "rust" && !s.paid)
      actions.push(
        ["toll", "支付 6 废铁过路费"],
        ["refuse", "拒绝勒索 · 对方可能开火"],
      );
    for (const [action, label] of actions) {
      const button = document.createElement("button");
      button.textContent = label;
      button.dataset.action = action;
      button.className = "ghost";
      button.onclick = () => {
        const message = game.factions.act(actor, action);
        game.saveRun();
        if (!actor.neutral) {
          closeDossier();
          toast(message);
        } else {
          openDossier(actor);
          toast(message);
        }
      };
      content.append(button);
    }
  } else {
    const lead = document.createElement("p");
    lead.textContent =
      "起源仍有争议，记录也未必可靠。沿路读到的日志、遇到的人和观察到的异变，都会留在这里。去哪里、帮助谁、在哪里生活，由你决定。";
    content.append(lead);
    for (const entry of [...game.chronicle.entries].reverse()) {
      const article = document.createElement("article"),
        title = document.createElement("h3"),
        meta = document.createElement("small"),
        body = document.createElement("p");
      title.textContent = entry.title;
      meta.textContent = `第 ${entry.day} 天 · ${STAGE_TYPES[entry.region]?.name || entry.region}`;
      body.textContent = entry.text;
      article.append(meta, title, body);
      content.append(article);
    }
    const relationships = document.createElement("p");
    relationships.textContent =
      "队伍与关系：" +
      Object.values(game.factions.state)
        .map(
          (s) =>
            `${s.id === "lantern" ? "灯塔互助会" : s.id === "grey" ? "灰线运输队" : "锈旗路障队"} ${s.rep}`,
        )
        .join(" · ");
    content.append(relationships);
  }
  $("dossier-screen").classList.remove("hidden");
}
function closeDossier() {
  dossierOpen = false;
  dossierActor = null;
  $("dossier-screen").classList.add("hidden");
  releaseControls();
  paused = false;
  game.paused = false;
  lock();
}
$("dossier-close").addEventListener("click", closeDossier);
function showBest() {
  const best = JSON.parse(localStorage.getItem(BEST_KEY) || "null");
  $("best").textContent = best
    ? `最远纪录：第 ${best.day} 天 · ${best.kills} 击杀`
    : "";
}
showBest();

// —— 选人 ——
const pickEl = $("char-pick");
ROSTER.forEach((r) => {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "char" + (r.id === charId ? " sel" : "");
  el.dataset.id = r.id;
  el.style.setProperty("--c", r.color);
  el.innerHTML = `<span class="face">${r.name[0]}</span><span class="cn">${r.name}</span><span class="ct">${r.sex} · ${r.title}</span><span class="cd">${r.desc}</span>`;
  if(r.portrait) {
    el.classList.add('char-portrait');
    const face=el.querySelector('.face');
    face.textContent='';
    const image=document.createElement('img');image.src=r.portrait;image.alt=`${r.name} · ${r.appearance}`;face.append(image);
    const appearance=document.createElement('span');appearance.className='character-appearance';appearance.textContent=r.appearance;el.append(appearance);
  }
  el.addEventListener("click", () => {
    charId = r.id;
    localStorage.setItem("long-night-caravan-char", r.id);
    pickEl
      .querySelectorAll(".char")
      .forEach((c) => c.classList.toggle("sel", c.dataset.id === r.id));
    SFX.sfxClick();
  });
  pickEl.appendChild(el);
});
// 素材加载
const startBtn = $("start-btn"),
  loadBar = $("load-bar");
startBtn.disabled = true;
startBtn.textContent = "加载角色素材…";
loadCharacters((k) => {
  loadBar.style.width = Math.round(k * 100) + "%";
})
  .then(async () => {
    startBtn.textContent = "加载异变体模型与动作…";
    await loadMonsters((k) => {
      loadBar.style.width = Math.round(k * 100) + "%";
    });
    bootGame();
    startBtn.textContent = "准备武器…";
    combat = await createReferenceCombat({
      scene,
      camera,
      renderer,
      fx,
      game: () => game,
    });
    game.combatFX = combat;
    setWaterfrontReference(combat.context);
    setHumanWeapon(combat.worldWeapon);
    $("continue-btn").classList.toggle("hidden", !readSave());
    startBtn.disabled = false;
    startBtn.textContent = "出发";
    loadBar.parentElement.classList.add("hidden");
  })
  .catch((err) => {
    startBtn.textContent = "素材加载失败";
    console.error(err);
    ui.toast(err.message);
  });

// ============ 输入 ============
// 指针锁定：可用时锁定鼠标；被环境拒绝（内嵌预览等）则降级为「移动鼠标即转视角 + 屏幕边缘持续转向」
let lockable = true,
  lockTried = 0,
  edgeTurn = 0,
  mouseX = 0,
  mouseY = 0;
function lock() {
  if (!(playing && !paused && !game.player.dead)) return;
  lockable = true;
  try {
    const r = canvas.requestPointerLock();
    lockTried = performance.now();
    if (r && r.catch)
      r.catch(() => {
        lockable = false;
      });
  } catch (e) {
    lockable = false;
  }
}
setTimeout(function check() {
  if (
    lockTried &&
    !document.pointerLockElement &&
    playing &&
    !paused &&
    performance.now() - lockTried > 600
  )
    lockable = false;
  setTimeout(check, 400);
}, 1000);
const canLook = () =>
  playing && !paused && document.pointerLockElement === canvas;
function unlock() {
  if (document.pointerLockElement) document.exitPointerLock();
}
let wantUnlock = false;
document.addEventListener("pointerlockchange", () => {
  releaseControls();
  if (
    !document.pointerLockElement &&
    playing &&
    !paused &&
    !wantUnlock &&
    !["dawn", "over"].includes(game.phase)
  )
    pauseGame();
  wantUnlock = false;
});
function pauseGame() {
  releaseControls();
  paused = true;
  game.paused = true;
  $("pause-screen").classList.remove("hidden");
}
function resumeGame() {
  releaseControls();
  $("pause-screen").classList.add("hidden");
  paused = false;
  game.paused = false;
  lock();
}

canvas.addEventListener("click", () => { if (document.pointerLockElement !== canvas) lock(); });
canvas.addEventListener("pointerdown", (event) => {
  if (event.button === 1) { event.preventDefault(); canvas.setPointerCapture(event.pointerId); }
});
canvas.addEventListener("auxclick", event => event.preventDefault());
document.addEventListener("mousemove", (e) => {
  mouseX = e.clientX;
  mouseY = e.clientY;
  if (!canLook() && !(playing && !paused && (e.buttons & 4))) return;
  if (!document.pointerLockElement && !(e.buttons & 4)) return; // 降级模式：按住拖动不转视角（仍可射击）
  game.player.look(e.movementX || 0, e.movementY || 0);
});
addEventListener(
  "wheel",
  (e) => {
    const p = game.player;
    if (playing && !paused && !p.firstPerson)
      p.zoom = clamp(p.zoom + e.deltaY * 0.0025, 1.5, 5.5);
  },
  { passive: true },
);
document.addEventListener("contextmenu", (e) => e.preventDefault());
let shootHeld = false;
function releaseControls() {
  shootHeld = false;
  SFX.cancelReloadSounds();
  if (game) {
    game.player.aim = false;
    game._keys.clear();
  }
}
const canFight = () =>
  playing && !paused &&
  !game.driving &&
  !game.player.dead &&
  ["day", "dusk", "night"].includes(game.phase);
document.addEventListener("mousedown", (e) => {
  if (!playing || paused) return;
  if (!canFight()) return;
  if (e.target !== canvas && document.pointerLockElement !== canvas) return;
  if (e.button === 0) {
    if (game.buildSel) game.tryPlace();
    else shootHeld = true;
  }
  if (e.button === 2) game.player.aim = true;
});
document.addEventListener("mouseup", (e) => {
  if (e.button === 0) shootHeld = false;
  if (e.button === 2 && game) game.player.aim = false;
});
// Mouse-up can occur outside an embedded viewport. Reconcile the physical
// button bitmask whenever the pointer re-enters instead of keeping a latch.
document.addEventListener("mousemove", (e) => {
  if (!(e.buttons & 1)) shootHeld = false;
  if (!(e.buttons & 2) && game) game.player.aim = false;
});
document.addEventListener("pointercancel", releaseControls);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) releaseControls();
});
document.addEventListener("keydown", (e) => {
  if (!playing) return;
  if(environmentScreen) {if(["Escape","KeyX","KeyP"].includes(e.code))closeEnvironment();return;}
  if(e.code==="KeyX"&&!paused&&!e.repeat){openEnvironment();return;}
  if (["Space", "KeyW", "KeyA", "KeyS", "KeyD"].includes(e.code))
    e.preventDefault();
  if ((e.code === "Escape" || e.code === "KeyP") && storageOpen) {
    e.preventDefault();
    $("storage-close").click();
    return;
  }
  if ((e.code === "Escape" || e.code === "KeyP") && journeyOpen) {
    e.preventDefault();
    $("journey-close").click();
    return;
  }
  if (dossierOpen) {
    if (["KeyJ", "Escape", "KeyP"].includes(e.code)) {
      e.preventDefault();
      closeDossier();
    }
    return;
  }
  if (e.code === "KeyJ" && !paused) {
    e.preventDefault();
    if (!e.repeat) openDossier();
    return;
  }
  if (e.code === "Tab") {
    e.preventDefault();
    if (e.repeat) return;
    if (journeyOpen) {
      $("dawn-screen").classList.add("hidden");
      journeyOpen = false;
      paused = false;
      game.paused = false;
      lock();
    } else if (!paused) {
      openDawn(game.journeyData());
    }
    return;
  }
  if (e.code === "F6") {
    e.preventDefault();
    if (game.saveRun()) toast("旅程已保存");
    return;
  }
  if (
    (e.code === "KeyP" ||
      (e.code === "Escape" && !document.pointerLockElement)) &&
    !["dawn", "over"].includes(game.phase)
  ) {
    if (paused) resumeGame();
    else {
      wantUnlock = true;
      unlock();
      pauseGame();
    }
    return;
  }
  if (paused) return;
  if (e.code === "KeyV") {
    game.player.setView(!game.player.firstPerson);
    toast(game.player.firstPerson ? "第一人称" : "第三人称");
    return;
  }
  if (paused) return;
  if (e.repeat) return;
  game.setKey(e.code, true);
  if (e.code === "KeyT") {
    commandCrew(game, "follow");
    return;
  }
  if (e.code === "KeyK") {
    game.vehicle.toggleEscort();
    return;
  }
  const n = [
    "Digit1",
    "Digit2",
    "Digit3",
    "Digit4",
    "Digit5",
    "Digit6",
    "Digit7",
    "Digit8",
    "Digit9",
  ].indexOf(e.code);
  if (n >= 0 && !game.driving) game.selectBuild(HOTKEYS[n]);
  if (e.code === "Digit0" && !game.driving) game.selectBuild("farm");
  if (e.code === "Minus" && !game.driving) game.selectBuild("collector");
  if (e.code === "KeyR") {
    if (game.driving) game.vehicle.refuel();
    else game.reload();
  }
  if (e.code === "KeyG" && !game.driving) game.throwItem("molotov");
  if (e.code === "KeyF" && !game.driving) game.throwItem("flare");
  if (e.code === "KeyE") {
    shootHeld = false;
    game.player.aim = false;
    game.interact();
    if (game.driving) {
      game.player.reload = 0;
      SFX.cancelReloadSounds();
    }
  }
});
document.addEventListener("keyup", (e) => game?.setKey(e.code, false));
window.addEventListener("blur", releaseControls);

$("start-btn").addEventListener("click", () => {
  SFX.unlockAudio();
  SFX.sfxClick();
  $("start-screen").classList.add("hidden");
  $("over-screen").classList.add("hidden");
  $("hud").classList.remove("hidden");
  playing = true;
  paused = false;
  game.paused = false;
  shootHeld = false;
  if (resumeRequested) {
    game.resumeRun();
    resumeRequested = false;
  } else game.startRun(charId);
  lockable = true;
  lockTried = 0; // 每次出发重新尝试指针锁定
  lock();
});
$("resume-btn").addEventListener("click", () => {
  SFX.sfxClick();
  resumeGame();
});
$("quit-btn").addEventListener("click", () => {
  SFX.sfxClick();
  playing = false;
  game.paused = true;
  game.phase = "menu";
  $("pause-screen").classList.add("hidden");
  $("hud").classList.add("hidden");
  $("start-screen").classList.remove("hidden");
  game.enemies.clear();
  game.selectBuild(null);
  showBest();
});
$("restart-btn").addEventListener("click", () => $("start-btn").click());
$("continue-btn").addEventListener("click", () => {
  resumeRequested = true;
  $("start-btn").click();
});
$("storage-close").addEventListener("click", () => {
  storageOpen = false;
  $("storage-screen").classList.add("hidden");
  paused = false;
  game.paused = false;
  releaseControls();
  lock();
});
$("journey-close").addEventListener("click", () => {
  journeyOpen = false;
  $("dawn-screen").classList.add("hidden");
  paused = false;
  game.paused = false;
  releaseControls();
  lock();
});
setInterval(() => {
  if (playing) game.saveRun();
}, 10000);
addEventListener("beforeunload", () => {
  if (playing) game.saveRun();
});

// ============ 主循环 ============
const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  if (playing && !paused) {
    const lookX = (game.key("ArrowLeft") ? 1 : 0) - (game.key("ArrowRight") ? 1 : 0);
    const lookY = (game.key("ArrowUp") ? 1 : 0) - (game.key("ArrowDown") ? 1 : 0);
    game.player.yaw += lookX * dt * 1.8;
    game.player.pitch = clamp(game.player.pitch + lookY * dt, -1.2, 1.2);
    game.update(dt);
    if (!["day", "dusk", "night"].includes(game.phase) || game.player.dead)
      releaseControls();
    if (shootHeld && canFight() && !game.buildSel) game.playerShoot();
  }
  const k = game ? updateAtmosphere(dt) : 0;
  if (!paused) updateRigs(playing ? dt : dt);
  canvas.style.cursor = document.pointerLockElement === canvas ? "none" : "crosshair";
  // 篝火火星
  if (game && !game.driving && game.lightAnchors && Math.random() < 0.6) {
    const L = game.lightAnchors.fire;
    fx.embers(L.x, L.y + 0.6, L.z, 1);
  }
  // 探照灯灯头泛光可见度
  if (game) fx.update(dt, game.player.pos, k > 0.6 ? (k - 0.6) * 2 : 0);
  if (game && combat && !paused) combat.update(dt, game);
  // 提示计时
  if (bannerT > 0 && (bannerT -= dt) <= 0) bannerEl.className = "";
  if (subT > 0 && (subT -= dt) <= 0) bannerSubEl.classList.remove("show");
  if (alertT > 0 && (alertT -= dt) <= 0) alertEl.className = "";
  if (toastT > 0 && (toastT -= dt) <= 0) toastEl.classList.remove("show");
  renderer.info.reset();
  composer.render();
  if (playing && game) updateHUD();
}
animate();

addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});
