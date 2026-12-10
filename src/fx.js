import * as THREE from 'three';
import { G, V3, rand, pick, clamp } from './util.js';

// ============ GPU 点粒子（按需逐帧写入存活粒子）============
class Particles {
  constructor(scene, count, additive) {
    this.cap = count; this.alive = 0;
    this.p = new Float32Array(count * 3); this.v = new Float32Array(count * 3);
    this.life = new Float32Array(count); this.max = new Float32Array(count);
    this.size = new Float32Array(count); this.grow = new Float32Array(count);
    this.col = new Float32Array(count * 3); this.grav = new Float32Array(count); this.drag = new Float32Array(count);
    this.aPos = new Float32Array(count * 3); this.aCol = new Float32Array(count * 3); this.aSize = new Float32Array(count); this.aAlpha = new Float32Array(count);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.aPos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('pcolor', new THREE.BufferAttribute(this.aCol, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('size', new THREE.BufferAttribute(this.aSize, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('alpha', new THREE.BufferAttribute(this.aAlpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setDrawRange(0, 0);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `attribute float size; attribute float alpha; attribute vec3 pcolor; varying vec3 vC; varying float vA;
        void main(){ vC=pcolor; vA=alpha; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=size*(430.0/max(0.5,-mv.z)); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `varying vec3 vC; varying float vA;
        void main(){ float r=length(gl_PointCoord-0.5); float a=smoothstep(0.5,0.1,r)*vA; if(a<0.012) discard; gl_FragColor=vec4(vC,a); }`,
    });
    this.points = new THREE.Points(geo, mat); this.points.frustumCulled = false;
    this.geo = geo; scene.add(this.points);
    this._c = new THREE.Color();
  }
  // o: {x,y,z,n,vel,speed,spread,life,lifeVar,size,sizeVar,color|colors,gravity,drag,grow}
  emit(o) {
    const n = o.n ?? 6;
    for (let k = 0; k < n; k++) {
      let i = this.alive;
      if (i >= this.cap) i = Math.floor(Math.random() * this.cap); else this.alive++;
      const i3 = i * 3;
      const r = Math.random() * 2 - 1, a = Math.random() * 6.283, q = Math.sqrt(1 - r * r), sp = (o.speed ?? 1) * rand(0.35, 1);
      this.p[i3] = o.x + rand(-0.05, 0.05); this.p[i3 + 1] = o.y; this.p[i3 + 2] = o.z + rand(-0.05, 0.05);
      const spread = o.spread ?? 1;
      this.v[i3] = (Math.cos(a) * q * spread + (o.vel?.x ?? 0)) * sp;
      this.v[i3 + 1] = (r * spread + (o.vel?.y ?? 0)) * sp;
      this.v[i3 + 2] = (Math.sin(a) * q * spread + (o.vel?.z ?? 0)) * sp;
      this.max[i] = this.life[i] = o.life + rand(-0.5, 0.5) * (o.lifeVar ?? 0);
      this.size[i] = o.size + rand(-0.5, 0.5) * (o.sizeVar ?? 0);
      this.grow[i] = o.grow ?? 0; this.grav[i] = o.gravity ?? 0; this.drag[i] = o.drag ?? 0;
      this._c.set(o.colors ? pick(o.colors) : o.color ?? 0xffffff);
      this.col[i3] = this._c.r; this.col[i3 + 1] = this._c.g; this.col[i3 + 2] = this._c.b;
    }
  }
  _kill(i) {
    const l = --this.alive;
    const i3 = i * 3, l3 = l * 3;
    for (let k = 0; k < 3; k++) { this.p[i3 + k] = this.p[l3 + k]; this.v[i3 + k] = this.v[l3 + k]; this.col[i3 + k] = this.col[l3 + k]; }
    this.life[i] = this.life[l]; this.max[i] = this.max[l]; this.size[i] = this.size[l];
    this.grow[i] = this.grow[l]; this.grav[i] = this.grav[l]; this.drag[i] = this.drag[l];
  }
  update(dt) {
    let i = 0;
    while (i < this.alive) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this._kill(i); continue; }
      const i3 = i * 3, dr = 1 - this.drag[i] * dt;
      this.v[i3] *= dr; this.v[i3 + 1] = this.v[i3 + 1] * dr + this.grav[i] * dt; this.v[i3 + 2] *= dr;
      this.p[i3] += this.v[i3] * dt; this.p[i3 + 1] += this.v[i3 + 1] * dt; this.p[i3 + 2] += this.v[i3 + 2] * dt;
      this.size[i] += this.grow[i] * dt;
      const k = this.life[i] / this.max[i];
      this.aPos[i3] = this.p[i3]; this.aPos[i3 + 1] = this.p[i3 + 1]; this.aPos[i3 + 2] = this.p[i3 + 2];
      this.aCol[i3] = this.col[i3]; this.aCol[i3 + 1] = this.col[i3 + 1]; this.aCol[i3 + 2] = this.col[i3 + 2];
      this.aSize[i] = this.size[i]; this.aAlpha[i] = k < 0.7 ? 1 : k / 0.3;
      i++;
    }
    this.geo.setDrawRange(0, this.alive);
    for (const a of ['position', 'pcolor', 'size', 'alpha']) this.geo.attributes[a === 'position' ? 'position' : a].needsUpdate = true;
  }
}

// 可复用的动态点光源池（数量固定，避免着色器反复重编译）
export class LightPool {
  constructor(scene, n = 6) {
    this.free = [];
    for (let i = 0; i < n; i++) { const l = new THREE.PointLight(0xff9040, 0, 20, 2); l.visible = true; scene.add(l); this.free.push(l); }
  }
  acquire() { return this.free.pop() || null; }
  release(l) { if (!l) return; l.intensity = 0; if (!this.free.includes(l)) this.free.push(l); }
}

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.spark = new Particles(scene, 1400, true);
    this.smoke = new Particles(scene, 1400, false);
    this.lights = new LightPool(scene, 7);
    // 曳光
    const tg = G('cyl', 0.013, 0.013, 1, 5).clone(); tg.rotateX(Math.PI / 2); tg.translate(0, 0, 0.5);
    this.tracers = [];
    for (let i = 0; i < 28; i++) {
      const m = new THREE.Mesh(tg, new THREE.MeshBasicMaterial({ color: 0xffe2b0, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.visible = false; m.frustumCulled = false; scene.add(m);
      this.tracers.push({ m, life: 0 });
    }
    this._ti = 0;
    // 地面痕迹
    this.marks = []; this._mi = 0;
    // 雨
    const RN = 900, rp = new Float32Array(RN * 6);
    for (let i = 0; i < RN; i++) {
      const x = rand(-20, 20), y = rand(0, 24), z = rand(-20, 20), l = rand(0.5, 0.9);
      rp.set([x, y, z, x, y - l, z], i * 6);
    }
    const rgeo = new THREE.BufferGeometry(); rgeo.setAttribute('position', new THREE.BufferAttribute(rp, 3));
    this.rain = new THREE.LineSegments(rgeo, new THREE.LineBasicMaterial({ color: 0xa9b8cc, transparent: true, opacity: 0.3 }));
    this.rain.frustumCulled = false; this.rain.visible = false; scene.add(this.rain);
    this.rainAmt = 0; this._rainBase = rp.slice();
  }

  tracer(a, b, color = 0xffe2b0, thick = 1) {
    const t = this.tracers[this._ti++ % this.tracers.length];
    const m = t.m; m.visible = true; m.position.copy(a); m.lookAt(b);
    m.scale.set(thick, thick, a.distanceTo(b)); m.material.color.setHex(color); m.material.opacity = 0.95;
    t.life = 0.07;
  }
  muzzle(p) {
    this.spark.emit({ x: p.x, y: p.y, z: p.z, n: 5, speed: 7, spread: 0.35, life: 0.06, lifeVar: 0.04, size: 0.22, sizeVar: 0.1, colors: [0xffe9c0, 0xffb050] });
    this.smoke.emit({ x: p.x, y: p.y, z: p.z, n: 2, speed: 0.8, spread: 0.5, life: 0.5, lifeVar: 0.3, size: 0.14, grow: 0.5, color: 0x6a6a66, drag: 2, vel: { y: 0.5 } });
  }
  blood(p, dir) {
    this.smoke.emit({ x: p.x, y: p.y, z: p.z, n: 16, speed: 4.2, spread: 0.65, vel: dir, life: 0.55, lifeVar: 0.25, size: 0.14, sizeVar: 0.08, colors: [0x8a1b16, 0x5e1210, 0x330808], gravity: -14, drag: 1.5 });
    this.smoke.emit({ x: p.x, y: p.y, z: p.z, n: 2, speed: 0.8, spread: 0.6, life: 0.5, lifeVar: 0.3, size: 0.2, grow: 0.8, color: 0x3d1414, drag: 3, vel: dir });
  }
  impact(p, n) {
    this.spark.emit({ x: p.x, y: p.y, z: p.z, n: 6, speed: 6, spread: 0.7, vel: { x: n.x * 3, y: n.y * 3 + 1, z: n.z * 3 }, life: 0.22, lifeVar: 0.15, size: 0.07, sizeVar: 0.04, colors: [0xffd9a0, 0xffa040] });
    this.smoke.emit({ x: p.x, y: p.y, z: p.z, n: 2, speed: 0.7, spread: 0.5, life: 0.5, lifeVar: 0.3, size: 0.12, grow: 0.6, color: 0x565249, drag: 2 });
  }
  embers(x, y, z, n = 2) {
    this.spark.emit({ x, y, z, n, speed: 1.6, spread: 0.5, vel: { y: 1.6 }, life: 0.7, lifeVar: 0.5, size: 0.09, sizeVar: 0.05, colors: [0xff8a2a, 0xffc060, 0xff5a1a], drag: 0.6 });
  }
  smokePuff(x, y, z, n = 1, big = false) {
    this.smoke.emit({ x, y, z, n, speed: 0.7, spread: 0.6, vel: { y: 1.1 }, life: 1.6, lifeVar: 0.8, size: big ? 0.5 : 0.25, grow: big ? 0.9 : 0.5, colors: [0x2c2c2a, 0x3a3936, 0x242422], drag: 0.5 });
  }
  dust(x, y, z, n = 5) {
    this.smoke.emit({ x, y, z, n, speed: 1.6, spread: 0.8, vel: { y: 0.8 }, life: 0.8, lifeVar: 0.4, size: 0.3, grow: 0.7, colors: [0x4a4238, 0x3b352d], drag: 1.5 });
  }
  explosion(p, r = 3) {
    this.spark.emit({ x: p.x, y: p.y + 0.5, z: p.z, n: 46, speed: 11 * r / 3, spread: 1, life: 0.4, lifeVar: 0.3, size: 0.26, sizeVar: 0.16, colors: [0xffd080, 0xff9030, 0xfff0c0], gravity: -9, drag: 1.6 });
    this.spark.emit({ x: p.x, y: p.y + 0.5, z: p.z, n: 16, speed: 5, spread: 1, vel: { y: 2 }, life: 0.9, lifeVar: 0.5, size: 0.08, sizeVar: 0.05, colors: [0xffc060, 0xff7a20], gravity: -12, drag: 0.4 });
    this.smokePuff(p.x, p.y + 0.8, p.z, 14, true);
    this.dust(p.x, p.y + 0.2, p.z, 14);
    const l = this.lights.acquire();
    if (l) { l.position.set(p.x, p.y + 1.2, p.z); l.color.setHex(0xffa050); l.distance = 8 * r; l.userData.t = 0.45; l.userData.kind = 'boom'; this._flash = this._flash || []; this._flash.push(l); l.intensity = 600 * r; }
  }
  mark(x, z, r, color = 0x0c0b0a, opacity = 0.55, y = 0.03) {
    let m;
    if (this.marks.length < 90) {
      m = new THREE.Mesh(G('disc', 1, 18), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      m.rotation.x = -Math.PI / 2; m.renderOrder = 2; this.scene.add(m); this.marks.push(m);
    } else m = this.marks[this._mi++ % 90];
    m.position.set(x, y, z); m.scale.setScalar(r); m.material.color.setHex(color); m.material.opacity = opacity; m.visible = true;
    return m;
  }
  update(dt, focus, rainAmt) {
    this.spark.update(dt); this.smoke.update(dt);
    for (const t of this.tracers) { if (t.life > 0) { t.life -= dt; t.m.material.opacity = Math.max(0, t.life / 0.07); if (t.life <= 0) t.m.visible = false; } }
    if (this._flash) for (let i = this._flash.length - 1; i >= 0; i--) { const l = this._flash[i]; l.userData.t -= dt; l.intensity *= Math.pow(0.002, dt); if (l.userData.t <= 0) { this.lights.release(l); this._flash.splice(i, 1); } }
    // 雨
    this.rainAmt += (rainAmt - this.rainAmt) * Math.min(1, dt * 2);
    this.rain.visible = this.rainAmt > 0.02;
    if (this.rain.visible) {
      this.rain.position.set(focus.x, 0, focus.z);
      const a = this.rain.geometry.attributes.position, base = this._rainBase, fall = dt * 22, wind = dt * 3.5;
      for (let i = 0; i < a.count; i += 2) {
        let y = a.getY(i) - fall;
        if (y < -1) y += 25;
        const x = a.getX(i) + wind; if (x > 20) { a.setX(i, x - 40); a.setX(i + 1, x - 40); } else { a.setX(i, x); a.setX(i + 1, x); }
        a.setY(i, y); a.setY(i + 1, y - (base[i * 3 + 1] - base[i * 3 + 4]));   // 每条雨丝占 6 个浮点，顶点序号 i 对应第 i/2 条
      }
      a.needsUpdate = true;
      this.rain.material.opacity = 0.12 + this.rainAmt * 0.22;
    }
  }
  clear() {
    this.spark.alive = 0; this.smoke.alive = 0;
    for (const m of this.marks) m.visible = false;
  }
}
