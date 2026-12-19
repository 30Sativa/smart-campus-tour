import type { ComponentProps } from 'react'
import { ROBOT_LENGTH, ROBOT_WIDTH } from './robot-footprint'

const ROBOT = '#1d4ed8'
const LID = '#f8fafc'

export function RobotMapIcon({ rotate = 0, ...props }: ComponentProps<'svg'> & { rotate?: number }) {
  return <svg viewBox="-16 -16 32 32" {...props}>
    <RobotArtwork rotate={rotate} length={22} unit={1} />
  </svg>
}

/**
 * The robot seen from above at its real footprint (never smaller than a mark that can be found), turned to the
 * heading it reports. It is drawn after the real robot (`campus-amr-explode.glb`, owner request 19/12/2026): the
 * white 0.80 x 0.56 m lid with a blue edge, the drive wheels at mid-side, the screen across the front and the Quest
 * headset in the middle with its visor forward, plus a nose for the heading. An old pose is drawn faded. Drawn
 * inside a map's SVG, in image units.
 */
export function RobotMark({ at, heading, length, unit, fresh }: { at: { u: number; v: number }; heading: number; length: number; unit: number; fresh: boolean }) {
  return <g aria-hidden="true" className="pointer-events-none" data-testid="robot-mark" transform={`translate(${at.u} ${at.v})`} opacity={fresh ? 1 : 0.45}>
    <RobotArtwork rotate={heading * 180 / Math.PI} length={length} unit={unit} />
  </g>
}

function RobotArtwork({ rotate, length, unit }: { rotate: number; length: number; unit: number }) {
  // Metres on the robot to units on this drawing.
  const m = (metres: number) => metres * length / ROBOT_LENGTH
  const halfWidth = m(ROBOT_WIDTH / 2)
  // Thin the outline on smaller markers so the white lid stays visible.
  const edge = Math.min(2 * unit, m(0.05))
  return <g transform={`rotate(${rotate})`}>
    {[-1, 1].map(side =>
      <rect key={side} x={m(-0.1)} y={side * (halfWidth + m(0.005)) - m(0.035)} width={m(0.2)} height={m(0.07)} rx={m(0.025)} fill="#1e293b" />)}
    <rect x={-length / 2} y={-halfWidth} width={length} height={2 * halfWidth} rx={m(0.06)} fill={LID} stroke={ROBOT} strokeWidth={edge} />
    <rect x={m(0.33)} y={m(-0.16)} width={m(0.05)} height={m(0.32)} rx={m(0.02)} fill="#0f172a" />
    <ellipse cx={m(0.02)} cy={0} rx={m(0.14)} ry={m(0.11)} fill={LID} stroke="#94a3b8" strokeWidth={edge / 2} />
    <path d={`M ${m(0.09)} ${m(-0.085)} Q ${m(0.19)} 0 ${m(0.09)} ${m(0.085)} L ${m(0.06)} ${m(0.07)} Q ${m(0.14)} 0 ${m(0.06)} ${m(-0.07)} Z`} fill="#334155" />
    <path d={`M ${length / 2 + m(0.03)} ${m(-0.09)} L ${length / 2 + m(0.15)} 0 L ${length / 2 + m(0.03)} ${m(0.09)} Z`} fill={ROBOT} stroke="#fff" strokeWidth={edge * 0.6} strokeLinejoin="round" />
  </g>
}
