import { useId, type ReactNode } from 'react'
import { Check, CheckCircle2, LogOut, MapPin, School, XCircle } from 'lucide-react'
import type { StudentSession, StudentTourSnapshot } from '../student-types'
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
  const stopsTitle = useId()
  const isCancelled = snapshot.tourState === 'Cancelled' || snapshot.step === 'ended_cancelled'
  const calledOff = isCancelled && neverStarted
  const stops = [...snapshot.pois].sort((a, b) => a.order - b.order)
  const hasProgress = stops.some(poi => poi.progress)
  const visited = hasProgress ? stops.filter(poi => poi.progress === 'VISITED').length : stops.length
  const showStops = !calledOff && stops.length > 0 && (!isCancelled || hasProgress)
  const tourMeta = meta ?? [
    snapshot.schoolName,
    session?.groupCode && `Đoàn ${session.groupCode}`,
    session?.studentClass && `Lớp ${session.studentClass}`,
  ].filter(Boolean).join(' · ')
  const heading = calledOff ? 'Buổi tham quan đã bị hủy' : isCancelled ? 'Buổi tham quan đã kết thúc sớm' : 'Hoàn thành chuyến tham quan!'

  const content = <>
    <header className="st-end__summary">
      <div className="st-end__intro">
        <span className="st-end__icon" aria-hidden="true">
          {isCancelled ? <XCircle size={26} /> : <CheckCircle2 size={26} />}
        </span>
        <h2 className="st-end__title">{heading}</h2>
        {calledOff
          ? <p>Buổi tham quan đã bị hủy trước khi bắt đầu. Liên hệ đại diện đoàn nếu cần biết thêm.</p>
          : <p>Cảm ơn {name ?? session?.studentName ?? 'bạn'} đã đồng hành cùng Robot AMR.{isCancelled && ' Nhân viên vận hành đã kết thúc buổi tham quan sớm.'}</p>}
        {tourMeta && <p className="st-end__meta"><School size={16} aria-hidden="true" /><span>{tourMeta}</span></p>}
        {onLeave && <button type="button" onClick={onLeave} className="st-btn st-end__leave">
          <LogOut size={16} aria-hidden="true" />Rời phòng tham quan
        </button>}
      </div>
      {showStops && <div className="st-end__count">
        <MapPin size={21} aria-hidden="true" />
        <div><strong>{visited}<small> / {stops.length}</small></strong><p>Điểm dừng đã ghé</p></div>
      </div>}
    </header>
    {(showStops || (!calledOff && journey)) && <div className={`st-end__details${showStops && journey ? ' st-end__details--with-map' : ''}`}>
      {showStops && <section className="st-end__stops" aria-labelledby={stopsTitle}>
        <h3 id={stopsTitle}>Điểm dừng trong tour</h3>
        <ol className="st-x-recap">
          {stops.map(poi => {
            const seen = !hasProgress || poi.progress === 'VISITED'
            return <li key={poi.id}>
              <span className="st-end__stop-number" aria-hidden="true">{String(poi.order).padStart(2, '0')}</span>
              {poi.imageUrl && <img src={poi.imageUrl} alt="" loading="lazy" />}
              <span className="st-end__stop-name">{poi.title}</span>
              {seen
                ? <span className="st-end__stop-status is-visited"><Check size={15} aria-hidden="true" /><span>Đã ghé</span></span>
                : <span className="st-end__stop-status">{poi.progress === 'SKIPPED' ? 'Đã bỏ qua' : 'Chưa ghé'}</span>}
            </li>
          })}
        </ol>
      </section>}
      {!calledOff && journey && <div className="st-end__map">{journey}</div>}
    </div>}
  </>

  // A Tour called off before it started has no journey to open.
  if (stage && !calledOff) {
    return <TwinRoomLayout stage={stage} label="Kết quả buổi tham quan" side="left" sheetStart="half">
      <div className={isCancelled ? 'st-tw__body st-x-end is-cancelled' : 'st-tw__body st-x-end'}>{content}</div>
    </TwinRoomLayout>
  }

  return (
    <div className={isCancelled ? 'st-ctn st-x-end is-cancelled' : 'st-ctn st-x-end'}>
      {content}
    </div>
  )
}
