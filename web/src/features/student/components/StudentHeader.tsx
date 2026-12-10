import type { ReactNode } from 'react'
import { usePageTitle } from '../../../components/ui/use-page-title'
import { LogOut, Moon, Sun } from 'lucide-react'
import { useThemeStore } from '../../../stores/theme-store'
import type { StudentSession } from '../student-types'

interface StudentHeaderProps {
  session: StudentSession | null
  tourName?: string
  isLive?: boolean
  onLeave?: () => void
  /** Text of the leave button (default "Thoát"). */
  leaveLabel?: string
  leaveDisabled?: boolean
  /** Badge beside the brand while live. */
  liveLabel?: string
  /** Right-hand label when there is no named student session, e.g. the invitation type. */
  portalLabel?: string
  /** A connection notice kept inside the sticky header, so the header never covers it while scrolling. */
  notice?: ReactNode
}

/** The landing page's mark, so every surface opens with the same brand. */
function BrandMark() {
  return <img className="st-brand__mark" src="/images/logo.png" alt="" width={40} height={40} />
}

export function StudentHeader({
  session,
  tourName = 'Tham quan Campus từ xa',
  isLive = false,
  onLeave,
  leaveLabel = 'Thoát',
  leaveDisabled = false,
  liveLabel = 'Trực tiếp',
  portalLabel = 'Cổng tham quan học sinh',
  notice,
}: StudentHeaderProps) {
  usePageTitle(tourName)
  const theme = useThemeStore((s) => s.theme)
  const toggleTheme = useThemeStore((s) => s.toggleTheme)
  // The app-wide theme store, so the choice carries over from the public pages and back.
  const themeLabel = theme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'
  const themeButton = (
    <button type="button" className="st-icon-btn st-theme" onClick={toggleTheme} aria-label={themeLabel} title={themeLabel}>
      {theme === 'dark' ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
    </button>
  )
  const leaveButton = onLeave && (
    <button type="button" onClick={onLeave} disabled={leaveDisabled} aria-label={leaveLabel} title="Rời buổi tham quan" className="st-leave">
      <LogOut size={16} aria-hidden="true" />
      <span>{leaveLabel}</span>
    </button>
  )
  return (
    <header className="st-header">
      <div className="st-ctn st-header__inner">
        <div className="st-brand">
          <BrandMark />
          <div className="st-brand__copy">
            <div className="st-brand__top">
              <span className="st-brand__name">CampusTour</span>
              {isLive && (
                <span className="st-live">{liveLabel}</span>
              )}
            </div>
            <h1 className="st-brand__title">{tourName}</h1>
          </div>
        </div>

        {session ? (
          <div className="st-user">
            <div className="st-user__text">
              <p className="st-user__name">{session.studentName}</p>
              <p className="st-user__meta">
                {session.studentClass ? `Lớp ${session.studentClass}, ` : ''}Đoàn {session.groupCode}
              </p>
            </div>
            <div className="st-avatar" aria-hidden="true">{session.studentName.trim().charAt(0)}</div>
            {themeButton}
            {leaveButton}
          </div>
        ) : (
          <div className="st-user">
            <div className="st-portal">{portalLabel}</div>
            {themeButton}
            {leaveButton}
          </div>
        )}
      </div>
      {notice}
    </header>
  )
}
