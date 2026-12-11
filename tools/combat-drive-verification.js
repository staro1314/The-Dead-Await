import {commandCrew,navigation} from '/src/expedition-controls.js';
const frame=document.querySelector('#frame'),button=document.querySelector('#run'),out=document.querySelector('#result');
const ready=setInterval(()=>{if(frame.contentWindow.__lnc?.combat){clearInterval(ready);button.disabled=false;out.textContent='就绪：验证直接调用实际游戏对象，独立场景不写入旅程存档。';}},200);
button.onclick=async()=>{
 button.disabled=true;out.textContent='';
 const app=frame.contentWindow.__lnc,g=app.game;
 const check=(name,ok)=>{out.textContent+=(ok?'✓ ':'✗ ')+name+'\n';if(!ok)throw Error(name);};
 const tick=(seconds,step)=>{for(let t=0;t<seconds;t+=.02){g.time+=.02;step(.02);}};
 try{
 g.startRun('lis');g.saveRun=()=>false;g.paused=true;g.enemies.clear();
 check('新旅程白昼至少60分钟',g.timeLeft>=3600);
 commandCrew(g,'follow');check('全队集合命令生效',g.survivors.list.every(s=>s.order==='follow'));
 commandCrew(g,'hold');check('全队原地警戒命令生效',g.survivors.list.every(s=>s.state==='hold'));
 const totalAmmo=g.player.reserve+g.survivors.list.reduce((n,s)=>n+s.reserve,0);
 g.survivors.list[0].reserve=0;const beforeSupply=g.player.reserve+g.survivors.list.reduce((n,s)=>n+s.reserve,0);
 commandCrew(g,'resupply');check('分配弹药不凭空产生弹药',g.player.reserve+g.survivors.list.reduce((n,s)=>n+s.reserve,0)===beforeSupply);
 g.destination='gas';check('目的地导航显示名称和有限距离',navigation(g).name==='加油站'&&Number.isFinite(navigation(g).distance));
 const spot=g.world.findSpot(12,30,4);if(!spot)throw Error('缺少可用验证场地');
 g.player.teleport(spot.x,spot.z);g.player.hp=100;
 for(const s of g.survivors.list){s.state='wagon';s.mesh.visible=false;}
 const enemy=g.enemies.spawn('walker',spot.x,spot.z+1,false);enemy.mesh.rotation.y=Math.PI;
 const hp=g.player.hp;g.enemies.commitStrike(enemy,'player',g.player,10);tick(1,dt=>g.enemies.update(dt));
 check('普通丧尸在可见攻击帧造成玩家伤害',g.player.hp<hp);
 const walker=g.enemies.spawn('walker',spot.x+4,spot.z,false);g.damageEnemy(walker,1,'hit','head');
 check('普通丧尸爆头立即死亡（不依赖伤害数值或照明）',walker.dead);
 g.enemies.clear(); // The prior melee actor must not intercept the next shot.
 const shotTarget=g.enemies.spawn('walker',spot.x,spot.z+6,false),p=g.player;
 const head=shotTarget.mesh.position.clone();head.y+=shotTarget.hitBox[2]*shotTarget.mesh.scale.x;
 app.camera.position.copy(head);app.camera.position.z-=4;app.camera.lookAt(head);app.camera.updateMatrixWorld(true);
 p.camDir.copy(head).sub(p.eye).normalize();p.spread=0;p.fireCd=0;p.ammo=30;
 g.playerShoot();check('步枪射线命中头部并消耗一发子弹完成击杀',shotTarget.dead&&p.ammo===29);
 const brute=g.enemies.spawn('brute',spot.x+8,spot.z,false);g.damageEnemy(brute,81.6,'hit','head');
 check('重型变异体爆头受伤但不会普通怪式秒杀',!brute.dead&&brute.hp<brute.maxHp);
 g.enemies.clear();
 const s=g.survivors.list[0];s.state='camp';s.region=g.stageType;s.mesh.visible=true;s.mesh.position.set(spot.x,g.world.height(spot.x,spot.z),spot.z);
 const threat=g.enemies.spawn('walker',spot.x,spot.z+6,false);const target=g.enemies.chooseHumanTarget(threat);
 check('怪物会选择未变异活人作为攻击目标',!!target);
 const before=threat.hp;s.shotCd=0;g.survivors.update(.02);
 check('队友发现怪物后主动开枪并造成实际伤害',threat.hp<before&&s.ammo===29);
 s.ammo=0;s.reserve=30;s.reloadT=0;tick(1.6,dt=>g.survivors.defend(s,{enemy:threat,distance:6},dt));
 check('队友耗尽弹匣后完成有限备弹装填',s.ammo>0&&s.reserve===0);
 g.survivors.damage(s,100);check('队友受伤倒地',s.state==='down');g.survivors.revive(s);check('队友可以救援恢复',s.hp>0&&s.state==='return');
 g.enemies.clear();
 const v=g.vehicle;check('卡车、皮卡、面包车均已生成',v.fleet.length===3);
 const cab=v.cab();g.player.teleport(cab.x,cab.z);check('玩家可进入驾驶状态',v.board());
 check('队友分配车辆司机',!!v.escort?.driver&&v.escort.driver.state==='driver');
 check('乘车队友不会被隔空掳走',g.survivors.snatch(v.active.bodies[0],1000)===null);
 const origin={...v.active.bodies[0]};g.setKey('KeyW',true);
 tick(3,dt=>v.update(dt));g.setKey('KeyW',false);
 const travelled=Math.hypot(v.active.bodies[0].x-origin.x,v.active.bodies[0].z-origin.z);
 check('出生点上车正常起步行驶超过五米（实际 '+travelled.toFixed(2)+' 米）',travelled>5);
 const b=v.active.bodies[0],angle=g.world.roadA;b.x=-Math.sin(angle)*58.9;b.z=-Math.cos(angle)*58.9;b.yaw=angle;b.y=g.world.height(b.x,b.z);v.speed=8;v.active.speed=8;g.setKey('KeyW',true);
 v.update(.1);check('驶过旧地图边界触发延续驾驶',!!v.pendingTransition);
 const transit=v.pendingTransition,oldStage=g.stageType;g.continueRoad(transit);
 check('跨区后仍在驾驶且油量保留',g.driving&&g.stageType!==oldStage&&Math.abs(g.vehicle.tank-transit.tank)<.01);
 check('到达所选目的地并清除旧导航',g.stageType==='gas'&&!g.destination);
 check('跨区保留前进输入和司机队伍',g.key('KeyW')&&!!g.vehicle.escort?.driver);
 for(let n=0;n<3;n++){
 const vehicle=g.vehicle,body=vehicle.active.bodies[0],yaw=body.yaw;
 body.x=-Math.sin(yaw)*58.9;body.z=-Math.cos(yaw)*58.9;body.y=g.world.height(body.x,body.z);vehicle.speed=8;vehicle.active.speed=8;
 vehicle.update(.1);const next=vehicle.pendingTransition;
 check('连续驾驶第 '+(n+2)+' 次到达区域边界',!!next);
 g.continueRoad(next);check('连续驾驶第 '+(n+2)+' 次保留驾驶与队友',g.driving&&g.key('KeyW')&&!!g.vehicle.escort?.driver);
 }
 g.setKey('KeyW',false);g.vehicle.speed=0;g.vehicle.active.speed=0;
 out.textContent+='全部验证完成。\n';
 }catch(e){out.textContent+='失败：'+e.stack;}finally{g.paused=true;button.disabled=false;}
};
