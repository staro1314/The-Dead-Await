import { renderRegionMap, renderCrafting } from "./environment-panel.js";
import { STAGE_TYPES } from './world.js';

// Commands belong to game state, so keyboard and visible buttons use one path.
export function commandCrew(game, command) {
  if (command === 'resupply') {
    let rounds = 0;
    for (const actor of game.survivors.list) {
      if (actor.state === 'lost' || ![game.stageType,'convoy'].includes(actor.region)) continue;
      const amount=Math.min(Math.max(0,60-actor.reserve),game.player.reserve);
      actor.reserve+=amount;game.player.reserve-=amount;rounds+=amount;
    }
    game.toast(`已从随身备弹分配 ${rounds} 发给队友`);
    return rounds;
  }
  let count = 0;
  for (const actor of game.survivors.list) {
    if (actor.region !== game.stageType || ['lost','down','snatched','driver','wagon'].includes(actor.state)) continue;
    actor.order = command;
    actor.state = command === 'hold' ? 'hold' : 'follow';
    actor.tgt = command === 'hold' ? null : {x:game.player.pos.x,z:game.player.pos.z};
    count++;
  }
  game.crewOrder = command;
  game.toast(`${command === 'hold' ? '原地警戒' : command === 'board' ? '向车辆集合' : '跟随集合'}：${count} 名队友响应${game.driving ? '，停车等待队友接近' : ''}`);
  return count;
}

export function navigation(game) {
  const position = game.driving ? game.vehicle.active.bodies[0] : game.player.pos;
  if(game.driving&&game.vehicle.active?.isBoat) {
    const region=game.stageType,target=game.destination;
    let x,z,name=STAGE_TYPES[target]?.name||"本地巡航";
    if(region==="river") {x=game.vehicle.speed<0?32.9:40.5;z=-17.4;}
    else if(region==="harbor") {x=target==="river"?33.8:51;z=21;}
    else {x=33.7;z=20;}
    const distance=Math.hypot(x-position.x,z-position.z),heading=Math.atan2(-(x-position.x),-(z-position.z));
    const angle=Math.atan2(Math.sin(heading-position.yaw),Math.cos(heading-position.yaw));
    return {x,z,distance,angle,name};
  }
  const yaw = game.world.roadA;
  const x = -Math.sin(yaw)*58, z = -Math.cos(yaw)*58;
  const distance = Math.hypot(x-position.x,z-position.z);
  const heading = Math.atan2(-(x-position.x),-(z-position.z));
  const facing = game.driving ? position.yaw : game.player.yaw-Math.PI;
  const angle = Math.atan2(Math.sin(heading-facing),Math.cos(heading-facing));
  return {x,z,distance,angle,name:STAGE_TYPES[game.destination]?.name};
}

export function renderExpeditionBrief(game, host) {
  let panel = host.querySelector('#expedition-brief');
  if (!panel) {
    panel = document.createElement('section');panel.id='expedition-brief';host.prepend(panel);
  }
  panel.replaceChildren();
  const heading=document.createElement('h3');heading.textContent='出发准备 · 队伍与补给';panel.append(heading);
  const people=1+game.survivors.list.filter(s=>s.state!=='lost'&&[game.stageType,'convoy'].includes(s.region)).length;
  const need=Math.max(1,Math.ceil(people/2));
  const summary=document.createElement('p');summary.textContent=`随行 ${people} 人 · 每日口粮/饮水各需 ${need} · 现有口粮 ${game.res.food} / 饮水 ${game.res.water} · 当前油箱 ${game.vehicle.tank.toFixed(1)} L`;
  panel.append(summary);
  renderRegionMap(game,panel);
  const actions=document.createElement('div');actions.className='crew-actions';
  for(const [command,label] of [['follow','T 跟随集合'],['hold','原地警戒'],['board','向车辆集合'],['resupply','分配随身备弹']]) {
    const button=document.createElement('button');button.textContent=label;button.onclick=()=>{commandCrew(game,command);renderExpeditionBrief(game,host);};actions.append(button);
  }
  panel.append(actions);
  renderCrafting(game,panel);
  const report=document.createElement('p');report.textContent=game.survival.state.lastReport;panel.append(report);
  const list=document.createElement('p');list.textContent=game.survivors.list.filter(s=>s.state!=='lost').map(s=>`${s.def.name}：生命 ${Math.ceil(s.hp)} · 弹药 ${s.ammo}+${s.reserve} · ${s.state==='down'?'等待救援':s.state==='driver'?'驾驶跟车':s.state==='wagon'?'已乘车':s.region===game.stageType?'本区待命':'留守其他据点'}`).join(' / ');panel.append(list);
  const advice=document.createElement('p');advice.textContent='选择目的地后不会瞬移：集合、上车，沿导航驶出本区。按空格制动；油箱不足时停车按 R 加油。留在其他区域的人不会自动传送到车上。';panel.append(advice);
}
