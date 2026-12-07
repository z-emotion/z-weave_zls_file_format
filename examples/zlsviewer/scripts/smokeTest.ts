import { readFileSync } from "node:fs";
import { zlsOpen } from "../src/format/zlsFile";
import { zlsListDrapingItems } from "../src/format/drapingItem";
import { zlsReadSceneObjects } from "../src/format/sceneObjects";
import { zlsReadSimWorldMeshes } from "../src/format/simWorldMesh";
import { zlsReadAvatarAsset } from "../src/format/avatarAsset";
import { buildDedupedMesh } from "../src/format/geometry";
import { zlsReadPatternPieces } from "../src/format/pattern";
import { zlsUuidIsNull, zlsUuidKey } from "../src/format/uuid";

async function main() {
  const path = process.argv[2];
  if (!path) {
    throw new Error("usage: smokeTest.ts <path-to.zls>");
  }

  const bytes = readFileSync(path);
  const file = new File([bytes], path);

  const opened = await zlsOpen(file);
  const items = zlsListDrapingItems(opened);
  console.log(`draping items: ${items.length}`);
  for (const item of items) {
    console.log(`  ${item.isActive ? "*" : " "} ${zlsUuidKey(item.uuid)} "${item.header.name}" frame=${item.header.frameNo} image=${item.header.imageData ? `${item.header.imageData.length}b ${item.header.imageExtension}` : "none"}`);
  }

  for (const item of items) {
    console.log(`\n--- loading item "${item.header.name}" ---`);
    const sceneObjects = zlsReadSceneObjects(opened, item.uuid);
    const { cloths, avatars } = zlsReadSimWorldMeshes(opened, item.uuid, sceneObjects);
    const patternPieces = zlsReadPatternPieces(sceneObjects);

    let totalVerts = 0;
    let totalTris = 0;
    let nanCount = 0;
    let indexOutOfRange = 0;

    for (const cloth of cloths) {
      const vcount = cloth.positions.length / 3;
      totalVerts += vcount;
      totalTris += cloth.indices.length / 3;
      for (let i = 0; i < cloth.positions.length; i++) {
        if (!Number.isFinite(cloth.positions[i])) nanCount++;
      }
      for (let i = 0; i < cloth.indices.length; i++) {
        if (cloth.indices[i] < 0 || cloth.indices[i] >= vcount) indexOutOfRange++;
      }
    }

    console.log(`cloths: ${cloths.length}, total verts: ${totalVerts}, total tris: ${totalTris}, nanCount: ${nanCount}, indexOutOfRange: ${indexOutOfRange}`);
    console.log(`pattern pieces: ${patternPieces.length}`);
    for (const piece of patternPieces.slice(0, 3)) {
      console.log(`  piece "${piece.name}": ${piece.outlines.length} outline(s), first outline points: ${piece.outlines[0]?.length}`);
    }

    // Bounding box sanity check on the first cloth (garment coords should be plausible cm, roughly
    // within a few hundred cm).
    if (cloths.length > 0) {
      const p = cloths[0].positions;
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (let i = 0; i < p.length; i += 3) {
        minX = Math.min(minX, p[i]); maxX = Math.max(maxX, p[i]);
        minY = Math.min(minY, p[i + 1]); maxY = Math.max(maxY, p[i + 1]);
        minZ = Math.min(minZ, p[i + 2]); maxZ = Math.max(maxZ, p[i + 2]);
      }
      console.log(`first cloth bbox: x[${minX.toFixed(1)},${maxX.toFixed(1)}] y[${minY.toFixed(1)},${maxY.toFixed(1)}] z[${minZ.toFixed(1)},${maxZ.toFixed(1)}]`);
    }

    console.log(`avatars: ${avatars.length}`);
    for (const avatar of avatars) {
      const assetLabel = zlsUuidIsNull(avatar.assetUuid) ? "(no assetUuid)" : zlsUuidKey(avatar.assetUuid);
      console.log(`  avatar ${zlsUuidKey(avatar.uuid)} asset=${assetLabel} verts=${avatar.positions.length / 3} tris=${avatar.indices.length / 3} roughness=${avatar.roughness} metallic=${avatar.metallic}`);

      if (zlsUuidIsNull(avatar.assetUuid)) {
        continue;
      }
      const asset = zlsReadAvatarAsset(opened, avatar.assetUuid);
      console.log(`    asset submeshes: ${asset.submeshes.length}`);
      for (const submesh of asset.submeshes) {
        const built = buildDedupedMesh(submesh.pointIndices, submesh.texcoordIndices, submesh.texcoords, avatar.positions);
        const status = built ? `verts=${built.positions.length / 3} tris=${built.indices.length / 3}` : "FAILED (index out of range)";
        const tex = submesh.textureImageBytes ? `${submesh.textureImageBytes.length}b` : "MISSING";
        console.log(`      "${submesh.uvSetName}": ${status}, texture=${tex}`);
      }
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
