import { Cpu } from 'lucide-react'
import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { apiClient } from '../../api/client'
import type { ApiResponse } from '../../api/contracts/shared'
import { LoadingPanel, PageHeader, panelClass } from '../../components/ui/ConsolePrimitives'
import { formatDateTime } from '../../components/ui/date-time'
import { EmptyState } from '../../components/ui/EmptyState'
import { dotClass, toneClass, type StatusTone } from '../../components/ui/status-tone'
import { buttonClass, tdClass, thClass } from '../../components/ui/ui-classes'
import { ErrorPanel, StaffPage } from '../../features/staff/StaffUi'
import type { PhysicalRobotConnectionStatus } from '../../features/technical/api/technical'
import { connectionStatusLabel } from '../../features/technical/technical-format'
import { errorText } from '../../api/error-text'

type StaffRobot = { id: string; robotCode: string; displayName: string | null; connectionStatus: PhysicalRobotConnectionStatus; lastSyncReceivedAt: string | null }

const REFETCH_MS = 15_000

/** Tone of each backend connection state, the same scale Technical Staff reads; the label stays the backend's. */
const CONNECTION_TONE: Record<PhysicalRobotConnectionStatus, StatusTone> = {
  CONNECTED: 'ok', WRONG_MAP: 'warn', AWAITING_DATA: 'warn', DISCONNECTED: 'danger', UNCONFIRMED: 'muted',
}

function ConnectionBadge({ status }: { status: PhysicalRobotConnectionStatus }) {
  const tone = CONNECTION_TONE[status] ?? 'muted'
  return (
    <span className={`inline-flex items-center gap-[5px] whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] leading-normal font-bold ${toneClass[tone]}`}>
      <span aria-hidden="true" className={`size-1.5 rounded-full ${dotClass[tone]}`} />
      {connectionStatusLabel(status)}
    </span>
  )
}

/**
 * The physical robots and their connection, as the backend reports them. Telemetry has no read API here yet.
 * Staff has no robot detail page (diagnostics are Technical Staff's); the header's one link opens the Digital Twin.
 */
export default function RobotPage() {
  const robots = useQuery({ queryKey: ['staff', 'physical-robots'], refetchInterval: REFETCH_MS,
    queryFn: () => apiClient<ApiResponse<StaffRobot[]>>('/api/staff/physical-robots').then(response => response.data ?? []) })
  const data = robots.data ?? []

  return (
    <StaffPage>
      <PageHeader eyebrow="Vận hành" title="Robot & thiết bị" description="Robot chưa kết nối thì báo Kỹ thuật kiểm tra."
        action={<Link to="/staff/digital-twin" className={buttonClass('secondary', 'md')}><Cpu size={15} aria-hidden="true" />Mở Digital Twin</Link>} />
      <section className={panelClass} aria-label="Danh sách robot">
        {robots.isPending ? <div className="p-4"><LoadingPanel /></div>
          : robots.isError ? <div className="p-4"><ErrorPanel error={new Error(errorText(robots.error))} onRetry={() => void robots.refetch()} /></div>
          : data.length === 0 ? <EmptyState variant="empty" title="Chưa có robot vật lý nào được đăng ký." />
          : <div className="overflow-x-auto"><table className="w-full text-left" aria-label="Danh sách robot">
            <thead><tr>{['Robot', 'Mã robot', 'Kết nối', 'Lần đồng bộ gần nhất'].map(label => <th key={label} scope="col" className={thClass}>{label}</th>)}</tr></thead>
            <tbody>{data.map(robot => <tr key={robot.id} className="border-t border-[#f1f5f9]">
              <td className={`${tdClass} font-semibold text-[#1e293b]`}>{robot.displayName ?? '-'}</td>
              <td className={`${tdClass} font-mono text-[12.5px] text-[#334155]`}>{robot.robotCode}</td>
              <td className={tdClass}>{/* WRONG_MAP: sending, but refused for naming another map; Technical changes the MiniPC. */}<ConnectionBadge status={robot.connectionStatus} /></td>
              <td className={`${tdClass} text-[13px] text-[#64748b] tabular-nums`}>{formatDateTime(robot.lastSyncReceivedAt)}</td>
            </tr>)}</tbody>
          </table></div>}
      </section>
    </StaffPage>
  )
}
