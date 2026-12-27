/**
 * Catalog of the CampusTour robot parts: the Digital Twin colours its robot
 * model with it, and the public Home page (section 04 / Công nghệ) takes the
 * same model apart with it (`landing/robot-explode/parts.ts`).
 *
 * `public/models/robot/campus-amr-explode.glb` is built from the per-part STL
 * export of the SolidWorks assembly `A_Full_Xe - Copy.SLDASM` by
 * `web/scripts/build-robot-explode-glb.py`. Every node in it is named
 * `<group>__<nn>`; this file gives each group its label, its colour and the
 * direction it moves when the robot is taken apart. Model units are metres,
 * origin on the floor under the middle of the robot, +Y up, +Z the front.
 */

export type PartGroupId =
  | 'frame' | 'lid' | 'shell' | 'lowershell' | 'screw'
  | 'wheel' | 'motor' | 'caster'
  | 'driver' | 'drv' | 'pc' | 'pcb' | 'battery'
  | 'sonar' | 'camera' | 'screen'
  | 'lidar' | 'column' | 'pantilt' | 'head' | 'quest'

export type Vec3 = readonly [number, number, number]

export type ExplodeRule =
  /** Stays where it is: everything else is taken off it. */
  | { kind: 'fixed' }
  /** Lifted straight up; `spread` also pushes it out along its own horizontal offset. */
  | { kind: 'up'; distance: number; spread?: number }
  /** Pulled out through the nearest side of the body (or a corner), optionally lifted or lowered. */
  | { kind: 'out'; distance: number; lift?: number }
  /** Pan-tilt head: lifted, and its stacked parts pulled apart vertically. */
  | { kind: 'stack'; distance: number; from: number; gain: number }

export type PartGroup = {
  id: PartGroupId
  label: string
  body: string
  color: string
  metalness: number
  roughness: number
  explode: ExplodeRule
  /**
   * Moves as one block (a board with its components) instead of piece by
   * piece: `true` for the whole group, `'side'` for one block on each side of
   * the robot (two identical boards, one left and one right).
   */
  rigid?: boolean | 'side'
  /** Every piece of the group makes one move together (the screws). */
  together?: boolean
}

