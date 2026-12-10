#!/usr/bin/env node
/**
 * Compresses the Blender-assembled FPT HCM Floor 1 3D asset kit into
 * `web/public/models/fpt-hcm/fpt-tang1-assets.glb` using glTF-Transform + meshopt.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, meshopt, prune, weld } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'

const inPath = process.argv[2] ?? 'C:/Users/ADMIN/.gemini/antigravity/brain/11ec0899-ec51-40af-a270-c2d225e2c1bc/scratch/fpt-tang1-assets-uncompressed.glb'
const outUrl = new URL('../public/models/fpt-hcm/fpt-tang1-assets.glb', import.meta.url)

await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder })
const doc = await io.readBinary(new Uint8Array(readFileSync(inPath)))

await doc.transform(
  dedup({ keepUniqueNames: true }),
  weld(),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  prune(),
)

const outBytes = Buffer.from(await io.writeBinary(doc))
writeFileSync(outUrl, outBytes)
const nodes = doc.getRoot().listNodes().map(n => n.getName()).sort()
console.log(`Wrote fpt-tang1-assets.glb: ${(outBytes.length / 1024).toFixed(1)} KB, ${nodes.length} named 3D assets, ${doc.getRoot().listTextures().length} WebP textures`)
console.log('Assets:', nodes.join(', '))
