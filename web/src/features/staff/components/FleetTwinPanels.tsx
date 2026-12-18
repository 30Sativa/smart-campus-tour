import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Navigation, Video, X } from 'lucide-react'
import { dotClass, toneClass, type StatusTone } from '../../../components/ui/status-tone'
import { buttonClass } from '../../../components/ui/ui-classes'
import { LiveCamera } from '../operations/live/LiveCamera'
import type { RunningTour } from '../operations/hooks'
import { bucketOf, clockText, FLEET_BUCKETS, tourSituation, type FleetAlert, type FleetBucket, type FleetEvent } from './fleet-dashboard'
import { ageText, type RealRobotView } from './fleet-twin'

/**
 * The panels around the Staff Digital Twin's 3D view, laid out like a fleet control room: the fleet on the left,
 * the robot in view on the right, the running Tours and the status split below. They only print what the hub and
 * the Tour list returned.
 */
export function DashPanel({ title, action, children, className = '' }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={`flex min-h-0 flex-col rounded-2xl border border-[#e2e8f0] bg-white shadow-xs ${className}`}>
      <header className="flex items-center gap-2 border-b border-[#f1f5f9] px-3.5 py-2.5">
        <h2 className="text-[13px] font-semibold text-[#0f172a]">{title}</h2>
        {action && <span className="ml-auto">{action}</span>}
      </header>
      <div className="min-h-0 flex-1 p-3.5 text-[13px] text-[#334155]">{children}</div>
    </section>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex items-center justify-between gap-3 py-1"><dt className="text-[#64748b]">{label}</dt><dd className="text-right font-semibold tabular-nums text-[#0f172a]">{children}</dd></div>
}

export function FleetOverviewPanel({ total, counts }: { total: number; counts: Record<FleetBucket, number> }) {
  return (
    <DashPanel title="Tổng quan đội robot">
      <dl aria-label="Số robot theo trạng thái">
        <Row label="Tổng robot thật"><span className="text-base">{total}</span></Row>
        {FLEET_BUCKETS.map(bucket => (
          <Row key={bucket.key} label={bucket.label}><span style={{ color: counts[bucket.key] ? bucket.color : undefined }}>{counts[bucket.key]}</span></Row>
        ))}
      </dl>
    </DashPanel>
  )
}

export function RobotListPanel({ views, selectedId, onSelect }: { views: RealRobotView[]; selectedId: string | null; onSelect: (view: RealRobotView) => void }) {
  return (
    <DashPanel title={`Robot thật (${views.length})`} className="max-h-[22rem]">
      {views.length === 0 ? <p className="text-[#64748b]">Chưa có robot thật nào báo về.</p>
        : <ul aria-label="Danh sách robot" className="-mx-1.5 -my-1 max-h-full space-y-0.5 overflow-y-auto">{views.map(view => {
          const on = view.robot.id === selectedId
          const bucket = FLEET_BUCKETS.find(item => item.key === bucketOf(view))!
          return (
            <li key={view.robot.id} aria-label={`Robot ${view.robot.id}`} className={`flex items-center gap-2 rounded-lg px-1.5 py-1 ${on ? 'bg-[#eff6ff]' : ''}`}>
              <button type="button" aria-pressed={on} onClick={() => onSelect(view)} className="flex min-w-0 flex-1 items-center gap-2 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]">
                <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: view.color }} />
                <b className="font-mono text-[#0f172a]">{view.robot.id}</b>
                <span className="ml-auto truncate text-xs text-[#64748b]">{!view.robot.pose ? 'Chưa gửi vị trí' : view.stale ? 'Dữ liệu cũ' : view.status.label}</span>
                <span className="sr-only">, {bucket.label}</span>
              </button>
              <button type="button" aria-label={`Bay tới ${view.robot.id}`} title={view.scenePoint ? `Bay tới ${view.robot.id}` : 'Robot chưa có trên bản đồ 3D này'} disabled={!view.scenePoint} onClick={() => onSelect(view)}
                className="grid size-7 shrink-0 place-items-center rounded-md text-[#475569] hover:bg-white hover:text-[#2563eb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] disabled:opacity-35">
                <Navigation size={14} aria-hidden="true" />
              </button>
            </li>
          )
        })}</ul>}
    </DashPanel>
  )
}

export function SystemPanel({ rows }: { rows: { label: string; value: string; tone: StatusTone }[] }) {
  return (
    <DashPanel title="Trạng thái hệ thống">
      <dl>{rows.map(row => (
        <Row key={row.label} label={row.label}><span className="inline-flex items-center gap-1.5 text-xs"><span aria-hidden="true" className={`size-2 rounded-full ${dotClass[row.tone]}`} />{row.value}</span></Row>
      ))}</dl>
    </DashPanel>
  )
}

