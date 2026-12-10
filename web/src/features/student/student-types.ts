import type { StopProgress } from '../tour-vote/vote'
import type { MapPose } from '../digital-twin/map-config'

/**
 * Student Feature Types
 * CampusTour DT-AMR - Trải nghiệm học sinh tham quan từ xa
 */

export type TourState = 'Scheduled' | 'Ready' | 'Running' | 'Completed' | 'Cancelled'

export type RegistrationState = 'Submitted' | 'Approved' | 'Rejected' | 'Cancelled'

/**
 * 11 trạng thái sinh động phía học sinh theo Mục 5.4 của Scope
 */
export type StudentOperationalStep =
  | 'scheduled_waiting'      // Đang chờ buổi tham quan bắt đầu (SCHEDULED / READY)
  | 'roster_updating'        // Danh sách đang được cập nhật; giữ phòng chờ
  | 'navigating'             // Đang di chuyển tới [POI]
  | 'preparing_head'         // Đang chuẩn bị góc nhìn tại [POI]
  | 'narration'              // Đang giới thiệu [POI]
  | 'holding'                // Đang giữ để quan sát [POI]
  | 'preparing_move'         // Đang chuẩn bị di chuyển (FRONT)
  | 'returning'              // Đang về điểm kết thúc
  | 'needs_assistance'       // Tạm gián đoạn; Staff đang hỗ trợ
  | 'reconnecting'           // Đang kết nối lại; chưa biết trạng thái hiện tại
  | 'ended_completed'        // Buổi đã hoàn thành
  | 'ended_cancelled'        // Buổi đã hủy
  | 'in_progress'            // Trang thật: Tour RUNNING nhưng chưa có tiến độ robot

export interface PoiDetail {
  id: string
  title: string
  order: number
  /** Spot on the 2D drawing, 0-100%; absent when the map has no measured transform for the drawing (ADR-0091). */
  x?: number
  y?: number
  /** ADR-0091: the stop's pose in the route's map frame (metres, radians), for the 3D Twin. */
  mapPose?: MapPose
  description: string
  audioUrl?: string
  dwellSeconds?: number
  /** Optional photo of the stop, shown in the stop strip of the live view. */
  imageUrl?: string
  /** ADR-0065, voting Tours only: the revision stop id, the server's progress for it and a lock reason. */
  stopId?: string
  progress?: StopProgress | null
  lockReason?: string | null
}

export interface StudentRobotPose {
  x: number // Map coordinate 0-100%
  y: number // Map coordinate 0-100%
  heading: number // Degrees 0-360
  isStale: boolean
  lastUpdatedAt: string
}

export interface StudentTourSnapshot {
  tourId: string
  tourName: string
  scheduledAt: string
  tourState: TourState
  schoolName: string
  groupCode: string
  registrationState: RegistrationState
  currentPoi?: PoiDetail
  nextPoi?: PoiDetail
  pois: PoiDetail[]
  /** ADR-0091: null while there is no robot to show on the 2D drawing (not running, no position, or uncalibrated). */
  robotPose: StudentRobotPose | null
  /** ADR-0091: the map of the route the Tour runs, null when unknown. */
  mapKey?: string | null
  step: StudentOperationalStep
  videoStreamUrl: string
  /** ADR-0075: LIVE unless the Operator switched Viewers to the fallback recording. */
  videoMode?: 'LIVE' | 'FALLBACK'
  narration?: {
    poiId: string
    title: string
    text: string
    audioUrl?: string
    isPlaying: boolean
    /** Narration clock: when the headset starts this narration, on this browser's clock (`Date.now()` ms). */
    startsAt?: number
  }
  rejectionReason?: string
  cancelReason?: string
}

export interface StudentSession {
  tourId: string
  groupCode: string
  studentName: string
  studentClass?: string
  sessionToken: string
  joinedAt: string
}

export interface RosterItem {
  hoTen: string
  lop?: string
}

export interface RosterMatchRequest {
  tourId: string
  groupCode: string
  hoTen: string
  lop?: string
}

export interface AiChatMessage {
  id: string
  sender: 'student' | 'ai'
  text: string
  timestamp: string
  poiContext?: string
  status?: 'sending' | 'sent' | 'error'
  isAudioPlaying?: boolean
  /** Live Q&A: the id sent to the backend, reused when the student retries the same question. */
  questionId?: string
  /** Live Q&A: why a student question failed, shown under the bubble. */
  errorText?: string
  /** Live Q&A: whether "Thử lại" is offered for a failed question. */
  retryable?: boolean
  /** Live Q&A: the POI the answer refers to (the POI at question time), when the backend sent one. */
  poiName?: string
  /** Live Q&A: the approved content had no answer, so the reply says so and suggests other questions. */
  outOfScope?: boolean
}
