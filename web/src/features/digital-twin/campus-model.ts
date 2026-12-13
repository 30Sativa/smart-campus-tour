import { Box3, Mesh, Vector3, type Object3D } from 'three'

/** `uploaded`: a map version's own model from Cloudinary (ADR-0100), passed to the scene as an object. */
export type CampusModelKey = 'legacy' | 'nvh-v3' | 'fpt-hcm-f1' | 'fpt-beta' | 'uploaded'

/** A model's footprint in its own units: the longer side, the plan centre and the floor height. */
export type CampusFit = { width: number; centerX: number; centerZ: number; floorY: number }

/**
 * NVH tầng 6 V3, measured on the source GLB (`robot/Map3d/NVHSV_Tang6_V3.glb`; the
 * `_modern_v2` skin and its optimised build share it). `map-config.ts` places
 * robots with these same numbers. The optimised build is fitted with them rather
 * than with three's Box3: that box grows around rotated GPU instances, which
 * would shrink and shift the building under the robots.
 */
export const NVH_V3_FIT: CampusFit = { width: 2.14561939 + 97.7707138, centerX: 35.803092385, centerZ: -47.812547205, floorY: -1 }

/**
 * Đại học FPT HCM tầng 1 (`public/models/fpt-hcm/fpt-hcm-tang1.glb`), built from the
 * 2D floor plan, not surveyed. Its glTF frame is the plan's metre frame turned Y up
 * (glTF x = plan x, glTF z = −plan y), so the footprint is x −73.05…87.25 m and
 * z −65.30…12.50 m; the floor top is y = 0. The robot map `tang-1-khu-1-v1` is fitted to it in `map-config.ts`.
 */
export const FPT_HCM_F1_FIT: CampusFit = { width: 160.3, centerX: 7.1, centerZ: -26.4, floorY: 0 }

/**
 * Quán Cafe Beta (`public/models/fpt-beta/fpt-beta-lobby.glb`), built 1:1 in the ROS `map`
 * metre frame of `betea-v2` (`map_test_edit.yaml` + `map_test_edit.pgm`, 408×592 at 0.05 m,
 * origin (−6.43, −15, 0)) turned Y up (glTF x = ROS x, glTF z = −ROS y), on a compact
 * 17×17 m café parcel (x −6.3…10.7 m, z −6.5…10.5 m; floor top y = 0) so the 11 café tables,
 * L-shaped cashier/espresso counter and pastry case fill the viewport clearly.
 */
export const BETA_FIT: CampusFit = { width: 15, centerX: 2.2, centerZ: 2, floorY: 0 }

/** The campus models the Staff twin can show; labels are what the map picker prints. */
export const TWIN_CAMPUSES: ReadonlyArray<{ key: Exclude<CampusModelKey, 'legacy' | 'uploaded'>; label: string }> = [
  { key: 'nvh-v3', label: 'NVH tầng 6' },
  { key: 'fpt-hcm-f1', label: 'ĐH FPT HCM tầng 1' },
  { key: 'fpt-beta', label: 'Quán Cafe Beta' },
]

/** Shadow casters by material name: the architectural shell, columns, stairs and garden structures. */
const SHADOW_CASTERS = /^(Warm ivory walls|Retained blue-grey corridor columns|Garden bench stone|Garden pergola steel|FPT shell walls|FPT room walls|FPT columns|FPT stair|Beta shell walls|Beta room walls|Beta columns)$/

/** A model's footprint by its bounding box: the generic fit, used for an uploaded model (ADR-0100). */
export function measureCampusModel(object: Object3D, floorY?: number): CampusFit {
  const bounds = new Box3().setFromObject(object)
  if (bounds.isEmpty()) throw new Error('Invalid campus model bounds.')
  const size = bounds.getSize(new Vector3())
  const center = bounds.getCenter(new Vector3())
  return { width: Math.max(size.x, size.z), centerX: center.x, centerZ: center.z, floorY: floorY ?? bounds.min.y }
}

/** Display fit only; a changed asset still needs its own measured ROS transform. */
export function prepareCampusModel(object: Object3D, floorY?: number, fit?: CampusFit) {
  const root = object.clone(true)
  const measured = fit ?? measureCampusModel(root, floorY)
  const { width, centerX, centerZ } = measured
  if (![width, centerX, centerZ, measured.floorY].every(Number.isFinite) || width <= 0) {
    throw new Error('Invalid campus model bounds.')
  }
  const scale = 20 / width
  // Compose the display fit with the imported root scale and translation.
  root.scale.multiplyScalar(scale)
  root.position.multiplyScalar(scale).add(new Vector3(-centerX * scale, -measured.floorY * scale, -centerZ * scale))
  root.traverse((child) => {
    if (child instanceof Mesh) {
      // Cast the architectural shell, columns and garden structures; furniture
      // need not each add a draw call to the campus-wide shadow map.
      const materials = Array.isArray(child.material) ? child.material : [child.material]
      child.castShadow = materials.some(material => !material.transparent && SHADOW_CASTERS.test(material.name))
      child.receiveShadow = true
    }
  })
  return root
}
