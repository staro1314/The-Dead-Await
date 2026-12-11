import { RESOURCE_NAMES } from "./survival-system.js";
import * as THREE from 'three';

export const USE_RULES = {
  tree: { name: '树木', work: 5, yield: { timber: 8, fiber: 2 }, removable: true },
  rock: { name: '岩石', work: 7, yield: { stone: 8 }, removable: true },
  wood: { name: '木板与木箱', work: 2, yield: { timber: 3, scrap: 1 }, removable: true },
  metal: { name: '金属杂物', work: 3, yield: { scrap: 5, chemicals: 1 }, removable: true },
  rubber: { name: '废轮胎', work: 3, yield: { rubber: 3 }, removable: true },
  lamp: { name: '路灯', work: 6, yield: { scrap: 7, parts: 1 }, removable: true },
  wreck: { name: '废弃汽车', work: 10, yield: { scrap: 14, parts: 2, rubber: 2 }, removable: true },
  cargo: { name: '集装箱货物', work: 4, yield: { food: 3, scrap: 6, ammo: 15 } },
  machine: { name: '港区设备', work: 7, yield: { parts: 2, scrap: 10 } },
  structure: { name: '建筑与设施', work: 6, yield: { scrap: 5, stone: 3 } },
  shore: { name: '岸边水源', work: 4, yield: { rawWater: 3 } },
  sea: { name: '海水', work: 4, yield: { saltWater: 3 } },
  forage: { name: '野生植被', work: 4, yield: { food: 1, fiber: 2 }, renewable: 3 },
  ground: { name: '土壤', work: 4, yield: { stone: 2, fiber: 1 } },
  built: { name: '自建设施', work: 3, yield: {} },
};

export function registerUseSite(world, kind, x, z, visual = null, suffix = '') {
  const id = `${kind}:${x.toFixed(2)}:${z.toFixed(2)}:${suffix}`;
  let site = world.useSites.find(s => s.id === id);
  if (!site) { site = { id, kind, x, z, visuals: [] }; world.useSites.push(site); }
  if (visual) site.visuals.push(visual);
  return site;
}

export class EnvironmentUse {
  constructor(game, saved = {}) {
    this.game = game;
    this.state = structuredClone(saved || {});
    this.job = null;
    this.ray = new THREE.Raycaster();
    for (const site of game.world.useSites) this.apply(site);
  }

  data(site) { return this.state[site.id] ||= { harvested: false, day: 0 }; }

  available(site) {
    if(site.ownedBuilding)return !site.ownedBuilding.removed;
    const data = this.state[site.id], rule = USE_RULES[site.kind];
    return !data?.harvested || (rule.renewable && this.game.day - data.day >= rule.renewable);
  }

  apply(site) {
    const data = this.state[site.id];
    if (!data) return;
    site.origin ||= {x:site.x,z:site.z};
    for (const visual of site.visuals) {
      if (data.harvested && USE_RULES[site.kind].removable) visual.remove?.();
      else if (data.moved) visual.move?.(data.moved.x-site.origin.x,data.moved.z-site.origin.z);
    }
    if(data.moved){
      if(site.x!==data.moved.x||site.z!==data.moved.z)this.clearCollision(site);
      site.x=data.moved.x;site.z=data.moved.z;
      if(!data.harvested) {
        const W=this.game.world;
        W.colliders=W.colliders.filter(c=>c.useId!==site.id);
        W.colliders.push({x:site.x,z:site.z,r:.55,useId:site.id});
        W.blockCircle(site.x,site.z,.55);
        this.game.rebuildFlow();
      }
    }
    if (data.harvested && USE_RULES[site.kind].removable) this.clearCollision(site);
  }

  clearCollision(site) {
    const W = this.game.world;
    W.colliders = W.colliders.filter(c => c.useId !== site.id);
    // Only release cells occupied by this destructible object. Keep terrain,
    // bridge rails and remaining adjacent blockers authoritative.
    for (let j=0;j<60;j++) for (let i=0;i<60;i++) {
      const x=-59+i*2,z=-59+j*2,index=j*60+i;
      if (W.solid[index]!==2 || Math.hypot(x-site.x,z-site.z)>5) continue;
      if (!W.colliders.some(c=>Math.hypot(c.x-x,c.z-z)<c.r+1.5)) W.solid[index]=0;
    }
    this.game.rebuildFlow();
  }

  inspect() {
    const g = this.game;
    if (g.driving || g.player.dead) return null;
    this.ray.setFromCamera(new THREE.Vector2(0,0),g.camera);
    const hits = this.ray.intersectObjects([g.world.group,g.camp,...g.buildings.map(b=>b.mesh)],true).filter(h=>h.distance<12);
    const hit=hits[0];
    if (!hit || Math.hypot(hit.point.x-g.player.pos.x,hit.point.z-g.player.pos.z)>6) return null;
    let object=hit.object,site=null, nearest=3;
    while(object&&!site) {
      const building=g.buildings.find(b=>b.mesh===object);
      if(building)site={id:`building:${building.type}:${building.i}:${building.j}`,kind:'built',x:building.x,z:building.z,visuals:[],ownedBuilding:building};
      if(object.userData.useId)site=g.world.useSites.find(s=>s.id===object.userData.useId);
      object=object.parent;
    }
    for (const candidate of site ? [] : g.world.useSites) {
      const d=Math.hypot(candidate.x-hit.point.x,candidate.z-hit.point.z);
      if (d<nearest) {site=candidate;nearest=d;}
    }
    if (!site) {
      const x=Math.round(hit.point.x/4)*4,z=Math.round(hit.point.z/4)*4;
      const onGround=hit.object===g.world.terrain;
      const kind = g.world.isWater?.(hit.point.x,hit.point.z) ? g.stageType==='river'?'shore':'sea' : onGround ? 'ground' :
        /grass|shrub|canopy/.test(hit.object.name) ? 'forage' : 'structure';
      site={id:`surface:${kind}:${x}:${z}`,kind,x,z,visuals:[]};
    }
    return site;
  }

