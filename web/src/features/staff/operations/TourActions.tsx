import { useState, type ReactNode } from 'react'
import { ArrowRight, Check, CircleStop, Film, FileCheck2, Pause, Play, Radio, RotateCcw, SkipForward, X } from 'lucide-react'
import { ConfirmationDialog } from '../../../components/ui/ConfirmationDialog'
import { notify } from '../../../components/ui/toast-store'
import { buttonClass } from '../../../components/ui/ui-classes'
import type { StartConfirmation, TourActionAvailability, TourDetails } from '../../administration/tours/types'
import { formatMark } from '../../administration/tours/fallback-video-marks'
import { useContinueAfterRestart, useEndTourEarly, useIntentRequestIds, useNextStop, usePauseLeg, useReconcileCommand, useRetryLeg, useSelectFallbackVideoPoi, useSetAutoAdvance, useSetVideoMode, useSkipStop } from './hooks'
import { CHECK_FIX, checkInfo } from './operation-labels'
import { ALL_REMAINING_LOCKED_TEXT, operationRefusal } from './operation-errors'
import { CONFIRMATIONS, NO_CONFIRMATION, ROBOT_POSE_CHECK, isConfirmed, robotPoseVerdict } from './onsite-confirmations'
import { actionGate, endEarlyEffect, tourTargets, type ConsoleAction } from './situation'
import { BlockerList } from './StartCheckList'
import { Notice } from '../../../components/ui/Notice'

/** The server's refusal in words: its reason, then the labels of the checks it named. */
function gateText(gate: TourActionAvailability): string {
  if (gate.blockedBy.includes('ALL_REMAINING_STOPS_LOCKED')) return ALL_REMAINING_LOCKED_TEXT
  const checks = gate.blockedBy.filter(id => checkInfo(id).group !== 'other').map(id => checkInfo(id).label)
  return [gate.reason, ...checks].filter(Boolean).join(' · ')
}

type Mutation = { isPending: boolean; error: unknown; isError: boolean; reset: () => void }

/**
 * One operation behind a confirmation. Enabled only while the server allows it
 * (`gate`) and, for an operation that makes the robot move, only while the Tour
 * on screen is current (`frozen`). If the server withdraws it while the dialog is
 * open, the dialog says so and cannot confirm. Success is said only after the
 * server answered 200.
 */
function GatedAction({ id, label, icon, gate, frozen, variant = 'primary', hint, dialog, mutation, submit }: {
  id: string
  label: string
  icon: ReactNode
  gate: TourActionAvailability | null
  frozen?: string | null
  variant?: 'primary' | 'danger' | 'secondary'
  /** Said under an enabled button: what pressing it does. */
  hint: string
  dialog: { title: string; confirmLabel: string; busyLabel: string; description: ReactNode; reason?: { label: string; placeholder: string } }
  mutation: Mutation
  submit: (reason: string) => Promise<unknown>
}) {
  const [open, setOpen] = useState(false)
  const allowed = Boolean(gate?.allowed) && !frozen
  // Said inside an open dialog when the server withdrew the operation or the screen stopped updating meanwhile.
  const withdrawn = !gate ? null : !gate.allowed ? `Máy chủ vừa báo thao tác này không còn được phép: ${gateText(gate)}` : frozen ?? null
  const refusal = mutation.isError ? operationRefusal(mutation.error, { operator: true }) : null
  const note = !gate ? 'Máy chủ chưa trả quyền cho thao tác này.' : !gate.allowed ? `Chưa thực hiện được: ${gateText(gate)}` : frozen ?? hint
  // Labels carry POI names ("Đi tới …"), so they wrap rather than run out of the 380px column or a phone.
  const wrap = '!whitespace-normal py-2 text-center [overflow-wrap:anywhere]'
  const button = variant === 'danger'
    ? `${buttonClass('danger', 'lg')} ${wrap} w-full`
    : variant === 'secondary' ? `${buttonClass('secondary', 'md')} ${wrap} w-full`
    : `${buttonClass('primary', 'lg')} ${wrap} w-full`
  return (
    <div>
      <button type="button" className={button} disabled={!allowed || mutation.isPending} aria-describedby={`${id}-note`}
        onClick={() => { mutation.reset(); setOpen(true) }}>{icon}{label}</button>
      <p id={`${id}-note`} className={`mt-1.5 text-[13px] leading-5 ${allowed ? 'text-[#64748b]' : 'text-[#7d5310]'}`}>{note}</p>
      {refusal?.checks && !open && <div className="mt-2"><BlockerList checks={refusal.checks} blockedBy={refusal.blockedBy} /></div>}
      <ConfirmationDialog open={open} title={dialog.title} confirmLabel={dialog.confirmLabel} busyLabel={dialog.busyLabel}
        tone={variant === 'danger' ? 'danger' : 'default'} description={dialog.description}
        withReason={Boolean(dialog.reason)} requireReason={Boolean(dialog.reason)} reasonLabel={dialog.reason?.label} reasonPlaceholder={dialog.reason?.placeholder}
        busy={mutation.isPending} error={refusal?.message ?? null}
        confirmDisabled={!mutation.isPending && (!gate?.allowed || Boolean(frozen))}
        onCancel={() => { if (!mutation.isPending) setOpen(false) }}
        onConfirm={reason => { submit(reason).then(() => setOpen(false), () => undefined) }}>
        {!mutation.isPending && withdrawn && <Notice tone="warn">{withdrawn}</Notice>}
      </ConfirmationDialog>
    </div>
  )
}

