import { registerUseSite } from "./environment-use.js";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RNG, makeNoise } from "./util.js";

// All generated assets belong to the region. No external textures or per-frame
// CPU instance updates; wind is evaluated in the vertex shader.
const UP = new THREE.Vector3(0, 1, 0);
const clock = { value: 0 };
function wind(material, strength) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.vegetationTime = clock;
    shader.vertexShader =
      "uniform float vegetationTime;\n" + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      `
      #include <begin_vertex>
      vec3 seedPosition = position;
      #ifdef USE_INSTANCING
        seedPosition = (instanceMatrix * vec4(position, 1.0)).xyz;
      #endif
      float sway = sin(vegetationTime * 1.25 + seedPosition.x * .41 + seedPosition.z * .28)
        + .4 * sin(vegetationTime * 2.1 + seedPosition.z * .71);
      transformed.x += sway * ${strength.toFixed(3)} * pow(clamp(position.y, 0.0, 1.0), 2.0);
      transformed.z += sway * ${strength.toFixed(3)} * .35 * clamp(position.y, 0.0, 1.0);
    `,
    );
  };
  material.customProgramCacheKey = () => `vegetation-wind-${strength}`;
}

function foliageTexture(rng) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d");
  // Small leaves and fine twigs, with real transparent gaps in each spray.
  for (let stem = 0; stem < 7; stem++) {
    const ex = rng.range(24, 232),
      ey = rng.range(20, 100);
    ctx.strokeStyle = "#77764c";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(128, 246);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    for (let j = 1; j < 12; j++) {
      const t = j / 12,
        x = 128 + (ex - 128) * t,
        y = 246 + (ey - 246) * t;
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(x + side * 8, y);
        ctx.rotate(side * 0.7 + (ex - 128) * 0.005);
        const light = rng.int(34, 59);
        ctx.fillStyle = `hsl(${rng.int(64, 87)} 23% ${light}%)`;
        ctx.beginPath();
        ctx.ellipse(
          0,
          -7,
          rng.range(3, 5),
          rng.range(7, 12),
          0,
          0,
          Math.PI * 2,
        );
        ctx.fill();
        ctx.strokeStyle = "rgba(207,199,128,.45)";
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -14);
        ctx.stroke();
        ctx.restore();
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function barkTexture(rng) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#797369";
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 850; i++) {
    ctx.strokeStyle = rng.chance(0.5)
      ? "rgba(30,26,20,.38)"
      : "rgba(185,171,140,.25)";
    ctx.lineWidth = rng.range(0.5, 3);
    const x = rng.range(0, 256),
      y = rng.range(-50, 256);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + rng.range(-4, 4), y + rng.range(7, 65));
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 3);
  return texture;
}

function branch(a, b, radius, tip) {
  const length = a.distanceTo(b);
  const geo = new THREE.CylinderGeometry(
    tip,
    radius,
    length,
    radius > 0.08 ? 8 : 5,
    2,
  );
  geo.applyQuaternion(
    new THREE.Quaternion().setFromUnitVectors(UP, b.clone().sub(a).normalize()),
  );
  geo.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return geo;
}

