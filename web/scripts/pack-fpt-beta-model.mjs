#!/usr/bin/env node
/**
 * Optimizes and quantizes the Blender-generated Tòa Beta architectural shell
 * (`betea-v2` 1:1 ROS LiDAR map frame turned Y-up) into
 * `web/public/models/fpt-beta/fpt-beta-lobby.glb` and verifies its Three.js Box3 bounds.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, prune, quantize, weld } from '@gltf-transform/functions'
import { Box3, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const inPath = process.argv[2] ?? 'C:/Users/ADMIN/.gemini/antigravity/brain/11ec0899-ec51-40af-a270-c2d225e2c1bc/scratch/betea-v2/fpt-beta-raw.glb'
const outPath = fileURLToPath(new URL('../public/models/fpt-beta/fpt-beta-lobby.glb', import.meta.url))
mkdirSync(dirname(outPath), { recursive: true })

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
const doc = await io.readBinary(new Uint8Array(readFileSync(inPath)))

await doc.transform(
  dedup({ keepUniqueNames: true }),
  weld(),
  quantize(),
  prune(),
)

const outBytes = Buffer.from(await io.writeBinary(doc))
writeFileSync(outPath, outBytes)

const ab = new ArrayBuffer(outBytes.length)
new Uint8Array(ab).set(outBytes)
const gltf = await new GLTFLoader().parseAsync(ab, '')
gltf.scene.updateMatrixWorld(true)
const box = new Box3().setFromObject(gltf.scene)
const size = box.getSize(new Vector3())
const center = box.getCenter(new Vector3())

console.log(`Wrote fpt-beta-lobby.glb: ${(outBytes.length / 1024).toFixed(1)} KB, ${doc.getRoot().listMeshes().length} meshes, ${doc.getRoot().listMaterials().length} materials`)
console.log(`Bounds min=(${box.min.x.toFixed(4)}, ${box.min.y.toFixed(4)}, ${box.min.z.toFixed(4)}) max=(${box.max.x.toFixed(4)}, ${box.max.y.toFixed(4)}, ${box.max.z.toFixed(4)})`)
console.log(`BETA_FIT = { width: ${Math.max(size.x, size.z).toFixed(4)}, centerX: ${center.x.toFixed(4)}, centerZ: ${center.z.toFixed(4)}, floorY: 0 }`)
