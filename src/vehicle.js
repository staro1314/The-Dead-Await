import { advanceVehicleRoute } from "./vehicle-navigation.js";
import * as THREE from "three";
import { clamp, lerp, wrapPI } from "./util.js";
import { MAP_R } from "./world.js";
import { makeSupportVehicle } from "./support-vehicles.js";

// The convoy truck and two field vehicles share one drive/fuel interface.
// The selected vehicle is player-controlled; a survivor can drive one escort.
export class Vehicle {
  constructor(game) {
    this.game = game;
    this.speed = 0;
    this.tank = 45;
    this.maxTank = 60;
    this.gridTimer = 0;
    this.warnT = 0;
    this.followMode = false;
    this.escort = null;
    this.pendingTransition = null;

    const root = game.caravan;
    root.updateMatrixWorld(true);
    this.bodies = root.userData.vehicles.map((part, i) => {
      const p = part.getWorldPosition(new THREE.Vector3());
      return {
        x: p.x,
        z: p.z,
        y: p.y,
        yaw: root.rotation.y,
        halfWidth: i ? 1.12 : 1.3,
        halfLength: i ? 2.2 : 3.9,
      };
    });
    this.primary = {
      id: "convoy",
      label: "迁徙卡车",
      root,
      bodies: this.bodies,
      speed: 0,
      tank: 45,
      maxTank: 60,
      maxSpeed: 12,
      length: 3.9,
      width: 1.3,
    };
    this.fleet = [this.primary];
    this.active = this.primary;
    this.spawnSupportVehicles();
    this.spawnWatercraft();
    this.refreshBodies();
  }

  spawnSupportVehicles() {
    const g = this.game,
      specs = [
        { id: "ranger-pickup", label: "巡逻皮卡", tank: 48, maxSpeed: 14 },
        { id: "rescue-van", label: "救援面包车", tank: 55, maxSpeed: 12 },
      ];
    for (let i = 0; i < specs.length; i++) {
      const spec = specs[i],
        point = this.supportParkingSpot(i);
      const fallback = {
        x: g.world.caravanPos.x + g.world.cA * (i ? -7 : 8),
        z: g.world.caravanPos.z - g.world.sA * (i ? -7 : 8),
        y: 0,
      };
      const p = point || fallback;
      p.y = g.world.height(p.x, p.z);
      const root = makeSupportVehicle(spec.id, p, g.world.roadA);
      g.scene.add(root);
      const body = {
        x: p.x,
        y: p.y,
        z: p.z,
        yaw: g.world.roadA,
        halfWidth: 1.0,
        halfLength: spec.id === "rescue-van" ? 2.0 : 1.9,
      };
      this.fleet.push({
        ...spec,
        root,
        bodies: [body],
        speed: 0,
        tank: spec.tank,
        maxTank: spec.tank,
        length: body.halfLength,
        width: body.halfWidth,
        driver: null,
      });
    }
  }

  spawnWatercraft() {
    const craft=this.game.world.watercraft;
    if(!craft)return;
    const body={x:craft.x,y:craft.y,z:craft.z,yaw:craft.yaw,halfWidth:1.25,halfLength:3.7};
    this.fleet.push({id:"skiff",label:"港用小艇",root:craft.root,bodies:[body],speed:0,tank:42,maxTank:50,maxSpeed:8.5,length:body.halfLength,width:body.halfWidth,isBoat:true,driver:null});
  }

  refreshBodies() {
    this.game.world.vehicleBodies = this.fleet.flatMap((v) => v.bodies);
  }

  supportParkingSpot(index) {
    const W = this.game.world;
    for (let attempt = 0; attempt < 150; attempt++) {
      const p = W.findSpot(16 + index * 5, 38, 4.4, 10);
      if (!p || W.roadDist(p.x, p.z) < 7) continue;
      if (W.type === "river" && Math.abs(p.z + 25) < 8) continue;
      if (this.fleet.some(v => v.bodies.some(b =>
        Math.hypot(p.x-b.x,p.z-b.z) < (b.halfLength || 4) + 5))) continue;
      return p;
    }
    return null;
  }

