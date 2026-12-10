import { useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { PageHeader } from '../../../components/ui/ConsolePrimitives'
import { AdminPage } from '../../../features/administration/AdminUi'
import { AFTER_SAVE } from '../../../features/administration/after-save'
import { newRequestId, useCreateTour } from '../../../features/administration/tours/hooks'
import { tourError } from '../../../features/administration/tours/tour-messages'
import { CreateTourForm } from '../../../features/administration/tours/CreateTourForm'
import { QUICK_TOUR_RULES, tourKindOf } from '../../../features/administration/tours/quick-tour'
import type { CreateTourInput } from '../../../features/administration/tours/types'
import { celebrate, notify } from '../../../components/ui/toast-store'
import { coverUploadError, uploadTourCover } from '../../../features/administration/tours/api/cover-image'
import { Notice } from '../../../components/ui/Notice'

/**
 * "Tạo Tour mới" against the live API: a Tour on a shift, or a quick Tour (ADR-0053). A retried identical submit
 * reuses its request id, so a lost response cannot create a second Tour; changed content gets a new id instead of an
 * IDEMPOTENCY_CONFLICT. A picked cover image is uploaded once the Tour exists, since it is filed under the Tour's id;
 * if that upload fails the Tour stays created and Staff can add the image from "Sửa Tour".
 */
export default function StaffManageTourCreatePage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const quick = tourKindOf(params.get('kind')) === 'quick'
  const create = useCreateTour()
  const attempt = useRef<{ key: string; id: string } | null>(null)
  // Set as soon as the server returns the Tour, so the form (and its robot and shift reads) is gone before anything
  // refreshes: until the page leaves, only what was created is shown.
  const [created, setCreated] = useState<{ name: string; uploadingCover: boolean } | null>(null)
  const submit = (input: CreateTourInput, cover: File | null) => {
    const key = JSON.stringify(input)
    if (attempt.current?.key !== key) attempt.current = { key, id: newRequestId() }
    create.mutate({ requestId: attempt.current.id, input }, { onSuccess: async id => {
      setCreated({ name: input.name, uploadingCover: cover != null })
      if (cover) {
        try {
          await uploadTourCover(id, cover)
        } catch (error) {
          notify({ tone: 'error', title: 'Tour đã tạo nhưng chưa tải được ảnh', detail: coverUploadError(error), action: { label: 'Sửa Tour', to: `/staff/manage/tours/${id}/edit` } })
        }
      }
      // The Tour page it opens says what comes next, so the toast only confirms what happened.
      celebrate({ title: `Đã tạo Tour “${input.name}”`, detail: 'Robot đã được giữ.', action: { label: 'Lịch Tour', to: '/staff/schedule' } })
      navigate(`/staff/manage/tours/${id}`, { replace: true, ...AFTER_SAVE })
    } })
  }
  return <AdminPage>
    <div className="tour-create-page">
    <PageHeader eyebrow="Tour & đăng ký" title="Tạo Tour" back={{ to: '/staff/schedule', label: 'Lịch Tour' }}
      description={quick
        ? QUICK_TOUR_RULES.pageDescription
        : 'Tour mới ở trạng thái Đang nhận đăng ký: giữ chỗ robot nhưng không tự chạy khi tới giờ. Sau khi tạo, đại diện trường thấy Tour và có thể đăng ký đoàn.'} />
    {created
      ? <Notice tone="ok">Đã tạo Tour “{created.name}”. {created.uploadingCover ? 'Đang tải ảnh bìa…' : 'Đang mở Tour…'}</Notice>
      : <CreateTourForm busy={create.isPending} error={create.isError ? tourError(create.error, { quick }) : null} onSubmit={submit} />}
    </div>
  </AdminPage>
}
