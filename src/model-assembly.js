import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// All static detail is merged by material. Hundreds of seams, treads and
// fasteners become a small number of draws, with clear ownership on disposal.
export class Assembly {
  constructor() { this.parts = new Map(); }
  add(material, geometry, p = [0, 0, 0], r = [0, 0, 0]) {
    const matrix = new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(1, 1, 1));
    const geo = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    geometry.dispose(); geo.applyMatrix4(matrix);
    if (!this.parts.has(material)) this.parts.set(material, []);
    this.parts.get(material).push(geo);
  }
  box(m, size, p, bevel = 0, r) {
    this.add(m, bevel ? new RoundedBoxGeometry(...size, 1, bevel) : new THREE.BoxGeometry(...size), p, r);
  }
  cylinder(m, top, bottom, length, p, r = [0, 0, 0], segments = 16) {
    this.add(m, new THREE.CylinderGeometry(top, bottom, length, segments), p, r);
  }
  rod(m, a, b, radius = 0.014, segments = 6) {
    const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b), d = end.clone().sub(start);
    const geo = new THREE.CylinderGeometry(radius, radius, d.length(), segments);
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    this.add(m, geo, start.add(end).multiplyScalar(0.5).toArray());
  }
  finish(root) {
    const owned = [];
    for (const [mat, parts] of this.parts) {
      const geo = mergeGeometries(parts, false);
      parts.forEach(p => p.dispose());
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.name = mat.name; root.add(mesh); owned.push(geo);
    }
    root.userData.dispose = () => owned.forEach(g => g.dispose());
  }
}