  dispose() {
    for (const vehicle of this.fleet) {
      if (vehicle === this.primary || vehicle.isBoat) continue;
      this.game.scene.remove(vehicle.root);
      vehicle.root.userData.dispose?.();
    }
    this.fleet = this.primary ? [this.primary] : [];
    this.escort = null;
    this.followMode = false;
    this.refreshBodies();
  }

  vehicleCab(vehicle) {
    const b = vehicle.bodies[0];
    return new THREE.Vector3(
      b.x - Math.sin(b.yaw) * (vehicle === this.primary ? 1.3 : 1.05),
      b.y + 1,
      b.z - Math.cos(b.yaw) * (vehicle === this.primary ? 1.3 : 1.05),
    );
  }

  cab(vehicle = this.active) {
    return this.vehicleCab(vehicle || this.primary);
  }

  nearVehicle() {
    const p = this.game.player.pos;
    let best = null,
      bestDistance = Infinity;
    for (const vehicle of this.fleet) {
      const c = this.vehicleCab(vehicle),
        distance = Math.hypot(p.x - c.x, p.z - c.z);
      const interactionRange=vehicle.isBoat?5.2:4;
      if (distance < interactionRange && distance < bestDistance) {
        best = vehicle;
        bestDistance = distance;
      }
    }
    return best;
  }

  near() {
    return !!this.nearVehicle();
  }

  board(keepKeys = false) { return this.boardVehicle(this.nearVehicle(),keepKeys); }

  boardVehicle(selected,keepKeys=false) {
    const g=this.game;
    if(g.player.dead||!selected)return false;
    if (selected.driver) this.releaseEscort(selected);
    this.active = selected;
    this.speed = selected.speed;
    this.tank = selected.tank;
    this.maxTank = selected.maxTank;
    g.driving = true;
    g.resting = null;
    g.selectBuild(null);
    if (!keepKeys) g._keys.clear();
    g.player.aim = false;
    g.player.model.visible = false;
    g.camp.visible = false;

    const b = selected.bodies[0];
    const waiting = g.survivors.list.filter(s => s.region === g.stageType &&
      !["lost", "snatched", "down", "driver", "wagon"].includes(s.state) &&
      Math.hypot(s.mesh.position.x-b.x,s.mesh.position.z-b.z)>=26);
    if (waiting.length) g.ui.alert(`${waiting.length} 名队友尚未上车，T 召集后停车等待；远处队友会留在本区。`);
    const boarded = [];
    for (const s of g.survivors.list)
      if (
        (!s.region || s.region === g.stageType || s.region === "convoy") &&
        !["lost", "snatched", "down", "driver"].includes(s.state) &&
        Math.hypot(s.mesh.position.x - b.x, s.mesh.position.z - b.z) < 26
      ) {
        s.state = "wagon";
        s.region = "convoy";
        s.mesh.visible = false;
        boarded.push(s);
      }
    this.followMode = !selected.isBoat;
    const escort = selected.isBoat ? null : this.fleet.find(
      (v) => v !== selected && v !== this.primary && !v.isBoat,
    );
    if (escort && !escort.driver && boarded.length) this.assignEscort(escort, boarded[0]);
    let driverIndex = 1;
    if(!selected.isBoat)for (const other of this.fleet)
      if (other !== selected && other !== this.primary && !other.isBoat && other !== escort && !other.driver && boarded[driverIndex])
        this.assignEscort(other, boarded[driverIndex++]);
    this.refreshBodies();
    g.toast(
      `${selected.label} · WASD 驾驶 · 空格刹车 · E 下车 · R 加油 · K 停放/召回队友车`,
    );
    return true;
  }

