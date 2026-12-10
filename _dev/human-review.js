import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
const renderer = new THREE.WebGLRenderer({antialias:true});renderer.setSize(innerWidth,innerHeight);renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.toneMapping=THREE.ACESFilmicToneMapping;document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();scene.background=new THREE.Color(0x555f62);
const camera = new THREE.PerspectiveCamera(36,innerWidth/innerHeight,.01,50);camera.position.set(1.6,1.5,3.1);
const controls=new OrbitControls(camera,renderer.domElement);controls.target.set(0,.96,0);controls.update();
scene.add(new THREE.HemisphereLight(0xd5e5ef,0x575047,2));
for(const [x,y,z,color,intensity] of [[-3,5,4,0xffead5,3],[3,3,-3,0x9fc5e0,2]]){const l=new THREE.DirectionalLight(color,intensity);l.position.set(x,y,z);scene.add(l);if(z>0){l.castShadow=true;l.shadow.mapSize.set(2048,2048);Object.assign(l.shadow.camera,{left:-3,right:3,top:3,bottom:-3});l.shadow.bias=-.0002;}}
const floor=new THREE.Mesh(new THREE.PlaneGeometry(30,30),new THREE.MeshStandardMaterial({color:0x555b59,roughness:1}));floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;scene.add(floor);
const path=new URLSearchParams(location.search).get('model')||'/assets/humans/Female_Adult_01/Female_Adult_01.fbx';
let gltf;
if(path.endsWith('.fbx')) {
 const manager=new THREE.LoadingManager();manager.addHandler(/\.tga$/i,new THREE.TextureLoader(manager));manager.setURLModifier(url=>{const name=url.split(/[\\/]/).pop();return name.endsWith('.tga')?path.slice(0,path.lastIndexOf('/')+1)+name.replace('_specular','_color').replace('_normal_wrinkle','_normal').replace('.tga',path.includes('/assets/humans/')?'.png':'.jpg'):url;});
 const obj=await new FBXLoader(manager).loadAsync(path);gltf={scene:obj,animations:obj.animations};
 obj.traverse(o=>{if(o.isMesh){o.visible=!/ultralow|midpoly|lowpoly/i.test(o.name);for(const mat of Array.isArray(o.material)?o.material:[o.material]){if(mat.map)mat.color.set(0xffffff);}}});
}else gltf=await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(path);
const model=gltf.scene;let box=new THREE.Box3().setFromObject(model);const scale=1.78/(box.max.y-box.min.y);model.scale.multiplyScalar(scale);box=new THREE.Box3().setFromObject(model);model.position.y=-box.min.y;model.traverse(o=>{if(o.isMesh){o.castShadow=o.receiveShadow=true;}});scene.add(model);
const mixer=new THREE.AnimationMixer(model);const idle=gltf.animations.find(a=>/idle/i.test(a.name));if(idle)mixer.clipAction(idle).play();
window.review={scene,camera,controls,model,mixer,animations:gltf.animations,renderer};const clock=new THREE.Clock();function frame(){requestAnimationFrame(frame);mixer.update(Math.min(clock.getDelta(),.05));controls.update();renderer.render(scene,camera);}frame();
