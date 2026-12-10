import * as THREE from "three";
import { Assembly } from "./model-assembly.js";
import { surface } from "./surface.js";

const PI = Math.PI;
const shared = new Map();
function solid(name, color, roughness = 0.7, metalness = 0.2, emissive = 0) {
  if (!shared.has(name))
    shared.set(
      name,
      new THREE.MeshStandardMaterial({
        name,
        color,
        roughness,
        metalness,
        emissive,
        emissiveIntensity: emissive ? 2 : 0,
      }),
    );
  return shared.get(name);
}

// Open-ended cloth roof: longitudinal sag between hoops plus small creases
// near tie-downs. The broad silhouette remains smooth, never a faceted tube.
function canopy(width, length, baseY, zCenter) {
  const geo = new THREE.PlaneGeometry((width * PI) / 2, length, 40, 48);
  const p = geo.attributes.position,
    uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const u = uv.getX(i),
      v = uv.getY(i),
      a = u * PI;
    const between = Math.sin(v * PI * 4) ** 2;
    const fold =
      Math.sin(v * PI * 34 + Math.cos(a) * 3) *
      0.018 *
      (0.3 + Math.abs(Math.cos(a)));
    const sag = 0.06 * between * Math.sin(a);
    p.setXYZ(
      i,
      Math.cos(a) * (width / 2 + fold),
      baseY + Math.sin(a) * (width * 0.47 + fold) - sag,
      zCenter + (v - 0.5) * length,
    );
    uv.setXY(i, u * 1.5, v * 2.5);
  }
  geo.computeVertexNormals();
  return geo;
}

function label(text, color = "#ded9b8") {
  const key = `label:${text}`;
  if (shared.has(key)) return shared.get(key);
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, 512, 128);
  ctx.fillStyle = color;
  ctx.font = "bold 72px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 256, 66, 495);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({
    map,
    transparent: true,
    roughness: 0.9,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  mat.name = key;
  shared.set(key, mat);
  return mat;
}