export function AlertsPanel({ alerts, onSelect }: { alerts: FleetAlert[]; onSelect: (robotId: string) => void }) {
  return (
    <DashPanel title={`Cảnh báo${alerts.length ? ` (${alerts.length})` : ''}`}>
      {alerts.length === 0 ? <p className="text-[#64748b]">Không có cảnh báo.</p>
        : <ul aria-label="Cảnh báo robot" className="max-h-48 space-y-1.5 overflow-y-auto">{alerts.map(alert => (
          <li key={alert.id}>
            <button type="button" onClick={() => onSelect(alert.robotId)} className={`flex w-full items-start gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs ${toneClass[alert.tone]} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]`}>
              <b className="font-mono">{alert.robotId}</b><span>{alert.text}</span>
            </button>
          </li>
        ))}</ul>}
    </DashPanel>
  )
}

export function SelectedRobotPanel({ view, now, campusLabel, currentStop }: { view: RealRobotView | null; now: number; campusLabel: string; currentStop: string | null }) {
  return (
    <DashPanel title="Robot đang chọn">
      {!view ? <p className="text-[#64748b]">Chọn một robot trong danh sách.</p> : <div role="region" aria-label={`Chi tiết ${view.robot.id}`}>
        <p className="flex items-center gap-2">
          <span aria-hidden="true" className="size-2.5 rounded-full" style={{ background: view.color }} />
          <b className="font-mono text-[15px] text-[#0f172a]">{view.robot.id}</b>
          <span className={`ml-auto text-xs font-semibold ${view.stale ? 'text-[#8a5a06]' : 'text-[#40546f]'}`}>{!view.robot.pose ? 'Chưa gửi vị trí' : view.stale ? 'Dữ liệu cũ' : view.status.label}</span>
        </p>
        <dl className="mt-2 text-xs">
          <Row label="Bản đồ"><span className="font-mono font-normal">{view.robot.mapKey}</span></Row>
          {view.ageSeconds !== null && <Row label="Vị trí">{ageText(view.ageSeconds, now)}</Row>}
          {view.robot.batteryPercent !== null && <Row label="Pin">{Math.round(view.robot.batteryPercent)}%</Row>}
          {view.tour && <Row label="Tour"><Link to={`/staff/live/${view.tour.id}`} className="text-[#2563eb] hover:underline">{view.tour.name}</Link></Row>}
          {view.tour && currentStop && <Row label="Đang tới">{currentStop}</Row>}
        </dl>
        {view.robot.pose && !view.scenePoint && <p className="mt-1.5 text-xs text-[#8a5a06]">Bản đồ này chưa hiệu chỉnh với mô hình {campusLabel}.</p>}
        <details className="mt-2 text-xs text-[#40546f]">
          <summary className="cursor-pointer font-semibold text-[#64748b]">Chi tiết kỹ thuật</summary>
          <dl className="mt-1">
            {view.robot.pose ? <>
              <Row label="Vị trí ROS"><span className="font-mono font-normal">X {view.robot.pose.x.toFixed(2)} · Y {view.robot.pose.y.toFixed(2)} m</span></Row>
              <Row label="Hướng">{(view.robot.pose.yaw * 180 / Math.PI).toFixed(1)}°</Row>
            </> : <dd>Chưa có vị trí ROS.</dd>}
            <Row label="Khung toạ độ"><span className="font-mono font-normal">{view.robot.frameId}</span></Row>
          </dl>
        </details>
      </div>}
    </DashPanel>
  )
}

/** The robot's camera only on request: opening it asks for a Staff camera lease. */
export function CameraPanel({ robotId, open, onOpenChange }: { robotId: string | null; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <DashPanel title="Camera robot">
      {!robotId ? <p className="text-[#64748b]">Chưa chọn robot.</p>
        : open ? <div role="region" aria-label={`Camera ${robotId}`} className="-m-1.5 overflow-hidden rounded-xl bg-[#0f172a]">
          <div className="flex items-center gap-2 px-3 py-1.5 text-xs font-bold text-white"><Video size={13} aria-hidden="true" />Trực tiếp
            <button type="button" aria-label="Đóng camera robot" title="Đóng camera robot" onClick={() => onOpenChange(false)}
              className="ml-auto grid size-6 place-items-center rounded-md text-[#cbd5e1] hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4f8df7]"><X size={14} aria-hidden="true" /></button>
          </div>
          <LiveCamera robotCode={robotId} />
        </div>
          : <button type="button" title="Xem camera robot" className={buttonClass('secondary', 'sm')} onClick={() => onOpenChange(true)}><Video size={14} aria-hidden="true" />Xem camera robot</button>}
    </DashPanel>
  )
}

