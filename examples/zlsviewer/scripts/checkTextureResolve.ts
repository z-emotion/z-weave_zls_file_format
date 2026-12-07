import { readFileSync } from "node:fs";

// Node has no createImageBitmap (browser-only); stub it so zlsLoadTextureImages' real decode path
// runs end-to-end here too -- this only proves bytes were resolved and handed to the decoder, not
// that decoding itself works (that still needs a real browser). The stub reports the input byte
// length as "width" so resolved-vs-missing is still visible in the output.
(globalThis as unknown as { createImageBitmap: (blob: Blob) => Promise<{ width: number; height: number }> }).createImageBitmap = async (blob: Blob) => ({
  width: blob.size,
  height: 1,
});

import { zlsOpen } from "../src/format/zlsFile";
import { zlsListDrapingItems } from "../src/format/drapingItem";
import { zlsReadSceneObjects } from "../src/format/sceneObjects";
import { zlsReadSimWorldMeshes } from "../src/format/simWorldMesh";
import { zlsUuidIsNull, zlsUuidKey } from "../src/format/uuid";
import { zlsReadMaterial } from "../src/format/material";
import { zlsLoadTextureImages } from "../src/format/textureAsset";

async function main() {
  const [path, itemName] = process.argv.slice(2);
  const opened = await zlsOpen(new File([readFileSync(path)], path));
  const items = zlsListDrapingItems(opened);
  const item = itemName ? items.find((i) => i.header.name === itemName) : items.find((i) => i.isActive);
  if (!item) {
    throw new Error(`item not found: ${itemName}, available: ${items.map((i) => i.header.name).join(", ")}`);
  }
  console.log(`item "${item.header.name}"`);

  const sceneObjects = zlsReadSceneObjects(opened, item.uuid);
  const { cloths } = zlsReadSimWorldMeshes(opened, item.uuid, sceneObjects);

  const materials = new Map();
  for (const cloth of cloths) {
    if (zlsUuidIsNull(cloth.materialUuid)) continue;
    const key = zlsUuidKey(cloth.materialUuid);
    if (!materials.has(key)) materials.set(key, zlsReadMaterial(sceneObjects, cloth.materialUuid));
  }

  const t0 = performance.now();
  const textures = await zlsLoadTextureImages(opened, materials);
  console.log(`resolved ${textures.size} distinct texture asset(s) in ${Math.round(performance.now() - t0)}ms`);

  let missingBase = 0;
  let missingNormal = 0;
  for (const [key, images] of textures) {
    const b = images.baseColor ? `${images.baseColor.width}b` : "MISSING";
    const n = images.normal ? `${images.normal.width}b` : "MISSING";
    const r = images.roughness ? `${images.roughness.width}b` : "(none)";
    const m = images.metalness ? `${images.metalness.width}b` : "(none)";
    console.log(`  ${key}: base=${b} normal=${n} roughness=${r}(scalar=${images.roughnessScalar}) metalness=${m}(scalar=${images.metalnessScalar})`);
    if (!images.baseColor) missingBase++;
    if (!images.normal) missingNormal++;
  }
  console.log(`missing: base=${missingBase} normal=${missingNormal} (out of ${textures.size})`);
}

main();
