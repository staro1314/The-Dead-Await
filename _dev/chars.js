// 临时检视页：开源角色 + 动画网格。参数：
//   dir=/path/  chars=lis,matt  clips=idle,walk  frames=0,0.5  cols=N(每行个数)  view=front|side|34|back
//   yaw=deg  labels=0  spacing=1.2  scale=1  weapon=Rifle hand=LowerArm_R wx= wy= wz= rx= ry= rz=(度)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const q = new URLSearchParams(location.search);
const dir = q.get('dir') || '/_assets_tmp/out/';
const chars = (q.get('chars') || 'lis').split(',');
const clips = (q.get('clips') || 'idle').split(',');
const frames = (q.get('frames') || '0.5').split(',').map(Number);
const spacing = +(q.get('spacing') || 1.2);
const labels = q.get('labels') !== '0';
const info = { errors: [], props: {}, bones: [] };

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2a2f3a);
const cam = new THREE.PerspectiveCamera(30, 1, 0.05, 200);
scene.add(new THREE.HemisphereLight(0xbcd0ee, 0x40372c, 1.5));
const sun = new THREE.DirectionalLight(0xfff1d6, 3.2);
sun.position.set(-3, 6, 4);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.02;
scene.add(sun);

const loader = new GLTFLoader();
const load = url => new Promise((res, rej) => loader.load(url, res, undefined, e => rej(new Error(url + ' ' + (e.message || e.target?.status)))));

