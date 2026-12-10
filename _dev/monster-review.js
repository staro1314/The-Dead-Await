import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CreatureRig, loadMonsters } from "../src/creatures.js";
import { MONSTER_FORMS } from "../src/monster-profiles.js";

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x303737);
scene.fog = new THREE.Fog(0x303737, 12, 32);
const camera = new THREE.PerspectiveCamera(
  39,
  innerWidth / innerHeight,
  0.05,
  50,
);
camera.position.set(2.8, 1.65, 4.3);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 1.05, 0);
controls.minDistance = 1;
controls.maxDistance = 8;
controls.maxPolarAngle = Math.PI * 0.53;
controls.update();
scene.add(new THREE.HemisphereLight(0xc3d1dc, 0x51483b, 1.6));
for (const [x, y, z, color, intensity] of [
  [-3, 5, 4, 0xffe5c3, 2.8],
  [3, 3, -2, 0x8aa8ba, 1.8],
]) {
  const light = new THREE.DirectionalLight(color, intensity);
  light.position.set(x, y, z);
  scene.add(light);
  if (z > 0) {
    light.castShadow = true;
    light.shadow.mapSize.set(2048, 2048);
    Object.assign(light.shadow.camera, {
      left: -3,
      right: 3,
      top: 3,
      bottom: -3,
    });
    light.shadow.bias = -0.0002;
    light.shadow.normalBias = 0.025;
  }
}
let slope = false;
const height = (x, z) => (slope ? x * 0.13 + z * 0.055 : 0);
const groundGeo = new THREE.PlaneGeometry(40, 40, 20, 20);
groundGeo.rotateX(-Math.PI / 2);
const floor = new THREE.Mesh(
  groundGeo,
  new THREE.MeshStandardMaterial({ color: 0x414944, roughness: 0.97 }),
);
floor.receiveShadow = true;
scene.add(floor);
document.getElementById("slope").onchange = (event) => {
  slope = event.target.checked;
  const p = groundGeo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, height(p.getX(i), p.getZ(i)));
  p.needsUpdate = true;
  groundGeo.computeVertexNormals();
};
const requested = new URLSearchParams(location.search).get("type") || "walker";
const form = MONSTER_FORMS.find((f) => f.id === requested) || MONSTER_FORMS[0];
const asset = form.asset;
document.title = form.name + " · 怪物检视";
document.querySelector("h1").textContent = form.name;
document.querySelector("header small").textContent = form.role;
document.querySelector("header p").textContent = form.note;
document.querySelector("header p").style.maxWidth = "650px";
document.querySelector("footer").innerHTML =
  '模型 vinish.dev · CC BY 4.0 · <a href="/assets/monsters/CREDITS.md" target="_blank">来源鸣谢</a><br>游戏同一套模型、动作、进化和地形适配';
