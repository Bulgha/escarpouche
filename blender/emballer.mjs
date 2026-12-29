// Compresse un personnage pour le jeu : images en webp, clés inutiles retirées des mouvements, le reste en meshopt.
//
//   npm install --no-save sharp meshoptimizer @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions
//   node blender/emballer.mjs <entrée.glb> <sortie.glb> [qualité des images, de 0 à 100]
//
// Un personnage jouable (il a l'animation « Tir ») garde ses positions en mètres, arrondies à 0,1 mm : le jeu mesure
// son modèle pour refermer les mains et poser la perruque sur sa tête (avatarArms.js, arthur.js).

import fs from 'node:fs';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, quantize, reorder, resample } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const [, , input, output, quality = '88'] = process.argv;
const STEP = 2 ** 13; // 1/8192 m : des chiffres ronds se compressent bien

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(input), root = doc.getRoot();
doc.createExtension(EXTTextureWebP).setRequired(true);

// Mme Roux : l'image qui a de la transparence sert à toutes les matières, et les cheveux y sont découpés
let shared = null;
for (const texture of root.listTextures()) {
  if ((await sharp(Buffer.from(texture.getImage())).metadata()).hasAlpha) shared ??= texture;
}
for (const material of shared ? root.listMaterials() : []) {
  material.setBaseColorTexture(shared);
  if (/^Cheveux/.test(material.getName())) material.setAlphaMode('MASK').setAlphaCutoff(0.42);
}
for (const texture of shared ? [shared] : root.listTextures()) {
  const image = await sharp(Buffer.from(texture.getImage()))
    .webp({ quality: +quality, alphaQuality: 90, smartSubsample: true, effort: 6 }).toBuffer();
  texture.setImage(new Uint8Array(image)).setMimeType('image/webp');
}

await doc.transform(resample({ tolerance: 4e-4 }), prune({ keepLeaves: true, keepAttributes: false }), dedup());

if (root.listAnimations().some((clip) => clip.getName() === 'Tir')) {
  for (const mesh of root.listMeshes()) for (const primitive of mesh.listPrimitives()) {
    const position = primitive.getAttribute('POSITION');
    position.setArray(Float32Array.from(position.getArray(), (x) => Math.round(x * STEP) / STEP));
  }
  await doc.transform(
    reorder({ encoder: MeshoptEncoder, target: 'size' }),
    quantize({ pattern: /^(TEXCOORD|JOINTS|WEIGHTS)(_\d+)?$/, quantizeTexcoord: 13 }),
  );
  doc.createExtension(EXTMeshoptCompression).setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
} else {
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'high', quantizeTexcoord: 13, quantizePosition: 14, quantizeNormal: 10 }));
}
await io.write(output, doc);
console.log(output, Math.round(fs.statSync(output).size / 1024), 'Ko');
