// Inspect a GLB: nodes, meshes, skins, materials, images, animations.
import fs from 'node:fs';

const file = process.argv[2];
const buf = fs.readFileSync(file);
if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not a glb');
const jsonLen = buf.readUInt32LE(12);
const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
const bin = buf.subarray(20 + jsonLen + 8);
const acc = i => json.accessors[i];
const size = (i) => { const a = acc(i); return (json.bufferViews[a.bufferView]?.byteLength ?? 0); };

const tris = json.meshes ? json.meshes.flatMap(m => m.primitives).reduce((s, p) => s + (p.indices != null ? acc(p.indices).count : acc(p.attributes.POSITION).count) / 3, 0) : 0;
console.log('file', file, (buf.length / 1e6).toFixed(2), 'MB');
console.log('asset', JSON.stringify(json.asset), 'ext', JSON.stringify(json.extensionsUsed || []), 'extras', JSON.stringify(json.asset.extras || json.extras || {}).slice(0, 300));
console.log('nodes', json.nodes.length, 'meshes', (json.meshes || []).length, 'skins', (json.skins || []).length, 'materials', (json.materials || []).length, 'images', (json.images || []).length, 'textures', (json.textures || []).length, 'anims', (json.animations || []).length, 'tris', Math.round(tris));
console.log('scene roots', json.scenes[json.scene ?? 0].nodes.map(i => `${i}:${json.nodes[i].name}`).join(', '));

console.log('--- materials');
for (const m of json.materials || []) console.log(' ', m.name, JSON.stringify({ ...m.pbrMetallicRoughness, alphaMode: m.alphaMode, double: m.doubleSided, ext: Object.keys(m.extensions || {}) }));

console.log('--- images');
for (const im of json.images || []) console.log(' ', im.name || '', im.mimeType, im.bufferView != null ? size(im.bufferView) + 'B' : im.uri, im.bufferView != null ? `${json.bufferViews[im.bufferView].byteLength}B` : '');
for (const t of json.textures || []) console.log('  texture', JSON.stringify(t));

console.log('--- meshes');
for (const m of json.meshes || []) console.log(' ', m.name, m.primitives.map(p => `mat${p.material}:${Object.keys(p.attributes).join('+')}`).join(' | '));

console.log('--- skin');
for (const s of json.skins || []) {
  console.log(' skeleton root', s.skeleton, 'joints', s.joints.length, 'ibm', s.inverseBindMatrices);
  console.log(' joints:', s.joints.map(i => json.nodes[i].name).join(', '));
}

console.log('--- non-joint nodes');
const jointSet = new Set((json.skins || []).flatMap(s => s.joints));
const walk = (i, d) => { const n = json.nodes[i]; if (!jointSet.has(i)) console.log(' '.repeat(d) + `${i}:${n.name}${n.mesh != null ? ` [mesh ${json.meshes[n.mesh].name}]` : ''}${n.skin != null ? ` skin${n.skin}` : ''} t=${JSON.stringify(n.translation)} r=${JSON.stringify(n.rotation)}`); for (const c of n.children || []) walk(c, d + 1); };
for (const r of json.scenes[json.scene ?? 0].nodes) walk(r, 0);

console.log('--- animations');
for (const a of json.animations || []) {
  const tmax = Math.max(-1, ...a.samplers.map(s => { const inp = acc(s.input); return inp.max ? inp.max[0] : 0; }));
  const paths = {}; for (const ch of a.channels) paths[ch.target.path] = (paths[ch.target.path] || 0) + 1;
  console.log(' ', a.name, 'dur', tmax.toFixed(2), JSON.stringify(paths), 'channels', a.channels.length);
}
if (process.argv[3] === 'clips') {
  // per-animation: which nodes move
  for (const a of json.animations || []) {
    const names = new Set(a.channels.map(ch => json.nodes[ch.target.node].name));
    console.log(' ', a.name, names.size, [...names].slice(0, 12).join(','));
  }
}
