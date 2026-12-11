import { USE_RULES } from './environment-use.js';
import { RECIPES, RESOURCE_NAMES } from './survival-system.js';

function paragraph(parent, text) {
  const node=document.createElement('p');node.textContent=text;parent.append(node);return node;
}
export function renderCrafting(game, parent) {
  const section=document.createElement('section');section.className='crafting-list';
  const heading=document.createElement('h3');heading.textContent='营地与工作台制作';section.append(heading);
  for(const [id,recipe] of Object.entries(RECIPES)) {
    const button=document.createElement('button');
    const cost=Object.entries(recipe.cost).map(([k,n])=>`${RESOURCE_NAMES[k]} ${n}`).join(' + ');
    button.textContent=`${recipe.name} · ${cost} · ${recipe.station==='bench'?'工作台':'营地/工作台'}`;
    button.disabled=!game.survival.hasStation(recipe.station)||Object.entries(recipe.cost).some(([k,n])=>(game.res[k]||0)<n);
    button.onclick=()=>{game.survival.craft(id);section.remove();renderCrafting(game,parent);parent.querySelector("[data-inventory]")?.replaceChildren(document.createTextNode(inventoryText(game)));};
    section.append(button);
  }
  parent.append(section);
}

function inventoryText(game) { return Object.entries(RESOURCE_NAMES).map(([key,name])=>`${name} ${key==='ammo'?game.player.reserve:game.res[key]||0}`).join(' · '); }

export function createEnvironmentPanel(game, site, close) {
  const overlay=document.createElement('div');overlay.id='environment-screen';overlay.className='environment-screen';
  const panel=document.createElement('article');overlay.append(panel);
  const title=document.createElement('h2');title.textContent=site?`环境利用 · ${USE_RULES[site.kind].name}`:'物资与野外作业';panel.append(title);
  paragraph(panel,'X 检视准星物件；E 操作身边物件。采集与拆解在恢复游戏后进行，移动或受伤会取消。');
  paragraph(panel,inventoryText(game)).dataset.inventory="true";
  if(site) {
    const rule=USE_RULES[site.kind];
    paragraph(panel,`预计 ${rule.work} 秒；${Object.entries(rule.yield).map(([k,n])=>`${RESOURCE_NAMES[k]} +${n}`).join(' / ')}`);
    paragraph(panel,rule.removable?'拆解后实体与碰撞都会移除，不能重复取得。':rule.renewable?`采集点每 ${rule.renewable} 天恢复。`:'结构保留作掩体、通道或庇护，仅回收一次可利用物资。');
    const gather=document.createElement('button');gather.textContent=game.worldUse.available(site)?rule.removable?'开始拆解':'开始采集':'已耗尽';gather.disabled=!game.worldUse.available(site);
    if(site.ownedBuilding)gather.textContent='拆回设施 · 回收库存与部分材料';
    gather.onclick=()=>{close();game.worldUse.start(site);};panel.append(gather);
    if(site.ownedBuilding?.type==='stock')for(const [direction,label] of [['deposit','存入随身物资'],['withdraw','取回箱内物资']]) {
      const transfer=document.createElement('button');transfer.textContent=label;
      transfer.onclick=()=>{game.worldUse.transferBuilding(site,direction);panel.querySelector('[data-inventory]')?.replaceChildren(document.createTextNode(inventoryText(game)));};panel.append(transfer);
    }
    if(['wood','metal','rubber'].includes(site.kind)) {
      const move=document.createElement('button');move.textContent='搬到面前空地 · 不拆解';move.onclick=()=>{close();game.worldUse.start(site,'move');};panel.append(move);
    }
  }
  renderCrafting(game,panel);
  paragraph(panel,game.survival.state.lastReport);
  const back=document.createElement('button');back.textContent='返回游戏 · Esc';back.onclick=close;panel.append(back);
  return overlay;
}

export function renderRegionMap(game, parent) {
  const map=document.createElement('canvas');map.width=map.height=300;map.className='region-map';
  map.setAttribute('aria-label','本区域地图：道路、资源、建筑、车辆与队友');
  const c=map.getContext('2d'),scale=2,center=150;
  c.fillStyle='#111d1a';c.fillRect(0,0,300,300);
  c.strokeStyle='#475248';c.lineWidth=11;c.beginPath();
  c.moveTo(center-Math.sin(game.world.roadA)*140,center-Math.cos(game.world.roadA)*140);
  c.lineTo(center+Math.sin(game.world.roadA)*140,center+Math.cos(game.world.roadA)*140);c.stroke();
  const dot=(x,z,color,r=2)=>{c.fillStyle=color;c.beginPath();c.arc(center+x*scale,center+z*scale,r,0,Math.PI*2);c.fill();};
  for(const site of game.world.useSites)if(game.worldUse.available(site))dot(site.x,site.z,'#6e8752');
  for(const b of game.buildings)dot(b.x,b.z,'#ccaa59',3);
  for(const p of game.pickups)dot(p.x,p.z,'#78bccc',2);
  for(const v of game.vehicle.fleet) {
    const b=v.bodies[0];dot(b.x,b.z,'#fff5bd',4);
    c.strokeStyle='#aec8dd';c.lineWidth=1;c.beginPath();c.moveTo(center+b.x*scale,center+b.z*scale);
    for(const node of v.navigation?.path||[])c.lineTo(center+node.x*scale,center+node.z*scale);c.stroke();
  }
  for(const actor of game.survivors.list)if(actor.region===game.stageType&&actor.mesh.visible)dot(actor.mesh.position.x,actor.mesh.position.z,'#b1dfb0',3);
  dot(game.player.pos.x,game.player.pos.z,'#fff',5);
  c.fillStyle='#e3e2d2';c.font='12px sans-serif';c.fillText('北 ↑  白:玩家/车辆  绿:环境  蓝:物资',12,18);
  parent.append(map);
}
