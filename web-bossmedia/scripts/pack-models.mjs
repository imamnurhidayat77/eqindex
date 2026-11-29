// Packs merch GLBs for the wire without touching their geometry:
//   node scripts/pack-models.mjs [file.glb ...]
// Defaults to the rider tops/cap in public/models/rider, in place.
//
// - meshopt stream compression WITHOUT quantization: positions stay float
//   in asset units, so Merch3D's bbox normalization, cap rays and decal
//   regions read the same numbers as before (see optimize-models.mjs)
// - every texture capped at MAX_TEXTURE px (WebP). Logos are separate decal
//   textures, so only the fabric gets softer, which reads the same at
//   preview size
// Self-check: each file is read back and its bounding box must match the
// original exactly, otherwise the file is left untouched. Files that are
// already meshopt-packed are skipped, so re-running is safe.
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { getBounds, textureCompress } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const MAX_TEXTURE = 1024;
const DEFAULT_DIR = path.resolve('public/models/rider');

const files = process.argv.slice(2).length
  ? process.argv.slice(2).map((f) => path.resolve(f))
  : fs.readdirSync(DEFAULT_DIR).filter((f) => f.endsWith('.glb')).map((f) => path.join(DEFAULT_DIR, f));

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

const boundsKey = (doc) => {
  const { min, max } = getBounds(doc.getRoot().listScenes()[0]);
  return [...min, ...max].join(',');
};

for (const file of files) {
  const doc = await io.read(file);
  if (doc.getRoot().listExtensionsUsed().some((e) => e.extensionName === 'EXT_meshopt_compression')) {
    console.log(`${path.basename(file)}: already packed, skipped`);
    continue;
  }
  const before = fs.statSync(file).size;
  const bounds = boundsKey(doc);
  await doc.transform(
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [MAX_TEXTURE, MAX_TEXTURE], quality: 85 }),
  );
  doc.createExtension(EXTMeshoptCompression).setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  const bytes = await io.writeBinary(doc);
  if (boundsKey(await io.readBinary(bytes)) !== bounds) {
    console.error(`${path.basename(file)}: geometry changed after packing, left untouched`);
    process.exitCode = 1;
    continue;
  }
  fs.writeFileSync(file, bytes);
  console.log(`${path.basename(file)}: ${(before / 1e3).toFixed(0)} KB -> ${(bytes.byteLength / 1e3).toFixed(0)} KB`);
}