  exit() {
    const g = this.game,
      vehicle = this.active || this.primary;
    if (Math.abs(this.speed) > 1) {
      g.toast("先刹停车辆再下车");
      return false;
    }
    vehicle.speed = this.speed;
    vehicle.tank = this.tank;
    const b = vehicle.bodies[0];
    let spot = null;
    const exits=vehicle.isBoat
      ? [-6.2,-5.2,-4.2,-3.2,3.8,4.8,5.8].flatMap(forward=>[-1.2,0,1.2].map(lateral=>({forward,lateral})))
      : [-2.15,2.15].flatMap(lateral=>[-1.2,0,2].map(forward=>({forward,lateral})));
    for(const offset of exits) {
      const x=b.x-Math.sin(b.yaw)*offset.forward+Math.cos(b.yaw)*offset.lateral,
        wz=b.z-Math.cos(b.yaw)*offset.forward-Math.sin(b.yaw)*offset.lateral;
      if(g.world.isClear(x,wz,.4)&&!g.world.inCaravan(x,wz,.4)){spot={x,z:wz};break;}
    }
    if (!spot) {
      g.toast("两侧被挡住了，换个位置停车");
      return false;
    }

    g.driving = false;
    g._keys.clear();
    g.player.model.visible = !g.player.firstPerson;
    g.player.teleport(spot.x, spot.z);
    g.player.yaw = b.yaw + Math.PI;
    g.player.snapCamera();
    g.campPos.set(
      b.x + Math.cos(b.yaw) * 5 + Math.sin(b.yaw) * 3,
      0,
      b.z - Math.sin(b.yaw) * 5 + Math.cos(b.yaw) * 3,
    );
    g.campPos.y = g.world.height(g.campPos.x, g.campPos.z);
    g.camp.position.copy(g.campPos);
    g.camp.rotation.y = b.yaw;
    g.camp.visible = true;
    g.lightAnchors.fire.copy(g.campPos);
    g.lightAnchors.beacon
      .copy(g.campPos)
      .add(
        new THREE.Vector3(-2.8, 0, 1.6).applyAxisAngle(
          new THREE.Vector3(0, 1, 0),
          b.yaw,
        ),
      );
    for (let i = 0; i < g.survivors.list.length; i++) {
      const s = g.survivors.list[i];
      if (s.state !== "wagon" || s.region !== "convoy") continue;
      s.state = "follow";
      s.region = g.stageType;
      s.mesh.visible = true;
      const angle = (i / Math.max(1, g.survivors.list.length)) * Math.PI * 2;
      s.mesh.position.set(
        g.campPos.x + Math.cos(angle) * 2.1,
        g.world.height(g.campPos.x + Math.cos(angle) * 2.1, g.campPos.z + Math.sin(angle) * 2.1),
        g.campPos.z + Math.sin(angle) * 2.1,
      );
    }
    this.active = this.primary;
    this.speed = this.primary.speed;
    this.tank = this.primary.tank;
    this.maxTank = this.primary.maxTank;
    g.rebuildLights();
    return true;
  }

  assignEscort(vehicle, survivor) {
    if (!vehicle || !survivor || vehicle === this.active) return false;
    if (vehicle.driver && vehicle.driver !== survivor) this.releaseEscort(vehicle);
    vehicle.driver = survivor;
    survivor.driverVehicle = vehicle.id;
    survivor.state = "driver";
    survivor.region = "convoy";
    survivor.mesh.visible = false;
    this.escort = vehicle;
    return true;
  }

