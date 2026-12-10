import * as THREE from "three";
import { surface } from "./surface.js";
import { G, M, mergeParts, RNG } from "./util.js";

let waterAlpha;

// Dressing uses the same road transform and height sampler as gameplay. Only
// solid railings enter collision/navigation; paint, puddles and distant hills
// remain visual. All per-stage resources are owned by World._merged/_materials.
export function buildRoadside(world) {
  const waterfront = ["harbor", "coast", "river"].includes(world.type);
  const { sA, cA } = world,
    rng = RNG(world.seed ^ 0x713e);
  const xyz = (x, z, lift = 0) => {
    const wx = cA * x + sA * z,
      wz = -sA * x + cA * z;
    return [wx, world.height(wx, wz) + lift, wz];
  };
  function mesh(geo, material, shadow = false) {
    const m = new THREE.Mesh(geo, material);
    m.receiveShadow = true;
    m.castShadow = shadow;
    world._merged.push(geo);
    world.group.add(m);
    return m;
  }
  function ribbon(x0, x1, z0, z1, lift) {
    const segments = Math.max(1, Math.ceil((z1 - z0) * 2));
    const geo = new THREE.PlaneGeometry(x1 - x0, z1 - z0, 2, segments);
    const p = geo.attributes.position,
      uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      let x = x0 + uv.getX(i) * (x1 - x0);
      const z = z0 + uv.getY(i) * (z1 - z0);
      if (x1 - x0 > 3)
        x +=
          Math.sign(x) *
          (0.035 * Math.sin(z * 3.1) + 0.06 * Math.sin(z * 0.81));
      p.setXYZ(i, ...xyz(x, z, lift));
      uv.setXY(i, x / 3, z / 3);
    }
    // Plane UV's V axis is remapped to +Z, so reverse winding after remapping.
    const ix = geo.index;
    for (let i = 0; i < ix.count; i += 3) {
      const a = ix.getX(i);
      ix.setX(i, ix.getX(i + 2));
      ix.setX(i + 2, a);
    }
    geo.computeVertexNormals();
    return geo;
  }
  mesh(ribbon(-2.7, 2.7, -77, 77, 0.026), surface("road"));
  const roadPaint = M(0x9e9c80, { rough: 1 });
  const markings = [];
  // Short worn dashes leave the camp readable, without a pristine new highway.
  for (let z = -75; z < 75; z += 7) {
    if (rng() > 0.22)
      markings.push(ribbon(-0.045, 0.045, z, z + rng.range(1.3, 2.4), 0.034));
  }
  if (markings.length)
    mesh(mergeParts(markings.map((geo) => ({ geo }))), roadPaint);
  markings.forEach((g) => g.dispose());
  if (!waterAlpha) {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d"),
      fade = g.createRadialGradient(64, 64, 28, 64, 64, 64);
    fade.addColorStop(0, "#ddd");
    fade.addColorStop(0.72, "#aaa");
    fade.addColorStop(1, "#000");
    g.fillStyle = fade;
    g.fillRect(0, 0, 128, 128);
    waterAlpha = new THREE.CanvasTexture(c);
  }
  const wet = new THREE.MeshPhysicalMaterial({
    color: 0x292e2b,
    roughness: 0.21,
    metalness: 0.05,
    clearcoat: 1,
    clearcoatRoughness: 0.12,
    alphaMap: waterAlpha,
    transparent: true,
    depthWrite: false,
  });
  wet.name = "shallow-water";
  world._materials.push(wet);
  const puddles = [];
  for (let n = 0; n < 15; n++) {
    const side = n % 2 ? 1 : -1,
      x = side * rng.range(1.5, 2.5),
      z = rng.range(-65, 65);
    const center = xyz(x, z, 0.04),
      rx = rng.range(0.2, 0.5),
      rz = rng.range(0.55, 1.4);
    const points = [],
      uvs = [],
      indices = [];
    points.push(...center);
    uvs.push(0.5, 0.5);
    for (let k = 0; k <= 24; k++) {
      const a = (k * Math.PI * 2) / 24,
        r = 0.85 + 0.15 * Math.sin(a * 5 + n);
      points.push(
        ...xyz(x + Math.cos(a) * rx * r, z + Math.sin(a) * rz * r, 0.041),
      );
      uvs.push(Math.cos(a) * 0.5 + 0.5, Math.sin(a) * 0.5 + 0.5);
      if (k) indices.push(0, k + 1, k);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    puddles.push(geo.toNonIndexed());
    geo.dispose();
  }
  // All water patches share a single draw.
  const waterParts = puddles.map((geo) => ({ geo }));
  mesh(mergeParts(waterParts), wet);
  puddles.forEach((g) => g.dispose());

  if (world.type !== "forest" && world.type !== "valley" && !waterfront) {
    const rail = [],
      bolts = [],
      concrete = [];
    for (const side of [-1, 1])
      for (let z = -60; z <= 60; z += 3) {
        if (Math.abs(z) < 27 || (z > 35 && z < 44)) continue;
        const [x, y, wz] = xyz(side * 4.2, z);
        rail.push({
          geo: G("box", 0.09, 0.88, 0.09),
          x,
          y: y + 0.44,
          z: wz,
          ry: world.roadA,
        });
        for (const dy of [0.55, 0.76])
          rail.push({
            geo: G("box", 0.08, 0.12, 3.05),
            x,
            y: y + dy,
            z: wz,
            ry: world.roadA,
          });
        bolts.push({
          geo: G("sph", 0.025, 6, 4),
          x: x - side * cA * 0.055,
          y: y + 0.69,
          z: wz + side * sA * 0.055,
        });
        concrete.push({
          geo: G("box", 0.3, 0.12, 0.3),
          x,
          y: y + 0.03,
          z: wz,
          ry: world.roadA,
        });
        // Cover each rail span, not just its support post, so visible barriers
        // cannot be walked or routed through between posts.
        for (const dz of [-1, 0, 1]) {
          const p = xyz(side * 4.2, z + dz);
          world.colliders.push({ x: p[0], z: p[2], r: 0.22 });
          world.blockCircle(p[0], p[2], 0.22);
        }
      }
    if (rail.length) {
      world.addMerged(rail, surface("steel"));
      world.addMerged(bolts, M(0x9b9c88, { rough: 0.5, metal: 0.6 }));
      world.addMerged(concrete, M(0x55554b, { rough: 1 }));
    }
  }
  // Low distant landforms close the horizon without occupying the playable map.
  const buildings = [],
    vertices = [],
    indices = [];
  const segments = 160;
  for (let ring = 0; ring < 4; ring++)
    for (let k = 0; k <= segments; k++) {
      const a = (k * Math.PI * 2) / segments;
      const ridge =
        8 +
        Math.sin(a * 3 + 1) * 4 +
        Math.sin(a * 7) * 3 +
        Math.sin(a * 17) * 0.9;
      const radius =
        [77, 106, 143, 186][ring] + (ring ? Math.sin(a * 5) * 7 : 0);
      const rx = Math.cos(a) * radius;
      vertices.push(
        rx,
        waterfront && world.type !== "river" && rx > 25
          ? -14
          : [-4, ridge * 0.45, ridge, -6][ring],
        Math.sin(a) * radius,
      );
      if (ring < 3 && k < segments) {
        const b = ring * (segments + 1) + k,
          c = b + segments + 1;
        indices.push(b, b + 1, c, b + 1, c + 1, c);
      }
    }
  const ridgeGeo = new THREE.BufferGeometry();
  ridgeGeo.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(vertices, 3),
  );
  ridgeGeo.setIndex(indices);
  ridgeGeo.computeVertexNormals();
  mesh(ridgeGeo, M(0x444f4d, { rough: 1 }));
  if (world.type !== "forest")
    for (let k = 0; k < 9; k++) {
      const [x, , z] = xyz(rng.range(-45, -20), -rng.range(88, 112)),
        h = rng.range(6, 15);
      buildings.push({
        geo: new THREE.BoxGeometry(rng.range(5, 10), h, rng.range(5, 9)),
        x,
        y: h / 2 - 2,
        z,
        ry: world.roadA,
      });
    }
  if (buildings.length) {
    world.addMerged(buildings, M(0x4a504c, { rough: 1 }), false);
    buildings.forEach((b) => b.geo.dispose());
  }
}
