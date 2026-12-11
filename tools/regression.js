import { MONSTER_FORMS, habitatWeight } from "/src/monster-profiles.js";
import { planVehicleRoute, advanceVehicleRoute } from "/src/vehicle-navigation.js";
import { USE_RULES } from "/src/environment-use.js";
// One suite is shared by the visible in-app-browser runner and CLI adapters.
export async function runRegression(app, onCheck = () => {}) {
  const g = app.game,
    checks = [];
  const originalSave = localStorage.getItem("long-night-caravan-expedition-v1");
  const check = (name, ok) => {
    checks.push({ name, ok });
    onCheck({ name, ok });
    if (!ok) throw Error(name);
  };
  try {
    g.startRun("lis");
    check(
      "continuous skinned human",
      g.player.model.getObjectsByProperty("isSkinnedMesh", true).length === 1,
    );
    check(
      "reference rifle loaded",
      app.combat.weapon.info.tris > 40000 &&
        app.combat.weapon.info.meshes === 13,
    );
    check(
      "visual weapon cannot apply duplicate damage",
      app.combat.weapon.debug.noFire === true,
    );
    const p = g.player;
    p.ammo = 5;
    p.reserve = 45;
    g.reload();
    for (let i = 0; i < 100; i++) p.update(0.02);
    check("reload transfers finite reserve", p.ammo === 30 && p.reserve === 20);
    p.ammo = 0;
    p.reserve = 0;
    g.reload();
    check("cannot create ammunition", p.reload <= 0 && p.ammo === 0);
    g.res.scrap = 200;
    g.res.gas = 30;
    let slot;
    for (let j = 5; j < 55 && !slot; j++)
      for (let i = 5; i < 55; i++) {
        p.teleport(-60 + (i + 0.5) * 2, -60 + (j + 0.5) * 2);
        if (!g.canBuild(i, j)) {
          slot = [i, j];
          break;
        }
      }
    check("free placement available", !!slot);
    g.selectBuild("stock");
    g.ghostCell = slot;
    const scrap = g.res.scrap;
    g.tryPlace();
    const box = g.buildings.find((b) => b.type === "stock");
    check(
      "construction charges real resources",
      !!box && g.res.scrap === scrap - g.cost("stock"),
    );
    box.stock = { scrap: 23, gas: 4, parts: 2, ammo: 17 };
    box.hp = 101;
    const seed = g.world.seed,
      oldVehicle = g.caravan;
    const owned = new Set(
        oldVehicle.getObjectsByProperty("isMesh", true).map((m) => m.geometry),
      ),
      disposed = new Set();
    owned.forEach((geo) =>
      geo.addEventListener("dispose", () => disposed.add(geo)),
    );
    g.loadStage("gas");
    g.loadStage("outskirts");
    const stored = g.buildings.find((b) => b.type === "stock");
    check(
      "base and remaining durability persist",
      stored?.hp === 101 && stored.stock.ammo === 17 && g.world.seed === seed,
    );
    check(
      "old vehicle geometry released",
      disposed.size === owned.size && !oldVehicle.parent,
    );
    const cab = g.vehicle.cab();
    g.player.teleport(cab.x + 2, cab.z);
    check("boarding", g.vehicle.board() && g.driving);
    const start = { ...g.vehicle.bodies[0] },
      tank = g.vehicle.tank;
    g.setKey("KeyW", true);
    for (let i = 0; i < 90; i++) g.vehicle.update(0.016);
    g.setKey("KeyW", false);
    check(
      "actual driving consumes fuel",
      Math.hypot(
        g.vehicle.bodies[0].x - start.x,
        g.vehicle.bodies[0].z - start.z,
      ) > 1 && g.vehicle.tank < tank,
    );
    check(
      "independent trailer hulls",
      g.world.vehicleBodies.length === 5 &&
        g.caravan.userData.vehicles.length === 3,
    );
    g.setKey("Space", true);
    for (let i = 0; i < 90; i++) g.vehicle.update(0.016);
    g.setKey("Space", false);
    check("braking and disembark", g.vehicle.exit() && !g.driving);
    const cab2 = g.vehicle.cab();
    g.player.teleport(cab2.x + 2, cab2.z);
    g.vehicle.board();
    g.phase = "night";
    g.timeLeft = 64;
    const gas = g.res.gas;
    check(
      "night escape",
      g.travel("gas", true) &&
        g.driving &&
        g.phase === "night" &&
        g.timeLeft === 64 &&
        g.res.gas === gas - 2,
    );
    check(
      "return to permanent base",
      g.travel("outskirts", true) &&
        g.buildings.some((b) => b.stock?.scrap === 23),
    );
    g.player.reserve = 41;
    g.player.hp = 73;
    const didSave=g.saveRun(),savedState=JSON.parse(localStorage.getItem("long-night-caravan-expedition-v1")||"null"),didResume=didSave&&g.resumeRun();
    check(didResume&&g.driving&&g.player.reserve===41&&g.player.hp===73&&g.stageType==="outskirts"
      ? "save and resume"
      : `save and resume (save=${didSave},resume=${didResume},savedDriving=${savedState?.driving},active=${savedState?.activeVehicleId},stage=${g.stageType},driving=${g.driving},ammo=${g.player.reserve},hp=${g.player.hp})`,
      didResume&&g.driving&&g.player.reserve===41&&g.player.hp===73&&g.stageType==="outskirts");
    for (const type of [
      "valley",
      "hospital",
      "forest",
      "harbor",
      "coast",
      "river",
      "gas",
      "outskirts",
    ]) {
      g.loadStage(type);
      check(
        "region vegetation " + type,
        g.world.vegetationStats.trees > 0 &&
          g.world.vegetationStats.grassTufts > 0,
      );
      check(
        "finite region geometry " + type,
        g.world.group
          .getObjectsByProperty("isMesh", true)
          .every((m) =>
            m.geometry.attributes.position.array.every(Number.isFinite),
          ),
      );
      if (["harbor", "coast", "river"].includes(type)) {
        const W = g.world;
        check(
          "water excludes navigation " + type,
          W.isWater(36, 0) && !W.isClear(36, 0) && g.vehicle.blocked(36, 0, 0),
        );
        check(
          "land pickups " + type,
          g.pickups.every((p) => !W.isWater(p.x, p.z)),
        );
        check(
          "reference vessel " + type,
          !!W.group.getObjectByName("boat") ||
            W.waterfrontStats.referenceVessels > 0,
        );
        if (type === "harbor")
          check(
            "actual reference containers",
            W.waterfrontStats.containers === 25 &&
              !!W.group.getObjectByName("ship"),
          );
        if (type === "river") {
          const v = g.vehicle;
          v.bodies.forEach((b, i) =>
            Object.assign(b, {
              x: 9 - i * 6.3,
              z: -25,
              y: W.height(9 - i * 6.3, -25),
              yaw: -Math.PI / 2,
            }),
          );
          v.applyTransforms();
          g.driving = true;
          v.tank = 60;
          g.setKey("KeyW", true);
          for (let frame = 0; frame < 600 && v.bodies[0].x < 52; frame++)
            v.update(0.016);
          g.setKey("KeyW", false);
          check(
            "convoy crosses river bridge",
            v.bodies[0].x > 51 && v.bodies[2].x > 36,
          );
          g.driving = false;
        }
      }
      check(
        "actor registry " + type,
        app.rigCount() ===
          1 +
            g.survivors.list.length +
            g.rescues.length +
            g.enemies.list.length,
      );
      check(
        "no invalid vehicle vertices " + type,
        g.caravan
          .getObjectsByProperty("isMesh", true)
          .every((m) =>
            m.geometry.attributes.position.array.every(Number.isFinite),
          ),
      );
    }
    g.loadStage("outskirts");
    const trader = g.enemies.list.find((e) => e.factionId && e.neutral),
      party = g.factions.state[trader.factionId];
    const ammoTotal = g.player.reserve + party.stock.ammo,
      scrapTotal = g.res.scrap + party.stock.scrap;
    g.factions.act(trader, "trade");
    check(
      "trade conserves ammunition and scrap",
      g.player.reserve + party.stock.ammo === ammoTotal &&
        g.res.scrap + party.stock.scrap === scrapTotal,
    );
    const stockBefore = party.stock.ammo;
    g.factions.act(trader, "gift");
    const afterGift = party.stock.ammo;
    g.factions.act(trader, "gift");
    check(
      "gift is finite and cannot repeat",
      afterGift === stockBefore - 12 && party.stock.ammo === afterGift,
    );
    const foodTotal = g.res.food + party.stock.food;
    g.factions.act(trader, "food");
    check(
      "provision trade conserves food",
      g.res.food + party.stock.food === foodTotal,
    );
    g.damageEnemy(trader, 1, "hit");
    check(
      "attacking a neutral group provokes it",
      !trader.neutral && party.rep === -50,
    );
    g.loadStage("harbor");
    const raider = g.enemies.list.find((e) => e.type === "raider"),
      raidStock = g.factions.state[raider.factionId].stock;
    g.factions.provoke(raider.factionId);
    raider.mesh.position.set(
      g.vehicle.bodies[0].x + 2.1,
      g.vehicle.bodies[0].y,
      g.vehicle.bodies[0].z,
    );
    raider.atkT = 0;
    const raidTotal = g.res.scrap + raidStock.scrap;
    g.factions.updateActor(raider, 0.1);
    check(
      "raiders physically steal finite resources and flee",
      raider.stolen === 6 &&
        !!raider.flee &&
        g.res.scrap + raidStock.scrap === raidTotal,
    );
    const dropCount = g.pickups.length;
    g.damageEnemy(raider, 100000, "hit");
    check(
      "stolen cargo can be recovered after killing raider",
      g.pickups
        .slice(dropCount)
        .some((p) => p.type === "scrap" && p.amount === 6),
    );
    g.loadStage("forest");
    g.phase = "day";
    g.enemies.clear();
    g.player.teleport(0, 0);
    const creature = g.enemies.spawn("skitter", 20, 0, true),
      initialHP = creature.maxHp;
    for (let n = 0; n < 2; n++) {
      const corpse = g.enemies.spawn("walker", 20.2, 0);
      g.enemies.kill(corpse, true);
      g.ecology.update(creature, 1.7);
    }
    check(
      "corpse feeding causes actual evolution",
      creature.tier === 1 &&
        creature.maxHp > initialHP &&
        creature.mesh.getObjectsByProperty("isSkinnedMesh", true).length > 0 &&
        creature.rig.motionNames.includes("Run"),
    );
    g.ecology.evolve(creature);
    g.time += 1.3;
    check(
      "mature host changes skeleton anatomy and attacks",
      creature.rig.assetName === "werewolf" &&
        creature.rig.motionNames.includes("Attack") &&
        creature.hitBox[2] > 2,
    );
    g.phase = "night";
    g.ecology.noise(23, 0, 30);
    g.ecology.update(creature, 0.01);
    check(
      "mutants investigate gun or engine noise",
      creature.mode === "hunt" && !creature.roam,
    );
    const colony = g.enemies.spawn("bloom", 23, 0);
    creature.hp = creature.maxHp - 10;
    const injured = creature.hp;
    g.ecology.update(colony, 2);
    g.time += 0.9;
    g.ecology.update(colony, 0.01);
    check("spore colony heals nearby mutants", creature.hp > injured);
    const colonyHP = colony.hp;
    g.damageEnemy(colony, 10, "fire");
    check("spore colony is vulnerable to fire", colonyHP - colony.hp === 25);
    check(
      "ecology and diplomacy save",
      g.saveRun() &&
        g.resumeRun() &&
        g.enemies.list.some(
          (e) =>
            e.type === "skitter" &&
            e.tier === 2 &&
            e.rig.assetName === "werewolf",
        ) &&
        g.factions.state[trader.factionId].rep === -50 &&
        g.chronicle.entries.some((e) => e.id === "observed-evolution"),
    );
    g.enemies.clear();
    g.driving = false;
    g.player.dead = false;
    g.player.hp = 100;
    const huntSpot = g.world.findSpot(20, 30, 5),
      hunter = g.enemies.spawn("runner", huntSpot.x, huntSpot.z, true);
    hunter.atkT = 0;
    g.player.teleport(huntSpot.x + 1.35, huntSpot.z);
    g.enemies.update(0.01);
    check(
      "long limb attack has a real windup",
      !!hunter.pendingStrike && g.player.hp === 100,
    );
    g.player.teleport(huntSpot.x + 10, huntSpot.z);
    g.time += 0.4;
    g.enemies.update(0.01);
    check(
      "dodging leaves the strike outside its hit range",
      g.player.hp === 100 && !hunter.pendingStrike,
    );
    g.player.teleport(hunter.mesh.position.x + 1.35, hunter.mesh.position.z);
    hunter.atkT = 0;
    hunter.rig.until = 0;
    g.enemies.update(0.01);
    g.time += 0.4;
    g.enemies.update(0.01);
    check(
      "strike damages only during its committed hit window",
      g.player.hp < 100,
    );
    g.enemies.clear();
    g.player.hp = 100;
    const beast = g.enemies.spawn("skitter", huntSpot.x, huntSpot.z, true);
    beast.atkT = 0;
    beast.rig.until = 0;
    g.player.teleport(huntSpot.x + 1.2, huntSpot.z);
    g.enemies.update(0.01);
    check(
      "quadruped bite uses its own clip and windup",
      beast.rig.current === "Bite" &&
        !!beast.pendingStrike &&
        g.player.hp === 100,
    );
    g.player.teleport(huntSpot.x + 10, huntSpot.z);
    g.time += 0.3;
    g.enemies.update(0.01);
    check(
      "quadruped bite can be dodged",
      g.player.hp === 100 && !beast.pendingStrike,
    );
    beast.atkT = 0;
    beast.rig.until = 0;
    g.player.teleport(beast.mesh.position.x + 1.2, beast.mesh.position.z);
    g.enemies.update(0.01);
    g.time += 0.3;
    g.enemies.update(0.01);
    check(
      "quadruped bite applies a single delayed hit",
      g.player.hp < 100 && g.player.hp > 80 && !beast.pendingStrike,
    );
    beast.rig.death();
    for (let n = 0; n < 22; n++) beast.rig.update(0.05);
    const settled = beast.rig.model.position.y;
    beast.rig.update(0.2);
    check(
      "quadruped death settles and caches its support",
      beast.rig.current === "Death" &&
        Number.isFinite(settled) &&
        beast.rig.deathSupport === settled &&
        beast.rig.model.position.y === settled,
    );
    // End-to-end monster checks exercise the live game objects, not duplicates.
    const step = (seconds) => {
      for (let t = 0; t < seconds; t += 0.02) {
        g.time += 0.02;
        g.enemies.update(0.02);
        for (const enemy of g.enemies.list) enemy.rig.update(0.02);
      }
    };
    for (const form of MONSTER_FORMS) {
      await new Promise(requestAnimationFrame);
      g.enemies.clear();
      g.player.hp = 100;
      g.player.dead = false;
      g.phase = "night";
      const spot = g.world.findSpot(24, 35, 5),
        e = g.enemies.spawn(form.type, spot.x, spot.z, true, form.tier || 0);
      e.moltingUntil = 0;
      check(
        form.id + " complete action vocabulary",
        e.rig.motionNames.includes("Hit") &&
          ["Roar", "Scream", "Bark"].some((n) =>
            e.rig.motionNames.includes(n),
          ) &&
          ["Death", "Die"].some((n) => e.rig.motionNames.includes(n)),
      );
      g.player.teleport(spot.x + 1.3, spot.z);
      check(
        form.id + " collider follows current anatomy",
        Math.abs(
          e.rig.bodyRadius - form.radius * (1 + (form.tier || 0) * 0.065),
        ) < 0.001,
      );
      if (form.type === "skitter")
        check(
          form.id + " authored leap available",
          e.rig.motionNames.includes("Leap"),
        );
      if (form.type === "snatcher")
        check(
          "crawler authored grab available",
          e.rig.motionNames.includes("Grab"),
        );
      const h = e.mesh.position.y;
      e.rig.setEvolution(form.tier || 0);
      e.rig.update(0.01);
      check(
        form.id + " remount retains elevation",
        Math.abs(e.mesh.position.y - h) < 0.001 &&
          Number.isFinite(e.rig.model.position.y),
      );
      if (!["bomber", "bloom"].includes(form.id)) {
        e.atkT = 0;
        e.rig.until = 0;
        e.mesh.rotation.y = Math.PI / 2;
        g.enemies.commitStrike(e, "player", g.player, 10);
        const hp = g.player.hp;
        g.enemies.resolveStrike({ ...e, pendingStrike: null });
        check(
          form.id + " attack starts without instant damage",
          g.player.hp === hp && !!e.pendingStrike,
        );
        g.player.teleport(spot.x + 8, spot.z);
        step(form.hitAt + 0.05);
        check(
          form.id + " attack can be dodged",
          g.player.hp === hp && !e.pendingStrike,
        );
        g.player.teleport(e.mesh.position.x + 1.3, e.mesh.position.z);
        e.mesh.rotation.y = Math.PI / 2;
        e.rig.until = 0;
        e.atkT = 10;
        g.enemies.commitStrike(e, "player", g.player, 10);
        step(form.hitAt + 0.05);
        check(
          form.id + " committed attack damages once",
          g.player.hp === hp - 10,
        );
        const after = g.player.hp;
        step(0.12);
        check(form.id + " no duplicate strike", g.player.hp === after);
        e.rig.until = 0;
        g.enemies.commitStrike(e, "player", g.player, 10);
        e.rig.once("z_hit");
        step(form.hitAt + 0.05);
        check(
          form.id + " hit reaction cancels pending strike",
          g.player.hp === after,
        );
      }
      if (form.id === "bomber") {
        const hp = g.player.hp;
        g.enemies.armBurst(e);
        check(
          "bomber visible charge precedes explosion",
          g.player.hp === hp && !e.dead && e.burstAt > g.time,
        );
        g.player.teleport(spot.x + 10, spot.z);
        step(0.9);
        check(
          "bomber explosion is delayed and escapable",
          e.dead && g.player.hp === hp,
        );
      }
      if (form.id === "bloom") {
        e.pulse = 0;
        e.sporeAt = null;
        const hp = g.player.hp;
        g.ecology.update(e, 0.01);
        check(
          "host spore emission has windup",
          e.sporeAt > g.time && g.player.hp === hp,
        );
        g.player.teleport(spot.x + 10, spot.z);
        g.time += 0.85;
        g.ecology.update(e, 0.01);
        check(
          "host spore pulse is escapable",
          g.player.hp === hp && e.sporeAt == null,
        );
      }
      g.player.teleport(0, 0);
      e.hp = e.maxHp;
      e.hpT = 0;
      e.moltingUntil = 0;
      const restingPhase =
        form.activity === "night"
          ? "day"
          : form.activity === "day"
            ? "night"
            : "day";
      g.phase = restingPhase;
      g.ecology.noises = [];
      g.ecology.update(e, 0.01);
      if (["night", "day"].includes(form.activity))
        check(form.id + " inactive phase rests", e.resting === true);
      check(
        form.id + " habitat has documented distribution",
        Object.keys(form.habitat).length > 0,
      );
    }
    const person = g.survivors.list.find((s) => s.state !== "lost");
    if (person) {
      person.rig.pose("drag");
      person.rig.update(0.05);
      check(
        "dragged survivor uses grounded prone pose",
        person.rig.avatar.rotation.x === 1.45,
      );
      g.survivors.drop(person, g.player.pos);
      check(
        "released survivor returns upright",
        person.rig.avatar.rotation.x === 0 && !person.rig.poseName,
      );
    }
    g.phase = "night";
    g.enemies.clear();
    g.player.teleport(0, 0);
    const crowdSpot = g.world.findSpot(25, 35, 6),
      large = g.enemies.spawn("brute", crowdSpot.x, crowdSpot.z),
      small = g.enemies.spawn("walker", crowdSpot.x, crowdSpot.z);
    g.enemies.moveBody(large, 0, 0);
    check(
      "coincident monsters separate by body width",
      large.mesh.position.distanceTo(small.mesh.position) >=
        large.rig.bodyRadius + small.rig.bodyRadius - 0.01,
    );
    const collider = { x: crowdSpot.x, z: crowdSpot.z, r: 1 };
    g.world.colliders.push(collider);
    large.mesh.position.set(
      crowdSpot.x - 3,
      g.world.height(crowdSpot.x - 3, crowdSpot.z),
      crowdSpot.z,
    );
    g.enemies.kill(small, true);
    let safe = true;
    for (let i = 0; i < 50; i++) {
      g.enemies.moveBody(large, 0.12, 0);
      safe &&=
        Math.hypot(
          large.mesh.position.x - collider.x,
          large.mesh.position.z - collider.z,
        ) >=
        collider.r + large.rig.bodyRadius - 0.01;
    }
    check("fast body stays outside obstacle on every substep", safe);
    g.world.colliders.pop();
    g.enemies.clear();
    const cameraSpot = g.world.findSpot(22, 35, 5);
    g.player.teleport(cameraSpot.x, cameraSpot.z);
    g.player.yaw = 0;
    g.player.pitch = 0;
    g.player.setView(false);
    const occluder = g.enemies.spawn("brute", cameraSpot.x, cameraSpot.z - 1.5);
    check(
      "camera detects dynamic monster body",
      g.cameraBlocked(
        occluder.mesh.position.clone().add({ x: 0, y: 1.2, z: 0 }),
      ),
    );
    g.player.snapCamera();
    check(
      "camera sweep stops before back-attacking monster",
      g.camera.position.z > occluder.mesh.position.z,
    );

    const previousStage = g.stageType;
    for (const region of [
      "forest",
      "river",
      "hospital",
      "harbor",
      "valley",
      "gas",
      "coast",
      "outskirts",
    ]) {
      g.stageType = region;
      let valid = true;
      for (let n = 0; n < 30; n++)
        valid &&=
          habitatWeight(g.ecology.pickResident("day"), region, "day") > 0;
      check("daytime species belong to habitat " + region, valid);
    }
    g.stageType = previousStage;
    g.loadStage("outskirts");
    let alive = g.enemies.list.find((e) => !e.dead && e.factionId);
    const farm = g.place("farm", 24, 30),
      collector = g.place("collector", 25, 30);
    g.produceBaseSupplies();
    check(
      "fixed bases can grow food with real water consumption",
      farm.stock.food === 3 && collector.stock.water === 3,
    );
    g.player.teleport(farm.x, farm.z);
    g.interactCd = 0;
    const harvestFood = g.res.food;
    g.interact();
    check(
      "harvest transfers rather than duplicates provisions",
      g.res.food === harvestFood + 3 && farm.stock.food === 0,
    );
    const preSaveWater = collector.stock.water;
    check(
      "production inventories persist",
      g.saveRun() &&
        g.resumeRun() &&
        g.buildings.find((b) => b.type === "collector").stock.water ===
          preSaveWater,
    );
    alive = g.enemies.list.find((e) => !e.dead && e.factionId);
    const foodAfterHarvest = g.res.food;
    const free = g.fx.lights.free.length,
      mesh = g.caravan.clone();
    g.scene.add(mesh);
    g.flares.push({ mesh, light: g.fx.lights.acquire() });
    g.fires.push({ light: g.fx.lights.acquire() });
    g.onDawn();
    check("dawn preserves other living survivor groups", !alive.dead);
    check("crew actually consumes provisions", g.res.food < foodAfterHarvest);
    check(
      "dawn releases ground effects without forcing a menu",
      !mesh.parent && g.fx.lights.free.length === free && g.phase === "day",
    );
    for (let day = 1; day <= 5; day++) {
      g.day = day;
      g.startNight();
      // Compress only this disposable rollover fixture, not production clocks.
      g.phaseDur = g.timeLeft = 30;
      for (let i = 0; i < 2400 && g.phase === "night"; i++) {
        g.caravanHp = g.caravanMax;
        g.player.hp = g.player.maxHp;
        g.update(0.05);
        if (i % 600 === 0) await new Promise(requestAnimationFrame);
      }
      check(
        "free daily rollover " + day,
        g.phase === "day" && g.day === day + 1,
      );
    }
    g.paused = true;
    return {
      checks,
      rigs: app.rigCount(),
      triangles: app.combat.weapon.info.tris,
    };
  } finally {
    if (originalSave == null)
      localStorage.removeItem("long-night-caravan-expedition-v1");
    else localStorage.setItem("long-night-caravan-expedition-v1", originalSave);
  }
}