const selector = document.getElementById("species");
for (const item of MONSTER_FORMS) {
  const option = new Option(
    item.name,
    item.id,
    item.id === form.id,
    item.id === form.id,
  );
  selector.add(option);
}
selector.onchange = () => (location.search = "?type=" + selector.value);
await loadMonsters(
  (k) => {
    document.getElementById("loading").textContent =
      `加载模型与原生骨骼动作… ${Math.round(k * 100)}%`;
  },
  [...new Set([asset, form.type === "skitter" ? "hellhound" : asset])],
);
const rig = new CreatureRig(form.type);
rig.setEvolution(form.tier || 0);
rig.bindTerrain(height);
scene.add(rig.root);
rig._mixer.update(0);
const bounds = new THREE.Box3().setFromObject(rig.model, true);
const size = bounds.getSize(new THREE.Vector3());
controls.target.set(0, size.y * 0.5, 0);
const distance = Math.max(size.y * 2.1, size.z * 1.6, 3);
camera.position.set(distance * 0.5, size.y * 0.65, distance * 0.78);
controls.update();
document.getElementById("loading").remove();
const modes = [
  ["idle", "待机"],
  ["walk", "行走"],
  ["run", "奔跑"],
  ["attack", "攻击"],
  ["hit", "受击"],
  ["roar", "嘶吼"],
  ["death", "死亡"],
];
if (form.type !== "bloom") modes.push(["feed", "摄食"]);
if (form.type === "skitter") modes.push(["leap", "扑跃"]);
if (form.type === "snatcher") modes.push(["grab", "抓取"]);
let mode = "idle";
function select(next) {
  mode = next;
  if (rig.dead) {
    rig.dead = false;
    rig.deathClip = false;
    rig._mixer.timeScale = 1;
    rig.until = 0;
    rig.model.rotation.set(0, 0, 0);
    rig.model.position.y = rig.baseY * rig.footScale;
  }
  rig.until = 0;
  rig.hitUntil = 0;
  rig.move(next === "walk" ? 1.2 : next === "run" ? 3.2 : 0);
  if (next === "attack") rig.attack();
  else if (next === "hit") rig.once("z_hit");
  else if (next === "roar") rig.once("c_scream");
  else if (next === "death") rig.death();
  else if (["feed", "grab", "leap"].includes(next)) rig.once(next);
  for (const button of document.querySelectorAll("nav button"))
    button.classList.toggle("active", button.dataset.mode === next);
}
for (const [id, label] of modes) {
  const button = document.createElement("button");
  button.textContent = label;
  button.dataset.mode = id;
  button.onclick = () => select(id);
  document.getElementById("actions").append(button);
}
select("idle");
window.monsterReview = { rig, scene, camera, renderer, controls, select, form };
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  rig.update(Math.min(clock.getDelta(), 0.05));
  controls.update();
  renderer.render(scene, camera);
});
addEventListener("resize", () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

// Review-only visual evidence: exercise the exact production rig, render contact
// sheets, and expose results in the right-side browser rather than hidden logs.
const verify = document.createElement("button");
verify.textContent = "逐项验证本形态";
verify.id = "verify-form";
document.querySelector("aside").append(document.createElement("br"), verify);
verify.onclick = async () => {
  document.getElementById("audit")?.remove();
  verify.disabled = true;
  const panel = document.createElement("section");
  panel.id = "audit";
  panel.style.cssText =
    "position:fixed;inset:135px 20px 85px;background:#202727f5;overflow:auto;padding:16px;z-index:5;border:1px solid #7d806c";
  const title = document.createElement("h2");
  title.textContent = form.name + " · 全动作检视";
  title.style.cssText = "margin:0 0 10px;font-size:18px";
  panel.append(title);
  const grid = document.createElement("div");
  grid.style.cssText =
    "display:grid;grid-template-columns:repeat(4,1fr);gap:8px";
  panel.append(grid);
  document.body.append(panel);
  rig.root.visible = false;
  const results = [];
  const captureRenderer = new THREE.WebGLRenderer({
    antialias: true,
    preserveDrawingBuffer: true,
  });
  captureRenderer.setSize(360, 210);
  captureRenderer.shadowMap.enabled = true;
  captureRenderer.toneMapping = renderer.toneMapping;
  const captureCamera = camera.clone();
  captureCamera.aspect = 360 / 210;
  captureCamera.updateProjectionMatrix();
  for (const [state, label] of modes) {
    const actor = new CreatureRig(form.type);
    actor.setEvolution(form.tier || 0);
    actor.bindTerrain(height);
    scene.add(actor.root);
    actor.move(state === "walk" ? 1.2 : state === "run" ? 3.2 : 0);
    if (state === "attack") actor.attack();
    else if (state === "hit") actor.once("z_hit");
    else if (state === "roar") actor.once("c_scream");
    else if (state === "death") actor.death();
    else if (["feed", "grab", "leap"].includes(state)) actor.once(state);
    const sampleTime =
      state === "death"
        ? (actor.active?.getClip().duration || 1) + 0.2
        : state === "attack"
          ? actor.profile.hitAt
          : state === "hit"
            ? 0.12
            : 0.35;
    let finite = true;
    let frames = 0;
    while (frames / 60 < sampleTime) {
      actor.update(1 / 60);
      actor.root.updateMatrixWorld(true);
      actor.model.traverse((o) => {
        if (o.isBone && !o.matrixWorld.elements.every(Number.isFinite))
          finite = false;
      });
      frames++;
    }
    captureRenderer.render(scene, captureCamera);
    const endTime = Math.max(
      sampleTime,
      (actor.active?.getClip().duration || 1) + 0.2,
    );
    while (frames / 60 < endTime) {
      actor.update(1 / 60);
      actor.root.updateMatrixWorld(true);
      actor.model.traverse((o) => {
        if (o.isBone && !o.matrixWorld.elements.every(Number.isFinite))
          finite = false;
      });
      frames++;
    }
    const figure = document.createElement("figure");
    figure.style.cssText =
      "margin:0;background:#303737;border:1px solid #4f5b52";
    const img = new Image();
    img.src = captureRenderer.domElement.toDataURL("image/png");
    img.style.cssText = "width:100%;display:block";
    const caption = document.createElement("figcaption");
    caption.style.cssText = "padding:3px 8px;font-size:12px";
    caption.textContent =
      label + " · " + (finite ? "骨骼有效" : "异常") + " · " + frames + " 帧";
    figure.append(img, caption);
    grid.append(figure);
    results.push({ state, finite, frames, clip: actor.current });
    scene.remove(actor.root);
    actor.dispose();
    await new Promise(requestAnimationFrame);
  }
  captureRenderer.dispose();
  rig.root.visible = true;
  const summary = document.createElement("p");
  summary.id = "audit-result";
  summary.textContent = results.every((r) => r.finite)
    ? `${results.length}/${results.length} 动作采样骨骼有效 · 画面需逐项检查 · 非战斗判定测试`
    : "存在骨骼异常";
  const close = document.createElement("button");
  close.textContent = "关闭动作检视";
  close.onclick = () => panel.remove();
  panel.append(summary, close);
  verify.disabled = false;
};

const footTest = document.createElement("button");
footTest.textContent = "验证脚部稳定性";
document.querySelector("aside").append(document.createElement("br"), footTest);
footTest.onclick = () => {
  select("idle");
  const checks = [];
  for (const terrain of [() => 0, (x, z) => x * 0.13 + z * 0.055]) {
    const actor = new CreatureRig(form.type);
    actor.setEvolution(form.tier || 0);
    actor.bindTerrain(terrain);
    actor.move(0);
    let maximum = 0;
    let last = null;
    for (let i = 0; i < 600; i++) {
      actor.update(1 / 60);
      actor.root.updateMatrixWorld(true);
      const pose = actor.groundLegs.map((l) =>
        l.foot.getWorldQuaternion(new THREE.Quaternion()),
      );
      if (last && i > 60)
        pose.forEach(
          (q, j) => (maximum = Math.max(maximum, q.angleTo(last[j]))),
        );
      last = pose;
    }
    checks.push((maximum * 180) / Math.PI);
    actor.dispose();
  }
  let report = document.getElementById("foot-report");
  if (!report) {
    report = document.createElement("p");
    report.id = "foot-report";
    document.querySelector("aside").append(report);
  }
  report.textContent =
    "10秒待机 / 平地与斜坡 / 脚骨最大单帧转角：" +
    checks.map((v) => v.toFixed(3) + "°").join(" / ");
};

const transitionTest = document.createElement("button");
transitionTest.textContent = "验证动作切换与支撑";
document
  .querySelector("aside")
  .append(document.createElement("br"), transitionTest);
transitionTest.onclick = () => {
  const actor = new CreatureRig(form.type);
  actor.setEvolution(form.tier || 0);
  actor.bindTerrain((x, z) => x * 0.13 + z * 0.055);
  const bone = actor.contactArms[1]?.hand || actor.head;
  const position = () => {
    actor.root.updateMatrixWorld(true);
    return bone.getWorldPosition(new THREE.Vector3());
  };
  actor.move(0);
  for (let i = 0; i < 30; i++) actor.update(1 / 60);
  const initial = position();
  actor.attack();
  let motion = 0,
    maxJump = 0,
    previous = initial;
  for (let i = 0; i < 180; i++) {
    actor.update(1 / 60);
    const point = position();
    motion = Math.max(motion, point.distanceTo(initial));
    maxJump = Math.max(maxJump, point.distanceTo(previous));
    previous = point;
  }
  actor.move(1.2);
  for (let i = 0; i < 90; i++) actor.update(1 / 60);
  actor.move(3.2);
  for (let i = 0; i < 90; i++) actor.update(1 / 60);
  actor.once("z_hit");
  for (let i = 0; i < 70; i++) actor.update(1 / 60);
  actor.move(0);
  for (let i = 0; i < 50; i++) actor.update(1 / 60);
  let finite = true;
  actor.root.updateMatrixWorld(true);
  actor.model.traverse((o) => {
    if (o.isBone && !o.matrixWorld.elements.every(Number.isFinite))
      finite = false;
  });
  let report = document.getElementById("transition-report");
  if (!report) {
    report = document.createElement("p");
    report.id = "transition-report";
    document.querySelector("aside").append(report);
  }
  report.textContent =
    "待机→攻击→行走→奔跑→受击→待机：" +
    (finite && actor.current === "Idle" && motion > 0.02 && maxJump < 0.3
      ? "通过"
      : "需检查") +
    " / 攻击末端位移 " +
    motion.toFixed(3) +
    "m / 最大单帧 " +
    maxJump.toFixed(3) +
    "m";
  actor.dispose();
};
