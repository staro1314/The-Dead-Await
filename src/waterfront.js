import { registerUseSite } from "./environment-use.js";
import * as THREE from "three";
import { createProps, createBackdrop } from "./reference/combat-source.js";
import { G, M, RNG, smooth } from "./util.js";
import { surface } from "./surface.js";

let reference;
export const WATERFRONT_TYPES = new Set(["harbor", "coast", "river"]);
export function setWaterfrontReference(context) {
  reference = context;
}

// Navigation and the rendered seabed share the same shoreline. River crossings
// override walking height only: the terrain beneath stays at the channel bed.
export function waterfrontTerrain(world, original) {
  if (!WATERFRONT_TYPES.has(world.type)) return;
  const { type, h0 } = world;
  world.seaY = h0 - 1.6;
  world.terrainHeight = (x, z) => {
    let flat = type === "harbor" ? h0 : original(x, z);
    if (type === "river")
      flat = THREE.MathUtils.lerp(
        flat,
        h0,
        1 - smooth(7, 11, Math.abs(z + 25)),
      );
    if (type === "river") {
      const channel = smooth(27, 30, x) * (1 - smooth(40, 43, x));
      return THREE.MathUtils.lerp(flat, h0 - 7, channel);
    }
    const shore = type === "coast" ? 32 + Math.sin(z * 0.065) * 2.3 : 31.5;
    return THREE.MathUtils.lerp(flat, h0 - 10, smooth(shore - 1, shore + 2, x));
  };
  const bridge = (x, z) =>
    type === "river" && Math.abs(z + 25) < 5.4 && x > 6 && x < 56;
  const bridgeHeight = (x) =>
    h0 + 6 * Math.min(smooth(6, 24, x), 1 - smooth(38, 56, x));
  world.isBridge = bridge;
  world.isDock = (x,z) => type==='river'
    ? x>=23.5&&x<=35.5&&Math.abs(z+17.4)<3.2
    : type==='harbor'
      ? (x>=28&&x<=32.4&&Math.abs(z-21)<2.1)||(x>=30&&x<=35.5&&Math.abs(z-21)<3.2)
      : (x>=27&&x<=32.4&&z>=11&&z<=26)||(x>=29&&x<=35.5&&Math.abs(z-20)<3.2);
  world.roadClearance = (x, z) =>
    type === "river" && Math.abs(z + 25) < 7 && x > -20 && x < 62;
  world.height = (x, z) =>
    bridge(x, z) ? bridgeHeight(x) : world.isDock(x,z) ? h0 : world.terrainHeight(x, z);
  world.isWater = (x, z) =>
    !bridge(x, z) && !world.isDock(x,z) && world.terrainHeight(x, z) < world.seaY + 0.3;
}

