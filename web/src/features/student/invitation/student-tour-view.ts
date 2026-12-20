/**
 * Invited Student page data (docs/architecture.md §3.2.3): the session's Tour info and the read-only route view,
 * mapped onto the snapshot shape the Tour screens (waiting room, live view, end screen) already render.
 */
import { apiClient, apiUrl } from '../../../api/client'
import type { ApiResponse } from '../../../api/contracts/shared'
import type { PoiDetail, StudentOperationalStep, StudentTourSnapshot, TourState } from '../student-types'
import { readBallot, readProgress, type StopProgress, type TourBallot } from '../../tour-vote/vote'
import type { MapPose } from '../../digital-twin/map-config'
import { readScanMap } from '../viewer-twin/scan-map'
import type { UploadedModelRef } from '../../digital-twin/use-uploaded-model'

/** Returned by POST join/session for the per-Tour Student cookie. */
export type StudentTourInfo = {
  tourId: string
  tourName: string
  tourState: string
  scheduledStartAt: string
  invitationExpiresAt: string
  rowType: string
  /** The Tour has a fallback video. Its address never reaches the browser: it plays through the relay (ADR-0063). */
  hasFallbackVideo: boolean
}

export type StudentTourStop = {
  order: number
  poiId: string
  name: string
  description: string | null
  narrationText: string | null
  audioUrl: string | null
  narrationSeconds: number | null
  dwellSeconds: number
  /** ADR-0065: the revision stop, its place in a voting Tour and why the Operator locked it. An older server omits them. */
  stopId?: string | null
  progress?: StopProgress | string | null
  lockReason?: string | null
  /** ADR-0091: the stop's pose in the map frame of the route; an older server omits it. Read with `readMapPose`. */
  position?: unknown
}

/** Present only while the Tour is RUNNING. `step` is the Tour's CurrentStep, null until the first dispatch. */
export type StudentTourProgress = {
  step: string | null
  currentPoiId: string | null
  lastArrivedPoiId: string | null
  needsAssistance: boolean
  isHeld: boolean
  /** ADR-0075: what the Operator set Viewers to watch; absent from an older API = LIVE. */
  videoMode?: 'LIVE' | 'FALLBACK'
  videoModeSince?: string | null
  /**
   * Narration clock (docs/architecture.md): when the narration of this visit starts, the same moment the headset MC
   * starts its subtitles. Null while driving or when the arrival time is unknown; absent from an older API.
   */
  narrationStartsAt?: string | null
}

/**
 * `ballot` is read with `readBallot`: null for a route that does not vote or while no POI is current (ADR-0065).
 * `serverTime` is the server's clock when it answered; `clockOffsetMs` (server minus this browser) is worked out here
 * from it, so the narration starts at the server's moment whatever this computer's clock says.
 */
export type StudentTourView = {
  stops: StudentTourStop[]
  progress: StudentTourProgress | null
  ballot?: unknown
  serverTime?: string | null
  clockOffsetMs?: number
  /** ADR-0091: the map of the route revision the Tour runs; null or absent when unknown. */
  mapKey?: string | null
  /** ADR-0099: how to read the route's scanned map (`GET map`); null for a Tour without a route revision. Read with `readScanMap`. */
  map?: unknown
  /** ADR-0100: the active 3D model of the route's map version and its fit; null when it has none. Read with `readTwinModel`. */
  model?: unknown
}

/**
 * ADR-0091: the Tour robot as `GET robot-position` returns it, in the map frame of `mapKey`. `headYaw` is where the
 * camera head looks (map frame), null when the head angle is not known. Null data = the Tour has no robot to show.
 */