// Advanced expedition checks run in the same visible browser as the game.
export async function runExpeditionRegression(app,onCheck=()=>{}) {
  const g=app.game,checks=[],saveKey="long-night-caravan-expedition-v1";
  const original=localStorage.getItem(saveKey),saveFunction=g.saveRun;
  const check=(name,ok)=>{checks.push({name,ok});onCheck({name,ok});if(!ok)throw Error(name);};
  const work=()=>{const duration=g.worldUse.job?.total||1;g.worldUse.update(duration+.01);};
  try {
    g.startRun('lis');g.paused=true;g.saveRun=()=>false;g.enemies.clear();
    const block=(x,z,yaw=0)=>[-1,0,1].some(lx=>[-2,0,2].some(lz=>{
      const wx=x+Math.cos(yaw)*lx+Math.sin(yaw)*lz,wz=z-Math.sin(yaw)*lx+Math.cos(yaw)*lz;
      return Math.abs(wx)<2.4&&Math.abs(wz)<5.5;
    }));
    const route=planVehicleRoute({x:-14,z:0,yaw:-Math.PI/2},{x:14,z:0},block);
    check('vehicle route goes around a blocking wall',route.status==='ready'&&route.path.some(p=>Math.abs(p.z)>5.5));
    check('every planned pose clears wall',route.path.every(p=>!block(p.x,p.z,p.yaw)));
    const reverse=planVehicleRoute({x:0,z:-8,yaw:0},{x:0,z:6},(x,z)=>Math.abs(x)>1.8||z < -11);
    check('dead end requires an actual reverse primitive',reverse.status==='ready'&&reverse.path.some(p=>p.reverse));
    const sealed=planVehicleRoute({x:0,z:0,yaw:0},{x:15,z:0},(x,z)=>Math.hypot(x,z)>3,{maxNodes:300});
    check('unreachable route reports blocked instead of teleporting',sealed.status==='blocked'&&!sealed.path.length);
    const vehicle={bodies:[{x:-14,z:0,yaw:-Math.PI/2}],tank:20,maxSpeed:7,speed:0};
    let safe=true;
    for(let i=0;i<1500&&Math.hypot(vehicle.bodies[0].x-14,vehicle.bodies[0].z)>3;i++) {
      advanceVehicleRoute(vehicle,{x:14,z:0},.02,block);
      safe&&=!block(vehicle.bodies[0].x,vehicle.bodies[0].z,vehicle.bodies[0].yaw);
    }
    check('driver traverses computed detour without crossing obstacle',safe&&Math.hypot(vehicle.bodies[0].x-14,vehicle.bodies[0].z)<3);
    check('detour consumes finite vehicle fuel',vehicle.tank<20&&vehicle.tank>0);
    check('all principal world materials have registered use sites',['tree','rock','wood','metal','rubber','lamp','wreck','forage'].every(k=>g.world.useSites.some(s=>s.kind===k)));
    const tree=g.world.useSites.find(s=>s.kind==='tree');
    g.player.teleport(tree.x+1.4,tree.z);const wood=g.res.timber||0;
    check('tree harvesting starts a timed job',g.worldUse.start(tree));work();
    check('harvesting produces finite material and consumes source',g.res.timber===wood+8&&!g.worldUse.available(tree));
    check('harvest removes corresponding physical obstacle',!g.world.colliders.some(c=>c.useId===tree.id));
    check('depleted source cannot be harvested twice',!g.worldUse.start(tree));
    const id=tree.id;g.loadStage(g.stageType);
    check('harvest depletion survives region reload',!g.worldUse.available(g.world.useSites.find(s=>s.id===id)));
    const rock=g.world.useSites.find(s=>s.kind==='rock');g.player.teleport(rock.x+1.4,rock.z);
    g.worldUse.start(rock);g.player.teleport(rock.x+4,rock.z);g.worldUse.update(.1);
    check('moving cancels work without awarding material',!g.worldUse.job&&!(g.res.stone>0));
    const forage=g.world.useSites.find(s=>s.kind==='forage');g.player.teleport(forage.x+1,forage.z);g.worldUse.start(forage);work();
    check('forage depletes immediately',!g.worldUse.available(forage));g.day+=3;
    check('forage renews only after its regrowth interval',g.worldUse.available(forage));
    g.enemies.clear();g.player.teleport(g.campPos.x,g.campPos.z);g.res.rawWater=3;g.res.timber=3;const water=g.res.water;
    check('camp water purification consumes actual ingredients',g.survival.craft('purify')&&g.res.rawWater===0&&g.res.timber===2&&g.res.water===water+3);
    check('missing ingredients prevent repeated crafting',!g.survival.craft('purify'));
    const movable=g.world.useSites.find(s=>s.kind==='wood');g.player.teleport(movable.x+1,movable.z);
    // Movement remains collision-checked; a denied landing must not consume it.
    const moved=g.worldUse.start(movable,'move');if(moved)work();
    check('moving does not salvage or duplicate the item',g.worldUse.available(movable));
    g.startRun('lis');g.saveRun=()=>false;g.enemies.clear();g.paused=true;
    const primary=g.vehicle.primary.bodies[0];
    for(const actor of g.survivors.list){actor.state='follow';actor.region=g.stageType;actor.mesh.position.set(primary.x+3,0,primary.z);}
    g.player.teleport(primary.x,primary.z);
    check('boarding assigns two separate convoy drivers',g.vehicle.board()&&g.vehicle.fleet.filter(v=>v.driver).length===2&&new Set(g.vehicle.fleet.filter(v=>v.driver).map(v=>v.driver.def.id)).size===2);
    const drivers=g.vehicle.fleet.filter(v=>v.driver);
    check('escort entry formation respects actual obstacles',drivers.every(v=>g.vehicle.placeEscortAtEntry(v)));
    check('escort entry poses stay within traversable map bounds',drivers.every(v=>Math.hypot(v.bodies[0].x,v.bodies[0].z)<60));
    const fuelBefore=drivers.map(v=>v.tank);
    primary.x-=Math.sin(primary.yaw)*9;primary.z-=Math.cos(primary.yaw)*9;
    g.vehicle.applyTransforms(g.vehicle.primary);g.vehicle.speed=0;
    for(let tick=0;tick<600;tick++) {
      g.vehicle.updateFollowers(.025);
      if(tick%100===0)await new Promise(requestAnimationFrame);
    }
    check('both real escort vehicles follow using finite fuel',drivers.every((v,i)=>v.tank<fuelBefore[i]));
    g.vehicle.toggleEscort();
    check('parking releases all escort drivers',!g.vehicle.fleet.some(v=>v.driver));
    check('recall assigns the whole available escort fleet',g.vehicle.toggleEscort()&&g.vehicle.fleet.filter(v=>v.driver).length===2);

    for(const v of drivers)g.vehicle.releaseEscort(v);
    g.driving=false;g.vehicle.active=g.vehicle.primary;
    const wanted=['collector','collector','collector','collector','farm','farm','farm','bed','bed','stock','wall','turret'];
    let ordinal=0;
    for(let j=22;j<38&&ordinal<wanted.length;j++)for(let i=22;i<38&&ordinal<wanted.length;i++) {
      g.player.teleport(-59+i*2,-59+j*2);
      if(!g.canBuild(i,j)){g.place(wanted[ordinal++],i,j);}
    }
    check('sustainable settlement has physical production and rest facilities',ordinal===wanted.length);
    const chest=g.buildings.find(b=>b.type==='stock');g.res.food=6;g.res.water=4;g.player.reserve=20;
    const storageSite={id:'test-stock',kind:'built',x:chest.x,z:chest.z,visuals:[],ownedBuilding:chest};
    const deposited=g.worldUse.transferBuilding(storageSite,'deposit'),storedFood=chest.stock.food,storedAmmo=chest.stock.ammo;
    check('stock chest stores food, water and ammunition with real inventory movement',deposited&&storedFood===6&&chest.stock.water===4&&storedAmmo===20&&g.res.food===0&&g.player.reserve===0);
    const withdrawn=g.worldUse.transferBuilding(storageSite,'withdraw');
    check('stock chest retrieval conserves carried and stored supplies',withdrawn&&g.res.food===6&&g.res.water===4&&g.player.reserve===20&&chest.stock.food===0&&chest.stock.ammo===0);
    g.res.food=10;chest.stock.food=62;
    check('stock chest enforces its per-resource capacity',g.worldUse.transferBuilding(storageSite,'deposit')&&g.res.food===8&&chest.stock.food===64);
    for(const key of Object.keys(chest.stock))chest.stock[key]=0;
    g.player.reserve=400;chest.stock.ammo=20;
    check('stock chest cannot overfill carried ammunition or create stock',!g.worldUse.transferBuilding(storageSite,'withdraw')&&g.player.reserve===400&&chest.stock.ammo===20);
    const wall=g.buildings.find(b=>b.type==='wall');g.player.teleport(wall.x+1,wall.z);const buildingSite={id:'test-wall',kind:'built',x:wall.x,z:wall.z,visuals:[],ownedBuilding:wall};
    const wallMesh=wall.mesh;check('timed dismantling removes a placed wall and its path blocker',g.worldUse.start(buildingSite));work();
    check('demolition removes the mesh and opens its construction cell',wall.removed&&!wallMesh.parent&&g.buildGrid[wall.j*60+wall.i]===null);
    g.res.food=0;g.res.water=0;
    let fed=true;
    for(let day=0;day<30;day++) {
      g.day++;g.produceBaseSupplies();g.survival.settleDay();
      fed&&=!g.survival.state.hungerDays&&!g.survival.state.thirstDays;
      if(day%5===0)await new Promise(requestAnimationFrame);
    }
    check('thirty day maintained base can feed its crew',fed&&g.player.hp===100);
    check('production storage remains bounded',g.buildings.filter(b=>['collector','farm'].includes(b.type)).every(b=>Object.values(b.stock||{}).every(n=>n>=0&&n<=12)));
    check('daily settlement cannot be charged twice',!g.survival.settleDay());
    const remoteBuildings=[{type:'collector',i:0,j:0,hp:100,stock:{water:0}},{type:'farm',i:1,j:0,hp:100,stock:{food:0}},
      {type:'stock',i:2,j:0,hp:180,stock:{ammo:100}},{type:'turret',i:3,j:0,hp:180}];
    g.regions.forest={buildings:remoteBuildings,lastSimulatedDay:g.day-5};
    const resident=g.survivors.list[0];resident.region='forest';resident.state='hold';resident.hp=60;
    g.res.food=g.res.water=0;g.day++;g.produceBaseSupplies();g.survival.settleDay();
    check('remote residents survive from their own producing settlement',resident.hp>60&&remoteBuildings[0].stock.water>0&&remoteBuildings[1].stock.food>0);
    check('remote settlement advances its last simulated day',g.regions.forest.lastSimulatedDay===g.day);
    const defended=[{type:'collector',i:0,j:0,hp:180,stock:{water:0}},{type:'farm',i:1,j:0,hp:150,stock:{food:0}},
      {type:'stock',i:2,j:0,hp:250,stock:{food:12,water:12,ammo:100}},
      {type:'wall',i:3,j:0,hp:300},{type:'wall',i:4,j:0,hp:300},{type:'turret',i:5,j:0,hp:240}];
    g.regions.forest={buildings:defended,lastSimulatedDay:g.day-45,settlement:{raids:0,lastRaidDay:0,lastReport:''}};
    resident.region='forest';resident.state='hold';resident.hp=75;g.day++;g.survival.settleDay();
    check('remote fortifications spend stored ammunition to repel deterministic raids',g.regions.forest.settlement.raids>0&&defended[2].stock.ammo<100);
    check('remote food production persists and defended walls remain intact',g.regions.forest.lastSimulatedDay===g.day&&defended[3].hp===300&&defended[4].hp===300);
    const exposed=[{type:'wall',i:0,j:0,hp:120,stock:{}},{type:'stock',i:1,j:0,hp:200,stock:{food:12,water:12}}];
    const returnStage=g.stageType;g.loadStage('harbor');g.loadStage(returnStage);
    g.regions.harbor.buildings=exposed;g.regions.harbor.lastSimulatedDay=g.day-59;g.regions.harbor.settlement={raids:0,lastRaidDay:0,lastReport:''};
    g.day++;g.survival.settleDay();
    check('undefended remote settlement raids inflict lasting structural damage',g.regions.harbor.settlement.raids>0&&exposed[0].hp<120);
    check('damaged remote settlement advances and records its report',g.regions.harbor.lastSimulatedDay===g.day&&g.regions.harbor.settlement.lastReport.length>0);
    g.loadStage('harbor');
    check('destroyed remote wall stays absent after returning to that region',!g.buildings.some(b=>b.type==='wall'));
    g.loadStage(returnStage);
    resident.region=g.stageType;resident.state='follow';

    const before=g.player.hp;
    for(const b of g.buildings){b.hp=0;b.stock={};}
    g.res.food=g.res.water=0;
    for(let day=0;day<3;day++){g.day++;g.survival.settleDay();}
    check('neglected settlement suffers lasting hunger and damage',g.survival.state.hungerDays===3&&g.survival.state.thirstDays===3&&g.player.hp<before);
    const injured=g.player.hp;g.player.lastHit=-1000;g.player.update(.1);
    check('starvation does not vanish through passive health regeneration',g.player.hp<=injured);
    g.day=1000;check('long term enemy durability is bounded',g.enemyHpMul()<=2.8);
    g.survival.state.stamina=100;g.player.speedNow=10;g.survival.update(10);
    check('sprinting spends stamina and triggers exhaustion',g.survival.state.stamina===0&&g.survival.state.exhausted);
    g.player.speedNow=0;g.survival.update(10);check('rest recovers stamina',g.survival.state.stamina>=30&&!g.survival.state.exhausted);
    g.saveRun=saveFunction;
    check('advanced survival state saves and restores',g.saveRun()&&g.resumeRun()&&g.survival.state.hungerDays===3);
    g.saveRun=()=>false;
    g.loadStage('coast');g.paused=true;g.driving=false;
    let skiff=g.vehicle.fleet.find(v=>v.id==='skiff');const coast=g.world.watercraft;
    check('coastal scene exposes its authored boat as a real vehicle',!!skiff&&skiff.root.isObject3D&&skiff.bodies[0].y===g.world.seaY);
    check(`coastal boat center is in navigable water (${coast.x.toFixed(1)},${coast.z.toFixed(1)})`,g.world.isWater(coast.x,coast.z));
    const coastBlocked=g.vehicle.blocked(coast.x,coast.z,coast.yaw,skiff.length,skiff.width,skiff),coastBlockReason=g.vehicle.blockReason;
    check(coastBlocked?`coastal skiff footprint clears shoreline and obstacles (${coastBlockReason})`:'coastal skiff footprint clears shoreline and obstacles',!coastBlocked);
    g.player.teleport(32,20);g.player.yaw=-Math.PI/2;g.vehicle.active=g.vehicle.primary;
    check('shore player can reach boat boarding interaction',g.vehicle.nearVehicle()?.id==='skiff');
    const boatFuel=skiff.tank;
    check('player can board the boat from the shore dock',g.vehicle.board()&&g.vehicle.active===skiff&&g.driving);
    g.saveRun=saveFunction;const persistedFuel=g.vehicle.tank,persistedBoat=g.saveRun()&&g.resumeRun();skiff=g.vehicle.active;
    check('active boat, fuel and driving state survive save and resume',persistedBoat&&g.driving&&skiff.id==='skiff'&&g.vehicle.tank===persistedFuel);
    g.saveRun=()=>false;
    const boatStart=skiff.bodies[0].x;
    g._keys.add('KeyW');for(let i=0;i<40;i++)g.vehicle.update(.05);g._keys.clear();
    const hullMoved=skiff.bodies[0].x>boatStart+2;
    check(hullMoved?'boat throttle moves the real hull through water':`boat throttle moves the real hull through water (${boatStart.toFixed(1)}→${skiff.bodies[0].x.toFixed(1)},${g.vehicle.speed.toFixed(1)} m/s,${g.vehicle.blockReason||'clear'})`,hullMoved);
    check('boat engine consumes its own finite fuel',skiff.tank<boatFuel);
    skiff.bodies[0].x=43;skiff.bodies[0].z=20;skiff.bodies[0].yaw=-Math.PI/2;skiff.bodies[0].y=g.world.seaY;g.vehicle.speed=0;g.vehicle.applyTransforms(skiff);
    check('open water does not allow disembarking onto the seabed',!g.vehicle.exit()&&g.driving);
    skiff.bodies[0].x=36;skiff.bodies[0].z=20;skiff.bodies[0].yaw=-Math.PI/2;skiff.bodies[0].y=g.world.seaY;g.vehicle.speed=0;g.vehicle.tank=skiff.tank;g.vehicle.applyTransforms(skiff);
    const landingProbe=[-6.2,-5.2,-4.2,-3.2,3.8,4.8,5.8].flatMap(forward=>[-1.2,0,1.2].map(lateral=>{const x=36-Math.sin(-Math.PI/2)*forward,z=20-Math.sin(-Math.PI/2)*lateral;return [x,z,g.world.isClear(x,z,.4),g.world.isWater(x,z),g.world.inCaravan(x,z,.4)];}));
    const landed=g.vehicle.exit();
    const shoreExit=landed&&!g.driving&&!g.world.isWater(g.player.pos.x,g.player.pos.z);
    check(shoreExit?'boat can disembark only at a walkable shore landing':`boat can disembark only at a walkable shore landing ${JSON.stringify(landingProbe)}`,shoreExit);
    g.loadStage('river');g.driving=true;const riverBoat=g.vehicle.fleet.find(v=>v.id==='skiff');
    g.destination='coast';
    check('river stage has a passable mooring dock',!!riverBoat&&g.world.isWater(riverBoat.bodies[0].x,riverBoat.bodies[0].z)&&!g.world.isWater(28,-17.4));
    const atGate={vehicleId:'skiff',speed:5,tank:riverBoat.tank,nextWaterRegion:'harbor',waterDirection:1,fleetState:[]};
    check('boat migrates along the river and retains fuel in the next port',g.continueRoad(atGate)&&g.stageType==='harbor'&&g.vehicle.active.isBoat&&g.vehicle.tank===atGate.tank&&g.destination==='coast');
    const harborBoat=g.vehicle.active;harborBoat.bodies[0].x=50.8;harborBoat.bodies[0].z=21;harborBoat.bodies[0].y=g.world.seaY;harborBoat.bodies[0].yaw=-Math.PI/2;g.vehicle.speed=5;g.vehicle.tank=harborBoat.tank;g.driving=true;g.vehicle.applyTransforms(harborBoat);
    check('harbor to selected coast destination completes and stops the voyage',g.continueRoad({vehicleId:'skiff',speed:5,tank:harborBoat.tank,nextWaterRegion:'coast',waterDirection:1,fleetState:[]})&&g.stageType==='coast'&&!g.destination&&g.vehicle.active.isBoat&&g.vehicle.speed===0);
    g.destination='river';
    check('coast reverses through harbor toward the river',g.continueRoad({vehicleId:'skiff',speed:-5,tank:g.vehicle.tank,nextWaterRegion:'harbor',waterDirection:-1,fleetState:[]})&&g.stageType==='harbor'&&g.vehicle.active.isBoat&&g.vehicle.active.bodies[0].x===51&&g.vehicle.speed<0);
    const reverseFuel=g.vehicle.tank;
    check('reverse harbor entry continues into river and stops at the selected region',g.continueRoad({vehicleId:'skiff',speed:-5,tank:reverseFuel,nextWaterRegion:'river',waterDirection:-1,fleetState:[]})&&g.stageType==='river'&&!g.destination&&g.vehicle.active.bodies[0].x===40.5&&g.vehicle.tank===reverseFuel&&g.vehicle.speed===0);
    const upstream=g.vehicle.active;upstream.speed=-2;g.vehicle.speed=-2;
    check('river upstream end does not bounce the skiff between regions',g.vehicle.waterExit(upstream,32.5,-17.4)===null);
    for(const [region,x,z] of [['river',37,-17.4],['harbor',36.5,21],['coast',36,20]]) {
      g.loadStage(region);g.paused=true;const boat=g.vehicle.fleet.find(v=>v.id==='skiff');
      Object.assign(boat.bodies[0],{x,y:g.world.seaY,z,yaw:-Math.PI/2});g.vehicle.active=boat;g.vehicle.speed=0;g.vehicle.tank=boat.tank;g.driving=true;g.vehicle.applyTransforms(boat);
      const landing=boat.bodies[0],probe=[-6.2,-5.2,-4.2,-3.2,3.8,4.8,5.8].flatMap(forward=>[-1.2,0,1.2].map(lateral=>{const px=landing.x-Math.sin(landing.yaw)*forward,pz=landing.z-Math.sin(landing.yaw)*lateral;return [px,pz,g.world.isClear(px,pz,.4),g.world.isWater(px,pz),g.world.inCaravan(px,pz,.4)];}));
      const leftBoat=g.vehicle.exit();
      const dockExit=leftBoat&&!g.driving&&!g.world.isWater(g.player.pos.x,g.player.pos.z);
      check(dockExit?`${region} dock lets the player leave the boat on walkable ground`:`${region} dock lets the player leave the boat on walkable ground ${JSON.stringify(probe)}`,dockExit);
    }
    g.paused=true;
    return {checks};
  } finally {
    g.saveRun=saveFunction;
    if(original==null)localStorage.removeItem(saveKey);else localStorage.setItem(saveKey,original);
    g.paused=true;
  }
}