  releaseEscort(vehicle = this.escort) {
    const g = this.game,
      v = vehicle,
      s = v?.driver;
    if (!v || !s) {
      this.escort = null;
      this.followMode = false;
      return;
    }
    const b = v.bodies[0];
    s.driverVehicle = null;
    s.state = "follow";
    s.region = g.stageType;
    s.mesh.visible = true;
    s.mesh.position.set(
      b.x + Math.cos(b.yaw) * 1.8,
      g.world.height(b.x + Math.cos(b.yaw) * 1.8, b.z - Math.sin(b.yaw) * 1.8),
      b.z - Math.sin(b.yaw) * 1.8,
    );
    v.driver = null;
    v.speed = 0;
    this.escort = this.fleet.find(other=>other.driver) || null;
    this.followMode = this.followMode && !!this.escort;
  }

  placeEscortAtEntry(vehicle) {
    const lead=this.active.bodies[0],b=vehicle.bodies[0];
    const side=vehicle.id==="rescue-van"?1:-1;
    const behindOffsets=[18,21,24,27,30,33,36,39,42],lanes=[side*3.2,side*5.2,side*7.2,side*9.2,0,-side*3.2];
    for(const behind of behindOffsets)for(const lane of lanes) {
      const x=lead.x+Math.sin(lead.yaw)*behind+Math.cos(lead.yaw)*side*lane;
      const z=lead.z+Math.cos(lead.yaw)*behind-Math.sin(lead.yaw)*side*lane;
      if(Math.hypot(x,z)>58||this.blocked(x,z,lead.yaw,vehicle.length,vehicle.width,vehicle))continue;
      b.x=x;b.z=z;b.yaw=lead.yaw;b.y=this.game.world.height(x,z);
      vehicle.navigation=null;vehicle.speed=0;this.applyTransforms(vehicle);return true;
    }
    this.game.ui.alert(`${vehicle.label} 正在入区集结点等待可用车道`);
    return false;
  }

  toggleEscort() {
    const g = this.game;
    if (this.followMode) {
      for (const vehicle of this.fleet.filter(v => v.driver)) this.releaseEscort(vehicle);
      g.toast("队友车辆已停放，司机下车跟队");
      return false;
    }
    if(this.active?.isBoat){g.toast("小艇不能拖带陆上车辆；步行到码头后可上下船");return false;}
    let assigned=0;
    for(const vehicle of this.fleet) {
      if(vehicle===this.active||vehicle===this.primary||vehicle.isBoat||vehicle.driver)continue;
      const driver=g.survivors.list.find(s=>['wagon','camp','follow','return'].includes(s.state)&&
        [g.stageType,'convoy'].includes(s.region)&&!s.driverVehicle&&
        (s.region==='convoy'||Math.hypot(s.mesh.position.x-vehicle.bodies[0].x,s.mesh.position.z-vehicle.bodies[0].z)<30));
      if(driver&&this.assignEscort(vehicle,driver))assigned++;
    }
    this.followMode=assigned>0;
    g.toast(assigned?`${assigned} 辆队友车辆开始跟随车队`:'附近没有空闲车辆或能驾驶的队友');
    return this.followMode;
  }

  refuel() {
    const g = this.game;
    if (Math.abs(this.speed) > 0.5) {
      g.toast("停车后才能加油");
      return;
    }
    if (g.res.gas < 1) {
      g.toast("没有汽油");
      return;
    }
    if (this.tank > this.maxTank - 5) {
      g.toast("油箱已足够满");
      return;
    }
    g.res.gas--;
    this.tank = Math.min(this.maxTank, this.tank + 25);
    this.active.tank = this.tank;
    g.toast(`已为${this.active.label}加注 25 升汽油`);
  }

