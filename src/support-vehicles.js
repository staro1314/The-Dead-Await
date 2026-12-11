import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const MATERIALS = new Map();
function material(key, color, roughness = 0.7, metalness = 0.12, emissive = 0) {
  if (!MATERIALS.has(key))
    MATERIALS.set(
      key,
      new THREE.MeshStandardMaterial({
        color,
        roughness,
        metalness,
        emissive,
        emissiveIntensity: emissive ? 1.8 : 0,
      }),
    );
  return MATERIALS.get(key);
}

function roundedBox(root, mat, size, position, radius = 0.045) {
  const mesh = new THREE.Mesh(
    new RoundedBoxGeometry(...size, 3, radius),
    mat,
  );
  mesh.position.set(...position);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  root.add(mesh);
  return mesh;
}

function wheel(root, x, z, radius = 0.46) {
  const tire = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, 0.28, 24),
    material("support-tire", 0x181a18, 0.92),
  );
  tire.rotation.z = Math.PI / 2;
  tire.position.set(x, radius, z);
  tire.castShadow = true;
  root.add(tire);
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.46, radius * 0.46, 0.3, 16),
    material("support-hub", 0x8c8f84, 0.38, 0.72),
  );
  hub.rotation.z = Math.PI / 2;
  hub.position.copy(tire.position);
  root.add(hub);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const lug = new THREE.Mesh(
      new THREE.SphereGeometry(0.035, 8, 6),
      material("support-hub", 0xb8b6a9, 0.42, 0.68),
    );
    lug.position.set(
      x + Math.sign(x) * 0.16,
      radius + Math.sin(a) * radius * 0.27,
      z + Math.cos(a) * radius * 0.27,
    );
    root.add(lug);
  }
}

function makePickup(root) {
  const paint = material("support-pickup-paint", 0x48564b, 0.45, 0.32),
    darkPaint = material("support-dark-paint", 0x29302c, 0.55, 0.34),
    glass = material("support-glass", 0x17292d, 0.2, 0.38),
    trim = material("support-trim", 0x99998a, 0.43, 0.72),
    light = material("support-headlamp", 0xffd99a, 0.28, 0.1, 0xffa52a),
    tail = material("support-tail", 0x882d24, 0.35, 0.1, 0xc02b1d);

  roundedBox(root, darkPaint, [1.76, 0.34, 3.75], [0, 0.65, 0], 0.12);
  roundedBox(root, paint, [1.82, 0.53, 2.65], [0, 0.92, 0.38], 0.12);
  roundedBox(root, paint, [1.75, 0.39, 0.95], [0, 1.12, -1.2], 0.1);
  roundedBox(root, paint, [1.7, 0.92, 1.65], [0, 1.42, -0.55], 0.11);
  roundedBox(root, darkPaint, [1.72, 0.13, 1.72], [0, 1.94, -0.56], 0.055);
  roundedBox(root, glass, [1.42, 0.56, 0.045], [0, 1.53, -1.38], 0.035)
    .rotation.x = -0.17;
  roundedBox(root, glass, [1.42, 0.5, 0.04], [0, 1.5, 0.28], 0.025);
  for (const side of [-1, 1]) {
    roundedBox(root, glass, [0.045, 0.51, 0.62], [side * 0.87, 1.52, -0.83], 0.025);
    roundedBox(root, glass, [0.045, 0.45, 0.45], [side * 0.87, 1.49, -0.08], 0.02);
    roundedBox(root, trim, [0.08, 0.055, 0.18], [side * 0.94, 1.38, -1.03], 0.02);
    roundedBox(root, darkPaint, [0.12, 0.075, 1.9], [side * 0.87, 0.58, 0.1], 0.025);
    roundedBox(root, trim, [0.045, 0.045, 0.34], [side * 0.93, 1.04, 0.06], 0.015);
  }

  // Reinforced open bed with a tarp roll and tied-down salvage.
  roundedBox(root, darkPaint, [1.55, 0.12, 1.28], [0, 1.22, 1.2], 0.035);
  for (const side of [-1, 1])
    roundedBox(root, paint, [0.12, 0.36, 1.38], [side * 0.79, 1.35, 1.2], 0.035);
  roundedBox(root, paint, [1.62, 0.32, 0.12], [0, 1.31, 1.83], 0.035);
  roundedBox(root, trim, [1.35, 0.12, 0.28], [0, 1.35, 1.16], 0.05)
    .rotation.z = -0.08;
  roundedBox(root, darkPaint, [0.58, 0.14, 0.23], [0.37, 1.4, 1.43], 0.035)
    .rotation.z = 0.11;

  roundedBox(root, darkPaint, [1.92, 0.16, 0.22], [0, 0.72, -1.93], 0.05);
  roundedBox(root, trim, [0.9, 0.28, 0.055], [0, 0.98, -1.71], 0.035);
  for (const side of [-1, 1]) {
    roundedBox(root, light, [0.34, 0.22, 0.07], [side * 0.62, 1.16, -1.72], 0.06);
    roundedBox(root, tail, [0.22, 0.32, 0.07], [side * 0.73, 1.0, 1.73], 0.045);
    roundedBox(root, trim, [0.18, 0.13, 0.08], [side * 0.86, 1.0, -0.7], 0.035);
    for (const z of [-1.14, 1.16]) wheel(root, side * 0.94, z);
  }
  // A compact roof rack and a forward light bar make the silhouette legible.
  roundedBox(root, darkPaint, [1.35, 0.055, 0.92], [0, 2.04, -0.58], 0.025);
  for (const x of [-0.57, 0, 0.57])
    roundedBox(root, light, [0.18, 0.09, 0.1], [x, 2.13, -1.03], 0.035);
}

