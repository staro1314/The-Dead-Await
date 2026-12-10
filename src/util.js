import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const clamp = (v, a, b) => THREE.MathUtils.clamp(v, a, b);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
export const pick = arr => arr[Math.floor(Math.random() * arr.length)];
export const wrapPI = a => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
export const dist2 = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);

// 可复现随机数（每张地图一个种子）
export function RNG(seed) {
  let a = seed | 0;
  const f = () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const r = () => f();
  r.range = (a, b) => a + (b - a) * f();
  r.int = (a, b) => Math.floor(a + (b - a + 1) * f());
  r.pick = arr => arr[Math.floor(f() * arr.length)];
  r.chance = p => f() < p;
  return r;
}

// 值噪声 fbm，返回约 [-1,1]
export function makeNoise(seed = 1) {
  const h = (ix, iz) => { const s = Math.sin(ix * 127.1 + iz * 311.7 + seed * 74.7) * 43758.5453; return s - Math.floor(s); };
  const n2 = (x, z) => {
    const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
    const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
    return lerp(lerp(h(ix, iz), h(ix + 1, iz), u), lerp(h(ix, iz + 1), h(ix + 1, iz + 1), u), v);
  };
  return (x, z, oct = 4) => {
    let a = 0, amp = 0.5, fr = 1, tot = 0;
    for (let i = 0; i < oct; i++) { a += (n2(x * fr, z * fr) - 0.5) * 2 * amp; tot += amp; amp *= 0.5; fr *= 2.03; }
    return a / tot;
  };
}

