import { AdaptiveDpr, Grid, Html, Line, OrbitControls, PerformanceMonitor } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { memo, useCallback, useEffect, useRef } from 'react'
import type { MapPose, RouteStop } from '../../api/contracts/staff'
import { CampusModel } from './CampusModel'
import { mapToScene } from './demo-motion'
import { RobotModel } from './RobotModel'
import type { Affine2D } from './map-config'
import type { CampusModelKey } from './campus-model'
import { PATROL_POIS, PATROL_TRANSFORM, PATROL_FLOOR_Y } from './patrol-demo'
import { mapToScenePose } from './map-config'
import { FleetPathLine, type FleetPath } from './FleetPaths'
import { nodePoint } from './patrol-routing'
import { PointCameras } from './PointCameras'
import { mergeFleetRoutes } from './fleet-paths'
import { CampusLighting } from './CampusLighting'
import { FptLighting } from './FptLighting'
import { FptDecor } from './FptDecor'
import { MOUSE, PCFShadowMap, TOUCH, Vector3 } from 'three'
import type { TwinTool } from './TwinTools'
import { SceneRuler } from './SceneRuler'
import { PATROL_MODEL_SCALE } from './patrol-demo'
import { ROUTE_SURFACE_Y } from './fleet-route-surface'
import type { ScenePoint, TwinTrail } from './trail'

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
  /** Read every frame instead of `pose` (the simulated patrol, which advances outside React). */
  livePose?: () => MapPose & { yaw: number }
}

/** What the `?perf=1` overlay shows, sampled about twice a second. */
export type TwinPerfSample = { fps: number; calls: number; triangles: number; textures: number; geometries: number }

/** A request to fly the camera to a scene point; a new `id` repeats the flight to the same point. */
export type TwinFocus = { id: number; position: [number, number, number] }

