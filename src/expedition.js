// Local single-player world persistence. Regions keep structures and remaining
// loot independently; the convoy and its upgrades travel with the player.
export const SAVE_KEY = "long-night-caravan-expedition-v1";
export function captureRegion(g) {
  if (!g.world || !g.regions) return;
  const previous=g.regions[g.stageType];
  g.regions[g.stageType] = {
    systemsVersion: 3,
    settlement: previous?.settlement || {raids:0,lastRaidDay:0,lastReport:"据点尚未遭遇袭击"},
    lastSimulatedDay: g.day,
    environment: g.worldUse?.state || {},
    seed: g.world.seed,
    buildings: g.buildings.map((b) => ({
      type: b.type,
      i: b.i,
      j: b.j,
      hp: b.hp,
      maxHp: b.maxHp,
      stock: b.stock || null,
    })),
    pickups: g.pickups.map((p) => ({
      type: p.type,
      x: p.x,
      z: p.z,
      amount: p.amount,
    })),
    rescues: g.rescues
      .filter((r) => !r.rescued)
      .map((r) => ({ def: r.def, x: r.x, z: r.z })),
    enemies: g.enemies.list
      .filter((e) => !e.dead)
      .map((e) => ({
        type: e.type,
        x: e.mesh.position.x,
        z: e.mesh.position.z,
        hp: e.hp,
        maxHp: e.maxHp,
        roam: e.roam,
        home: { ...e.home },
        tier: e.tier || 0,
        biomass: e.biomass || 0,
        growth: e.growth || 0,
        factionId: e.factionId,
        stolen: e.stolen || 0,
        neutral: e.neutral,
        rounds: e.rounds,
        warning: e.warning || 0,
        carried: e.carried?.def.id || null,
        flee: e.flee,
      })),
  };
}
export function readSave() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) || "null");
    return s?.version === 1 && s.regions && s.stageType ? s : null;
  } catch {
    return null;
  }
}
export function saveRun(g) {
  if (!["day", "dusk", "night", "dawn"].includes(g.phase)) return false;
  captureRegion(g);
  const save = {
    version: 1,
    charId: g.charId,
    stageType: g.stageType,
    destination: g.destination,
    crewOrder: g.crewOrder,
    day: g.day,
    phase: g.phase,
    timeLeft: g.timeLeft,
    phaseDur: g.phaseDur,
    timeScaleVersion: 2,
    regions: g.regions,
    res: g.res,
    upg: g.upg,
    caravanHp: g.caravanHp,
    caravanMax: g.caravanMax,
    nightMul: g.nightMul,
    stats: g.stats,
    survival: g.survival.state,
    factions: g.factions.state,
    chronicle: g.chronicle.data(),
    tank: g.vehicle.tank,
    vehicle: g.vehicle.bodies,
    fleet: g.vehicle.fleet.map((vehicle) => ({
      id: vehicle.id,
      tank: vehicle.tank,
      speed: vehicle.speed,
      bodies: vehicle.bodies.map((body) => ({ ...body })),
    })),
    activeVehicleId: g.vehicle.active?.id || "convoy",
    followMode: g.vehicle.followMode,
    driving: g.driving,
    player: {
      x: g.player.pos.x,
      z: g.player.pos.z,
      hp: g.player.hp,
      ammo: g.player.ammo,
      reserve: g.player.reserve,
      yaw: g.player.yaw,
    },
    survivors: g.survivors.list.map((s) => ({
      def: s.def,
      state: s.state,
      order: s.order,
      region: s.region,
      x: s.mesh.position.x,
      z: s.mesh.position.z,
      hp: s.hp,
      ammo: s.ammo,
      reserve: s.reserve,
      downT: s.downT,
      driverVehicle: s.driverVehicle,
    })),
    poolIndex: g.survivors.poolIndex,
    extraIndex: g.survivors.extraIndex,
  };
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
    return true;
  } catch {
    g.toast("保存失败：浏览器存储空间不足");
    return false;
  }
}
