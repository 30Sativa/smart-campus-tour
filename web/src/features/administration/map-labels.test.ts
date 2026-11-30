import { describe, expect, it } from 'vitest'
import type { MapVersionItem } from '../technical/api/technical'
import { MAP_NOT_CHECKED_NOTE, NO_READY_ROBOT_NOTE, staffMapNote } from './map-labels'

type Readiness = 'READY' | 'NOT_READY'
const item = (canUseForPoiPreparation: boolean, readiness: Readiness | null) => ({
  canUseForPoiPreparation,
  runningRobot: readiness ? { readiness: { state: readiness } } : null,
}) as unknown as Pick<MapVersionItem, 'canUseForPoiPreparation' | 'runningRobot'>

describe('staffMapNote', () => {
  it('blocks a map that has not passed its technical check, whatever robot is on it', () => {
    expect(staffMapNote(item(false, 'READY'))).toEqual({ note: MAP_NOT_CHECKED_NOTE, blocked: true })
    expect(staffMapNote(item(false, null))).toEqual({ note: 'chưa đạt kiểm tra kỹ thuật', blocked: true })
  })

  it('keeps a checked map without a ready robot selectable, and says so', () => {
    expect(staffMapNote(item(true, null))).toEqual({ note: NO_READY_ROBOT_NOTE, blocked: false })
    expect(staffMapNote(item(true, 'NOT_READY'))).toEqual({ note: 'chưa có robot sẵn sàng', blocked: false })
  })

  it('adds nothing to a checked map with a ready robot', () => {
    expect(staffMapNote(item(true, 'READY'))).toEqual({ note: null, blocked: false })
  })
})