export const PART_GROUPS: readonly PartGroup[] = [
  { id: 'frame', label: 'Khung xe', body: 'Khung nhôm chịu lực ở giữa robot; mọi bộ phận khác bắt vào khung này.', color: '#a9b4bc', metalness: 0.75, roughness: 0.35, explode: { kind: 'fixed' } },
  { id: 'lid', label: 'Nắp trên', body: 'Tấm nắp đậy khoang điện tử, đồng thời là mặt đỡ trụ giữ đầu camera.', color: '#dfe6ea', metalness: 0.1, roughness: 0.55, explode: { kind: 'up', distance: 0.5 } },
  { id: 'shell', label: 'Vỏ trên', body: 'Các tấm vỏ, góc bo và tấm đệm bao quanh nửa trên thân xe, che khoang điện tử.', color: '#eef2f4', metalness: 0.08, roughness: 0.6, explode: { kind: 'out', distance: 0.58 } },
  { id: 'lowershell', label: 'Vỏ dưới', body: 'Các tấm vỏ và góc bo ở nửa dưới thân xe, ôm quanh bánh xe và động cơ.', color: '#8f989f', metalness: 0.2, roughness: 0.55, explode: { kind: 'out', distance: 0.58 } },
  { id: 'screw', label: 'Ốc vít', body: '32 con ốc giữ các tấm vỏ vào khung.', color: '#a9b3ba', metalness: 0.85, roughness: 0.3, explode: { kind: 'out', distance: 0.72 }, together: true },
  { id: 'sonar', label: 'Cảm biến siêu âm JSN-SR04T', body: 'Bốn cảm biến siêu âm chống nước ở bốn góc, đo khoảng cách tới vật cản quanh robot.', color: '#3b6f8f', metalness: 0.3, roughness: 0.5, explode: { kind: 'out', distance: 0.4 } },
  { id: 'camera', label: 'Camera phía trước', body: 'Camera gắn trên giá ở mũi xe, nhìn về hướng robot di chuyển.', color: '#15191c', metalness: 0.4, roughness: 0.35, explode: { kind: 'out', distance: 0.34 } },
  { id: 'screen', label: 'Màn hình', body: 'Màn hình phía trước thân xe.', color: '#0a0f12', metalness: 0.2, roughness: 0.2, explode: { kind: 'out', distance: 0.46 } },
  { id: 'wheel', label: 'Bánh xe chủ động', body: 'Hai bánh dẫn động hai bên; robot rẽ bằng cách quay hai bánh với tốc độ khác nhau.', color: '#20262b', metalness: 0.1, roughness: 0.85, explode: { kind: 'out', distance: 0.3 } },
  { id: 'caster', label: 'Bánh xe phụ', body: 'Bốn bánh tự lựa ở các góc giữ thân xe cân bằng.', color: '#2b3238', metalness: 0.2, roughness: 0.7, explode: { kind: 'out', distance: 0.16, lift: -0.12 } },
  { id: 'motor', label: 'Động cơ bước 57HS22', body: 'Hai động cơ bước 57 mm, mô-men 2,2 N·m, mỗi động cơ quay một bánh chủ động.', color: '#4a535b', metalness: 0.6, roughness: 0.4, explode: { kind: 'out', distance: 0.15 } },
  { id: 'driver', label: 'Driver động cơ HBS86H', body: 'Hai bộ driver cấp dòng cho hai động cơ bước theo lệnh từ mạch điều khiển.', color: '#1f63b5', metalness: 0.35, roughness: 0.45, explode: { kind: 'up', distance: 0.26, spread: 0.5 } },
  { id: 'pc', label: 'Máy tính Beelink mini PC', body: 'Máy tính trên robot chạy phần mềm tự hành, định vị và gửi dữ liệu về hệ thống vận hành.', color: '#1d2328', metalness: 0.4, roughness: 0.4, explode: { kind: 'up', distance: 0.36, spread: 0.3 }, rigid: true },
  { id: 'pcb', label: 'Mạch điều khiển', body: 'Board vi điều khiển nối động cơ trái/phải, bốn cảm biến siêu âm, IMU và hai trục pan/tilt.', color: '#1f7a4f', metalness: 0.2, roughness: 0.6, explode: { kind: 'up', distance: 0.3, spread: 0.3 }, rigid: true },
  { id: 'drv', label: 'Mạch driver pan/tilt', body: 'Hai mạch driver bước nhỏ điều khiển hai trục quay của đầu camera.', color: '#5b3f8c', metalness: 0.25, roughness: 0.55, explode: { kind: 'up', distance: 0.32, spread: 0.6 }, rigid: 'side' },
  { id: 'battery', label: 'Pin', body: 'Khối pin cấp điện cho động cơ, máy tính và các mạch trên robot.', color: '#2c4f7c', metalness: 0.2, roughness: 0.5, explode: { kind: 'up', distance: 0.22, spread: 0.8 }, rigid: true },
  { id: 'lidar', label: 'Cảm biến LiDAR', body: 'LiDAR trên nắp xe quét quanh robot để định vị, tránh vật cản và bám theo tuyến tham quan.', color: '#2b3138', metalness: 0.35, roughness: 0.4, explode: { kind: 'up', distance: 0.7 } },
  { id: 'column', label: 'Thân trụ', body: 'Trụ đứng nâng đầu camera lên ngang tầm mắt người.', color: '#eef2f4', metalness: 0.08, roughness: 0.55, explode: { kind: 'up', distance: 0.82 } },
  { id: 'pantilt', label: 'Cụm đầu pan-tilt', body: 'Đế xoay, khung và hai trục pan/tilt cho phép xoay và gật đầu camera.', color: '#eef2f4', metalness: 0.08, roughness: 0.55, explode: { kind: 'stack', distance: 0.98, from: 0.85, gain: 1.6 } },
  { id: 'head', label: 'Mô hình đầu', body: 'Giá đỡ hình đầu người, giữ kính Meta Quest 3 đúng tư thế đeo.', color: '#f5f7f9', metalness: 0.05, roughness: 0.6, explode: { kind: 'stack', distance: 0.98, from: 0.85, gain: 1.6 } },
  { id: 'quest', label: 'Kính Meta Quest 3', body: 'Kính đeo trên mô hình đầu truyền góc nhìn của chuyến đi tới học sinh.', color: '#e9ecef', metalness: 0.15, roughness: 0.45, explode: { kind: 'stack', distance: 1.12, from: 0.85, gain: 1.6 } },
]

const BY_ID = new Map(PART_GROUPS.map(group => [group.id, group]))

export function partGroup(id: PartGroupId): PartGroup {
  const group = BY_ID.get(id)
  if (!group) throw new Error(`Unknown robot part group: ${id}`)
  return group
}

/** `shell__07` -> `shell`; null for a node that is not a catalogued part. */
export function groupOfNode(name: string): PartGroupId | null {
  const id = name.split('__')[0]
  return BY_ID.has(id as PartGroupId) ? (id as PartGroupId) : null
}