function makeRescueVan(root) {
  const paint = material("support-van-paint", 0xd0cbb8, 0.5, 0.18),
    stripe = material("support-van-stripe", 0x9b3930, 0.54, 0.12),
    glass = material("support-glass", 0x17292d, 0.2, 0.38),
    darkPaint = material("support-dark-paint", 0x29302c, 0.55, 0.34),
    trim = material("support-trim", 0x99998a, 0.43, 0.72),
    light = material("support-headlamp", 0xffd99a, 0.28, 0.1, 0xffa52a),
    tail = material("support-tail", 0x882d24, 0.35, 0.1, 0xc02b1d),
    beacon = material("support-beacon", 0xff572f, 0.22, 0.08, 0xff3518);

  roundedBox(root, darkPaint, [1.9, 0.36, 3.92], [0, 0.66, 0], 0.12);
  roundedBox(root, paint, [1.88, 1.42, 2.72], [0, 1.48, 0.28], 0.16);
  roundedBox(root, paint, [1.78, 0.43, 0.92], [0, 1.07, -1.45], 0.1);
  roundedBox(root, paint, [1.77, 0.2, 2.96], [0, 2.29, 0.2], 0.12);
  roundedBox(root, glass, [1.42, 0.62, 0.05], [0, 1.69, -1.17], 0.04)
    .rotation.x = -0.12;
  roundedBox(root, glass, [1.38, 0.45, 0.05], [0, 1.72, 1.66], 0.03);
  for (const side of [-1, 1]) {
    for (const z of [-0.65, 0.42, 1.27])
      roundedBox(root, glass, [0.05, 0.54, 0.74], [side * 0.94, 1.78, z], 0.035);
    roundedBox(root, stripe, [0.055, 0.18, 2.62], [side * 0.958, 1.17, 0.28], 0.02);
    roundedBox(root, trim, [0.1, 0.055, 0.24], [side * 0.99, 1.31, -0.97], 0.02);
    roundedBox(root, darkPaint, [0.11, 0.075, 2.15], [side * 0.92, 0.56, 0.2], 0.025);
    for (const z of [-1.18, 1.2]) wheel(root, side * 0.98, z, 0.44);
    roundedBox(root, tail, [0.2, 0.42, 0.07], [side * 0.74, 1.47, 1.66], 0.035);
    roundedBox(root, light, [0.3, 0.2, 0.07], [side * 0.63, 1.14, -1.71], 0.045);
  }
  roundedBox(root, trim, [1.94, 0.17, 0.2], [0, 0.73, -1.88], 0.045);
  roundedBox(root, darkPaint, [1.94, 0.13, 0.2], [0, 0.73, 1.92], 0.045);
  roundedBox(root, beacon, [0.3, 0.16, 0.38], [0, 2.45, -0.48], 0.06);
  roundedBox(root, stripe, [1.0, 0.2, 0.08], [0, 1.3, -1.91], 0.025);
}

export function makeSupportVehicle(kind, position, yaw = 0) {
  const root = new THREE.Group();
  root.name = kind === "rescue-van" ? "rescue-van" : "ranger-pickup";
  root.userData.vehicleType = kind;
  if (kind === "rescue-van") makeRescueVan(root);
  else makePickup(root);
  root.position.set(position.x, position.y, position.z);
  root.rotation.y = yaw;
  root.userData.dispose = () =>
    root.traverse((object) => object.geometry?.dispose());
  return root;
}