// ============ 程序化细节贴图 ============
let _detailNormal = null, _detailAlbedo = null;
function canvasTex(fn, size, repeat, srgb) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  fn(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// 微表面法线：给所有实体材质加颗粒，消除“塑料感”
export function detailNormal() {
  if (_detailNormal) return _detailNormal;
  _detailNormal = canvasTex((g, S) => {
    const img = g.createImageData(S, S);
    const hgt = new Float32Array(S * S);
    for (let i = 0; i < hgt.length; i++) hgt[i] = Math.random();
    for (let pass = 0; pass < 2; pass++) { // 轻微模糊，避免纯噪点
      const cp = hgt.slice();
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const i = y * S + x;
        hgt[i] = (cp[i] * 4 + cp[y * S + ((x + 1) % S)] + cp[y * S + ((x - 1 + S) % S)] + cp[((y + 1) % S) * S + x] + cp[((y - 1 + S) % S) * S + x]) / 8;
      }
    }
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const l = hgt[y * S + ((x - 1 + S) % S)], r = hgt[y * S + ((x + 1) % S)];
      const u = hgt[((y - 1 + S) % S) * S + x], d = hgt[((y + 1) % S) * S + x];
      const nx = (l - r) * 2.2, ny = (u - d) * 2.2, len = Math.hypot(nx, ny, 1);
      const i = (y * S + x) * 4;
      img.data[i] = (nx / len * 0.5 + 0.5) * 255; img.data[i + 1] = (ny / len * 0.5 + 0.5) * 255;
      img.data[i + 2] = (1 / len * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, 256, 1, false);
  return _detailNormal;
}
// 地表细节：灰度污渍/斑驳，叠加在地形顶点色上
export function detailAlbedo() {
  if (_detailAlbedo) return _detailAlbedo;
  _detailAlbedo = canvasTex((g, S) => {
    const img = g.createImageData(S, S);
    const n = makeNoise(77);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const v = 0.78 + 0.22 * (n(x / S * 6, y / S * 6, 4) * 0.5 + 0.5) + (Math.random() - 0.5) * 0.08;
      const i = (y * S + x) * 4, c = clamp(v, 0.5, 1.05) * 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = c; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, 512, 1, true);
  return _detailAlbedo;
}

// ============ 材质缓存 ============
const _mats = new Map();
export function M(color, o = {}) {
  const key = [color, o.rough, o.metal, o.em, o.emi, o.opacity, o.side, o.flat ? 1 : 0, o.map ? 1 : 0, o.nd ? 1 : 0].join('|');
  if (_mats.has(key)) return _mats.get(key);
  const m = new THREE.MeshStandardMaterial({
    color, roughness: o.rough ?? 0.8, metalness: o.metal ?? 0.04,
    emissive: o.em ?? 0x000000, emissiveIntensity: o.emi ?? 1,
    transparent: o.opacity !== undefined, opacity: o.opacity ?? 1,
    side: o.side ?? THREE.FrontSide, flatShading: !!o.flat, map: o.map || null,
  });
  if (o.detail !== false && !o.em && !o.map) { m.normalMap = detailNormal(); m.normalScale.set(o.nd ?? 0.3, o.nd ?? 0.3); }
  _mats.set(key, m);
  return m;
}

// ============ 几何体缓存 ============
const _geos = new Map();
export function G(kind, ...a) {
  const key = kind + a.join(',');
  if (_geos.has(key)) return _geos.get(key);
  let g;
  if (kind === 'box') g = new THREE.BoxGeometry(...a);
  else if (kind === 'rb') g = new RoundedBoxGeometry(a[0], a[1], a[2], 3, Math.min(a[3], Math.min(a[0], a[1], a[2]) / 2));
  else if (kind === 'cyl') g = new THREE.CylinderGeometry(a[0], a[1], a[2], a[3] ?? 16);
  else if (kind === 'sph') g = new THREE.SphereGeometry(a[0], a[1] ?? 16, a[2] ?? 12);
  else if (kind === 'cap') g = new THREE.CapsuleGeometry(a[0], a[1], 4, 10);
  else if (kind === 'cone') g = new THREE.ConeGeometry(a[0], a[1], a[2] ?? 10);
  else if (kind === 'torus') g = new THREE.TorusGeometry(a[0], a[1], 8, 24);
  else if (kind === 'disc') g = new THREE.CircleGeometry(a[0], a[1] ?? 24);
  else if (kind === 'plane') g = new THREE.PlaneGeometry(a[0], a[1]);
  else if (kind === 'ico') g = new THREE.IcosahedronGeometry(a[0], a[1] ?? 1);
  else if (kind === 'tube') { // 半圆棚布：半个圆柱面
    g = new THREE.CylinderGeometry(a[0], a[0], a[1], 14, 1, true, 0, Math.PI);
    g.rotateX(Math.PI / 2); g.rotateZ(Math.PI / 2);
  }
  _geos.set(key, g);
  return g;
}
export function put(geo, material, p = {}) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(p.x || 0, p.y || 0, p.z || 0);
  m.rotation.set(p.rx || 0, p.ry || 0, p.rz || 0, 'YXZ');
  if (p.s !== undefined) m.scale.setScalar(p.s);
  else m.scale.set(p.sx || 1, p.sy || 1, p.sz || 1);
  if (p.shadow !== false) { m.castShadow = true; m.receiveShadow = true; }
  return m;
}

// 合并大量静态部件为单个几何体（大幅降低 draw call）
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
export function mergeParts(parts) {
  const list = [];
  for (const p of parts) {
    let g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    _e.set(p.rx || 0, p.ry || 0, p.rz || 0, 'YXZ'); _q.setFromEuler(_e);
    _m4.compose(V3(p.x || 0, p.y || 0, p.z || 0), _q, V3(p.s || 1, p.s || 1, p.s || 1));
    g.applyMatrix4(_m4);
    list.push(g);
  }
  const out = mergeGeometries(list, false);
  list.forEach(g => g.dispose());
  return out;
}

// 角度 → 方位名（世界北 = -Z）
export function dirName(x, z) {
  const a = Math.atan2(x, -z);
  const names = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
  return names[Math.round(((a + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 4)) % 8];
}