  start(site, action = 'gather') {
    const g=this.game,rule=USE_RULES[site?.kind];
    if (!rule || !this.available(site)) {g.toast('这里已利用完毕；野生植被需要数日恢复');return false;}
    if (this.job || g.driving || g.player.dead) return false;
    if(action==='move'&&!['wood','metal','rubber'].includes(site.kind)){g.toast('这个物件无法徒手搬运');return false;}
    if (Math.hypot(site.x-g.player.pos.x,site.z-g.player.pos.z)>7) return false;
    this.job={site,action,left:rule.work,total:rule.work,start:g.player.pos.clone(),hp:g.player.hp};
    if(action==='move') {
      const x=g.player.pos.x+g.player.camDir.x*3,z=g.player.pos.z+g.player.camDir.z*3;
      if(!g.world.isClear(x,z,.8)||g.world.inCaravan(x,z,1)){this.job=null;g.toast('搬运落点被挡住');return false;}
      this.job.destination={x,z};this.job.left=this.job.total=2;
    }
    g.player.rig.once('interact',false,1);
    g.toast(`正在${rule.removable?'拆解':'搜集'}${rule.name}，移动或受伤会中断`);
    return true;
  }

  update(dt) {
    if (!this.job) return;
    const g=this.game,j=this.job;
    if (g.driving || g.player.dead || g.player.hp<j.hp || g.player.pos.distanceTo(j.start)>1.2) {
      this.job=null;g.toast('作业已中断，未消耗物资');return;
    }
    j.left-=dt;
    if (j.left>0) return;
    this.job=null;
    if (!this.available(j.site)) return;
    if(j.site.ownedBuilding) {
      const b=j.site.ownedBuilding;
      for(const [key,n] of Object.entries(b.stock||{})) {
        if(key==='ammo')g.player.reserve+=n;else g.res[key]=(g.res[key]||0)+n;
      }
      g.res.scrap+=Math.floor(g.cost(b.type)*.5*b.hp/b.maxHp);
      g.destroyBuilding(b,true);g.toast('已拆回设施，取回库存与部分材料');g.saveRun();return;
    }
    if(j.action==='move') {
      this.data(j.site).moved=j.destination;this.apply(j.site);
      g.toast('已搬运物件，位置随据点保存');g.saveRun();return;
    }
    const data=this.data(j.site);data.harvested=true;data.day=g.day;
    for (const [key,amount] of Object.entries(USE_RULES[j.site.kind].yield)) {
      if (key==='ammo') g.player.reserve+=amount;
      else g.res[key]=(g.res[key]||0)+amount;
    }
    this.apply(j.site);
    g.ecology.noise(j.site.x,j.site.z,USE_RULES[j.site.kind].removable?24:8);
    g.toast(`已利用${USE_RULES[j.site.kind].name}：${Object.entries(USE_RULES[j.site.kind].yield).map(([k,n])=>`${RESOURCE_NAMES[k]||k}+${n}`).join(' / ')}`);
    g.saveRun();
  }


  transferBuilding(site,direction) {
    const g=this.game,b=site?.ownedBuilding;
    if(!b||b.removed||b.type!=="stock"||!["deposit","withdraw"].includes(direction))return false;
    const keys=["food","water","scrap","gas","parts","ammo","timber","stone","fiber","rubber","chemicals","rawWater","saltWater"];
    b.stock||={};let changed=0;
    for(const key of keys) {
      const carried=key==="ammo"?g.player.reserve:(g.res[key]||0),stored=b.stock[key]||0;
      if(direction==="deposit") {
        const amount=Math.min(carried,Math.max(0,64-stored));
        if(key==="ammo")g.player.reserve-=amount;else g.res[key]-=amount;
        b.stock[key]=stored+amount;changed+=amount;
      } else {
        const amount=Math.min(stored,key==="ammo"?Math.max(0,300-carried):9999);
        if(key==="ammo")g.player.reserve+=amount;else g.res[key]=(g.res[key]||0)+amount;
        b.stock[key]=stored-amount;changed+=amount;
      }
    }
    if(changed)g.saveRun();
    g.toast(changed?`物资箱${direction==="deposit"?"已存入":"已取出"} ${changed} 单位`:"没有可转移物资或箱体已满");
    return changed>0;
  }

  nearby() {
    const g=this.game,p=g.player.pos;
    let best=null,distance=2.5;
    for (const site of g.world.useSites) {
      if (!this.available(site)) continue;
      const d=Math.hypot(p.x-site.x,p.z-site.z);
      if (d<distance) {best=site;distance=d;}
    }
    return best;
  }
}