export function makeCaravan() {
  const root = new THREE.Group();
  root.name = "convoy";
  let a = new Assembly();
  const truck = new THREE.Group();
  root.add(truck);
  const vehicles = [truck];
  const paint = surface("paint"),
    metal = surface("steel"),
    cloth = surface("canvas");
  const wood = surface("wood"),
    rubber = surface("rubber");
  const dark = solid("recesses", 0x171d1c, 0.88, 0.05);
  const silver = solid("exposed-steel", 0x878b7c, 0.43, 0.8);
  const rope = solid("hemp-rope", 0x9a8b66, 1, 0);
  const glass = solid("smoked-glass", 0x536568, 0.19, 0.35);
  const white = solid("warm-lamps", 0xf5dfb0, 0.25, 0.15, 0xffce81);
  const red = solid("tail-lamps", 0x652724, 0.3, 0.15, 0x9f2316);

  function wheel(x, z, radius = 0.54) {
    const side = Math.sign(x),
      y = radius;
    a.cylinder(rubber, radius, radius, 0.32, [x, y, z], [0, 0, PI / 2], 28);
    a.add(
      rubber,
      new THREE.TorusGeometry(radius * 0.76, radius * 0.23, 8, 32),
      [x + side * 0.13, y, z],
      [0, PI / 2, 0],
    );
    a.cylinder(
      metal,
      radius * 0.56,
      radius * 0.56,
      0.35,
      [x, y, z],
      [0, 0, PI / 2],
      24,
    );
    a.cylinder(
      dark,
      radius * 0.39,
      radius * 0.39,
      0.363,
      [x, y, z],
      [0, 0, PI / 2],
    );
    a.cylinder(
      paint,
      radius * 0.27,
      radius * 0.27,
      0.39,
      [x, y, z],
      [0, 0, PI / 2],
    );
    for (let k = 0; k < 8; k++) {
      const t = (k * PI) / 4;
      a.cylinder(
        silver,
        0.026,
        0.026,
        0.025,
        [
          x + side * 0.21,
          y + Math.cos(t) * radius * 0.36,
          z + Math.sin(t) * radius * 0.36,
        ],
        [0, 0, PI / 2],
        6,
      );
    }
    for (let k = 0; k < 32; k++) {
      const t = (k * PI) / 16;
      for (const offset of [-0.085, 0.085])
        a.box(
          rubber,
          [0.13, 0.035, 0.075],
          [x + offset, y + Math.cos(t) * radius, z + Math.sin(t) * radius],
          0,
          [t, offset > 0 ? 0.22 : -0.22, 0],
        );
    }
  }

  function chassis(zc, length, width = 2) {
    for (const side of [-1, 1])
      a.box(metal, [0.12, 0.2, length], [side * 0.69, 0.73, zc], 0.02);
    for (let z = zc - length / 2 + 0.25; z < zc + length / 2; z += 0.7)
      a.box(metal, [width, 0.09, 0.1], [0, 0.79, z]);
    a.box(wood, [width, 0.12, length], [0, 1.04, zc], 0.012);
  }
  function axle(z, r = 0.54) {
    a.cylinder(metal, 0.07, 0.07, 2.04, [0, r, z], [0, 0, PI / 2]);
    a.add(dark, new THREE.SphereGeometry(0.2, 12, 8), [0, r, z]);
    for (const side of [-1, 1]) {
      for (let n = 0; n < 3; n++)
        a.box(
          metal,
          [0.08, 0.025, 0.8 - n * 0.14],
          [side * 0.69, r + 0.14 + n * 0.03, z],
        );
      wheel(side * 1.04, z, r);
    }
  }
  function bodyBed(zc, length, width, base, hoopHeight) {
    for (const side of [-1, 1]) {
      a.box(paint, [0.075, 0.5, length], [(side * width) / 2, 1.32, zc], 0.018);
      for (
        let z = zc - length / 2 + 0.1;
        z <= zc + length / 2;
        z += length / 4
      ) {
        a.box(
          metal,
          [0.085, 0.62, 0.06],
          [side * (width / 2 + 0.035), 1.35, z],
        );
        for (const y of [1.13, 1.53])
          a.cylinder(
            silver,
            0.018,
            0.018,
            0.016,
            [side * (width / 2 + 0.081), y, z],
            [0, 0, PI / 2],
            6,
          );
      }
      a.box(
        metal,
        [0.1, 0.07, length + 0.1],
        [(side * width) / 2, 1.6, zc],
        0.012,
      );
    }
    a.add(cloth, canopy(width, length, base, zc));
    // Raised seam strips trace the ribs and define how the fabric is supported.
    for (let n = 0; n <= 4; n++) {
      const z = zc - length / 2 + (n * length) / 4;
      let prev = null;
      for (let j = 0; j <= 24; j++) {
        const t = (j * PI) / 24;
        const p = [
          Math.cos(t) * (width / 2 + 0.012),
          base + Math.sin(t) * hoopHeight + 0.012,
          z,
        ];
        if (prev) a.rod(rope, prev, p, 0.009, 5);
        prev = p;
      }
      for (const side of [-1, 1]) {
        a.rod(
          rope,
          [(side * width) / 2, base + 0.04, z],
          [side * (width / 2 + 0.06), 1.25, z + 0.08],
          0.012,
        );
        a.add(
          silver,
          new THREE.TorusGeometry(0.035, 0.008, 4, 8),
          [side * (width / 2 + 0.055), 1.55, z],
          [0, PI / 2, 0],
        );
      }
    }
    // End curtains stop below the arch, leaving a dark opening and rolled flap.
    for (const end of [-1, 1]) {
      const z = zc + (end * length) / 2;
      a.box(dark, [width - 0.07, 0.88, 0.028], [0, base + 0.4, z]);
      for (const side of [-1, 1])
        a.box(
          cloth,
          [width * 0.23, 0.85, 0.035],
          [side * width * 0.36, base + 0.41, z + end * 0.02],
          0,
          [0, 0, side * 0.04],
        );
      a.cylinder(
        cloth,
        0.075,
        0.075,
        width * 0.95,
        [0, base + 0.86, z + end * 0.02],
        [0, 0, PI / 2],
      );
      a.box(paint, [width, 0.48, 0.06], [0, 1.3, z + end * 0.02], 0.012);
      for (const x of [-width * 0.32, width * 0.32]) {
        a.box(metal, [0.17, 0.05, 0.09], [x, 1.1, z + end * 0.06]);
        a.cylinder(
          silver,
          0.025,
          0.025,
          0.21,
          [x, 1.1, z + end * 0.09],
          [0, 0, PI / 2],
          8,
        );
      }
    }
  }

  // Cab: sloped windscreen, separate door reveals, grille, steps and chassis.
  chassis(0, 7.25, 2.05);
  a.box(paint, [2.06, 0.58, 1.65], [0, 1.48, -2.85], 0.065);
  a.box(paint, [2.12, 1.3, 1.63], [0, 2.02, -1.34], 0.09);
  a.box(paint, [2.18, 0.11, 1.82], [0, 2.73, -1.38], 0.04);
  a.box(dark, [1.92, 0.64, 0.04], [0, 2.29, -2.17], 0.02, [-0.12, 0, 0]);
  for (const side of [-1, 1]) {
    a.box(
      glass,
      [0.88, 0.53, 0.035],
      [side * 0.47, 2.3, -2.198],
      0.018,
      [-0.12, 0, 0],
    );
    a.rod(dark, [side * 0.73, 2.08, -2.24], [side * 0.34, 2.23, -2.255], 0.012);
    a.box(dark, [0.035, 1.06, 1.22], [side * 1.069, 1.99, -1.29], 0.025);
    a.box(paint, [0.035, 0.46, 1.1], [side * 1.095, 1.74, -1.29], 0.012);
    a.box(glass, [0.035, 0.49, 1.06], [side * 1.096, 2.25, -1.31], 0.02);
    a.box(metal, [0.055, 0.035, 0.18], [side * 1.13, 1.93, -0.93], 0.01);
    a.rod(metal, [side * 1.09, 2.18, -1.96], [side * 1.29, 2.3, -2.05], 0.023);
    a.box(dark, [0.08, 0.32, 0.19], [side * 1.3, 2.34, -2.05], 0.025);
    a.box(silver, [0.012, 0.27, 0.14], [side * 1.345, 2.34, -2.05], 0.012);
    for (const y of [0.87, 1.12])
      a.box(metal, [0.27, 0.06, 0.8], [side * 1.04, y, -1.1], 0.015);
    a.box(paint, [0.42, 0.08, 1.6], [side * 0.98, 1.23, -2.65], 0.025);
    a.box(rubber, [0.36, 0.46, 0.035], [side * 1.06, 0.84, -1.81]);
    a.box(metal, [0.28, 0.44, 0.055], [side * 0.81, 1.41, -3.71], 0.028);
    a.cylinder(
      white,
      0.105,
      0.105,
      0.045,
      [side * 0.81, 1.43, -3.753],
      [PI / 2, 0, 0],
      20,
    );
    a.box(red, [0.18, 0.12, 0.035], [side * 0.94, 1.02, 3.62], 0.012);
    a.rod(metal, [side * 0.6, 0.78, -3.73], [side * 0.6, 1.1, -3.73], 0.045);
  }
  a.box(dark, [1.14, 0.38, 0.045], [0, 1.43, -3.702], 0.025);
  for (let n = 0; n < 12; n++)
    a.box(metal, [0.035, 0.33, 0.035], [-0.5 + n * 0.091, 1.43, -3.74], 0.004);
  a.box(metal, [2.29, 0.19, 0.22], [0, 0.97, -3.7], 0.03);
  a.box(dark, [0.43, 0.15, 0.025], [0, 0.99, -3.825], 0.006);
  a.cylinder(metal, 0.055, 0.055, 1.8, [-0.94, 2.22, -0.36]);
  a.cylinder(dark, 0.042, 0.042, 0.08, [-0.94, 3.16, -0.36]);
  a.rod(dark, [0.88, 2.78, -0.9], [0.94, 3.55, -0.85], 0.008);
  // Side-mounted fuel tank, retaining straps and filler neck.
  a.cylinder(metal, 0.22, 0.22, 1.1, [-0.85, 0.81, 0.16], [PI / 2, 0, 0]);
  for (const z of [-0.2, 0.52])
    a.add(silver, new THREE.TorusGeometry(0.225, 0.018, 5, 20), [
      -0.85,
      0.81,
      z,
    ]);
  axle(-2.4);
  axle(1.65);
  axle(2.92);
  bodyBed(1.3, 4.45, 2.25, 1.58, 2.25 * 0.47);
  // Spare tyre on the front bulkhead.
  a.add(rubber, new THREE.TorusGeometry(0.34, 0.13, 8, 24), [0, 2.06, -0.97]);
  a.cylinder(paint, 0.2, 0.2, 0.11, [0, 2.06, -1], [PI / 2, 0, 0]);

  a.finish(truck);
  for (const zc of [6.2, 12.5]) {
    a = new Assembly();
    chassis(zc, 4.35, 1.95);
    a.box(metal, [0.11, 0.12, 1.7], [0, 0.78, zc - 3.0], 0.015);
    for (const side of [-1, 1])
      a.rod(metal, [0, 0.78, zc - 3.5], [side * 0.68, 0.78, zc - 1.8], 0.045);
    axle(zc - 1.48, 0.47);
    axle(zc + 1.48, 0.47);
    bodyBed(zc, 4.28, 1.98, 1.55, 1.98 * 0.47);
    for (const side of [-1, 1]) {
      a.box(rubber, [0.33, 0.38, 0.035], [side * 1.04, 0.68, zc + 1.85]);
      a.box(red, [0.18, 0.13, 0.04], [side * 0.8, 1.06, zc + 2.18], 0.01);
    }
    const trailer = new THREE.Group();
    a.finish(trailer);
    trailer.traverse((o) => {
      if (o.isMesh) o.geometry.translate(0, 0, -zc);
    });
    trailer.position.z = zc;
    root.add(trailer);
    vehicles.push(trailer);
  }
  root.userData.vehicles = vehicles;
  root.userData.dispose = () => vehicles.forEach((v) => v.userData.dispose());
  // Decals remain separate transparent draws, unlike opaque structural detail.
  for (const side of [-1, 1]) {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.72, 0.18),
      label("LNC / 07"),
    );
    mesh.position.set(side * 1.119, 1.76, -1.3);
    mesh.rotation.y = (side * PI) / 2;
    root.add(mesh);
    const oldDispose = root.userData.dispose;
    root.userData.dispose = () => {
      oldDispose();
      mesh.geometry.dispose();
    };
  }
  const lantern = new THREE.Object3D();
  lantern.position.set(-0.9, 2.15, 3.95);
  root.add(lantern);
  root.userData.lantern = lantern;
  root.userData.lights = [white, red];
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.23, 0.14), white);
  lantern.add(lamp);
  const oldDispose = root.userData.dispose;
  root.userData.dispose = () => {
    oldDispose();
    lamp.geometry.dispose();
  };
  return root;
}
