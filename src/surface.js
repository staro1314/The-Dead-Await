import * as THREE from 'three';
import { RNG } from './util.js';

// Small deterministic texture library. Assets are generated once and shared by
// every stage; model cleanup must never dispose these shared materials/maps.
const materials = new Map();
function texture(canvas, color = false) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function surface(kind) {
  if (materials.has(kind)) return materials.get(kind);
  const S = 512, random = RNG(513 + kind.length * 71);
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = S;
  const g = canvas.getContext('2d');
  const relief = document.createElement('canvas'); relief.width = relief.height = S;
  const h = relief.getContext('2d');
  const rough = document.createElement('canvas'); rough.width = rough.height = S;
  const q = rough.getContext('2d'); q.fillStyle = '#d0d0d0'; q.fillRect(0, 0, S, S);
  const palette = {
    paint: ['#69705a', 0.72, 0.25], steel: ['#4c504d', 0.64, 0.65],
    canvas: ['#77735b', 0.94, 0], wood: ['#756044', 0.91, 0],
    rubber: ['#252826', 0.93, 0], road: ['#555552', 0.88, 0.02],
  };
  const [base, roughness, metalness] = palette[kind];
  g.fillStyle = base; g.fillRect(0, 0, S, S);
  h.fillStyle = '#888'; h.fillRect(0, 0, S, S);
  // Broad discoloration is deliberately sparse; fine grain must not obscure
  // the large shapes at normal gameplay distance.
  for (let i = 0; i < 130; i++) {
    const x = random() * S, y = random() * S, r = random.range(8, 65);
    const stain = g.createRadialGradient(x, y, 0, x, y, r);
    stain.addColorStop(0, `rgba(19,24,18,${random.range(0.015, 0.07)})`);
    stain.addColorStop(1, 'rgba(19,24,18,0)');
    g.fillStyle = stain; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 18000; i++) {
    const x = random() * S, y = random() * S, light = random() > 0.5;
    g.fillStyle = light ? 'rgba(230,222,190,.035)' : 'rgba(0,0,0,.055)';
    g.fillRect(x, y, random.range(0.5, 1.8), random.range(0.5, 1.5));
    h.fillStyle = light ? '#999' : '#777'; h.fillRect(x, y, 1, 1);
  }
  if (kind === 'paint' || kind === 'steel') {
    // Chips concentrate at a panel's bottom edge; rust runs down from damage.
    for (let i = 0; i < 160; i++) {
      const x = random() * S, y = random() < 0.7 ? random.range(460, 512) : random() * S;
      const w = random.range(1, 7), d = random.range(1, 4);
      g.fillStyle = '#4e3524'; g.fillRect(x, y, w + 2, d + 2);
      g.fillStyle = '#a48c66'; g.fillRect(x, y, w, 0.7);
      g.fillStyle = '#303633'; g.fillRect(x + 1, y + 1, w - 1, d);
      h.fillStyle = '#555'; h.fillRect(x, y, w, d);
      q.fillStyle = '#fafafa'; q.fillRect(x, y, w + 2, d + 2);
      q.fillStyle = '#999'; q.fillRect(x + 1, y + 1, w - 1, d);
      if (i % 4 === 0) {
        const run = g.createLinearGradient(0, y, 0, y + 65);
        run.addColorStop(0, 'rgba(91,50,25,.35)'); run.addColorStop(1, 'rgba(91,50,25,0)');
        g.fillStyle = run; g.fillRect(x, y + d, 2, random.range(8, 65));
      }
    }
  }
  if (kind === 'canvas') {
    for (let n = 0; n < S; n += 3) {
      g.fillStyle = n % 2 ? 'rgba(220,207,169,.09)' : 'rgba(18,24,18,.10)';
      g.fillRect(n, 0, 1, S); g.fillRect(0, n, S, 1);
      h.fillStyle = '#999'; h.fillRect(n, 0, 1, S); h.fillRect(0, n, S, 1);
    }
    for (const x of [12, 16, 496, 500]) { g.fillStyle = '#4c4c3c'; g.fillRect(x, 0, 1, S); }
    g.setLineDash([3, 4]); g.strokeStyle = '#b7ac87';
    for (const x of [20, 492]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, S); g.stroke(); }
  }
  if (kind === 'wood') {
    for (let i = 0; i < 550; i++) {
      const y = random() * S;
      g.strokeStyle = `rgba(34,23,15,${random.range(0.03, 0.17)})`;
      g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(160, y + random.range(-5, 5), 340, y + random.range(-5, 5), S, y); g.stroke();
    }
    for (let y = 0; y < S; y += 128) { g.fillStyle = '#302d23'; g.fillRect(0, y, S, 3); h.fillStyle = '#333'; h.fillRect(0, y, S, 3); }
  }
  if (kind === 'road') {
    for (let i = 0; i < 7000; i++) {
      g.fillStyle = random() < 0.5 ? '#676862' : '#353b38';
      g.fillRect(random() * S, random() * S, random.range(1, 3), random.range(1, 3));
    }
    g.strokeStyle = '#333731'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, 120);
    for (let x = 0; x <= S; x += 16) g.lineTo(x, 125 + Math.sin(x * 0.03) * 8 + random() * 8);
    g.stroke();
  }
  const m = new THREE.MeshStandardMaterial({
    map: texture(canvas, true), bumpMap: texture(relief), roughnessMap: texture(rough), bumpScale: kind === 'canvas' ? 0.018 : 0.012,
    roughness, metalness, color: 0xffffff,
  });
  if (kind === 'canvas') m.side = THREE.DoubleSide;
  m.name = `caravan-${kind}`;
  materials.set(kind, m);
  return m;
}
