import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

// Authored, fully volumetric Lis costume. Coordinates are metres in the
// Rocketbox bind pose; every vertex is bound to that same animated skeleton.
// Reference imagery supplies albedo only; head silhouette, facial relief, hair
// and armour remain skinned three-dimensional surfaces from every camera angle.
const referenceAlbedo=new THREE.TextureLoader().load('/assets/portraits/lis-reference.png');
referenceAlbedo.colorSpace=THREE.SRGBColorSpace;
referenceAlbedo.anisotropy=8;
export function createLisAppearance(avatar, parent) {
  avatar.updateMatrixWorld(true);
  const source=avatar.getObjectsByProperty('isSkinnedMesh',true)[0];
  if(!source)throw new Error('Lis requires the human skeleton');
  const bones=[...source.skeleton.bones],index=new Map(bones.map((b,i)=>[b.name,i]));
  const bone=(n)=>index.get(n.startsWith('Bip01')?n:`Bip01_${n}`);
  const materials=[
    new THREE.MeshStandardMaterial({name:'Lis porcelain skin',color:0xeac0b5,roughness:.74}),
    new THREE.MeshStandardMaterial({name:'Lis plum silk',color:0x2d1d42,roughness:.78}),
    new THREE.MeshStandardMaterial({name:'Lis silver enamel',color:0xd8cfdd,metalness:.52,roughness:.32}),
    new THREE.MeshStandardMaterial({name:'Lis engraved gold',color:0xd7ac60,metalness:.72,roughness:.28}),
    new THREE.MeshPhysicalMaterial({name:'Lis violet hair',color:0xffffff,roughness:.46,metalness:.02,anisotropy:.7,sheen:.7,sheenColor:0x8e5ba9,sheenRoughness:.55,side:THREE.DoubleSide}),
    new THREE.MeshPhysicalMaterial({name:'Lis rose hair highlights',color:0xffffff,roughness:.48,anisotropy:.7,sheen:.7,sheenColor:0xc68fb6,sheenRoughness:.55,side:THREE.DoubleSide}),
    new THREE.MeshStandardMaterial({name:'Lis ivory eye',color:0xfff6ed,roughness:.25}),
    null, // Reserved material slot: replaced by the anatomical eye surface.
    null,
    null,
    new THREE.MeshStandardMaterial({name:'Lis turquoise crystal',color:0x66d6d2,metalness:.42,roughness:.18,emissive:0x123a36,emissiveIntensity:.2}),
    new THREE.MeshStandardMaterial({name:'Lis leather',color:0x292332,roughness:.83}),
    new THREE.MeshStandardMaterial({name:'Lis reference calibrated face',map:referenceAlbedo,color:0xffffff,roughness:.83})
  ];
  // Fine strands are shaded along each swept lock's own UVs. Using local
  // strand coordinates prevents stretched facial/ornament pixels in the hair.
  for(const material of [materials[4],materials[5]]) {
    material.onBeforeCompile=shader=>{
      shader.vertexShader='attribute vec2 fiberUv; varying vec2 vFiberUv;\n'+shader.vertexShader;
      shader.vertexShader=shader.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nvFiberUv=fiberUv;');
      shader.fragmentShader='varying vec2 vFiberUv;\n'+shader.fragmentShader;
      shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
        float strand=pow(.5+.5*sin(vFiberUv.x*780.+sin(vFiberUv.y*29.)*.9),8.);
        float fine=.5+.5*sin(vFiberUv.x*2137.+vFiberUv.y*2.);
        vec3 root=vec3(.037,.008,.07),tip=vec3(.29,.085,.22);
        vec3 tint=mix(root,tip,smoothstep(.0,.95,vFiberUv.y));
        diffuseColor.rgb*=tint*(.8+strand*.36+fine*.08);`);
    };
    material.customProgramCacheKey=()=> 'lis-strand-shading-v2';
  }
  const bodyMaterial=(Array.isArray(source.material)?source.material:[source.material]).find(m=>/body/i.test(m.name));
  const handMaterial=bodyMaterial.clone();handMaterial.name='Lis anatomical hands';handMaterial.color.set(0xfff6f0);handMaterial.roughness=.72;materials.push(handMaterial);
  materials[1].normalMap=bodyMaterial.normalMap;materials[11].normalMap=bodyMaterial.normalMap;
  const eyeMaterial=(Array.isArray(source.material)?source.material:[source.material]).find(m=>/head/i.test(m.name)).clone();eyeMaterial.name='Lis cornea and emerald iris';eyeMaterial.roughness=.17;
  eyeMaterial.onBeforeCompile=shader=>{shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
    float iris=smoothstep(.025,.12,diffuseColor.r-diffuseColor.b)*(1.-smoothstep(.5,.75,diffuseColor.r));
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(diffuseColor.r*.55,diffuseColor.r*.95,diffuseColor.b*.7),iris);`);};
  eyeMaterial.customProgramCacheKey=()=> 'lis-anatomical-eye-v2';materials.push(eyeMaterial);
  materials[12].onBeforeCompile=shader=>{
    shader.uniforms.anatomyMap={value:(Array.isArray(source.material)?source.material:[source.material]).find(m=>/head/i.test(m.name)).map};
    shader.vertexShader='attribute vec2 anatomyUv; varying vec2 vAnatomyUv; varying vec3 vFaceBind;\n'+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nvAnatomyUv=anatomyUv;vFaceBind=position;');
    shader.fragmentShader='uniform sampler2D anatomyMap; varying vec2 vAnatomyUv; varying vec3 vFaceBind;\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      vec2 l=(vAnatomyUv-vec2(.425,.714))/vec2(.039,.025),r=(vAnatomyUv-vec2(.57,.714))/vec2(.039,.025);
      float lid=max(1.-smoothstep(.75,1.4,length(l)),1.-smoothstep(.75,1.4,length(r)));
      vec3 original=texture2D(anatomyMap,vAnatomyUv).rgb;
      float side=max(smoothstep(.044,.067,abs(vFaceBind.x))*(1.-smoothstep(1.6,1.66,vFaceBind.y)),(1.-smoothstep(.005,.03,vFaceBind.z)));
      diffuseColor.rgb=mix(diffuseColor.rgb,original,max(lid,side));`);
  };
  materials[12].customProgramCacheKey=()=> 'lis-eyelid-calibration-v1';
  // A continuous material inset avoids coplanar panel triangles and stair-step
  // boundaries; its position is evaluated in bind space and deforms with skin.
  materials[1].onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 vGarmentBind;\n'+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvGarmentBind=position;');
    shader.fragmentShader='varying vec3 vGarmentBind;\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      float y=(vGarmentBind.y-1.29)/.145,width=.057*pow(clamp(y,0.,1.),.42);
      float inset=(1.-smoothstep(width-.0006,width+.0006,abs(vGarmentBind.x)))*step(0.,y)*step(y,1.)*step(.01,vGarmentBind.z);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.68,.62,.72),inset);
      float waist=smoothstep(.968,.97,vGarmentBind.y)*(1.-smoothstep(.98,.982,vGarmentBind.y));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.5,.3,.095),waist);`);
  };
  materials[1].customProgramCacheKey=()=> 'lis-seamless-bodice-v1';
  const parts=materials.map(()=>[]),sway=[];
  const anatomy={triangles:0,handTriangles:0,blendedVertices:0};
  const bindSurface=source.geometry.clone().applyMatrix4(new THREE.Matrix4().copy(parent.matrixWorld).invert().multiply(source.matrixWorld));
  const bindCells=new Map(),bindPos=bindSurface.attributes.position;
  for(let i=0;i<bindPos.count;i++){const key=[bindPos.getX(i),bindPos.getY(i),bindPos.getZ(i)].map(v=>Math.floor(v/.05)).join(',');if(!bindCells.has(key))bindCells.set(key,[]);bindCells.get(key).push(i);}
  function surfaceWeights(p){
    const base=[p.x,p.y,p.z].map(v=>Math.floor(v/.05));let nearest=-1,distance=Infinity;
    for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++)for(const i of bindCells.get([base[0]+x,base[1]+y,base[2]+z].join(','))||[]){const d=(p.x-bindPos.getX(i))**2+(p.y-bindPos.getY(i))**2+(p.z-bindPos.getZ(i))**2;if(d<distance){distance=d;nearest=i;}}
    if(nearest<0)return null;const result=[];for(let j=0;j<4;j++){const w=bindSurface.attributes.skinWeight.array[nearest*4+j];if(w>0)result.push([bindSurface.attributes.skinIndex.array[nearest*4+j],w]);}return result;
  }
  function weights(names){return names.map(([name,w])=>[typeof name==='number'?name:bone(name),w]);}
  function add(geo,mat,skin){
    if(geo.index){const indexed=geo;geo=indexed.toNonIndexed();indexed.dispose();}
    if(skin===torso&&mat===3){const a=geo.attributes.position;for(let i=0;i<a.count;i++)if(a.getZ(i)>0)a.setZ(i,torsoSurface(a.getX(i),a.getY(i))+.003);}
    if(mat===4||mat===5)geo.translate(0,.03,0);
    if((mat===3||mat===6)&&skin==='Head')geo.translate(0,.03,-.04);
    if(skin==='Neck'&&(mat===2||mat===3)){const a=geo.attributes.position;for(let i=0;i<a.count;i++){const t=THREE.MathUtils.clamp((a.getY(i)-1.435)/.065,0,1);a.setZ(i,a.getZ(i)+.015*(1-t)-.025*t);}}
    geo.deleteAttribute('tangent');
    const fiber=geo.attributes.uv?geo.attributes.uv.clone():new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count*2),2);
    geo.setAttribute('fiberUv',fiber);
    if(!geo.attributes.anatomyUv)geo.setAttribute('anatomyUv',fiber.clone());
    const uv=new Float32Array(geo.attributes.position.count*2);
    for(let i=0;i<geo.attributes.position.count;i++){const a=geo.attributes.position,x=a.getX(i),y=a.getY(i);
      if(mat===12){uv[i*2]=(415+x*1050)/831;uv[i*2+1]=1-(235-(y-1.65)*948)/559;}
      else if(mat===4||mat===5){uv[i*2]=(264+5*Math.sin(x*74))/831;uv[i*2+1]=1-(204+(1.74-y)*230)/559;}
      else if(mat===1){uv[i*2]=(345+12*Math.sin(x*60))/831;uv[i*2+1]=1-(411+(1.35-y)*28)/559;}
    }
    geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    const count=geo.attributes.position.count,ids=new Uint16Array(count*4),ws=new Float32Array(count*4);
    for(let v=0;v<count;v++){
      const p=new THREE.Vector3().fromBufferAttribute(geo.attributes.position,v);
      const fitted=skin!=='Head'&&(mat===1||mat===2||mat===3||mat===10||mat===11)?surfaceWeights(p):null;
      const influences=fitted||weights(typeof skin==='function'?skin(p):[[skin,1]]);
      influences.forEach(([id,w],j)=>{if(id==null)throw new Error('Missing Lis bind bone');ids[v*4+j]=id;ws[v*4+j]=w;});
    }
    geo.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(ids,4));geo.setAttribute('skinWeight',new THREE.Float32BufferAttribute(ws,4));
    parts[mat].push(geo);
  }
  // Keep the source's continuous, hand-weighted anatomy at wrists, fingers,
  // elbows, knees, ankles and toes. We transform bind vertices into root metres
  // and retain their original four-bone weights instead of rebuilding cylinders.
  function addAnatomy(){
    let original=source.geometry.index?source.geometry.toNonIndexed():source.geometry.clone();
    original.applyMatrix4(new THREE.Matrix4().copy(parent.matrixWorld).invert().multiply(source.matrixWorld));
    // A restrained rest-shape adjustment rounds the young face while keeping
    // eyelids, eyeballs and nasal topology continuous. No separate facial mask.
    const hp=original.attributes.position;
    for(const group of source.geometry.groups)if(group.materialIndex===1)for(let i=group.start;i<group.start+group.count;i++){
      let x=hp.getX(i),y=hp.getY(i),z=hp.getZ(i);
      if(y>1.53&&y<1.71&&z>-.02){
        const jaw=1-.1*Math.exp(-Math.pow((y-1.555)/.026,2));x*=jaw;
        z-=.009*Math.exp(-Math.pow(x/.016,2)-Math.pow((y-1.61)/.023,2));
        for(const sign of [-1,1]){const cx=sign*.034,cy=1.644,w=Math.exp(-Math.pow((x-cx)/.032,4)-Math.pow((y-cy)/.02,4));x+=(x-cx)*.16*w;y+=(y-cy)*.22*w;}
        hp.setXYZ(i,x,y,z);
      }
    }
    const smoothed=mergeVertices(original,1e-5);smoothed.computeVertexNormals();original.dispose();original=smoothed.toNonIndexed();smoothed.dispose();
    const a=original.attributes,sets=new Map();
    const getSet=mat=>{if(!sets.has(mat))sets.set(mat,{position:[],normal:[],uv:[],anatomyUv:[],skinIndex:[],skinWeight:[]});return sets.get(mat);};
    for(const group of source.geometry.groups){
      if(group.materialIndex!==0&&group.materialIndex!==1)continue;
      for(let i=group.start;i<group.start+group.count;i+=3){
        let x=0,y=0;for(let k=0;k<3;k++){x+=a.position.getX(i+k)/3;y+=a.position.getY(i+k)/3;}
        if(group.materialIndex===0&&(y>1.46||(y>.952&&Math.abs(x)<.188)))continue;
        let handWeight=0;
        for(let k=0;k<3;k++)for(let j=0;j<4;j++){const id=a.skinIndex.array[(i+k)*4+j],name=bones[id]?.name||'';if(/Hand|Finger/.test(name))handWeight+=a.skinWeight.array[(i+k)*4+j]/3;}
        const z=(a.position.getZ(i)+a.position.getZ(i+1)+a.position.getZ(i+2))/3;
        let forearm=0;for(let k=0;k<3;k++)for(let j=0;j<4;j++)if(/Forearm/.test(bones[a.skinIndex.array[(i+k)*4+j]]?.name||''))forearm+=a.skinWeight.array[(i+k)*4+j]/3;
        const avgU=(a.uv.getX(i)+a.uv.getX(i+1)+a.uv.getX(i+2))/3,avgV=(a.uv.getY(i)+a.uv.getY(i+1)+a.uv.getY(i+2))/3;
        const isEye=group.materialIndex===1&&avgU>.19&&avgU<.36&&avgV<.18;
        if(group.materialIndex===1&&avgU>.48&&avgV<.35)continue;
        const scalp=group.materialIndex===1&&!isEye&&(y>1.695||(y>1.57&&z<-.055)||(y>1.635&&Math.abs(x)>.052&&z<.008));
        const mat=group.materialIndex===1?(isEye?14:scalp?4:y>1.535&&z>-.018?12:0):handWeight>.15?13:forearm>.4?2:y<.47?11:1,out=getSet(mat);anatomy.triangles++;if(mat===13)anatomy.handTriangles++;
        for(let k=0;k<3;k++){
          const v=i+k;out.position.push(a.position.getX(v),a.position.getY(v),a.position.getZ(v));out.normal.push(a.normal.getX(v),a.normal.getY(v),a.normal.getZ(v));if(mat===12){
            const py=a.position.getY(v),px=a.position.getX(v),landmarks=[[1.53,343],[1.575,306],[1.605,281],[1.644,236],[1.70,158],[1.78,110]];
            let ty=110;for(let k=0;k<landmarks.length-1;k++)if(py<=landmarks[k+1][0]){const [a0,a1]=landmarks[k],[b0,b1]=landmarks[k+1];ty=THREE.MathUtils.lerp(a1,b1,THREE.MathUtils.clamp((py-a0)/(b0-a0),0,1));break;}
            const widthScale=THREE.MathUtils.lerp(720,1000,THREE.MathUtils.smoothstep(py,1.55,1.635));
            out.uv.push((415+px*widthScale)/831,1-ty/559);
          }else out.uv.push(a.uv.getX(v),a.uv.getY(v));
          out.anatomyUv.push(a.uv.getX(v),a.uv.getY(v));
          let active=0;for(let j=0;j<4;j++){out.skinIndex.push(a.skinIndex.array[v*4+j]);const w=a.skinWeight.array[v*4+j];out.skinWeight.push(w);if(w>.01)active++;}if(active>1)anatomy.blendedVertices++;
        }
      }
    }
    for(const [mat,data] of sets){const g=new THREE.BufferGeometry();for(const [name,array] of Object.entries(data)){const n=(name==='uv'||name==='anatomyUv')?2:name==='skinIndex'||name==='skinWeight'?4:3;g.setAttribute(name,name==='skinIndex'?new THREE.Uint16BufferAttribute(array,n):new THREE.Float32BufferAttribute(array,n));}g.setAttribute('fiberUv',g.attributes.uv.clone());if(mat===4){const f=g.attributes.fiberUv;for(let i=0;i<f.count;i++)f.setY(i,.05);}parts[mat].push(g);}
    original.dispose();
  }
  function ellipsoid(center,radii,mat,skin,rotation=null){
    const g=new THREE.SphereGeometry(1,28,20);g.scale(...radii);
    if(rotation)g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rotation)));
    g.translate(...center);add(g,mat,skin);
  }
  function tube(points,radius,mat,skin,segments=32,radial=8){
    const curve=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)));
    const frames=curve.computeFrenetFrames(segments,false),pos=[],indices=[],uv=[];
    for(let i=0;i<=segments;i++){
      const t=i/segments,c=curve.getPointAt(t),r=typeof radius==='function'?radius(t):radius;
      for(let j=0;j<=radial;j++){
        const a=j/radial*Math.PI*2,v=c.clone().addScaledVector(frames.normals[i],Math.cos(a)*r).addScaledVector(frames.binormals[i],Math.sin(a)*r*((mat===4||mat===5)?.3:1));pos.push(...v.toArray());uv.push(j/radial,t);
        if(i<segments&&j<radial){const k=i*(radial+1)+j;indices.push(k,k+1,k+radial+1,k+1,k+radial+2,k+radial+1);}
      }
    }
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setIndex(indices);g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.computeVertexNormals();add(g,mat,skin);
  }
  function loft(rings,mat,skin){
    const p=[],ind=[],n=64;
    const curve=new THREE.CatmullRomCurve3(rings.map(([y,rx,rz,cz=0])=>new THREE.Vector3(rx,y,rz)));
    const offsets=new THREE.CatmullRomCurve3(rings.map(([y,rx,rz,cz=0])=>new THREE.Vector3(0,y,cz)));
    const smoothRings=Array.from({length:rings.length*8},(_,i)=>{const t=i/(rings.length*8-1),v=curve.getPoint(t),o=offsets.getPoint(t);return [v.y,Math.max(.0001,v.x),Math.max(.0001,v.z),o.z];});
    rings=smoothRings;
    for(const [y,rx,rz,cz=0] of rings)for(let k=0;k<=n;k++){const a=k/n*Math.PI*2;p.push(Math.sin(a)*rx,y,Math.cos(a)*rz+cz);}
    for(let j=0;j<rings.length-1;j++)for(let k=0;k<n;k++){const a=j*(n+1)+k;ind.push(a,a+1,a+n+1,a+1,a+n+2,a+n+1);}
    let g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
    if(mat===2&&skin==='Neck'){const a=g.attributes.position;for(let i=0;i<a.count;i++){const x=a.getX(i),y=a.getY(i),z=a.getZ(i);if(z>0&&y>1.455)a.setY(i,y-.027*Math.exp(-Math.pow(x/.038,2))*THREE.MathUtils.clamp((y-1.455)/.04,0,1));}}
    g.setIndex(ind);const unmerged=g;g=mergeVertices(unmerged,1e-5);unmerged.dispose();g.computeVertexNormals();
    add(g,mat,skin);
  }
  function armourPlate(side,skin,lower=false) {
    const n=30,m=20,pos=[],indices=[],edge=[];
    const point=(u,v)=>{
      const x=side*(.091+u*(lower?.185:.173));
      const z=-.044+(v-.5)*(.19-.055*u);
      const y=1.422+(lower?-.028:0)+.026*Math.sin(Math.PI*u)-.045*u*u-.036*Math.pow(2*v-1,2);
      return [x,y,z];
    };
    for(let i=0;i<=n;i++)for(let j=0;j<=m;j++)pos.push(...point(i/n,j/m));
    for(let i=0;i<n;i++)for(let j=0;j<m;j++){const a=i*(m+1)+j;side>0?indices.push(a,a+1,a+m+1,a+1,a+m+2,a+m+1):indices.push(a,a+m+1,a+1,a+1,a+m+1,a+m+2);}
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setIndex(indices);g.computeVertexNormals();
    const back=g.clone();const b=back.attributes.position;for(let i=0;i<b.count;i++)b.setY(i,b.getY(i)-.004);
    back.setIndex(indices.reduce((a,_,i)=>{if(i%3===0)a.push(indices[i],indices[i+2],indices[i+1]);return a;},[]));back.computeVertexNormals();add(g,2,skin);add(back,2,skin);
    const perimeter=[];for(let i=0;i<=n;i++)perimeter.push(point(i/n,0));for(let j=1;j<=m;j++)perimeter.push(point(1,j/m));for(let i=n-1;i>=0;i--)perimeter.push(point(i/n,1));for(let j=m-1;j>=0;j--)perimeter.push(point(0,j/m));
    const wallPositions=[],wallIds=[];for(let i=0;i<perimeter.length;i++){const p=perimeter[i];wallPositions.push(...p,p[0],p[1]-.004,p[2]);const a=i*2,b=((i+1)%perimeter.length)*2;wallIds.push(a,b,a+1,a+1,b,b+1);}
    const wall=new THREE.BufferGeometry();wall.setAttribute('position',new THREE.Float32BufferAttribute(wallPositions,3));wall.setIndex(wallIds);wall.computeVertexNormals();add(wall,2,skin);

    for(let k=0;k<=24;k++)edge.push(point(k/24,1));
    tube(edge,.0028,3,skin,30,7);
    if(!lower){for(let row=0;row<3;row++){const pts=[];for(let k=0;k<=16;k++){const u=.15+row*.19+k*.009,v=.83+.05*Math.sin(k/16*Math.PI*2),p=point(u,v);p[1]+=.0015;pts.push(p);}tube(pts,.0008,3,skin,20,5);}}
  }
  const torsoProfile=[[.91,.125,.075],[.99,.15,.09],[1.08,.113,.073],[1.19,.133,.085],[1.30,.165,.102],[1.39,.155,.075],[1.45,.07,.052]];
  const torsoCurve=new THREE.CatmullRomCurve3(torsoProfile.map(([y,x,z])=>new THREE.Vector3(x,y,z)));
  function torsoSurface(x,y){let lo=0,hi=1;for(let i=0;i<14;i++){const t=(lo+hi)/2;if(torsoCurve.getPoint(t).y<y)lo=t;else hi=t;}const r=torsoCurve.getPoint((lo+hi)/2);return r.z*Math.sqrt(Math.max(.02,1-(x/r.x)**2));}
  function star(x,y,z,r,mat,skin){
    const shape=new THREE.Shape();for(let k=0;k<16;k++){const a=k*Math.PI/8,rr=k%2?r*.3:r,px=Math.sin(a)*rr,py=Math.cos(a)*rr;if(k===0)shape.moveTo(px,py);else shape.lineTo(px,py);}shape.closePath();
    const g=new THREE.ExtrudeGeometry(shape,{depth:.007,bevelEnabled:true,bevelSize:.002,bevelThickness:.002,bevelSegments:2,steps:1});g.translate(x,y,z);if(skin==='Spine2'){const a=g.attributes.position;for(let i=0;i<a.count;i++)a.setZ(i,torsoSurface(a.getX(i),a.getY(i))+.003+(mat===10?.004:0)+a.getZ(i)-z);}add(g,mat,skin);
  }
  const torso=p=>{const t=THREE.MathUtils.clamp((p.y-1.04)/.28,0,1);return [['Spine',1-t],['Spine2',t]];};
  addAnatomy();
  // Fitted high collar bodice, waist and split hip armour, kept above thigh bend.
  loft([[.91,.125,.075],[.99,.15,.09],[1.08,.113,.073],[1.19,.133,.085],[1.30,.165,.102],[1.39,.155,.075],[1.45,.07,.052]],1,torso);
  loft([[1.43,.072,.057,-.015],[1.48,.061,.05,-.02],[1.51,.052,.043,-.025]],2,'Neck');
  for(const y of [1.435])tube([[-.065,y,.005],[-.045,y,.041],[0,y,.05],[.045,y,.041],[.065,y,.005]],.003,3,'Neck');
  tube([[-.057,1.499,.005],[-.046,1.493,.028],[0,1.48,.033],[.046,1.493,.028],[.057,1.499,.005]],.0019,3,'Neck');
  for(const side of [-1,1])tube([[side*.057,1.435,.07],[side*.047,1.365,.089],[side*.028,1.325,.102],[0,1.29,.108]],.0014,3,torso);
  for(const side of [-1,1])for(let row=0;row<3;row++)tube([[side*.012,1.48-row*.012,.03],[side*.028,1.486-row*.012,.033],[side*.038,1.476-row*.012,.03],[side*.024,1.468-row*.012,.034]],.0009,3,'Neck',16,5);

  for(const side of [-1,1]){
    const s=side,limb=s>0?'L':'R',upper=`${limb}_UpperArm`,lower=`${limb}_Forearm`,hand=`${limb}_Hand`,thigh=`${limb}_Thigh`,calf=`${limb}_Calf`,foot=`${limb}_Foot`;
    // Sculpted overlapping shoulder shells follow the upper arm, never the neck.
    const shoulderSkin=p=>{const w=.18+THREE.MathUtils.clamp((Math.abs(p.x)-.09)/.19,0,1)*.25;return [['Spine2',1-w],[upper,w]];};
    armourPlate(s,shoulderSkin);armourPlate(s,shoulderSkin,true);
    star(s*.19,1.423,.053,.02,3,shoulderSkin);
    for(let k=0;k<3;k++)star(s*(.08+k*.016),1.2+k*.035,.09,.0045,3,torso);
  }
  // Hair cap only covers crown and back, leaving all face features volumetric.
  const cap=new THREE.SphereGeometry(1,40,28,0,Math.PI*2,0,Math.PI*.31);cap.scale(.094,.086,.09);cap.translate(0,1.65,-.025);const capUv=cap.attributes.uv;for(let i=0;i<capUv.count;i++)capUv.setY(i,1-capUv.getY(i));add(cap,4,'Head');

  for(let i=0;i<24;i++){
    const angle=(i/23)*Math.PI*1.6+Math.PI*.2,x=Math.cos(angle)*.078,z=-.04-Math.abs(Math.sin(angle))*.055;
    const h=new THREE.Bone();h.name=`Lis_Hair_${i}`;const head=bones[bone('Head')];head.add(h);h.position.copy(head.worldToLocal(new THREE.Vector3(x,1.63,z)));h.updateMatrixWorld(true);bones.push(h);index.set(h.name,bones.length-1);sway.push({bone:h,phase:i*.87,amount:.035+(i%3)*.008});
    const side=x<0?-1:1,points=[[x,1.697,z],[x+side*.028,1.61,z-.014],[x+side*.013,1.53,z-.035],[x+side*.055,1.46,z-.018],[x+side*.03,1.38,z+.01],[x+side*.065,1.30,z+.025],[x+side*.025,1.20+(i%3)*.027,z+.012]];
    const id=bones.length-1,bind=p=>{const w=THREE.MathUtils.clamp((1.64-p.y)/.35,0,1);return [['Head',1-w],[id,w]];};
    tube(points,t=>.015*(1-t*.92),i%5===0?5:4,bind,36,10);

  }
  const backCap=new THREE.SphereGeometry(1,48,32,Math.PI,Math.PI,0,Math.PI*.9);backCap.scale(.096,.13,.096);backCap.translate(0,1.64,-.055);add(backCap,4,'Head');
  // Central back layer overlaps the lateral curls, covering the occiput and
  // nape during running without relying on a double-sided scalp material.
  for(let i=0;i<18;i++) {
    const x=-.075+i*.15/17,wave=Math.sin(i*.9)*.008;
    const pts=[[x*.85,1.711,-.075],[x,1.65,-.109],[x+wave,1.56,-.123],[x-wave,1.47,-.128],[x+wave,1.37,-.14],[x-wave,1.25+(i%4)*.012,-.143]];
    tube(pts,t=>.0105*(1-t*.85),i%6===0?5:4,'Head',36,9);

  }
  for(let i=0;i<20;i++) {
    const side=i<11?-1:1,k=i%11,offset=k*.002;
    const pts=[[side*(.004+offset),1.739+Math.sin(k*.5)*.002,-.027+k*.002],
      [side*(.036+offset),1.738+Math.sin(k*.5)*.002,.006+k*.001],
      [side*(.066+offset*.6),1.724,.022],[side*(.086+offset*.3),1.68,.008]];
    tube(pts,t=>.006*(1-t*.88),i%6===0?5:4,'Head',40,14);
  }
  // Swept, separated locks frame the brow instead of a solid helmet fringe.
  for(const s of [-1,1])for(let j=0;j<11;j++){
    const pts=[[s*(.003+j*.006),1.736,-.005],[s*(.006+j*.008),1.712,.051],[s*(.046+j*.0045),1.68,.054],[s*(.082+j*.003),1.635,.02],[s*(.094+j*.003),1.57,-.005]];
    tube(pts,t=>.0075*(1-t*.97),j===2?5:4,'Head',28,9);

  }
  for(const side of [-1,1])for(let k=0;k<3;k++) {
    const x=side*(.086+k*.009),z=.014+k*.008;
    const lock=[[x*.8,1.705,z-.035],[x+side*.016,1.59,z+.012],[x-side*.006,1.52,z+.005],[x+side*.035,1.46,z+.004],[x+side*.014,1.39,z+.008],[x+side*.045,1.33,z+.015],[x+side*.015,1.27,z+.02]];
    tube(lock,t=>.011*Math.pow(Math.sin(Math.PI*t),.3)*(1-t*.65),k===1?5:4,'Head',40,9);

  }
  for(let i=0;i<7;i++) {
    const t=i/6,x=-.077+t*.06,y=1.713+Math.sin(t*Math.PI)*.029;
    tube([[x-.012,y-.008,-.052],[x,y+.012,-.04],[x+.015,y+.006,-.063],[x+.01,y-.012,-.075]],.009,i%3===0?5:4,'Head',18,8);
  }
  // Fine gold vine engraving and tiny inlaid stars on the fitted bodice.
  for(const side of [-1,1])for(let row=0;row<3;row++) {
    const x=side*(.044+row*.012),y=1.24-row*.055;
    tube([[x,y,.095],[x+side*.018,y+.015,.094],[x+side*.023,y,.094],[x+side*.012,y-.012,.094]],.0007,3,torso,16,5);
  }
  // Crescent hair clip built as actual curved metal, stars, chains and pearls.
  const moon=new THREE.Shape();moon.moveTo(.008,.011);moon.absarc(0,0,.014,Math.PI*.3,Math.PI*1.7,false);moon.absarc(.008,0,.011,-Math.PI/2,-Math.PI*1.5,true);moon.closePath();
  const moonGeo=new THREE.ExtrudeGeometry(moon,{depth:.002,bevelEnabled:true,bevelSize:.0008,bevelThickness:.0006,bevelSegments:3,curveSegments:32});moonGeo.translate(-.078,1.697,.083);add(moonGeo,3,'Head');
  for(let i=0;i<3;i++)ellipsoid([-.081-i*.003,1.674-i*.009,.084],[.0026,.003,.0026],i===2?6:3,'Head');
  for(const s of [-1,1]){
    tube([[s*.087,1.61,.012],[s*.095,1.589,.02],[s*.094,1.565,.022]],.0014,3,'Head',12,5);
    star(s*.094,1.573,.025,.010,3,'Head');
    ellipsoid([s*.094,1.546,.025],[.005,.009,.005],6,'Head');
  }
  star(0,1.365,.135,.032,3,'Spine2');star(0,1.365,.145,.019,10,'Spine2');
  tube([[-.09,1.40,.066],[-.05,1.37,.085],[0,1.354,.096],[.05,1.37,.085],[.09,1.40,.066]],.003,3,'Spine2');
  for(const s of [-1,1])tube([[s*.07,1.39,.086],[s*.055,1.29,.109],[s*.025,1.18,.092],[s*.075,1.03,.082]],.0018,3,torso);
  // Merge by material: one skinned surface, a bounded material count and shared
  // bind skeleton keep animation and character lifecycle compatible with gameplay.
  const groups=[],usedMaterials=[];
  for(let i=0;i<parts.length;i++)if(parts[i].length){const merged=mergeGeometries(parts[i],false);groups.push(merged);usedMaterials.push(materials[i]);parts[i].forEach(g=>g.dispose());}
  const geometry=mergeGeometries(groups,true);groups.forEach(g=>g.dispose());bindSurface.dispose();
  const skeleton=new THREE.Skeleton(bones);skeleton.calculateInverses();
  const mesh=new THREE.SkinnedMesh(geometry,usedMaterials);mesh.name='Lis_Moonstar_Skinned';mesh.castShadow=mesh.receiveShadow=true;mesh.frustumCulled=false;mesh.userData.appearance='lis-moonstar-v2';mesh.userData.anatomy=anatomy;
  parent.add(mesh);mesh.bind(skeleton,new THREE.Matrix4());source.removeFromParent();
  return {mesh,sway,update(time,speed,pose){for(const item of sway){item.bone.rotation.set(Math.sin(time*(speed>1?7:1.8)+item.phase)*item.amount*(pose==='sit'?.25:1),0,Math.sin(time*2.1+item.phase)*.012);}},dispose(){skeleton.dispose();geometry.dispose();materials.forEach(m=>m?.dispose());mesh.removeFromParent();}};
}
