import type { ComponentProps } from 'react'
import { Bot } from 'lucide-react'
import { ROBOT_LENGTH, ROBOT_WIDTH } from './robot-footprint'

const ROBOT = '#1d4ed8'

export function RobotMapIcon({ rotate = 0, ...props }: ComponentProps<'svg'> & { rotate?: number }) {
  return <svg viewBox="-16 -16 32 32" {...props}>
    <RobotArtwork rotate={rotate} length={22} unit={1} />
  </svg>
}

/**
 * The robot seen from above at its real footprint (never smaller than a mark that can be found), turned to the
 * heading it reports, with wheels and a nose; the robot icon on it stays upright so it reads as the robot.
 * An old pose is drawn faded. Drawn inside a map's SVG, in image units.
 */
export function RobotMark({ at, heading, length, unit, fresh }: { at: { u: number; v: number }; heading: number; length: number; unit: number; fresh: boolean }) {
  return <g aria-hidden="true" className="pointer-events-none" data-testid="robot-mark" transform={`translate(${at.u} ${at.v})`} opacity={fresh ? 1 : 0.45}>
    <RobotArtwork rotate={heading * 180 / Math.PI} length={length} unit={unit} />
  </g>
}

function RobotArtwork({ rotate, length, unit }: { rotate: number; length: number; unit: number }) {
  const width = length * ROBOT_WIDTH / ROBOT_LENGTH
  const wheel = { length: length * 0.32, width: width * 0.16 }
  const icon = width * 0.78
  // Thin the outline on smaller markers to keep the blue body visible.
  const edge = Math.min(2 * unit, width * 0.12)
  return <>
    <g transform={`rotate(${rotate})`}>
      {[-1, 1].flatMap(side => [-1, 1].map(end =>
        <rect key={`${side}${end}`} x={end * length * 0.24 - wheel.length / 2} y={side * (width / 2 + wheel.width * 0.1) - wheel.width / 2} width={wheel.length} height={wheel.width} rx={wheel.width / 2} fill="#1e293b" />))}
      <rect x={-length / 2} y={-width / 2} width={length} height={width} rx={width * 0.28} fill={ROBOT} stroke="#fff" strokeWidth={edge} />
      <path d={`M ${length / 2 + width * 0.05} ${-width * 0.2} L ${length / 2 + width * 0.38} 0 L ${length / 2 + width * 0.05} ${width * 0.2} Z`} fill={ROBOT} stroke="#fff" strokeWidth={edge * 0.75} strokeLinejoin="round" />
    </g>
    <Bot x={-icon / 2} y={-icon / 2} width={icon} height={icon} color="#fff" strokeWidth={2.4} aria-hidden="true" />
  </>
}