  blocked(x, z, yaw, halfLength = 3.6, halfWidth = 1.1, vehicle = this.active) {
    const g = this.game,
      W = g.world,
      own = new Set(vehicle?.bodies || []);
    const nearbyColliders = W.colliders.filter(c => Math.hypot(c.x-x,c.z-z)<halfLength+halfWidth+c.r+1);
    let waterSamples=0,sampleCount=0;
    for (const lx of [-halfWidth, 0, halfWidth])
      for (const lz of [-halfLength, 0, halfLength - 0.3]) {
        const wx = x + Math.cos(yaw) * lx + Math.sin(yaw) * lz,
          wz = z - Math.sin(yaw) * lx + Math.cos(yaw) * lz;
        sampleCount++;
        if(W.isWater?.(wx,wz))waterSamples++;
        if(!vehicle?.isBoat&&W.isWater?.(wx,wz)){this.blockReason="水域不可通行";return true;}
        if(!vehicle?.isBoat&&(
          Math.abs(W.height(wx+1,wz)-W.height(wx,wz))>.85||
          Math.abs(W.height(wx,wz+1)-W.height(wx,wz))>.85))
          {this.blockReason="坡度过陡";return true;}
        for (const c of nearbyColliders)
          if (Math.hypot(wx - c.x, wz - c.z) < c.r + 0.35) {
            this.blockReason = "静态障碍挡路";
            return true;
          }
        for (const body of W.vehicleBodies || []) {
          if (own.has(body)) continue;
          const dx = wx - body.x,
            dz = wz - body.z,
            c = Math.cos(body.yaw),
            s = Math.sin(body.yaw),
            localX = dx * c - dz * s,
            localZ = dx * s + dz * c;
          if (
            Math.abs(localX) < (body.halfWidth || 1.1) + 0.28 &&
            Math.abs(localZ) < (body.halfLength || 2) + 0.28
          )
            {
              const owner = this.fleet.find(v => v.bodies.includes(body));
              this.blockReason = `${owner?.label || "其他车辆"}挡路`;
              return true;
            }
        }
        for (const b of g.buildings)
          if (
            b.def.block &&
            Math.abs(wx - b.x) < 1.2 &&
            Math.abs(wz - b.z) < 1.2
          )
            { this.blockReason = "建筑挡路"; return true; }
      }
    if(vehicle?.isBoat&&waterSamples<Math.ceil(sampleCount*.55)){this.blockReason="小艇船身需要保持在水面，靠码头后再下船";return true;}
    return false;
  }

  applyTransforms(vehicle = this.primary) {
    const g = this.game,
      b = vehicle.bodies[0],
      root = vehicle.root;
    if (vehicle === this.primary) {
      root.position.set(b.x, b.y, b.z);
      root.rotation.y = b.yaw;
      root.updateMatrixWorld(true);
      vehicle.bodies.slice(1).forEach((v, i) => {
        const part = root.userData.vehicles[i + 1];
        part.position.copy(root.worldToLocal(new THREE.Vector3(v.x, v.y, v.z)));
        part.rotation.y = wrapPI(v.yaw - b.yaw);
      });
      g.world.caravanPos.set(b.x, b.y, b.z);
      if (g.lightAnchors)
        root.userData.lantern.getWorldPosition(g.lightAnchors.lantern);
    } else if(vehicle.isBoat) {
      root.parent?.updateMatrixWorld(true);
      root.position.copy(root.parent ? root.parent.worldToLocal(new THREE.Vector3(b.x,b.y,b.z)) : new THREE.Vector3(b.x,b.y,b.z));
      root.rotation.y=b.yaw;
    } else {
      root.position.set(b.x,b.y,b.z);
      root.rotation.y=b.yaw;
    }
    this.refreshBodies();
  }

  setWaterEntry(transit) {
    const craft=this.fleet.find(v=>v.isBoat),water=this.game.world.watercraft;
    if(!craft||!water)return false;
    const direction=Math.sign(transit.waterDirection||transit.speed||1),b=craft.bodies[0];
    const x=this.game.stageType==="river"&&direction<0?40.5:
      this.game.stageType==="harbor"&&direction<0?51:water.x;
    this.active=craft;this.maxTank=craft.maxTank;this.tank=clamp(transit.tank??craft.tank,0,craft.maxTank);
    this.speed=transit.stopAtArrival?0:direction*Math.min(5.5,Math.abs(transit.speed||0));
    craft.speed=this.speed;craft.tank=this.tank;b.x=x;b.z=water.z;b.y=water.y;b.yaw=direction>=0?-Math.PI/2:Math.PI/2;
    this.applyTransforms(craft);return true;
  }

