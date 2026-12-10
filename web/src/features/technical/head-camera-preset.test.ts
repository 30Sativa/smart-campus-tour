import { describe, expect, it } from 'vitest'
import { headPresetLabel, headPresetProblem, joinHeadPreset, presetForMode, splitHeadPreset } from './head-camera-preset'

describe('POI camera preset of the VR head', () => {
  it('prints every behaviour in plain Vietnamese', () => {
    expect(headPresetLabel('FRONT')).toBe('Nhìn phía trước')
    expect(headPresetLabel('LEFT')).toBe('Nhìn bên trái (90°)')
    expect(headPresetLabel('NONE')).toBe('Không tự xoay, chỉ điều khiển tay')
    expect(headPresetLabel('SWEEP')).toBe('Quét trái rồi phải, 135° mỗi bên')
    expect(headPresetLabel('SWEEP:90')).toBe('Quét trái rồi phải, 90° mỗi bên')
    expect(headPresetLabel('ANGLE:45,-10')).toBe('Góc tùy chỉnh: PAN 45° trái, TILT 10° cúi')
    expect(headPresetLabel('ANGLE:-30.5,0')).toBe('Góc tùy chỉnh: PAN 30.5° phải, TILT 0°')
    expect(headPresetLabel('HEAD_LEFT')).toBe('Hướng cũ HEAD_LEFT')
  })

  it('keeps half-typed numbers and starts a new mode from neutral values', () => {
    expect(joinHeadPreset({ ...splitHeadPreset('ANGLE:0,0')!, panDeg: '12.' })).toBe('ANGLE:12.,0')
    expect(splitHeadPreset('ANGLE:12.,0')).toMatchObject({ mode: 'ANGLE', panDeg: '12.', tiltDeg: '0' })
    expect(presetForMode('SWEEP')).toBe('SWEEP:135')
    expect(presetForMode('ANGLE')).toBe('ANGLE:0,0')
    expect(splitHeadPreset('FRONT:1')).toBeNull()
  })

  it('refuses what the robot cannot reach: PAN and sweep up to its 160° limit, TILT ±18', () => {
    for (const ok of ['FRONT', 'NONE', 'SWEEP', 'SWEEP:10', 'SWEEP:160', 'ANGLE:160,18', 'ANGLE:-160,0', 'ANGLE:-0.5,-18']) expect(headPresetProblem(ok), ok).toBeNull()
    for (const bad of ['SWEEP:9', 'SWEEP:161', 'SWEEP:', 'SWEEP:90.5', 'ANGLE:161,0', 'ANGLE:-170,0', 'ANGLE:0,18.5', 'ANGLE:1.25,0', 'ANGLE:12.,0', 'ANGLE:,0', 'UP'])
      expect(headPresetProblem(bad), bad).not.toBeNull()
  })
})

import { headPlan, poseAt } from '../administration/pois/head-motion'

describe('the motion drawn in the preview', () => {
  it('sweeps left, right and back at button speed, and moves to an angle at angle speed, with the firmware ramps', () => {
    const sweep = headPlan(splitHeadPreset('SWEEP:90')!)
    // 30°/s with 120°/s² ramps: 90° = 3 s at speed + 0,25 s for the ramps.
    expect(sweep.legs.map(leg => [leg.to.pan, leg.seconds])).toEqual([[90, 3.25], [-90, 6.25], [0, 3.25]])
    expect(sweep.speedUp).toBe(3)
    expect(sweep.sweepDeg).toBe(90)
    const angle = headPlan(splitHeadPreset('ANGLE:-120,10')!)
    expect(angle.target).toEqual({ pan: -120, tilt: 10 })
    expect(angle.legs[0].seconds).toBe(2.5)   // 120° at 60°/s + 0,5 s of ramps
    expect(angle.speedUp).toBe(1)
    expect(headPlan(splitHeadPreset('NONE')!).legs).toEqual([])
    expect(headPlan(splitHeadPreset('FRONT')!).legs).toEqual([])   // already at the front: nothing to play
  })

  it('moves each axis on its own ramp, as the firmware does', () => {
    const { legs } = headPlan(splitHeadPreset('ANGLE:90,-18')!)
    expect(legs[0].seconds).toBe(2)                                 // PAN 90° sets the length
    const early = poseAt(legs, 0.25)!
    expect(early.pan).toBeCloseTo(3.75)                             // 120°/s² from rest: ½·120·0,25²
    expect(poseAt(legs, 1)!.pan).toBeCloseTo(45)                    // halfway, by symmetry
    expect(poseAt(legs, 0.8)!.tilt).toBeGreaterThan(-18)            // TILT tops out at ~28°/s (1/16 microsteps, 4000 pulse/s)
    expect(poseAt(legs, 0.9)!.tilt).toBeCloseTo(-18)                // 18°/28,125 + 28,125/120 ≈ 0,87 s
    expect(headPlan(splitHeadPreset('ANGLE:0,18')!).legs[0].seconds).toBeCloseTo(0.874, 3)   // a TILT-only move is that long
    expect(poseAt(legs, 2)).toEqual({ pan: 90, tilt: -18 })
    expect(poseAt(legs, 2.01)).toBeNull()
  })
})
