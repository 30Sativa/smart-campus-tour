import { useState, type ReactNode } from 'react'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { formatTime } from '../../components/ui/date-time'
import { buttonClass } from '../../components/ui/ui-classes'
import { navErrorReason, useRobotNav } from './use-robot-nav'
import { errorText } from '../../api/error-text'
import type { PhysicalRobotOption } from '../robots/api/robots'

export function RobotNavControls({ robot, poseText, poseAction, children }: { robot: PhysicalRobotOption; poseText?: string; poseAction?: ReactNode; children?: ReactNode }) {
  const { setNav, active409, disabledReason, busy, error, startNav, stopNav } = useRobotNav(robot)
  const [confirmStop, setConfirmStop] = useState(false)

  const hasNewerError = Boolean(robot.lastNavErrorCode) && (
    !robot.navChangedAt
    || !robot.lastNavErrorAt
    || Date.parse(robot.lastNavErrorAt) >= Date.parse(robot.navChangedAt)
  )
  const errorLines = robot.lastNavErrorMessage?.trim().split(/\r?\n/) ?? []
  const hasMultilineLog = errorLines.length > 1

  let statusText = 'Tắt'
  if (robot.openNavCommandKind === 'StartNav') statusText = 'Đang bật...'
  else if (robot.openNavCommandKind === 'StopNav') statusText = 'Đang tắt...'
  // A2: beside the pose status the line reads "Đang chạy · Vị trí: …"; alone it keeps the start time.
  else if (robot.navActive) statusText = robot.navChangedAt && !poseText ? `Đang chạy từ ${formatTime(robot.navChangedAt)}` : 'Đang chạy'
  else if (hasNewerError) statusText = `Bật thất bại: ${navErrorReason(robot.lastNavErrorCode, robot.lastNavErrorMessage)}`

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-[#334155]">
          <span className="font-medium text-[#0f172a]">Dẫn đường: </span>
          <span className={hasNewerError && !robot.navActive && !robot.openNavCommandKind ? 'font-medium text-[#b23e31]' : undefined}>{statusText}</span>
          {poseText && <span data-testid="nav-pose-status"> · {poseText}</span>}
        </p>
        <div className="flex flex-wrap items-center gap-2">
        {poseAction}
        {robot.navActive ? (
          <button type="button" className={buttonClass('secondary', 'sm')} disabled={busy} onClick={() => setConfirmStop(true)}>
            Tắt dẫn đường
          </button>
        ) : (
          <button type="button" className={buttonClass('secondary', 'sm')} disabled={busy || Boolean(disabledReason)} onClick={startNav}>
            Bật dẫn đường
          </button>
        )}
        </div>
      </div>
      {disabledReason && <p className="text-xs text-[#64748b]">{disabledReason}</p>}
      {children}
      {hasNewerError && !robot.navActive && !robot.openNavCommandKind && hasMultilineLog && (
        <details className="rounded-lg border border-[#f5c8c2] bg-[#fff4f2] px-2.5 py-1.5 text-xs text-[#b23e31]">
          <summary className="cursor-pointer font-medium">Xem chi tiết lỗi</summary>
          <pre className="mt-1.5 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-[#334155]">{robot.lastNavErrorMessage}</pre>
        </details>
      )}
      {error && !active409 && !confirmStop && <p role="alert" className="text-xs text-[#b23e31]">{error}</p>}
      {confirmStop && (
        <ConfirmationDialog
          open
          tone="danger"
          withReason={false}
          title={`Tắt dẫn đường ${robot.robotCode}?`}
          description="Robot sẽ dừng hệ thống dẫn đường trên bản đồ hiện tại. Khi cần chạy lại, bật dẫn đường lại tại đây."
          confirmLabel="Tắt dẫn đường"
          busy={setNav.isPending}
          busyLabel="Đang gửi…"
          error={setNav.isError ? errorText(setNav.error) : undefined}
          onConfirm={() => stopNav(() => setConfirmStop(false))}
          onCancel={() => { setConfirmStop(false); setNav.reset() }}
        />
      )}
    </div>
  )
}
