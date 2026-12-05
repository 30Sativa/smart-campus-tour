import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, CircleAlert, Info, MapPinned, MapPinOff } from 'lucide-react'
import { LoadErrorPanel, PageHeader, panelClass } from '../../../components/ui/ConsolePrimitives'
import { buttonClass } from '../../../components/ui/ui-classes'
import { AdminPage, SkeletonRows } from '../../../features/administration/AdminUi'
import { celebrate, notify } from '../../../components/ui/toast-store'
import { technicalApi, type PoiProposal, type PoiVerification } from '../../../features/technical/api/technical'
import { apiErrorCode, errorText } from '../../../features/technical/technical-format'
import { useMapVersions, usePoiProposals } from '../../../features/technical/technical-hooks'
import { mapCheckLabel, narrationStatus, poiCheckBadge, poiObservationLabels, routeUseLine, verificationMethodLabel } from '../../../features/technical/poi-labels'
import { campusShortStamp } from '../../../features/administration/tours/tour-calendar'
import { ToneBadge } from '../../../features/technical/TechnicalUi'
import { headPresetProblem } from '../../../features/technical/head-camera-preset'
import { HeadCameraPresetField } from '../../../features/administration/pois/HeadCameraPresetField'
import { staffMapLabels, staffMapNote } from '../../../features/administration/map-labels'
import { PoiPosePicker, type PickerMode, type PickerPose } from '../../../features/administration/pois/map/PoiPosePicker'
import { poiTooCloseMessage } from '../../../features/administration/pois/map/poi-separation'
import { clearanceMessage, poseClearance, quantizeMeters, sampleCell, yawDegreesText, yawFromDegrees } from '../../../features/administration/pois/map/occupancy-grid'
import { clearanceMessage, poseClearance, quantizeMeters, yawDegreesText, yawFromDegrees } from '../../../features/administration/pois/map/occupancy-grid'
import { useMapRaster } from '../../../features/administration/pois/map/use-map-raster'
import { UnsavedChangesGuard } from '../../../features/administration/UnsavedChangesGuard'
import { AFTER_SAVE } from '../../../features/administration/after-save'
import { PoiNarrationPanel } from '../../../features/administration/pois/PoiNarrationPanel'
import { PoiHistory } from '../../../features/administration/pois/PoiHistory'
import { awaitingAgainText, effectiveFailRecord, isAwaitingResult } from '../../../features/administration/pois/poi-status'
import { poiErrorText } from '../../../features/administration/pois/errors'
import { ConfirmationDialog } from '../../../components/ui/ConfirmationDialog'
import { useReactivatePoiProposal } from '../../../features/technical/technical-hooks'
import { poiThemeClass, poiInputClass } from '../../../features/administration/pois/poi-ui'
import { Notice } from '../../../components/ui/Notice'
import { NarrationTextField } from '../../../features/administration/pois/NarrationTextField'
import { narrationEstimateText, useNarrationPreview } from '../../../features/administration/pois/use-narration-preview'

function PoiPage({ children }: { children: ReactNode }) {
  return <AdminPage><div className={poiThemeClass}>{children}</div></AdminPage>
}

const card = 'ct-panel min-w-0 rounded-[15px] bg-white shadow-[0_3.5px_5.5px_var(--poi-shadow)]'
/** The page's tabs, kept in `?tab=` so a link (the list's "Chờ duyệt" badge) can open one directly. */
// The cells the server refuses for any POI position (MapOccupancyGrid.EnsureFreePosition).
const CELL_PROBLEMS = {
  occupied: 'Điểm nằm trên ô có vật cản.',
  unknown: 'Điểm nằm trên ô chưa biết của bản đồ.',
  outside: 'Điểm nằm ngoài phạm vi bản đồ.',
} as const
const TABS = [['vi-tri', 'Vị trí & camera'], ['thuyet-minh', 'Thuyết minh'], ['lich-su', 'Lịch sử']] as const
type Tab = typeof TABS[number][0]
/** ADR-0079: a new POI is written with its narration, so its inspector has a narration tab between the two. */
const CREATE_INSPECTOR_TABS = [['info', 'Thông tin điểm'], ['narration', 'Thuyết minh'], ['camera', 'Camera']] as const
const EDIT_INSPECTOR_TABS = [['info', 'Thông tin điểm'], ['camera', 'Camera']] as const
type Inspector = typeof CREATE_INSPECTOR_TABS[number][0]
const focus = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--poi-focus)] focus-visible:ring-offset-2'
const metres = (value: number) => value.toLocaleString('vi-VN', { maximumFractionDigits: 2 })

// Narration is not part of a POI revision any more; it has its own versions and approval (ADR-0060).
type Draft = { mapVersionId: string; name: string; purpose: string; description: string; x: number | null; y: number | null; yaw: number | null; cameraPreset: string }
const empty: Draft = { mapVersionId: '', name: '', purpose: '', description: '', x: null, y: null, yaw: null, cameraPreset: 'FRONT' }

/** The draft exactly as it is sent, so "nothing changed" means the server would get the same revision. */
function payload(draft: Draft) {
  return { mapVersionId: draft.mapVersionId, name: draft.name.trim(), purpose: draft.purpose.trim(), description: draft.description.trim() || null,
    x: draft.x, y: draft.y, yaw: draft.yaw, cameraPreset: draft.cameraPreset }
}
const samePayload = (a: Draft, b: Draft) => JSON.stringify(payload(a)) === JSON.stringify(payload(b))
/**
 * The fields of the server's navigation fingerprint (PoiNavigationFingerprint.Compute), at its precision. A PASS
 * belongs to this fingerprint, so a revision that keeps it keeps the PASS and any other change needs a new check.
 */
const navigationKey = (draft: Draft) => [draft.mapVersionId, draft.x?.toFixed(4), draft.y?.toFixed(4), draft.yaw?.toFixed(6), draft.cameraPreset.trim().toUpperCase()].join('|')

function asDraft(item: PoiProposal): Draft {
  const { revision } = item
  return { mapVersionId: revision.mapVersionId, name: revision.name, purpose: revision.purpose, description: revision.description ?? '', x: revision.x, y: revision.y, yaw: revision.yaw, cameraPreset: revision.cameraPreset }
}