  setRoadEntry(transit) {
    const g = this.game,
      vehicle = this.fleet.find((v) => v.id === transit.vehicleId) || this.primary,
      b = vehicle.bodies[0],
      yaw = g.world.roadA,
      direction = Math.sign(transit.speed || 1),
      forwardX = -Math.sin(yaw),
      forwardZ = -Math.cos(yaw),
      radius = MAP_R - 38;
    this.active = vehicle;
    this.maxTank = vehicle.maxTank;
    this.speed = Math.sign(transit.speed || 1) * Math.min(5.5, Math.abs(transit.speed));
    this.tank = clamp(transit.tank ?? vehicle.tank, 0, vehicle.maxTank);
    vehicle.speed = this.speed;
    vehicle.tank = this.tank;
    b.x = -forwardX * direction * radius;
    b.z = -forwardZ * direction * radius;
    b.yaw = yaw;
    b.y = active.isBoat ? g.world.seaY : g.world.height(b.x,b.z);
    for (let i = 1; i < vehicle.bodies.length; i++) {
      const prev = vehicle.bodies[i - 1],
        trailer = vehicle.bodies[i],
        rear = i === 1 ? 2.7 : 2.8;
      trailer.yaw = yaw;
      trailer.x = prev.x + Math.sin(yaw) * rear;
      trailer.z = prev.z + Math.cos(yaw) * rear;
      trailer.y = g.world.height(trailer.x, trailer.z);
    }
    this.applyTransforms(vehicle);
    if (vehicle === this.primary) g.updateCaravanGrid();
    return vehicle;
  }

  waterExit(vehicle,x,z) {
    const direction=Math.sign(vehicle.speed||this.speed||1),type=this.game.stageType;
    if(type==="river"&&direction>0&&x>40.5)return {next:"harbor",direction};
    if(type==="harbor"&&direction>0&&x>51)return {next:"coast",direction};
    if(type==="harbor"&&direction<0&&x<33.8)return {next:"river",direction};
    if(type==="coast"&&direction<0&&x<33.7)return {next:"harbor",direction};
    return null;
  }