function treeTemplate(rng, leafy) {
  const parts = [],
    sprays = [],
    height = rng.range(5.5, 8.5);
  let root = new THREE.Vector3();
  const lean = new THREE.Vector3(rng.range(-0.5, 0.5), 0, rng.range(-0.5, 0.5));
  for (let i = 1; i <= 5; i++) {
    const next = lean
      .clone()
      .multiplyScalar(i / 5)
      .setY((height * i) / 5);
    parts.push(
      branch(
        root,
        next,
        0.25 * (1 - (i - 1) / 5) + 0.025,
        0.25 * (1 - i / 5) + 0.025,
      ),
    );
    root = next;
  }
  // Root flare, forked limbs and tapered secondary twigs replace straight poles.
  for (let j = 0; j < 5; j++) {
    const a = j * Math.PI * 0.4;
    parts.push(
      branch(
        new THREE.Vector3(Math.cos(a) * 0.65, -0.03, Math.sin(a) * 0.65),
        new THREE.Vector3(0, 0.65, 0),
        0.065,
        0.12,
      ),
    );
  }
  for (let j = 0; j < 11; j++) {
    const angle = j * 2.399 + rng.range(-0.3, 0.3),
      y = height * rng.range(0.36, 0.88),
      reach = (1 - y / height) * 3.7 + 0.55;
    const start = lean
      .clone()
      .multiplyScalar(y / height)
      .setY(y);
    const end = start
      .clone()
      .add(
        new THREE.Vector3(
          Math.cos(angle) * reach,
          rng.range(0.6, 1.5),
          Math.sin(angle) * reach,
        ),
      );
    parts.push(branch(start, end, 0.08 * (1 - y / height) + 0.035, 0.018));
    for (const side of [-1, 1]) {
      const tip = end
        .clone()
        .add(
          new THREE.Vector3(
            Math.cos(angle + side * 0.65) * 0.75,
            0.55,
            Math.sin(angle + side * 0.65) * 0.75,
          ),
        );
      parts.push(branch(end.clone().lerp(start, 0.2), tip, 0.022, 0.004));
      if (leafy)
        for (let k = 0; k < 4; k++) {
          sprays.push({
            p: tip
              .clone()
              .add(
                new THREE.Vector3(
                  rng.range(-0.5, 0.5),
                  rng.range(-0.3, 0.3),
                  rng.range(-0.5, 0.5),
                ),
              ),
            a: rng.range(0, Math.PI * 2),
            s: rng.range(0.9, 1.5),
          });
        }
    }
  }
  const geometry = mergeGeometries(parts);
  parts.forEach((g) => g.dispose());
  return { geometry, sprays };
}

export function buildVegetationTrees(world, sites) {
  const rng = RNG(world.seed ^ 0x51ba9),
    bark = barkTexture(rng),
    leaves = foliageTexture(rng);
  world._vegetationTextures = [bark, leaves];
  const wood = new THREE.MeshStandardMaterial({
    map: bark,
    bumpMap: bark,
    bumpScale: 0.065,
    color: 0x8b8577,
    roughness: 1,
  });
  const leaf = new THREE.MeshStandardMaterial({
    map: leaves,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.95,
    color: 0x9a9b76,
  });
  wind(leaf, 0.065);
  world._materials.push(wood, leaf);
  world._vegetationLeaf = leaf;
  const templates = [
    treeTemplate(rng, false),
    treeTemplate(rng, true),
    treeTemplate(rng, true),
  ];
  const leafParts = [],
    dummy = new THREE.Object3D();
  for (let type = 0; type < 3; type++) {
    const selected = sites.filter((_, i) => i % 3 === type);
    const mesh = new THREE.InstancedMesh(
      templates[type].geometry,
      wood,
      selected.length,
    );
    mesh.name = `vegetation-tree-${type}`;
    selected.forEach((site, index) => {
      dummy.position.set(site.x, world.height(site.x, site.z) - 0.05, site.z);
      dummy.rotation.set(0, site.ry, 0);
      dummy.scale.setScalar(site.s);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
      const resource=registerUseSite(world,"tree",site.x,site.z,{
        remove:()=>{mesh.setMatrixAt(index,new THREE.Matrix4().makeScale(0,0,0));mesh.instanceMatrix.needsUpdate=true;},
      });
      const collider=world.colliders.find(c=>Math.hypot(c.x-site.x,c.z-site.z)<.01);
      if(collider)collider.useId=resource.id;
      const healthy = world.type !== "forest" || index % 3 === 0;
      if (healthy)
        for (const spray of templates[type].sprays) {
          const p = spray.p.clone().applyMatrix4(dummy.matrix);
          leafParts.push({
            useId:resource.id,
            x: p.x,
            y: p.y,
            z: p.z,
            ry: site.ry + spray.a,
            s: spray.s * site.s,
          });
        }
    });
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    world.group.add(mesh);
    world._merged.push(mesh.geometry);
  }
  const geo = new THREE.PlaneGeometry(1.45, 1.5, 1, 2);
  const canopy = new THREE.InstancedMesh(geo, leaf, leafParts.length);
  canopy.name = "vegetation-canopy";
  leafParts.forEach((p, i) => {
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(rng.range(-0.8, 0.8), p.ry, rng.range(-0.45, 0.45));
    dummy.scale.setScalar(p.s);
    dummy.updateMatrix();
    canopy.setMatrixAt(i, dummy.matrix);
    const resource=world.useSites.find(s=>s.id===p.useId);
    resource?.visuals.push({remove:()=>{canopy.setMatrixAt(i,new THREE.Matrix4().makeScale(0,0,0));canopy.instanceMatrix.needsUpdate=true;}});
    canopy.setColorAt(
      i,
      new THREE.Color().setHSL(
        rng.range(0.15, 0.22),
        0.17,
        rng.range(0.48, 0.75),
      ),
    );
  });
  canopy.castShadow = canopy.receiveShadow = true;
  canopy.computeBoundingSphere();
  canopy.onBeforeRender = () => {
    clock.value = performance.now() * 0.001;
  };
  world.group.add(canopy);
  world._merged.push(geo);
  world.vegetationStats = {
    trees: sites.length,
    canopySprays: leafParts.length,
  };
}

