export const RESOURCE_NAMES = {
  scrap:'废铁', timber:'木料', stone:'石料', fiber:'纤维', rubber:'橡胶',
  chemicals:'化学品', rawWater:'原水', saltWater:'海水', water:'饮水', food:'口粮', parts:'零件', gas:'燃料', ammo:'弹药',
};
export const RECIPES = {
  purify: { name:'煮沸净水', cost:{rawWater:3,timber:1}, output:{water:3}, station:'camp' },
  distill: { name:'蒸馏海水', cost:{saltWater:3,timber:2}, output:{water:2}, station:'bench' },
  bandage: { name:'制作绷带并包扎', cost:{fiber:3,water:1}, heal:30, station:'camp' },
  ammo: { name:'复装步枪弹药', cost:{scrap:5,chemicals:1}, output:{ammo:12}, station:'bench' },
  parts: { name:'加工维修零件', cost:{scrap:8,rubber:1}, output:{parts:1}, station:'bench' },
  material: { name:'回收木构件中的金属连接件', cost:{timber:5}, output:{scrap:2}, station:'camp' },
  meal: { name:'加工野外口粮', cost:{fiber:3,water:1,timber:1}, output:{food:2}, station:'camp' },
};

export function withdraw(stock, key, amount) {
  const taken=Math.min(Math.max(0,stock?.[key]||0),Math.max(0,amount));
  if (stock) stock[key]=(stock[key]||0)-taken;
  return taken;
}

export function produceRemote(buildings) {
  for (const b of buildings) if(b.type==='collector'&&b.hp>0) {
    b.stock ||= {}; b.stock.water=Math.min(12,(b.stock.water||0)+4);
  }
  for (const b of buildings) if(b.type==='farm'&&b.hp>0) {
    b.stock ||= {};
    if((b.stock.food||0)>=12)continue;
    const source=buildings.find(c=>c.type==='collector'&&c.hp>0&&(c.stock?.water||0)>0&&Math.hypot((c.i-b.i)*2,(c.j-b.j)*2)<12);
    if(source){source.stock.water--;b.stock.food=Math.min(12,(b.stock.food||0)+3);}
  }
}

function rollForRegion(type,day) {
  let hash=2166136261;
  for(const c of `${type}:${day}`){hash^=c.charCodeAt(0);hash=Math.imul(hash,16777619);}
  // Avalanche the sequential day suffix so deterministic days do not form
  // long, visibly clustered raid streaks for the same settlement.
  hash^=hash>>>16;hash=Math.imul(hash,0x7feb352d);
  hash^=hash>>>15;hash=Math.imul(hash,0x846ca68b);hash^=hash>>>16;
  return (hash>>>0)/4294967296;
}

function settleRemoteDay(region,type,day,residents) {
  const buildings=region.buildings||[],settlement=region.settlement ||= {raids:0,lastRaidDay:0,lastReport:"据点尚未遭遇袭击"};
  produceRemote(buildings);
  const need=Math.ceil(residents.length/2);let shortFood=need,shortWater=need;
  for(const key of ["food","water"]) {
    let left=need;
    for(const b of buildings)if(b.hp>0)left-=withdraw(b.stock,key,left);
    if(key==="food")shortFood=left;else shortWater=left;
  }
  const walls=buildings.filter(b=>b.hp>0&&b.type==="wall").length,
    turrets=buildings.filter(b=>b.hp>0&&b.type==="turret").length,
    spikes=buildings.filter(b=>b.hp>0&&b.type==="spike").length,
    defense=Math.min(.55,walls*.045+turrets*.13+spikes*.025),
    raided=rollForRegion(type,day)<Math.max(.035,.28-defense);
  let raidDamage=false,defended=false;
  if(raided) {
    settlement.raids++;
    const ammoBoxes=buildings.filter(b=>b.hp>0&&b.type==="stock"&&(b.stock?.ammo||0)>0);
    let ammo=0;for(const box of ammoBoxes)ammo+=withdraw(box.stock,"ammo",Math.min(box.stock.ammo,turrets*4));
    defended=turrets>0&&ammo>=turrets*2;
    if(!defended) {
      const target=buildings.find(b=>b.hp>0&&b.type==="wall")||buildings.find(b=>b.hp>0);
      if(target)target.hp=Math.max(0,target.hp-(walls?28:18));
      const loot=buildings.find(b=>b.hp>0&&b.type==="stock");
      if(loot)for(const key of ["food","water"])withdraw(loot.stock,key,2);
      raidDamage=true;
    }
    settlement.lastRaidDay=day;
    settlement.lastReport=defended?`第${day}天：据点抵御袭击，消耗弹药${ammo}发`:`第${day}天：据点遭袭，设施受损，队员损失生命`;
  } else settlement.lastReport=`第${day}天：据点供给稳定，防御值${Math.round(defense*100)}%`;
  for(const actor of residents) {
    const harm=(shortFood+shortWater)*8;
    actor.hp=Math.max(0,Math.min(actor.maxHp,actor.hp+(harm?-harm:5)-(raidDamage?12:0)));
  }
  region.buildings=buildings.filter(building=>building.hp>0);
  return {shortFood,shortWater,raided,defended,defense};
}