  update(dt) {
    const g = this.game,
      active = this.active || this.primary,
      bodies = active.bodies,
      b = bodies[0];
    this.warnT -= dt;
    const previous = bodies.map((v) => ({ ...v }));
    const throttle = (g.key("KeyW") ? 1 : 0) - (g.key("KeyS") ? 1 : 0),
      steer = (g.key("KeyA") ? 1 : 0) - (g.key("KeyD") ? 1 : 0);
    const braking = g.key("Space");
    if (this.tank > 0 && !braking) this.speed += throttle * 3.4 * dt;
    const drag = braking ? 7.5 : throttle ? 0.22 : 1.7;
    this.speed =
      Math.sign(this.speed) * Math.max(0, Math.abs(this.speed) - drag * dt);
    this.speed = clamp(this.speed, -3, active.maxSpeed);
    if (this.tank <= 0) this.speed = lerp(this.speed, 0, Math.min(1, dt * 2));
    const yaw = b.yaw + steer * 0.62 * clamp(this.speed / 4, -1, 1) * dt;
    const x = b.x - Math.sin(yaw) * this.speed * dt,
      z = b.z - Math.cos(yaw) * this.speed * dt;
    const waterExit=active.isBoat?this.waterExit(active,x,z):null;
    const atLandExit=!active.isBoat&&Math.hypot(x,z)>MAP_R-7;
    const atWaterEdge=active.isBoat&&(Math.abs(x)>MAP_R-7||Math.abs(z)>MAP_R-7);
    if(waterExit){
      this.pendingTransition={vehicleId:active.id,speed:this.speed,tank:this.tank,waterDirection:waterExit.direction,nextWaterRegion:waterExit.next,
        fleetState:this.fleet.map(v=>({id:v.id,tank:v===active?this.tank:v.tank,speed:v===active?this.speed:v.speed,driverId:v.driver?.def.id||null}))};
      this.speed=0;this.active.speed=0;
    } else if(atWaterEdge){this.speed=0;this.active.speed=0;if(this.warnT<=0){g.toast("已到本区航道边界，请靠港或返回水域");this.warnT=4;}}
    else if (atLandExit) {
      this.pendingTransition = {
        yaw,
        speed: this.speed,
        tank: this.tank,
        vehicleId: active.id,
        fleetState: this.fleet.map((vehicle) => ({
          id: vehicle.id,
          tank: vehicle === active ? this.tank : vehicle.tank,
          speed: vehicle === active ? this.speed : vehicle.speed,
          driverId: vehicle.driver?.def.id || null,
        })),
        driverId: this.escort?.driver?.def.id || null,
        escortVehicleId: this.escort?.id || null,
      };
      this.speed = 0;
    } else if (
      this.blocked(x, z, yaw, active.length, active.width, active)
    ) {
      if (Math.abs(this.speed) > 5 && active === this.primary)
        g.damageCaravan(
          Math.abs(this.speed) * 1.5,
          new THREE.Vector3(x, b.y, z),
        );
      this.speed = 0;
      if (this.warnT <= 0) {
        g.toast(`${this.blockReason || "前方有障碍"}，转向或倒车`);
        this.warnT = 3;
      }
    } else {
      b.x = x;
      b.z = z;
      b.yaw = yaw;
      this.tank = Math.max(0, this.tank - Math.abs(this.speed) * dt * 0.035);
    }
    b.y=active.isBoat?g.world.seaY:g.world.height(b.x,b.z);

    if (active === this.primary) {
      for (let i = 1; i < bodies.length; i++) {
        const prev = bodies[i - 1],
          t = bodies[i],
          rear = i === 1 ? 2.7 : 2.8;
        const hx = prev.x + Math.sin(prev.yaw) * rear,
          hz = prev.z + Math.cos(prev.yaw) * rear;
        const angle = Math.atan2(t.x - hx, t.z - hz),
          limited = prev.yaw + clamp(wrapPI(angle - prev.yaw), -0.85, 0.85);
        t.yaw = limited;
        t.x = hx + Math.sin(limited) * 3.5;
        t.z = hz + Math.cos(limited) * 3.5;
        t.y = g.world.height(t.x, t.z);
      }
      if (
        bodies
          .slice(1)
          .some((v) => this.blocked(v.x, v.z, v.yaw, 2.2, v.halfWidth, active))
      ) {
        bodies.forEach((v, i) => Object.assign(v, previous[i]));
        this.speed = 0;
      }
    }
    active.speed = this.speed;
    active.tank = this.tank;
    this.applyTransforms(active);
    this.noiseT = (this.noiseT || 0) - dt;
    if (this.noiseT <= 0 && Math.abs(this.speed) > 1) {
      this.noiseT = 1;
      g.ecology.noise(b.x, b.z, Math.min(45, 14 + Math.abs(this.speed) * 2));
    }
    g.player.pos.set(b.x, b.y, b.z);
    g.player.vel.set(
      -Math.sin(b.yaw) * this.speed,
      0,
      -Math.cos(b.yaw) * this.speed,
    );
    g.player.speedNow = Math.abs(this.speed);

    const camera = g.camera,
      desired = new THREE.Vector3(),
      target = new THREE.Vector3(),
      root = active.root;
    if (g.player.firstPerson) {
      desired
        .set(-0.42, 2.22, -1.22)
        .applyAxisAngle(new THREE.Vector3(0, 1, 0), b.yaw)
        .add(root.position);
      target.set(
        b.x - Math.sin(b.yaw) * 30,
        b.y + 2,
        b.z - Math.cos(b.yaw) * 30,
      );
    } else {
      desired.set(
        b.x + Math.sin(b.yaw) * 12,
        b.y + 6.2,
        b.z + Math.cos(b.yaw) * 12,
      );
      desired.y = Math.max(desired.y, g.world.height(desired.x, desired.z) + 2);
      target.set(
        b.x - Math.sin(b.yaw) * 7,
        b.y + 1.5,
        b.z - Math.cos(b.yaw) * 7,
      );
    }
    camera.position.lerp(desired, Math.min(1, dt * 7));
    camera.lookAt(target);
    g.player.camDir.copy(target).sub(camera.position).normalize();
    if (active === this.primary)
      root.userData.lantern.getWorldPosition(g.lightAnchors.lantern);
    if (active === this.primary && (this.gridTimer -= dt) <= 0) {
      g.updateCaravanGrid();
      this.gridTimer = 0.35;
    }
    if(!active.isBoat&&Math.abs(this.speed)>3)
      for (const e of g.enemies.list)
        if (
          !e.dead &&
          Math.hypot(e.mesh.position.x - b.x, e.mesh.position.z - b.z) < 3.7
        ) {
          g.damageEnemy(e, Math.abs(this.speed) * 35, "ram");
          this.speed *= 0.97;
        }
    this.updateFollowers(dt);
  }