export type TwinRoute = {
  stops: RouteStop[]
  endPoint: { name: string; position: MapPose }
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
export type TwinFollow = { id: string; point: ScenePoint }
export type TwinLeg = { from: MapPose; to: MapPose; kind: 'visited' | 'next' }

export type TwinSceneProps = {
  modelKey?: CampusModelKey
  robots: TwinRobot[]
  route?: TwinRoute | null
  selectedStopId?: string | null
  overhead: boolean
  showLabels: boolean
  syntheticPatrol?: boolean
  patrolPaths?: FleetPath[]
  seconds?: number
  onSelectRobot?: (id: string) => void
  heat?: Record<number, number>
  viewMode?: string
  sensors?: boolean
  showCameras?: boolean
  cameraPoint?: number
  onSelectCamera?: (point: number) => void
  tool?: TwinTool
  focus?: TwinFocus | null
  /** Draw the route's stops even with labels off; defaults to `showLabels` (the operations twin's behaviour). */
  showRoute?: boolean
  /**
   * `always` while something animates on its own (the simulation), `demand` to
   * draw only on a change, `never` while the view is off screen. See `twinFrameloop`.
   */
  frameloop?: 'always' | 'demand' | 'never'
  /** Receives renderer numbers for the `?perf=1` overlay. */
  onPerf?: (sample: TwinPerfSample) => void
  /**
   * The robot the camera keeps in view: each move of its point pans the camera by the same amount, keeping the user's
   * angle and zoom. Another `id` starts over from the new robot (the caller flies there with `focus`).
   */
  follow?: TwinFollow | null
  /** Each robot's reported recent path. */
  trails?: TwinTrail[]
}

/** DPR range; PerformanceMonitor moves inside it and AdaptiveDpr drops to its floor while the camera moves. */
const DPR_MIN = 1
const DPR_MAX = 1.5

const STOP_COLOR: Record<RouteStop['status'], string> = {
  Completed: '#2f8f6b',
  Current: '#2f62b8',
  Upcoming: '#9aa8bd',
  Skipped: '#c3cad6',
}

// Match the authored garden frame in web/scripts/campus-garden.mjs.
const CAMPUS_VIEW_YAW = 0.12327
/** FPT HCM tầng 1 is seen from the south (plan −y), its long side across the screen. */
const FPT_VIEW_YAW = Math.PI / 2

const FOCUS_DISTANCE = 3
const FOCUS_SECONDS = 0.9

/**
 * Flies the orbit camera to `focus`, keeping the current viewing direction, so
 * a robot drawn to scale (a few pixels on the whole floor) fills a useful part
 * of the view. The user can orbit and zoom away again as usual.
 */
function FocusCamera({ focus }: { focus?: TwinFocus | null }) {
  const camera = useThree(state => state.camera)
  const controls = useThree(state => state.controls) as unknown as { target: Vector3; update: () => void } | null
  const invalidate = useThree(state => state.invalidate)
  const flight = useRef<{ fromPosition: Vector3; fromTarget: Vector3; toPosition: Vector3; toTarget: Vector3; t: number } | null>(null)
  useEffect(() => {
    if (!focus || !controls) return
    const toTarget = new Vector3(...focus.position)
    const direction = camera.position.clone().sub(controls.target).normalize()
    flight.current = { fromPosition: camera.position.clone(), fromTarget: controls.target.clone(), toPosition: toTarget.clone().addScaledVector(direction, FOCUS_DISTANCE), toTarget, t: 0 }
    invalidate()
  }, [focus, controls, camera, invalidate])
  useFrame((_, delta) => {
    const current = flight.current
    if (!current || !controls) return
    current.t = Math.min(1, current.t + delta / FOCUS_SECONDS)
    const eased = 1 - (1 - current.t) ** 3
    camera.position.lerpVectors(current.fromPosition, current.toPosition, eased)
    controls.target.lerpVectors(current.fromTarget, current.toTarget, eased)
    controls.update()
    if (current.t === 1) flight.current = null
    else invalidate()
  })
  return null
}

/**
 * Pans the camera and its orbit target together by every move of `point`, eased like the robot model's own motion,
 * so the robot stays where it is on screen while the user may still orbit and zoom around it.
 */
function FollowCamera({ follow }: { follow?: TwinFollow | null }) {
  const camera = useThree(state => state.camera)
  const controls = useThree(state => state.controls) as unknown as { target: Vector3; update: () => void } | null
  const invalidate = useThree(state => state.invalidate)
  const last = useRef<{ id: string; point: Vector3 } | null>(null)
  const pending = useRef(new Vector3())
  const id = follow?.id ?? null
  const [x, y, z] = follow?.point ?? [NaN, NaN, NaN]
  useEffect(() => {
    if (id === null) { last.current = null; pending.current.set(0, 0, 0); return }
    const next = new Vector3(x, y, z)
    if (last.current?.id === id) pending.current.add(next.clone().sub(last.current.point))
    else pending.current.set(0, 0, 0)
    last.current = { id, point: next }
    invalidate()
  }, [id, x, y, z, invalidate])
  useFrame((_, delta) => {
    if (!controls || pending.current.lengthSq() < 1e-10) return
    const step = pending.current.lengthSq() < 1e-6 ? pending.current.clone() : pending.current.clone().multiplyScalar(1 - Math.exp(-4 * delta))
    camera.position.add(step)
    controls.target.add(step)
    controls.update()
    pending.current.sub(step)
    invalidate()
  })
  return null
}

/**
 * The campus does not move, so its shadow map is drawn once, after the model
 * is in the scene, instead of every frame. Robots cast no map shadow (they
 * carry a contact blob, see RobotModel).
 */
function useStaticShadows() {
  // `shadowMap.autoUpdate` is switched off when the canvas is created (TwinScene's onCreated).
  const get = useThree(state => state.get)
  return useCallback(() => {
    const { gl, invalidate } = get()
    gl.shadowMap.needsUpdate = true
    invalidate()
  }, [get])
}

function StaticCampus({ modelKey }: { modelKey?: CampusModelKey }) {
  const bake = useStaticShadows()
  return <CampusModel modelKey={modelKey} onLoaded={bake} />
}


/** Feeds the `?perf=1` overlay: frames actually drawn and `renderer.info` of the last one. */
function PerfProbe({ onPerf }: { onPerf: (sample: TwinPerfSample) => void }) {
  const gl = useThree(state => state.gl)
  const window = useRef({ frames: 0, start: 0 })
  useFrame(() => {
    const current = window.current
    const now = performance.now()
    if (!current.start) { window.current = { frames: 0, start: now }; return }
    current.frames++
    if (now - current.start < 500) return
    const { render, memory } = gl.info
    onPerf({ fps: Math.round(current.frames * 1000 / (now - current.start)), calls: render.calls, triangles: render.triangles, textures: memory.textures, geometries: memory.geometries })
    window.current = { frames: 0, start: now }
  }, 1)
  return null
}

const ground = (pose: MapPose, transform?: Affine2D, groundY = 0): [number, number, number] => {
  const { position } = transform ? mapToScenePose({ x: pose.x, y: pose.y, yaw: 0 }, transform) : mapToScene({ x: pose.x, y: pose.y, yaw: 0 })
  return [position[0], groundY, position[2]]
}

function Marker({ position, color, label, number, emphasis, showLabel, fixedLabel = false, transform, groundY, scale = 1 }: { position: MapPose; color: string; label: string; number: string; emphasis: 'target' | 'selected' | null; showLabel: boolean; fixedLabel?: boolean; transform?: Affine2D; groundY?: number; scale?: number }) {
  return (
    <group position={ground(position, transform, groundY)} scale={scale}>
      <mesh position={[0, 0.03, 0]} rotation={fixedLabel ? [-Math.PI / 2, 0, 0] : [0, 0, 0]}>
        {fixedLabel ? <ringGeometry args={[0.6 * PATROL_MODEL_SCALE, 0.7 * PATROL_MODEL_SCALE, 48]} /> : <cylinderGeometry args={[emphasis ? 0.34 : 0.26, emphasis ? 0.34 : 0.26, 0.06, 32]} />}
        {fixedLabel ? <meshBasicMaterial color="#7dc7e8" toneMapped={false} /> : <meshStandardMaterial color={color} />}
      </mesh>
      {emphasis && (
        <mesh position={[0, 0.07, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.45, 0.52, 40]} />
          <meshBasicMaterial color={emphasis === 'selected' ? '#1f314d' : '#2f62b8'} transparent opacity={0.75} />
        </mesh>
      )}
      <Html position={[0, fixedLabel ? 0.06 : 0.45, 0]} center distanceFactor={fixedLabel ? undefined : 14 * scale} zIndexRange={[10, 0]}>
        <span aria-label={fixedLabel ? `Điểm point ${number}` : undefined} className={`pointer-events-none inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold whitespace-nowrap ${fixedLabel ? 'text-[#40546f]' : emphasis === 'target' ? 'bg-[#2f62b8] text-white shadow-sm' : emphasis === 'selected' ? 'bg-[#1f314d] text-white shadow-sm' : 'bg-white/90 text-[#40546f] shadow-sm'}`}>
          <span className="tabular-nums">{number}</span>
          {!fixedLabel && (showLabel || emphasis) && <span>{label}</span>}
        </span>
      </Html>
    </group>
  )
}

/**
 * POIs in order, the end point, and the current target. A fixed-order Tour draws no line between POIs: the real Nav2
 * path is not known here, and a straight line through walls would pretend it is (scope §11.3). A voting Tour has no
 * order to read from the numbers, so it draws thin straight connectors for the order driven and the next leg; they say
 * which POI follows which, not the path the robot takes.
 */
function Route({ route, selectedStopId, showLabels }: { route: TwinRoute; selectedStopId?: string | null; showLabels: boolean }) {
  const place = { transform: route.transform, groundY: route.groundY, scale: route.markerScale ?? 1 }
  return (
    <group>
      {route.legs?.map((leg, index) => <Line key={`${leg.kind}-${index}`} name={`tour-leg-${leg.kind}`}
        points={[ground(leg.from, route.transform, (route.groundY ?? 0) + 0.04), ground(leg.to, route.transform, (route.groundY ?? 0) + 0.04)]}
        color={leg.kind === 'next' ? '#2f62b8' : '#2f8f6b'} lineWidth={leg.kind === 'next' ? 3 : 2} dashed={leg.kind === 'next'} dashSize={0.3} gapSize={0.2}
        transparent opacity={leg.kind === 'next' ? 0.95 : 0.6} />)}
      {route.stops.map((stop, index) => (
        <Marker key={stop.id} position={stop.position} color={STOP_COLOR[stop.status]} label={stop.name} number={String(index + 1)} showLabel={showLabels} {...place} emphasis={stop.id === selectedStopId ? 'selected' : route.heading === 'poi' && route.targetIndex === index ? 'target' : null} />
      ))}
      <Marker position={route.endPoint.position} color="#1f314d" label={`Kết thúc · ${route.endPoint.name}`} number="⚑" showLabel={showLabels} {...place} emphasis={route.heading === 'end' ? 'target' : null} />
    </group>
  )
}

/**
 * The WebGL half of the operational twin. Kept apart from the DOM wrapper so
 * tests can replace it: jsdom has no WebGL (web/AGENTS.md §5).
 */
/** Draws one frame whenever the loop mode changes, e.g. back on screen after updates arrived while hidden. */
function RenderOnResume({ frameloop }: { frameloop: string }) {
  const invalidate = useThree(state => state.invalidate)
  useEffect(() => { if (frameloop !== 'never') invalidate() }, [frameloop, invalidate])
  return null
}

/** Lowers the resolution while frames are slow and restores it when they recover, inside [DPR_MIN, DPR_MAX]. */
function AdaptiveResolution() {
  const setDpr = useThree(state => state.setDpr)
  return <PerformanceMonitor bounds={() => [45, 58]} onDecline={() => setDpr(DPR_MIN)} onIncline={() => setDpr(DPR_MAX)} />
}

export function TwinScene({ robots, route, selectedStopId, overhead, showLabels, modelKey, syntheticPatrol = false, patrolPaths = [], seconds = 0, onSelectRobot, heat = {}, viewMode = 'scene', sensors = false, showCameras = false, cameraPoint = 0, onSelectCamera, tool = 'select', focus, showRoute, frameloop = 'always', onPerf, follow, trails = [] }: TwinSceneProps) {
  // The fitted campus models (NVH tầng 6, FPT HCM tầng 1) share the dark stage, the baked sun shadow and the orbit range.
  const fpt = modelKey === 'fpt-hcm-f1'
  const campusView = modelKey === 'nvh-v3' || fpt
  const viewYaw = fpt ? FPT_VIEW_YAW : CAMPUS_VIEW_YAW
  const lookY = fpt ? 0.1 : 0.6
  const viewX = (overhead ? -0.01 : -14) * Math.cos(viewYaw)
  const viewZ = (overhead ? 0.01 : 14) * Math.sin(viewYaw)
  return (
    <Canvas
      key={String(overhead)}
      dpr={[DPR_MIN, DPR_MAX]}
      frameloop={frameloop}
      performance={{ min: DPR_MIN / DPR_MAX }}
      shadows={campusView ? { type: PCFShadowMap } : false}
      camera={{ position: campusView ? [viewX, overhead ? 28 : 24.25, viewZ] : overhead ? [0, 21, 0.01] : [5, 17, 12], fov: 42 }}
      onCreated={({ camera, size, gl }) => {
        // The campus shadow map is baked once the model is loaded (StaticCampus), not every frame.
        if (gl) gl.shadowMap.autoUpdate = false
        if (!campusView) return
        // NVH: keep the garden at the bottom. FPT: the 20-unit long side across the frame. Both leave room on narrow screens.
        const distance = fpt ? Math.max(18, 32 * size.height / size.width) : Math.max(28, 30 * size.height / size.width + 4)
        const offset = overhead ? 0.01 : distance / 2
        camera.position.set(-offset * Math.cos(viewYaw), lookY + distance * (overhead ? 1 : Math.sqrt(3) / 2), offset * Math.sin(viewYaw))
        camera.lookAt(0, lookY, 0)
      }}
      fallback={<p className="p-8 text-sm text-[#40546f]">Trình duyệt chưa hỗ trợ WebGL. Vị trí robot vẫn có trong bảng thông tin.</p>}
    >
      {/* Slow frames lower the resolution until they recover; AdaptiveDpr drops it to the floor while the camera moves. */}
      <AdaptiveResolution />
      <AdaptiveDpr />
      <RenderOnResume frameloop={frameloop} />
      {onPerf && <PerfProbe onPerf={onPerf} />}
      <color attach="background" args={[campusView ? '#20313f' : '#edf2fa']} />
      {modelKey === 'nvh-v3' ? <CampusLighting /> : fpt ? <FptLighting /> : <group><ambientLight intensity={1.5} /><directionalLight position={[5, 12, 6]} intensity={2} /></group>}
      <Grid position={[0, -0.32, 0]} rotation={[0, campusView ? viewYaw : 0, 0]} args={[26, 26]} cellSize={1} cellColor={campusView ? '#2d4353' : '#dce9fb'} sectionSize={5} sectionColor={campusView ? '#415e72' : '#b8c9e0'} fadeDistance={38} />
      <SceneRuler enabled={tool === 'measure'}><StaticCampus modelKey={modelKey} /></SceneRuler>
      {fpt && <FptDecor />}
      {syntheticPatrol && <group>
        {showCameras && onSelectCamera && <PointCameras selected={cameraPoint} onSelect={onSelectCamera} />}
        {mergeFleetRoutes(patrolPaths).map(path => <FleetPathLine key={path.id} route={path} seconds={seconds} />)}
        {patrolPaths.filter(path => path.points.length > 1).filter((path, i, all) => all.findIndex(other => other.points.at(-1)?.x === path.points.at(-1)?.x && other.points.at(-1)?.y === path.points.at(-1)?.y) === i).map(path => {
          const point = path.points.at(-1)!, { position } = mapToScenePose({ ...point, yaw: 0 }, PATROL_TRANSFORM)
          return <mesh key={path.id} name="robot-destination-ring" position={[position[0], ROUTE_SURFACE_Y + 0.002, position[2]]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.6 * PATROL_MODEL_SCALE, 0.7 * PATROL_MODEL_SCALE, 48]} /><meshBasicMaterial color="#7dc7e8" toneMapped={false} transparent opacity={0.95} depthWrite={false} />
          </mesh>
        })}
        {viewMode === 'heatmap' && Object.entries(heat).filter(([,count]) => count > 0).map(([id, count]) => {
          const p = nodePoint(Number(id)), { position } = mapToScenePose({ ...p, yaw: 0 }, PATROL_TRANSFORM)
          return <mesh key={id} position={[position[0], PATROL_FLOOR_Y + 0.025, position[2]]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[0.08, 12]} /><meshBasicMaterial color="#f97316" transparent opacity={Math.min(0.75, 0.15 + count * 0.05)} /></mesh>
        })}
        {showLabels && PATROL_POIS.map(p => {
          const { position } = mapToScenePose({ ...p, yaw: 0 }, PATROL_TRANSFORM)
          return <group key={p.poi} position={[0, PATROL_FLOOR_Y, 0]}><Marker position={{ x: position[0], y: -position[2] }} color="#5997b4" label="60 giây" number={String(p.poi)} showLabel={showLabels} emphasis={null} fixedLabel /></group>
        })}
      </group>}
      {trails.map(trail => <Line key={trail.id} name="robot-trail" points={trail.points.map(([px, py, pz]) => [px, py + 0.03, pz] as ScenePoint)}
        color={trail.color} lineWidth={3} transparent opacity={0.7} depthWrite={false} />)}
      {route && (showRoute ?? showLabels) && <Route route={route} selectedStopId={selectedStopId} showLabels={showLabels} />}
      {robots.map((robot) => { const synthetic = robot.synthetic ?? syntheticPatrol; return (
        <RobotModel key={robot.id} livePose={robot.livePose} cad={synthetic} onSelect={onSelectRobot ? () => onSelectRobot(robot.id) : undefined} pose={{ x: robot.pose.x, y: robot.pose.y, yaw: robot.pose.yaw ?? 0 }} transform={robot.transform} accent={robot.color} pulse={robot.active && !robot.stale} dimmed={robot.stale || robot.synthetic === true || (!robot.focused && Boolean(route))} stale={robot.stale} headYaw={robot.headYaw} scale={robot.scale} groundY={robot.groundY} exactPose={robot.exactPose} showDirection={!synthetic}>
          {synthetic && viewMode === 'traffic' && <mesh position={[0,0.025,0]} rotation={[-Math.PI/2,0,0]}><ringGeometry args={[0.72,0.85,40]}/><meshBasicMaterial color={robot.traffic==='hold'?'#dc2626':robot.traffic==='yield'?'#f59e0b':'#16a34a'} transparent opacity={0.75}/></mesh>}
          {synthetic && sensors && <mesh position={[0,0.02,0]} rotation={[-Math.PI/2,0,0]}><ringGeometry args={[0.2,4,48,1,-Math.PI*0.75,Math.PI*1.5]}/><meshBasicMaterial color={robot.color} transparent opacity={0.06} depthWrite={false}/></mesh>}
          {/* A robot drawn to scale is a few pixels across on the whole floor, often behind a corridor
              wall: a halo drawn through walls finds it. Stale uses the label's amber; grey vanishes on the floor. */}
          {!synthetic && <mesh name="robot-locator" position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={10}>
            <ringGeometry args={[1.5, 1.9, 48]} />
            <meshBasicMaterial color={robot.stale ? '#d69412' : robot.color} transparent opacity={0.9} depthTest={false} depthWrite={false} toneMapped={false} />
          </mesh>}
          {/* Fixed pixel size, lifted above the robot: a label that grows with zoom covers the robot it names. */}
          <Html position={[0, 1.1, 0]} center zIndexRange={[20, 10]}>
            {synthetic ? <span style={{ backgroundColor: robot.color }} className={`pointer-events-none inline-block -translate-y-5 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold whitespace-nowrap text-white shadow-sm ${robot.synthetic ? 'opacity-75' : ''}`}>{robot.name}{robot.synthetic ? ' · Mô phỏng' : ''}</span>
              : <span className="pointer-events-none flex -translate-y-6 flex-col items-center">
                <span className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold whitespace-nowrap shadow-sm ${robot.stale ? 'bg-[#fff8e6] text-[#8a5a06]' : robot.focused ? 'bg-[#1f314d] text-white' : 'bg-white/90 text-[#40546f]'}`}>
                  {robot.name}{robot.labelNote ? ` · ${robot.labelNote}` : robot.stale ? ' · dữ liệu cũ' : robot.statusLabel ? ` · ${robot.statusLabel}` : ''}
                </span>
                <span aria-hidden="true" className={`h-0 w-0 border-x-[5px] border-t-[7px] border-x-transparent ${robot.stale ? 'border-t-[#fff8e6]' : robot.focused ? 'border-t-[#1f314d]' : 'border-t-white/90'}`} />
              </span>}
          </Html>
        </RobotModel>
      ) })}
      <OrbitControls makeDefault regress enabled={tool !== 'measure'} mouseButtons={{ LEFT: tool === 'pan' ? MOUSE.PAN : MOUSE.ROTATE, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN }} touches={{ ONE: tool === 'pan' ? TOUCH.PAN : TOUCH.ROTATE, TWO: TOUCH.DOLLY_PAN }} target={campusView ? [0, lookY, 0] : [0, 0, 0]} minDistance={campusView ? 1.5 : 6} maxDistance={campusView ? 80 : 32} maxPolarAngle={Math.PI / 2.1} />
      <FocusCamera focus={focus} />
      <FollowCamera follow={follow} />
    </Canvas>
  )
}

/** Props are kept stable by the caller (memoised robots), so an unchanged frame does not re-render the scene. */
export default memo(TwinScene)