export default function StaffManagePoiFormPage() {
  const { poiId } = useParams()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedTab = searchParams.get('tab')
  const inspectorTabs: ReadonlyArray<readonly [Inspector, string]> = poiId ? EDIT_INSPECTOR_TABS : CREATE_INSPECTOR_TABS
  const requestedPanel = searchParams.get('panel')
  const inspector: Inspector = inspectorTabs.find(([key]) => key === requestedPanel)?.[0] ?? 'info'
  const chooseInspector = (panel: Inspector) => setSearchParams(params => {
    const next = new URLSearchParams(params)
    next.set('panel', panel)
    return next
  })
  // A new POI has only its position and content; narration and history need a saved POI.
  const tab: Tab = poiId && TABS.some(([key]) => key === requestedTab) ? requestedTab as Tab : 'vi-tri'
  const queryClient = useQueryClient()
  const maps = useMapVersions()
  const proposalQuery = useQuery({ queryKey: ['technical', 'poi-proposal', poiId], queryFn: () => technicalApi.getPoiProposal(poiId!), enabled: Boolean(poiId) })
  const [draftOverride, setDraftOverride] = useState<Draft | null>(null)
  const [saved, setSaved] = useState<PoiProposal | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [poseMode, setPoseMode] = useState<PickerMode>('position')
  // ADR-0079: the first narration draft, written in the create form and sent with the POI. An edit has its own tab.
  const [narrationText, setNarrationText] = useState('')
  const [narrationError, setNarrationError] = useState<string | null>(null)
  const listenButton = useNarrationPreview()
  const narrationMissing = !poiId && !narrationText.trim()
  const current = saved ?? proposalQuery.data ?? null
  // A save clears the override, so the form then shows the revision the server just returned.
  const draft = draftOverride ?? (current ? asDraft(current) : empty)
  const baseline = current ? asDraft(current) : empty
  const changed = !samePayload(draft, baseline) || (!poiId && Boolean(narrationText.trim()))
  const navigationChanged = Boolean(current) && navigationKey(draft) !== navigationKey(baseline)
  const passed = current?.revision.navigationStatus === 'PASS'
  // The server refuses a new revision of a submitted one that is still waiting for its check (CreatePoiRevisionCommand,
  // POI_AWAITING_RESULT). It says so itself: a revision sent again after a FAIL still reads FAIL until it is checked.
  const waiting = isAwaitingResult(current?.revision)
  // The FAIL Staff acts on; one already sent again is waiting instead.
  const failed = current?.revision.navigationStatus === 'FAIL' && !waiting
  const mapMissingFromList = Boolean(poiId && current && !maps.data?.some(item => item.map.id === current.revision.mapVersionId))
  const mapDetailsQuery = useQuery({
    queryKey: ['technical', 'map', current?.revision.mapVersionId],
    queryFn: () => technicalApi.getMap(current!.revision.mapVersionId),
    enabled: mapMissingFromList,
  })
  const selectedItem = maps.data?.find(item => item.map.id === draft.mapVersionId)
    ?? (mapDetailsQuery.data?.map.id === draft.mapVersionId ? mapDetailsQuery.data : undefined)
  // ADR-0066: the robot assigned to this map and whether it is ready there; the last passing check elsewhere says neither.
  const runningRobot = selectedItem?.runningRobot ?? null
  const runningReady = runningRobot?.readiness.state === 'READY'
  const eligibleMaps = (maps.data ?? []).filter(item => item.canUseForPoiPreparation)
  const mapLabel = staffMapLabels(maps.data ?? [])
  // B4: the same note the route and Tour forms print beside a map (staffMapNote).
  const selectedMapLabel = selectedItem ? mapLabel(selectedItem.map, staffMapNote(selectedItem).note) : 'Chọn bản đồ'
  const { map: pickerMap, error: mapError, retry: retryMap } = useMapRaster(draft.mapVersionId)
  const mapEligible = Boolean(selectedItem?.canUseForPoiPreparation)
  const historicalReadOnly = Boolean(current && selectedItem && !mapEligible)
  // ADR-0062: a retired POI takes no new revision, submission or narration change until Staff reactivates it.
  const retired = Boolean(current?.retiredAt)
  const reactivate = useReactivatePoiProposal()
  const pose: PickerPose = { x: draft.x, y: draft.y, yaw: draft.yaw }
  const proposals = usePoiProposals()

  const history = useQuery({ queryKey: ['technical', 'poi-history', poiId], queryFn: () => technicalApi.getPoiHistory(poiId!), enabled: Boolean(poiId) })
  const mapSectionRef = useRef<HTMLElement>(null)
  // "Sent before": this revision or an earlier one went to Technical, so sending now is a re-check.
  const sentBefore = Boolean(current) && (Boolean(current!.revision.isSubmitted) || passed || failed
    || Boolean(history.data?.revisions.some(revision => revision.isSubmitted)) || Boolean(history.data?.verificationRecords.length))
  // A PASS POI whose position, heading, camera and map are unchanged keeps its PASS on save, so it offers one button.
  const keepsPass = Boolean(current) && passed && !navigationChanged
  const failRecord = failed && current ? effectiveFailRecord(current.revision, history.data?.revisions ?? [], history.data?.verificationRecords ?? []) : null
  const invalidatePoi = async (id: string) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['technical', 'poi-proposals'] }),
      queryClient.invalidateQueries({ queryKey: ['technical', 'poi-proposal', id] }),
      queryClient.invalidateQueries({ queryKey: ['technical', 'poi-history', id] }),
    ])
  }
  const openPosition = () => {
    setSearchParams(params => { const next = new URLSearchParams(params); next.set('tab', 'vi-tri'); return next })
    // The panel is un-hidden on the next render; scroll once it is laid out.
    setTimeout(() => mapSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }), 0)
  }
  const update =(values: Partial<Draft>) => { setDraftOverride(value => ({ ...draft, ...value, ...values })); setError(null) }
  const mutate = async (action: 'save' | 'submit') => {
    // Enter in a field submits the form even while Save is disabled.
    if ((action === 'save' && current && !changed) || (waiting && changed)) return
    if (retired) return
    if (!mapEligible || historicalReadOnly || !draft.mapVersionId || !draft.name.trim() || !draft.purpose.trim() || draft.x == null || draft.y == null || draft.yaw == null) {
      setError('Cần chọn bản đồ, nhập tên, mục đích và đặt vị trí cùng hướng trên bản đồ.')
      return
    }
    const cameraProblem = headPresetProblem(draft.cameraPreset)
    if (cameraProblem) {
      setError(cameraProblem)
      return
    }
    if (narrationMissing) {
      setError('Cần viết thuyết minh để tạo POI.')
      chooseInspector('narration')
      return
    }
    if (positionProblem) {
      setError(positionProblem)
      return
    }
    if (tooCloseText) {
      setError(tooCloseText)
      return
    }
    const body = { ...payload(draft), x: draft.x, y: draft.y, yaw: draft.yaw }
    setBusy(true); setError(null)
    try {
      let result = current
      const created = !result
      // Nothing changed: no new revision, so the history does not gain a copy of the current one.
      if (!result || changed) {
        result = result ? await technicalApi.revisePoiProposal(result.id, result, body) : await technicalApi.createPoiProposal(body, { narrationText: narrationText.trim() })
        setSaved(result)
        setDraftOverride(null)
        await invalidatePoi(result.id)
      }
      if (action === 'submit') {
        result = await technicalApi.submitPoiProposal(result.id, result)
        setSaved(result)
        await invalidatePoi(result.id)
      }
      const submitted = action === 'submit'
      const draftWaiting = 'Thuyết minh bản 1 đang chờ một Staff khác duyệt.'
      if (created) celebrate({ title: `Đã tạo POI “${body.name}”`, detail: submitted ? `Đã gửi kiểm chứng. POI dùng được cho tuyến khi kỹ thuật xác nhận đạt và thuyết minh được duyệt. ${draftWaiting}` : `Đã lưu, chưa gửi kiểm. Gửi kiểm chứng để kỹ thuật xác nhận đạt trước khi dùng cho tuyến. ${draftWaiting}` })
      else notify(submitted
        ? { title: sentBefore ? `Đã gửi kiểm lại POI “${body.name}”` : `Đã gửi kiểm chứng POI “${body.name}”`, detail: 'Chờ kỹ thuật xác nhận. Gửi kiểm chứng chưa có nghĩa là đã đạt.' }
        : { title: `Đã lưu POI “${body.name}”`, detail: keepsPass ? 'Vẫn đạt kiểm chứng, không cần kiểm lại.'
          : failed && !navigationChanged ? 'Vẫn giữ kết quả không đạt. Sửa vị trí, hướng hoặc camera rồi gửi kiểm lại.'
          : sentBefore ? 'Chưa gửi kiểm lại. Gửi kiểm lại khi sẵn sàng để kỹ thuật kiểm tra trên robot.' : 'Chưa gửi kiểm chứng.' })
      if (!poiId) navigate(`/staff/manage/pois/${result.id}`, { replace: true, ...AFTER_SAVE })
    } catch (cause) {
      if (apiErrorCode(cause) === 'POI_NARRATION_REQUIRED') {
        // The server's sentence, under the box it is about.
        setNarrationError(errorText(cause))
        chooseInspector('narration')
      }
      setError(poiErrorText(cause))
      if (isMapEligibilityConflict(cause)) {
        await maps.refetch()
        if (current && mapMissingFromList) await mapDetailsQuery.refetch()
      }
    }
    finally { setBusy(false) }
  }

  // A2: a FAIL blamed on the robot, once Technical has fixed it. The server copies this revision and sends the copy.
  const [confirmResubmit, setConfirmResubmit] = useState(false)
  const [resubmitError, setResubmitError] = useState<string | null>(null)
  const resubmitSamePose = async () => {
    if (!current) return
    setBusy(true); setResubmitError(null)
    try {
      const result = await technicalApi.resubmitPoiSamePose(current.id, current)
      setSaved(result)
      setDraftOverride(null)
      setConfirmResubmit(false)
      await invalidatePoi(result.id)
      notify({ title: `Đã gửi kiểm lại POI “${result.revision.name}”`, detail: 'Chờ kỹ thuật xác nhận. Gửi kiểm chứng chưa có nghĩa là đã đạt.' })
    } catch (cause) {
      setResubmitError(poiErrorText(cause))
    } finally { setBusy(false) }
  }

  if ((proposalQuery.isPending && poiId) || maps.isPending || (mapMissingFromList && mapDetailsQuery.isPending)) return <PoiPage><SkeletonRows rows={5} label="Đang tải điểm tham quan" /></PoiPage>
  if (proposalQuery.isError || maps.error || (mapMissingFromList && mapDetailsQuery.isError)) return <PoiPage>
    <LoadErrorPanel title="Không tải được điểm tham quan hoặc bản đồ." onRetry={() => {
      // Only what failed is read again.
      if (proposalQuery.isError) void proposalQuery.refetch()
      if (maps.error) void maps.refetch()
      if (mapMissingFromList && mapDetailsQuery.isError) void mapDetailsQuery.refetch()
    }} />
  </PoiPage>

  const back = { to: '/staff/manage/pois', label: 'Danh sách POI' }
  if (!poiId && eligibleMaps.length === 0) return <PoiPage>
    <PageHeader eyebrow="Nội dung tham quan" back={back} title="Tạo điểm tham quan" description="Điểm tham quan được đặt trên một bản đồ đã kiểm tra đạt." />
    <section className={`${panelClass} px-6 py-10 text-center`} role="status">
      <MapPinOff size={28} className="mx-auto text-[var(--poi-warn)]" aria-hidden="true" />
      <h2 className="mt-3 text-[15px] font-semibold text-[var(--poi-ink)]">Chưa có bản đồ được kỹ thuật xác nhận đạt</h2>
      <p className="mx-auto mt-1 max-w-md text-sm text-[var(--poi-muted)]">Điểm tham quan phải được đặt trên một bản đồ đã kiểm tra đạt. Hãy liên hệ kỹ thuật viên trước khi tạo POI.</p>
      {(maps.data?.length ?? 0) > 0 && <ul className="mx-auto mt-4 max-w-md divide-y divide-[var(--poi-rule)] rounded-xl border border-[var(--poi-rule)] text-left text-sm">
        {maps.data!.map(item => <li key={item.map.id} className="flex items-center justify-between gap-3 px-3 py-2"><span className="text-[var(--poi-text)]">{mapLabel(item.map)}</span><span className="text-xs font-semibold text-[var(--poi-warn)]">{mapCheckLabel(item.technicalCheckStatus)}</span></li>)}
      </ul>}
    </section>
  </PoiPage>

  // A submitted revision waiting for its check takes no new revision (CreatePoiRevisionCommand), so its fields are locked
  // up front instead of failing on save. There is no way to withdraw a submission yet.
  const frozen = retired || waiting
  const locked = !mapEligible || historicalReadOnly || frozen
  const placed = draft.x != null && draft.y != null
  // The other POIs on this map, numbered as on "Quản lý POI", so Staff sees where points already stand and does not
  // place a second one on the same spot. A retired POI no longer takes new routes, so it is left out.
  const existing = (proposals.data ?? []).filter(p => p.revision.mapVersionId === draft.mapVersionId)
    .map((p, index) => ({ p, label: String(index + 1) }))
    .filter(({ p }) => p.id !== poiId && !p.retiredAt)
    .map(({ p, label }) => ({ x: p.revision.x, y: p.revision.y, label, name: p.revision.name }))
  // The server's rule for two stops in a row: closer than this, the two POIs can never follow each other.
  const separation = selectedItem?.routeMinStopSeparationMeters
  const nearest = placed ? existing.map(point => ({ point, meters: Math.hypot(point.x - draft.x!, point.y - draft.y!) })).sort((a, b) => a.meters - b.meters)[0] : undefined
  const nearExisting = nearest && separation != null && nearest.meters < separation ? nearest : null
  // ADR-0084: the server refuses a new position inside another POI's circle. A revision that keeps its map and X/Y
  // writes no new position, so a pair saved before the rule still only gets the note.
  const positionKept = Boolean(current) && current!.revision.mapVersionId === draft.mapVersionId && current!.revision.x === draft.x && current!.revision.y === draft.y
  const tooClose = nearExisting && !positionKept ? nearExisting : null
  const tooCloseText = tooClose ? poiTooCloseMessage(tooClose.point.name, tooClose.meters, separation!) : null
  // The server refuses a POI on an occupied, unknown or outside cell, and a newly written one too close to an obstacle
  // (PoiProposalRules.ValidateWrittenPosition), so the saves stay off and say why. Unknown while the map is still loading.
  const cell = placed && pickerMap ? sampleCell(pickerMap, pickerMap.pixels ?? null, { x: draft.x!, y: draft.y! }) : null
  const clearanceMeters = selectedItem?.poiClearanceMeters
  const obstacleText = cell && cell in CELL_PROBLEMS ? CELL_PROBLEMS[cell as keyof typeof CELL_PROBLEMS]
    : cell && !positionKept && clearanceMeters != null && poseClearance(pickerMap!, pickerMap!.pixels ?? null, { x: draft.x!, y: draft.y! }, clearanceMeters) === 'blocked'
      ? clearanceMessage(clearanceMeters) : null
  const positionProblem = tooCloseText ? `${tooCloseText} Đặt lại vị trí ngoài vòng nét đứt.` : obstacleText ? `${obstacleText} Chưa lưu được: đặt lại vị trí trên ô trống.` : null

  const typedName = draft.name.trim().toLocaleLowerCase('vi')
  const sameName = typedName ? existing.find(point => point.name.trim().toLocaleLowerCase('vi') === typedName) : undefined
  const contentReady = Boolean(draft.name.trim() && draft.purpose.trim())
  const narration = current ? narrationStatus(current.narration) : null
  // A PASS alone is not enough for a route: its narration must be approved as well (ADR-0060).
  const passedText = narration?.approved ? 'Đã đạt, dùng được trong tuyến.' : 'Đã đạt kiểm chứng. Còn chờ duyệt thuyết minh trước khi dùng cho tuyến.'
  const steps: Array<[boolean, string, string]> = [
    [Boolean(selectedItem), 'Bản đồ đã chọn', 'Chưa chọn bản đồ'],
    [placed, 'Vị trí đã đặt', 'Vị trí chưa đặt'],
    [draft.yaw != null, 'Hướng đã chọn', 'Hướng chưa chọn'],
    [contentReady && !narrationMissing, 'Nội dung đủ', 'Nội dung chưa đủ'],
  ]
  // What Save and Send would do from here, in the server's terms; see navigationKey above.
  const outcome: { tone: 'ok' | 'info' | 'warn'; text: string } | null = !current
    ? { tone: 'ok', text: 'Lưu xong có thể gửi kiểm chứng. Gửi kiểm chứng là chờ Kỹ thuật kiểm tra trên robot, chưa phải Đạt.' }
    : !changed
      ? passed ? { tone: narration?.approved ? 'ok' : 'info', text: passedText }
        : waiting ? { tone: 'info', text: 'Đang chờ kỹ thuật kiểm tra.' }
        : failed ? { tone: 'warn', text: current.revision.isSubmitted ? 'Kỹ thuật ghi không đạt. POI đặt sai: sửa vị trí, hướng hoặc góc camera rồi gửi lại. Lỗi do robot: khi Kỹ thuật báo đã sửa robot, bấm Gửi kiểm lại cùng vị trí.' : 'Kỹ thuật ghi không đạt cho vị trí này. Gửi kiểm chứng để kiểm tra lại.' }
        : { tone: 'info', text: 'Đã lưu, chưa gửi kiểm.' }
      : waiting ? { tone: 'warn', text: 'Đang chờ kỹ thuật kiểm tra nên chưa lưu được thay đổi. Chờ có kết quả rồi sửa tiếp.' }
      : navigationChanged
        ? passed ? { tone: 'warn', text: 'Lưu sẽ tạo bản mới và phải gửi kiểm chứng lại. Tuyến và Tour đang dùng bản cũ không bị ảnh hưởng.' }
          : failed ? { tone: 'info', text: 'Lưu sẽ tạo bản mới và phải gửi kiểm chứng lại.' }
          : { tone: 'info', text: 'Lưu sẽ tạo phiên bản mới, chưa gửi kiểm.' }
        : passed ? { tone: 'ok', text: 'Lưu sẽ tạo bản mới và giữ kết quả đạt.' }
          : failed ? { tone: 'warn', text: 'Lưu sẽ tạo bản mới. Vị trí, hướng và góc camera không đổi nên vẫn giữ kết quả không đạt.' }
          : { tone: 'info', text: 'Lưu sẽ tạo phiên bản mới, chưa gửi kiểm.' }
  const saveBlocked = Boolean(current) && (!changed || waiting)
  // B3: a POI that is only to be read offers no save at all, and the way out is back to the list.
  const readOnly = Boolean(current) && locked
  // A2: the server takes it only for a submitted revision whose result in effect is FAIL; an edit goes the normal way.
  const canResubmitSamePose = Boolean(current) && failed && Boolean(current!.revision.isSubmitted) && !locked && !changed && !current!.discardedAt
  const waitingAgain = current && waiting ? awaitingAgainText(current.revision) : null
  // Sending again adds nothing when the revision it would send is already submitted or already holds a PASS.
  const submitBlocked = Boolean(current) && (waiting || (!changed && (current!.revision.isSubmitted || passed)) || (changed && !navigationChanged && passed))
  const missing = [!draft.mapVersionId && 'bản đồ', !placed && 'vị trí', draft.yaw == null && 'hướng robot', !draft.name.trim() && 'tên POI', !draft.purpose.trim() && 'mục đích', narrationMissing && 'thuyết minh', headPresetProblem(draft.cameraPreset) && 'hoạt động đầu camera hợp lệ'].filter(Boolean) as string[]
  // Both saves send the POI with its narration, so a new POI cannot be saved until it is written (ADR-0079).
  const narrationBlocked = narrationMissing
  // "thuyết minh" in that list opens its tab; the other items stay plain text.
  const narrationAt = missing.indexOf('thuyết minh')
  const missingBefore = narrationAt < 0 ? missing : missing.slice(0, narrationAt)
  const missingAfter = narrationAt < 0 ? [] : missing.slice(narrationAt + 1)
  const field = `${poiInputClass} mt-1.5`
  const label = 'flex items-center gap-1 text-sm font-medium text-[var(--poi-ink)]'
  return <PoiPage>
    <UnsavedChangesGuard when={changed && !locked} />
    <PageHeader eyebrow="Nội dung tham quan" back={back} title={poiId ? (current?.revision.name ?? 'Điểm tham quan') : 'Tạo điểm tham quan'}
      description={waiting ? 'Đang chờ Kỹ thuật kiểm tra trên robot. Chỉ xem được cho tới khi có kết quả.' : readOnly ? 'Điểm này đang ở chế độ chỉ xem.' : 'Đặt vị trí và hướng robot, sau đó hoàn thiện nội dung.'} />
    {current && retired && <div className="mb-4"><Notice tone="warn">
      <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="min-w-0 flex-1">POI này đã ngưng dùng. Tuyến và Tour đã lưu vẫn giữ điểm này, nhưng tuyến mới không chọn được. Trang chỉ để xem; dùng lại POI để sửa, gửi kiểm hoặc đổi thuyết minh.</span>
        {current.canReactivate && <button type="button" disabled={reactivate.isPending} className={buttonClass('secondary', 'sm')}
          onClick={() => reactivate.mutate(current, { onSuccess: result => { setSaved(result); void invalidatePoi(result.id) } })}>
          {reactivate.isPending ? 'Đang lưu…' : 'Dùng lại'}</button>}
      </span>
      {reactivate.error && <span role="alert" className="mt-1 block text-[var(--poi-danger)]">{errorText(reactivate.error)}</span>}
    </Notice></div>}
    {current?.discardedAt && <div className="mb-4"><Notice tone="warn">POI này đã bị xóa khỏi danh sách. Trang chỉ để xem.</Notice></div>}
    {current && waiting && !retired && <div className="mb-4"><Notice tone="info">{waitingAgain && <span className="mb-1 block font-semibold">{waitingAgain}</span>}Đang chờ kỹ thuật kiểm tra trên robot nên chưa sửa được vị trí, camera hay nội dung. Khi có kết quả Đạt hoặc Không đạt, bạn sửa tiếp được. Thuyết minh vẫn viết và duyệt được ở tab Thuyết minh.</Notice></div>}
    {current && <PoiHeadline proposal={current} />}
    {current && failed && <PoiFailBanner record={failRecord} onFix={openPosition}
      cameraPreset={history.data?.revisions.find(item => item.id === failRecord?.proposalRevisionId)?.cameraPreset ?? current.revision.cameraPreset} />}
    {current && <div role="tablist" aria-label="Phần của POI" className="mb-4 flex flex-wrap gap-1.5 border-b border-[var(--poi-rule)]">
      {TABS.map(([key, title]) => <button key={key} type="button" role="tab" id={`poi-tab-${key}`} aria-selected={tab === key} aria-controls={`poi-panel-${key}`}
        onClick={() => setSearchParams(params => { const next = new URLSearchParams(params); next.set('tab', key); return next })}
        className={`-mb-px rounded-t-lg border-b-2 px-3.5 py-2 text-sm font-semibold transition-colors active:bg-[var(--poi-soft)] disabled:opacity-50 motion-reduce:transition-none ${focus} ${tab === key ? 'border-[var(--poi-focus)] text-[var(--poi-visor)]' : 'border-transparent text-[var(--poi-muted)] hover:text-[var(--poi-visor)]'}`}>{title}</button>)}
    </div>}

    {/* Every panel stays mounted and only the chosen one shows, so switching tabs keeps what is being typed. */}
    <div role="tabpanel" id="poi-panel-vi-tri" aria-labelledby={current ? 'poi-tab-vi-tri' : undefined} hidden={tab !== 'vi-tri'}>
    {current?.revision.verificationMethod && <div className="mb-4"><Notice tone="info">Cách kiểm chứng: {verificationMethodLabel[current.revision.verificationMethod]}.</Notice></div>}
    {current?.sourcePoiId && !current.narration?.approved && <div className="mb-4"><Notice tone="warn">POI này được nhập từ tệp ghi pose trên robot. Thêm tên ở đây và viết thuyết minh ở tab Thuyết minh; vị trí giữ nguyên thì không phải kiểm chứng lại.</Notice></div>}
    {current && selectedItem && !selectedItem.canUseForPoiPreparation && <div className="mb-4"><Notice tone="warn">Bản đồ của điểm này hiện không đủ điều kiện để chỉnh sửa: {selectedItem.preparationBlockReason} Lịch sử và kết quả kiểm chứng vẫn được giữ; bản đồ và vị trí bên dưới chỉ để xem.</Notice></div>}

    <form id="poi-form" className={`${poiThemeClass} overflow-clip rounded-2xl border border-[var(--poi-rule)] bg-[var(--poi-paper)] shadow-xs`}
      onInvalidCapture={event => {
        const target = event.target
        if (!(target instanceof HTMLElement)) return
        const next = target.closest('#poi-inspector-info') ? 'info' : target.closest('#poi-inspector-narration') ? 'narration' : target.closest('#poi-inspector-camera') ? 'camera' : null
        if (next && next !== inspector) {
          event.preventDefault()
          chooseInspector(next)
          requestAnimationFrame(() => target.focus())
        }
      }}
      onSubmit={event => { event.preventDefault(); void mutate('save') }}>
    <section className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-[var(--poi-rule)] p-4 lg:px-5" aria-label="Bản đồ và tiến độ">
      <label htmlFor="poi-map" className="text-sm text-[var(--poi-muted)]">Bản đồ</label>
      <select title={selectedMapLabel} id="poi-map" aria-label="Bản đồ" disabled={Boolean(current) && frozen} className={`h-10 w-full min-w-0 appearance-auto! truncate rounded-xl border border-[var(--poi-control)] bg-[var(--poi-paper)] px-3 text-sm font-semibold text-[var(--poi-text)] sm:w-80 ${focus}`} required value={draft.mapVersionId} onChange={event => { update({ mapVersionId: event.target.value, x: null, y: null, yaw: null }); setPoseMode('position') }}><option value="">Chọn bản đồ</option>{maps.data?.map(item => { const { map } = item; const { note, blocked } = staffMapNote(item); return <option key={map.id} value={map.id} disabled={blocked}>{mapLabel(map, note)}</option> })}{selectedItem && !maps.data?.some(item => item.map.id === selectedItem.map.id) && <option value={selectedItem.map.id} disabled={staffMapNote(selectedItem).blocked}>{mapLabel(selectedItem.map, staffMapNote(selectedItem).note)}</option>}</select>
      {runningRobot && <span className="max-w-full rounded-lg bg-[var(--poi-soft)] px-2.5 py-1 text-xs font-medium text-[var(--poi-accent-ink)] [overflow-wrap:anywhere]">{runningReady ? `Robot đang dùng: ${runningRobot.robotCode}` : `${runningRobot.robotCode} đã gán bản đồ này, chưa sẵn sàng`}</span>}
      <ol aria-label="Tiến độ" className="flex flex-wrap items-center gap-x-3 gap-y-2 xl:ml-auto xl:border-l xl:border-[var(--poi-rule)] xl:pl-4">
        {steps.map(([ok, done, todo], index) => (
          <li key={done} className="flex items-center gap-2 text-[13px]">
            {index > 0 && <span aria-hidden="true" className="h-px w-3 bg-[var(--poi-body)]" />}
            <span aria-hidden="true" className={`grid size-5 place-items-center rounded-full text-[11px] font-bold ${ok ? 'bg-[var(--poi-soft)] text-[var(--poi-accent-ink)]' : 'bg-[var(--poi-ground)] text-[var(--poi-control)]'}`}>{ok ? <Check size={12} strokeWidth={3} /> : index + 1}</span>
            <span className={ok ? 'font-semibold text-[var(--poi-ink)]' : 'text-[var(--poi-muted)]'}>{ok ? done : todo}</span>
          </li>
        ))}
      </ol>
    </section>
    {selectedItem?.technicalCheckStatus === 'PASSED' && !runningReady && <div role="status" className="mb-4"><Notice tone="warn">Chưa có robot sẵn sàng trên bản đồ này. POI gửi đi sẽ chờ tới khi Kỹ thuật gán và kiểm tra robot.</Notice></div>}

    <div className="grid lg:grid-cols-[minmax(0,1fr)_370px]">
      <div className="min-w-0 bg-[var(--poi-ground)]">
      <section ref={mapSectionRef} className="min-w-0 scroll-mt-4 p-4 lg:sticky lg:top-4 lg:p-5" aria-label="Vị trí và hướng robot">
        <h2 className="mb-3 text-base font-semibold text-[var(--poi-ink)]">Vị trí & hướng robot</h2>
        {mapError && <div role="alert" className="mb-3"><Notice tone="danger" action={<button type="button" onClick={retryMap} className={buttonClass('secondary', 'sm')}>Thử lại</button>}>{mapError}</Notice></div>}
        {pickerMap && selectedItem ? <PoiPosePicker layout="workbench" placing="vị trí" map={pickerMap} pose={pose} editable={mapEligible && !frozen} mode={mapEligible && !frozen ? poseMode : 'pan'} onModeChange={setPoseMode} onPoseChange={value => update(value)} clearanceMeters={selectedItem.poiClearanceMeters}
          landmarks={existing} landmarkNames blockInsideLandmarks landmarkLegend="điểm đã có trên bản đồ" landmarkRadiusMeters={separation} /> : <div className="grid min-h-[260px] lg:min-h-[440px] place-items-center rounded-xl border border-[var(--poi-rule)] bg-[var(--poi-paper)] p-5 text-center text-sm text-[var(--poi-muted)]"><div><MapPinned size={26} className="mx-auto mb-2 text-[var(--poi-control)]" aria-hidden="true" />{mapDetailsQuery.isError ? 'Không tải được bản đồ lịch sử.' : mapError ? 'Chưa tải được bản đồ.' : draft.mapVersionId ? 'Đang tải bản đồ…' : 'Chọn bản đồ ở trên để đặt vị trí điểm.'}</div></div>}
        <p className="mt-4 text-sm text-[var(--poi-ink)]">{placed && draft.yaw != null
          ? `Đã đặt vị trí trên bản đồ, robot quay hướng ${yawDegreesText(draft.yaw)}°.`
          : placed ? 'Đã đặt vị trí. Tiếp theo, chọn hướng robot nhìn trên bản đồ.'
          : 'Bấm vào bản đồ để đặt vị trí, rồi chọn hướng robot nhìn tới.'}</p>
        {positionProblem ? <p id="poi-too-close" role="alert" className="mt-2 flex items-start gap-2 rounded-lg bg-[var(--poi-danger-soft)] px-3 py-2 text-sm font-semibold text-[var(--poi-danger)]">
          <CircleAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{positionProblem}</span>
        {tooCloseText ? <p id="poi-too-close" role="alert" className="mt-2 flex items-start gap-2 rounded-lg bg-[var(--poi-danger-soft)] px-3 py-2 text-sm font-semibold text-[var(--poi-danger)]">
          <CircleAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{tooCloseText} Đặt lại vị trí ngoài vòng nét đứt.</span>
        </p> : nearExisting && <p role="status" className="mt-2 flex items-start gap-2 rounded-lg bg-[var(--poi-warn-soft)] px-3 py-2 text-sm font-semibold text-[var(--poi-warn)]">
          <CircleAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>Gần điểm {nearExisting.point.label}. {nearExisting.point.name}, cách {metres(nearExisting.meters)} m. Hai điểm cách nhau dưới {metres(separation!)} m không thể là hai điểm dừng liền nhau trong một tuyến; kiểm tra lại nếu không định đặt trùng.</span>
        </p>}
        {/* One set of fields, synced both ways with the map: clicking the map fills them, typing moves the marker.
            Folded away: most Staff place the POI on the map and never need the numbers. */}
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer text-[var(--poi-muted)]">Nhập tọa độ chính xác (không bắt buộc)</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <PoseNumberField label="X (m)" value={draft.x} disabled={locked} change={x => update({ x: x == null ? null : quantizeMeters(x) })} />
          <PoseNumberField label="Y (m)" value={draft.y} disabled={locked} change={y => update({ y: y == null ? null : quantizeMeters(y) })} />
          <YawDegreesField yaw={draft.yaw} disabled={locked} change={yaw => update({ yaw })} />
        </div>
        </details>
      </section>
      </div>
      <div className="min-w-0 border-t border-[var(--poi-rule)] bg-[var(--poi-paper)] lg:border-t-0 lg:border-l">
        <div role="tablist" aria-label="Bảng chỉnh sửa POI" className="flex gap-5 border-b border-[var(--poi-rule)] px-4 lg:px-5">
          {inspectorTabs.map(([key, title]) => <button key={key} id={`poi-inspector-tab-${key}`} type="button" role="tab"
            aria-selected={inspector === key} aria-controls={`poi-inspector-${key}`} tabIndex={inspector === key ? 0 : -1}
            onClick={() => chooseInspector(key)} onKeyDown={event => {
              if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
              event.preventDefault()
              const keys = inspectorTabs.map(([tabKey]) => tabKey)
              const at = keys.indexOf(inspector)
              const next = event.key === 'Home' ? keys[0] : event.key === 'End' ? keys[keys.length - 1]
                : keys[(at + (event.key === 'ArrowRight' ? 1 : keys.length - 1)) % keys.length]
              chooseInspector(next)
              document.getElementById(`poi-inspector-tab-${next}`)?.focus()
            }}
            className={`min-h-12 whitespace-nowrap border-b-2 px-0 py-3 text-[13px] font-semibold transition-colors active:text-[var(--poi-accent)] disabled:opacity-50 motion-reduce:transition-none ${focus} ${inspector === key ? 'border-[var(--poi-accent)] text-[var(--poi-accent-ink)]' : 'border-transparent text-[var(--poi-muted)] hover:text-[var(--poi-ink)]'}`}>{title}</button>)}
        </div>
        <div role="tabpanel" id="poi-inspector-info" aria-labelledby="poi-inspector-tab-info" hidden={inspector !== 'info'}>
      <aside className="space-y-5 p-4 lg:p-5" aria-label="Nội dung điểm">
        <div className="space-y-5">
        <div className="space-y-3.5">
          <h2 className="text-base font-semibold text-[var(--poi-ink)]">Thông tin điểm</h2>
          <div><span className={label}><label htmlFor="poi-name">Tên POI</label></span><input id="poi-name" readOnly={frozen} className={field} required maxLength={150} value={draft.name} onChange={e => update({ name: e.target.value })} placeholder="Sảnh thư viện" />
            {sameName && <p role="status" className="mt-1.5 text-xs font-semibold text-[var(--poi-warn)]">Bản đồ này đã có điểm {sameName.label} cùng tên. Đặt tên khác để dễ phân biệt.</p>}</div>
          <div><span className={label}><label htmlFor="poi-purpose">Mục đích</label></span><input id="poi-purpose" readOnly={frozen} className={field} required maxLength={500} value={draft.purpose} onChange={e => update({ purpose: e.target.value })} placeholder="Giới thiệu khu tự học" /></div>
          <div><span className={label}><label htmlFor="poi-description">Ghi chú nội bộ</label><span className="font-normal text-[var(--poi-muted)]">(không bắt buộc)</span></span><textarea id="poi-description" readOnly={frozen} className={field} rows={3} maxLength={1000} value={draft.description} onChange={e => update({ description: e.target.value })} placeholder="Lưu ý dành cho Staff…" />
            {/* The API field stays `description`; owners took it for the narration students hear. */}
            <p className="mt-1 text-xs text-[var(--poi-muted)]">Chỉ Staff xem. {poiId ? <>Nội dung cho học sinh ở <Link to={{ search: '?tab=thuyet-minh' }} className="font-semibold text-[var(--poi-accent)] underline">tab Thuyết minh</Link>.</> : <>Nội dung cho học sinh ở <button type="button" onClick={() => chooseInspector('narration')} className="font-semibold text-[var(--poi-accent)] underline">tab Thuyết minh</button>.</>}</p></div>
        </div>
        <p className="flex items-start gap-2 text-xs text-[var(--poi-muted)]"><Info size={14} aria-hidden="true" className="mt-0.5 shrink-0" />Gửi kiểm chứng để kỹ thuật kiểm tra trên robot.</p>
        </div>
      </aside>
        </div>
        {!poiId && <div role="tabpanel" id="poi-inspector-narration" aria-labelledby="poi-inspector-tab-narration" hidden={inspector !== 'narration'}>
          <section className="min-w-0 space-y-3 p-4 lg:p-5" aria-label="Thuyết minh">
            <h2 className="text-base font-semibold text-[var(--poi-ink)]">Thuyết minh</h2>
            <p className="text-xs text-[var(--poi-muted)]">Lời guide đọc cho học sinh khi robot dừng tại điểm.</p>
            <NarrationTextField id="poi-narration" label="Lời thuyết minh" value={narrationText} className={poiInputClass}
              onChange={text => { setNarrationText(text); setNarrationError(null); setError(null) }}
              listen={listenButton(narrationText, 'create')} estimate={narrationEstimateText(narrationText, selectedItem?.routeNarrationCharsPerSecond)}
              hint="Lưu thành bản nháp. Cần một Staff khác duyệt thì POI mới dùng được trong tuyến." error={narrationError} />
          </section>
        </div>}
        <div role="tabpanel" id="poi-inspector-camera" aria-labelledby="poi-inspector-tab-camera" hidden={inspector !== 'camera'}>
          <section className="min-w-0 space-y-3 p-4 lg:p-5" aria-label="Camera và tư liệu">
            <h2 className="text-base font-semibold text-[var(--poi-ink)]">Camera & tư liệu</h2>
            <fieldset disabled={frozen} className="min-w-0"><HeadCameraPresetField value={draft.cameraPreset} onChange={cameraPreset => update({ cameraPreset })} /></fieldset>
          </section>
        </div>
      </div>
    </div>
    {/* The actions close the workbench. They save the same position, camera and content, without covering the map on phones. */}
    {/* Sticky, so Save stays in reach while the map and fields above scroll (the form clips, it does not scroll). */}
    {tab === 'vi-tri' && <div className="sticky bottom-0 z-10 border-t border-[var(--poi-rule)] bg-white">
      {/* Below sm the message takes its own row and the buttons share the next ones, so no text wraps word by word. */}
      <div className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
        <div className="w-full min-w-0 sm:w-auto sm:flex-1">
          {error ? <p role="alert" className="flex items-start gap-2 text-sm text-[var(--poi-danger)]"><CircleAlert size={18} aria-hidden="true" className="mt-0.5 shrink-0" />{error}</p>
            : waiting && !retired ? <p id="poi-outcome" className="flex items-start gap-2 text-sm font-semibold text-[var(--poi-ink)]"><Info size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-[var(--poi-muted)]" />{waitingAgain ?? 'Đang chờ kỹ thuật kiểm tra, chưa sửa được.'}</p>
            : locked && current ? <p className="text-sm text-[var(--poi-muted)]">Điểm này đang ở chế độ chỉ xem.</p>
            : missing.length ? <p id="poi-missing" className="flex items-start gap-2.5 text-sm"><CircleAlert size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-[var(--poi-warn)]" /><span><b className="block font-semibold text-[var(--poi-ink)]">Chưa đủ thông tin</b><span className="text-[var(--poi-muted)]">Còn thiếu: {missingBefore.join(', ')}{narrationMissing && <>{missingBefore.length > 0 && ', '}<button type="button" onClick={() => chooseInspector('narration')} className="font-semibold text-[var(--poi-accent)] underline">thuyết minh</button>{missingAfter.length > 0 && ', '}</>}{missingAfter.join(', ')}.</span></span></p>
            : outcome && <p id="poi-outcome" className="flex items-start gap-2 text-sm font-semibold text-[var(--poi-ink)]">{outcome.tone === 'ok' ? <Check size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-[var(--poi-accent-ink)]" /> : outcome.tone === 'warn' ? <CircleAlert size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-[var(--poi-warn)]" /> : <Info size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-[var(--poi-muted)]" />}{outcome.text}</p>}
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:flex-nowrap [&>*]:flex-1 [&>*]:whitespace-nowrap sm:[&>*]:flex-none">
        <Link to="/staff/manage/pois" className={buttonClass(readOnly ? 'secondary' : 'ghost')}>{readOnly ? 'Về danh sách' : 'Hủy bỏ'}</Link>
        {canResubmitSamePose && <button type="button" disabled={busy} onClick={() => { setResubmitError(null); setConfirmResubmit(true) }} className={buttonClass('secondary')}>Gửi kiểm lại cùng vị trí</button>}
        {/* A PASS POI whose navigation is unchanged keeps its PASS, so sending it again would add nothing. */}
        {readOnly ? null : keepsPass
          ? <button type="submit" form="poi-form" disabled={busy || locked || saveBlocked || Boolean(positionProblem)} aria-describedby={positionProblem ? 'poi-too-close' : saveBlocked ? 'poi-outcome' : undefined} className={buttonClass('primary')}>{busy ? 'Đang lưu…' : 'Lưu (giữ kết quả Đạt)'}</button>
          : <>
            <button type="submit" form="poi-form" disabled={busy || locked || saveBlocked || narrationBlocked || Boolean(positionProblem)} aria-describedby={positionProblem ? 'poi-too-close' : narrationBlocked ? 'poi-missing' : saveBlocked ? 'poi-outcome' : undefined} className={buttonClass('secondary')}>{busy ? 'Đang lưu…' : 'Lưu nháp'}</button>
            <button type="button" disabled={busy || locked || submitBlocked || narrationBlocked || Boolean(positionProblem)} aria-describedby={positionProblem ? 'poi-too-close' : narrationBlocked ? 'poi-missing' : submitBlocked ? 'poi-outcome' : undefined} onClick={() => void mutate('submit')} className={buttonClass('primary')}>{busy ? 'Đang xử lý…' : sentBefore ? 'Lưu và gửi kiểm lại' : 'Lưu và gửi kiểm chứng'}</button>

          ? <button type="submit" form="poi-form" disabled={busy || locked || saveBlocked || Boolean(tooClose)} aria-describedby={tooClose ? 'poi-too-close' : saveBlocked ? 'poi-outcome' : undefined} className={buttonClass('primary')}>{busy ? 'Đang lưu…' : 'Lưu (giữ kết quả Đạt)'}</button>
          : <>
            <button type="submit" form="poi-form" disabled={busy || locked || saveBlocked || narrationBlocked || Boolean(tooClose)} aria-describedby={tooClose ? 'poi-too-close' : narrationBlocked ? 'poi-missing' : saveBlocked ? 'poi-outcome' : undefined} className={buttonClass('secondary')}>{busy ? 'Đang lưu…' : 'Lưu nháp'}</button>
            <button type="button" disabled={busy || locked || submitBlocked || narrationBlocked || Boolean(tooClose)} aria-describedby={tooClose ? 'poi-too-close' : narrationBlocked ? 'poi-missing' : submitBlocked ? 'poi-outcome' : undefined} onClick={() => void mutate('submit')} className={buttonClass('primary')}>{busy ? 'Đang xử lý…' : sentBefore ? 'Lưu và gửi kiểm lại' : 'Lưu và gửi kiểm chứng'}</button>
          </>}
        </div>
      </div>
    </div>}
    </form>
    <ConfirmationDialog open={confirmResubmit} withReason={false} title="Gửi kiểm lại cùng vị trí?" confirmLabel="Gửi kiểm lại" busyLabel="Đang gửi…"
      busy={busy} error={resubmitError} onCancel={() => { setConfirmResubmit(false); setResubmitError(null) }} onConfirm={() => void resubmitSamePose()}
      description="Chỉ dùng khi Kỹ thuật báo lỗi do robot và đã sửa robot. Nếu POI đặt sai, sửa vị trí, hướng hoặc góc camera rồi gửi lại." />
    </div>

    {current && <div role="tabpanel" id="poi-panel-thuyet-minh" aria-labelledby="poi-tab-thuyet-minh" hidden={tab !== 'thuyet-minh'}><PoiNarrationPanel proposal={current} /></div>}

    {current && <div role="tabpanel" id="poi-panel-lich-su" aria-labelledby="poi-tab-lich-su" hidden={tab !== 'lich-su'}>
      <PoiHistory proposalId={current.id} revisions={history.data?.revisions ?? []} records={history.data?.verificationRecords ?? []} loading={history.isPending} /></div>}


  </PoiPage>
}

/** Always above the tabs: the navigation check, the narration and whether a route can use the POI, by the server's rule. */
function PoiHeadline({ proposal }: { proposal: PoiProposal }) {
  const navigation = poiCheckBadge(proposal)
  const narration = narrationStatus(proposal.narration)
  const use = routeUseLine(proposal)
  return <section aria-label="Tình trạng POI" className={`${card} mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3`}>
    <span className="text-sm text-[var(--poi-muted)]">Kiểm chứng: <ToneBadge tone={navigation.tone}>{navigation.label}{proposal.revision.verificationSourceRevisionId && proposal.revision.verificationSourceRevisionId !== proposal.revision.id ? ' · giữ kết quả của bản lưu trước' : ''}</ToneBadge></span>
    <span className="text-sm text-[var(--poi-muted)]">Thuyết minh: <ToneBadge tone={proposal.retiredAt ? 'muted' : narration.tone}>{narration.label}</ToneBadge></span>
    {proposal.retiredAt && <ToneBadge tone="muted">Ngưng dùng</ToneBadge>}
    {proposal.discardedAt && <ToneBadge tone="muted">Đã xóa</ToneBadge>}
    <span className={`text-sm font-semibold sm:ml-auto ${use.usable ? 'text-[var(--poi-success)]' : 'text-[var(--poi-warn)]'}`}>Dùng được cho tuyến: {use.text}</span>
  </section>
}

function isMapEligibilityConflict(error: unknown) {
  if (!error || typeof error !== 'object' || !('body' in error) || typeof error.body !== 'string') return false
  try {
    const code = (JSON.parse(error.body) as { errors?: { code?: unknown } }).errors?.code
    return code === 'TECHNICAL_CHECK_PENDING' || code === 'TECHNICAL_CHECK_NOT_PASSED'
  } catch { return false }
}

/** A heading in degrees, in (−180, 180] to one decimal. */
/**
 * The heading keeps what is being typed: the marker follows each parsable value, but the text is put into
 * (−180, 180] and rounded only on blur, or when the map turns the heading.
 */
function YawDegreesField({ yaw, disabled, change }: { yaw: number | null; disabled: boolean; change: (yaw: number | null) => void }) {
  const [text, setText] = useState(() => yawDegreesText(yaw))
  // The yaw this field last sent; any other value came from the map (or a reload) and replaces the text.
  const sent = useRef(yaw)
  useEffect(() => {
    if (yaw !== sent.current) { sent.current = yaw; setText(yawDegreesText(yaw)) }
  }, [yaw])
  const typed = (raw: string) => {
    setText(raw)
    const degrees = raw.trim() === '' ? null : globalThis.Number(raw)
    if (degrees != null && !Number.isFinite(degrees)) return
    const next = degrees == null ? null : yawFromDegrees(degrees)
    sent.current = next
    change(next)
  }
  return <div className="text-sm">
    <label>Hướng (độ)<input type="number" disabled={disabled} className={`${poiInputClass} mt-1`} step="any" value={text}
      onChange={event => typed(event.target.value)} onBlur={() => setText(yawDegreesText(yaw))} /></label>
  </div>
}

function PoseNumberField({ label, value, disabled, change, hint }: { label: string; value: number | null; disabled: boolean; change: (value: number | null) => void; hint?: string }) {
  return <div className="text-sm">
    <label>{label}<input type="number" disabled={disabled} className={`${poiInputClass} mt-1`} step="any" value={value ?? ''} onChange={event => change(event.target.value === '' ? null : globalThis.Number(event.target.value))} /></label>
    {hint && <p className="mt-1 font-mono text-xs text-[var(--poi-muted)]">{hint}</p>}
  </div>
}

const observationKeys = ['reached', 'stopped', 'localizationPassed', 'cameraPresetConfirmed'] as const

/** Under the status strip on every tab while the result in effect is Không đạt: why, what failed, who and when. */
function PoiFailBanner({ cameraPreset, record, onFix }: { cameraPreset: string; record: PoiVerification | null; onFix: () => void }) {
  // The camera step names the action of the revision that was checked, as in the history tab.
  const labels = poiObservationLabels(cameraPreset)
  const failedSteps = record ? observationKeys.flatMap((key, index) => record[key] === false ? [labels[index]] : []) : []
  return <section aria-label="Kết quả kiểm chứng không đạt" className="mb-4 rounded-[15px] border border-[var(--poi-danger-rule)] bg-[var(--poi-danger-soft)] px-5 py-3.5 text-sm text-[var(--poi-danger)]">
    <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex items-center gap-2 font-semibold"><CircleAlert size={16} aria-hidden="true" className="shrink-0" />Kỹ thuật ghi không đạt</p>
        <p>Lý do: {record?.reason?.trim() || 'Không ghi lý do.'}</p>
        {failedSteps.length > 0 && <div>
          <p>Không đạt ở:</p>
          <ul aria-label="Bước không đạt" className="ml-5 list-disc">{failedSteps.map(step => <li key={step}>{step}</li>)}</ul>
        </div>}
        {record && <p className="text-xs text-[var(--poi-danger)]">Robot {record.robotCode} · ghi lúc {campusShortStamp(record.checkedAt)}</p>}
      </div>
      <button type="button" onClick={onFix} className={buttonClass('secondary', 'sm')}>Sửa vị trí</button>
    </div>
  </section>
}