// Character-specific acceptance uses the actual player, weapon and rig from the
// running game. It restores browser storage and does not autosave the fixture.
export async function runLisRegression(app,onCheck=()=>{}) {
  const g=app.game,key='long-night-caravan-expedition-v1',backup=localStorage.getItem(key),save=g.saveRun,checks=[];
  const check=(name,ok)=>{checks.push({name,ok});onCheck({name,ok});if(!ok)throw Error(name);};
  try {
    g.saveRun=()=>false;g.startRun('lis');g.paused=true;g.enemies.clear();
    const p=g.player,rig=p.rig,mesh=rig.appearance?.mesh;
    check('Lis uses the new volumetric moonstar skin',mesh?.userData.appearance==='lis-moonstar-v2');
    check('old human surface is replaced rather than drawn underneath',p.model.getObjectsByProperty('isSkinnedMesh',true).length===1);
    check('hair skin armour face and ornaments have distinct materials',['Lis violet hair','Lis engraved gold','Lis reference calibrated face','Lis anatomical hands'].every(name=>mesh.material.some(m=>m.name===name)));
    check('arms legs hands and feet use continuous anatomical triangles',mesh.userData.anatomy.triangles>1500&&mesh.userData.anatomy.handTriangles>100);
    check('joints retain multi-bone anatomical blending',mesh.userData.anatomy.blendedVertices>500);
    check('both hands retain three phalanges on all five fingers',rig.fingers.length===30);
    check('hair has dedicated animated bones',rig.appearance.sway.length===24);
    const ids=mesh.geometry.attributes.skinIndex,weights=mesh.geometry.attributes.skinWeight;
    let validWeights=true;for(let i=0;i<weights.count;i++){let total=0;for(let j=0;j<4;j++){const w=weights.array[i*4+j],id=ids.array[i*4+j];validWeights&&=w>=0&&id<mesh.skeleton.bones.length;total+=w;}validWeights&&=Math.abs(total-1)<.0001;}
    check('all custom vertices reference existing normalized bone weights',validWeights);
    const actions=[['idle',()=>rig.move(0)],['walk',()=>rig.move(1.6)],['run',()=>rig.move(5.5)],['aim up',()=>rig.setAim(.65)],['aim down',()=>rig.setAim(-.65)],['shoot',()=>rig.shoot()],['reload',()=>rig.once('reload')],['crouch',()=>{rig.armed=false;rig.setCrouch(true);}],['seated driver',()=>{rig.armed=false;rig.pose('sit');}],['dragged',()=>rig.pose('drag')],['death',()=>rig.death()]];
    for(const [name,act] of actions){rig.reset();rig.armed=true;act();let finite=true;for(let n=0;n<24;n++){rig.update(1/30);rig.root.updateMatrixWorld(true);mesh.skeleton.update();const v=rig.root.position.clone();for(let i=0;i<mesh.geometry.attributes.position.count;i+=199){mesh.getVertexPosition(i,v);finite&&=Number.isFinite(v.x+v.y+v.z)&&v.length()<8;}}check(`${name} custom skin stays finite throughout animation`,finite);await new Promise(requestAnimationFrame);}
    rig.reset();rig.armed=true;rig.setAim(0);rig.move(0);rig.update(.1);
    const spot=g.world.findSpot(18,25,6);check('character movement fixture has a clear spawn',!!spot);p.teleport(spot.x,spot.z);p.yaw=0;
    const origin=p.pos.clone();g.setKey('KeyW',true);for(let i=0;i<12;i++)p.update(.02);g.setKey('KeyW',false);
    check('new Lis moves through the real player controller',p.pos.distanceTo(origin)>.2&&rig.speed>0);
    g.setKey('ShiftLeft',true);g.setKey('KeyW',true);for(let i=0;i<12;i++)p.update(.02);g._keys.clear();
    check('sprint uses the running animation with the custom skin',p.speedNow>8&&rig.current==='run_neutral_01');
    g.setKey('KeyC',true);p.update(.02);rig.update(.3);check('crouch bends actual leg joints without compressing body proportions',p.crouching&&p.model.scale.y===p.standingScale.y&&rig.crouchWeight>.9);g._keys.clear();p.update(.02);
    g.setKey('Space',true);p.update(.04);g._keys.clear();check('jump carries the custom model above terrain',!p.grounded&&p.pos.y>g.world.height(p.pos.x,p.pos.z));
    for(let i=0;i<50;i++)p.update(.02);check('landing restores the character to the ground',p.grounded&&Math.abs(p.pos.y-g.world.height(p.pos.x,p.pos.z))<.001);
    check('actual reference rifle is equipped on Lis',!!rig.weapon&&rig.weapon.children.length>0);
    const before=p.ammo;p.fireCd=0;g.playerShoot();check('actual gameplay shooting consumes a single round',p.ammo===before-1);
    p.setView(true);check('first person hides the complete custom body',!p.model.visible);p.setView(false);check('third person restores the custom body',p.model.visible);
    const cab=g.vehicle.cab();p.teleport(cab.x,cab.z);check('Lis can board the land convoy',g.vehicle.board()&&g.driving&&!p.model.visible);
    g.vehicle.speed=0;check('Lis can leave the convoy without losing her mesh',g.vehicle.exit()&&!g.driving&&p.model.visible&&p.rig.appearance.mesh.parent===p.model);
    let released=false;mesh.geometry.addEventListener('dispose',()=>released=true);g.startRun('sam');
    check('replacing Lis releases her custom GPU geometry',released);
    check('second female character retains her original model',!g.player.rig.appearance&&g.player.model.getObjectsByProperty('isSkinnedMesh',true).length===1);
    g.startRun('lis');g.paused=true;return {checks};
  } finally {g.saveRun=save;if(backup==null)localStorage.removeItem(key);else localStorage.setItem(key,backup);g.paused=true;}
}
