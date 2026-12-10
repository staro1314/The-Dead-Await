import * as THREE from 'three';
import { makeHuman } from '/src/human.js';
import { poseIdle, poseLocomotion, poseArmsSwing, poseArmsAim, poseZombie, poseKneel, poseDead, fallCurve, poseLimp, stepRate } from '/src/anim.js';

const q = new URLSearchParams(location.search);
const W = 1600, H = 900;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(W, H); renderer.setPixelRatio(1);
window.__THREE = THREE;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.1;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x3a4046);
scene.add(new THREE.HemisphereLight(0x9aa7b3, 0x3a3a30, 0.9));
const sun = new THREE.DirectionalLight(0xfff0dd, 2.6);
sun.position.set(-3, 6, 5); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 30 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; scene.add(sun);
const rim = new THREE.DirectionalLight(0x88aaff, 0.9); rim.position.set(2, 4, -6); scene.add(rim);
const ground = new THREE.Mesh(new THREE.CircleGeometry(14, 48), new THREE.MeshStandardMaterial({ color: 0x4a4d50, roughness: 0.95 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
const cam = new THREE.PerspectiveCamera(35, W / H, 0.05, 80);

const CHARS = {
  hero1: { rifle: true, sex: 'm', stubble: true, goggle: true, hat: 'cap', hatColor: 0x3a4038, hairStyle: 'short', hair: 0x1c1612, skin: 0xc09472, top: 0x4a4f44, leg: 0x33373a, vest: 0x2c302c, pack: 0x5a4632, glove: 0x26221e },
  hero2: { rifle: true, sex: 'f', hairStyle: 'ponytail', hair: 0x2a1a12, skin: 0xe0b898, top: 0x5a6678, leg: 0x2e3440, vest: 0x3a3f4a, scarf: 0x8a3a34, glove: 0x2a2622, eye: 0x3a2a1a, scale: 0.955, lip: 0x9a3a44 },
  hero3: { rifle: true, sex: 'm', sex: 'm', stubble: true, hairStyle: 'buzz', skin: 0xb98d68, top: 0x6a4a32, leg: 0x2b2d2e, hat: 'beanie', hatColor: 0x4b3a2e, pack: 0x4a4032, glove: 0x1e1c1a, sleeve: 'rolled' },
  hero4: { rifle: true, sex: 'f', hairStyle: 'long', hair: 0x14100c, skin: 0xd8b094, top: 0x6a3a3a, leg: 0x2e2f33, vest: 0x2a2a2c, glove: 0x26221e, scale: 0.94, lip: 0xa03040 },
  man1: { hat: 'beanie', hatColor: 0x4b3a2e, skin: 0xc69a78, top: 0x3a4a3c, leg: 0x2a2f2a, hair: 0x1a1410, glove: 0x2a2622 },
  man2: { hat: 'cap', hatColor: 0x3b352c, skin: 0xb98d68, hair: 0x6a6258, top: 0x4a3f33, leg: 0x2b2d2e, pack: 0x5a4632, stubble: true },
  man3: { heavy: true, skin: 0xb98a64, hair: 0x14100c, top: 0x5a4632, leg: 0x2f2f31, pack: 0x4a4032, stubble: true, scale: 1.04 },
  woman1: { hairStyle: 'bob', hair: 0x1c1712, skin: 0xd2a98a, top: 0x70757a, leg: 0x33363a, scarf: 0x8a3a34, scale: 0.93 },
  woman2: { hairStyle: 'bun', hair: 0x201812, skin: 0xb88c6c, top: 0x5c3f3a, leg: 0x2b2d2e, scarf: 0x4a5a3a, scale: 0.95 },
  walker: { gaunt: true, zombie: true, skin: 0x8b927e, top: 0x38352e, leg: 0x26282a, sleeve: 'rolled' },
  walker2: { gaunt: true, zombie: true, skin: 0x9a8b7a, top: 0x46362d, leg: 0x26282a, hat: 'beanie', hatColor: 0x2c2622, sleeve: 'rolled' },
  runner: { gaunt: true, zombie: true, skin: 0x9a8b7a, top: 0x46362d, leg: 0x26282a, scale: 0.95, sleeve: 'rolled' },
  brute: { heavy: true, zombie: true, skin: 0x747c6e, top: 0x2c302b, leg: 0x25262a, vest: 0x3b382f, scale: 1.3, sleeve: 'rolled' },
  bomber: { heavy: true, zombie: true, belly: 1, skin: 0x8c7c68, top: 0x3a332c, leg: 0x26282a, scale: 1.05 },
  snatcher: { gaunt: true, zombie: true, hood: true, hatColor: 0x1c1d1f, skin: 0xa8a494, top: 0x222326, leg: 0x1b1c1e, scale: 1.12 },
};
const ZS = { walker: 1.5, walker2: 1.5, runner: 3.5, brute: 1.15, bomber: 2.5, snatcher: 3.1 };
const POSES = {
  idle: (u, c) => CHAR_IS_Z(c) ? poseZombie(u, { type: c, phase: 1.0, swing: 0, flinch: 0 }, 0.016, 'idle') : poseIdle(u, 1.3),
  walk: (u, c) => CHAR_IS_Z(c) ? poseZombie(u, { type: c, phase: 1.0, swing: 0, flinch: 0 }, 0.016, 'walk', ZS[c]) : (poseLocomotion(u, 1.0, 1.4), poseArmsSwing(u, 1.0, 1.4, 0)),
  run: (u, c) => CHAR_IS_Z(c) ? poseZombie(u, { type: c, phase: 2.2, swing: 0, flinch: 0 }, 0.016, 'walk', ZS[c]) : (poseLocomotion(u, 2.2, 5.1), poseArmsSwing(u, 2.2, 5.1, 0)),
  aim: (u, c) => (poseLocomotion(u, 0.3, 0), poseArmsAim(u, { pitch: 0.05, aimK: 1, t: 0, recoil: 0 })),
  aimUp: (u, c) => (poseLocomotion(u, 0.3, 0), poseArmsAim(u, { pitch: 0.7, aimK: 1, t: 0, recoil: 0 })),
  aimDown: (u, c) => (poseLocomotion(u, 0.3, 0), poseArmsAim(u, { pitch: -0.7, aimK: 1, t: 0, recoil: 0 })),
  hip: (u, c) => (poseLocomotion(u, 0.3, 0), poseArmsAim(u, { pitch: 0.0, aimK: 0, t: 0, recoil: 0 })),
  aimWalk: (u, c) => (poseLocomotion(u, 1.1, 3.2), poseArmsAim(u, { pitch: 0.1, aimK: 0.9, t: 0, recoil: 0 })),
  attack: (u, c) => poseZombie(u, { type: c, phase: 1.0, swing: 0.2, flinch: 0 }, 0.016, 'attack'),
  flinch: (u, c) => poseZombie(u, { type: c, phase: 1.0, swing: 0, flinch: 1 }, 0.016, 'walk', ZS[c]),
  dead: (u, c, g) => { poseDead(u, 1); g.rotation.x = fallCurve(1); g.position.y = 0.08; },
  kneel: (u) => poseKneel(u, 1.2),
  limp: (u) => poseLimp(u, 0.5),
};
const CHAR_IS_Z = c => ['walker', 'walker2', 'runner', 'brute', 'bomber', 'snatcher'].includes(c);

const names = (q.get('chars') || Object.keys(CHARS).join(',')).split(',');
const poseName = q.get('pose') || 'idle';
const phase = parseFloat(q.get('phase') || '1.0');
const list = [];
names.forEach((n, i) => {
  const g = makeHuman(CHARS[n]);
  g.position.x = (i - (names.length - 1) / 2) * 1.15;
  g.rotation.order = 'YXZ';
  const u = g.userData;
  const base = POSES[poseName] || POSES.idle;
  const fn = (uu) => base(uu, n, g);
  // 动画相位
  const fixed = POSES[poseName];
  const wrap = (uu) => {
    const e = { type: n, phase, swing: parseFloat(q.get('swing') || '0'), flinch: parseFloat(q.get('flinch') || '0'), carried: q.get('carried') === '1' };
    if (CHAR_IS_Z(n)) poseZombie(u, e, 0.016, q.get('mode') || (poseName === 'idle' ? 'idle' : 'walk'), ZS[n]);
    else fixed(u, n, g);
  };
  wrap(u);
  if (CHAR_IS_Z(n) && poseName === 'dead') POSES.dead(u, n, g);
  scene.add(g); list.push(g);
});
window.__views = {};
const n = names.length;
const VIEWS = {
  front: [[0, 0.1, 1], [0, 0.9, 0], 2.9 + (n - 1) * 1.0], back: [[0, 0.1, -1], [0, 0.9, 0], 2.9 + (n - 1) * 1.0],
  side: [[1, 0.1, 0], [0, 0.9, 0], 2.9 + (n - 1) * 1.0], '34': [[0.75, 0.28, 1], [0, 0.9, 0], 2.9 + (n - 1) * 0.9],
  face: [[0.55, 0.08, 1], [0, 1.64, 0], 0.75], upper: [[0.8, 0.18, 1], [0, 1.25, 0.08], 1.7],
  hands: [[0.9, 0.25, 1], [0, 1.25, 0.25], 1.0], legs: [[0.45, 0.15, 1], [0, 0.5, 0], 1.9],
  fps: [[0, 0, 0.02], [0, 1.5, 5], 0], top: [[0.6, 1.6, 0.9], [0, 1.1, 0], 2.6],
};
const [dir, tgt, d0] = VIEWS[q.get('view') || 'front'];
const dist = parseFloat(q.get('dist') || '0') || d0;
if ((q.get('view') || '') === 'fps') { cam.fov = 78; list.forEach(g => { g.userData.headMesh.visible = false; }); }
cam.fov = parseFloat(q.get('fov') || '0') || (q.get('view') === 'fps' ? 78 : 35);
const dn = new THREE.Vector3(...dir).normalize(), tg = new THREE.Vector3(...tgt);
cam.position.copy(tg).addScaledVector(dn, dist);
if (q.get('view') === 'fps') { cam.position.set(0, 1.62, 0.02); tg.set(0, 1.52, 5); }
cam.lookAt(tg);
cam.aspect = W / H; cam.updateProjectionMatrix();
window.__scene = scene; window.__cam = cam;
(function loop(){ renderer.render(scene, cam); window.__ready = true; window.__info = renderer.info.render; requestAnimationFrame(loop); })();