export type ViewerRobotPosition = {
  pose: MapPose; headYaw: number | null; stale: boolean; at: string; mapKey: string
  /** ADR-0091 update 11/12/2026: the robot's fresh ADR-0082 Nav2 plan in the map frame, null without one. */
  plannedPath?: { x: number; y: number }[] | null
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** A `{ x, y, yaw }` in metres and radians, or null when any part is missing or not a number. */
export function readMapPose(raw: unknown): MapPose | null {
  if (!raw || typeof raw !== 'object') return null
  const { x, y, yaw } = raw as Record<string, unknown>
  return finite(x) && finite(y) && finite(yaw) ? { x, y, yaw } : null
}

export const readMapKey = (raw: unknown) => typeof raw === 'string' && raw.trim() ? raw.trim() : null

/** ADR-0100: the map version's uploaded model, read tolerantly: anything without an https address and a whole fit is none. */
export function readTwinModel(raw: unknown): UploadedModelRef | null {
  const value = raw as Record<string, unknown> | null
  const url = typeof value?.url === 'string' ? value.url.trim() : ''
  if (!url.startsWith('https://')) return null
  const { theta, scale, x0, y0, z0 } = value ?? {}
  if (!finite(theta) || !finite(scale) || !finite(x0) || !finite(y0) || scale <= 0) return null
  // v1.43: the scan's height on the model; an older server sends none, which is the floor.
  return { url, theta, scale, x0, y0, z0: finite(z0) ? z0 : 0 }
}

/** The robot-position answer read tolerantly: anything without a pose and a map key is no position. */
export function readRobotPosition(raw: unknown): ViewerRobotPosition | null {
  const pose = readMapPose(raw)
  const value = raw as Record<string, unknown> | null
  const mapKey = readMapKey(value?.mapKey)
  if (!pose || !mapKey) return null
  return { pose, headYaw: finite(value?.headYaw) ? value.headYaw : null, stale: value?.stale !== false,
    at: typeof value?.at === 'string' ? value.at : '', mapKey, plannedPath: readPath(value?.plannedPath) }
}

const readPath = (raw: unknown): { x: number; y: number }[] | null => {
  const points = Array.isArray(raw) ? raw.filter((point): point is { x: number; y: number } => finite(point?.x) && finite(point?.y)).map(({ x, y }) => ({ x, y })) : []
  return points.length >= 2 ? points : null
}

export const studentRobotPositionKey = (tourId: string) => ['student-robot-position', tourId] as const

/** ADR-0091: where the Tour robot is, only while the Tour runs; null otherwise. Same cookie session as the view. */
export async function getStudentRobotPosition(tourId: string, signal?: AbortSignal): Promise<ViewerRobotPosition | null> {
  const response = await apiClient<ApiResponse<unknown>>(
    `/api/student/tours/${encodeURIComponent(tourId)}/robot-position`,
    { credentials: 'include', auth: false, signal },
  )
  return readRobotPosition(response?.data)
}

export const studentTourViewKey = (tourId: string) => ['student-tour-view', tourId] as const

/** ADR-0065: the roster row's vote at the current POI; changing it is the same call. Answers the ballot. */
export async function voteForNextStop(tourId: string, stopVisitId: string, stopId: string): Promise<TourBallot | null> {
  const response = await apiClient<ApiResponse<unknown>>(
    `/api/student/tours/${encodeURIComponent(tourId)}/vote`,
    { method: 'PUT', credentials: 'include', auth: false, json: { stopVisitId, stopId } },
  )
  return readBallot(response?.data)
}

export async function getStudentTourView(tourId: string, signal?: AbortSignal): Promise<StudentTourView | null> {
  const sentAt = Date.now()
  const response = await apiClient<ApiResponse<StudentTourView>>(
    `/api/student/tours/${encodeURIComponent(tourId)}/view`,
    { credentials: 'include', auth: false, signal },
  )
  const view = response?.data ?? null
  const server = Date.parse(view?.serverTime ?? '')
  // The server read its clock about halfway through the request.
  return view && Number.isFinite(server) ? { ...view, clockOffsetMs: server - (sentAt + Date.now()) / 2 } : view
}

/** The narration's start on this browser's clock, or undefined when the server did not say. */
export function narrationStartsAtHere(view: StudentTourView | null | undefined): number | undefined {
  const at = Date.parse(view?.progress?.narrationStartsAt ?? '')
  return Number.isFinite(at) ? at - (view?.clockOffsetMs ?? 0) : undefined
}

const TOUR_STATES: Record<string, TourState> = {
  SCHEDULED: 'Scheduled', READY: 'Ready', RUNNING: 'Running', COMPLETED: 'Completed', CANCELLED: 'Cancelled',
}

function stepOf(progress: StudentTourProgress): StudentOperationalStep {
  switch (progress.step) {
    case 'INITIALIZING':
    case 'RETURNING_FRONT':
      return 'preparing_move'
    case 'NAVIGATING':
      return 'navigating'
    case 'PREPARING_VIEW':
      return 'preparing_head'
    case 'OBSERVING':
      return progress.isHeld ? 'holding' : 'narration'
    case 'RETURNING_TO_END':
      return 'returning'
    default:
      return 'in_progress'
  }
}

/**
 * ADR-0081: the server voice's file is served by the API (`/api/narration-audio/...`), which is another origin than
 * this page; any other path is a file on this site.
 */
export function playableAudioUrl(url: string | null | undefined): string | undefined {
  if (!url) return undefined
  return url.startsWith('/api/') ? apiUrl(url) : url
}

/** ADR-0091/0099: the stop keeps its pose in the route's map frame, where the 2D scanned map and the 3D Twin place it. */
function toPoi(stop: StudentTourStop): PoiDetail {
  const mapPose = readMapPose(stop.position)
  return {
    id: stop.poiId,
    title: stop.name,
    order: stop.order,
    ...(mapPose ? { mapPose } : {}),
    description: stop.description ?? stop.narrationText ?? '',
    audioUrl: playableAudioUrl(stop.audioUrl),
    dwellSeconds: stop.dwellSeconds || undefined,
    stopId: stop.stopId ?? undefined,
    progress: readProgress(stop.progress),
    lockReason: stop.lockReason?.trim() || null,
  }
}

/**
 * Builds the screens' snapshot from real data only. Roster fields stay empty: the invited page never shows student
 * identity. Unknown or missing progress shows the stops without a position. The robot is not part of it: the maps
 * read it from `useViewerRobotPosition` (ADR-0091).
 */
export function buildLiveSnapshot(info: StudentTourInfo, view: StudentTourView | null | undefined): StudentTourSnapshot {
  const stops = (Array.isArray(view?.stops) ? view.stops : []).slice().sort((a, b) => a.order - b.order)
  const mapKey = readMapKey(view?.mapKey)
  const pois = stops.map(toPoi)
  const tourState = TOUR_STATES[info.tourState] ?? 'Scheduled'
  const progress = tourState === 'Running' ? view?.progress ?? null : null
  const byId = (id: string | null | undefined) => (id ? pois.find((p) => p.id === id) : undefined)
  // ADR-0065: on a voting route the next POI is the one the server marked NEXT, never the next StopOrder.
  const voting = pois.some((p) => p.progress)
  const after = (poi: PoiDetail | undefined) => voting
    ? pois.find((p) => p.progress === 'NEXT')
    : poi ? pois.find((p) => p.order > poi.order) : pois[0]

  let step: StudentOperationalStep =
    tourState === 'Completed' ? 'ended_completed'
      : tourState === 'Cancelled' ? 'ended_cancelled'
        : tourState === 'Running' ? 'in_progress'
          : 'scheduled_waiting'
  let currentPoi: PoiDetail | undefined
  let nextPoi: PoiDetail | undefined
  if (progress) {
    step = stepOf(progress)
    const current = byId(progress.currentPoiId)
    const last = byId(progress.lastArrivedPoiId)
    // A voting Tour follows NEXT here too: the Operator may lock the target of a stopped leg, and the server then
    // marks the POI it re-chose while the leg (and `currentPoiId`) still names the locked one.
    if (step === 'navigating') nextPoi = voting ? after(last) ?? (current?.lockReason ? undefined : current) : current ?? after(last)
    else if (progress.step === 'INITIALIZING') nextPoi = current ?? pois[0]
    else if (step === 'preparing_head' || step === 'narration' || step === 'holding') {
      currentPoi = current ?? last
      nextPoi = after(currentPoi)
    } else if (progress.step === 'RETURNING_FRONT') {
      currentPoi = last ?? current
      nextPoi = currentPoi ? after(currentPoi) : undefined
    }
    if (progress.needsAssistance) step = 'needs_assistance'
  }
  const shownPoi = currentPoi
  const atStop = shownPoi ? stops.find((s) => s.poiId === shownPoi.id) : undefined

  return {
    tourId: info.tourId,
    tourName: info.tourName,
    scheduledAt: info.scheduledStartAt,
    tourState,
    schoolName: '',
    groupCode: '',
    registrationState: 'Approved',
    currentPoi,
    nextPoi,
    pois,
    mapKey,
    scanMap: readScanMap(view?.map),
    model: readTwinModel(view?.model),
    step,
    // ADR-0063: the fallback video plays through the relay (useStudentFallbackAccess), never from a stored URL.
    videoStreamUrl: '',
    videoMode: progress?.videoMode === 'FALLBACK' ? 'FALLBACK' : 'LIVE',
    narration: atStop
      ? {
        poiId: atStop.poiId,
        title: atStop.name,
        text: atStop.narrationText || atStop.description || '',
        audioUrl: playableAudioUrl(atStop.audioUrl),
        isPlaying: step === 'narration',
        startsAt: narrationStartsAtHere(view),
      }
      : undefined,
  }
}