export function EventLogPanel({ events }: { events: FleetEvent[] }) {
  return (
    <DashPanel title="Nhật ký sự kiện" className="min-h-48 flex-1">
      {events.length === 0 ? <p className="text-[#64748b]">Chưa có thay đổi nào từ khi mở trang.</p>
        : <ol aria-label="Nhật ký sự kiện" className="max-h-72 space-y-1.5 overflow-y-auto text-xs">{events.map(event => (
          <li key={event.id} className="flex gap-2"><time className="shrink-0 font-mono text-[#64748b]">{clockText(event.at)}</time><span>{event.text}</span></li>
        ))}</ol>}
      <p className="mt-2 text-[11px] text-[#64748b]">Chỉ ghi những gì trang này thấy khi đang mở, không phải nhật ký Tour.</p>
    </DashPanel>
  )
}

export function RunningToursPanel({ tours, onShowRobot }: { tours: RunningTour[]; onShowRobot: (robotCode: string) => void }) {
  return (
    <DashPanel title={`Tour đang chạy (${tours.length})`} action={<Link to="/staff/live" className="text-xs font-semibold text-[#2563eb] hover:underline">Điều hành trực tiếp</Link>}>
      {tours.length === 0 ? <p className="text-[#64748b]">Không có Tour nào đang chạy.</p>
        : <div className="-mx-3.5 -my-2 overflow-x-auto"><table className="w-full text-left text-xs">
          <thead className="text-[#64748b]"><tr><th className="px-3.5 py-2 font-medium">Tour</th><th className="px-2 py-2 font-medium">Robot</th><th className="px-2 py-2 font-medium">Tình trạng</th><th className="px-3.5 py-2" /></tr></thead>
          <tbody>{tours.map(item => {
            const robotCode = item.tour.reservation?.robotCode
            const situation = tourSituation(item)
            return (
              <tr key={item.tour.id} className="border-t border-[#f1f5f9]">
                <td className="px-3.5 py-2"><Link to={`/staff/live/${item.tour.id}`} className="font-semibold text-[#0f172a] hover:text-[#2563eb] hover:underline">{item.tour.name}</Link></td>
                <td className="px-2 py-2 font-mono">{robotCode ?? '-'}</td>
                <td className="px-2 py-2"><span className={`inline-flex rounded-full border px-2 py-0.5 font-semibold ${toneClass[situation.tone]}`}>{situation.label}</span></td>
                <td className="px-3.5 py-2 text-right">{robotCode && <button type="button" className="font-semibold text-[#2563eb] hover:underline" onClick={() => onShowRobot(robotCode)}>Xem trên bản đồ</button>}</td>
              </tr>
            )
          })}</tbody>
        </table></div>}
    </DashPanel>
  )
}

/** The physical robots split by state, as a ring with every count printed beside it. */
export function RobotStatusPanel({ total, counts }: { total: number; counts: Record<FleetBucket, number> }) {
  const radius = 40, length = 2 * Math.PI * radius
  let offset = 0
  return (
    <DashPanel title="Trạng thái robot">
      <div className="flex items-center gap-4">
        <svg viewBox="0 0 100 100" className="size-28 shrink-0 -rotate-90" role="img" aria-label={`${total} robot: ${FLEET_BUCKETS.map(bucket => `${counts[bucket.key]} ${bucket.label.toLowerCase()}`).join(', ')}`}>
          <circle cx="50" cy="50" r={radius} fill="none" stroke="#f1f5f9" strokeWidth="12" />
          {total > 0 && FLEET_BUCKETS.map(bucket => {
            const part = (counts[bucket.key] / total) * length
            const arc = <circle key={bucket.key} cx="50" cy="50" r={radius} fill="none" stroke={bucket.color} strokeWidth="12" strokeDasharray={`${part} ${length - part}`} strokeDashoffset={-offset} />
            offset += part
            return part > 0 ? arc : null
          })}
          <text x="50" y="50" transform="rotate(90 50 50)" textAnchor="middle" dominantBaseline="central" className="fill-[#0f172a] text-[22px] font-bold">{total}</text>
        </svg>
        <ul className="space-y-1 text-xs">{FLEET_BUCKETS.map(bucket => (
          <li key={bucket.key} className="flex items-center gap-2"><span aria-hidden="true" className="size-2.5 rounded-full" style={{ background: bucket.color }} />{bucket.label}<b className="ml-auto pl-3 tabular-nums">{counts[bucket.key]}</b></li>
        ))}</ul>
      </div>
    </DashPanel>
  )
}
