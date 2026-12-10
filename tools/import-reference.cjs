// Extract user-supplied gameplay code while reusing this project's Three.js.
// The original boot/UI/renderer is never executed. Keep this script as the
// reproducible import point rather than hand-editing a second bundled engine.
const fs = require("fs");
const esbuild = require("../node_modules/esbuild");
const source = process.argv[2];
if (!source) throw Error("Pass the reference HTML path");
const html = fs.readFileSync(source, "utf8");
const start = html.indexOf("<script>") + "<script>".length;
const readable = esbuild.transformSync(
  html.slice(start, html.lastIndexOf("</script>")),
  { minify: false, legalComments: "inline" },
).code;
const engine = readable.match(/br\(lt, \{([\s\S]*?)\}\);/)[1];
const aliases = [...engine.matchAll(/(\w+): \(\) => ([\w$]+)/g)]
  .map((m) => `${m[1]}:${m[2]}`)
  .join(",");
let body = readable.slice(
  readable.indexOf("  var oi ="),
  readable.lastIndexOf("  QC().catch"),
);
// Enemy/level/game/UI code following the supplied weapon showcase is not part
// of this port. Excluding it also removes the original global error handlers.
body = body.slice(0, body.indexOf("  var ex = {}"));
// Gameplay retains ownership of ammunition/damage. These hooks drive only the
// original visual mechanics, so a click cannot produce two independent shots.
body = body.replace(
  "snap() {\n      k.adsLin",
  `visualShot() {
      k.kZ.v += 1.2; k.kP.v += 1.1; k.flashT = k.flashDur = 0.045; k.boltT = 0; k.lastShot = k.t;
      x.material.uniforms.uSeed.value = ae() * 100;
    }, visualReload(progress) {
      ce.reloadT = progress == null ? null : progress * W_;
      if(progress == null && k.reload) { k.reload=null;k.reloadW=0;k.rackW=0;f.position.copy(p);f.quaternion.identity();q.position.copy(G.p);q.quaternion.copy(G.q); }
    }, snap() {
      k.adsLin`,
);
const output = `// Adapted from the user-provided 几猫国产3A大作_V1.html.\nimport * as lt from 'three';\nconst {${aliases}}=lt;\nconst br=(target,defs)=>{for(const k in defs)Object.defineProperty(target,k,{get:defs[k],enumerable:true});};\n${body}\nexport {dm as createWeapon,Cf as createFX,Gg as createMaterials,Dy as eventBus,il as seededRandom,zy as quality,r_ as generateSound,Yg as createProps,Eb as createBackdrop};\n`;
fs.mkdirSync("src/reference", { recursive: true });
fs.writeFileSync("src/reference/combat-source.js", output);
