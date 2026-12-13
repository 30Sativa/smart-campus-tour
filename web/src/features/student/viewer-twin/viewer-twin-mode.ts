import { useCallback } from 'react'
import { useFpsGuard, useTwinCapability, useTwinPreference, type TwinCapability } from './device-capability'
import type { UploadedModelRef } from '../../digital-twin/use-uploaded-model'
import { twinAvailable } from './viewer-twin-model'

/**
 * Where the Viewer Twin goes (ADR-0091): on a capable device and a calibrated map the running Tour page can put the 3D
 * Twin in its main stage, with the robot camera in a corner; otherwise the page keeps the video first and the 2D map in
 * its tab. An uncalibrated route has nothing the 3D scene could place, so it never gets the Twin stage.
 */
export type TwinPlacement = 'stage' | 'none'

export function twinPlacement(capability: TwinCapability, calibrated: boolean, tooSlow: boolean): TwinPlacement {
  return tooSlow || capability === 'none' || !calibrated ? 'none' : 'stage'
}

/** Said where the Twin was once the slow-device guard took it away. */
export const TWIN_TOO_SLOW_TEXT = 'Bản đồ 3D chạy chậm trên thiết bị này nên trang đã chuyển sang bản đồ 2D.'

export type ViewerTwinMode = {
  capability: TwinCapability
  placement: TwinPlacement
  /**
   * The Twin leads the page. A wide screen opens on it unless the viewer turned it off for this Tour; a phone only after
   * "Xem 3D", so it downloads no 3D model the viewer did not ask for.
   */
  open: boolean
  setOpen: (open: boolean) => void
  /** The guard tripped on this page: the Twin stays off until a reload or "Thử lại 3D". */
  tooSlow: boolean
  /** "Thử lại 3D" after the guard tripped: counts frames afresh and opens the Twin again. */
  retry: () => void
  onFrameDelta: (seconds: number) => void
}

export function useViewerTwinMode(tourId: string, mapKey: string | null | undefined, model: UploadedModelRef | null = null): ViewerTwinMode {
  const capability = useTwinCapability()
  const [preference, setOpen] = useTwinPreference(tourId)
  const { tooSlow, onFrameDelta, reset } = useFpsGuard()
  const placement = twinPlacement(capability, twinAvailable(mapKey, model), tooSlow)
  const open = placement === 'stage' && (capability === 'full' ? preference !== false : preference === true)
  const retry = useCallback(() => { reset(); setOpen(true) }, [reset, setOpen])
  return { capability, placement, open, setOpen, tooSlow, retry, onFrameDelta }
}
