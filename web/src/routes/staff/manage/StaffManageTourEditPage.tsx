import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { LoadErrorPanel, PageHeader, panelClass } from '../../../components/ui/ConsolePrimitives'
import { buttonClass } from '../../../components/ui/ui-classes'
import { AFTER_SAVE } from '../../../components/ui/after-save'
import { newRequestId, useTour, useUpdateTour } from '../../../features/administration/tours/hooks'
import { tourError } from '../../../features/administration/tours/tour-messages'
import { TourForm } from '../../../features/administration/tours/TourForm'
import { TourSeatsAndOperatorPanel } from '../../../features/administration/tours/TourSeatsAndOperatorPanel'
import type { TourInput } from '../../../features/administration/tours/types'
import { notify } from '../../../components/ui/toast-store'
import { tourCoverUrl } from '../../../api/tour-cover'
import { coverUploadError, uploadTourCover } from '../../../features/administration/tours/api/cover-image'
import { Notice } from '../../../components/ui/Notice'
import { ConsolePage } from '../../../components/ui/ConsolePage'
import { SkeletonRows } from '../../../components/ui/ConsoleTable'

/** Edit a SCHEDULED Tour. Schedule and Route lock once it has registrations or history (ADR-0018). */
export default function StaffManageTourEditPage() {
  const { tourId = '' } = useParams()
  const navigate = useNavigate()
  const detail = useTour(tourId)
  const update = useUpdateTour()
  const attempt = useRef<{ key: string; id: string } | null>(null)
  const [uploadingCover, setUploadingCover] = useState(false)
  const [coverError, setCoverError] = useState<string | null>(null)
  const back = `/staff/manage/tours/${tourId}`
  const data = detail.data

  const submit = (input: TourInput, routeVersion: string, cover: File | null) => {
    if (!data) return
    const key = JSON.stringify([input, routeVersion, data.tour.rowVersion])
    if (attempt.current?.key !== key) attempt.current = { key, id: newRequestId() }
    update.mutate({ id: tourId, requestId: attempt.current.id, rowVersion: data.tour.rowVersion,
      routeVersion: input.routeId === data.tour.routeId ? null : routeVersion, input }, { onSuccess: async () => {
        setCoverError(null)
        if (cover) {
          // The Tour is saved already; a failed image stays on this page so Staff can try again.
          setUploadingCover(true)
          try {
            await uploadTourCover(tourId, cover)
          } catch (error) {
            setCoverError(`Đã lưu Tour nhưng chưa tải được ảnh: ${coverUploadError(error)}`)
            return
          } finally {
            setUploadingCover(false)
          }
        }
        notify({ title: `Đã lưu thay đổi “${input.name}”` })
        navigate(back, AFTER_SAVE)
      } })
  }

  return <ConsolePage>
    <PageHeader eyebrow="Tour & đăng ký" back={{ to: back, label: 'Chi tiết Tour' }} title={data ? `Sửa ${data.tour.name}` : 'Sửa Tour'} description="Chỉ sửa được khi Tour đang nhận đăng ký và chưa vận hành." />
    {detail.isError ? <LoadErrorPanel title={tourError(detail.error)} onRetry={() => void detail.refetch()} />
      : !data ? <SkeletonRows rows={5} label="Đang tải biểu mẫu" />
      : !data.permissions.canEditMetadata ? <div className={`${panelClass} space-y-4 p-4`}>
        <Notice tone="warn">Tour không còn sửa được ở trạng thái hiện tại.</Notice>
        <Link to={back} className={buttonClass('secondary')}>Về chi tiết Tour</Link>
      </div>
      : <TourForm key={data.tour.rowVersion}
        currentCoverUrl={tourCoverUrl(tourId, { width: 480, height: 270 })}
        initial={{ name: data.tour.name, description: data.tour.description, routeId: data.tour.routeId, scheduledStartAt: data.tour.scheduledStartAt, fallbackVideoUrl: data.fallbackVideoUrl, fallbackVideoMarks: data.fallbackVideoMarks }}
        currentRoute={{ id: data.tour.routeId, name: data.tour.routeName }}
        fixedStops={data.routeRevision?.stops.map(stop => ({ id: stop.id, order: stop.stopOrder, name: stop.name, dwellSeconds: stop.dwellSeconds }))}
        scheduleLocked={!data.permissions.canChangeScheduleAndRoute}
        submitLabel="Lưu thay đổi" busy={update.isPending || uploadingCover} error={coverError ?? (update.isError ? tourError(update.error) : null)} cancelTo={back} onSubmit={submit} />}
    {data && <TourSeatsAndOperatorPanel key={data.tour.rowVersion} detail={data} />}
  </ConsolePage>
}
