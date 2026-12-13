import type { Object3D } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { measureCampusModel, prepareCampusModel, type CampusFit } from './campus-model'

/** A loaded uploaded model, fitted to 20 scene units by its bounding box, and that footprint. */
export type LoadedUploadedModel = { object: Object3D; footprint: CampusFit }

/**
 * ADR-0100: loads a map version's .glb (meshopt allowed, Draco and KTX2 not) and fits it to the view by its bounding
 * box, the generic path of `prepareCampusModel`. Imported only on demand, so three stays out of the page's own chunk.
 */
export async function loadUploadedModel(url: string): Promise<LoadedUploadedModel> {
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  const gltf = await loader.loadAsync(url)
  const footprint = measureCampusModel(gltf.scene)
  return { object: prepareCampusModel(gltf.scene, undefined, footprint), footprint }
}
