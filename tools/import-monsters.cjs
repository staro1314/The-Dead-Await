// Reproducible import of the reviewed, attributed game-ready monster assets.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const files = {
  "zombie-walker": "zombies",
  "zombie-brute": "zombies",
  "zombie-bloated": "zombies",
  "zombie-crawler": "zombies",
  "blind-stalker": "monsters",
  "deep-lurker": "monsters",
  werewolf: "monsters",
  hellhound: "mythical-creatures",
};
async function main() {
  const target = path.resolve(__dirname, "../public/assets/monsters");
  fs.mkdirSync(target, { recursive: true });
  const manifest = [];
  for (const [name, collection] of Object.entries(files)) {
    const url = `https://vinish-models.pages.dev/${collection}/${name}.glb`;
    let buffer;
    if (process.argv.includes("--from-candidates"))
      buffer = fs.readFileSync(
        path.resolve(
          __dirname,
          `../_assets_tmp/monster-candidates/${name}.glb`,
        ),
      );
    else {
      const response = await fetch(url);
      if (!response.ok) throw Error(`${response.status}: ${url}`);
      buffer = Buffer.from(await response.arrayBuffer());
    }
    if (
      buffer.toString("ascii", 0, 4) !== "glTF" ||
      buffer.readUInt32LE(8) !== buffer.length
    )
      throw Error(`Invalid or incomplete GLB: ${name}`);
    const gltf = JSON.parse(
      buffer.subarray(20, 20 + buffer.readUInt32LE(12)).toString(),
    );
    if (
      !gltf.skins?.length ||
      !gltf.animations?.length ||
      !gltf.asset.copyright
    )
      throw Error(`Missing skin, motion or attribution: ${name}`);
    fs.writeFileSync(path.join(target, name + ".glb"), buffer);
    manifest.push({
      name,
      url,
      source: `https://vinish.dev/free-3d-models/${collection}`,
      credit: gltf.asset.copyright,
      license: "CC-BY-4.0",
      bytes: buffer.length,
      sha256: crypto.createHash("sha256").update(buffer).digest("hex"),
      clips: gltf.animations.map((a) => a.name),
      joints: gltf.skins[0].joints.length,
    });
  }
  fs.writeFileSync(
    path.join(target, "manifest.json"),
    JSON.stringify(manifest, null, 2),
  );
  fs.writeFileSync(
    path.join(target, "CREDITS.md"),
    "# Monster model credits\n\n" +
      manifest
        .map(
          (m) =>
            `- ${m.credit}. Source: ${m.source}. Runtime changes: recolouring, scale, animation blending and evolutionary form selection.`,
        )
        .join("\n") +
      "\n\nLicense: https://creativecommons.org/licenses/by/4.0/\nThese are third-party models, not assets extracted from Ling Cage or other films.\n",
  );
  console.log(
    JSON.stringify({
      models: manifest.length,
      bytes: manifest.reduce((sum, m) => sum + m.bytes, 0),
    }),
  );
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