export class SurvivalSystem {
  constructor(game, saved={}) {
    this.game=game;
    this.state={hungerDays:0,thirstDays:0,fatigue:0,stamina:100,settledDay:0,lastReport:'暂无每日结算',...saved};
  }

  hasStation(type) {
    const g=this.game,p=g.player.pos;
    if(type==='camp'&&Math.hypot(p.x-g.campPos.x,p.z-g.campPos.z)<10)return true;
    return g.buildings.some(b=>b.hp>0&&b.type==='bench'&&Math.hypot(p.x-b.x,p.z-b.z)<7);
  }

  craft(id) {
    const g=this.game,recipe=RECIPES[id];
    if(!recipe||g.driving||!this.hasStation(recipe.station)){g.toast('需要靠近营地或对应工作台并下车操作');return false;}
    if(g.enemies.list.some(e=>!e.dead&&!e.neutral&&Math.hypot(e.mesh.position.x-g.player.pos.x,e.mesh.position.z-g.player.pos.z)<10)) {g.toast('附近有威胁，先确保作业安全');return false;}
    if(Object.entries(recipe.cost).some(([k,n])=>(g.res[k]||0)<n)){g.toast('材料不足，先搜集并检查配方');return false;}
    if(recipe.heal&&g.player.hp>=g.player.maxHp){g.toast('目前无需包扎');return false;}
    for(const [key,n] of Object.entries(recipe.cost))g.res[key]-=n;
    for(const [key,n] of Object.entries(recipe.output||{})) {
      if(key==='ammo')g.player.reserve+=n;else g.res[key]=(g.res[key]||0)+n;
    }
    if(recipe.heal)g.player.hp=Math.min(g.player.maxHp,g.player.hp+recipe.heal);
    g.toast(`已完成：${recipe.name}`);g.saveRun();return true;
  }

  update(dt) {
    const g=this.game,s=this.state;
    const sprint=!g.driving&&g.player.speedNow>8;
    const ceiling=100-s.fatigue*.5;
    s.stamina=Math.max(0,Math.min(ceiling,s.stamina+(sprint?-13:g.resting?20:s.fatigue>70?4:8)*dt));
    if(s.stamina<=0)s.exhausted=true;
    if(s.stamina>=30)s.exhausted=false;
    if(g.resting)s.fatigue=Math.max(0,s.fatigue-dt*.06);
  }

  settleDay() {
    const g=this.game,s=this.state;
    if(s.settledDay>=g.day)return false;
    s.settledDay=g.day;
    const crew=g.survivors.list.filter(a=>a.state!=='lost'&&[g.stageType,'convoy'].includes(a.region));
    const need=Math.max(1,Math.ceil((crew.length+1)/2));
    const missing={};
    for(const key of ['food','water']) {
      let remaining=need-withdraw(g.res,key,need);
      for(const b of g.buildings) if(b.hp>0&&remaining>0)remaining-=withdraw(b.stock,key,remaining);
      missing[key]=remaining;
    }
    s.hungerDays=missing.food?s.hungerDays+1:0;
    s.thirstDays=missing.water?s.thirstDays+1:0;
    const beds=g.buildings.filter(b=>b.type==='bed'&&b.hp>0).length;
    s.fatigue=Math.max(0,Math.min(100,s.fatigue+(beds>=Math.ceil((crew.length+1)/2)?-15:5)));
    const harm=missing.food*6+missing.water*12;
    if(harm) {
      g.player.damage(harm,g.player.pos);
      for(const actor of crew)g.survivors.damage(actor,harm*.6,"survival");
    } else for(const actor of crew) if(actor.state!=='down')actor.hp=Math.min(actor.maxHp,actor.hp+8);
    // Offscreen bases produce and feed their own residents from local stocks.
    // Never withdraw the player's convoy inventory for a remote settlement.
    for(const [type,region] of Object.entries(g.regions)) {
      if(type===g.stageType)continue;
      region.lastSimulatedDay ??= g.day-1;
      const days=Math.min(60,Math.max(0,g.day-region.lastSimulatedDay));
      for(let day=0;day<days;day++) {
        const residents=g.survivors.list.filter(a=>a.region===type&&!['lost','snatched'].includes(a.state));
        settleRemoteDay(region,type,region.lastSimulatedDay+day+1,residents);
        for(const actor of residents)if(actor.hp<=0)g.survivors.lose(actor);
      }
      region.lastSimulatedDay=g.day;
    }
    for(const party of Object.values(g.factions.state)) {
      party.supplyDay ??= g.day-1;
      if(g.day-party.supplyDay>=3&&party.rep>-40) {
        party.stock.food=Math.min(12,party.stock.food+4);
        party.stock.water=Math.min(12,party.stock.water+4);
        party.stock.ammo=Math.min(60,party.stock.ammo+18);
        party.stock.gas=Math.min(4,party.stock.gas+1);
        party.supplyDay=g.day;
      }
    }
    s.lastReport=`第${g.day}天：口粮/饮水各需${need}，缺口${missing.food}/${missing.water}；疲劳${Math.round(s.fatigue)}；远方据点已按本地库存结算`;
    if(harm)g.ui.alert(s.lastReport);else g.toast(s.lastReport);
    return true;
  }
}