function grassTuft(rng, dry) {
  const vertices = [],
    colors = [],
    indices = [];
  for (let blade = 0; blade < 11; blade++) {
    const a = rng.range(0, Math.PI * 2),
      r = rng.range(0, 0.23),
      h = rng.range(0.25, dry ? 0.9 : 0.62),
      w = rng.range(0.012, 0.032);
    const x = Math.cos(a) * r,
      z = Math.sin(a) * r,
      bend = rng.range(0.1, 0.35),
      base = vertices.length / 3;
    const color = new THREE.Color(dry ? 0x9e9263 : 0x6c7950).multiplyScalar(
      rng.range(0.75, 1.25),
    );
    for (let segment = 0; segment < 3; segment++) {
      const t = segment / 2,
        bx = x + Math.cos(a) * bend * t * t,
        bz = z + Math.sin(a) * bend * t * t;
      for (const side of [-1, 1]) {
        vertices.push(
          bx + Math.sin(a) * w * (1 - t * 0.95) * side,
          h * t,
          bz - Math.cos(a) * w * (1 - t * 0.95) * side,
        );
        colors.push(
          color.r * (0.55 + 0.45 * t),
          color.g * (0.55 + 0.45 * t),
          color.b * (0.55 + 0.45 * t),
        );
      }
      if (segment < 2) {
        const n = base + segment * 2;
        indices.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildUnderstory(world) {
  const rng = RNG(world.seed ^ 0x9f451),
    noise = makeNoise((world.seed % 991) + 17);
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 1,
  });
  wind(mat, 0.07);
  world._materials.push(mat);
  const dummy = new THREE.Object3D(),
    color = new THREE.Color();
  const clear = (x, z, margin = 0.15) => {
    if (
      world.isWater?.(x, z) ||
      world.isBridge?.(x, z) ||
      world.roadClearance?.(x, z)
    )
      return false;
    if (world.type === "harbor" && x > -34 && Math.abs(z) < 47) return false;
    if (world.roadDist(x, z) < 3.25 || Math.hypot(x, z) < 8.5) return false;
    if (world.type === "gas" && Math.hypot(x - 17, z + 9) < 12) return false;
    if (world.type === "hospital" && Math.hypot(x + 21, z - 13) < 12)
      return false;
    const h = world.height(x, z);
    return (
      Math.abs(world.height(x + 0.7, z) - h) +
        Math.abs(world.height(x, z + 0.7) - h) <
        0.9 &&
      !world.colliders.some((c) => Math.hypot(x - c.x, z - c.z) < c.r + margin)
    );
  };
  let tufts = 0;
  // Spatial chunks retain frustum culling rather than drawing the whole meadow.
  for (let cx = -64; cx < 64; cx += 32)
    for (let cz = -64; cz < 64; cz += 32) {
      const geo = grassTuft(
        rng,
        ["gas", "valley", "coast", "river"].includes(world.type),
      );
      const mesh = new THREE.InstancedMesh(geo, mat, 340);
      mesh.name = "vegetation-grass";
      let count = 0;
      for (let attempt = 0; attempt < 1200 && count < 340; attempt++) {
        const x = cx + rng.range(0, 32),
          z = cz + rng.range(0, 32);
        const patch = noise(x * 0.065 + 40, z * 0.065 + 40);
        const roadside = world.roadDist(x, z) < 6.5;
        if (
          !clear(x, z) ||
          patch < (roadside ? -0.4 : -0.08) ||
          rng() > (roadside ? 0.9 : 0.65)
        )
          continue;
        const s = rng.range(0.6, 1.3);
        dummy.position.set(x, world.height(x, z) - 0.025, z);
        dummy.rotation.set(0, rng.range(0, 6.28), 0);
        dummy.scale.set(s, s * (roadside ? 1.15 : 0.75), s);
        dummy.updateMatrix();
        mesh.setMatrixAt(count, dummy.matrix);
        mesh.setColorAt(count++, color.setScalar(rng.range(0.78, 1.15)));
      }
      mesh.count = count;
      tufts += count;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      mesh.onBeforeRender = () => {
        clock.value = performance.now() * 0.001;
      };
      world.group.add(mesh);
      world._merged.push(geo);
    }
  const shrubGeo = new THREE.PlaneGeometry(1, 1, 1, 2);
  shrubGeo.translate(0, 0.5, 0);
  const shrubs = new THREE.InstancedMesh(shrubGeo, world._vegetationLeaf, 1600);
  shrubs.name = "vegetation-shrubs";
  let count = 0,
    clusters = 0;
  for (
    let i = 0;
    i < 500 && clusters < (world.type === "forest" ? 95 : 65);
    i++
  ) {
    const x = rng.range(-64, 64),
      z = rng.range(-64, 64);
    if (
      !clear(x, z, 0.6) ||
      Math.hypot(x, z) < 14 ||
      noise(x * 0.065 + 40, z * 0.065 + 40) < 0.02
    )
      continue;
    clusters++;
    registerUseSite(world,"forage",x,z);
    for (let j = 0; j < 18; j++) {
      const dx = x + rng.range(-0.65, 0.65),
        dz = z + rng.range(-0.65, 0.65);
      if (!clear(dx, dz)) continue;
      dummy.position.set(dx, world.height(dx, dz) - 0.02, dz);
      dummy.rotation.set(
        rng.range(-0.45, 0.45),
        rng.range(0, 6.28),
        rng.range(-0.3, 0.3),
      );
      dummy.scale.set(rng.range(0.7, 1.3), rng.range(0.6, 1.2), 1);
      dummy.updateMatrix();
      shrubs.setMatrixAt(count, dummy.matrix);
      shrubs.setColorAt(
        count++,
        color.setHSL(rng.range(0.15, 0.22), 0.18, rng.range(0.55, 0.8)),
      );
    }
  }
  shrubs.count = count;
  shrubs.receiveShadow = true;
  shrubs.computeBoundingSphere();
  shrubs.onBeforeRender = () => {
    clock.value = performance.now() * 0.001;
  };
  world.group.add(shrubs);
  world._merged.push(shrubGeo);
  Object.assign(world.vegetationStats, {
    grassTufts: tufts,
    shrubClusters: clusters,
  });
}
