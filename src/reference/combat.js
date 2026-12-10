import * as THREE from "three";
import {
  createWeapon,
  createFX,
  createMaterials,
  eventBus,
  seededRandom,
  quality,
} from "./combat-source.js";

// Adapt the supplied game's visual systems, keeping this game's ammunition,
// damage, phase and input as the sole authority.
export async function createReferenceCombat(app) {
  const { scene, camera, renderer, fx } = app;
  const flashes = [];
  const context = {
    params: { tex: 512, wet: 0.3 },
    quality: quality("medium"),
    renderer,
    scene,
    camera,
    viewCamera: camera,
    events: eventBus(),
    rng: seededRandom(4207),
    time: { t: 0, dt: 0 },
    input: {
      fire: false,
      ads: false,
      look: { dx: 0, dy: 0 },
      move: { x: 0, y: 0 },
      pressed: () => false,
    },
    player: {
      alive: true,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      eye: new THREE.Vector3(),
      speed: 0,
      onGround: true,
    },
    physics: {
      raycast(origin, dir, max) {
        const g = app.game();
        if (!g?.world) return null;
        for (let t = 0.08; t < max; t += 0.2) {
          const p = origin.clone().addScaledVector(dir, t);
          if (p.y <= g.world.height(p.x, p.z))
            return {
              point: p,
              normal: new THREE.Vector3(0, 1, 0),
              surface: "concrete",
              dist: t,
            };
        }
        return null;
      },
    },
    render: {
      renderer,
      scene,
      camera,
      lightPool: {
        flash(pos, color, intensity, distance, duration) {
          const light = fx.lights.acquire();
          if (!light) return;
          light.position.copy(pos);
          light.color.set(color);
          light.intensity = intensity;
          light.distance = distance;
          flashes.push({ light, left: duration });
        },
      },
    },
  };
  context.mats = await createMaterials(context);
  context.fx = await createFX(context);
  const weapon = await createWeapon(context);
  weapon.debug.noFire = true;
  const worldWeapon = new THREE.Group();
  weapon.root.children
    .slice(0, 8)
    .forEach((o) => worldWeapon.add(o.clone(true)));
  worldWeapon.traverse((o) => o.layers.set(0));
  weapon.root.traverse((o) => o.layers.set(0));
  if (!camera.parent) scene.add(camera);
  let visible = false;
  return {
    weapon,
    context,
    worldWeapon,
    update(dt, game) {
      context.time.t += dt;
      context.time.dt = dt;
      const p = game.player;
      visible = p.firstPerson && !p.dead && !game.driving;
      weapon.setVisible(visible);
      context.player.alive = !p.dead;
      context.player.pos.copy(p.pos);
      context.player.eye.copy(p.eye);
      context.player.vel.copy(p.vel);
      context.player.speed = p.speedNow;
      context.player.sprinting = game.key("ShiftLeft") && p.speedNow > 5;
      context.input.ads = p.aim;
      weapon.ammo = p.ammo;
      const duration = 1.5 * (1 - 0.12 * game.upg.reload);
      weapon.visualReload(p.reload > 0 ? 1 - p.reload / duration : null);
      weapon.update(dt);
      context.fx.update(dt);
      context.mats.update(dt);
      for (let i = flashes.length - 1; i >= 0; i--)
        if ((flashes[i].left -= dt) <= 0) {
          fx.lights.release(flashes[i].light);
          flashes.splice(i, 1);
        }
    },
    shot(from, to) {
      if (visible) weapon.visualShot();
      context.fx.tracer(from, to);
      context.fx.muzzleFlash(
        from,
        new THREE.Vector3().subVectors(to, from).normalize(),
      );
      const p = app.game().player;
      const eject = from
        .clone()
        .add(
          new THREE.Vector3(-0.2, 0.03, -0.35).applyAxisAngle(
            new THREE.Vector3(0, 1, 0),
            p.yaw,
          ),
        );
      const velocity = new THREE.Vector3(-2.5, 1.5, 0.2).applyAxisAngle(
        new THREE.Vector3(0, 1, 0),
        p.yaw,
      );
      context.fx.shell(eject, velocity);
    },
    impact(point, dir, surface) {
      context.fx.impact(point, dir.clone().negate(), surface, dir, null);
    },
    clear() {
      context.fx.clear();
      for (const f of flashes) fx.lights.release(f.light);
      flashes.length = 0;
      weapon.reset();
      weapon.debug.noFire = true;
    },
  };
}
