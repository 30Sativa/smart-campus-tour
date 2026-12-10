import { AlertTriangle, Compass } from 'lucide-react'
import type { KeyboardEvent } from 'react'
import type { PoiDetail, StudentRobotPose } from '../student-types'

interface Student2DMapProps {
  pois: PoiDetail[]
  currentPoi?: PoiDetail
  nextPoi?: PoiDetail
  /** `null`: live positions are on but there is nothing trustworthy to draw; the robot is not shown. */
  robotPose?: StudentRobotPose | null
  /** ADR-0091: a stop on the drawing opens its card. Without it the stops are only drawn. */
  onSelectPoi?: (poi: PoiDetail) => void
}

type PlacedPoi = PoiDetail & { x: number; y: number }

/** The map uses the same campus palette as the invited viewer workspace. */
const C = {
  ground: 'var(--st-stage)',
  grid: 'var(--st-stage-control)',
  building: 'var(--st-stage-label)',
  buildingLine: 'var(--st-stage-control)',
  label: 'var(--st-stage-secondary)',
  accent: 'var(--st-primary)',
  next: 'var(--st-stage-ink)',
  white: 'var(--st-stage-ink)',
  water: 'var(--st-stage-label)',
}

export function Student2DMap({
  pois,
  currentPoi,
  nextPoi,
  robotPose: robotPoseProp = { x: 50, y: 50, heading: 0, isStale: false, lastUpdatedAt: '' },
  onSelectPoi,
}: Student2DMapProps) {
  const hasRobot = robotPoseProp !== null
  const robotPose = robotPoseProp ?? { x: 50, y: 50, heading: 0, isStale: false, lastUpdatedAt: '' }
  // Toạ độ bản đồ từ 0 đến 100% -> nhân tỉ lệ lên viewBox 1000 x 700
  const scaleX = (val: number) => (val / 100) * 1000
  const scaleY = (val: number) => (val / 100) * 700

  const robotX = scaleX(robotPose.x)
  const robotY = scaleY(robotPose.y)

  // ADR-0091: a stop without a measured spot on the drawing is left off it, never drawn at a guessed one.
  const placed = pois.filter((p): p is PlacedPoi => p.x !== undefined && p.y !== undefined)
  const spot = (poi: PoiDetail | undefined) => placed.find((p) => p.id === poi?.id)
  // Tuyến đường nối các POI
  const routePoints = placed.map((p) => `${scaleX(p.x)},${scaleY(p.y)}`).join(' ')
  // ADR-0065: a voting Tour has no fixed order, so only the next leg is drawn, from where the robot is now.
  const voting = pois.some((p) => p.progress)
  const passed = (poi: PoiDetail) => poi.progress === 'VISITED' || poi.progress === 'SKIPPED'
  const legTo = spot(nextPoi)
  const legFrom = voting && legTo ? spot(currentPoi) ?? (currentPoi ? null : hasRobot ? robotPose : null) : null

  return (
    <div className="st-map">
      <div className="st-map__head">
        <span className="st-mono"><Compass size={15} />Bản đồ 2D Khuôn viên (Thời gian thực)</span>
        {!hasRobot && (
          <span className="st-map__stale">
            <AlertTriangle size={12} />
            <span>Chưa có vị trí robot</span>
          </span>
        )}
        {hasRobot && robotPose.isStale && (
          <span className="st-map__stale">
            <AlertTriangle size={12} />
            <span>Vị trí tạm gián đoạn</span>
          </span>
        )}
      </div>

      <div className="st-map__canvas">
        {/* With buttons inside, the drawing is a group: an image hides its children from assistive technology. */}
        <svg viewBox="0 0 1000 700" preserveAspectRatio="xMidYMid slice" role={onSelectPoi ? 'group' : 'img'} aria-label="Bản đồ khuôn viên với vị trí robot và các điểm tham quan">
          <defs>
            <pattern id="campus-grid" width="50" height="50" patternUnits="userSpaceOnUse">
              <path d="M 50 0 L 0 0 0 50" fill="none" stroke={C.grid} strokeWidth="1" />
            </pattern>
            <radialGradient id="robot-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={C.accent} stopOpacity="0.55" />
              <stop offset="100%" stopColor={C.accent} stopOpacity="0" />
            </radialGradient>
          </defs>

          <rect width="1000" height="700" fill={C.ground} />
          <rect width="1000" height="700" fill="url(#campus-grid)" />

          {/* Khu Công viên / Hồ trung tâm */}
          <path d="M 380 280 C 450 260, 560 300, 540 400 C 510 480, 420 460, 370 420 Z" fill={C.water} stroke={C.buildingLine} strokeWidth="1.5" />
          <text x="455" y="370" fill={C.label} fontSize="13" textAnchor="middle">Hồ Sen Sinh Thái</text>

          <rect x="80" y="350" width="160" height="110" rx="8" fill={C.building} stroke={C.buildingLine} strokeWidth="2" />
          <text x="160" y="410" fill={C.label} fontSize="13" textAnchor="middle">Giảng Đường A</text>

          <rect x="420" y="100" width="200" height="130" rx="10" fill={C.building} stroke={C.buildingLine} strokeWidth="2" />
          <text x="520" y="170" fill={C.label} fontSize="14" textAnchor="middle">Thư Viện Thông Minh</text>

          <rect x="720" y="80" width="200" height="150" rx="10" fill={C.building} stroke={C.buildingLine} strokeWidth="2" />
          <text x="820" y="160" fill={C.label} fontSize="13" textAnchor="middle">Khu Hiệu Bộ</text>

          <rect x="720" y="440" width="180" height="160" rx="12" fill={C.building} stroke={C.buildingLine} strokeWidth="2" />
          <text x="810" y="525" fill={C.label} fontSize="13" textAnchor="middle">Khu Thể Thao</text>

          {/* Tuyến đường: cả tuyến theo thứ tự, hoặc chỉ chặng kế tiếp khi học sinh bầu điểm */}
          {!voting && <polyline points={routePoints} fill="none" stroke={C.accent} strokeWidth="3" strokeDasharray="8 9" strokeLinecap="round" opacity="0.85" />}
          {legFrom && legTo && <line data-testid="next-leg" x1={scaleX(legFrom.x)} y1={scaleY(legFrom.y)} x2={scaleX(legTo.x)} y2={scaleY(legTo.y)}
            stroke={C.accent} strokeWidth="3" strokeDasharray="8 9" strokeLinecap="round" opacity="0.85" />}

          {/* Điểm POI */}
          {placed.map((poi) => {
            const isCurrent = currentPoi?.id === poi.id
            const isNext = nextPoi?.id === poi.id
            const px = scaleX(poi.x)
            const py = scaleY(poi.y)

            return (
              <g key={poi.id} opacity={passed(poi) && !isCurrent ? 0.5 : 1} data-progress={poi.progress ?? undefined}
                {...(onSelectPoi ? {
                  role: 'button', tabIndex: 0, className: 'st-map__poi', 'aria-label': `${poi.title}, xem thông tin điểm`,
                  onClick: () => onSelectPoi(poi),
                  onKeyDown: (event: KeyboardEvent) => {
                    if (event.key !== 'Enter' && event.key !== ' ') return
                    event.preventDefault()
                    onSelectPoi(poi)
                  },
                } : {})}>
                {isCurrent && <circle cx={px} cy={py} r="16" fill={C.accent} opacity="0.35" className="st-map__ping" />}
                <circle
                  cx={px}
                  cy={py}
                  r="15"
                  fill={isCurrent ? C.accent : isNext ? C.next : C.ground}
                  stroke={isCurrent ? C.accent : isNext ? C.next : C.buildingLine}
                  strokeWidth="2"
                />
                <text x={px} y={py + 4.5} fill={isCurrent || isNext ? C.ground : C.white} fontSize="12" fontWeight="600" textAnchor="middle">
                  {poi.order}
                </text>
                <text x={px} y={py + 34} fill={isCurrent ? C.accent : C.label} fontSize="13" fontWeight={isCurrent ? 600 : 400} textAnchor="middle">
                  {poi.title}
                </text>
              </g>
            )
          })}

          {/* Robot */}
          {hasRobot && <g transform={`translate(${robotX}, ${robotY})`} opacity={robotPose.isStale ? 0.55 : 1}>
            <circle cx="0" cy="0" r="36" fill="url(#robot-glow)" />
            <g transform={`rotate(${robotPose.heading})`}>
              <path d="M 0 0 L -18 -44 L 18 -44 Z" fill={C.accent} opacity="0.3" />
              <line x1="0" y1="0" x2="0" y2="-36" stroke={C.accent} strokeWidth="2.5" strokeLinecap="round" />
            </g>
            <circle cx="0" cy="0" r="13" fill={C.white} stroke={C.accent} strokeWidth="3" />
            <circle cx="0" cy="0" r="4.5" fill={C.ground} />
            <text x="0" y="28" fill={C.white} fontSize="12" textAnchor="middle">
              ROBOT AMR
            </text>
          </g>}
        </svg>
      </div>

      <div className="st-map__foot">
        <div className="st-legend">
          <span><i className="st-legend__current" />Điểm hiện tại</span>
          <span><i className="st-legend__next" />Điểm kế tiếp</span>
          <span><i className="st-legend__robot" />Robot AMR</span>
          {voting ? <><span><i className="st-legend__route" />Chặng tiếp theo</span><span>Điểm mờ: đã tham quan</span></>
            : <span><i className="st-legend__route" />Tuyến đường</span>}
        </div>
        <span className="st-mono">Tọa độ thực từ ROS 2 Nav2</span>
      </div>
    </div>
  )
}