/**
 * The step the situation calls for, each gated by the server: the departure from the start (its four on-site ticks are
 * the confirmation), Next, Pause, Resume or Retry, Skip and Reconcile, each behind one confirmation.
 * Only the `lead` action is a filled button; another forward step the server also allows is drawn as secondary.
 */
export function ConsoleActionButton({ action, detail, frozen, lead = true }: { action: ConsoleAction; detail: TourDetails; frozen: string | null; lead?: boolean }) {
  const { tour } = detail
  const requestId = useIntentRequestIds()
  const next = useNextStop()
  const retry = useRetryLeg()
  const pause = usePauseLeg()
  const skip = useSkipStop()
  const reconcile = useReconcileCommand()
  const resume = useContinueAfterRestart()
  const gate = actionGate(detail, action)
  const targets = tourTargets(detail)
  const paused = detail.execution?.operationalStatus === 'PAUSED'
  const forward = lead ? 'primary' : 'secondary'

  if (action === 'depart') return <DepartAction detail={detail} gate={gate} frozen={frozen} />

  if (action === 'next') {
    const label = targets.next ? `Đi tới ${targets.next}` : 'Kết thúc Tour tại đây'
    return <GatedAction id="next" label={label} icon={<ArrowRight size={18} aria-hidden="true" />} gate={gate} frozen={frozen} variant={forward}
      hint={targets.next ? 'Robot rời điểm dừng hiện tại khi bạn xác nhận.' : 'Đây là điểm dừng cuối của tuyến.'}
      dialog={{ title: `${label}?`, confirmLabel: targets.next ? 'Đi tiếp' : 'Kết thúc', busyLabel: 'Đang gửi…',
        description: targets.next ? `${targets.voting && detail.execution?.currentStep === 'OBSERVING' ? 'Bầu chọn đóng ngay khi bạn xác nhận; robot đi tới điểm máy chủ chốt theo số phiếu. ' : ''}Kiểm tra đường đi phía trước robot thông thoáng rồi xác nhận.` : 'Tour hoàn thành tại điểm dừng này và robot được trả.' }}
      mutation={next}
      submit={() => next.mutateAsync({ id: tour.id, requestId: requestId(`next:${tour.id}:${tour.rowVersion}`), rowVersion: tour.rowVersion })
        .then(() => notify({ title: targets.next ? `Đã cho robot đi tới ${targets.next}` : 'Tour đã hoàn thành' }))} />
  }

  if (action === 'pause') return <GatedAction id="pause" label="Tạm dừng" icon={<Pause size={18} aria-hidden="true" />} gate={gate} frozen={null} variant="danger"
    hint="Robot dừng chặng này và chờ bạn bấm Tiếp tục. Không phải dừng khẩn cấp."
    dialog={{ title: 'Tạm dừng robot?', confirmLabel: 'Tạm dừng', busyLabel: 'Đang gửi…',
      description: 'Máy chủ gửi lệnh dừng chặng; robot dừng khi lấy được lệnh (thường 1–2 giây). Nếu nguy hiểm, bấm nút dừng khẩn cấp trên robot.' }}
    mutation={pause}
    submit={() => pause.mutateAsync({ id: tour.id, requestId: requestId(`pause:${tour.id}:${tour.rowVersion}`), rowVersion: tour.rowVersion })
      .then(() => notify({ title: 'Đã gửi yêu cầu tạm dừng', detail: 'Chờ robot báo đã dừng.' }))} />

  if (action === 'skip' && targets.voting) {
    // ADR-0065 rule 8: on a voting route Skip only drops every remaining (locked) POI and goes to the end.
    const label = 'Bỏ qua các điểm còn lại'
    return <GatedAction id="skip" label={label} icon={<SkipForward size={18} aria-hidden="true" />} gate={gate} frozen={frozen} variant="secondary"
      hint="Robot không tới các điểm đang tạm khóa và về thẳng điểm kết thúc."
      dialog={{ title: `${label}?`, confirmLabel: 'Bỏ qua', busyLabel: 'Đang gửi…',
        description: 'Các điểm đang tạm khóa không được tham quan trong Tour. Robot về điểm kết thúc và Tour hoàn thành khi tới nơi.' }}
      mutation={skip}
      submit={() => skip.mutateAsync({ id: tour.id, requestId: requestId(`skip:${tour.id}:${tour.rowVersion}`), rowVersion: tour.rowVersion })
        .then(() => notify({ title: 'Đã bỏ qua các điểm còn lại', detail: 'Robot về điểm kết thúc.' }))} />
  }

  if (action === 'skip') {
    const where = targets.afterSkip ?? 'kết thúc Tour'
    return <GatedAction id="skip" label={targets.skipped ? `Bỏ qua ${targets.skipped}` : 'Bỏ qua điểm dừng'} icon={<SkipForward size={18} aria-hidden="true" />}
      gate={gate} frozen={frozen} variant="secondary"
      hint={targets.afterSkip ? `Robot đi thẳng tới ${targets.afterSkip}.` : 'Đây là điểm cuối: Tour kết thúc tại đây.'}
      dialog={{ title: `Bỏ qua ${targets.skipped ?? 'điểm dừng này'}?`, confirmLabel: 'Bỏ qua', busyLabel: 'Đang gửi…',
        description: `Điểm này không được tham quan trong Tour. Robot ${targets.afterSkip ? `đi tới ${where}` : 'không đi thêm và Tour kết thúc'}.` }}
      mutation={skip}
      submit={() => skip.mutateAsync({ id: tour.id, requestId: requestId(`skip:${tour.id}:${tour.rowVersion}`), rowVersion: tour.rowVersion })
        .then(() => notify({ title: `Đã bỏ qua ${targets.skipped ?? 'điểm dừng'}` }))} />
  }

  if (action === 'retryLeg') {
    const label = paused ? `Tiếp tục tới ${targets.retry ?? 'điểm đích'}` : `Cho robot đi lại tới ${targets.retry ?? 'điểm đích'}`
    // ADR-0065: the leg's target was locked after it stopped, so the server re-chose where the new command goes.
    const rechosen = targets.retry !== targets.current
    return <GatedAction id="retry" label={label} icon={paused ? <Play size={18} aria-hidden="true" /> : <RotateCcw size={18} aria-hidden="true" />} gate={gate} frozen={frozen} variant={forward}
      hint={rechosen ? `Máy chủ tạo một lệnh mới tới ${targets.retry}; robot không tự chạy lại lệnh cũ.` : 'Máy chủ tạo một lệnh mới tới cùng điểm đích; robot không tự chạy lại lệnh cũ.'}
      dialog={{ title: `${label}?`, confirmLabel: paused ? 'Tiếp tục' : 'Đi lại', busyLabel: 'Đang gửi…',
        description: 'Kiểm tra đường đi phía trước robot thông thoáng và nguyên nhân dừng đã được xử lý tại chỗ.' }}
      mutation={retry}
      submit={() => retry.mutateAsync({ id: tour.id, requestId: requestId(`retry:${tour.id}:${tour.rowVersion}`), rowVersion: tour.rowVersion })
        .then(() => notify({ title: paused ? 'Đã cho robot tiếp tục' : 'Đã cho robot đi lại', detail: 'Theo dõi robot trên camera và bản đồ.' }))} />
  }

  if (action === 'continueAfterRestart') {
    // ADR-0087: no command and no movement; what the robot does next is a separate press (Next, Retry, Skip, departure).
    const step = detail.execution?.currentStep
    const completes = detail.execution?.currentLegKind === 'TO_END' && step === 'RETURNING_TO_END'
    return <GatedAction id="continue-after-restart" label="Tiếp tục từ trạng thái robot" icon={<Play size={18} aria-hidden="true" />} gate={gate} frozen={frozen} variant={forward}
      hint={completes ? 'Tour hoàn thành và robot được trả; robot không di chuyển.' : 'Máy chủ không gửi lệnh nào; robot đứng yên cho tới khi bạn bấm bước tiếp theo.'}
      dialog={{ title: 'Tiếp tục Tour từ trạng thái robot?', confirmLabel: 'Tiếp tục', busyLabel: 'Đang gửi…',
        description: step === 'INITIALIZING' ? 'Tour quay lại bước chuẩn bị khởi hành. Khởi hành vẫn cần 4 xác nhận tại chỗ.'
          : completes ? 'Robot đã báo tới điểm kết thúc. Xác nhận tại chỗ robot đang đứng ở đó; Tour hoàn thành và robot được trả.'
          : `Robot đã báo tới ${targets.current ?? 'đích của chặng'}. Xác nhận tại chỗ robot đang đứng ở đó; điểm tham quan được mở và robot chờ bạn bấm Đi tiếp.` }}
      mutation={resume}
      submit={() => resume.mutateAsync({ id: tour.id, requestId: requestId(`continue:${tour.id}:${tour.rowVersion}`), rowVersion: tour.rowVersion })
        .then(() => notify({ title: completes ? 'Tour đã hoàn thành' : 'Đã tiếp tục Tour', detail: 'Robot không di chuyển cho tới bước tiếp theo.' }))} />
  }

  const command = detail.execution?.command
  return <GatedAction id="reconcile" label="Đối soát lệnh" icon={<FileCheck2 size={18} aria-hidden="true" />} gate={command ? gate : null} variant="danger"
    hint="Chỉ dùng sau khi đã tới robot và xác nhận robot đứng yên an toàn."
    dialog={{ title: 'Đối soát lệnh chưa rõ kết quả?', confirmLabel: 'Đối soát', busyLabel: 'Đang đối soát…',
      description: <>Đối soát đóng lệnh mà <strong>không ghi kết quả</strong>: không ai biết robot đã tới đâu. Robot bị đánh dấu cần kỹ thuật viên kiểm tra tại chỗ, và một Tour đang chạy chỉ còn Kết thúc sớm. Chỉ đối soát khi đã xác nhận tại chỗ robot đứng yên an toàn.</>,
      reason: { label: 'Điều bạn thấy tại chỗ', placeholder: 'Ví dụ: Robot đứng yên, không còn di chuyển' } }}
    mutation={reconcile}
    submit={reason => command
      ? reconcile.mutateAsync({ id: tour.id, commandId: command.id, requestId: requestId(`reconcile:${command.id}:${reason}`), reason })
        .then(() => notify({ title: 'Đã đối soát lệnh', detail: 'Robot chờ kỹ thuật viên kiểm tra tại chỗ.' }))
      : Promise.reject(new Error('Tour không còn lệnh để đối soát.'))} />
}

