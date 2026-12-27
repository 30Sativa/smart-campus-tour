/** What a page hands the 3D scene. Kept apart from `TwinScene.tsx` so the scene and the helpers it uses can share them without importing each other. */

import type { MapPose, RouteStop } from '../../api/contracts/staff'
import type { Affine2D } from './map-config'
import type { ScenePoint } from './trail'

/** A point in the map's own frame (metres), before the scene transform. */
export type MapPoint = { x: number; y: number }

export type TwinRobot = {
  id: string
  name: string
  pose: MapPose
  transform?: Affine2D
  /** Status colour, already resolved from the tone table. */
  color: string
  /** Driving right now: gets the pulse ring. */
  active: boolean
  focused: boolean
  /** Pose too old to show as live: greyed, no motion. */
  stale: boolean
  /** Camera head relative to the body, radians. */
  headYaw: number
  /** Draw where the camera head looks (ADR-0091); only when the head angle was actually reported. */
  showViewCone?: boolean
  scale?: number
  groundY?: number
  exactPose?: boolean
  traffic?: 'hold' | 'yield' | 'clear'
  /** A simulated robot drawn beside real ones: patrol styling, dimmed, labelled "Mô phỏng". Defaults to the scene's `syntheticPatrol`. */
  synthetic?: boolean
  /** Replaces the label's " · dữ liệu cũ", e.g. "dữ liệu cũ, 3 phút trước". */
  labelNote?: string
  /** Plain-language state printed after the name of a live robot, e.g. "đang chạy". */
  statusLabel?: string
  /** No name tag over the robot: the locator ring alone marks it (the Viewer's one Tour robot while its position is live). */
  hideLabel?: boolean
  /** Draw the real robot model instead of the light marker. Defaults to `synthetic` (simulated robots are always the model). */
  cad?: boolean
  /** Read every frame instead of `pose` (the simulated patrol, which advances outside React). */
  livePose?: () => MapPose & { yaw: number }
}

/** What the `?perf=1` overlay shows, sampled about twice a second. */
export type TwinPerfSample = { fps: number; calls: number; triangles: number; textures: number; geometries: number }

/**
 * A request to fly the camera to a scene point; a new `id` repeats the flight to the same point. `distance` (metres from
 * the point) defaults to `focusDistance`: the robot with the floor around it; `cameraOffset` sets an explicit eye-level vantage point.
 */
export type TwinFocus = { id: number; position: [number, number, number]; distance?: number; cameraOffset?: [number, number, number] }

export type TwinRoute = {
  stops: RouteStop[]
  /** Absent where the route's end point is not known to the viewer (the Viewer Twin, ADR-0091): no flag is drawn. */
  endPoint?: { name: string; position: MapPose }
  /** Index of the POI being approached or visited; null when heading to the end point. */
  targetIndex: number | null
  heading: 'poi' | 'end' | 'none'
  /** ROS map -> scene for the stops, from the map's calibration; identity when absent. */
  transform?: Affine2D
  groundY?: number
  /** Size of the stop markers against the default; a model drawn smaller (NVH V3) shrinks them with its robots. */
  markerScale?: number
  /**
   * ADR-0065, a Tour where Viewers choose the next stop: the legs already driven, in the order driven, and the next one,
   * from the server's progress. Absent on a fixed-order Tour, which draws no line.
   */
  legs?: TwinLeg[]
}
export type TwinFollow = { id: string; point: ScenePoint; rear?: { paused: boolean } }
export type TwinLeg = { from: MapPose; to: MapPose; kind: 'visited' | 'next' }

export type TwinScreenPoint = { x: number; y: number }
/** One candidate's vote button: `mine` holds this row's vote, `pending` while a vote is on its way. */
export type TwinStopVote = { mine: boolean; pending: boolean }
export type TwinProjectPoint = { point: ScenePoint; onScreen: (screen: TwinScreenPoint | null) => void }

/**
 * The way the robot is driving now, to the stop it will stop at (ADR-0091 update): map-frame points, the robot first
 * and the stop last. Drawn only while the robot drives a leg; the caller drops it once the robot is at the stop.
 */
export type TwinLead = {
  points: MapPoint[]
  /** Where the robot is drawn at `now` (ms, `performance.now()`): the line starts there each frame, on the gliding robot. */
  start?: (now: number) => MapPoint | null
  transform?: Affine2D
  groundY?: number
  /** The scene's size against the default (a model drawn smaller shortens the dashes with it). */
  scale?: number
  /** Brighter, wider and glowing: the viewer follows the robot. */
  emphasis: boolean
  /** The robot's position is old: the line is faded, like the robot. */
  faded?: boolean
}
