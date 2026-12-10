import type { ReactNode } from 'react'
import { CheckCircle2, School, XCircle } from 'lucide-react'
import type { StudentSession, StudentTourSnapshot } from '../student-types'
import { Confetti } from './Confetti'
import { TwinRoomLayout, type TwinRoomStage } from './TwinRoomLayout'

interface StudentEndScreenProps {
  /** Demo session; the invited page has no student identity and passes `name` and `meta` instead. */
  session?: StudentSession
  snapshot: StudentTourSnapshot
  onLeave?: () => void
  name?: string
  meta?: string
  /** A cancelled Tour that never ran: it was called off, not ended early. */
  neverStarted?: boolean
  /** ADR-0091: the 3D replay of the stops the Tour went through; not shown for a Tour that never ran. */
  journey?: ReactNode
  /** ADR-0091 full-screen Twin (owner update 09/12/2026): the opened journey fills the window and this card floats over it. */
  stage?: TwinRoomStage
}

export function StudentEndScreen({ session, snapshot, onLeave, name, meta, neverStarted = false, journey, stage }: StudentEndScreenProps) {
  const isCancelled = snapshot.tourState === 'Cancelled' || snapshot.step === 'ended_cancelled'
  const calledOff = isCancelled && neverStarted

  const stops = [...snapshot.pois].sort((a, b) => a.order - b.order)

  const content = <>
    <span className="st-end__icon" aria-hidden="true">
      {isCancelled ? <XCircle size={30} /> : <CheckCircle2 size={30} />}
    </span>
    <h2 className="st-x-display">{calledOff ? 'Buổi tham quan đã bị hủy' : isCancelled ? 'Buổi tham quan đã kết thúc sớm' : 'Hoàn thành chuyến tham quan!'}</h2>
    <p className="st-pill-status" role="status">{calledOff ? 'Buổi tham quan không diễn ra' : isCancelled ? 'Buổi tham quan đã dừng' : 'Buổi tham quan đã xong'}</p>
    {calledOff
      ? <p className="st-x-lead">Buổi tham quan đã bị hủy trước khi bắt đầu. Liên hệ đại diện đoàn nếu cần biết thêm.</p>
      : <p className="st-x-lead">
        Cảm ơn {name ?? session?.studentName ?? 'bạn'} đã đồng hành cùng Robot AMR.{' '}
        {isCancelled
          ? 'Buổi tham quan được nhân viên vận hành kết thúc sớm. Hình ảnh trực tiếp và trợ lý AI đã dừng hoạt động.'
          : 'Robot đã hoàn thành chặng đường và về tới vị trí kết thúc an toàn. Hy vọng bạn đã có trải nghiệm thú vị về khuôn viên!'}
      </p>}
    <p className="st-x-meta"><School size={16} /><span>{meta ?? `${snapshot.schoolName}, Đoàn ${session?.groupCode ?? ''}`}</span></p>

    {!isCancelled && stops.length > 0 && (
      <>
        <div className="st-x-stats">
          <div><b>{stops.length}</b><span>điểm dừng đã xem</span></div>
          {session?.studentClass && <div><b>{session.studentClass}</b><span>lớp tham gia</span></div>}
        </div>
        <h4 className="st-x-sec">Các điểm tham quan trong lộ trình</h4>
        <ol className="st-x-recap">
          {stops.map((poi, index) => (
            <li key={poi.id} style={{ ['--i' as string]: index }}>
              {poi.imageUrl ? <img src={poi.imageUrl} alt="" loading="lazy" /> : <span className="st-x-preview__n" aria-hidden="true">{poi.order}</span>}
              <span className="st-x-recap__tick" aria-label="Đã tham quan">✓</span>
              <span className="st-x-preview__cap"><b>{String(poi.order).padStart(2, '0')}</b>{poi.title}</span>
            </li>
          ))}
        </ol>
      </>
    )}

    {!calledOff && journey}

    {onLeave && (
      <button type="button" onClick={onLeave} className="st-btn">
        <span>Rời phòng tham quan</span>
      </button>
    )}
  </>

  // A Tour called off before it started has no journey to open.
  if (stage && !calledOff) {
    return <TwinRoomLayout stage={stage} label="Kết quả buổi tham quan" side="left" sheetStart="half">
      <div className={isCancelled ? 'st-tw__body st-x-end is-cancelled' : 'st-tw__body st-x-end'}>{content}</div>
    </TwinRoomLayout>
  }

  return (
    <div className={isCancelled ? 'st-ctn st-x-end is-cancelled' : 'st-ctn st-x-end'}>
      {!isCancelled && <Confetti />}
      {content}
    </div>
  )
}