try {
  if (q.get('mode') === 'props') {
    // props in a row, seen from the left (+Z points right). A red cone marks +Z, a green cone +Y.
    const ps = (await load(dir + 'props.glb')).scene;
    ps.updateMatrixWorld(true);
    const names = (q.get('props') || 'Rifle,Pistol,Shotgun,SMG,Knife,Axe,Shoulder').split(',');
    names.forEach((n, i) => {
      const o = ps.getObjectByName(n);
      if (!o) { info.errors.push('no prop ' + n); return; }
      o.position.set(i * 1.8 - (names.length - 1) * 0.9, 0, 0);
      (window.__props = window.__props || {})[n] = o;
      o.traverse(m => { if (m.isMesh) { m.castShadow = true; m.frustumCulled = false; } });
      scene.add(o);
      const mk = (dir, col, len) => { const g = new THREE.Group(); const c = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.16, 12), new THREE.MeshBasicMaterial({ color: col })); c.position.y = len / 2; g.add(c); g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); g.position.copy(o.position); scene.add(g); };
      mk(new THREE.Vector3(0, 0, 1), 0xff3030, 0.6);
      mk(new THREE.Vector3(0, 1, 0), 0x30ff30, 0.4);
      const d = document.createElement('div');
      d.textContent = n + ' ' + JSON.stringify((() => { const b = new THREE.Box3().setFromObject(o); return [b.min.toArray().map(x => +x.toFixed(2)), b.max.toArray().map(x => +x.toFixed(2))]; })());
      d.dataset.x = o.position.x; d.dataset.z = 0; d.dataset.y = 0.75;
      document.getElementById('labels').appendChild(d);
    });
    const aspect = innerWidth / innerHeight;
    const D = Math.max(names.length * 1.8 / aspect, 1.4) / 2 / Math.tan(cam.fov * Math.PI / 360) * 1.15 + 0.5;
    cam.position.set(0, 0, D);
    cam.lookAt(0, 0.25, 0);
    renderer.setSize(innerWidth, innerHeight);
    renderer.render(scene, cam);
    const v = new THREE.Vector3();
    for (const d of document.querySelectorAll('#labels div')) {
      v.set(+d.dataset.x, +d.dataset.y, 0).project(cam);
      d.style.left = (v.x * 0.5 + 0.5) * innerWidth + 'px';
      d.style.top = (-v.y * 0.5 + 0.5) * innerHeight + 'px';
    }
    window.__info = info; window.__ready = true;
  } else {
    window.__THREE = THREE;
  const own = q.get('clipsFrom') === 'self';
  const [animGltf, ...charGltfs] = await Promise.all([
    own ? Promise.resolve({ animations: [] }) : load(dir + 'animations.glb'),
    ...chars.map(c => load(dir + c + '.glb')),
  ]);
  let propsScene = null;
  if (q.get('weapon')) {
    try { propsScene = (await load(dir + 'props.glb')).scene; } catch (e) { info.errors.push(e.message); }
    if (propsScene) {
      propsScene.updateMatrixWorld(true);
      propsScene.traverse(o => {
        if (o.isMesh) {
          const b = new THREE.Box3().setFromObject(o);
          info.props[o.name] = { size: b.getSize(new THREE.Vector3()).toArray().map(v => +v.toFixed(3)), min: b.min.toArray().map(v => +v.toFixed(3)), max: b.max.toArray().map(v => +v.toFixed(3)) };
        }
      });
    }
  }
  const allClips = own ? charGltfs[0].animations : animGltf.animations;
  info.clips = allClips.map(c => c.name + ':' + c.duration.toFixed(2)).join(' ');
  const findClip = n => allClips.find(c => c.name === n || c.name.split('|').pop() === n);

  const cells = [];
  for (const cl of clips) for (const ch of chars) for (const fr of frames) cells.push({ cl, ch, fr });
  const ncols = Math.max(1, Math.min(cells.length, +(q.get('cols') || cells.length)));
  const rows = Math.ceil(cells.length / ncols);
  const W = (ncols - 0.5) * spacing, H = (rows - 0.5) * spacing;

  const labelBox = document.getElementById('labels');
  const v = new THREE.Vector3();
  window.__roots = [];
  cells.forEach((cell, i) => {
    const col = i % ncols, row = Math.floor(i / ncols);
    const ci = chars.indexOf(cell.ch);
    const root = SkeletonUtils.clone(charGltfs[ci].scene);
    root.position.set(col * spacing - W / 2, 0, row * spacing - H / 2);
    root.rotation.y = +(q.get('yaw') || 0) * Math.PI / 180;
    const scale = +(q.get('scale') || 1);
    root.scale.setScalar(scale);
    scene.add(root);
    root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; if (o.material.map) o.material.map.anisotropy = 4; } });
    if (!i) root.traverse(o => { if (o.isBone) info.bones.push(o.name); });
    const clip = findClip(cell.cl);
    if (!clip) info.errors.push('clip missing ' + cell.cl);
    else {
      const mixer = new THREE.AnimationMixer(root);
      mixer.clipAction(clip).play();
      mixer.setTime(cell.fr * clip.duration);
    }
    window.__roots.push({ name: cell.cl, char: cell.ch, root, clip, frame: cell.fr });
    if (propsScene && i === +(q.get('wi') || 0)) {
      const num = (k, d) => (q.get(k) || d).split(',').map(Number);
      const hand = root.getObjectByName(q.get('hand') || 'LowerArm_R');
      const prop = propsScene.getObjectByName(q.get('weapon'));
      if (hand && prop) {
        const sc = +(q.get('ws') || 0.6);
        const sock = new THREE.Group();
        const wq = num('wq', '-0.248,-0.714,-0.627,-0.187');
        sock.quaternion.set(wq[0], wq[1], wq[2], wq[3]);
        sock.position.set(...num('wp', '0,0.2,0'));
        hand.add(sock);
        sock.add(prop);
        const g = num('wg', '0,0,0');
        prop.scale.setScalar(sc);
        prop.position.set(-g[0] * sc, -g[1] * sc, -g[2] * sc);
        sock.updateMatrixWorld(true);
        const b = new THREE.Box3().setFromObject(prop);
        info.props[prop.name].world = [b.min.toArray().map(x => +x.toFixed(2)), b.max.toArray().map(x => +x.toFixed(2))];
      } else info.errors.push('hand/prop missing ' + !!hand + ' ' + !!prop);
    }
    if (labels) {
      const d = document.createElement('div');
      d.textContent = `${cell.cl}${frames.length > 1 ? ' @' + cell.fr : ''}${chars.length > 1 ? ' ' + cell.ch : ''}`;
      d.dataset.x = root.position.x; d.dataset.z = root.position.z; d.dataset.y = 1.45 * scale;
      labelBox.appendChild(d);
    }
  });

  const view = q.get('view') || '34';
  const tilt = 0.16 + 0.2 * (rows - 1);
  const dirV = view === 'front' ? new THREE.Vector3(0, tilt, 1) : view === 'back' ? new THREE.Vector3(0, tilt, -1) : view === 'side' ? new THREE.Vector3(1, tilt, 0.02) : new THREE.Vector3(0.55, tilt + 0.12, 1).normalize();
  const aspect = innerWidth / innerHeight;
  const need = Math.max(W / aspect, H * 1.1) / 2 / Math.tan(cam.fov * Math.PI / 360) * 1.12 + 1.2;
  const D = +(q.get('dist') || need);
  cam.position.copy(dirV).multiplyScalar(D);
  const ty = +(q.get('ty') || 0.62) * +(q.get('scale') || 1);
  cam.position.y += ty;
  cam.lookAt(0, ty, 0);

  const gnd = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.95 }));
  gnd.rotation.x = -Math.PI / 2;
  gnd.receiveShadow = true;
  scene.add(gnd);
  const grid = new THREE.GridHelper(200, 200, 0x555b66, 0x444a54);
  grid.position.y = 0.002;
  scene.add(grid);
  sun.position.multiplyScalar(Math.max(1, D / 5));

  const size = () => {
    renderer.setSize(innerWidth, innerHeight);
    cam.aspect = innerWidth / innerHeight;
    cam.updateProjectionMatrix();
  };
  size();
  addEventListener('resize', size);
  const render = () => {
    renderer.render(scene, cam);
    if (labels) for (const d of labelBox.children) {
      v.set(+d.dataset.x, +d.dataset.y, +d.dataset.z).project(cam);
      d.style.left = (v.x * 0.5 + 0.5) * innerWidth + 'px';
      d.style.top = (-v.y * 0.5 + 0.5) * innerHeight + 'px';
    }
  };
  render();
  window.__info = info;
  window.__ready = true;
  // debug: bone chain directions in character space
  window.__dirs = (filter = '') => {
    const CH = [['Root'], ['pelvis', 'Body'], ['spine_01', 'Hips'], ['spine_02', 'Abdomen'], ['spine_03', 'Torso'], ['neck_01', 'Neck'], ['Head'],
      ['thigh_l', 'UpperLeg_L'], ['calf_l', 'LowerLeg_L'], ['foot_l', 'Foot_L'], ['upperarm_l', 'UpperArm_L'], ['lowerarm_l', 'LowerArm_L']];
    const out = {};
    for (const r of window.__roots) {
      if (!r.name.startsWith(filter)) continue;
      r.root.updateMatrixWorld(true);
      const inv = r.root.matrixWorld.clone().invert();
      const res = {};
      for (const names of CH) {
        const name = names.find(n => r.root.getObjectByName(n));
        if (!name) continue;
        const b = r.root.getObjectByName(name);
        const p = new THREE.Vector3().setFromMatrixPosition(b.matrixWorld).applyMatrix4(inv);
        const tip = new THREE.Vector3(0, 0.13, 0).applyMatrix4(b.matrixWorld).applyMatrix4(inv);
        res[name] = { head: p.toArray().map(x => +x.toFixed(2)), y: tip.sub(p).normalize().toArray().map(x => +x.toFixed(2)) };
      }
      out[`${r.name}:${r.char}@${r.frame}`] = res;
    }
    return out;
  };
  }
} catch (e) {
  info.errors.push(String(e && e.stack || e));
  window.__info = info;
  window.__ready = true;
  console.error(e);
}