/**
 * The departure from the start of an opened Tour: the four on-site confirmations are its explicit confirmation step,
 * ticked after looking at the live camera, map and robot on this page, so no dialog follows.
 */
function DepartAction({ detail, gate, frozen }: { detail: TourDetails; gate: TourActionAvailability | null; frozen: string | null }) {
  const { tour } = detail
  const next = useNextStop()
  const requestId = useIntentRequestIds()
  const [confirmation, setConfirmation] = useState<StartConfirmation>(NO_CONFIRMATION)
  const targets = tourTargets(detail)
  const confirmed = isConfirmed(confirmation)
  // C2 (ADR-0100 update): the machine's own check beside the four ticks; the server judges it, nobody ticks it.
  const posed = robotPoseVerdict(gate)
  const tickAll = () => setConfirmation(confirmed ? NO_CONFIRMATION : { robotPlaced: true, areaClear: true, attendantPresent: true, previewChecked: true })
  const refusal = next.isError ? operationRefusal(next.error, { operator: true }) : null
  // The server's gate is evaluated without the ticks (they live in this browser), so only their absence is added here.
  const allowed = Boolean(gate?.allowed) && !frozen && confirmed
  const note = !gate ? 'Máy chủ chưa trả quyền cho thao tác này.' : !gate.allowed ? `Chưa khởi hành được: ${gateText(gate)}`
    : frozen ?? (confirmed ? 'Robot bắt đầu đi khi bạn bấm.' : 'Đánh dấu đủ 4 xác nhận tại chỗ.')
  const depart = () => {
    next.reset()
    next.mutateAsync({ id: tour.id, requestId: requestId(`depart:${tour.id}:${tour.rowVersion}`), rowVersion: tour.rowVersion, confirmation })
      .then(() => notify({ title: `Đã khởi hành tới ${targets.next ?? 'điểm dừng đầu tiên'}`, detail: 'Theo dõi robot trên camera và bản đồ.' }), () => undefined)
  }
  // Laid out across the situation band: the four ticks in one row on a wide screen, the button and its note under them.
  return <div className="space-y-2.5">
    {/* Named by its heading rather than a legend, so the tick-all button beside it stays out of the group's name. */}
    <fieldset aria-labelledby="depart-checks-title">
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span id="depart-checks-title" className="text-[13px] font-semibold text-[#0f172a]">Xác nhận tại chỗ</span>
        <button type="button" className={buttonClass('ghost', 'sm')} onClick={tickAll}>{confirmed ? 'Bỏ tích tất cả' : 'Tích tất cả'}</button>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{CONFIRMATIONS.map(({ key, label, hint }) => (
        <label key={key} className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 transition-colors duration-150 motion-reduce:transition-none ${confirmation[key] ? 'border-[#bfdbfe] bg-[#eff6ff]' : 'border-[#e2e8f0] hover:border-[#bfdbfe]'}`}>
          <input type="checkbox" checked={confirmation[key]} onChange={event => setConfirmation(value => ({ ...value, [key]: event.target.checked }))} className="mt-0.5 size-4 accent-[#2563eb]" />
          <span className="min-w-0"><span className="block text-[13px] font-semibold text-[#0f172a]">{label}</span><span className="block text-[11.5px] text-muted">{hint}</span></span>
        </label>
      ))}</div>
      <p data-testid="depart-pose-check" className={`mt-2 flex items-start gap-2 rounded-lg border px-3 py-2 text-[13px] ${posed === 'passed' ? 'border-[#b8dec9] bg-[#edf8f1] text-[#236344]' : posed === 'failed' ? 'border-[#f5c8c2] bg-[#fff4f2] text-[#9d3428]' : 'border-[#e2e8f0] text-[#64748b]'}`}>
        {posed === 'passed' ? <Check size={15} className="mt-0.5 shrink-0" aria-label="Đạt" /> : <X size={15} className="mt-0.5 shrink-0" aria-label={posed === 'failed' ? 'Chưa đạt' : 'Chưa kiểm tra'} />}
        <span className="min-w-0"><span className="block font-semibold">{checkInfo(ROBOT_POSE_CHECK).label} (máy tự kiểm)</span>
          {posed === 'failed' && <span className="block text-[11.5px]">{CHECK_FIX[ROBOT_POSE_CHECK]}</span>}
          {posed === 'notRun' && <span className="block text-[11.5px]">Chưa kiểm tra vì robot chưa báo trạng thái mới trên bản đồ của tuyến.</span>}</span>
      </p>
    </fieldset>
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <p id="depart-note" className={`text-[13px] leading-5 ${allowed ? 'text-[#64748b]' : 'text-[#7d5310]'}`}>{note}</p>
      <button type="button" className={`${buttonClass('primary', 'lg')} w-full !whitespace-normal py-2 text-center [overflow-wrap:anywhere] sm:w-auto sm:min-w-[260px]`} disabled={!allowed || next.isPending} onClick={depart} aria-describedby="depart-note">
        <Play size={18} aria-hidden="true" />{next.isPending ? 'Đang gửi…' : `Khởi hành tới ${targets.next ?? 'điểm dừng đầu tiên'}`}
      </button>
    </div>
    {refusal && <div role="alert" className="space-y-2"><p className="text-[13px] font-semibold text-[#9d3428]">{refusal.message}</p>
      {refusal.checks && <BlockerList checks={refusal.checks} blockedBy={refusal.blockedBy} />}</div>}
  </div>
}

/** The Operator's switch for leaving a POI by itself when its dwell ends; off by default and after a server restart. */
export function AutoAdvanceToggle({ detail, disabled }: { detail: TourDetails; disabled: boolean }) {
  const set = useSetAutoAdvance()
  const [confirming, setConfirming] = useState(false)
  const auto = detail.execution?.autoAdvance
  if (!auto) return null
  const blocked = auto.blockedReason?.split(',').map(id => checkInfo(id)).filter(info => info.group !== 'other').map(info => info.label).join(' · ')
  const save = (enabled: boolean) => set.mutateAsync({ id: detail.tour.id, enabled })
    .then(() => notify({ title: enabled ? 'Đã bật tự đi tiếp' : 'Đã tắt tự đi tiếp' }))
  return <div>
    <label className="flex cursor-pointer items-center justify-between gap-3">
      <span className="min-w-0">
        <span className="block text-[13px] font-semibold text-[#1e293b]">Tự đi tiếp khi hết giờ dừng</span>
        <span className="block text-[11.5px] text-muted">Mặc định tắt. Robot chỉ tự đi khi mọi điều kiện di chuyển đạt; nếu không, nó đứng yên chờ bạn.</span>
        {set.isPending && <span role="status" className="mt-0.5 block text-[11.5px] font-semibold text-[#245e84]">Đang lưu…</span>}
      </span>
      {/* Turning it on lets the robot leave stops without a press, so it is confirmed first; turning it off (the safe side) is immediate. */}
      <input type="checkbox" role="switch" checked={auto.enabled} disabled={disabled || set.isPending || confirming} className="relative h-[22px] w-10 shrink-0 cursor-pointer appearance-none rounded-full bg-[#cbd5e1] transition-colors duration-200 before:absolute before:top-0.5 before:left-0.5 before:size-[18px] before:rounded-full before:bg-white before:shadow-sm before:transition-transform before:duration-200 checked:bg-[#2563eb] checked:before:translate-x-[18px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none motion-reduce:before:transition-none"
        onChange={event => {
          set.reset()
          if (event.target.checked) setConfirming(true)
          else save(false).catch(() => undefined)
        }} />
    </label>
    {auto.blockedReason && <p className="mt-1.5 text-[12.5px] leading-5 text-[#7d5310]">Lần tự đi tại điểm này không thực hiện được: {blocked || 'robot chưa sẵn sàng'}.</p>}
    {set.isError && !confirming && <p role="alert" className="mt-1.5 text-[12.5px] font-semibold text-[#9d3428]">{operationRefusal(set.error).message}</p>}
    <ConfirmationDialog open={confirming} title="Bật tự đi tiếp?" confirmLabel="Bật tự đi tiếp" busyLabel="Đang lưu…" withReason={false}
      description="Khi hết giờ dừng ở mỗi điểm, robot sẽ tự đi tới điểm tiếp theo mà không chờ bạn bấm Đi tiếp. Nó chỉ đi khi mọi điều kiện di chuyển đạt. Bạn tắt lại được bất cứ lúc nào."
      busy={set.isPending} error={set.isError ? operationRefusal(set.error).message : null} confirmDisabled={disabled}
      onCancel={() => { if (!set.isPending) { set.reset(); setConfirming(false) } }}
      onConfirm={() => { save(true).then(() => setConfirming(false), () => undefined) }} />
  </div>
}

/**
 * ADR-0075: what Viewers watch. The Operator switches to the fallback recording when the headset loses its picture
 * and back to live when it works again; nothing switches by itself. Others see the mode without the button.
 * Stage 2: in the recording, the Operator chooses the POI it plays from (`FallbackPoiPicker`); the robot does not move it.
 */
export function VideoModePanel({ detail, isOperator, disabled }: { detail: TourDetails; isOperator: boolean; disabled: boolean }) {
  const set = useSetVideoMode()
  const [open, setOpen] = useState(false)
  const video = detail.video
  if (!video) return null
  const fallback = video.mode === 'FALLBACK'
  const target = fallback ? 'LIVE' : 'FALLBACK'
  const noVideo = !fallback && !video.hasFallbackVideo
  const since = video.since ? new Date(video.since).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : null
  const close = () => { setOpen(false); set.reset() }
  return <div className="rounded-xl border border-[#e2e8f0] px-3 py-2.5" aria-label="Video cho Viewer" role="group">
    <p className="text-[13px] font-semibold text-[#0f172a]">
      Viewer đang xem: {fallback ? 'Bản ghi hành trình (không phải trực tiếp)' : 'Hình trực tiếp'}
    </p>
    {video.actorName && <p className="mt-0.5 text-[11.5px] text-muted">
      {fallback ? 'Chuyển sang bản ghi' : 'Chuyển về trực tiếp'} bởi {video.actorName}{since ? ` lúc ${since}` : ''}{video.reason ? `: ${video.reason}` : ''}
    </p>}
    {isOperator && <>
      <button type="button" className={`${buttonClass(fallback ? 'primary' : 'secondary', 'sm')} mt-2`} disabled={disabled || noVideo || set.isPending}
        onClick={() => setOpen(true)}>
        {fallback ? <Radio size={15} aria-hidden="true" /> : <Film size={15} aria-hidden="true" />}
        {fallback ? 'Chuyển về trực tiếp' : 'Chuyển sang video dự phòng'}
      </button>
      <p className="mt-1.5 text-[11.5px] leading-5 text-muted">{noVideo ? 'Tour này chưa có video dự phòng.'
        : fallback ? 'Nên chuyển về khi robot đang dừng tại một điểm, sau khi kính đã có hình lại.'
          : 'Chỉ dùng khi kính mất hình. Viewer thấy thông báo rồi bản ghi không tiếng; thuyết minh vẫn phát.'}</p>
    </>}
    {fallback && <FallbackPoiPicker detail={detail} selected={video.selectedRevisionStopId ?? null} isOperator={isOperator} disabled={disabled} />}
    <ConfirmationDialog open={open}
      title={fallback ? 'Chuyển về hình trực tiếp?' : 'Chuyển sang video dự phòng?'}
      description={fallback ? 'Viewer rời bản ghi và xem lại hình trực tiếp từ kính.'
        : 'Viewer thấy thông báo, sau đó là bản ghi hành trình được ghi rõ “không phải trực tiếp”, phát từ đầu. Sau đó bạn chọn điểm để bản ghi nhảy tới. Hệ thống không tự chuyển lại.'}
      confirmLabel={fallback ? 'Chuyển về trực tiếp' : 'Chuyển sang video dự phòng'} busyLabel="Đang chuyển…" busy={set.isPending}
      requireReason reasonLabel="Lý do" reasonPlaceholder={fallback ? 'Ví dụ: Kính đã có hình lại' : 'Ví dụ: Kính mất hình giữa đường'}
      error={set.isError ? operationRefusal(set.error).message : undefined}
      onCancel={close}
      onConfirm={reason => set.mutate({ id: detail.tour.id, mode: target, reason }, {
        onSuccess: () => { close(); notify({ title: fallback ? 'Đã chuyển về hình trực tiếp' : 'Đã chuyển sang video dự phòng' }) },
      })} />
  </div>
}

/**
 * ADR-0075 stage 2: the POIs with a mark in the fallback recording, in route order. The Operator presses one and the
 * relay restarts the recording at its mark within a few seconds; pressing the same one again replays it. Before a
 * choice the recording plays from its beginning. Others only see which POI is playing.
 */
function FallbackPoiPicker({ detail, selected, isOperator, disabled }: { detail: TourDetails; selected: string | null; isOperator: boolean; disabled: boolean }) {
  const choose = useSelectFallbackVideoPoi()
  const marks = new Map((detail.fallbackVideoMarks ?? []).map(mark => [mark.revisionStopId, mark.startSeconds]))
  const stops = [...(detail.routeRevision?.stops ?? [])].sort((a, b) => a.stopOrder - b.stopOrder)
    .flatMap(stop => stop.id && marks.has(stop.id) ? [{ id: stop.id, order: stop.stopOrder, name: stop.name, seconds: marks.get(stop.id)! }] : [])
  const playing = stops.find(stop => stop.id === selected)
  const status = playing ? `Bản ghi đang phát từ: ${playing.order}. ${playing.name}` : 'Bản ghi đang phát từ đầu.'
  if (!isOperator || stops.length === 0) return <p className="mt-1.5 text-[11.5px] leading-5 text-muted">
    {status}{isOperator && ' Video này chưa có mốc thời gian cho điểm nào nên không chọn điểm được.'}
  </p>
  return <div className="mt-2.5 border-t border-[#e2e8f0] pt-2" role="group" aria-label="Chọn điểm phát bản ghi">
    <p className="text-[12.5px] font-semibold text-[#0f172a]">{status}</p>
    <p className="mt-0.5 text-[11.5px] leading-5 text-muted">Chọn điểm robot đang ở; bản ghi nhảy tới mốc của điểm đó sau vài giây.</p>
    <div className="mt-1.5 flex flex-wrap gap-1.5">
      {stops.map(stop => <button key={stop.id} type="button" aria-pressed={stop.id === selected}
        className={buttonClass(stop.id === selected ? 'primary' : 'secondary', 'sm')} disabled={disabled || choose.isPending}
        onClick={() => choose.mutate({ id: detail.tour.id, revisionStopId: stop.id }, {
          onSuccess: () => notify({ title: `Đã chọn ${stop.name}`, detail: 'Bản ghi nhảy tới mốc của điểm này sau vài giây.' }),
        })}>
        {stop.order}. {stop.name} <span className="font-normal opacity-80">· {formatMark(stop.seconds)}</span>
      </button>)}
    </div>
    {choose.isError && <p role="alert" className="mt-1.5 text-[12.5px] font-semibold text-[#9d3428]">{operationRefusal(choose.error).message}</p>}
  </div>
}

/**
 * End Early, kept apart from the forward actions and styled as a stop of the
 * Tour, not of the robot: the web page is not an Emergency Stop.
 */
export function EndEarlyAction({ detail }: { detail: TourDetails }) {
  const { tour } = detail
  const end = useEndTourEarly()
  const requestId = useIntentRequestIds()
  return <GatedAction id="end-early" label="Kết thúc sớm Tour" icon={<CircleStop size={18} aria-hidden="true" />} gate={actionGate(detail, 'endEarly')} variant="danger"
    hint="Dừng Tour, không dừng khẩn cấp robot."
    dialog={{ title: 'Kết thúc sớm Tour?', confirmLabel: 'Kết thúc sớm', busyLabel: 'Đang kết thúc…',
      description: <div className="space-y-2">
        <p>Tour chuyển sang Đã hủy và không chạy lại được. {endEarlyEffect(detail)}</p>
        <p>Hệ thống chưa tự báo cho các đoàn hay tắt phát trực tiếp: báo cho đoàn theo cách thông thường.</p>
        <p className="font-semibold text-[#9d3428]">Đây không phải dừng khẩn cấp. Nếu robot cần dừng ngay, bấm nút dừng khẩn cấp trên robot.</p>
      </div>,
      reason: { label: 'Lý do kết thúc sớm', placeholder: 'Ví dụ: Lối đi bị chặn, không thể tiếp tục' } }}
    mutation={end}
    submit={reason => end.mutateAsync({ id: tour.id, requestId: requestId(`end:${tour.id}:${tour.rowVersion}:${reason}`), rowVersion: tour.rowVersion, reason })
      .then(() => notify({ title: `Đã kết thúc sớm Tour “${tour.name}”` }))} />
}