export function buildWaterfront(world) {
  if (!WATERFRONT_TYPES.has(world.type)) return;
  if (!reference) throw Error("Waterfront reference materials are not ready");
  const rng = RNG(world.seed ^ 0x7316),
    h = world.h0;
  const root = new THREE.Group();
  root.name = "waterfront";
  world.group.add(root);
  const context = { ...reference, scene: root, physics: {} },
    props = createProps(context);
  const geometrySet = new Set();
  // Reference prop templates share cached geometry. Clones are region-owned;
  // material factories retain their shared GPU textures across region changes.
  function own(object, cached = false) {
    object.traverse((o) => {
      if (!o.isMesh) return;
      if (cached) o.geometry = o.geometry.clone();
      if (!geometrySet.has(o.geometry)) {
        geometrySet.add(o.geometry);
        world._merged.push(o.geometry);
      }
    });
    root.add(object);
    return object;
  }
  const parts = new Map();
  const steel = surface("steel"),
    concrete = M(0x777569, { rough: 0.95 }),
    yellow = M(0x9c843b, { rough: 0.85 });
  function box(material, width, height, depth, x, y, z, ry = 0) {
    if (!parts.has(material)) parts.set(material, []);
    parts
      .get(material)
      .push({ geo: G("box", width, height, depth), x, y, z, ry });
  }
  function solidRect(x, z, width, depth, navigation = true) {
    const nx = Math.max(1, Math.ceil(width / 0.65)),
      nz = Math.max(1, Math.ceil(depth / 0.65));
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        world.colliders.push({
          x: x - width / 2 + ((i + 0.5) * width) / nx,
          z: z - depth / 2 + ((j + 0.5) * depth) / nz,
          r: Math.min(0.39, Math.max(0.12, Math.min(width, depth) / 2)),
        });
      }
    if (!navigation) return;
    for (let dz = -depth / 2 + 0.5; dz < depth / 2; dz += 0.9)
      for (let dx = -width / 2 + 0.5; dx < width / 2; dx += 0.9)
        world.blockCircle(x + dx, z + dz, -0.2);
  }
  function prop(name, x, z, options = {}, elevation = 0) {
    const p = props.build(name, { seed: options.seed ?? 3, ...options });
    p.position.set(x, world.height(x, z) + elevation, z);
    own(p, true);
    const site=registerUseSite(world, /^container/.test(name) ? "cargo" : "machine",x,z,null,String(elevation));
    p.userData.useId=site.id;
    return p;
  }
  function container(x, z, levels, color, length = 20, open = false) {
    for (let level = 0; level < levels; level++)
      prop(
        length === 40 ? "container40" : "container20",
        x,
        z,
        {
          color,
          doors: open && level === 0 ? 0.85 : 0,
          seed: (x + z + level * 7) | 0,
        },
        level * 2.59,
      );
    const width = length === 40 ? 12.19 : 6.06;
    if (open) {
      // Open containers are traversable from the door end, with solid walls.
      solidRect(x, z - 1.17, width, 0.18, false);
      solidRect(x, z + 1.17, width, 0.18, false);
      solidRect(x - width / 2 + 0.1, z, 0.2, 2.44, false);
      world.lootSpots.push({ x: x + width * 0.25, z, kind: "container" });
    } else solidRect(x, z, width, 2.44);
    world.lootSpots.push({ x: x + width / 2 + 1.8, z, kind: "cargo" });
  }

  // Sea extends past the terrain edge; the river occupies its bounded channel.
  const waterGeo = new THREE.PlaneGeometry(
    world.type === "river" ? 14 : 1800,
    2200,
    1,
    1,
  );
  waterGeo.rotateX(-Math.PI / 2);
  const water = new THREE.MeshStandardMaterial({
    color: world.type === "river" ? 0x344b44 : 0x274c58,
    metalness: 0.38,
    roughness: 0.24,
    transparent: false,
  });
  const time = { value: 0 };
  water.onBeforeCompile = (shader) => {
    shader.uniforms.coastalTime = time;
    shader.vertexShader = "varying vec3 waterWorld;\n" + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <worldpos_vertex>",
      "#include <worldpos_vertex>\nwaterWorld = (modelMatrix * vec4(transformed,1.0)).xyz;",
    );
    shader.fragmentShader =
      "varying vec3 waterWorld;\nuniform float coastalTime;\n" +
      shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <normal_fragment_maps>",
      `
      #include <normal_fragment_maps>
      vec2 p = waterWorld.xz;
      float wave = cos(p.x*.75+p.y*1.25+coastalTime*1.2) + .3*cos(p.x*1.6+p.y*2.2-coastalTime*.7);
      vec3 ripple = normalize(vec3(.035*wave,1.,.075*wave));
      normal = normalize(normal + mat3(viewMatrix) * (ripple-vec3(0.,1.,0.)));
    `,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <color_fragment>",
      `
      #include <color_fragment>
      float streak = sin(waterWorld.x*.8+waterWorld.z*1.3+coastalTime*.6);
      diffuseColor.rgb *= .97 + .025*streak;
    `,
    );
  };
  const sea = new THREE.Mesh(waterGeo, water);
  sea.name = "navigational-water";
  sea.position.set(world.type === "river" ? 35 : 932, world.seaY, 0);
  sea.onBeforeRender = () => {
    time.value = performance.now() * 0.001;
  };
  own(sea);
  world._materials.push(water);

  const updates = [];
  function referenceBackdrop(only, dx = 0, dz = 0) {
    const set = createBackdrop(context, { only });
    set.root.position.set(dx, h, dz);
    own(set.root);
    if(only==='boat') {
      const x=world.type==='river'?37:world.type==='harbor'?36.5:36;
      const z=world.type==='river'?-17.4:world.type==='harbor'?21:20;
      set.root.updateMatrixWorld(true);
      set.boat.position.set(x-dx,world.seaY-h,z-dz);
      set.boat.rotation.y=-Math.PI/2;
      world.watercraft={root:set.boat,parent:set.root,x,z,y:world.seaY,yaw:-Math.PI/2};
    }
    updates.push(set.update);
    return set;
  }
  if (world.type === "harbor") {
    // Container rows preserve a 12m central trucking lane and 7m cross aisles.
    for (const z of [-29, -38, 29, 38]) {
      container(
        -24,
        z,
        z < 0 ? 3 : 2,
        rng.pick(["red", "blue", "green", "teal"]),
        40,
      );
      container(-9, z, 2, rng.pick(["grey", "orange", "blue"]));
      container(
        16,
        z,
        z === 29 ? 1 : 2,
        rng.pick(["red", "yellow", "white"]),
        20,
        z === 29,
      );
    }
    referenceBackdrop("ship");
    referenceBackdrop("crane", 0, -8);
    referenceBackdrop("boat", 2, 0);
    // Vertical quay face, tyre fenders and mooring bollards meet the waterline.
    box(concrete, 1.3, 9, 145, 31, h - 4.5, 0);
    for (let z = -60; z <= 60; z += 10) {
      prop("bollard_mooring", 29.7, z);
      box(yellow, 0.5, 0.12, 7.5, 30, h + 0.06, z);
      for (let dz = -2; dz <= 2; dz += 2) {
        const tyre = new THREE.Mesh(
          new THREE.TorusGeometry(0.46, 0.14, 6, 14),
          surface("rubber"),
        );
        tyre.position.set(31.8, h - 1.05, z + dz);
        tyre.rotation.y = Math.PI / 2;
        own(tyre);
      }
    }
    for (const [name, x, z] of [
      ["forklift", 20, 18],
      ["generator", -19, 19],
      ["pallet_stack", 23, -22],
      ["crate_stack", 20, -19],
      ["cable_reel", -15, 21],
    ]) {
      prop(name, x, z);
      solidRect(x, z, 1.5, 1.8);
      world.lootSpots.push({ x: x + 2.5, z, kind: "dock" });
    }
    // Crane legs participate in ground navigation, the boom stays overhead.
    for (const x of [18.5, 28.5])
      for (const z of [-13.4, -2.6]) solidRect(x, z, 1.4, 1.4);
  } else {
    referenceBackdrop("boat", world.type === "river" ? 4 : 8, -2);
    // Low shore landing: its walkway uses the terrain sampler, not a floating
    // platform actors could fall through; the skiff moors just beyond its end.
    const landingX = world.type === "river" ? 26 : 29;
    for (let z = 12; z <= 25; z += 2) {
      box(
        surface("wood"),
        2.5,
        0.18,
        2.05,
        landingX,
        world.height(landingX, z) + 0.07,
        z,
      );
      box(
        steel,
        0.13,
        3.2,
        0.13,
        landingX + 1.1,
        world.height(landingX, z) - 1.5,
        z,
      );
    }
    if(world.type==='river')for(let x=24;x<=35;x+=1) {
      box(surface("wood"),.98,.16,6.2,x,world.h0+.08,-17.4);
    }
    if(world.type==='harbor'||world.type==='coast')for(let x=31;x<=35;x+=1.3) {
      box(surface("wood"),1.6,.18,6.2,x,world.h0+.08,21);
    }
    for (const [x, z] of [
      [24, 14],
      [25, 24],
      [21, 20],
    ]) {
      prop("crate_wood", x, z);
      solidRect(x, z, 1.1, 0.9);
      world.lootSpots.push({ x: x - 1.8, z, kind: "landing" });
    }
  }

  if (world.type === "river") {
    // Six metre deck above land / 7.6m above water, with ramps on both banks.
    // Only small river craft use this channel; no ocean cargo ship is placed.
    function band(z0, z1, bottom, top, material) {
      const positions = [],
        uv = [],
        indices = [];
      for (let i = 0; i <= 100; i++) {
        const x = 6 + i * 0.5,
          y = world.height(x, -25);
        for (const [dy, z] of [
          [top, z0],
          [top, z1],
          [bottom, z1],
          [bottom, z0],
        ]) {
          positions.push(x, y + dy, z);
          uv.push(x * 0.15, (z + 25) * 0.15 + dy);
        }
        if (i < 100)
          for (let face = 0; face < 4; face++) {
            const a = i * 4 + face,
              b = i * 4 + ((face + 1) % 4);
            indices.push(a, b, a + 4, b, b + 4, a + 4);
          }
      }
      indices.push(0, 3, 2, 0, 2, 1, 400, 401, 402, 400, 402, 403);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(positions, 3),
      );
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, material);
      mesh.castShadow = mesh.receiveShadow = true;
      own(mesh);
    }
    band(-30.25, -19.75, -0.7, -0.06, concrete);
    band(-30, -20, -0.065, 0, surface("road"));
    band(-30.25, -29.95, -0.06, 0.8, concrete);
    band(-20.05, -19.75, -0.06, 0.8, concrete);
    band(-25.06, -24.94, 0.003, 0.012, yellow);
    for (let x = 6; x < 56; x += 1) {
      const y = world.height(x + 0.5, -25);
      for (const side of [-1, 1]) {
        const z = -25 + side * 5.1;
        if (x < 58) world.colliders.push({ x: x + 0.5, z, r: 0.2 });
      }
    }
    for (const x of [25, 44])
      for (const z of [-28, -22]) {
        const top = world.height(x, -25) - 0.7,
          bottom = h - 7;
        box(concrete, 1.5, top - bottom, 1.5, x, (top + bottom) / 2, z);
      }
  } else if (world.type === "harbor") {
    // Landward freight viaduct follows the shore, clear of the shipping berth.
    for (let z = -180; z < 200; z += 20) {
      box(concrete, 11, 1.15, 20.05, -47, h + 10, z);
      for (const side of [-1, 1])
        box(concrete, 0.3, 1.1, 20.05, -47 + side * 5.2, h + 11, z);
      box(concrete, 2, 12, 2, -47, h + 4, z);
      if (Math.abs(z) < 62) solidRect(-47, z, 2, 2);
      box(concrete, 9, 1, 1.5, -47, h + 8.8, z);
    }
  }
  for (const [material, items] of parts) world.addMerged(items, material);
  world.waterfrontStats = {
    type: world.type,
    containers: root.children.filter((p) =>
      p.userData.prop?.startsWith("container"),
    ).length,
    referenceVessels: world.type === "harbor" ? 2 : 1,
  };
  let last = performance.now();
  // Attach the region update to the water mesh, which is drawn every visible frame.
  sea.onBeforeRender = () => {
    const now = performance.now();
    time.value = now * 0.001;
    const dt = Math.min(0.05, (now - last) * 0.001);
    last = now;
    updates.forEach((fn) => fn(dt));
  };
}