  updateFollowers(dt) {
    if (!this.followMode) return;
    for (const vehicle of this.fleet)
      if (vehicle.driver && vehicle !== this.active) this.updateFollower(dt, vehicle);
  }

  updateFollower(dt, v) {
    const g = this.game,
      b = v.bodies[0],
      lead = g.driving ? this.active.bodies[0] : g.player.pos,
      yaw = g.driving ? lead.yaw : g.player.yaw,
      leadSpeed = g.driving ? Math.abs(this.speed) : g.player.speedNow,
      lane = v.id === "rescue-van" ? 2.9 : -2.9,
      distanceBehind = g.driving && this.active === this.primary ? 23 : 9;
    const ahead = -(b.x-lead.x)*Math.sin(yaw)-(b.z-lead.z)*Math.cos(yaw);
    if (!v.yieldPoint && g.driving && ahead > 0 && Math.hypot(b.x-lead.x,b.z-lead.z)<15)
      v.yieldPoint = {
        x:lead.x-Math.sin(yaw)*19+Math.cos(yaw)*7,
        z:lead.z-Math.cos(yaw)*19-Math.sin(yaw)*7,
      };
    if (v.yieldPoint && Math.hypot(b.x-v.yieldPoint.x,b.z-v.yieldPoint.z)<3)
      v.yieldPoint = null;
    const tx = v.yieldPoint?.x ?? lead.x + Math.cos(yaw) * lane + Math.sin(yaw) * distanceBehind,
      tz = v.yieldPoint?.z ?? lead.z - Math.sin(yaw) * lane + Math.cos(yaw) * distanceBehind,
      dx = tx - b.x,
      dz = tz - b.z,
      d = Math.hypot(dx, dz);
    if (d < 0.35) return;

    const moved = advanceVehicleRoute(v, {x:tx,z:tz}, dt,
      (x,z,yaw) => this.blocked(x,z,yaw,v.length,v.width,v));
    if (moved) {
      b.y = g.world.height(b.x,b.z);
      this.applyTransforms(v);
    }
    if (v.navigation?.status === "blocked" && !v.navigation.warned) {
      v.navigation.warned = true;
      g.ui.alert(`${v.driver.def.name}：通道不足，${v.label}正在等待可通行路线；K 可停车下车。`);
    }
    this.noiseT = Math.max(0, (this.noiseT || 0) - dt);
  }
}
