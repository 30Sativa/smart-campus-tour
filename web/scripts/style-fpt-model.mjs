#!/usr/bin/env node
/**
 * Restyles the PBR material palette of `web/public/models/fpt-hcm/fpt-hcm-tang1.glb`
 * to match FPT University HCMC (Saigon Hi-Tech Park, Võ Trọng Nghĩa architecture):
 * warm travertine/terrazzo corridors, light oak/cream room floors, crisp warm-white
 * concrete walls, natural teak doors & benches, and deep jade-emerald lotus pond water.
 *
 * Geometry, quantization, buffer bytes, vertex bounds, and material names stay 100%
 * unchanged so robot map calibration (`tang-1-khu-1-v1`) and shadow-caster selection
 * remain exact.
 */
import { readFileSync, writeFileSync } from 'node:fs'

const glbUrl = new URL('../public/models/fpt-hcm/fpt-hcm-tang1.glb', import.meta.url)
const input = readFileSync(glbUrl)

if (input.toString('utf8', 0, 4) !== 'glTF') {
  throw new Error('Invalid GLB header.')
}

const version = input.readUInt32LE(4)
const jsonLength = input.readUInt32LE(12)
const jsonType = input.readUInt32LE(16)
const gltf = JSON.parse(input.toString('utf8', 20, 20 + jsonLength))
const binChunk = input.subarray(20 + jsonLength)

// glTF baseColorFactor is linear RGB (not sRGB!). Convert sRGB hex -> linear [r, g, b, 1].
function srgbToLinear(c) {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}
function hexLinear(hex, alpha = 1) {
  const n = Number.parseInt(hex.replace('#', ''), 16)
  return [
    +srgbToLinear((n >> 16) & 255).toFixed(5),
    +srgbToLinear((n >> 8) & 255).toFixed(5),
    +srgbToLinear(n & 255).toFixed(5),
    alpha,
  ]
}

const PALETTE = {
  'FPT floor': { baseColorFactor: hexLinear('#cfc9be'), roughnessFactor: 0.56, metallicFactor: 0.02 },
  'FPT room floors': { baseColorFactor: hexLinear('#dfd7c8'), roughnessFactor: 0.62, metallicFactor: 0.02 },
  'FPT pond': { baseColorFactor: hexLinear('#2a5f59'), roughnessFactor: 0.14, metallicFactor: 0.28 },
  'FPT shell walls': { baseColorFactor: hexLinear('#f6f4ee'), roughnessFactor: 0.78, metallicFactor: 0.0 },
  'FPT room walls': { baseColorFactor: hexLinear('#edeae1'), roughnessFactor: 0.80, metallicFactor: 0.0 },
  'FPT columns': { baseColorFactor: hexLinear('#dfdbd2'), roughnessFactor: 0.70, metallicFactor: 0.02 },
  'FPT stair': { baseColorFactor: hexLinear('#d9d4c9'), roughnessFactor: 0.66, metallicFactor: 0.02 },
  'FPT steel railings': { baseColorFactor: hexLinear('#32373d'), roughnessFactor: 0.38, metallicFactor: 0.74 },
  'FPT doors': { baseColorFactor: hexLinear('#8a5a38'), roughnessFactor: 0.50, metallicFactor: 0.04 },
  'FPT bench base': { baseColorFactor: hexLinear('#c6c0b4'), roughnessFactor: 0.76, metallicFactor: 0.02 },
  'FPT bench seats': { baseColorFactor: hexLinear('#a86b3e'), roughnessFactor: 0.54, metallicFactor: 0.03 },
}

for (const material of gltf.materials ?? []) {
  const spec = PALETTE[material.name]
  if (!spec) continue
  material.pbrMetallicRoughness = {
    ...material.pbrMetallicRoughness,
    ...spec,
  }
}

const jsonRaw = Buffer.from(JSON.stringify(gltf), 'utf8')
const jsonPad = (4 - (jsonRaw.length % 4)) % 4
const jsonChunkData = jsonPad ? Buffer.concat([jsonRaw, Buffer.alloc(jsonPad, 0x20)]) : jsonRaw

const totalLength = 12 + 8 + jsonChunkData.length + binChunk.length
const header = Buffer.alloc(20)
header.write('glTF', 0, 4, 'utf8')
header.writeUInt32LE(version, 4)
header.writeUInt32LE(totalLength, 8)
header.writeUInt32LE(jsonChunkData.length, 12)
header.writeUInt32LE(jsonType, 16)

writeFileSync(glbUrl, Buffer.concat([header, jsonChunkData, binChunk]))
console.log(`Updated ${Object.keys(PALETTE).length} materials in fpt-hcm-tang1.glb (${(totalLength / 1024 / 1024).toFixed(2)} MB)`)
